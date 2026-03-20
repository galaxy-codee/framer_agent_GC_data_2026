# Frammer Agentic AI Platform 🤖

A comprehensive AI data analysis platform built for media publishing analytics. It automatically processes your data, computes business metrics, and serves them to a live dashboard — with zero manual configuration.

Powered by **Groq AI** (`llama-3.1-8b-instant` for fast tasks, `llama-3.3-70b-versatile` for deep thinking) and a modular pipeline built in Python.

---

## 🚀 How to Initialize the Codebase (Step by Step)

### Step 1: Set up your Python environment
```bash
conda create -n frammer_agent python=3.12 -y
conda activate frammer_agent
pip install -r requirements.txt
```

### Step 2: Add your API key
```bash
# Copy the example file
cp .env.example .env
```
Now open `.env` and fill in your key:
```ini
GROQ_API_KEY=gsk_your_key_here
```

### Step 3: Add your CSV data files
Drop your raw CSV files into:
```
data/datasets/
```
> The system will automatically figure out what each file contains — you don't need to rename them or configure anything.

### Step 4: Start the Backend
```bash
cd backend
python main.py
```
> Wait for `Application startup complete` in the terminal. The analytics engine will run automatically on boot. API is at `http://localhost:8000`.

### Step 5: Start the Frontend (Dashboard)
```bash
cd frontend
npm install
npm run dev
```
> Open `http://localhost:3000` in your browser.

---

## 🧠 Pipeline 1: RAG Pipeline (How the AI Answers Questions)

When you type a question in the chat, the system does NOT just guess. It actively searches your data schema to understand your data before answering.

![RAG Pipeline Workflow](rag_pipeline.png)

```mermaid
graph TD
    User([👤 User]) -->|1. Sends a question| API[FastAPI Server]
    API --> Mem[Conversation Memory]
    Mem -->|2. Adds past context| ContextMgr

    subgraph ContextMgr["🔍 Context Manager (ChromaDB)"]
        Embed[all-MiniLM-L6-v2 Embeddings]
        VecDB[(ChromaDB\ncolumn_embeddings)]
        Embed --> VecDB
    end

    ContextMgr -->|3. Finds relevant\ncolumns & datasets| Planner[Planner / Query Router]
    Planner -->|4. Classifies intent| LLM{Groq AI\nllama-3.1-8b}

    LLM -->|5. simple question| DirectAnswer([Direct Answer])
    LLM -->|5. needs data work| CodeAgent[Code Agent\nexecutor.py]

    CodeAgent -->|6. Writes Python| Sandbox[Execution Sandbox]
    Sandbox -->|7. Runs on your CSVs| DataResult[Data Results]
    DataResult -->|8. Synthesized answer| User
```

**In plain words:**
1. Your question arrives at the server
2. Past conversation is retrieved so the AI remembers context
3. ChromaDB searches across all dataset schemas to find *relevant columns*
4. The Planner AI decides: is this a simple question or does it need code?
5. If it needs data work, the Code Agent writes and runs Python to compute the answer
6. The result is streamed back to you with a clear explanation

---

## 📊 Pipeline 2: Multiple Dataset Pipeline (How Analytics Are Built)

When the server starts, it automatically processes ALL your CSV files and computes KPIs for the dashboard. This is a fully automated, multi-stage pipeline.

![Multiple Dataset Pipeline](multi_dataset_pipeline.png)

```mermaid
graph LR
    CSVs[("📂 Multiple\nCSV Files")] --> RC

    subgraph Step1["Step 1: Role Classifier"]
        RC["Role Classifier\nrole_classifier.py\n\n• Pattern match first\n• LLM fallback\n• Caches results"]
    end

    RC -->|"channel_platform.csv → channel_platform\ncombined_data.csv → user_summary"| CM

    subgraph Step2["Step 2: Column Mapper"]
        CM["Column Mapper\ncolumn_mapper.py\n\n• One LLM call per dataset\n• Maps 'Uploaded Count' → uploaded_count\n• Saves to column_mappings.json"]
    end

    CM -->|Semantic column names| Merger

    subgraph Step3["Step 3: Merger"]
        Merger["CSV Merger\nmerger.py\n\n• Groups files by role\n• Sums integers & durations\n• Handles extra columns\n• Saves to data/merged/"]
    end

    Merger -->|Clean, merged DataFrames| KPIExec

    subgraph Step4["Step 4: KPI Executor"]
        KPIExec["KPI Executor\nkpi_executor.py\n\n• Reads kpi_registry.json\n• Calls named Python functions\n• Computes all metrics & chart data"]
    end

    KPIExec -->|Metrics & Chart JSON| Dashboard["📊 analytics_dashboard.json\n→ frontend/public/data/"]
    Dashboard -->|Reads full KPI data| RecEngine["🎯 Recommendation Engine\nrec_engine/engine.py\n\n• Calls Groq AI (think_complete)\n• Generates 4-8 strategic recommendations\n• Caches by MD5 hash (avoids redundant LLM calls)"]

    subgraph Cache["💾 Cache System"]
        H[dataset_hashes.json]
        M[column_mappings.json]
        R[role_classifications.json]
    end

    Step1 -. "reads/writes" .-> Cache
    Step2 -. "reads/writes" .-> Cache
    Step3 -. "reads" .-> Cache
```

**In plain words:**
1. **Role Classifier** — looks at each CSV and decides what it is (e.g. "this is a channel performance report"). Uses filename patterns first; if that fails, sends data to the AI to classify.
2. **Column Mapper** — reads the actual column headers and maps them to standard names (e.g. `"Uploaded video count"` → `uploaded_count`). Uses the AI for this, and saves results so it doesn't repeat the work.
3. **CSV Merger** — if you have multiple files of the same type (e.g. 2 months of channel data), it merges them by summing counts and durations.
4. **KPI Executor** — reads a JSON registry of KPI formulas and calls the matching Python function for each metric. Then saves all chart-ready JSON files.
5. **Result** — the final `analytics_dashboard.json` is served to the Next.js frontend.
6. **Recommendation Engine** — reads the completed dashboard JSON, sends all KPI values + chart trends to the Groq AI, and gets back 4–8 strategic business recommendations (e.g. "Channel X has a low publish rate — prioritize it"). Results are cached: if your data hasn't changed, the AI is NOT called again.

---

## 🔧 Every Component Explained (Short Words)

| File / Folder | What it does |
|---|---|
| `backend/main.py` | The front door. Starts the FastAPI server and runs the analytics engine on boot. |
| `backend/planner.py` | Reads your chat message and decides which agent should handle it. |
| `backend/dataset_registry.py` | Scans `data/datasets/`, loads all CSVs, and stores their column names in memory. |
| `backend/conversation_memory.py` | Remembers your chat history for the current session so answers stay in context. |
| `backend/session.py` | Manages user sessions and bootstraps data on first connection. |
| `backend/context_manager/registry.py` | The central "database" of all known datasets and column metadata. |
| `backend/context_manager/retrieval.py` | Semantic search: finds which dataset columns are relevant to your question. Uses ChromaDB + sentence-transformers. |
| `backend/analytics/analytics_engine.py` | The boss of the analytics pipeline. Runs all steps in order, detects data changes, uses cache to skip unnecessary work. |
| `backend/analytics/role_classifier.py` | Figures out what each CSV file is (e.g. "this is user-level data"). Pattern match OR AI fallback. |
| `backend/analytics/column_mapper.py` | Translates weird/inconsistent column headers into standard names using the AI. Runs only when data changes. |
| `backend/analytics/merger.py` | Combines multiple CSVs of the same type into one clean file. Smart about sums vs. text fields. |
| `backend/analytics/kpi_executor.py` | Runs each KPI formula from the registry file and returns numbers + chart data. |
| `backend/analytics/kpi_functions.py` | The actual math: Python functions for every KPI (totals, rates, percentages, etc.). |
| `backend/analytics/kpi_registry.json` | The library of all KPI definitions (name, formula function, which dataset to use). |
| `backend/analytics/script_generator.py` | An older approach: uses the AI to *write* Python scripts for computing KPIs (used when `USE_MODULAR_KPI_SYSTEM = False`). |
| `backend/analytics/script_executor.py` | Runs those generated Python scripts and captures their output. |
| `backend/rec_engine/engine.py` | **Recommendation Engine.** Reads the completed dashboard JSON, calls the Groq AI (think model), and generates 4–8 strategic business recommendations + insights. Cached by data hash — skips LLM if nothing changed. |
| `backend/rec_engine/prompts.py` | The AI prompts used by the Recommendation Engine: system role, output JSON schema, and user message template. |
| `backend/code_agent/executor.py` | For ad-hoc chat queries: writes Python code, runs it in a sandbox, retries if it fails (Reflexion-style). |
| `backend/dbms/` | Wraps your datasets with helper functions for schema inspection and fast row access. |
| `llm/groq_client.py` | The single file that handles all communication with the Groq AI API. Fast model vs. Think model. |
| `config.py` | Central config: paths to data folders, model names, ChromaDB location. |
| `data/chroma/` | ChromaDB's storage folder. Holds the vector embeddings for semantic search. |
| `data/datasets/` | **Put your CSV files here.** |
| `data/merged/` | Auto-generated. Contains the merged, normalized versions of your CSV files. |
| `data/saved_analytics/` | Auto-generated cache files (hashes, mappings, classifications). Speeds up restarts. |
| `frontend/` | Next.js dashboard. Reads JSON files from `data/` to render charts and KPI cards. |

---

## 🧪 Testing Individual Components

```bash
# Test the analytics engine alone
cd backend
python -c "from analytics.analytics_engine import run_analytics; print(run_analytics())"

# Test the column mapper
cd backend
python analytics/column_mapper.py

# Test the role classifier
cd backend
python analytics/role_classifier.py

# Test the code executor
cd backend
python code_agent/executor.py
```

---

## 📁 Directory Structure

```
gc26/
├── frontend/                       # Next.js 14 Dashboard
│   └── public/data/                # Auto-generated chart JSONs (served to UI)
│
├── backend/
│   ├── main.py                     # FastAPI entry point
│   ├── planner.py                  # Chat query router
│   ├── dataset_registry.py         # In-memory CSV loader
│   ├── conversation_memory.py      # Session memory
│   │
│   ├── analytics/                  # Full analytics pipeline
│   │   ├── analytics_engine.py     # Main orchestrator
│   │   ├── role_classifier.py      # Classifies CSVs by content
│   │   ├── column_mapper.py        # Maps columns to standard names (LLM)
│   │   ├── merger.py               # Merges multi-file datasets
│   │   ├── kpi_executor.py         # Runs KPI functions
│   │   ├── kpi_functions.py        # All KPI math implementations
│   │   ├── kpi_registry.json       # Definitions of all KPIs
│   │   ├── script_generator.py     # Legacy: AI-written scripts
│   │   └── script_executor.py      # Legacy: script runner
│   │
│   ├── rec_engine/                 # ← Recommendation Engine
│   │   ├── engine.py               # Reads dashboard JSON → calls Groq AI → returns recommendations
│   │   └── prompts.py              # AI system prompt + output JSON schema
│   │
│   ├── code_agent/
│   │   └── executor.py             # Ad-hoc code generation + Reflexion
│   │
│   ├── context_manager/
│   │   ├── registry.py             # Dataset & column metadata store
│   │   └── retrieval.py            # ChromaDB semantic search
│   │
│   └── dbms/                       # Dataset query helpers
│
├── llm/
│   └── groq_client.py              # Unified Groq AI client
│
├── data/
│   ├── datasets/                   # ← PUT YOUR CSV FILES HERE
│   ├── merged/                     # Auto: merged dataset files
│   ├── chroma/                     # ChromaDB vector index
│   └── saved_analytics/            # Cache: hashes, mappings, charts
│
├── config.py                       # All paths & model settings
├── requirements.txt
└── .env                            # GROQ_API_KEY goes here
```

---

## 📝 License

This project is licensed under the MIT License.
