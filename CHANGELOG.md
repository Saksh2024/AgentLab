# AgentLab - Project Changelog

All notable changes to the **AgentLab (AI Voice Agent Studio)** project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.6.7] - 2026-12-16

Small dashboard layout change, plus the first live checks of the 1.6.x behaviours.

### Changed
* **Placeholder note moved out of the dashboard.** The full-width amber banner is gone. The **Placeholder** tag now carries a small flask icon and a tooltip, and the explanation sits as small print at the bottom of the sidebar. The note shows only on the dashboard and only while no conversation has been analysed.
* New `usePlaceholderMode` hook (`features/dashboard/usePlaceholderMode.ts`) decides when placeholder mode is on, so the sidebar note and the dashboard tags always agree.

### Verified live (2026-12-16, Render, Groq `openai/gpt-oss-120b`)
* **Unverified disclosure fires.** A deliberately bad Hotel chat (agent used the caller's name, then listed three holds, before any verification) produced two *Unverified disclosure* failures at High severity.
* **One Generate then Apply gives one version.** Banking sample, Analyze, Generate, Apply: the Banking & Fraud filter on the Evolution page showed exactly one new version (v15, from v14), tagged Banking & Fraud.
* **Placeholder mode shows** the banner and Placeholder tags on a fresh dashboard. **Not yet seen live:** the placeholders disappearing after an analysis.

---

## [1.6.6] - 2026-12-14

Documentation and housekeeping after pull request #12. No application code changed.

### Added
* **`ARCHITECTURE.md`**: components, middleware order, the two request flows (a simulator turn; analyze, generate, apply), the `prompt_versions` data model, the model fallback ladder, the dashboard run-record pipeline, security limits, deployment shapes, CI jobs and design decisions. The diagrams are Mermaid, which GitHub renders from the Markdown.

### Changed
* **README**: new Architecture section (system diagram and four design points) and a documentation index in the layout list.
* **KNOWLEDGE_BASE**: the Technical Architecture section now points to `ARCHITECTURE.md`, notes the nginx and Render shapes, and its diagram labels say Groq and the offline engine.
* **`.gitignore`**: loose images in the repo root (`/*.jpg`, `/*.jpeg`, `/*.png`) are ignored so stray screenshots are never committed (pull request #8). Assets under `frontend/` are unaffected.

### Operations (done outside git)
* API keys were rotated as a precaution, and the key documents were moved out of the project folder. They were never tracked: `*.docx` is git-ignored and the files do not appear in the history.
* The old Render backend (`agentlab-backend`, still on the retired Gemini model) was suspended and then deleted. Only the Blueprint-managed `agentlab-backend-h2x6` remains, so a merge now deploys one backend and one frontend.
* The Word interview guides (not tracked, `*.docx` is ignored) were rebuilt to describe v1.6.5: the safer agent, the three-step analyzer, per-use-case versions and the computed dashboard. The plain-language guide was rewritten at a high-school reading level (shorter, no source tags, plain diagrams); the technical guide keeps the sources.

### Notes
* Entries 1.6.1 to 1.6.4 are dated 2026-12-14, but `git log` dates their commits 2026-12-13 (India time, +0530). Quote the git dates.
* The frontend has no test runner. The checks for the transcript reader, the sample transcripts and the dashboard maths were run as scratch scripts outside the repo, so CI does not run them. Turning them into Vitest tests is item 4 in `ARCHITECTURE.md`, section 10.
* Dashboard figures tagged *Placeholder* are illustrative and were never measured. Do not quote them as results.

---

## [1.6.5] - 2026-12-14

### Fixed
* **Dashboard showed invented numbers.** The KPI cards ("1,284 runs", "16/16 passed", "96.4%", "+28.4% gain", a fixed "top failure mode"), per-use-case pass rates and latencies, the score bars (a formula, `98 - 2.8 x position`), the failure percentages, 13 made-up recent analyses and the version "score gains" were all literals. Everything is now computed in `dashboardData.ts` from normalized run records and the real prompt versions. Version change counts are real line-level diffs.
* **Placeholder mode instead of an empty dashboard.** With no analysed conversations the page runs the same pipeline over 12 illustrative runs (`placeholderRuns.ts`; scores follow the analyzer's own formula so they never contradict themselves). Every affected section is tagged **Placeholder** and a banner explains that none of it was measured. The first real analysis replaces them all; they are never mixed with real runs.
* **Run source is a seam**: the dashboard consumes a `RunRecord` contract. Today `runsFromConversations()` supplies it from the browser session; a future backend run store only needs an adapter that returns `RunRecord[]` (see KNOWLEDGE_BASE.md).
* **Manual "Create New Version" form** on the Evolution page saved a version with no use case. It now has a use-case selector, and the page filters and badges versions by their saved use case, guessing from the prompt text only for older rows.
* Simulator copy no longer says "audio sandboxing": it is text only.

### Removed
* `runBatchRegression` in the store. Nothing called it, and it fabricated pass/fail results from hardcoded test ids (this was the "batch test").

### Added
* Root `README.md`: what the app is, the loop, how to run, test and deploy it, and its limits.

---

## [1.6.4] - 2026-12-14

### Fixed
* **Custom Sandbox sample transcript ignored the use case**: choosing Hotel loaded the hotel prompt but still showed the airline conversation. Each use case now has its own example transcript (`sampleTranscripts.ts`, each with a realistic flaw), swapped in when the use case changes. Once you type, import or clear the transcript it is left alone, and a **Load sample** button brings the example back.

---

## [1.6.3] - 2026-12-14

Analyzer flow reworked: ask first, generate on request, save once, and keep each use case's prompts separate. This replaces the 1.6.2 mechanism that reverted the rewrite in code.

### Changed
* **Analyze and evolve are now two steps, and neither saves anything.** `POST /analyzer/analyze` returns only the diagnosis (failures, per-item checklist, sentiment, measured metrics) plus `needs_evolution`, computed in code (a checklist item failed or a failure is Medium or worse). A new `POST /analyzer/evolve` writes the improved prompt, only when the user clicks "Generate evolved prompt". The model is no longer asked to rewrite the prompt during analysis, which also saves tokens on every run.
* The Analyzer page shows "Improve the prompt?" after an analysis. If nothing needs changing it says so and offers "Generate an improved prompt anyway". A generated rewrite can be applied or discarded.

### Fixed
* **Every evolve was saved twice**: the server saved a version during analysis and the Apply button saved it again, on saved runs and in the sandbox alike (and re-running an analysis saved yet another). Now only Apply saves, once.
* **Saved prompts had no use case**: the database stored no domain and the browser guessed hotel or airline from keywords, so a banking or telecom prompt saved from the sandbox was filed under Airline with an invented checklist. Versions now store their `domain` (new column, added to existing databases automatically; the seeded versions are tagged), and a new version inherits its own use case's checklist.
* New versions can no longer take the numbers the frontend reserves for its built-in Healthcare, Pet Care, Banking and Telecom prompts (30, 40, 50, 60), which would have overwritten them once the shared counter got that high.

### Added
* **Custom Sandbox use-case picker**: choosing a use case loads its latest prompt and checklist; evolved prompts are saved under that use case. Prompt Studio saves are tagged with the selected use case too.
* **Transcript import and a tolerant reader**: import `.txt`/`.json`, or paste text. Recognises more speaker labels, ignores timestamps and markdown bold, and joins unlabelled lines to the previous turn (a multi-line agent reply was previously read as customer turns). The sandbox shows how many turns it read.
* Tests: `test_evolve_and_versions.py` (13), plus updated `test_analyzer_meta.py`.

---

## [1.6.2] - 2026-12-14

### Fixed
* **Analyzer always "improved" the prompt**, even when every checklist item passed (a Low "lacks empathy" note was enough to offer Evolve, and the backend silently saved a new prompt version on every such run). Now, when every checklist item passes and no failure is Medium or worse, the prompt is returned unchanged, no version is saved, and the page says "No prompt change needed" instead of showing Evolve (`_skip_rewrite_when_passing`, enforced in code). The model is also told not to report stylistic nitpicks (NO-NITPICK RULE). Low-severity notes are still shown.
* **Custom Sandbox tab showed a saved run's old report** until you analysed something; it now shows an empty state.
* Saved runs that were never analysed showed a green "0% Compliance"; they now say "Not analyzed".

---

## [1.6.1] - 2026-12-14

Fixes from the first live test of v1.6.0 on Render (Groq `openai/gpt-oss-120b`).

### Fixed
* **Agent assumed the caller's identity**: the harness presented the persona record as "system record for this caller" and allowed a first-name greeting, so the agent greeted "Alex Mercer" and listed bookings with no verification. The record is now framed as data returned only after verification, the caller is anonymous until verified, and the greeting names no one (`SIMULATOR_HARNESS_RULES`, `SIMULATOR_DATA_HEADER`).
* **Analyzer missed it**: new failure category **Unverified disclosure** (13 categories now) for any turn that names the caller or reveals a record before verification. "Missing account data" is now limited to placeholders and failed lookups.
* **Model selector did nothing**: the "Target Model Provider" dropdown was never sent to the backend. It is replaced by a read-only label showing the model the backend reports (`model` field on the simulator response).
* **Stale provider defaults**: `config.py`, `render.yaml`, `docker-compose.yml` and both `.env.example` files now default to Groq (`https://api.groq.com/openai/v1`, `openai/gpt-oss-120b`, `LLM_REASONING_EFFORT=low`). `render.yaml` no longer points the frontend at the retired `agentlab-backend` host.

---

## [1.6.0] - 2026-12-13

Work after v1.5.0: making the live-LLM path honest and usable. Most items came from running the deployed app against a real model for the first time.

### Added
* **Reply-source label**: `POST /api/v1/simulator/chat` now returns `mode` (`live`, `offline` or `fallback`). The frontend keeps it as `simulatorMode` (plus `unreachable` when the API itself cannot be reached) and shows it in `SimulatorModeBadge`, replacing the old fake "Websocket Open" badge. The fallback warning log now includes the base URL, and API key / base URL values are trimmed of whitespace. Tests: `test_simulator_mode.py`.
* **Persona account records**: each of the 19 test personas has a fake account record (`SCENARIO_RECORDS` in `frontend/src/services/mockDb.ts`; the hotel facts mirror the offline engine: Motel Oracle / Grand Plaza Resort / Seaside Suites). The frontend sends the selected persona's record as the new optional `scenario_context` field, and the backend gives it to the model as "ACCOUNT DATA", the only account facts it may use.
* **Simulator harness rules** (`SIMULATOR_HARNESS_RULES`): never output bracketed placeholders such as `[payment deadline date]`, never claim a lookup that the data does not support, treat sandbox identity checks as passed once the caller supplies the asked-for details, and open briefly on the "greeting" turn.
* **Analyzer scoring**: `POST /api/v1/analyzer/analyze` accepts an optional `checklist` and returns `checklist_results` (pass/fail plus one sentence of evidence per item), `customer_sentiment`, and server-measured `mode`, `latency_ms`, `prompt_tokens` and `completion_tokens`. New failure category **Missing account data** (12 categories now). Tests: `test_analyzer_meta.py` (7).
* **Settings**: `SIMULATOR_MAX_TOKENS` (default 1024) and optional `LLM_REASONING_EFFORT` (e.g. `low`, for providers that support it).
* `deploy/aws/` EC2 + Docker Compose runbook and `bootstrap.sh`; compose port configurable via `HTTP_PORT`. The runbook has never been executed (the AWS account could not launch EC2).

### Changed
* The simulator reply cap was a hard-coded 250 tokens. It is now `SIMULATOR_MAX_TOKENS`.
* The Analyzer page no longer shows typed-in latency, cost, token and sentiment values, or checklist marks based on list position. It shows measured values or "n/a", scores each checklist item from the model's answer, and labels seeded reports as sample data. "Not evaluated" is shown for offline analysis. The success score now uses failure severity.

### Fixed
* **Replies cut off mid-sentence** on thinking models (Gemini 3.x Flash): hidden reasoning used up the 250-token cap, giving `finish_reason=length` after about 8-10 visible tokens. A warning is now logged whenever a reply is truncated.
* **Wrong prompt selected**: `fetchVersions` forced the highest-numbered version (v60, Telecom) even when Hotel was selected. It now keeps the current selection.
* **Evolve saved the wrong text**: a stored analysis report saved the old prompt plus the analyzer's summary sentence. The report now keeps the rewritten prompt, and Evolve is disabled for reports that have none.
* **Invented bookings**: the live model had no booking data, so it claimed lookups and left `[payment deadline date]` blanks. Fixed by persona records and harness rules above.

### Notes
* (Resolved in 1.6.1) `render.yaml` and `docker-compose.yml` defaulted `OPENAI_MODEL` to `gemini-2.5-flash`, which Google no longer serves to new users (HTTP 404).
* The frontend `VITE_API_BASE_URL` must end in `/api/v1` and match the real backend host name (Render may add a suffix such as `-h2x6`). It is only read at build time, so redeploy the frontend after changing it.
* Free LLM tiers are tightly limited (a Gemini free key returned HTTP 429 after 20 requests per model per day). When the limit is hit the app falls back to scripted replies and the badge says so.
* (Resolved in 1.6.5) The dashboard's per-domain scores and latencies, and the batch-regression code, were fixed sample values.

---

## [1.5.0] - 2026-11-09

### Added
* **Containerization**: `backend/Dockerfile` (python:3.11-slim, non-root user, healthcheck, SQLite on a `/data` volume, honours `$PORT`), `frontend/Dockerfile` (Node build, then unprivileged nginx with SPA fallback, asset caching and a `/api/` reverse proxy), `.dockerignore` files, and a root `docker-compose.yml` (`docker compose up --build` -> http://localhost:8080).
* **CI** (`.github/workflows/ci.yml`): backend pytest, frontend typecheck/lint/build, and a Docker compose smoke test through the nginx proxy.
* **Hardening**: optional `API_KEY` (`X-API-Key` header, constant-time compare), in-memory per-client rate limiting (`RATE_LIMIT_PER_MINUTE`, default 60, `TRUST_PROXY_HEADERS`), startup warnings for open CORS / no key, and `test_security.py` (6 tests).
* Frontend `apiFetch()` helper that attaches `VITE_API_KEY` when set.

### Changed
* Backend dependencies pinned; added `requirements-dev.txt` and `pytest.ini`.
* Replaced deprecated `@app.on_event("startup")` with a lifespan handler.
* `render.yaml`: `TRUST_PROXY_HEADERS` and `RATE_LIMIT_PER_MINUTE` set for the backend.

### Notes
* The API key and rate limiter are demo-grade. A `VITE_API_KEY` is visible in the browser bundle (the compose setup avoids this by having nginx inject the key). The rate limiter is per-process memory.
* SQLite on Render's free tier is still ephemeral; the Docker volume persists locally only.

---

## [1.4.0] - 2026-10-15

### Added
* **Expansion Across 6 Production Domains**:
  * Fully expanded system instructions compilation, conversational heuristics, and quality auditing across 6 production domains:
    1. **Hotel Stay & Booking Support** (Travel App / Hotel Concierge: "Book at $0" zero-upfront holds, hotel-specific free cancellation periods, "pay later" workflow, room upgrades, and after-midnight 24/7 keyless arrival).
    2. **Airlines Support - Cancellations & Rebooking** (Flight Support / SwiftAir: mandatory 6-digit PNR lookup, full name & mobile fallback verification, rebooking pipelines, anti-hallucination refund policies).
    3. **Healthcare & Clinical Intake** (Medical Clinic: HIPAA-compliant triage, orthopedic consultation booking with Dr. Reed, insurance intake, and strict 911 emergency safeguard triage for acute/life-threatening symptoms).
    4. **Pet Care & Veterinary Emergency** (Pet Concierge: grooming package bookings, mandatory Rabies & Bordetella vaccine validation, anxiety gentle care accommodations, and 24/7 toxic ingestion emergency triage).
    5. **Banking & Fraud Dispute Support** (Financial Services: multi-factor authentication, immediate debit/credit card locking, $450 fraud dispute case logging `#FD-8942`, daily wire limit elevation to $25,000 with 2FA push authorization).
    6. **Technical Support & Telecom** (Broadband Support: FiberGateway X3 red blinking optical light diagnostics, non-destructive 30-second modem power-cycling, Level-2 field technician dispatch ticket `#TC-7710`, and 1 Gbps Gigabit Fiber upgrades).
* **Automated Multi-Domain Test Suites**:
  * **Unified Multi-Domain Test Runner (`test_all_6_domains_suite.py`)**:
    * Comprehensive automated testing suite executing 16 multi-turn test scenarios across all 6 domains.
    * Automatically validates Meta-Prompt Compilation, Multi-Turn Conversational Dialogue Simulation, Intent Routing, Domain Keyword Alignment, and Transcript Quality Assurance (16/16 Passed, 100%).
  * **Pytest Test Integration (`test_pytest_domains.py`)**:
    * Parameterized test execution for pytest (`python -m pytest test_pytest_domains.py`), running prompt compilation and simulation QA across all 6 domains (12/12 Passed in 1.69s).
  * **Fast Deterministic Offline Mode**:
    * Defaulted diagnostic test suites to offline heuristic mode to guarantee instantaneous, reproducible test execution independent of external API quota or 503 gateway demand spikes, with optional `--live` flag for live Gemini models.
* **Frontend Seed Prompts & Multi-Domain Personas**:
  * Added prompt models and versions for all 6 domains (`ver_v1`–`ver_v3` Airline, `ver_v13`–`ver_v14` Hotel, `ver_v30` Healthcare, `ver_v40` Pet Care, `ver_v50` Banking, `ver_v60` Telecom) in `mockDb.ts`.
  * Updated `useAppStore.ts` with domain-aware fallback greetings across all 6 domains.
  * Added rich customer personas and simulation autoplay dialogues for all 6 domains in `mockCustomerDialogues` and `mockAgentDialogues`.

### Fixed
* **Pet Care Conversational Continuation**:
  * Fixed dialogue matching in `OpenAIClient.simulate_chat_turn` where customer responses confirming vaccination status without repeating the pet name ("Barnaby") or service package were misclassified as general policy queries rather than booking finalizations.
* **Airline Support Fallback Verification & Dedicated Branch**:
  * Implemented dedicated `is_flight` multi-turn dialogue routing branch in `OpenAIClient.simulate_chat_turn`.
  * Added history check for fallback verification so customer name/phone inputs directly retrieve booking details and process cancellation refunds without getting trapped in generic hotel or flight fallback prompts.
* **Initial Greeting Classification**:
  * Refined initial greeting detection to strictly match greeting words (`hi`, `hello`, `hey`) when utterances are short (<= 2 words), preventing compound initial inquiries like *"Hi, I have booked 3 places using Book at $0..."* from being incorrectly treated as empty greetings.
* **Guest Name Acknowledgment**:
  * Added guest name acknowledgment to hotel multi-booking cross-check replies.

### Verified
* **Automated Backend Suites**:
  * `test_all_6_domains_suite.py` — **16/16 Tests PASSED** (100% across all 6 domains).
  * `pytest test_pytest_domains.py` — **12/12 Tests PASSED** (100% in 1.69s).
  * `test_hotel_cases.py` — **5/5 Tests PASSED**.
  * `test_use_cases_3_to_6.py` — **8/8 Tests PASSED**.
  * `test_all_domains.py` — **6/6 Domains PASSED**.
  * `verify_app.py` & `verify_evolution.py` — **All diagnostics PASSED**.
* **Frontend Diagnostics**:
  * Production bundle build (`npm run build`) — **0 Errors** (1795 modules transformed in 1.01s).

---

## [1.3.0] - 2026-09-22

### Added
* **Context-Aware Intent Parsing ("Pay Later" / "Pay at Hotel" / "Hold Active")**:
  * Upgraded multi-turn dialogue engine to understand natural user sub-intents when responding to property selection prompts.
  * When a customer requests to *"pay later"*, *"pay at hotel"*, or *"keep hold active"*, the agent respects their preference, keeps the "Book at $0" hold active, confirms the payment deadline date, and asks if remaining holds should stay open or be released, rather than forcing immediate payment or prematurely releasing remaining holds.
* **Multi-Booking & "Book at $0" Finalization Workflow**:
  * Implemented multi-turn dialog flow for customers managing multiple "Book at $0" reservations simultaneously.
  * Agent prompts for registered name/phone verification to cross-check active holds, lists held properties with payment deadlines, and allows finalizing one property while automatically releasing unselected holds with $0 penalty.
* **Travel App Domain Meta-Prompt Compiler Upgrade**:
  * Updated Prompt Studio generator (`_heuristic_generate_prompt`) for Hotel/Travel App domain to natively generate system instructions, dialogue pipelines, and edge case rules for hotel-specific free cancellation periods, "Book at $0" payment cutoff rules, and "pay later" user preferences.

### Fixed
* **Flawed Confirmation Reference Code Regex Bug**:
  * Replaced greedy `\b[A-Za-z0-9]{6,8}\b` regex with strict alphanumeric pattern requiring digits (`\b(htl|res|pnr|ref|bk)[-_]?[0-9a-z]{3,6}\b`).
  * Fixed bug where standard English words of length 6-8 (like `"booked"`, `"places"`, `"finalize"`) were misidentified as confirmation codes, causing canned cancellation responses.
* **Property Entity Extraction Filter**:
  * Added disqualified words filter (`["cancellation", "policy", "yes", "option", "tomorrow", ...]`) to prevent phrases like *"yes the cancellation policy for this hotel is upto tomororrow"* from being extracted as hotel names.

---

## [1.2.0] - 2026-09-20

### Added
* **Dynamic Domain Customer Profiles**:
  * Created `getDomainCustomerProfiles` helper in `frontend/src/services/mockDb.ts`.
  * Updated `SimulatorPage.tsx` so Customer Profiles dynamically adapt to the active prompt version's domain (e.g., Hotel Booking personas: *Angry Guest (Lost Confirmation Code)*, *Polite Suite Modification*, *Late Check-in Request*, *Non-refundable Rate Cancellation*).
* **Comprehensive Project Documentation**:
  * Created `KNOWLEDGE_BASE.md` detailing system architecture, module breakdowns, API specifications, and local execution guides.
  * Created `CHANGELOG.md` tracking all historical and current releases.

### Fixed
* **Simulator Intent Classifier & Keyword Collision**:
  * Fixed keyword collision where messages containing `"bookings"` (e.g. *"i would like to cancel my bookings for motel oracle"*) triggered new booking logic instead of cancellation.
  * Re-ordered intent classification pipeline to prioritize **Cancellation & Refund** (`cancel`, `refund`) and **Modifications** (`rebook`, `modify`, `change date`) over generic booking keywords.
* **Entity Extraction & Context Awareness**:
  * Added property/hotel name parsing (e.g. *"Motel Oracle"*) to acknowledge user context in responses.
  * Updated cancellation turns to request booking confirmation codes or registered contact numbers instead of asking redundant check-in/check-out questions.
* **Backend Connection ("Failed to Fetch")**:
  * Launched background FastAPI backend service on `http://127.0.0.1:8000` with CORS support and SQLite DB initialization.
  * Configured Vite frontend dev server on `http://localhost:5173/`.

### Verified
* **Frontend Diagnostics**:
  * TypeScript type check (`tsc --noEmit`) — **0 Errors**.
  * Code linter check (`oxlint`) — **0 Errors**.
  * Vite production build (`vite build`) — **0 Errors**, 1795 modules transformed.

---

## [1.1.0] - 2026-08-01

### Added
* **SQLite Persistence Layer**:
  * Added `agentlab.db` SQLite database integration for storing prompt versions and revision histories.
* **Heuristic Offline Compiler**:
  * Implemented deep domain keyword compiler in `OpenAIClient` allowing prompt generation, simulation, and quality evaluation to function seamlessly offline when `OPENAI_API_KEY` is unconfigured.
* **Transcript Quality Analyzer**:
  * Integrated failure mode classification (`Ignored Customer Statement`, `Hallucination`, `Poor Empathy`, `Overly Verbose`) with auto-evolution prompt patching.

---

## [1.0.0] - 2026-07-08

### Added
* Initial release of **AgentLab (AI Voice Agent Studio)**.
* Core React 19 + TypeScript + Vite frontend with Tailwind CSS v4 styling.
* Initial single-page prompt compilation, simulator deck, and evolution diff interfaces.
* Initial seed data for Airline Customer Support agent personas.
