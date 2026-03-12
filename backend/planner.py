"""
Planning Agent with Conditional Phases

Phase Architecture (activated based on task type):
① Task Understanding     - ALWAYS: Classify query type, extract intent
② Data Planning          - If task needs data: Identify datasets/columns needed
③ Data Acquisition       - If Data Planning ran: Use DBMS preset functions
④ Approach Planning      - For complex tasks: Plan multi-step analysis
⑤ Code Generation        - ALWAYS when analysis needed
⑥ Error Diagnosis        - If execution failed: Reflexion loop in executor
"""
import json
import re
import sys
import logging
from pathlib import Path
from typing import Dict, List, Any, Optional
from dataclasses import dataclass
from enum import Enum
from datetime import datetime

# Setup paths
_backend_dir = Path(__file__).parent
sys.path.insert(0, str(_backend_dir))
sys.path.insert(0, str(_backend_dir.parent))

from llm.groq_client import think_complete, fast_complete
from dbms import list_datasets, get_schema, get_first_rows, get_datasets_context

# Setup logger
logger = logging.getLogger("planner")


class TaskType(Enum):
    """Types of user tasks"""
    GREETING = "greeting"
    LIST_DATA = "list_data"
    DESCRIBE_DATA = "describe_data"
    SIMPLE_QUERY = "simple_query"
    ANALYSIS = "analysis"
    VISUALIZATION = "visualization"
    COMPLEX = "complex"


@dataclass
class TaskPlan:
    """Result of task understanding phase"""
    task_type: TaskType
    needs_data: bool
    needs_code: bool
    datasets_needed: List[str]
    columns_needed: Dict[str, List[str]]
    approach: str


# Patterns for quick classification
GREETING_PATTERNS = ["hello", "hi", "hey", "help", "what can you do", "who are you"]
LIST_PATTERNS = ["what datasets", "list datasets", "show datasets", "available data", "what data"]
DESCRIBE_PATTERNS = ["describe", "schema", "columns in", "what columns", "show columns"]


def classify_task(query: str) -> TaskType:
    """Quick classification of task type"""
    q = query.lower().strip()
    
    if any(p in q for p in GREETING_PATTERNS) and len(q) < 50:
        return TaskType.GREETING
    if any(p in q for p in LIST_PATTERNS):
        return TaskType.LIST_DATA
    if any(p in q for p in DESCRIBE_PATTERNS):
        return TaskType.DESCRIBE_DATA
    if any(word in q for word in ["chart", "plot", "graph", "visualize", "show me"]):
        return TaskType.VISUALIZATION
    if any(word in q for word in ["total", "count", "sum", "average", "how many"]):
        return TaskType.ANALYSIS
    if any(word in q for word in ["compare", "trend", "forecast", "correlation", "by"]):
        return TaskType.COMPLEX
    
    return TaskType.SIMPLE_QUERY


def handle_greeting(query: str) -> dict:
    """Handle greeting/help queries directly"""
    logger.info("━━━ GREETING HANDLER ━━━")
    datasets = list_datasets()
    dataset_names = [d["name"] for d in datasets]
    
    prompt = f"""You are a data analysis assistant for Frammer AI (media publishing platform).

User: "{query}"

Respond briefly and naturally. Mention you can help analyze their video publishing data.
Available datasets: {', '.join(dataset_names[:5])}

Keep under 80 words."""

    logger.debug(f"Generating greeting response...")
    response = fast_complete([{"role": "user", "content": prompt}], temperature=0.7)
    logger.info(f"Response: {response[:100]}...")
    return {"answer": response.strip(), "artifacts": [], "reasoning": []}


def handle_list_data(query: str) -> dict:
    """Handle dataset listing queries"""
    logger.info("━━━ LIST DATA HANDLER ━━━")
    datasets = list_datasets()
    logger.info(f"Found {len(datasets)} datasets")
    
    answer = "Here are the available datasets:\n\n"
    for ds in datasets:
        answer += f"• **{ds['name']}** - {ds['row_count']} rows, {ds['col_count']} columns\n"
        answer += f"  Columns: {', '.join(ds['columns'][:6])}{'...' if len(ds['columns']) > 6 else ''}\n\n"
    
    return {"answer": answer, "artifacts": [], "reasoning": []}


def handle_describe_data(query: str) -> dict:
    """Handle dataset description queries"""
    logger.info("━━━ DESCRIBE DATA HANDLER ━━━")
    datasets = list_datasets()
    dataset_names = [d["name"] for d in datasets]
    
    # Find which dataset user is asking about
    q_lower = query.lower()
    target_dataset = None
    for name in dataset_names:
        if name.lower() in q_lower:
            target_dataset = name
            break
    
    if not target_dataset:
        logger.info("No specific dataset mentioned, asking user")
        return {
            "answer": f"Which dataset would you like to know about? Available: {', '.join(dataset_names[:8])}",
            "artifacts": [],
            "reasoning": []
        }
    
    logger.info(f"Describing dataset: {target_dataset}")
    
    # Get schema
    try:
        schema = get_schema(target_dataset)
        first_rows = get_first_rows(target_dataset, 3)
        
        answer = f"**Dataset: {target_dataset}**\n\n"
        answer += "| Column | Type | Null% | Sample Values |\n"
        answer += "|--------|------|-------|---------------|\n"
        for col in schema:
            samples = str(col['sample_values'][:2]) if col['sample_values'] else "[]"
            answer += f"| {col['col_name']} | {col['dtype']} | {col['null_pct']}% | {samples[:30]} |\n"
        
        answer += f"\n**Preview (first 3 rows):**\n```\n{first_rows.to_string(index=False)}\n```"
        
        logger.info(f"Schema has {len(schema)} columns")
        return {"answer": answer, "artifacts": [], "reasoning": []}
    except Exception as e:
        logger.error(f"Error getting schema: {e}")
        return {"answer": f"Error getting schema: {e}", "artifacts": [], "reasoning": []}


def understand_task(query: str, datasets: List[dict]) -> TaskPlan:
    """
    Phase 1: Task Understanding
    Analyze query to determine what's needed
    """
    logger.info("━━━ PHASE 1: Task Understanding ━━━")
    dataset_names = [d["name"] for d in datasets]
    dataset_info = "\n".join([f"- {d['name']}: columns = {d['columns']}" for d in datasets])
    
    prompt = f"""Analyze this data analysis request and extract key information.

USER REQUEST: {query}

AVAILABLE DATASETS:
{dataset_info}

Respond with JSON only:
{{
    "intent": "brief description of what user wants",
    "datasets_needed": ["dataset1"],
    "columns_likely_needed": ["col1", "col2"],
    "requires_calculation": true/false,
    "requires_visualization": true/false,
    "complexity": "simple/medium/complex"
}}"""

    logger.debug("Calling LLM for task understanding...")
    response = fast_complete([{"role": "user", "content": prompt}], temperature=0.1)
    logger.debug(f"LLM response: {response[:200]}...")
    
    try:
        match = re.search(r'\{.*\}', response, re.DOTALL)
        if match:
            data = json.loads(match.group())
            plan = TaskPlan(
                task_type=TaskType.ANALYSIS if data.get("requires_calculation") else TaskType.VISUALIZATION,
                needs_data=True,
                needs_code=data.get("requires_calculation", False) or data.get("requires_visualization", False),
                datasets_needed=data.get("datasets_needed", []),
                columns_needed={},
                approach=data.get("intent", "")
            )
            logger.info(f"Intent: {plan.approach}")
            logger.info(f"Datasets: {plan.datasets_needed}")
            logger.info(f"Needs code: {plan.needs_code}")
            return plan
    except Exception as e:
        logger.warning(f"Failed to parse LLM response: {str(e)[:50]}")
    
    logger.info("Using default task plan")
    return TaskPlan(
        task_type=TaskType.ANALYSIS,
        needs_data=True,
        needs_code=True,
        datasets_needed=dataset_names[:1],
        columns_needed={},
        approach=query
    )


def generate_code(query: str, task_plan: TaskPlan, datasets: List[dict]) -> str:
    """
    Phase 5: Code Generation
    Generate Python code based on task plan
    """
    logger.info("━━━ PHASE 5: Code Generation ━━━")
    
    # Build rich context with actual schema
    schema_context = ""
    for ds in datasets:
        if not task_plan.datasets_needed or ds["name"] in task_plan.datasets_needed:
            try:
                schema = get_schema(ds["name"])
                schema_context += f"\n\n### Dataset: '{ds['name']}' ({ds['row_count']} rows)\n"
                schema_context += "Columns:\n"
                for col in schema:
                    schema_context += f"  - `{col['col_name']}` ({col['dtype']})"
                    if col['sample_values']:
                        schema_context += f" — samples: {col['sample_values'][:3]}"
                    schema_context += "\n"
            except:
                schema_context += f"\n\n### Dataset: '{ds['name']}'\nColumns: {ds['columns']}\n"
    
    logger.debug(f"Schema context: {len(schema_context)} chars")
    
    prompt = f"""Generate Python code to answer this data analysis question.

QUESTION: {query}

AVAILABLE DATA:{schema_context}

CRITICAL RULES:
1. DO NOT define get_full_dataset or create_chart - they are already provided!
2. Just call: df = get_full_dataset('exact-dataset-name')
3. Use EXACT dataset names and column names (case-sensitive, include spaces!)
4. Convert int64 to int before JSON: int(value) 
5. For charts: create_chart(type, title, data, x_key, y_keys)
   - data must be list of dicts with native Python types
6. End with: print(json.dumps(RESULT))

RESULT FORMAT:
RESULT = {{
    "data": {{}},
    "charts": [],
    "tables": [],
    "summary": "text"
}}

CORRECT EXAMPLE:
df = get_full_dataset('channel-wise-publishing')
fb_total = int(df['Facebook'].sum())
ig_total = int(df['Instagram'].sum())
data = df[['Channels', 'Facebook', 'Instagram']].to_dict('records')
# Convert numpy types to native Python
for row in data:
    for k, v in row.items():
        if hasattr(v, 'item'):
            row[k] = v.item()
chart = create_chart('bar', 'FB vs IG by Channel', data, 'Channels', ['Facebook', 'Instagram'])
RESULT['charts'].append(chart)
RESULT['data'] = {{"facebook": fb_total, "instagram": ig_total}}
RESULT['summary'] = f"Facebook: {{fb_total}}, Instagram: {{ig_total}}"
print(json.dumps(RESULT))

OUTPUT ONLY THE CODE BODY (no imports, no function definitions, no markdown):"""

    logger.debug("Calling LLM for code generation...")
    response = think_complete([{"role": "user", "content": prompt}], temperature=0.2)
    
    # Clean the code
    code = response.strip()
    
    # Remove markdown fences
    if "```" in code:
        match = re.search(r'```(?:python)?\s*\n?(.*?)```', code, re.DOTALL | re.IGNORECASE)
        if match:
            code = match.group(1).strip()
        else:
            code = code.replace("```python", "").replace("```", "").strip()
    
    logger.info(f"Generated {len(code)} chars of code")
    # Log first few lines of code
    code_preview = '\n'.join(code.split('\n')[:5])
    logger.debug(f"Code preview:\n{code_preview}")
    
    return code


def run_planner(query: str) -> dict:
    """
    Main entry point - runs planning phases based on task type
    
    Returns: {answer: str, artifacts: list, reasoning: list}
    """
    logger.info("=" * 60)
    logger.info(f"PLANNER START: {query[:80]}{'...' if len(query) > 80 else ''}")
    logger.info("=" * 60)
    
    # Quick classification
    task_type = classify_task(query)
    logger.info(f"Task Classification: {task_type.value}")
    
    # Handle simple cases directly (no LLM needed)
    if task_type == TaskType.GREETING:
        return handle_greeting(query)
    
    if task_type == TaskType.LIST_DATA:
        return handle_list_data(query)
    
    if task_type == TaskType.DESCRIBE_DATA:
        return handle_describe_data(query)
    
    # For analysis/visualization tasks, use full pipeline
    datasets = list_datasets()
    logger.info(f"Available datasets: {len(datasets)}")
    
    # Phase 1: Task Understanding
    task_plan = understand_task(query, datasets)
    
    # Phase 5: Code Generation
    code = generate_code(query, task_plan, datasets)
    
    # Phase 6: Code Execution with Reflexion
    logger.info("━━━ PHASE 6: Code Execution ━━━")
    from code_agent.executor import execute_code_with_retry
    
    result = execute_code_with_retry(code, description=query, max_retries=3)
    
    # Build response
    artifacts = []
    answer = ""
    
    if result["success"]:
        logger.info("✓ Execution successful")
        inner = result.get("result", {})
        if isinstance(inner, dict):
            # Extract charts
            if inner.get("charts"):
                artifacts.extend(inner["charts"])
                logger.info(f"  Charts: {len(inner['charts'])}")
            if inner.get("tables"):
                artifacts.extend(inner["tables"])
                logger.info(f"  Tables: {len(inner['tables'])}")
            # Use summary as answer
            answer = inner.get("summary", "Analysis complete.")
            if inner.get("data"):
                answer += f"\n\nData: {json.dumps(inner['data'], default=str)}"
        else:
            answer = str(inner) if inner else "Analysis complete."
    else:
        error_preview = result.get('error', 'Unknown error')[:150]
        logger.error(f"✗ Execution failed: {error_preview}")
        answer = f"I encountered an error during analysis: {error_preview}"
        if result.get("reflections"):
            logger.info(f"Reflections: {len(result['reflections'])}")
            answer += f"\n\nI tried to fix it: {result['reflections'][-1][:100]}"
    
    logger.info("=" * 60)
    logger.info(f"PLANNER END - Answer: {answer[:100]}...")
    logger.info("=" * 60)
    
    return {
        "answer": answer,
        "artifacts": artifacts,
        "reasoning": [
            {"phase": "task_understanding", "result": task_plan.approach},
            {"phase": "code_generation", "code_length": len(code)},
            {"phase": "execution", "success": result["success"]}
        ]
    }
