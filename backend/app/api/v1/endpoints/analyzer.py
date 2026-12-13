from fastapi import APIRouter, HTTPException, status
from app.schemas.analyzer import (
    TranscriptAnalysisRequest, AnalysisApiResponse, PromptEvolveRequest, PromptEvolveResponse,
)
from app.services.analyzer_service import AnalyzerService

router = APIRouter()
analyzer_service = AnalyzerService()

@router.post(
    "/analyze", 
    response_model=AnalysisApiResponse,
    status_code=status.HTTP_200_OK,
    summary="Analyze a complete voice conversation transcript",
    description="Diagnoses a conversation: failures, per-item checklist, sentiment and measured metrics. Does not rewrite the prompt and does not save anything; use /evolve for a rewrite."
)
@router.post(
    "/evaluate",
    response_model=AnalysisApiResponse,
    status_code=status.HTTP_200_OK,
    include_in_schema=False
)
async def analyze_transcript(request: TranscriptAnalysisRequest):
    try:
        response = await analyzer_service.analyze(request)
        return response
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc)
        )



@router.post(
    "/evolve",
    response_model=PromptEvolveResponse,
    status_code=status.HTTP_200_OK,
    summary="Generate an evolved system prompt from an analysis",
    description="Runs only on request. Rewrites the prompt to fix the failures found by /analyze. Saves nothing: apply it with POST /versions."
)
async def evolve_prompt(request: PromptEvolveRequest):
    try:
        return await analyzer_service.evolve(request)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc)
        )
