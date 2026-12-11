import threading
import time
from datetime import datetime, timezone
from typing import Optional

from .config import settings
from .db import KnowledgeStore
from .rag import run_sitemap_crawl


class DailyKnowledgeScheduler:
    """Runs daily incremental sitemap updates to keep Knowledge Brain synchronized."""

    def __init__(self, store: KnowledgeStore, max_articles_per_run: int = 12) -> None:
        self.store = store
        self.max_articles_per_run = max_articles_per_run
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self.last_run_date: Optional[str] = None

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._thread = threading.Thread(target=self._loop, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()

    def trigger_now(self, max_articles: Optional[int] = None) -> dict:
        self.last_run_date = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        return run_sitemap_crawl(
            self.store,
            max_articles=max_articles or self.max_articles_per_run,
            process_screenshots=True,
            trigger_type="daily_schedule",
        )

    def _loop(self) -> None:
        while not self._stop_event.wait(300):
            now = datetime.now(timezone.utc)
            today = now.strftime("%Y-%m-%d")
            if now.hour == settings.daily_update_hour_utc and self.last_run_date != today:
                try:
                    self.trigger_now()
                except Exception:
                    pass
