from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file="../../.env", extra="ignore")

    environment: str = Field(default="development", alias="NODE_ENV")
    analytics_port: int = Field(default=8000, alias="ANALYTICS_PORT")
    database_url: str = Field(
        default="postgresql://medicore:change_me_local_postgres_password@localhost:5432/medicore_db",
        alias="DATABASE_URL",
    )
    jwt_access_secret: str = Field(
        default="dev_only_replace_with_32_char_access_secret_key",
        min_length=32,
        alias="JWT_ACCESS_SECRET",
    )
    internal_service_secret: str = Field(
        default="dev_only_replace_with_32_char_internal_secret",
        min_length=32,
        alias="INTERNAL_SERVICE_SECRET",
    )
    ai_provider: str = Field(default="mock_deterministic", alias="AI_PROVIDER")
    ai_enabled: bool = Field(default=True, alias="AI_ENABLED")
    ai_max_retries: int = Field(default=2, ge=0, le=5, alias="AI_MAX_RETRIES")
    ai_timeout_seconds: int = Field(default=15, ge=1, le=60, alias="AI_TIMEOUT_SECONDS")
    api_internal_url: str = Field(default="", alias="API_INTERNAL_URL")


@lru_cache
def get_settings() -> Settings:
    return Settings()
