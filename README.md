# Frammer Agent 🤖

An agentic AI-powered data analysis assistant for Frammer AI's media publishing analytics platform.

## Features

- **📊 Multi-Tab Dashboard**: Overview KPIs, interactive charts (Recharts), data explorer
- **🤖 AI Chat Assistant**: Sliding panel with elegant design, natural language data analysis
- **🧠 Full Agentic Pipeline**: Planning → Code Generation → Execution → Narration
- **🔄 Dataset-Agnostic**: No hardcoded column names - all schema discovery at runtime
- **📈 Dynamic Visualization**: Agent generates chart data, frontend renders with Recharts
- **🔧 Modular LLM**: Swap models/providers by editing one file
- **✨ Modern UI**: Next.js + Tailwind CSS with glass morphism, animations, dark theme

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                              USER INTERFACE                                     │
│                         Next.js + Tailwind + Recharts                           │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌────────────────────────┐  │
│  │  📊 Overview │  │  📈 Charts   │  │  🗃️ Data    │  │  🤖 AI Chat Panel      │  │
│  │  KPI Cards  │  │  Recharts   │  │  Explorer   │  │  Natural Language     │  │
│  └─────────────┘  └─────────────┘  └─────────────┘  └───────────┬────────────┘  │
└─────────────────────────────────────────────────────────────────┼──────────────┘
                                                                  │
                                                     POST /chat   │
                                                                  ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                              FASTAPI BACKEND                                    │
│                                                                                 │
│   ╔═══════════════════════════════════════════════════════════════════════╗    │
│   ║                  🧠 ReAct AGENT ORCHESTRATOR (LangGraph)               ║    │
│   ║                                                                          ║    │
│   ║  ┌────────────────────────────────────────────────────────────────────┐ ║    │
│   ║  │                     PLANNING AGENT (Main Loop)                      │ ║    │
│   ║  │                  Uses: llama-3.3-70b (Thinking Model)               │ ║    │
│   ║  │                                                                      │ ║    │
│   ║  │  1. Analyze user query                                              │ ║    │
│   ║  │  2. Search relevant datasets/columns (semantic search)              │ ║    │
│   ║  │  3. Decide what tools to call                                       │ ║    │
│   ║  │  4. Iterate until enough info gathered                              │ ║    │
│   ║  └───────────────────────┬──────────────────────────────────────────  ┘ ║    │
│   ║                          │                                               ║    │
│   ║                          ▼                                               ║    │
│   ║  ┌────────────────────────────────────────────────────────────────────┐ ║    │
│   ║  │                          TOOL EXECUTOR                              │ ║    │
│   ║  │                                                                      │ ║    │
│   ║  │  Available Tools:                                                   │ ║    │
│   ║  │  • execute_code(description, requirements)                          │ ║    │
│   ║  │      → Code Agent generates & runs Python                           │ ║    │
│   ║  │      → Returns chart data / aggregated results                      │ ║    │
│   ║  │      → Uses: llama-3.1-8b (Fast Model)                              │ ║    │
│   ║  │      → Auto-retry on error (escalates to 70b if needed)              │ ║    │
│   ║  │                                                                      │ ║    │
│   ║  │  • search_columns(query)                                            │ ║    │
│   ║  │      → Semantic search using sentence-transformers                  │ ║    │
│   ║  │      → Finds relevant columns across all datasets                   │ ║    │
│   ║  │                                                                      │ ║    │
│   ║  │  • get_sample(dataset_id, limit)                                    │ ║    │
│   ║  │      → Returns sample rows for data inspection                      │ ║    │
│   ║  └───────────────────────┬──────────────────────────────────────────  ┘ ║    │
│   ║                          │                                               ║    │
│   ║                          │  (Loop back to Planning Agent)               ║    │
│   ║                          ▼                                               ║    │
│   ║  ┌────────────────────────────────────────────────────────────────────┐ ║    │
│   ║  │                      SYNTHESIS AGENT                                │ ║    │
│   ║  │                  Uses: llama-3.3-70b (Thinking Model)               │ ║    │
│   ║  │                                                                      │ ║    │
│   ║  │  • Combines all tool results                                        │ ║    │
│   ║  │  • Generates natural language insights                              │ ║    │
│   ║  │  • NO CODE SHOWN (internal only)                                    │ ║    │
│   ║  │  • Returns chart data for frontend rendering                        │ ║    │
│   ║  └────────────────────────────────────────────────────────────────────┘ ║    │
│   ╚═══════════════════════════════════════════════════════════════════════╝    │
│                                                                                 │
│   ┌───────────────────────────────────────────────────────────────────────┐    │
│   │                         SUPPORT LAYER                                  │    │
│   │  ┌─────────────────┐   ┌─────────────────┐   ┌─────────────────────┐  │    │
│   │  │  📁 DATA REGISTRY │  │  ⚡ CODE SANDBOX  │  │  🔗 GROQ LLM CLIENT  │  │    │
│   │  │  • Load CSVs    │  │  • subprocess    │  │  • groq_client.py   │  │    │
│   │  │  • Profile cols │  │  • 30s timeout   │  │  • FAST: 8b-instant │  │    │
│   │  │  • Embeddings   │  │  • Error loop    │  │  • THINK: 70b       │  │    │
│   │  └─────────────────┘  └─────────────────┘  └─────────────────────┘  │    │
│   └───────────────────────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────────────────────────┘
```

## Query Processing Flow (ReAct Loop)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│  USER: "Plot monthly forecast using SARIMAX"                                 │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       ▼
                        ┌──────────────────────────┐
                        │   🧠 PLANNING AGENT       │
                        │   Iteration 1             │
                        │                           │
                        │  Thought: "Need to find   │
                        │   time series data"       │
                        │  Action: search_columns   │
                        └────────────┬──────────────┘
                                     ▼
                        ┌──────────────────────────┐
                        │   🔧 TOOL: search_columns │
                        │   Returns: monthly.csv    │
                        │   Columns: date, processed│
                        └────────────┬──────────────┘
                                     │ (Back to planning)
                                     ▼
                        ┌──────────────────────────┐
                        │   🧠 PLANNING AGENT       │
                        │   Iteration 2             │
                        │                           │
                        │  Thought: "Found data,    │
                        │   need to run SARIMAX"    │
                        │  Action: execute_code     │
                        └────────────┬──────────────┘
                                     ▼
                        ┌──────────────────────────┐
                        │   🔧 TOOL: execute_code   │
                        │   • Generates Python      │
                        │   • Runs SARIMAX          │
                        │   • Returns chart_data    │
                        └────────────┬──────────────┘
                                     │ (Back to planning)
                                     ▼
                        ┌──────────────────────────┐
                        │   🧠 PLANNING AGENT       │
                        │   Iteration 3             │
                        │                           │
                        │  Thought: "Got results,   │
                        │   ready to synthesize"    │
                        │  Action: synthesize       │
                        └────────────┬──────────────┘
                                     ▼
                        ┌──────────────────────────┐
                        │   📝 SYNTHESIS AGENT      │
                        │                           │
                        │  • Analyzes all results   │
                        │  • Writes insights        │
                        │  • Returns to user        │
                        └────────────┬──────────────┘
                                     ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│  RESPONSE:                                                                    │
│  "I've generated a 6-month forecast... The model predicts growth of..."     │
│                                                                               │
│  ARTIFACTS: [{"type": "line", "data": [...], "title": "Forecast"}]          │
└──────────────────────────────────────────────────────────────────────────────┘
```
                        │  Generates Python:       │
                        │  df.groupby('Channel')   │
                        │  result_chart_data = {}  │
                        │                          │
                        │  (Code is NEVER shown)   │
                        └────────────┬─────────────┘
                                     ▼
                        ┌──────────────────────────┐
                        │    ⚙️ SANDBOX EXECUTOR    │
                        │                          │
                        │  • Runs in subprocess    │
                        │  • 60s timeout           │
                        │  • If error: retry 3x    │
                        │                          │
                        │  Returns:                │
                        │  - chart_data for React  │
                        │  - metrics computed      │
                        └────────────┬─────────────┘
                                     ▼
                        ┌──────────────────────────┐
                        │    📝 NARRATION AGENT     │
                        │                          │
                        │  "Channel A has 3.2x     │
                        │   higher efficiency..."  │
                        │                          │
                        │  (Business language)     │
                        └────────────┬─────────────┘
                                     ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│  RESPONSE:                                                                    │
│  {                                                                            │
│    "response": "Channel A shows the highest efficiency at 41.2...",          │
│    "artifacts": [{ "type": "chart", "data": { labels: [...] } }],            │
│    "suggestions": ["Compare with last quarter", ...]                          │
│  }                                                                            │
│                                                                               │
│  Frontend renders chart with Recharts - NO images, pure React components     │
└──────────────────────────────────────────────────────────────────────────────┘
```

## Directory Structure

```
frammer_agent/
├── frontend/                 # Next.js 14 App
│   ├── src/
│   │   ├── app/
│   │   │   ├── layout.tsx    # Root layout (dark theme)
│   │   │   └── page.tsx      # Main dashboard + chat
│   │   └── styles/
│   │       └── globals.css   # Tailwind CSS
│   ├── package.json
│   └── tailwind.config.ts
│
├── backend/
│   ├── simple_server.py      # FastAPI server (run this!)
│   │   ├── DataRegistry      # Load & profile datasets
│   │   ├── AgentOrchestrator # Planning → Code → Narration
│   │   └── API endpoints     # /chat, /datasets, /kpis
│   ├── orchestrator/         # (Alternative LangGraph impl)
│   ├── context_manager/      # Dataset registry
│   ├── code_agent/           # Code generation
│   └── narration/            # Insight generation
│
├── llm/
│   └── groq_client.py        # ALL LLM calls (modular, swap-ready)
│
├── tools/
│   ├── file_ingest.py        # File upload handling
│   └── chart_renderer.py     # Chart utilities
│
├── config.py                 # Configuration
├── requirements.txt          # Python dependencies
├── .env.example              # Environment template
└── README.md                 # This file
```

## Quick Start

### 1. Create Conda Environment

```bash
conda create -n frammer_agent python=3.11 -y
conda activate frammer_agent
```

### 2. Install Backend Dependencies

```bash
cd frammer_agent
pip install -r requirements.txt
```

### 3. Configure API Key

```bash
cp .env.example .env
# Edit .env and add: GROQ_API_KEY=your_key_here
```

Get a free Groq API key at: https://console.groq.com/

### 4. Start Backend (Terminal 1)

```bash
cd frammer_agent/backend
python simple_server.py
```

Server runs at `http://localhost:8000`

### 5. Start Frontend (Terminal 2)

```bash
cd frammer_agent/frontend
npm install
npm run dev
```

UI opens at `http://localhost:3000`

## Example Queries

The AI can handle:

### Simple Questions (Direct Answer)
- "What's the overall publish rate?"
- "How many channels have 0 published videos?"
- "What's the amplification ratio?"

### Analysis Requests (Code Execution)
- "Show me monthly trends"
- "Compare top 5 channels by volume"
- "Which users have the highest publish rate?"

### New KPI/Chart Generation
- "Plot channel efficiency (uploads per publish)"
- "Create a chart showing processing time by output type"
- "Calculate and visualize the correlation between upload volume and publish rate"

## API Reference

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/health` | GET | Health check |
| `/chat` | POST | Main chat endpoint (returns response + artifacts) |
| `/datasets` | GET | List all available datasets |
| `/datasets/{name}/preview` | GET | Preview dataset rows |
| `/kpis` | GET | Get computed KPIs |
| `/schema` | GET | Full schema for all datasets |

## Troubleshooting

### "Backend not running"
```bash
cd frammer_agent/backend
python simple_server.py
```

### "GROQ_API_KEY not set"
Create `.env` file in `frammer_agent/` with:
```
GROQ_API_KEY=your_key_here
```

### Charts not rendering
- Ensure the agent returns proper `chart_data` structure
- Check browser console for errors
- Verify Recharts is installed: `npm install recharts`

## License

MIT License
