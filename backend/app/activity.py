"""In-memory log of what was done from the dashboard (cleared on restart)."""
import time
from collections import deque
from threading import Lock


class Activity:
    def __init__(self, size: int = 100):
        self._items = deque(maxlen=size)
        self._lock = Lock()

    def add(self, text: str, ok: bool = True):
        with self._lock:
            self._items.appendleft({"time": time.time(), "text": text, "ok": ok})

    def list(self) -> list[dict]:
        with self._lock:
            return list(self._items)
