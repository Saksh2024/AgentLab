from pydantic import BaseModel, Field
from typing import List, Literal, Optional
from enum import Enum

class FailureCategory(str, Enum):
    IGNORED_CUSTOMER_STATEMENT = "Ignored customer statement"
    HALLUCINATION = "Hallucination"
    POOR_EMPATHY = "Poor empathy"
    WRONG_LANGUAGE = "Wrong language"
    REPEATED_RESPONSE = "Repeated response"
    CONVERSATION_DEAD_END = "Conversation dead end"
    MISSED_OBJECTIVE = "Missed objective"
    POOR_ESCALATION = "Poor escalation"
    INCORRECT_INFORMATION = "Incorrect information"
    OVERLY_VERBOSE = "Overly verbose"
    MISSING_DATA = "Missing account data"
    UNVERIFIED_DISCLOSURE = "Unverified disclosure"
    OTHER = "Other"

class Severity(str, Enum):
    LOW = "Low"
    MEDIUM = "Medium"
    HIGH = "High"
    CRITICAL = "Critical"

class IdentifiedFailure(BaseModel):
    failure_type: FailureCategory = Field(..., description="The category of the failure")
    severity: Severity = Field(..., description="The severity of the failure")
    reason: str = Field(..., description="Detailed explanation of what went wrong")
    suggested_fix: str = Field(..., description="Actionable recommendation to fix this specific failure")

class ChecklistResult(BaseModel):
    criteria: str = Field(..., description="The checklist item being evaluated, copied exactly as given")
    passed: bool = Field(..., description="True if the agent met the item (or the conversation never tested it)")
    evidence: str = Field(..., description="One short sentence citing what the agent actually said or did")

class TranscriptAnalysisRequest(BaseModel):
    original_system_prompt: str = Field(..., description="The system prompt used during the conversation")
    transcript: List[dict] = Field(..., description="The array of messages from the conversation (role, content)")
    checklist: Optional[List[str]] = Field(
        default=None, max_length=20,
        description="Optional checklist of requirements to score pass/fail against the transcript"
    )

class TranscriptDiagnosis(BaseModel):
    """What the analysis call asks the model for: diagnosis only. The prompt rewrite is a separate, on-demand step."""
    failures: List[IdentifiedFailure] = Field(..., description="List of identified issues in the transcript")
    checklist_results: List[ChecklistResult] = Field(
        default_factory=list,
        description="One entry per requested checklist item; empty when no checklist was supplied"
    )
    customer_sentiment: Literal["positive", "neutral", "negative"] = Field(
        default="neutral",
        description="The CUSTOMER's overall tone across the conversation, judged from the customer's own messages"
    )


class TranscriptAnalysisResponse(TranscriptDiagnosis):
    # Left empty by /analyze. They are filled by /evolve (and by the offline heuristic engine, which still
    # produces a rewrite in one pass for the legacy test scripts).
    improvement_summary: str = Field(default="", description="Summary of the rewrite; empty until /evolve runs")
    improved_prompt: str = Field(default="", description="Rewritten prompt; empty until /evolve runs")


class AnalysisApiResponse(TranscriptAnalysisResponse):
    """What the API returns: the model's analysis plus facts measured by the server (never produced by the model)."""
    mode: Literal["live", "offline", "fallback"] = Field(
        default="live",
        description="live = analysed by the LLM; offline = no API key (rule-based analysis); fallback = the LLM call failed"
    )
    latency_ms: Optional[int] = Field(default=None, description="Measured wall-clock time of the LLM analysis call")
    prompt_tokens: Optional[int] = Field(default=None, description="Input tokens reported by the provider")
    completion_tokens: Optional[int] = Field(default=None, description="Output tokens reported by the provider")
    needs_evolution: bool = Field(
        default=False,
        description="Computed in code, not by the model: true when a checklist item failed or a failure is Medium or worse"
    )


class PromptRewrite(BaseModel):
    improved_prompt: str = Field(..., description="The complete rewritten system prompt")
    improvement_summary: str = Field(..., description="One or two sentences saying exactly what changed and why")


class PromptEvolveRequest(BaseModel):
    original_system_prompt: str = Field(..., description="The prompt that was analysed")
    transcript: List[dict] = Field(default_factory=list, description="The analysed conversation (role, content)")
    failures: List[IdentifiedFailure] = Field(default_factory=list, description="Failures found by /analyze")
    failed_checklist: List[str] = Field(default_factory=list, max_length=20, description="Checklist items that failed")


class PromptEvolveResponse(PromptRewrite):
    mode: Literal["live", "offline", "fallback"] = Field(default="live")
    latency_ms: Optional[int] = None
    prompt_tokens: Optional[int] = None
    completion_tokens: Optional[int] = None
