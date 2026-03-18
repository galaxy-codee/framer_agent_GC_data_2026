"""
Main FastAPI server with simple architecture
"""
import sys
from pathlib import Path

# Setup paths FIRST - before any local imports
_backend_dir = Path(__file__).parent
sys.path.insert(0, str(_backend_dir))  # For backend modules (dataset_registry, planner, etc.)
sys.path.insert(0, str(_backend_dir.parent))  # For project root (config, llm)

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
import uvicorn
import os
import uuid
from datetime import datetime
import logging
import json
from dotenv import load_dotenv

# Load environment variables
env_path = Path(__file__).parent.parent / ".env"
load_dotenv(env_path)

# ═══════════════════════════════════════════════════════════════════════════════
# CONFIGURATION FLAGS
# ═══════════════════════════════════════════════════════════════════════════════

# If True: On startup, compute ALL KPIs and analytics fresh (ignores hash/cache)
# If False: Uses smart caching - only recomputes if dataset changed
FORCE_COMPUTE_ON_STARTUP = True

# ═══════════════════════════════════════════════════════════════════════════════

# Setup logging
log_dir = Path(__file__).parent.parent / "logs"
log_dir.mkdir(exist_ok=True)

# Clear old logs
for old_log in log_dir.glob("backend_*.log"):
    old_log.unlink()

log_file = log_dir / f"backend_{datetime.now().strftime('%Y%m%d_%H%M%S')}.log"
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s | %(levelname)-8s | %(message)s',
    datefmt='%H:%M:%S',
    handlers=[
        logging.FileHandler(log_file),
        logging.StreamHandler()
    ]
)
logger = logging.getLogger(__name__)

# Initialize app
app = FastAPI(title="Frammer AI Agent")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Request/Response models
class ChatRequest(BaseModel):
    message: str
    session_id: str | None = None

class ChatResponse(BaseModel):
    response: str
    session_id: str
    artifacts: list[dict] = []
    suggestions: list[str] = []

# Initialize registry on startup
from dataset_registry import initialize_registry
from config import DATA_DIR

@app.on_event("startup")
async def startup():
    logger.info("🚀 Starting Frammer AI Agent...")
    logger.info(f"📁 Data directory: {DATA_DIR}")
    logger.info(f"⚙️  FORCE_COMPUTE_ON_STARTUP = {FORCE_COMPUTE_ON_STARTUP}")

    # Initialize dataset registry
    registry = initialize_registry(DATA_DIR)
    logger.info(f"✅ Loaded {len(registry.datasets)} datasets")

    # Log dataset summary
    for name, meta in registry.datasets.items():
        logger.info(f"  - {name}: {meta['rows']} rows, {len(meta['columns'])} cols")

    # Run analytics pipeline
    try:
        from analytics.analytics_engine import run_analytics
        # If FORCE_COMPUTE_ON_STARTUP is True, force=True skips cache/hash checks
        result = run_analytics(force=FORCE_COMPUTE_ON_STARTUP)
        change = result.get("change_type", "unknown")
        cached = result.get("from_cache", False)
        count = result.get("count", 0)
        if cached:
            logger.info(f"📊 Analytics: {count} metrics loaded from cache")
        else:
            logger.info(f"📊 Analytics: {count} metrics computed fresh (change_type={change})")
    except Exception as e:
        logger.warning(f"⚠️ Analytics engine failed: {e}")

@app.get("/health")
async def health():
    return {"status": "healthy"}

@app.get("/datasets")
async def list_datasets():
    """List all available datasets"""
    from dataset_registry import get_registry
    registry = get_registry()
    return {
        "datasets": [
            {
                "name": name,
                "rows": meta["rows"],
                "columns": meta["columns"]
            }
            for name, meta in registry.datasets.items()
        ]
    }

# ─── Analytics Endpoints ─────────────────────────────────────────────────────

@app.get("/metrics")
async def get_metrics():
    """Get all computed KPI metrics. Frontend KPICards.tsx calls this."""
    try:
        from analytics.analytics_engine import get_engine
        dashboard = get_engine().get_dashboard()
        return {"metrics": dashboard.get("metrics", [])}
    except Exception as e:
        logger.warning(f"Metrics endpoint error: {e}")
        return {"metrics": []}


@app.get("/kpi-summary")
async def get_kpi_summary():
    """Get KPI summary grouped by category."""
    try:
        from analytics.analytics_engine import get_engine
        return get_engine().get_kpi_summary()
    except Exception as e:
        return {"metrics": [], "by_category": {}, "count": 0}


@app.get("/analytics-dashboard")
async def get_analytics_dashboard():
    """Get the complete analytics dashboard (KPIs + chart data + chart list).
    This single endpoint gives the frontend everything it needs."""
    try:
        from analytics.analytics_engine import get_engine
        return get_engine().get_dashboard()
    except Exception as e:
        logger.error(f"Analytics dashboard error: {e}")
        return {"metrics": [], "by_category": {}, "count": 0, "chart_data": {}, "charts": {}}


@app.post("/analytics-refresh")
async def refresh_analytics():
    """Force re-check datasets and recompute analytics."""
    try:
        from analytics.analytics_engine import run_analytics
        result = run_analytics(force=True)
        return {
            "status": "refreshed",
            "change_type": result.get("change_type", "unknown"),
            "kpis_recomputed": result.get("kpis_recomputed", []),
            "from_cache": result.get("from_cache", False),
            "metrics_count": result.get("count", 0)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ─── KPI Registry Endpoints (Modular System) ─────────────────────────────────

@app.get("/kpi-registry")
async def get_kpi_registry():
    """Get the full KPI registry - all KPI definitions and available functions."""
    try:
        from analytics.kpi_executor import get_kpi_executor
        executor = get_kpi_executor()
        return {
            "kpis": executor.list_kpis(),
            "charts": executor.list_charts(),
            "categories": executor.list_categories(),
            "kpi_functions": executor.list_kpi_functions()
        }
    except Exception as e:
        logger.error(f"KPI registry error: {e}")
        return {"kpis": [], "charts": [], "categories": [], "kpi_functions": []}


@app.get("/kpi-registry/kpis")
async def list_kpis(category: str | None = None):
    """List all KPI definitions, optionally filtered by category."""
    try:
        from analytics.kpi_executor import get_kpi_executor
        return {"kpis": get_kpi_executor().list_kpis(category)}
    except Exception as e:
        return {"kpis": []}


@app.get("/kpi-registry/kpis/{kpi_id}")
async def get_kpi_definition(kpi_id: str):
    """Get a single KPI definition by ID."""
    try:
        from analytics.kpi_executor import get_kpi_executor
        kpi = get_kpi_executor().get_kpi_by_id(kpi_id)
        if kpi:
            return kpi
        raise HTTPException(status_code=404, detail=f"KPI '{kpi_id}' not found")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/kpi-registry/categories")
async def list_kpi_categories():
    """List all KPI categories."""
    try:
        from analytics.kpi_executor import get_kpi_executor
        return {"categories": get_kpi_executor().list_categories()}
    except Exception as e:
        return {"categories": []}


@app.get("/kpi-registry/formula-types")
async def list_kpi_functions_endpoint():
    """List all available KPI functions."""
    try:
        from analytics.kpi_executor import get_kpi_executor
        return {"kpi_functions": get_kpi_executor().list_kpi_functions()}
    except Exception as e:
        return {"kpi_functions": []}


@app.get("/kpi-registry/functions/{function_name}")
async def get_kpi_function_info(function_name: str):
    """Get detailed info about a KPI function (from its docstring)."""
    try:
        from analytics.kpi_executor import get_kpi_executor
        info = get_kpi_executor().get_kpi_function_info(function_name)
        if info:
            return info
        raise HTTPException(status_code=404, detail=f"Function '{function_name}' not found")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/frontend-compute")
async def get_frontend_compute():
    """Get the frontend_compute.json config - what KPIs/charts are computed for frontend."""
    try:
        from analytics.kpi_executor import get_kpi_executor
        return get_kpi_executor().get_frontend_compute_config()
    except Exception as e:
        return {"kpis": [], "charts": []}


@app.get("/kpi-registry/all")
async def get_full_kpi_registry():
    """Get the FULL kpi_registry.json - all KPIs/charts (the library)."""
    try:
        from analytics.kpi_executor import get_kpi_executor
        return get_kpi_executor().load_registry()
    except Exception as e:
        return {"kpis": [], "chart_data": []}


@app.get("/charts/{filename}")
async def get_chart(filename: str):
    """Serve a chart PNG file. Frontend loads these as <img> src."""
    from fastapi.responses import FileResponse
    chart_path = Path(DATA_DIR) / filename
    if not chart_path.exists():
        raise HTTPException(status_code=404, detail="Chart not found")
    return FileResponse(path=str(chart_path), media_type="image/png", filename=filename)


# ─── Chat Endpoint ──────────────────────────────────────────────────────────

@app.post("/chat", response_model=ChatResponse)
async def chat(request: ChatRequest):
    """Main chat endpoint"""
    session_id = request.session_id or str(uuid.uuid4())
    logger.info(f"Chat request: {request.message[:100]}... (session: {session_id[:8]})")
    
    try:
        # Get session memory
        from conversation_memory import get_session_memory
        session_memory = get_session_memory(session_id)
        
        # Get conversation context for the planner
        conversation_context = session_memory.get_context_for_llm(include_last_n=5)
        
        # Run planner with context
        from planner import run_planner
        result = run_planner(request.message, conversation_context=conversation_context)
        
        # Extract key findings from result
        key_findings = []
        if result.get("answer"):
            # First sentence is usually the key finding
            first_sentence = result["answer"].split('.')[0]
            if len(first_sentence) > 10:
                key_findings.append(first_sentence)
        
        # Extract datasets used
        datasets_used = result.get("datasets_used", [])
        
        # Extract chart titles
        charts_created = []
        for artifact in result.get("artifacts", []):
            if artifact.get("type") == "chart" and artifact.get("title"):
                charts_created.append(artifact["title"])
        
        # Store this turn in memory
        session_memory.add_turn(
            user_query=request.message,
            assistant_response=result["answer"],
            datasets_used=datasets_used,
            charts_created=charts_created,
            key_findings=key_findings
        )
        
        # Generate smart follow-up suggestions based on context
        suggestions = result.get("suggestions", [])
        if not suggestions:
            suggestions = generate_followup_suggestions(
                query=request.message,
                datasets_used=datasets_used,
                charts_created=charts_created,
                session_memory=session_memory
            )
        
        artifacts = result.get("artifacts", [])
        logger.info(f"Response: {len(result['answer'])} chars, {len(artifacts)} artifacts")
        
        return ChatResponse(
            response=result["answer"],
            session_id=session_id,
            artifacts=artifacts,
            suggestions=suggestions
        )
        
    except Exception as e:
        logger.error(f"Chat error: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))


def generate_followup_suggestions(query: str, datasets_used: list, charts_created: list, session_memory) -> list:
    """Generate contextual follow-up suggestions based on conversation"""
    suggestions = []
    
    # Based on what we just analyzed
    if datasets_used:
        ds = datasets_used[0]
        if "user" in ds.lower():
            suggestions.append("Show me the bottom 5 users")
            suggestions.append("Compare this with the previous month")
        elif "channel" in ds.lower():
            suggestions.append("Which channel has the highest growth?")
            suggestions.append("Show channel-wise monthly trend")
        elif "month" in ds.lower():
            suggestions.append("Forecast the next 3 months")
            suggestions.append("Which month had the highest activity?")
    
    # Based on chart created
    if charts_created:
        if any("bar" in c.lower() for c in charts_created):
            suggestions.append("Show this as a pie chart instead")
        suggestions.append("Explain these results in more detail")
    
    # Based on conversation history
    if len(session_memory.turns) > 0:
        suggestions.append("Compare this with my previous analysis")
    
    # Default suggestions
    if not suggestions:
        suggestions = [
            "What datasets do you have?",
            "Show me the top performers",
            "Create a monthly trend chart"
        ]
    
    return suggestions[:3]

if __name__ == "__main__":
    port = int(os.getenv("PORT", 8000))
    logger.info(f"🌐 Starting server on port {port}")
    uvicorn.run(app, host="0.0.0.0", port=port)
