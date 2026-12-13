from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import Optional

class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )

    OPENAI_API_KEY: Optional[str] = None
    # Defaults target Groq (OpenAI-compatible). Both are a pair: override them together for another provider.
    OPENAI_BASE_URL: Optional[str] = "https://api.groq.com/openai/v1"
    OPENAI_MODEL: str = "openai/gpt-oss-120b"
    API_V1_STR: str = "/api/v1"
    PROJECT_NAME: str = "AI Voice Agent Studio API"
    DATABASE_PATH: Optional[str] = None
    ALLOWED_ORIGINS: str = "*"
    # Optional shared secret; when set, API routes require an `X-API-Key` header.
    API_KEY: Optional[str] = None
    # Requests per client per minute on API routes (0 disables rate limiting).
    RATE_LIMIT_PER_MINUTE: int = 60
    # Honour X-Forwarded-For for client IPs (enable only behind a trusted proxy).
    TRUST_PROXY_HEADERS: bool = False
    # Upper bound for one simulator reply. Thinking models (e.g. gpt-oss, Gemini 3.x Flash) spend part of this
    # budget on hidden reasoning, so a small cap (the old 250) cuts the visible reply off mid-sentence.
    # It is only a ceiling: normal replies stop on their own after a few dozen tokens.
    SIMULATOR_MAX_TOKENS: int = 1024
    # Optional, e.g. "low" or "none". Sent as `reasoning_effort` for providers that support it
    # (Gemini and gpt-oss do; plain OpenAI chat models reject it, so leave unset for those).
    LLM_REASONING_EFFORT: Optional[str] = None

settings = Settings()
