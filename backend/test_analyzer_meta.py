"""The analyzer reports facts it measured itself (mode, latency, tokens) and a real per-item checklist."""
import asyncio
import json
from unittest.mock import AsyncMock, MagicMock

from app.schemas.analyzer import (
    AnalysisApiResponse, ChecklistResult, FailureCategory, IdentifiedFailure, Severity,
    TranscriptAnalysisRequest, TranscriptAnalysisResponse,
)
from app.services.analyzer_service import AnalyzerService
from app.services.llm.client import OpenAIClient

PROMPT = "You are a hotel concierge."
TRANSCRIPT = [
    {"role": "assistant", "content": "Hello!"},
    {"role": "user", "content": "I want to finalize my booking"},
    {"role": "assistant", "content": "Held until [payment deadline date]."},
]
CHECKLIST = ["Warmly greet the guest", "Never output placeholders"]


def _analysis(improved=PROMPT):
    return TranscriptAnalysisResponse(
        failures=[IdentifiedFailure(
            failure_type=FailureCategory.MISSING_DATA, severity=Severity.MEDIUM,
            reason="Agent left [payment deadline date] unfilled.", suggested_fix="Supply account data.")],
        improvement_summary="Add a rule to say when data is unavailable.",
        improved_prompt=improved,
        checklist_results=[
            ChecklistResult(criteria=CHECKLIST[0], passed=True, evidence="Opened with Hello!"),
            ChecklistResult(criteria=CHECKLIST[1], passed=False, evidence="Said [payment deadline date]."),
        ],
        customer_sentiment="neutral",
    )


def _live_client(parse_result=None, parse_error=None, create_result=None, create_error=None):
    client = OpenAIClient(api_key="test-key")
    if parse_error:
        client.client.beta.chat.completions.parse = AsyncMock(side_effect=parse_error)
    else:
        completion = MagicMock()
        completion.choices = [MagicMock()]
        completion.choices[0].message.parsed = parse_result
        completion.usage.prompt_tokens = 321
        completion.usage.completion_tokens = 45
        client.client.beta.chat.completions.parse = AsyncMock(return_value=completion)
    if create_error:
        client.client.chat.completions.create = AsyncMock(side_effect=create_error)
    elif create_result is not None:
        completion = MagicMock()
        completion.choices = [MagicMock()]
        completion.choices[0].message.content = json.dumps(create_result.model_dump())
        completion.usage.prompt_tokens = 111
        completion.usage.completion_tokens = 22
        client.client.chat.completions.create = AsyncMock(return_value=completion)
    return client


def _analyze(client, checklist=CHECKLIST):
    req = TranscriptAnalysisRequest(original_system_prompt=PROMPT, transcript=TRANSCRIPT, checklist=checklist)
    return asyncio.run(AnalyzerService(client).analyze(req))


def test_live_analysis_reports_measured_mode_latency_and_tokens():
    result = _analyze(_live_client(parse_result=_analysis()))
    assert isinstance(result, AnalysisApiResponse)
    assert result.mode == "live"
    assert result.latency_ms is not None and result.latency_ms >= 0
    assert (result.prompt_tokens, result.completion_tokens) == (321, 45)


def test_checklist_is_sent_to_the_model_and_results_come_back_per_item():
    client = _live_client(parse_result=_analysis())
    result = _analyze(client)
    sent = client.client.beta.chat.completions.parse.call_args.kwargs["messages"]
    assert "CHECKLIST:" in sent[1]["content"] and CHECKLIST[1] in sent[1]["content"]
    assert [(c.criteria, c.passed) for c in result.checklist_results] == [(CHECKLIST[0], True), (CHECKLIST[1], False)]
    # the failure text must not be copied onto every item
    assert len({c.evidence for c in result.checklist_results}) == 2


def test_instruction_tells_the_model_how_to_treat_missing_data():
    client = _live_client(parse_result=_analysis())
    _analyze(client)
    system = client.client.beta.chat.completions.parse.call_args.kwargs["messages"][0]["content"]
    assert "Missing account data" in system and "cannot see that information" in system


def test_instruction_flags_disclosure_before_identity_verification():
    client = _live_client(parse_result=_analysis())
    _analyze(client)
    system = client.client.beta.chat.completions.parse.call_args.kwargs["messages"][0]["content"]
    assert "Unverified disclosure" in system
    assert "BEFORE that point is a failure" in system
    assert "addresses the caller by name" in system


def _passing(improved, severity=None):
    failures = [] if severity is None else [IdentifiedFailure(
        failure_type=FailureCategory.POOR_EMPATHY, severity=severity,
        reason="Neutral tone.", suggested_fix="Add empathy.")]
    return TranscriptAnalysisResponse(
        failures=failures, improvement_summary="Add empathy.", improved_prompt=improved,
        checklist_results=[ChecklistResult(criteria=c, passed=True, evidence="ok") for c in CHECKLIST],
        customer_sentiment="neutral",
    )


def test_passing_conversation_with_only_a_low_note_gets_no_prompt_rewrite():
    # Model rewrites the prompt anyway (the real-world case: "lacks empathy", Low); code must revert it.
    client = _live_client(parse_result=_passing("You are a hotel concierge. Always be extra empathetic.", Severity.LOW))
    result = _analyze(client)
    assert result.improved_prompt == PROMPT                      # unchanged -> UI shows no Evolve button
    assert "No prompt change needed" in result.improvement_summary
    assert len(result.failures) == 1                              # the Low note stays visible


def test_clean_pass_with_no_failures_gets_no_prompt_rewrite():
    result = _analyze(_live_client(parse_result=_passing("rewritten for no reason")))
    assert result.improved_prompt == PROMPT and result.failures == []


def test_rewrite_is_kept_when_an_item_failed_or_a_serious_failure_exists():
    keep = OpenAIClient._skip_rewrite_when_passing
    assert keep(_analysis("better prompt"), PROMPT).improved_prompt == "better prompt"          # item failed
    serious = _passing("better prompt", Severity.MEDIUM)
    assert keep(serious, PROMPT).improved_prompt == "better prompt"                              # Medium failure
    assert keep(_passing("better prompt", Severity.HIGH), PROMPT).improved_prompt == "better prompt"


def test_instruction_tells_the_model_not_to_nitpick():
    client = _live_client(parse_result=_analysis())
    _analyze(client)
    system = client.client.beta.chat.completions.parse.call_args.kwargs["messages"][0]["content"]
    assert "NO-NITPICK RULE" in system and "unchanged" in system


def test_json_fallback_still_counts_as_live():
    client = _live_client(parse_error=RuntimeError("schema not supported"), create_result=_analysis())
    result = _analyze(client)
    assert result.mode == "live" and result.prompt_tokens == 111


def test_mode_is_fallback_when_both_model_calls_fail():
    client = _live_client(parse_error=RuntimeError("429"), create_error=RuntimeError("429"))
    result = _analyze(client)
    assert result.mode == "fallback"
    assert result.latency_ms is None and result.prompt_tokens is None  # nothing was measured, so nothing is invented
    assert result.checklist_results == []  # the rule engine cannot score a checklist


def test_mode_is_offline_without_a_key():
    result = _analyze(OpenAIClient(api_key=""))
    assert result.mode == "offline" and result.latency_ms is None


def test_request_without_checklist_still_valid():
    assert TranscriptAnalysisRequest(original_system_prompt="x", transcript=[]).checklist is None
