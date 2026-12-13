"""Evolve is a separate, on-demand step; nothing is saved until the user applies; versions are kept per domain."""
import asyncio
import json
import sqlite3
from unittest.mock import AsyncMock, MagicMock

import pytest

import app.db as db
from app.schemas.analyzer import (
    FailureCategory, IdentifiedFailure, PromptEvolveRequest, PromptRewrite, Severity,
    TranscriptAnalysisRequest,
)
from app.schemas.version import PromptVersionCreate
from app.services.analyzer_service import AnalyzerService
from app.services.llm.client import OpenAIClient
from app.services.version_service import VersionService

PROMPT = "You are a hotel concierge."
FAILURE = IdentifiedFailure(
    failure_type=FailureCategory.UNVERIFIED_DISCLOSURE, severity=Severity.HIGH,
    reason="Listed bookings before verifying the caller.", suggested_fix="Verify identity before sharing records.")
TRANSCRIPT = [{"role": "assistant", "content": "Hi Alex, you have 3 holds."}]


@pytest.fixture()
def tmp_db(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "test.db")
    db.init_db()
    return tmp_path / "test.db"


def _count(path):
    with sqlite3.connect(str(path)) as c:
        return c.execute("SELECT COUNT(*) FROM prompt_versions").fetchone()[0]


def _live_client(rewrite=None, parse_error=None, create_content=None):
    client = OpenAIClient(api_key="test-key")
    if parse_error:
        client.client.beta.chat.completions.parse = AsyncMock(side_effect=parse_error)
    else:
        completion = MagicMock()
        completion.choices = [MagicMock()]
        completion.choices[0].message.parsed = rewrite
        completion.usage.prompt_tokens = 200
        completion.usage.completion_tokens = 60
        client.client.beta.chat.completions.parse = AsyncMock(return_value=completion)
    if create_content is not None:
        completion = MagicMock()
        completion.choices = [MagicMock()]
        completion.choices[0].message.content = create_content
        completion.usage.prompt_tokens = 100
        completion.usage.completion_tokens = 30
        client.client.chat.completions.create = AsyncMock(return_value=completion)
    return client


def _evolve(client, failures=(FAILURE,), failed_checklist=()):
    req = PromptEvolveRequest(original_system_prompt=PROMPT, transcript=TRANSCRIPT,
                              failures=list(failures), failed_checklist=list(failed_checklist))
    return asyncio.run(AnalyzerService(client).evolve(req))


# ---- evolve ---------------------------------------------------------------------------------------------

def test_evolve_returns_the_models_rewrite_with_measured_metrics():
    client = _live_client(rewrite=PromptRewrite(improved_prompt=PROMPT + " Verify first.", improvement_summary="Added verification."))
    result = _evolve(client, failed_checklist=["Verify identity"])
    assert result.improved_prompt == PROMPT + " Verify first."
    assert result.improvement_summary == "Added verification."
    assert result.mode == "live" and (result.prompt_tokens, result.completion_tokens) == (200, 60)
    sent = client.client.beta.chat.completions.parse.call_args.kwargs["messages"][1]["content"]
    assert "Listed bookings before verifying" in sent and "Verify identity" in sent and PROMPT in sent


def test_evolve_saves_nothing(tmp_db):
    before = _count(tmp_db)
    _evolve(_live_client(rewrite=PromptRewrite(improved_prompt="new prompt", improvement_summary="x")))
    assert _count(tmp_db) == before


def test_analyze_saves_nothing_either(tmp_db):
    # Regression: analyze used to save a version on the server, and Apply saved it again (two copies per evolve).
    before = _count(tmp_db)
    client = OpenAIClient(api_key="")      # offline rule engine: it produces failures and used to auto-save a rewrite
    req = TranscriptAnalysisRequest(original_system_prompt="You are a bot.", transcript=[
        {"role": "user", "content": "I lost my booking and this is terrible"},
        {"role": "assistant", "content": "No."}])
    asyncio.run(AnalyzerService(client).analyze(req))
    assert _count(tmp_db) == before


def test_empty_rewrite_falls_back_to_the_original_prompt():
    result = _evolve(_live_client(rewrite=PromptRewrite(improved_prompt="   ", improvement_summary="")))
    assert result.improved_prompt == PROMPT


def test_json_fallback_path_for_evolve():
    client = _live_client(parse_error=RuntimeError("schema not supported"),
                          create_content=json.dumps({"improved_prompt": "P2", "improvement_summary": "S2"}))
    result = _evolve(client)
    assert result.improved_prompt == "P2" and result.mode == "live" and result.prompt_tokens == 100


def test_offline_evolve_uses_the_rule_engine_and_says_so():
    result = _evolve(OpenAIClient(api_key=""), failures=[IdentifiedFailure(
        failure_type=FailureCategory.POOR_EMPATHY, severity=Severity.MEDIUM, reason="r", suggested_fix="Add empathy.")])
    assert result.mode == "offline" and result.improved_prompt.startswith(PROMPT)
    assert result.improved_prompt != PROMPT and result.improvement_summary.startswith("Rule-based rewrite")


def test_both_model_calls_failing_marks_fallback():
    result = _evolve(_live_client(parse_error=RuntimeError("429"), create_content=None))
    assert result.mode == "fallback"


# ---- per-domain versions --------------------------------------------------------------------------------

def test_version_is_saved_with_its_domain(tmp_db):
    svc = VersionService()
    created = svc.create_version(PromptVersionCreate(
        previous_prompt="a", improved_prompt="b", summary_of_changes="c", domain="banking"))
    assert created.domain == "banking"
    assert [v.domain for v in svc.get_all_versions() if v.id == created.id] == ["banking"]


def test_domain_is_optional_but_validated():
    assert PromptVersionCreate(previous_prompt="a", improved_prompt="b", summary_of_changes="c").domain is None
    with pytest.raises(ValueError):
        PromptVersionCreate(previous_prompt="a", improved_prompt="b", summary_of_changes="c", domain="Not A Domain!")


def test_seeded_versions_are_tagged_with_their_domain(tmp_db):
    by_number = {v.version_number: v.domain for v in VersionService().get_all_versions()}
    assert by_number[1] == by_number[2] == by_number[3] == "airline"
    assert by_number[13] == by_number[14] == "hotel"


def test_old_database_without_the_column_is_migrated_in_place(tmp_path, monkeypatch):
    old = tmp_path / "old.db"
    with sqlite3.connect(str(old)) as c:
        c.execute("""CREATE TABLE prompt_versions (id INTEGER PRIMARY KEY AUTOINCREMENT, version_number INTEGER NOT NULL,
                     timestamp TEXT NOT NULL DEFAULT (datetime('now')), previous_prompt TEXT NOT NULL,
                     improved_prompt TEXT NOT NULL, summary_of_changes TEXT NOT NULL)""")
        c.execute("INSERT INTO prompt_versions (version_number, previous_prompt, improved_prompt, summary_of_changes) VALUES (14,'a','b','c')")
        c.execute("INSERT INTO prompt_versions (version_number, previous_prompt, improved_prompt, summary_of_changes) VALUES (15,'a','b','c')")
    monkeypatch.setattr(db, "DB_PATH", old)
    db.init_db()
    domains = {v.version_number: v.domain for v in VersionService().get_all_versions()}
    assert domains == {14: "hotel", 15: None}     # known seed backfilled; a user's untagged row is left alone


def test_new_versions_never_reuse_the_numbers_the_frontend_reserves(tmp_db):
    svc = VersionService()
    with sqlite3.connect(str(tmp_db)) as c:
        c.execute("INSERT INTO prompt_versions (version_number, previous_prompt, improved_prompt, summary_of_changes) VALUES (29,'a','b','c')")
    created = svc.create_version(PromptVersionCreate(previous_prompt="a", improved_prompt="b", summary_of_changes="c"))
    assert created.version_number == 31      # 30 is the built-in Healthcare version in the UI


# ---- HTTP routes ----------------------------------------------------------------------------------------

def test_routes_analyze_then_evolve_then_apply_saves_exactly_one_version(tmp_db, monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import app
    import app.api.v1.endpoints.analyzer as analyzer_endpoint

    # Force the offline rule engine regardless of any key in the developer's environment.
    monkeypatch.setattr(analyzer_endpoint, "analyzer_service", AnalyzerService(OpenAIClient(api_key="")))
    api = TestClient(app)
    before = _count(tmp_db)

    transcript = [{"role": "user", "content": "I lost my booking code, this is unacceptable and urgent"},
                  {"role": "assistant", "content": "You must give the code."}]
    r = api.post("/api/v1/analyzer/analyze", json={"original_system_prompt": "You are a bot.", "transcript": transcript})
    assert r.status_code == 200, r.text
    analysis = r.json()
    assert analysis["improved_prompt"] == "" and analysis["needs_evolution"] is True
    assert _count(tmp_db) == before                                   # analyze saved nothing

    r = api.post("/api/v1/analyzer/evolve", json={"original_system_prompt": "You are a bot.", "transcript": transcript,
                                                  "failures": analysis["failures"]})
    assert r.status_code == 200, r.text
    rewrite = r.json()
    assert rewrite["improved_prompt"].startswith("You are a bot.") and rewrite["improved_prompt"] != "You are a bot."
    assert _count(tmp_db) == before                                   # evolve saved nothing

    r = api.post("/api/v1/versions/", json={"previous_prompt": "You are a bot.", "improved_prompt": rewrite["improved_prompt"],
                                            "summary_of_changes": rewrite["improvement_summary"], "domain": "airline"})
    assert r.status_code == 201, r.text
    assert r.json()["domain"] == "airline"
    assert _count(tmp_db) == before + 1                               # Apply saved exactly one
