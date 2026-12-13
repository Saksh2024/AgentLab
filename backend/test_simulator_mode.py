
"""The simulator reports where each reply came from so the UI can't pass scripted replies off as an LLM."""
import asyncio
from unittest.mock import AsyncMock, MagicMock

from app.schemas.simulator import ChatSimulationRequest
from app.services.llm.client import OpenAIClient
from app.services.simulator_service import SimulatorService

REQ = ChatSimulationRequest(system_prompt="hotel concierge", history=[], latest_message="what reservations have i made")


def _run(client):
    return asyncio.run(SimulatorService(client).run_simulation_turn(REQ))


def test_mode_offline_without_api_key():
    assert _run(OpenAIClient(api_key="")).mode == "offline"


def test_mode_fallback_when_llm_call_fails():
    client = OpenAIClient(api_key="test-key")
    client.client.chat.completions.create = AsyncMock(side_effect=ConnectionError("Connection error."))
    result = _run(client)
    assert result.mode == "fallback"
    assert result.response  # the scripted reply is still returned


def test_mode_live_when_llm_answers():
    client = OpenAIClient(api_key="test-key")
    completion = MagicMock()
    completion.choices = [MagicMock()]
    completion.choices[0].message.content = "live reply"
    client.client.chat.completions.create = AsyncMock(return_value=completion)
    result = _run(client)
    assert (result.mode, result.response) == ("live", "live reply")


def test_settings_are_stripped_of_whitespace():
    client = OpenAIClient(api_key="  test-key\n", base_url=" https://example.com/v1/ \n")
    assert client.api_key == "test-key"
    assert client.base_url == "https://example.com/v1/"


def _live_client_capturing_calls():
    client = OpenAIClient(api_key="test-key")
    completion = MagicMock()
    completion.choices = [MagicMock()]
    completion.choices[0].message.content = "live reply"
    completion.choices[0].finish_reason = "stop"
    client.client.chat.completions.create = AsyncMock(return_value=completion)
    return client


def test_scenario_context_and_harness_rules_reach_the_model():
    client = _live_client_capturing_calls()
    req = ChatSimulationRequest(
        system_prompt="You are a hotel concierge.",
        history=[],
        latest_message="greeting",
        scenario_context="Guest on file: Alex Mercer. Hold: Motel Oracle, payment deadline Oct 25.",
    )
    asyncio.run(SimulatorService(client).run_simulation_turn(req))
    system_msg = client.client.chat.completions.create.call_args.kwargs["messages"][0]["content"]
    assert system_msg.startswith("You are a hotel concierge.")
    assert "Never output bracketed placeholders" in system_msg
    assert "ACCOUNT DATA (the application's records, returned only AFTER the caller passes verification" in system_msg
    assert "Motel Oracle, payment deadline Oct 25" in system_msg
    # The agent must be told the caller is anonymous until verified (no name greeting, no early disclosure).
    assert "ANONYMOUS until verified" in system_msg
    assert "Never greet by name" in system_msg
    assert "you may use the guest's first name" not in system_msg


def test_without_scenario_context_the_model_is_told_not_to_invent_data():
    client = _live_client_capturing_calls()
    asyncio.run(SimulatorService(client).run_simulation_turn(REQ))
    system_msg = client.client.chat.completions.create.call_args.kwargs["messages"][0]["content"]
    assert "Do not invent any account details" in system_msg
    assert "ACCOUNT DATA (the application's records" not in system_msg


def test_live_response_reports_the_real_model_and_offline_does_not():
    client = _live_client_capturing_calls()
    live = asyncio.run(SimulatorService(client).run_simulation_turn(REQ))
    assert live.mode == "live" and live.model == client.model
    offline = asyncio.run(SimulatorService(OpenAIClient(api_key="")).run_simulation_turn(REQ))
    assert offline.model is None


def test_scenario_context_is_optional_in_the_request_schema():
    assert ChatSimulationRequest(system_prompt="x", latest_message="hi").scenario_context is None


def test_offline_mode_ignores_scenario_context():
    req = ChatSimulationRequest(system_prompt="hotel concierge", latest_message="hi", scenario_context="anything")
    result = asyncio.run(SimulatorService(OpenAIClient(api_key="")).run_simulation_turn(req))
    assert result.mode == "offline" and result.response
