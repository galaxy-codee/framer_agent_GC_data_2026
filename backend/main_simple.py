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
    
    # Initialize dataset registry
    registry = initialize_registry(DATA_DIR)
    logger.info(f"✅ Loaded {len(registry.datasets)} datasets")
    
    # Log dataset summary
    for name, meta in registry.datasets.items():
        logger.info(f"  - {name}: {meta['rows']} rows, {len(meta['columns'])} cols")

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

@app.post("/chat", response_model=ChatResponse)
async def chat(request: ChatRequest):
    """Main chat endpoint"""
    session_id = request.session_id or str(uuid.uuid4())
    logger.info(f"📨 Chat request: '{request.message[:100]}...' (session: {session_id[:8]})")
    
    try:
        # Run planner
        from planner import run_planner
        result = run_planner(request.message)
        
        logger.info(f"✅ Response generated: {len(result['answer'])} chars")
        artifacts = result.get("artifacts", [])
        logger.info(f"📊 Artifacts: {len(artifacts)}")
        for i, art in enumerate(artifacts):
            logger.info(f"   {i+1}. type={art.get('type')}, title={art.get('title')}, data_len={len(art.get('data', [])) if isinstance(art.get('data'), list) else 'N/A'}")
        
        return ChatResponse(
            response=result["answer"],
            session_id=session_id,
            artifacts=artifacts,
            suggestions=result.get("suggestions", [])
        )
        
    except Exception as e:
        logger.error(f"❌ Chat error: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    port = int(os.getenv("PORT", 8000))
    logger.info(f"🌐 Starting server on port {port}")
    uvicorn.run(app, host="0.0.0.0", port=port)
