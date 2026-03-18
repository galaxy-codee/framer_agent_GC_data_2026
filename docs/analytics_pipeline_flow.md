# Analytics Pipeline Flow

## Complete Pipeline Flowchart

```mermaid
flowchart TD
    %% ==================== STARTUP ====================
    START([🚀 Backend Starts]) --> MS1

    subgraph MS["main_simple.py"]
        MS1["startup()"]
        MS2{"FORCE_COMPUTE_ON_STARTUP<br/>= True?"}
    end

    MS1 --> DR1

    subgraph DR["dataset_registry.py"]
        DR1["initialize_registry(DATA_DIR)"]
        DR2["Scan data/datasets/*.csv"]
        DR3["Load metadata:<br/>rows, columns, dtypes"]
    end

    DR1 --> DR2 --> DR3 --> MS2

    %% ==================== ANALYTICS ENGINE ====================
    MS2 -->|"force=True"| AE1
    MS2 -->|"force=False"| AE1

    subgraph AE["analytics_engine.py"]
        AE1["AnalyticsEngine.run(force)"]
        AE2["_load_registry_config()"]
        AE3["Read: analytics_registry.json"]
        AE4["detect_changes()"]
        AE5["Compute schema_hash<br/>Compute data_hash"]
        AE6["Compare with saved:<br/>dataset_hashes.json"]
        AE7{"Change Type?"}
    end

    AE1 --> AE2 --> AE3 --> AE4 --> AE5 --> AE6 --> AE7

    %% ==================== ROUTING ====================
    AE7 -->|"No changes<br/>& force=False"| CACHE1
    AE7 -->|"Schema changed<br/>OR force=True"| SCHEMA1
    AE7 -->|"Data appended<br/>(same columns)"| APPEND1

    %% ==================== CACHE PATH ====================
    subgraph CACHE["⚡ CACHE PATH"]
        CACHE1["load_cached_dashboard()"]
        CACHE2["Read: data/analytics_dashboard.json"]
        CACHE3["Return cached result"]
    end

    CACHE1 --> CACHE2 --> CACHE3 --> DONE

    %% ==================== SCHEMA CHANGE PATH ====================
    subgraph SCHEMA["🔄 SCHEMA CHANGE PATH<br/>(analytics_engine.py)"]
        SCHEMA1["_schema_change_path()"]
        SCHEMA2["load_datasets_for_roles()"]
        SCHEMA3["pd.read_csv() each dataset"]
    end

    SCHEMA1 --> SCHEMA2 --> SCHEMA3 --> CM1

    %% ==================== COLUMN MAPPER ====================
    subgraph CM["column_mapper.py"]
        CM1["run_column_mapper()"]
        CM2["Read: analytics_registry.json<br/>(expected semantic columns)"]
        CM3["Get actual CSV columns<br/>from DataFrames"]
        CM4["🤖 Call LLM:<br/>Map semantic → actual"]
        CM5["Save: data/saved_analytics/<br/>column_mappings.json"]
    end

    CM1 --> CM2 --> CM3 --> CM4 --> CM5 --> KE1

    %% ==================== DATA APPEND PATH ====================
    subgraph APPEND["⚡ DATA APPEND PATH<br/>(analytics_engine.py)"]
        APPEND1["_data_append_path()"]
        APPEND2["load_persisted_mappings()"]
        APPEND3["Read: column_mappings.json<br/>(No LLM needed!)"]
    end

    APPEND1 --> APPEND2 --> APPEND3 --> KE1

    %% ==================== KPI EXECUTOR ====================
    subgraph KE["kpi_executor.py"]
        KE1["compute_kpis_from_registry()"]
        KE2["load_frontend_compute()"]
        KE3["Read: frontend_compute.json"]
        KE4["load_registry()"]
        KE5["Read: kpi_registry.json"]
        KE6["Filter: only KPIs in<br/>frontend_compute.kpis[]"]
        KE7["compute_all_kpis()"]
    end

    KE1 --> KE2 --> KE3 --> KE4 --> KE5 --> KE6 --> KE7

    %% ==================== KPI COMPUTATION LOOP ====================
    subgraph KPILOOP["For Each KPI (kpi_executor.py)"]
        KL1["compute_kpi(kpi_config)"]
        KL2["Get function name<br/>from config"]
        KL3["Build datasets dict:<br/>{'channel_summary': df}"]
        KL4["Build columns dict:<br/>{'uploaded_count': 'Uploaded Count'}"]
    end

    KE7 --> KL1 --> KL2 --> KL3 --> KL4 --> KF1

    %% ==================== KPI FUNCTIONS ====================
    subgraph KF["kpi_functions.py"]
        KF1["get_kpi_function(name)"]
        KF2["Lookup in<br/>KPI_FUNCTION_REGISTRY"]
        KF3["Call: func(datasets, columns)"]
        KF4["e.g. compute_publish_rate()"]
        KF5["Return computed value"]
    end

    KF1 --> KF2 --> KF3 --> KF4 --> KF5 --> KL6

    subgraph KPIRESULT["KPI Result"]
        KL6["Format result:<br/>{id, name, value,<br/>formatted, category}"]
    end

    KL6 -->|"Next KPI"| KL1
    KL6 -->|"All KPIs done"| CE1

    %% ==================== CHART EXECUTOR ====================
    subgraph CE["Chart Computation (kpi_executor.py)"]
        CE1["compute_charts_from_registry()"]
        CE2["Filter: only charts in<br/>frontend_compute.charts[]"]
        CE3["compute_all_chart_data()"]
    end

    CE1 --> CE2 --> CE3

    %% ==================== CHART LOOP ====================
    subgraph CHARTLOOP["For Each Chart (kpi_executor.py)"]
        CL1["compute_chart_data(config)"]
        CL2["Load dataset"]
        CL3["Map columns → output_keys"]
        CL4["Compute derived fields<br/>(ratios, percentages)"]
        CL5["_save_chart_data()"]
        CL6["Write: data/chart_data/{id}.json"]
    end

    CE3 --> CL1 --> CL2 --> CL3 --> CL4 --> CL5 --> CL6
    CL6 -->|"Next chart"| CL1
    CL6 -->|"All charts done"| SAVE1

    %% ==================== SAVE RESULTS ====================
    subgraph SAVE["Save Results (analytics_engine.py)"]
        SAVE1["_save_metrics_to_registry()"]
        SAVE2["context_manager/registry.py<br/>save_metric()"]
        SAVE3["Write: data/registry.db"]
        SAVE4["save_hashes()"]
        SAVE5["Write: data/saved_analytics/<br/>dataset_hashes.json"]
        SAVE6["assemble_dashboard()"]
        SAVE7["Group metrics by category"]
        SAVE8["Write: data/analytics_dashboard.json"]
        SAVE9["Copy to: frontend/public/data/<br/>analytics_dashboard.json"]
    end

    SAVE1 --> SAVE2 --> SAVE3 --> SAVE4 --> SAVE5 --> SAVE6 --> SAVE7 --> SAVE8 --> SAVE9 --> DONE

    %% ==================== END ====================
    DONE([✅ Dashboard Ready])

    %% ==================== STYLING ====================
    classDef startup fill:#E3F2FD,stroke:#1565C0,stroke-width:2px
    classDef registry fill:#FFF3E0,stroke:#E65100,stroke-width:2px
    classDef engine fill:#F3E5F5,stroke:#7B1FA2,stroke-width:2px
    classDef cache fill:#E8F5E9,stroke:#2E7D32,stroke-width:2px
    classDef schema fill:#FCE4EC,stroke:#C2185B,stroke-width:2px
    classDef colmap fill:#E0F7FA,stroke:#00838F,stroke-width:2px
    classDef append fill:#F1F8E9,stroke:#558B2F,stroke-width:2px
    classDef kpiexec fill:#EDE7F6,stroke:#512DA8,stroke-width:2px
    classDef kpiloop fill:#E8EAF6,stroke:#3F51B5,stroke-width:2px
    classDef kpifunc fill:#E1F5FE,stroke:#0277BD,stroke-width:2px
    classDef chart fill:#E0F2F1,stroke:#00695C,stroke-width:2px
    classDef save fill:#FFF8E1,stroke:#FF8F00,stroke-width:2px
    classDef decision fill:#FFEBEE,stroke:#C62828,stroke-width:2px

    class MS1,MS2 startup
    class DR1,DR2,DR3 registry
    class AE1,AE2,AE3,AE4,AE5,AE6,AE7 engine
    class CACHE1,CACHE2,CACHE3 cache
    class SCHEMA1,SCHEMA2,SCHEMA3 schema
    class CM1,CM2,CM3,CM4,CM5 colmap
    class APPEND1,APPEND2,APPEND3 append
    class KE1,KE2,KE3,KE4,KE5,KE6,KE7 kpiexec
    class KL1,KL2,KL3,KL4,KL6 kpiloop
    class KF1,KF2,KF3,KF4,KF5 kpifunc
    class CE1,CE2,CE3,CL1,CL2,CL3,CL4,CL5,CL6 chart
    class SAVE1,SAVE2,SAVE3,SAVE4,SAVE5,SAVE6,SAVE7,SAVE8,SAVE9 save
```

---

## Simplified Linear Flow

```mermaid
flowchart LR
    subgraph "1. ENTRY"
        A["main_simple.py<br/>startup()"]
    end

    subgraph "2. LOAD DATA"
        B["dataset_registry.py<br/>initialize_registry()"]
    end

    subgraph "3. ORCHESTRATE"
        C["analytics_engine.py<br/>run(force)"]
    end

    subgraph "4. DETECT"
        D["analytics_engine.py<br/>detect_changes()"]
    end

    subgraph "5. MAP COLUMNS"
        E["column_mapper.py<br/>run_column_mapper()"]
    end

    subgraph "6. FILTER"
        F["kpi_executor.py<br/>load_frontend_compute()"]
    end

    subgraph "7. COMPUTE KPIs"
        G["kpi_executor.py<br/>+ kpi_functions.py"]
    end

    subgraph "8. COMPUTE CHARTS"
        H["kpi_executor.py<br/>compute_chart_data()"]
    end

    subgraph "9. SAVE"
        I["analytics_engine.py<br/>assemble_dashboard()"]
    end

    A --> B --> C --> D --> E --> F --> G --> H --> I
```

---

## Sequence Diagram

```mermaid
sequenceDiagram
    autonumber
    
    box rgb(227, 242, 253) Startup
        participant MS as main_simple.py
        participant DR as dataset_registry.py
    end
    
    box rgb(243, 229, 245) Orchestration
        participant AE as analytics_engine.py
    end
    
    box rgb(224, 247, 250) Column Mapping
        participant CM as column_mapper.py
    end
    
    box rgb(237, 231, 246) KPI System
        participant KE as kpi_executor.py
        participant KF as kpi_functions.py
    end
    
    box rgb(255, 248, 225) Config Files
        participant FC as frontend_compute.json
        participant KR as kpi_registry.json
    end

    Note over MS: 🚀 Backend Startup

    MS->>DR: initialize_registry(DATA_DIR)
    DR->>DR: Scan CSVs, load metadata
    DR-->>MS: Registry with datasets

    MS->>AE: run_analytics(force=FORCE_COMPUTE_ON_STARTUP)
    
    AE->>AE: _load_registry_config()
    AE->>AE: detect_changes()
    AE->>AE: Compare schema + data hashes

    alt No Changes & force=False
        AE-->>MS: Return cached dashboard
    else Schema Changed OR force=True
        AE->>CM: run_column_mapper(dfs, registry)
        CM->>CM: 🤖 Call LLM for mapping
        CM->>CM: Save column_mappings.json
        CM-->>AE: column_mappings dict
    else Data Append Only
        AE->>CM: load_persisted_mappings()
        CM-->>AE: Cached mappings (no LLM!)
    end

    AE->>KE: compute_kpis_from_registry(mappings, paths)
    
    KE->>FC: Read frontend_compute.json
    FC-->>KE: {kpis: [...], charts: [...]}
    
    KE->>KR: Read kpi_registry.json
    KR-->>KE: Full KPI definitions
    
    KE->>KE: Filter KPIs by frontend_compute

    loop For each KPI in list
        KE->>KE: Build datasets dict
        KE->>KE: Build columns dict
        KE->>KF: get_kpi_function(function_name)
        KF-->>KE: Function reference
        KE->>KF: func(datasets, columns)
        KF-->>KE: Computed value
        KE->>KE: Format result
    end

    KE-->>AE: List of KPI results

    AE->>KE: compute_charts_from_registry(mappings, paths)
    
    loop For each Chart in frontend_compute
        KE->>KE: Load dataset, map columns
        KE->>KE: Compute derived fields
        KE->>KE: Save to chart_data/{id}.json
    end

    KE-->>AE: Chart data dict

    AE->>AE: _save_metrics_to_registry()
    AE->>AE: save_hashes()
    AE->>AE: assemble_dashboard()
    AE->>AE: Save analytics_dashboard.json
    AE->>AE: Copy to frontend/public/data/

    AE-->>MS: Complete dashboard

    Note over MS: ✅ Ready to serve
```

---

## File Dependencies

```mermaid
flowchart TB
    subgraph ENTRY["Entry Point"]
        MS[main_simple.py]
    end

    subgraph CORE["Core Pipeline"]
        DR[dataset_registry.py]
        AE[analytics_engine.py]
        CM[column_mapper.py]
        KE[kpi_executor.py]
        KF[kpi_functions.py]
        REG[context_manager/registry.py]
    end

    subgraph CONFIG["Config Files"]
        AR[analytics_registry.json]
        KR[kpi_registry.json]
        FC[frontend_compute.json]
    end

    subgraph DATA["Data Files"]
        CSV[(data/datasets/*.csv)]
        HASH[(dataset_hashes.json)]
        COLMAP[(column_mappings.json)]
        DASH[(analytics_dashboard.json)]
        CHARTS[(chart_data/*.json)]
        DB[(registry.db)]
    end

    MS --> DR
    MS --> AE
    
    AE --> AR
    AE --> CM
    AE --> KE
    AE --> REG
    
    CM --> AR
    CM -.->|LLM| CM
    CM --> COLMAP
    
    KE --> FC
    KE --> KR
    KE --> KF
    KE --> CHARTS
    
    DR --> CSV
    AE --> HASH
    AE --> DASH
    REG --> DB

    style MS fill:#E3F2FD,stroke:#1565C0
    style AE fill:#F3E5F5,stroke:#7B1FA2
    style KE fill:#EDE7F6,stroke:#512DA8
    style KF fill:#E1F5FE,stroke:#0277BD
```

---

## KPI Function Execution Detail

```mermaid
flowchart TB
    subgraph INPUT["Input (from kpi_registry.json)"]
        I1["KPI Config:<br/>{<br/>  id: 'publish_rate',<br/>  function: 'compute_publish_rate',<br/>  input: {<br/>    datasets: ['channel_summary'],<br/>    columns: {<br/>      published_count: {default: 'Published Count'},<br/>      created_count: {default: 'Created Count'}<br/>    }<br/>  }<br/>}"]
    end

    subgraph EXECUTOR["kpi_executor.py :: compute_kpi()"]
        E1["1️⃣ Extract function name<br/>'compute_publish_rate'"]
        E2["2️⃣ Build datasets dict"]
        E3["datasets = {<br/>  'channel_summary': DataFrame<br/>}"]
        E4["3️⃣ Build columns dict<br/>(merge defaults + mappings)"]
        E5["columns = {<br/>  'published_count': 'Published Count',<br/>  'created_count': 'Created Count'<br/>}"]
        E6["4️⃣ Call function"]
    end

    subgraph FUNCTIONS["kpi_functions.py"]
        F1["get_kpi_function('compute_publish_rate')"]
        F2["Lookup in KPI_FUNCTION_REGISTRY"]
        F3["compute_publish_rate(datasets, columns)"]
        F4["df = datasets['channel_summary']"]
        F5["pub_col = columns['published_count']"]
        F6["cre_col = columns['created_count']"]
        F7["published = df[pub_col].sum()"]
        F8["created = df[cre_col].sum()"]
        F9["return (published / created) * 100"]
    end

    subgraph OUTPUT["Output"]
        O1["Raw value: 45.67"]
        O2["Formatted: '45.67%'"]
        O3["Result:<br/>{<br/>  id: 'publish_rate',<br/>  name: 'Publish Rate',<br/>  value: 45.67,<br/>  formatted: '45.67%',<br/>  category: 'conversion'<br/>}"]
    end

    I1 --> E1 --> E2 --> E3 --> E4 --> E5 --> E6
    E6 --> F1 --> F2 --> F3 --> F4 --> F5 --> F6 --> F7 --> F8 --> F9
    F9 --> O1 --> O2 --> O3

    style I1 fill:#FFF3E0,stroke:#E65100
    style E1 fill:#EDE7F6,stroke:#512DA8
    style E2 fill:#EDE7F6,stroke:#512DA8
    style E3 fill:#EDE7F6,stroke:#512DA8
    style E4 fill:#EDE7F6,stroke:#512DA8
    style E5 fill:#EDE7F6,stroke:#512DA8
    style E6 fill:#EDE7F6,stroke:#512DA8
    style F1 fill:#E1F5FE,stroke:#0277BD
    style F2 fill:#E1F5FE,stroke:#0277BD
    style F3 fill:#E1F5FE,stroke:#0277BD
    style F4 fill:#E1F5FE,stroke:#0277BD
    style F5 fill:#E1F5FE,stroke:#0277BD
    style F6 fill:#E1F5FE,stroke:#0277BD
    style F7 fill:#E1F5FE,stroke:#0277BD
    style F8 fill:#E1F5FE,stroke:#0277BD
    style F9 fill:#E1F5FE,stroke:#0277BD
    style O1 fill:#E8F5E9,stroke:#2E7D32
    style O2 fill:#E8F5E9,stroke:#2E7D32
    style O3 fill:#E8F5E9,stroke:#2E7D32
```

---

## Three Execution Paths

```mermaid
flowchart TB
    START([Start]) --> DETECT["analytics_engine.py<br/>detect_changes()"]
    
    DETECT --> CHECK{"Changes?"}
    
    CHECK -->|"No changes<br/>+ cache exists"| PATH1
    CHECK -->|"Schema changed<br/>OR force=True"| PATH2
    CHECK -->|"Data appended<br/>(rows added)"| PATH3

    subgraph PATH1["⚡ CACHE PATH (Fastest)"]
        P1A["analytics_engine.py<br/>load_cached_dashboard()"]
        P1B["Return data/analytics_dashboard.json"]
        P1C["No computation needed!"]
    end

    subgraph PATH2["🔄 SCHEMA CHANGE PATH (Full)"]
        P2A["column_mapper.py<br/>run_column_mapper()"]
        P2B["🤖 LLM maps columns"]
        P2C["kpi_executor.py<br/>compute_all_kpis()"]
        P2D["kpi_functions.py<br/>Execute each function"]
        P2E["Save everything"]
    end

    subgraph PATH3["⚡ DATA APPEND PATH (Fast)"]
        P3A["column_mapper.py<br/>load_persisted_mappings()"]
        P3B["No LLM needed!"]
        P3C["kpi_executor.py<br/>compute_all_kpis()"]
        P3D["kpi_functions.py<br/>Execute each function"]
        P3E["Save everything"]
    end

    P1A --> P1B --> P1C --> DONE
    P2A --> P2B --> P2C --> P2D --> P2E --> DONE
    P3A --> P3B --> P3C --> P3D --> P3E --> DONE

    DONE([✅ Done])

    style PATH1 fill:#E8F5E9,stroke:#2E7D32
    style PATH2 fill:#FCE4EC,stroke:#C2185B
    style PATH3 fill:#F1F8E9,stroke:#558B2F
```

---

## Summary: Execution Order with Files

| Step | File | Function | What Happens |
|------|------|----------|--------------|
| 1 | `main_simple.py` | `startup()` | Read `FORCE_COMPUTE_ON_STARTUP`, start server |
| 2 | `dataset_registry.py` | `initialize_registry()` | Scan & load CSV metadata |
| 3 | `analytics_engine.py` | `run(force)` | Main orchestrator entry |
| 4 | `analytics_engine.py` | `_load_registry_config()` | Read `analytics_registry.json` |
| 5 | `analytics_engine.py` | `detect_changes()` | Compare hashes, determine path |
| 6 | `column_mapper.py` | `run_column_mapper()` | LLM maps semantic → actual columns |
| 7 | `kpi_executor.py` | `load_frontend_compute()` | Read `frontend_compute.json` |
| 8 | `kpi_executor.py` | `load_registry()` | Read `kpi_registry.json` |
| 9 | `kpi_executor.py` | `compute_all_kpis()` | Loop through filtered KPIs |
| 10 | `kpi_executor.py` | `compute_kpi()` | Build datasets & columns dicts |
| 11 | `kpi_functions.py` | `get_kpi_function()` | Lookup function by name |
| 12 | `kpi_functions.py` | `compute_*()` | Execute actual computation |
| 13 | `kpi_executor.py` | `compute_all_chart_data()` | Loop through filtered charts |
| 14 | `kpi_executor.py` | `_save_chart_data()` | Write `chart_data/*.json` |
| 15 | `analytics_engine.py` | `_save_metrics_to_registry()` | Write to `registry.db` |
| 16 | `analytics_engine.py` | `save_hashes()` | Write `dataset_hashes.json` |
| 17 | `analytics_engine.py` | `assemble_dashboard()` | Build final JSON |
| 18 | `analytics_engine.py` | - | Write `analytics_dashboard.json` |
| 19 | `analytics_engine.py` | - | Copy to `frontend/public/data/` |
