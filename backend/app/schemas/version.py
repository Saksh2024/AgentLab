from pydantic import BaseModel, Field
from typing import Optional

DOMAIN_PATTERN = r"^[a-z][a-z0-9_]{0,31}$"


class PromptVersionCreate(BaseModel):
    previous_prompt: str = Field(..., description="The original prompt before improvement")
    improved_prompt: str = Field(..., description="The improved prompt after analysis")
    summary_of_changes: str = Field(..., description="A concise summary of what changed and why")
    domain: Optional[str] = Field(
        default=None, pattern=DOMAIN_PATTERN,
        description="Use case this prompt belongs to (hotel, airline, healthcare, pet_care, banking, telecom). "
                    "Each domain keeps its own history. Optional for backward compatibility."
    )

class PromptVersionResponse(BaseModel):
    id: int
    version_number: int
    timestamp: str
    previous_prompt: str
    improved_prompt: str
    summary_of_changes: str
    domain: Optional[str] = None

class DiffChunk(BaseModel):
    line: str
    tag: str  # "equal", "insert", "delete", "replace", "modified"
    old_line: Optional[str] = None

class PromptDiffResponse(BaseModel):
    version_id: int
    version_number: int
    timestamp: str
    summary_of_changes: str
    previous_prompt: str
    improved_prompt: str
    diff: list[DiffChunk]

