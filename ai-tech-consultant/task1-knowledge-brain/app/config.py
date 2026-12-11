import os
from dataclasses import dataclass


@dataclass
class Settings:
    port: int = int(os.getenv("TASK1_PORT", os.getenv("PORT", "8001")))
    database_url: str = os.getenv("DATABASE_URL", "")
    sqlite_path: str = os.getenv(
        "TASK1_DB_PATH",
        os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "knowledge_brain.db"),
    )
    anthropic_api_key: str = os.getenv("ANTHROPIC_API_KEY", "").strip()
    claude_model: str = os.getenv("CLAUDE_MODEL", "claude-sonnet-4-5-20250929")
    claude_compare_model: str = os.getenv("CLAUDE_COMPARE_MODEL", "claude-haiku-4-5-20251001")
    embedding_provider: str = os.getenv("EMBEDDING_PROVIDER", "local-hybrid")
    similarity_threshold: float = float(os.getenv("SIMILARITY_THRESHOLD", "0.24"))
    sitemap_url: str = os.getenv(
        "SITEMAP_URL", "https://support.brilliantdirectories.com/support/sitemap.xml"
    )
    daily_update_hour_utc: int = int(os.getenv("DAILY_UPDATE_HOUR_UTC", "2"))


settings = Settings()
