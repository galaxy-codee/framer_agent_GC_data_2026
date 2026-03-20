"""
FastAPI Backend - Main API server for Frammer Agent.
Provides endpoints for chat, data management, and artifacts.
"""
import os
import sys
import json
import asyncio
import uuid
import logging
from pathlib import Path
from typing import Dict, Any, List, Optional
from contextlib import asynccontextmanager

# Add parent directory (gc26) to path for imports FIRST
_backend_dir = Path(__file__).parent
_agent_dir = _backend_dir.parent
_project_dir = _agent_dir.parent
sys.path.insert(0, str(_project_dir))

from dotenv import load_dotenv

# Load environment variables from .env file
env_path = _agent_dir / ".env"
if env_path.exists():
    load_dotenv(env_path)
else:
    load_dotenv(_project_dir / ".env", override=True)

# Import config to set up logging
from frammer_agent.config import setup_logging, LOG_FILE

# Set up logger
logger = logging.getLogger("frammer.api")
logger.info(f"Logging to: {LOG_FILE}")

from fastapi import FastAPI, HTTPException, UploadFile, File, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, FileResponse
from pydantic import BaseModel
from sse_starlette.sse import EventSourceResponse

# Configuration with fallbacks
API_HOST = os.getenv("API_HOST", "0.0.0.0")
API_PORT = int(os.getenv("API_PORT", "8000"))
DATA_DIR = os.getenv("FRAMMER_DATA_DIR", str(_project_dir))
CHART_CATEGORIES = {}

# Lazy imports for optional modules
_bootstrap_imported = False
_registry_imported = False
_agent_imported = False

def _import_modules():
    """Lazy import of heavy modules."""
    global _bootstrap_imported, _registry_imported, _agent_imported
    
    if not _bootstrap_imported:
        try:
            # Use relative imports within backend
            from session import run_bootstrap, get_bootstrap
            globals()['run_bootstrap'] = run_bootstrap
            globals()['get_bootstrap'] = get_bootstrap
            _bootstrap_imported = True
        except Exception as e:
            print(f"Bootstrap import error: {e}")
            globals()['run_bootstrap'] = lambda: {"datasets_loaded": 0, "metrics_loaded": 0, "charts_found": 0, "errors": [str(e)]}
            globals()['get_bootstrap'] = lambda: None
            _bootstrap_imported = True
    
    if not _registry_imported:
        try:
            from context_manager import get_registry
            globals()['get_registry'] = get_registry
            _registry_imported = True
        except Exception as e:
            print(f"Registry import error: {e}")
            # Create a dummy registry
            class DummyRegistry:
                def list_datasets(self): return []
                def get_dataset(self, id): return None
                def get_sample(self, id, limit=10): raise ValueError("Not available")
                def get_metrics(self, category=None): return []
                def get_schema_summary(self): return ""
            globals()['get_registry'] = lambda: DummyRegistry()
            _registry_imported = True
    
    if not _agent_imported:
        try:
            # Use new orchestrator
            from orchestrator.graph_new import run_agent
            globals()['run_agent'] = run_agent
            _agent_imported = True
        except Exception as e:
            print(f"Agent import error: {e}")
            async def dummy_agent(query, session_id, conversation_history=None):
                # Fallback: Use LLM directly
                try:
                    llm_dir = _agent_dir / "llm"
                    sys.path.insert(0, str(llm_dir))
                    from groq_client import fast_complete
                    response = fast_complete(
                        [{"role": "user", "content": query}],
                        system_prompt="You are a helpful data analyst assistant."
                    )
                    return {"response": response, "artifacts": [], "suggestions": []}
                except Exception as llm_err:
                    return {"response": f"Agent not available: {e}. LLM error: {llm_err}", "artifacts": [], "suggestions": []}
            globals()['run_agent'] = dummy_agent
            _agent_imported = True


# ─── Lifespan ────────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup and shutdown logic."""
    _import_modules()

    # ── Clean up session artifacts that don't survive across machines ────
    import shutil

    # Remove uploaded datasets from previous session
    uploads_dir = _agent_dir / "data" / "datasets" / "uploads"
    if uploads_dir.exists():
        shutil.rmtree(uploads_dir, ignore_errors=True)

    # Remove merged output from previous session (rebuilt by merger each run)
    merged_dir = _agent_dir / "data" / "merged"
    if merged_dir.exists():
        shutil.rmtree(merged_dir, ignore_errors=True)

    # Reset standalone mode and clean up standalone reports
    active_mode_path = _agent_dir / "data" / "saved_analytics" / "active_mode.json"
    if active_mode_path.exists():
        active_mode_path.unlink(missing_ok=True)
    standalone_reports_dir = _agent_dir / "data" / "saved_analytics" / "standalone_reports"
    if standalone_reports_dir.exists():
        shutil.rmtree(standalone_reports_dir, ignore_errors=True)

    # Remove SQLite DBs (contain stale metadata, rebuilt by bootstrap)
    for db_file in [
        _agent_dir / "data" / "registry.db",
        _agent_dir / "merger.db",
        _backend_dir / "merger.db",
    ]:
        if db_file.exists():
            db_file.unlink(missing_ok=True)

    # Remove legacy generated scripts (embed absolute paths from other machines)
    for script in [
        _agent_dir / "data" / "saved_analytics" / "kpi_script.py",
        _agent_dir / "data" / "saved_analytics" / "chart_data_script.py",
        _agent_dir / "data" / "saved_analytics" / "script_manifest.json",
        _agent_dir / "data" / "session_context.json",
    ]:
        if script.exists():
            script.unlink(missing_ok=True)

    # Keep these — they ARE the caching system:
    #   dataset_hashes.json       → hash-based change detection (cache vs recompute)
    #   analytics_dashboard.json  → cached dashboard (served when hashes match)
    #   dataset_paths.json        → role→path map (rebuilt if hashes change)
    #   column_mappings.json      → LLM column mappings (content-hash-keyed)
    #   role_classifications.json → LLM role classifications (content-hash-keyed)

    print("🧹 Cleared stale session artifacts (DBs, legacy scripts)")

    # Startup: Run bootstrap
    print("🚀 Starting Frammer Agent...")
    try:
        result = run_bootstrap()
        print(f"✅ Bootstrap complete: {result['datasets_loaded']} datasets, {result['metrics_loaded']} metrics")
        if result.get("errors"):
            print(f"⚠️ Warnings: {result['errors']}")
    except Exception as e:
        print(f"⚠️ Bootstrap error: {e}")

    # Run analytics pipeline on startup so frontend has fresh KPIs/charts
    try:
        from analytics.analytics_engine import run_analytics
        analytics_result = run_analytics(force=True)
        change = analytics_result.get("change_type", "unknown")
        cached = analytics_result.get("from_cache", False)
        count = analytics_result.get("count", 0)
        if cached:
            logger.info(f"📊 Analytics: {count} metrics loaded from cache")
        else:
            logger.info(f"📊 Analytics: {count} metrics computed (change_type={change})")
    except Exception as e:
        logger.warning(f"⚠️ Analytics engine failed during startup: {e}")
    yield
    # Shutdown
    print("👋 Shutting down Frammer Agent...")


# ─── App Initialization ──────────────────────────────────────────────────────

app = FastAPI(
    title="Frammer Agent API",
    description="Agentic AI backend for data analysis",
    version="1.0.0",
    lifespan=lifespan
)

# CORS for frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory session storage (for demo; use Redis in production)
sessions: Dict[str, Dict[str, Any]] = {}


# ─── Request/Response Models ─────────────────────────────────────────────────

class ChatRequest(BaseModel):
    message: str
    session_id: Optional[str] = None


class ChatResponse(BaseModel):
    response: str
    session_id: str
    artifacts: List[Dict[str, Any]] = []
    suggestions: List[str] = []


class DatasetInfo(BaseModel):
    id: int
    name: str
    row_count: int
    col_count: int
    description: str


class MetricInfo(BaseModel):
    name: str
    value: float
    formatted: str
    category: str


# ─── Health Check ────────────────────────────────────────────────────────────

@app.get("/health")
async def health_check():
    """Health check endpoint."""
    return {"status": "healthy", "service": "frammer-agent"}


# ─── Chat Endpoints ──────────────────────────────────────────────────────────

@app.post("/chat", response_model=ChatResponse)
async def chat(request: ChatRequest):
    """
    Process a chat message and return response with artifacts.
    """
    session_id = request.session_id or str(uuid.uuid4())
    logger.info(f"📨 Chat request: '{request.message[:100]}...' (session: {session_id[:8]})")
    
    # Get or create session
    if session_id not in sessions:
        sessions[session_id] = {"history": []}
    
    session = sessions[session_id]
    
    try:
        # Ensure modules are imported
        _import_modules()
        
        # Run agent
        logger.info("🤖 Running agent...")
        result = await run_agent(
            query=request.message,
            session_id=session_id,
            conversation_history=session["history"]
        )
        
        logger.info(f"✅ Agent response: {len(result.get('response', ''))} chars, {len(result.get('artifacts', []))} artifacts")
        
        # Update session history
        session["history"].append({"role": "user", "content": request.message})
        session["history"].append({"role": "assistant", "content": result["response"]})
        
        # Keep history bounded
        if len(session["history"]) > 20:
            session["history"] = session["history"][-20:]
        
        return ChatResponse(
            response=result["response"],
            session_id=session_id,
            artifacts=result.get("artifacts", []),
            suggestions=result.get("suggestions", [])
        )
        
    except Exception as e:
        logger.exception(f"❌ Chat error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/chat/stream")
async def chat_stream(
    message: str = Query(...),
    session_id: Optional[str] = Query(None)
):
    """
    Stream chat response using Server-Sent Events.
    """
    session_id = session_id or str(uuid.uuid4())
    
    if session_id not in sessions:
        sessions[session_id] = {"history": []}
    
    session = sessions[session_id]
    
    async def event_generator():
        try:
            # Send session ID first
            yield {"event": "session", "data": json.dumps({"session_id": session_id})}
            
            # Build messages for streaming
            messages = session["history"] + [{"role": "user", "content": message}]
            
            # Try to use LLM streaming
            try:
                llm_dir = _agent_dir / "llm"
                sys.path.insert(0, str(llm_dir))
                from groq_client import stream_fast
                full_response = ""
                async for token in stream_fast(messages, system_prompt="You are a helpful data analyst."):
                    full_response += token
                    yield {"event": "token", "data": json.dumps({"token": token})}
            except Exception as llm_error:
                full_response = f"LLM not available: {llm_error}"
                yield {"event": "token", "data": json.dumps({"token": full_response})}
            
            # Update history
            session["history"].append({"role": "user", "content": message})
            session["history"].append({"role": "assistant", "content": full_response})
            
            yield {"event": "done", "data": json.dumps({"complete": True})}
            
        except Exception as e:
            yield {"event": "error", "data": json.dumps({"error": str(e)})}
    
    return EventSourceResponse(event_generator())


# ─── Dataset Endpoints ───────────────────────────────────────────────────────

@app.get("/datasets")
async def list_datasets():
    """List all registered datasets."""
    _import_modules()
    try:
        registry = get_registry()
        datasets = registry.list_datasets()
        return {"datasets": datasets}
    except Exception as e:
        return {"datasets": [], "error": str(e)}


@app.get("/datasets/lineage")
async def get_dataset_lineage():
    """Return the full dataset lineage graph: source files -> classified roles -> merged outputs.

    Generic, no hardcoded roles or filenames — derived entirely from the analytics
    registry, file scan, and classification cache. Suitable for any frontend.
    """
    try:
        sys.path.insert(0, str(_backend_dir))
        from analytics.analytics_engine import _load_registry_config
        from analytics.merger import find_merge_candidates
        from analytics.role_classifier import load_cached_classifications

        registry_config = _load_registry_config()
        registry_datasets = registry_config.get("datasets", {})

        # Group source files by role (same logic the pipeline uses)
        groups, unmatched_paths = find_merge_candidates(registry_datasets)

        # Load classification cache for method info
        classification_cache = load_cached_classifications()
        method_by_filename: Dict[str, str] = {}
        for _hash, info in classification_cache.items():
            if info.get("filename"):
                method_by_filename[info["filename"]] = info.get("method", "unknown")

        # Load current dataset_paths to know what the pipeline actually uses
        dataset_paths_file = _agent_dir / "data" / "saved_analytics" / "dataset_paths.json"
        dataset_paths: Dict[str, str] = {}
        if dataset_paths_file.exists():
            try:
                dataset_paths = json.loads(dataset_paths_file.read_text(encoding="utf-8"))
            except Exception:
                pass

        # Build source_files list
        source_files = []
        for role, paths in groups.items():
            for p in paths:
                source_files.append({
                    "filename": p.name,
                    "file_path": str(p),
                    "role": role,
                    "classification_method": method_by_filename.get(p.name, "pattern"),
                })

        # Build roles dict
        import pandas as pd
        roles: Dict[str, Any] = {}
        for role, paths in groups.items():
            source_names = [p.name for p in paths]
            is_merged = len(paths) > 1
            active_path = dataset_paths.get(role, str(paths[0]))

            row_count = col_count = 0
            try:
                df_peek = pd.read_csv(active_path, encoding="utf-8-sig", nrows=0)
                col_count = len(df_peek.columns)
                with open(active_path, "r", encoding="utf-8-sig") as fh:
                    row_count = sum(1 for _ in fh) - 1
            except Exception:
                pass

            roles[role] = {
                "sources": source_names,
                "is_merged": is_merged,
                "active_path": active_path,
                "active_filename": Path(active_path).name,
                "row_count": max(row_count, 0),
                "col_count": col_count,
            }

        unclassified = [{"filename": p.name, "file_path": str(p)} for p in unmatched_paths]

        return {
            "source_files": source_files,
            "roles": roles,
            "unclassified": unclassified,
        }
    except Exception as e:
        logger.exception(f"Lineage endpoint error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/datasets/{dataset_id}")
async def get_dataset(dataset_id: int):
    """Get dataset details including schema."""
    _import_modules()
    try:
        registry = get_registry()
        dataset = registry.get_dataset(dataset_id)
        
        if not dataset:
            raise HTTPException(status_code=404, detail="Dataset not found")
        
        return dataset
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/datasets/{dataset_id}/sample")
async def get_dataset_sample(
    dataset_id: int,
    limit: int = Query(10, ge=1, le=100)
):
    """Get sample rows from a dataset."""
    _import_modules()
    try:
        registry = get_registry()
        df = registry.get_sample(dataset_id, limit=limit)
        return {
            "columns": list(df.columns),
            "data": df.to_dict(orient="records"),
            "total_rows": len(df)
        }
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/datasets/upload")
async def upload_dataset(
    file: UploadFile = File(...),
    name: Optional[str] = None
):
    """Upload and register a new dataset."""
    try:
        tools_dir = _agent_dir / "tools"
        sys.path.insert(0, str(tools_dir))
        from file_ingest import ingest_uploaded_bytes
        content = await file.read()
        
        result = ingest_uploaded_bytes(
            content=content,
            filename=file.filename,
            name=name
        )
        
        if not result["success"]:
            raise HTTPException(status_code=400, detail=result["error"])
        
        return result
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


ALLOWED_UPLOAD_EXTENSIONS = {".csv", ".xlsx", ".xls"}

# ─── Standalone Mode Paths ─────────────────────────────────────────────────
ACTIVE_MODE_PATH = _agent_dir / "data" / "saved_analytics" / "active_mode.json"
STANDALONE_REPORTS_DIR = _agent_dir / "data" / "saved_analytics" / "standalone_reports"


def _get_active_mode() -> dict:
    """Read active_mode.json. Returns {"mode": "main"} if not set."""
    if ACTIVE_MODE_PATH.exists():
        try:
            return json.loads(ACTIVE_MODE_PATH.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"mode": "main"}


def _set_active_mode(mode_data: dict) -> None:
    """Write active_mode.json."""
    ACTIVE_MODE_PATH.parent.mkdir(parents=True, exist_ok=True)
    ACTIVE_MODE_PATH.write_text(json.dumps(mode_data, indent=2), encoding="utf-8")


@app.post("/datasets/upload-and-analyze")
async def upload_and_analyze(
    files: List[UploadFile] = File(...),
    mode: str = Query("merge", pattern="^(merge|standalone)$"),
):
    """Upload one or more dataset files, classify each via LLM, then merge or analyze standalone.

    mode=merge: save to datasets dir, re-run full analytics pipeline once after all files are saved.
    mode=standalone: save to uploads subdir, run partial analytics on all uploaded files together.
    """
    # Validate all files first
    for f in files:
        ext = Path(f.filename or "").suffix.lower()
        if ext not in ALLOWED_UPLOAD_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported file type '{ext}' for '{f.filename}'. Allowed: {', '.join(ALLOWED_UPLOAD_EXTENSIONS)}",
            )

    try:
        sys.path.insert(0, str(_backend_dir))
        sys.path.insert(0, str(_agent_dir))

        from analytics.role_classifier import classify_dataset_role as llm_classify, load_cached_classifications, save_cached_classifications
        from analytics.analytics_engine import _load_registry_config, get_engine
        import pandas as pd

        registry_config = _load_registry_config()
        registry_datasets = registry_config.get("datasets", {})

        if mode == "merge":
            dest_dir = _agent_dir / "data" / "datasets"
        else:
            dest_dir = _agent_dir / "data" / "datasets" / "uploads"
        dest_dir.mkdir(parents=True, exist_ok=True)

        cache = load_cached_classifications()
        file_results = []  # per-file classification results
        classified_files = {}  # role -> dest_path (for standalone)

        for f in files:
            content = await f.read()
            dest_path = dest_dir / f.filename

            # Convert xlsx/xls to csv for the pipeline
            ext = Path(f.filename).suffix.lower()
            if ext in (".xlsx", ".xls"):
                try:
                    from io import BytesIO
                    df_conv = pd.read_excel(BytesIO(content))
                    csv_name = Path(f.filename).stem + ".csv"
                    dest_path = dest_dir / csv_name
                    df_conv.to_csv(dest_path, index=False, encoding="utf-8-sig")
                    logger.info(f"Converted {f.filename} → {csv_name}")
                except Exception as e:
                    file_results.append({
                        "filename": f.filename,
                        "status": "error",
                        "error": f"Failed to convert Excel file: {e}",
                    })
                    continue
            else:
                dest_path.write_bytes(content)

            logger.info(f"Saved uploaded file to {dest_path}")

            # Classify
            classified_role = llm_classify(dest_path, registry_datasets, cache)

            if not classified_role:
                try:
                    df_peek = pd.read_csv(dest_path, encoding="utf-8-sig", nrows=3)
                    columns = list(df_peek.columns)
                except Exception:
                    columns = []
                file_results.append({
                    "filename": f.filename,
                    "status": "unclassified",
                    "columns": columns,
                    "error": "Could not classify into any known role",
                })
                continue

            classified_files[classified_role] = str(dest_path)
            file_results.append({
                "filename": f.filename,
                "status": "classified",
                "classified_role": classified_role,
            })

        save_cached_classifications(cache)

        if not classified_files:
            raise HTTPException(
                status_code=400,
                detail={
                    "error": "None of the uploaded files could be classified",
                    "files": file_results,
                    "available_roles": list(registry_datasets.keys()),
                },
            )

        if mode == "merge":
            dashboard = get_engine().run(force=True)
            return {
                "success": True,
                "mode": "merge",
                "files": file_results,
                "dashboard": dashboard,
            }
        else:
            # Standalone: run analytics on all classified uploaded files together
            from analytics.column_mapper import run_column_mapper, load_persisted_mappings
            from analytics.kpi_executor import compute_kpis_from_registry, compute_charts_from_registry

            # Column mapping for each classified role
            role_dfs = {}
            for role, path in classified_files.items():
                try:
                    role_dfs[role] = pd.read_csv(path, encoding="utf-8-sig")
                except Exception as e:
                    logger.warning(f"Failed to read {path} for column mapping: {e}")

            existing_mappings = load_persisted_mappings()
            column_mappings = run_column_mapper(
                role_to_df=role_dfs,
                registry_datasets=registry_datasets,
                existing_mappings=existing_mappings,
                changed_roles=list(classified_files.keys()),
            )

            metrics = compute_kpis_from_registry(column_mappings, classified_files)
            chart_data = compute_charts_from_registry(column_mappings, classified_files)

            # Figure out which KPIs were skipped
            kpi_registry_path = _backend_dir / "analytics" / "kpi_registry.json"
            all_kpis = json.loads(kpi_registry_path.read_text(encoding="utf-8")).get("kpis", [])
            computed_ids = {m.get("id") for m in metrics}
            skipped = [
                {"id": k["id"], "name": k["name"], "reason": f"Requires dataset(s): {k['input']['datasets']}"}
                for k in all_kpis
                if k["id"] not in computed_ids
            ]

            # Build dataset_sources for attribution
            dataset_sources = {}
            for role, path in classified_files.items():
                dataset_sources[role] = {
                    "filename": Path(path).name,
                    "display_name": Path(path).stem,
                }

            # Build a full dashboard-shaped report so frontend can render it identically
            from analytics.analytics_engine import assemble_dashboard
            standalone_dashboard = {
                "generated_at": __import__("datetime").datetime.now().isoformat(),
                "from_cache": False,
                "change_type": "standalone",
                "metrics": metrics,
                "by_category": {},
                "count": len(metrics),
                "chart_data": chart_data,
                "charts": {},
                "dataset_sources": dataset_sources,
                "standalone_mode": True,
                "standalone_filenames": [f.filename for f in files if any(
                    r["filename"] == f.filename and r.get("status") == "classified"
                    for r in file_results
                )],
                "standalone_roles": list(classified_files.keys()),
                "skipped_kpis": skipped,
            }

            # Group metrics by category
            for m in metrics:
                cat = m.get("category", "other")
                standalone_dashboard["by_category"].setdefault(cat, []).append(m)

            # Persist the report
            report_id = str(uuid.uuid4())
            STANDALONE_REPORTS_DIR.mkdir(parents=True, exist_ok=True)
            report_path = STANDALONE_REPORTS_DIR / f"{report_id}.json"
            report_path.write_text(json.dumps(standalone_dashboard, indent=2, default=str), encoding="utf-8")

            # Set active mode to standalone
            _set_active_mode({
                "mode": "standalone",
                "report_id": report_id,
                "filenames": standalone_dashboard["standalone_filenames"],
                "roles": list(classified_files.keys()),
            })

            # Sync registry.db: wipe old entries, register only standalone files
            try:
                from context_manager import get_registry
                registry = get_registry()
                registry.clear_all_datasets()
                for role, path in classified_files.items():
                    registry.register_dataset(file_path=path, name=role, domain_tags=[role])
                # Also save metrics so chat agent can reference them
                for m in metrics:
                    registry.save_metric(
                        name=m.get("name", m.get("id", "")),
                        value=float(m.get("value", 0)) if isinstance(m.get("value"), (int, float)) else 0,
                        formatted=m.get("formatted", ""),
                        category=m.get("category", ""),
                        description=m.get("description", ""),
                    )
                logger.info(f"Registry.db synced with {len(classified_files)} standalone datasets")
            except Exception as e:
                logger.warning(f"Failed to sync registry.db for standalone mode: {e}")

            logger.info(f"Standalone report saved: {report_id} with {len(metrics)} metrics")

            return {
                "success": True,
                "mode": "standalone",
                "report_id": report_id,
                "files": file_results,
                "metrics": metrics,
                "chart_data": chart_data,
                "skipped_kpis": skipped,
                "available_roles": list(classified_files.keys()),
            }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Upload and analyze failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))


# ─── Metrics Endpoints ───────────────────────────────────────────────────────

@app.get("/metrics")
async def get_metrics(category: Optional[str] = None):
    """Get computed metrics/KPIs (uses analytics engine, falls back to registry)."""
    _import_modules()
    try:
        from analytics.analytics_engine import get_engine
        dashboard = get_engine().get_dashboard()
        metrics = dashboard.get("metrics", [])
        if category:
            metrics = [m for m in metrics if m.get("category") == category]
        return {"metrics": metrics}
    except Exception as e:
        logger.warning(f"Metrics endpoint error: {e}")
        try:
            registry = get_registry()
            metrics = registry.get_metrics(category=category)
            return {"metrics": metrics}
        except Exception:
            return {"metrics": [], "error": str(e)}


@app.get("/kpi-summary")
async def get_kpi_summary():
    """Get KPI summary for dashboard."""
    _import_modules()
    try:
        # Prefer analytics engine
        from analytics.analytics_engine import get_engine
        return get_engine().get_kpi_summary()
    except Exception:
        # Fallback to existing bootstrap
        try:
            bootstrap = get_bootstrap()
            if bootstrap:
                return bootstrap.get_kpi_summary()
        except Exception:
            pass
        return {"metrics": [], "by_category": {}, "count": 0}


# ─── Analytics Dashboard Endpoints ──────────────────────────────────────────

@app.get("/analytics-dashboard")
async def get_analytics_dashboard():
    """Get the complete analytics dashboard. If standalone mode is active, serve the standalone report."""
    _import_modules()
    try:
        # Check if standalone mode is active
        mode_data = _get_active_mode()
        if mode_data.get("mode") == "standalone":
            report_id = mode_data.get("report_id")
            report_path = STANDALONE_REPORTS_DIR / f"{report_id}.json"
            if report_path.exists():
                report = json.loads(report_path.read_text(encoding="utf-8"))
                report["standalone_mode"] = True
                return report
            else:
                # Report file missing, revert to main
                _set_active_mode({"mode": "main"})

        from analytics.analytics_engine import get_engine
        dashboard = get_engine().get_dashboard()
        dashboard["standalone_mode"] = False
        return dashboard
    except Exception as e:
        logger.exception(f"Analytics dashboard error: {e}")
        return {"metrics": [], "by_category": {}, "count": 0, "chart_data": {}, "charts": {}, "error": str(e)}


@app.get("/active-mode")
async def get_active_mode():
    """Get current dashboard mode (standalone vs main)."""
    return _get_active_mode()


@app.post("/restore-main-dashboard")
async def restore_main_dashboard():
    """Switch back from standalone mode to main multi-dataset dashboard.
    Re-runs the full analytics pipeline so registry.db is repopulated with main datasets."""
    _set_active_mode({"mode": "main"})

    # Re-run analytics so registry.db gets re-populated with main datasets
    # (_register_datasets_in_db is called inside the engine's schema/data paths)
    try:
        from analytics.analytics_engine import run_analytics
        run_analytics(force=True)
        logger.info("Restored main dashboard and re-synced registry.db")
    except Exception as e:
        logger.warning(f"Failed to re-run analytics on restore: {e}")

    return {"status": "restored", "mode": "main"}


@app.delete("/datasets/{filename:path}")
async def delete_dataset(filename: str):
    """Delete a dataset file from data/datasets/, clear it from caches, and re-run analytics."""
    _import_modules()
    datasets_dir = _agent_dir / "data" / "datasets"
    file_path = datasets_dir / filename

    # Security: prevent path traversal
    try:
        resolved = file_path.resolve()
        if not str(resolved).startswith(str(datasets_dir.resolve())):
            raise HTTPException(status_code=403, detail="Cannot delete files outside datasets directory")
    except Exception:
        raise HTTPException(status_code=403, detail="Invalid path")

    if not file_path.exists():
        raise HTTPException(status_code=404, detail=f"Dataset '{filename}' not found")

    # Delete the file
    file_path.unlink()
    logger.info(f"Deleted dataset: {filename}")

    # Clear from dataset_hashes.json
    hashes_path = _agent_dir / "data" / "saved_analytics" / "dataset_hashes.json"
    if hashes_path.exists():
        try:
            hashes = json.loads(hashes_path.read_text(encoding="utf-8"))
            hashes = {k: v for k, v in hashes.items() if not k.endswith(filename)}
            hashes_path.write_text(json.dumps(hashes, indent=2), encoding="utf-8")
        except Exception:
            pass

    # Clear from role_classifications.json
    classifications_path = _agent_dir / "data" / "saved_analytics" / "role_classifications.json"
    if classifications_path.exists():
        try:
            classifications = json.loads(classifications_path.read_text(encoding="utf-8"))
            classifications = {k: v for k, v in classifications.items()
                              if v.get("filename") != filename}
            classifications_path.write_text(json.dumps(classifications, indent=2), encoding="utf-8")
        except Exception:
            pass

    # Re-run analytics
    try:
        from analytics.analytics_engine import run_analytics
        result = run_analytics(force=True)
        return {
            "status": "deleted",
            "filename": filename,
            "metrics_count": result.get("count", 0),
        }
    except Exception as e:
        return {"status": "deleted", "filename": filename, "warning": f"Re-analysis failed: {e}"}


@app.post("/analytics-refresh")
async def refresh_analytics(force: bool = True):
    """Force re-check of dataset hashes and recompute changed analytics."""
    _import_modules()
    try:
        from analytics.analytics_engine import run_analytics
        result = run_analytics(force=force)
        return {
            "status": "refreshed",
            "change_type": result.get("change_type", "unknown"),
            "kpis_recomputed": result.get("kpis_recomputed", []),
            "from_cache": result.get("from_cache", False),
            "metrics_count": result.get("count", 0)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ─── Charts Endpoints ────────────────────────────────────────────────────────

@app.get("/charts")
async def get_charts():
    """Get all available charts organized by category."""
    _import_modules()
    try:
        bootstrap = get_bootstrap()
        if bootstrap:
            return {"charts": bootstrap.get_charts_by_category()}
        return {"charts": {}}
    except Exception as e:
        return {"charts": {}, "error": str(e)}


@app.get("/charts/{filename}")
async def get_chart(filename: str):
    """Serve a chart PNG file for the frontend dashboard."""
    chart_path = Path(DATA_DIR) / filename
    if not chart_path.exists():
        raise HTTPException(status_code=404, detail="Chart not found")
    return FileResponse(path=str(chart_path), media_type="image/png", filename=filename)


@app.get("/charts/list")
async def list_charts():
    """List all chart files."""
    try:
        tools_dir = _agent_dir / "tools"
        sys.path.insert(0, str(tools_dir))
        from chart_renderer import list_existing_charts
        charts = list_existing_charts()
        return {"charts": charts}
    except Exception as e:
        # Fallback: scan directory
        charts = []
        chart_dir = Path(DATA_DIR)
        if chart_dir.exists():
            for f in chart_dir.glob("*.png"):
                charts.append({"filename": f.name, "path": str(f)})
        return {"charts": charts}


@app.get("/charts/{filename}")
async def get_chart(filename: str):
    """Get a specific chart file."""
    chart_path = Path(DATA_DIR) / filename
    
    if not chart_path.exists():
        raise HTTPException(status_code=404, detail="Chart not found")
    
    return FileResponse(
        path=str(chart_path),
        media_type="image/png",
        filename=filename
    )


@app.get("/charts/{filename}/base64")
async def get_chart_base64(filename: str):
    """Get chart as base64 encoded data."""
    try:
        tools_dir = _agent_dir / "tools"
        sys.path.insert(0, str(tools_dir))
        from chart_renderer import load_existing_chart
        chart = load_existing_chart(filename)
        
        if not chart:
            raise HTTPException(status_code=404, detail="Chart not found")
        
        return chart
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ─── Schema Endpoints ────────────────────────────────────────────────────────

@app.get("/schema-summary")
async def get_schema_summary():
    """Get natural language schema summary for all datasets."""
    _import_modules()
    try:
        registry = get_registry()
        summary = registry.get_schema_summary()
        return {"summary": summary}
    except Exception as e:
        return {"summary": "", "error": str(e)}


# ─── Session Management ──────────────────────────────────────────────────────

@app.get("/sessions/{session_id}")
async def get_session(session_id: str):
    """Get session history."""
    if session_id not in sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    
    return sessions[session_id]


@app.delete("/sessions/{session_id}")
async def clear_session(session_id: str):
    """Clear session history."""
    if session_id in sessions:
        del sessions[session_id]
    return {"status": "cleared"}


# ─── Run Server ──────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn
    print(f"Starting server on {API_HOST}:{API_PORT}")
    print(f"Data directory: {DATA_DIR}")
    uvicorn.run(
        "main:app",
        host=API_HOST,
        port=API_PORT,
        reload=True
    )
