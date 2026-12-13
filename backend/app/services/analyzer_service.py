import logging
from app.schemas.analyzer import (
    TranscriptAnalysisRequest, AnalysisApiResponse, PromptEvolveRequest, PromptEvolveResponse,
)
from app.services.llm.client import OpenAIClient

logger = logging.getLogger(__name__)


class AnalyzerService:
    """Two separate steps, and neither one saves anything:
      1. analyze: diagnose a conversation (failures, checklist, sentiment, measured metrics).
      2. evolve:  rewrite the prompt, only when the user asks for it.
    Saving a prompt version is its own explicit call (POST /versions) made once, when the user applies the result.
    Before, analyze saved a version on the server and the Apply button saved it again, so every evolve was stored twice."""

    def __init__(self, llm_client: OpenAIClient = None):
        self.llm_client = llm_client

    async def analyze(self, request: TranscriptAnalysisRequest) -> AnalysisApiResponse:
        logger.info(f"Initiating transcript analysis. Transcript length: {len(request.transcript)} turns.")
        client = self.llm_client or OpenAIClient()
        try:
            analysis, meta = await client.analyze_transcript_with_meta(
                system_prompt=request.original_system_prompt,
                transcript=request.transcript,
                checklist=request.checklist,
            )
            response = AnalysisApiResponse(**analysis.model_dump(), **meta)
            logger.info(f"Successfully analyzed transcript. Identified {len(response.failures)} failures.")
            return response
        except Exception as exc:
            logger.error(f"Failed to analyze transcript: {str(exc)}")
            raise RuntimeError(f"Analyzer service failure: {str(exc)}")

    async def evolve(self, request: PromptEvolveRequest) -> PromptEvolveResponse:
        logger.info(f"Generating an evolved prompt from {len(request.failures)} failure(s).")
        client = self.llm_client or OpenAIClient()
        try:
            rewrite, meta = await client.evolve_prompt_with_meta(
                system_prompt=request.original_system_prompt,
                transcript=request.transcript,
                failures=request.failures,
                failed_checklist=request.failed_checklist,
            )
            return PromptEvolveResponse(**rewrite.model_dump(), **meta)
        except Exception as exc:
            logger.error(f"Failed to evolve prompt: {str(exc)}")
            raise RuntimeError(f"Evolve service failure: {str(exc)}")
