# AgentLab (AI Voice Agent Studio)

A workbench for testing and improving the **system prompts of customer-support voice agents**. You compile a prompt for a use case, chat with it against a simulated customer, have an LLM diagnose the conversation, and, if you choose, evolve the prompt and keep a versioned history of every change.

It is a text-based simulation of voice agents. There is no speech, audio or telephony.

**Stack:** React + TypeScript + Vite + Tailwind + Zustand (frontend), FastAPI + SQLite (backend), any OpenAI-compatible LLM API (Groq `openai/gpt-oss-120b` by default).

## The loop

1. **Prompt Studio** (`/studio`): compile a system prompt, conversation flow and edge cases for a use case.
2. **Simulator Deck** (`/simulator`): chat with the agent as one of the test customers. Each persona has a fake account record the agent may use only after the caller is verified. A badge shows whether each reply came from the live LLM, the offline rules, or a fallback after a failed call.
3. **Quality Analyzer** (`/analyzer`), in three explicit steps:
   1. *Analyze* diagnoses a conversation: failures with severity, a per-item checklist score, customer sentiment, and the latency and token counts measured by the server. It saves nothing.
   2. *Generate evolved prompt* runs only when you ask for it, and also saves nothing.
   3. *Apply* is the only step that saves, and it saves one new version under the right use case.
   The **Custom Sandbox** tab analyzes any pasted or imported transcript (`.txt` or `.json`) against a chosen use case.
4. **Prompt Evolution** (`/evolution`): every saved version with a line-by-line diff, filterable by use case.
5. **Dashboard** (`/`): prompt registry, per-use-case results, score by prompt version and failure types, computed from run records. With no analysed conversations it shows clearly tagged **placeholder** figures so the layout is visible; real data replaces them automatically.

Six use cases ship with built-in prompts and personas: hotel, airline, healthcare, pet care, banking and telecom.

## Architecture

```mermaid
flowchart LR
  B["Browser<br/>React SPA, 5 pages<br/>Zustand store"] -->|"HTTP /api/v1"| N["nginx<br/>(Docker only)"]
  N --> F["FastAPI backend"]
  B -.->|"direct: local dev and Render"| F
  F --> S[("SQLite<br/>prompt_versions")]
  F --> L["LLM API<br/>OpenAI-compatible<br/>Groq gpt-oss-120b by default"]
  F --> H["Offline rule engine<br/>no key, or the LLM call failed"]
```

- **The browser owns the conversation state.** Chats, test cases and analyses live in memory; only prompt versions are saved, in SQLite, each tagged with its use case.
- **The backend never hides which path answered.** Every simulator reply says whether it came from the live model, the offline rules or a fallback after a failed call.
- **Nothing is saved by accident.** Analyzing and generating an evolved prompt write nothing; Apply is the single save.
- **The dashboard is computed, not typed in.** It reads run records, shows tagged placeholders when there are none, and is built so a future run store only needs one adapter.

Request flows (a simulator turn; analyze, generate, apply), the data model, the model fallback ladder, security and deployment are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Run it locally

You need Python 3.11+ and Node 22+.

```bash
# backend  (terminal 1)
cd backend
python -m venv .venv
.venv\Scripts\activate            # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env              # then put your key in OPENAI_API_KEY (optional, see below)
uvicorn app.main:app --port 8000

# frontend (terminal 2)
cd frontend
npm install
npm run dev                       # http://localhost:5173
```

The frontend talks to `http://localhost:8000/api/v1` unless `VITE_API_BASE_URL` says otherwise.

**No key?** Leave `OPENAI_API_KEY` empty and the app still runs on a built-in rule engine with scripted replies. The badge says "offline" so it is never mistaken for a real model.

**Docker:** `cp .env.example .env && docker compose up --build`, then open http://localhost:8080 (nginx serves the UI and proxies `/api/`).

## Configuration (backend environment variables)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `OPENAI_API_KEY` | unset | Provider key. Unset means offline mode. Never commit it. |
| `OPENAI_BASE_URL` | `https://api.groq.com/openai/v1` | Any OpenAI-compatible endpoint. |
| `OPENAI_MODEL` | `openai/gpt-oss-120b` | Change this and the base URL together for another provider. |
| `LLM_REASONING_EFFORT` | unset | e.g. `low`, for providers that support it. |
| `SIMULATOR_MAX_TOKENS` | `1024` | Ceiling for one simulator reply. |
| `API_KEY`, `RATE_LIMIT_PER_MINUTE`, `ALLOWED_ORIGINS`, `TRUST_PROXY_HEADERS`, `DATABASE_PATH` | see [KNOWLEDGE_BASE.md](KNOWLEDGE_BASE.md) | Security and storage settings. |

## Tests and checks

```bash
cd backend && pip install -r requirements-dev.txt && python -m pytest -q    # runs offline, no key needed
cd frontend && npm run typecheck && npm run lint && npm run build
```
CI (`.github/workflows/ci.yml`) runs exactly these on every push and pull request.

## Deploy

[`render.yaml`](render.yaml) is a Render blueprint for the backend (web service) and frontend (static site). Two things trip people up:
- `VITE_API_BASE_URL` must end in `/api/v1` and is read **at build time**, so rebuild the frontend after changing it.
- Render's free disk is wiped on every redeploy, so saved prompt versions disappear and only the built-in ones come back. Free instances also sleep after inactivity, so the first request can take about a minute.

An EC2 + Docker Compose runbook is in [`deploy/aws/`](deploy/aws/README.md). It has never been run end to end.

## Limits (please read before trusting a number)

- **Run history is not stored.** Conversations and analyses live in the browser session only, so the Dashboard resets on reload. Only prompt versions are saved, in SQLite. The dashboard is already built against a run-record shape; connecting a run store later means writing one adapter (see [KNOWLEDGE_BASE.md](KNOWLEDGE_BASE.md)).
- **Placeholders are not results.** Until a conversation is analysed, dashboard figures tagged *Placeholder* are illustrative and were never measured. They are never mixed with real runs.
- **The analyzer is an LLM's opinion**, not ground truth. Whether a rewrite is worthwhile (`needs_evolution`) is decided in code from the checklist and failure severities, but the failures and checklist marks themselves come from the model.
- **Free LLM tiers are tightly capped.** When a limit is hit the app falls back to scripted replies and says so in the badge.
- **No authentication.** `API_KEY` is only a shared secret that deters casual abuse; anything in a Vite bundle is public.

## Layout

```
backend/    FastAPI app (app/api, app/services, app/schemas, app/db.py) and tests (test_*.py)
frontend/   React app (src/features/{dashboard,prompt-studio,simulator,analyzer,evolution}, src/store, src/services)
deploy/     AWS runbook
render.yaml, docker-compose.yml
ARCHITECTURE.md     components, request flows, data model, security, deployment (with diagrams)
KNOWLEDGE_BASE.md   feature guide, API reference, settings
CHANGELOG.md        what changed in each release
```
