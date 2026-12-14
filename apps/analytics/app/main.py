from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.ai import router as ai_router
from app.api.analytics import router as analytics_router
from app.core.config import get_settings

settings = get_settings()

app = FastAPI(
    title="MediCore Analytics & AI Service",
    version="1.0.0",
    description=(
        "Operational KPIs (Pandas) & Guardrailed Agentic AI Assistant (LangGraph + pgvector). "
        "Never generates independent diagnoses or treatment recommendations."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(analytics_router)
app.include_router(ai_router)


@app.get("/health")
def health_check() -> JSONResponse:
    return JSONResponse(
        status_code=200,
        content={
            "success": True,
            "data": {
                "service": "medicore-analytics",
                "status": "ok",
                "aiEnabled": settings.ai_enabled,
                "aiProvider": settings.ai_provider,
                "diagnosticGenerationAllowed": False,
            },
        },
    )


@app.get("/api/v1/ai/flags")
def ai_feature_flags() -> JSONResponse:
    return JSONResponse(
        status_code=200,
        content={
            "success": True,
            "data": {
                "aiEnabled": settings.ai_enabled,
                "provider": settings.ai_provider,
                "degradedMode": not settings.ai_enabled,
                "hitlRequiredForWrites": True,
                "medicalDiagnosisBlocked": True,
            },
        },
    )
