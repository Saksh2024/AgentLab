# AgentLab architecture

How the pieces fit together, how a request moves through them, and why the design looks the way it does. For setup and commands see [README.md](README.md); for the API reference and settings tables see [KNOWLEDGE_BASE.md](KNOWLEDGE_BASE.md); for the history of changes see [CHANGELOG.md](CHANGELOG.md).

This document describes the code as of v1.6.5 (pull request #12). Everything below was checked against the source.

## 1. System at a glance

```mermaid
flowchart LR
  B["Browser<br/>React SPA, 5 pages<br/>Zustand store"] -->|"HTTP /api/v1"| N["nginx<br/>(Docker only)"]
  N --> F["FastAPI backend"]
  B -.->|"direct: local dev and Render"| F
  F --> S[("SQLite<br/>prompt_versions")]
  F --> L["LLM API<br/>OpenAI-compatible<br/>Groq gpt-oss-120b by default"]
  F --> H["Offline rule engine<br/>no key, or the LLM call failed"]
```

- The **browser** holds all conversation state (chats, test cases, analyses) in memory. Only prompt versions reach the server.
- **nginx** exists only in the Docker setup: it serves the built site, forwards `/api/` to the backend and adds the optional `X-API-Key` so the key never appears in the JavaScript bundle. On Render the static site calls the backend directly.
- The **backend** talks to any OpenAI-compatible model. If there is no key, or a call fails, a built-in rule engine answers instead, and the response says so (`mode`).

## 2. Components

### Frontend (`frontend/src`)

| Part | What it does |
| :--- | :--- |
| `features/*/pages/` | The five pages: Dashboard `/`, Prompt Studio `/studio`, Simulator `/simulator`, Analyzer `/analyzer`, Prompt Evolution `/evolution`. |
| `store/useAppStore.ts` | One Zustand store: prompts, versions, test cases, conversations (with their analysis reports), the selected use case, the active version, simulation flags, and `simulatorMode` / `simulatorModel` from the last reply. `fetchVersions` loads versions from the backend. |
| `services/mockDb.ts` | Built-in prompts, versions, personas (each with a fake account record), the six use-case definitions and the fallback data used when the API is unreachable. |
| `features/analyzer/parseTranscript.ts`, `sampleTranscripts.ts` | Turn pasted or imported text into chat turns (many speaker labels, timestamps, multi-line turns, JSON); one sample transcript per use case. |
| `features/dashboard/dashboardData.ts`, `placeholderRuns.ts` | Compute every dashboard figure from run records (section 6). |
| `config.ts` | `API_BASE` (from `VITE_API_BASE_URL`, read at build time) and `apiFetch`, which adds `X-API-Key` when one is configured. |

### Backend (`backend/app`)

| Layer | Files | Responsibility |
| :--- | :--- | :--- |
| App and middleware | `main.py`, `core/security.py` | Routers, `/health`, startup (`init_db`, warnings), rate limiting, CORS. |
| Endpoints | `api/v1/endpoints/{prompts,simulator,analyzer,versions}.py` | Thin HTTP layer. Every router depends on `verify_api_key`. |
| Services | `services/{prompt,simulator,analyzer,version}_service.py` | One class each. `AnalyzerService` has two methods, `analyze` and `evolve`; neither saves anything. |
| LLM gateway | `services/llm/client.py`, `prompt_templates.py` | `OpenAIClient`: every model call, the offline rule engine, the simulator harness rules, the analyzer instructions. |
| Schemas | `schemas/*.py` | Pydantic models for requests, responses and structured model output (`TranscriptDiagnosis`, `PromptRewrite`, `PromptEvolveRequest`, ...). |
| Storage | `db.py` | SQLite through the standard `sqlite3` module; schema creation, in-place migration, seed rows. |

**Middleware order matters.** The rate limiter is added first and CORS second, so CORS is the outermost layer and even `429 Too Many Requests` replies carry CORS headers. Routers (not `/health`) require the API key when `API_KEY` is set; the comparison uses `hmac.compare_digest`.

## 3. How a request moves

### 3.1 One simulator turn

```mermaid
sequenceDiagram
  participant UI as Simulator page
  participant API as FastAPI
  participant LLM as LLM API
  UI->>API: POST /simulator/chat (prompt, history, message, scenario_context)
  Note over API: add harness rules: caller anonymous until verified, no placeholders, only facts from the record
  alt key configured
    API->>LLM: chat completion (temperature 0.7, capped by SIMULATOR_MAX_TOKENS)
    LLM-->>API: reply
    API-->>UI: response, mode = live, model
  else no key
    API-->>UI: scripted reply, mode = offline
  end
  Note over UI,API: if the live call raises, the rule engine answers and mode = fallback. If the API cannot be reached the page shows mode = unreachable.
```

The first turn of a chat sends the literal message `greeting`. The persona's fake account record travels as `scenario_context`; the harness presents it as *the application's records, returned only after the caller passes verification*, and tells the model to greet without a name. (Before v1.6.1 it was presented as the caller's own record, which made the agent greet by name; see CHANGELOG.)

### 3.2 Analyze, generate, apply

```mermaid
sequenceDiagram
  actor U as User
  participant UI as Analyzer page
  participant API as FastAPI
  participant LLM as LLM API
  participant DB as SQLite
  U->>UI: Analyze
  UI->>API: POST /analyzer/analyze (prompt, transcript, checklist)
  API->>LLM: diagnose (structured output TranscriptDiagnosis)
  LLM-->>API: failures, checklist results, sentiment
  API-->>UI: diagnosis, needs_evolution, measured latency and tokens
  Note over API,DB: nothing is saved
  U->>UI: Generate evolved prompt (only if wanted)
  UI->>API: POST /analyzer/evolve (prompt, transcript, failures)
  API->>LLM: rewrite (structured output PromptRewrite)
  LLM-->>API: improved prompt and summary
  API-->>UI: shown as not saved yet
  U->>UI: Apply
  UI->>API: POST /versions/ (prompt texts, summary, domain)
  API->>DB: INSERT one row
  API-->>UI: the new version
```

Design points:

- **Two model calls, not one.** Diagnosing and rewriting are different jobs; keeping them apart saves tokens on every analysis and lets the user decide.
- **`needs_evolution` is computed in code**, not by the model: true when a checklist item failed or a failure is Medium or worse. Low-severity notes stay visible but do not by themselves call for a rewrite.
- **One write.** Only `POST /versions/` saves a version, so a version is stored exactly once, tagged with its use case (`domain`). (Before v1.6.3 the server also saved during analysis, so every evolve left two rows.)
- **The analyzer returns measured facts.** `mode`, `latency_ms` and token counts come from the server, never from the model. Offline analysis shows "Not evaluated" for the checklist.
- **Thirteen failure categories**, including *Missing account data* (placeholders and failed lookups only) and *Unverified disclosure* (the agent used the caller's name or revealed a record before verification). The identity and no-nitpick rules are part of the analyzer's instructions; they are instructions to the model, not code checks.

## 4. Data

### 4.1 Persisted: `prompt_versions`

| Column | Notes |
| :--- | :--- |
| `id` | Auto-increment key. |
| `version_number` | `MAX + 1`, skipping 30, 40, 50 and 60 (the frontend reserves those for its built-in Healthcare, Pet Care, Banking and Telecom versions). Shared across use cases. |
| `timestamp` | UTC, `YYYY-MM-DD HH:MM:SS`. |
| `previous_prompt`, `improved_prompt`, `summary_of_changes` | The before and after texts and a short note. |
| `domain` | The use case: `hotel`, `airline`, `healthcare`, `pet_care`, `banking`, `telecom`. Added in v1.6.3 and migrated into old databases automatically; the seeded rows are tagged (v1-v3 airline, v13-v14 hotel). Older untagged rows are still guessed from prompt text by the frontend. |

SQLite runs in WAL mode. `GET /versions/{id}/diff` computes a line-level diff with `difflib`. There is no unique constraint on `version_number`, so two simultaneous saves could collide (acceptable for one user).

### 4.2 Not persisted

Conversations, test cases and analysis reports live in the browser's memory and are lost on refresh. There is no run history in the database. On Render's free tier the SQLite file itself does not survive a redeploy.

## 5. The model layer and its fallbacks

```mermaid
flowchart TD
  A["Analyze / evolve / generate"] --> P["Structured output<br/>beta.chat.completions.parse"]
  P -->|"schema not supported or error"| J["JSON mode<br/>validate by building the model"]
  J -->|"second failure, or no key"| R["Offline rule engine"]
  C["Chat turn"] --> LC["Live chat completion"]
  LC -->|"error"| RF["Rule engine, mode = fallback"]
  C -->|"no key"| RO["Rule engine, mode = offline"]
```

- **Provider switching is configuration.** The client uses the OpenAI SDK against `OPENAI_BASE_URL` with `OPENAI_MODEL`. Defaults are Groq (`https://api.groq.com/openai/v1`, `openai/gpt-oss-120b`); change both together for another provider. `LLM_REASONING_EFFORT` (for example `low`) is passed through for models that think before answering.
- **Reply cap.** `SIMULATOR_MAX_TOKENS` (default 1024) is a ceiling, not a target. Thinking models spend part of it on hidden reasoning, so a small cap cuts replies off mid-sentence.
- **The label is part of the contract.** Every simulator reply carries `mode` and, when a model answered, its name; the UI shows both. This exists because scripted answers once passed as model output for months.

## 6. The dashboard pipeline

```mermaid
flowchart LR
  C["Session conversations<br/>with analysis reports"] --> A["runsFromConversations"]
  A --> R["RunRecord list"]
  P["Placeholder runs<br/>only when no real run exists"] --> R
  X["Future run store<br/>one adapter, not built"] -.-> R
  R --> D["buildDashboardData"]
  V["Prompt versions<br/>from the backend"] --> D
  D --> U["Dashboard page"]
```

- A **`RunRecord`** is one analysed conversation: version id, score, failures with severity, mode, measured latency and tokens (null unless a live analysis measured them), time. It is the contract between any data source and the page.
- **Today** the source is the browser session. Conversations with no real analysis (including the built-in demo conversations, whose reports are samples) are ignored.
- **With no real run** the page runs the same code over 12 illustrative `PLACEHOLDER_RUNS`. Every affected section is tagged *Placeholder*, and a small note in the sidebar says none of it was measured. They are never mixed with real runs.
- **Registry facts are always real:** the version list, line-level diffs, persona counts and the newest version per use case.
- **Connecting a run store later** means persisting a run when an analysis completes, exposing it (for example `GET /api/v1/runs`), and writing one adapter that returns `RunRecord[]`. No endpoint exists yet.

## 7. Security and limits

- **Optional shared key.** When `API_KEY` is set, `/api/v1` routes need an `X-API-Key` header; `/health` stays open. It deters casual abuse; it is not authentication, and anything in a Vite bundle is public. Behind nginx the key is injected server-side.
- **Rate limit.** A per-client sliding 60-second window held in the process's memory (default 60 requests per minute, `429` with `Retry-After`). The client id is the IP address; `X-Forwarded-For` is trusted only when `TRUST_PROXY_HEADERS=true`, which the Render blueprint and the Docker compose file set.
- **CORS** is controlled by `ALLOWED_ORIGINS`; the default `*` triggers a startup warning.
- **Single-instance design.** The limiter is per process and SQLite is one file, so run one replica.
- **Privacy.** Prompts and transcripts go to the configured LLM provider. There is no PII redaction, login or retention policy. The built-in data is synthetic.

## 8. Deployment

| Setup | Shape | Notes |
| :--- | :--- | :--- |
| Local dev | Vite `:5173` to uvicorn `:8000` | Default `API_BASE` is `http://localhost:8000/api/v1`. |
| Docker Compose | nginx `:8080` to backend `:8000` (not published); volume `agentlab-data` for SQLite | nginx proxies `/api/` with a 120 s read timeout and a variable in `proxy_pass` so it starts even if the backend is down. |
| Render blueprint | Static frontend and a Python web service (`render.yaml`) | `VITE_API_BASE_URL` must end in `/api/v1` and is read when the site is built. The blueprint names the Groq defaults. Free instances sleep when idle and the disk does not persist. |
| AWS EC2 + Compose | Runbook and `bootstrap.sh` in `deploy/aws/` | Never executed. |

**CI** (`.github/workflows/ci.yml`) runs three jobs on every push and pull request: backend tests (offline, no key), frontend type check, lint and build, and a Docker build with a compose smoke test through the nginx proxy. There is no deploy job.

## 9. Design decisions worth knowing

| Decision | Why |
| :--- | :--- |
| A labelled offline fallback | The demo and the tests keep working without a key, and the label stops it from hiding real failures. |
| Diagnose, generate and apply are separate steps with one save | Avoids duplicate versions and lets the user decide whether a rewrite is wanted. |
| `needs_evolution` computed in code | A rule you can compute is testable; the model tends to always suggest a rewrite. |
| Store the use case with each version | Keeps each use case's history separate and removes a fragile keyword guess. |
| Run records as the dashboard's input | Real data, placeholders and a future run store all flow through the same, tested code. |
| Standard-library `sqlite3`, no ORM | One small table, no extra dependency. Move to Postgres with migrations when there is more than one server or more than prompt history to store. |

## 10. Where to extend

1. A run store and adapter, so conversations and analyses outlive the page (section 6).
2. A code-level check that no record facts appear before verification (today an instruction to the model).
3. A unique constraint on `version_number` with a single-statement insert.
4. Frontend tests (Vitest) for the store, the transcript reader and the dashboard maths; today those are covered by scratch checks outside the repo.
5. An evaluation harness: scripted scenarios per use case against the live model, a pass rate per prompt version.
6. Streaming replies, real authentication, and a shared rate limiter if the app ever runs on more than one instance.
