# AgentLab - AI Voice Agent Studio Knowledge Base

## Overview
**AgentLab (AI Voice Agent Studio)** is an end-to-end web application and backend platform designed for creating, evaluating, simulating, and auto-evolving system prompts for AI voice agents across diverse application domains (e.g., Hotel Reservations, Flight Support, Healthcare/Clinic Intake, Pet Care, Financial Services, and Technical Support).

---

## Technical Architecture

```
                               ┌──────────────────────────────────────────┐
                               │             React 19 Frontend            │
                               │        (Vite + Tailwind CSS v4)          │
                               └────────────────────┬─────────────────────┘
                                                    │
                                         HTTP API   │ (port 8000)
                                                    ▼
                               ┌──────────────────────────────────────────┐
                               │           FastAPI Python Backend         │
                               │           (App Router & Services)        │
                               └──────────┬──────────────────────┬────────┘
                                          │                      │
                   Structured Outputs     │                      │ SQL Storage
                                          ▼                      ▼
                               ┌──────────────────┐    ┌──────────────────┐
                               │  LLM API (Groq)  │    │    SQLite DB     │
                               │ Offline engine   │    │  (agentlab.db)   │
                               └──────────────────┘    └──────────────────┘
```

This is the local-development shape. In Docker an nginx layer sits between the browser and the backend (it serves the built site, proxies `/api/` and injects the optional API key); on Render the static site calls the backend directly. **Components, request flows (simulator turn; analyze, generate, apply), the data model, the model fallback ladder, the dashboard pipeline, security and deployment are described, with diagrams, in [ARCHITECTURE.md](ARCHITECTURE.md).**

### Frontend Stack
* **Framework**: React 19 + TypeScript + Vite 8
* **Styling**: Tailwind CSS v4 + Lucide Icons
* **State Management**: Zustand (`useAppStore`); conversations and analyses live in memory only
* **Routing**: React Router DOM (`/`, `/studio`, `/simulator`, `/analyzer`, `/evolution`)
* **Form Handling**: React Hook Form

### Backend Stack
* **Framework**: FastAPI + Uvicorn (`http://localhost:8000`)
* **Database**: SQLite (`agentlab.db`) through Python's built-in `sqlite3` (one table, `prompt_versions`, with a `domain` column)
* **LLM Integration**: `AsyncOpenAI` client pointed at any OpenAI-compatible endpoint through `OPENAI_BASE_URL` / `OPENAI_MODEL` (Groq `openai/gpt-oss-120b` in the deployed setup). Structured Outputs parsing, with a JSON-mode retry.
* **Offline Fallback Engine**: Deep domain-specific heuristic compiler and dialogue simulator operating when `OPENAI_API_KEY` is absent, or when a live call fails. Every simulator reply says which path produced it (`mode`: `live`, `offline` or `fallback`).

---

## Core Feature Modules

### 1. Dashboard (`/`)
Every figure is computed in `frontend/src/features/dashboard/dashboardData.ts` from a list of normalized **run records** plus the real prompt versions; nothing is typed in.
* **KPI cards**: prompt versions (from the backend), conversations run, mean analyzer score with clean/analysed count, and the most common failure type.
* **Use Case Matrix**: per use case, the newest prompt version and the number of test personas (both real), plus mean analyzer score, mean analysis latency (live LLM analyses only) and clean/analysed count.
* **Analyzer Score by Prompt Version**: mean score of the runs on each version, and the change versus the previous version of the same use case once both have runs.
* **Recent Prompt Versions**: real line-level counts (added, removed, modified) against the previous version of the same use case.
* **Failure types and recent analyses**: counted from the runs, filterable by use case.
* **Placeholder mode**: with no analysed conversations, the page runs the same pipeline over 12 illustrative runs (`placeholderRuns.ts`). Every affected section carries a **Placeholder** tag and a small note in the sidebar explains it. They are never measured and never mixed with real runs: the first real analysis replaces them all.
* **Where runs come from today**: `runsFromConversations()` reads this browser session's analysed conversations. There is no stored run history, so figures reset on reload. Built-in demo conversations carry sample reports and are ignored.

#### Connecting a run store later (not implemented)
No backend endpoint stores runs yet. The dashboard is already built against the contract a store would have to meet, the `RunRecord` interface in `dashboardData.ts`: `id`, `versionId`, optional `domainId`, `profile`, `score`, `passed`, `failures[{type, severity}]`, `mode`, measured `latencyMs`/`tokens` (null unless measured), and `timeMs`. To connect one: store a run when an analysis completes, expose them (for example `GET /api/v1/runs`), write a small adapter that returns `RunRecord[]`, and use it in `DashboardPage.tsx` in place of `runsFromConversations`. Nothing else changes; the placeholders stop appearing by themselves once real runs exist.

### 2. Prompt Studio (`/studio`)
* **Domain Meta-Compiler**: Compiles tailored system prompts, dialogue pipelines, and domain guardrails based on use-case inputs, language, and brand tone.
* **Registry Commit**: Persists new prompt versions into SQLite and activates them across the application.

### 3. Simulator Deck (`/simulator`)
* **Live Audio/Text Sandbox**: Simulates turn-based customer conversations against active prompt versions.
* **Dynamic Domain Customer Profiles**: Automatically detects the domain of the active prompt version and loads matching test personas (e.g. Hotel Guest, Patient, Pet Owner).
* **Intent & Entity Processing**: Smart intent classifier prioritizing cancellations, modifications, and refunds over generic keywords, with entity extraction (e.g., hotel names). (Offline engine only.)
* **Persona Account Records**: Each test persona has a fake account record (`SCENARIO_RECORDS` in `frontend/src/services/mockDb.ts`) that is sent to the live model as `scenario_context`. The model may state only facts from that record or from the caller, and the harness rules forbid bracketed placeholders and invented lookups.
* **Reply-Source Badge**: Shows whether the latest reply came from the live LLM, the offline rules, a fallback after a failed LLM call, or no backend at all (`unreachable`).

### 4. Quality Analyzer (`/analyzer`)
* **Transcript QA Evaluator**: The LLM sorts failures into 13 categories (`Ignored customer statement`, `Hallucination`, `Poor empathy`, `Wrong language`, `Repeated response`, `Conversation dead end`, `Missed objective`, `Poor escalation`, `Incorrect information`, `Overly verbose`, `Missing account data`, `Unverified disclosure`, `Other`) with a severity of Low, Medium, High or Critical, a reason and a suggested fix. `Missing account data` covers placeholders and invented lookups: the application must supply the data, so the prompt is told to say it cannot see it instead of assuming it.
* **Checklist Scoring**: The selected prompt version's checklist is sent with the transcript. The model returns pass/fail plus one sentence of evidence per item, and a customer-sentiment label.
* **Measured Facts**: Mode, latency and token counts are measured by the backend, never produced by the model. Offline analysis shows "Not evaluated" for the checklist and "n/a" for model figures.
* **Three explicit steps, one save**: (1) *Analyze* diagnoses the conversation and saves nothing. The backend decides in code whether a rewrite is worthwhile (`needs_evolution`: a checklist item failed or a failure is Medium or worse). (2) *Generate evolved prompt* runs only when the user asks (`POST /analyzer/evolve`), also saves nothing, and works offline with rule-based patches. (3) *Apply* saves exactly one new version, tagged with its use case.
* **Custom Sandbox**: choose a use case and its latest prompt and checklist load (so per-item scoring works there too). Paste a transcript or import a `.txt`/`.json` file. The reader accepts Customer/Guest/User/Caller and Voice Agent/Agent/AI/Bot/Support labels, ignores timestamps, and joins unlabelled lines to the previous turn.
* **Per-use-case history**: each saved version stores its `domain` (hotel, airline, healthcare, pet_care, banking, telecom). Versions saved before domains existed keep a hotel-or-airline guess.

### 5. Prompt Evolution (`/evolution`)
* **Version Diff Registry**: Compares prompt versions side-by-side with line-by-line diff highlighting, change descriptions, and score gain history.

---

## Backend API Specification

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/v1/prompts/generate` | Generates system instructions, dialogue pipeline, and edge cases. |
| `POST` | `/api/v1/simulator/chat` | Processes a turn. Body: `system_prompt`, `history`, `latest_message`, optional `scenario_context`. Returns `response` and `mode` (`live`, `offline`, `fallback`). |
| `POST` | `/api/v1/analyzer/analyze` (or `/evaluate`) | Evaluates a transcript. Body: `original_system_prompt`, `transcript`, optional `checklist`. Returns `failures`, `checklist_results`, `customer_sentiment`, `needs_evolution`, `mode`, `latency_ms`, `prompt_tokens`, `completion_tokens`. Diagnosis only: no rewrite, nothing saved. |
| `POST` | `/api/v1/analyzer/evolve` | Generates an evolved prompt on request. Body: `original_system_prompt`, `transcript`, `failures`, `failed_checklist`. Returns `improved_prompt`, `improvement_summary`, `mode`, `latency_ms`, token counts. Saves nothing. |
| `GET` | `/api/v1/versions/` | Fetches all prompt versions from SQLite database. |
| `POST` | `/api/v1/versions/` | Persists a new prompt version. Body: `previous_prompt`, `improved_prompt`, `summary_of_changes`, optional `domain`. This is the only call that saves a version from the Analyzer. |
| `GET` | `/api/v1/versions/{id}/diff` | Computes structured line-by-line diff for a prompt version. |
| `GET` | `/health` | Health check endpoint returning backend status. |

---

## LLM settings (backend env vars)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `OPENAI_API_KEY` | unset | Key for the LLM provider. Unset or `offline` means offline rule engine only. |
| `OPENAI_BASE_URL` | `https://api.groq.com/openai/v1` | Address of an OpenAI-compatible API. Change it together with `OPENAI_MODEL` to use another provider (for example Gemini). |
| `OPENAI_MODEL` | `openai/gpt-oss-120b` | Model name. Check that your provider still serves it: a retired model returns HTTP 404 and the app silently falls back to the offline rules. |
| `SIMULATOR_MAX_TOKENS` | `1024` | Ceiling for one simulator reply. Thinking models spend part of it on hidden reasoning, so a small cap cuts replies off mid-sentence. |
| `LLM_REASONING_EFFORT` | unset | Optional (`low`, ...). Sent as `reasoning_effort` to providers that support it. |

Frontend: `VITE_API_BASE_URL` must end in `/api/v1` and is only read when the site is built, so redeploy the frontend after changing it.

**Free-tier limits:** free LLM keys allow only a small number of requests per day (a Gemini free key returned HTTP 429 after 20 requests per model). When that happens the simulator badge shows `fallback`.

---

## Running locally

1. **Backend**:
   ```bash
   cd backend
   .venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
   ```

2. **Frontend**:
   ```bash
   cd frontend
   npm run dev
   ```
   * App UI available at: `http://localhost:5173/`

### Docker (alternative)

```bash
cp .env.example .env        # optional: set OPENAI_API_KEY / API_KEY
docker compose up --build   # UI + API proxy at http://localhost:8080
```
The SQLite file lives in the `agentlab-data` volume. nginx serves the SPA and proxies `/api/` to the backend, so no CORS setup is needed.

### Security settings (backend env vars)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `API_KEY` | unset | When set, API routes require an `X-API-Key` header (`/health` stays public). |
| `RATE_LIMIT_PER_MINUTE` | `60` | Per-client limit on API routes; `0` disables. |
| `TRUST_PROXY_HEADERS` | `false` | Use `X-Forwarded-For` for client IP; enable only behind a trusted proxy. |
| `ALLOWED_ORIGINS` | `*` | Comma-separated CORS origins; restrict outside local dev. |

### Tests
```bash
cd backend && pip install -r requirements-dev.txt && python -m pytest -q
```

