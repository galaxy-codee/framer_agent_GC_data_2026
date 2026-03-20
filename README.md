# Frammer Agent

Analytics platform with an LLM-powered chat agent. Upload CSV datasets, get automated analytics dashboards, and ask questions about your data via natural language.

## Architecture

- **Frontend** — Next.js dashboard with analytics views, data explorer with dataset lineage, and chat interface
- **Backend** — FastAPI server (`backend/main.py`)
- **Analytics Engine** — Auto-detects dataset roles (pattern matching + LLM fallback), maps columns, computes KPIs, generates charts
- **Chat Agent** — Planner-based flow: user query → LLM planning → code generation → sandboxed execution → reflexion debug loop (up to 3 retries)
- **LLM** — All calls route through Groq (`llm/groq_client.py`) using Llama models

## Quick Start

```bash
# Install dependencies
pip install -r requirements.txt
cd frontend && npm install

# Set API key
export GROQ_API_KEY=your_key

# Start backend (port 8000)
python -m uvicorn backend.main:app --reload

# Start frontend (port 3000)
cd frontend && npm run dev
```

## Key Features

- **Dataset Upload** — CSV upload with merge or standalone analysis modes
- **LLM Role Classification** — Classifies datasets by content, not filename
- **Auto Analytics** — KPI computation, chart generation, change detection
- **Chat Agent** — Ask questions about your data, get code-generated answers with charts
- **Dataset Lineage** — Track source files, role mappings, and merge relationships
