"""Limites de frequência e detecção de padrões anormais.

Nada aqui bane jogadores automaticamente. Excesso de requisições recebe 429
com `Retry-After`; falhas repetidas geram eventos de auditoria e um contador
de risco para revisão humana posterior.
"""
from __future__ import annotations

import re
import threading
import time
from collections import defaultdict, deque
from hashlib import sha256
from typing import Deque, Optional

IDEM_KEY_RE = re.compile(r"^[A-Za-z0-9_.:-]{8,128}$")


class SlidingWindowLimiter:
    def __init__(self, time_fn=time.monotonic) -> None:
        self._events: dict[str, Deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()
        self._time_fn = time_fn
        self._calls = 0

    def check(self, key: str, limit: int, window_seconds: float, now: Optional[float] = None) -> float:
        """Retorna 0 se permitido, ou o número de segundos até poder tentar de novo."""
        now = self._time_fn() if now is None else now
        with self._lock:
            self._calls += 1
            if self._calls % 512 == 0:
                self._prune_all(now)
            q = self._events[key]
            cutoff = now - window_seconds
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= limit:
                retry = max(0.1, window_seconds - (now - q[0]))
                return retry
            q.append(now)
            return 0.0

    def reset(self) -> None:
        with self._lock:
            self._events.clear()

    def _prune_all(self, now: float) -> None:
        empty = []
        for key, q in self._events.items():
            while q and now - q[-1] > 3600:
                q.popleft()
            if not q:
                empty.append(key)
        for key in empty:
            self._events.pop(key, None)


class AnomalyTracker:
    """Conta rejeições por jogador e sinaliza excesso sem punir automaticamente."""

    def __init__(self, threshold: int = 15, window_seconds: float = 60.0) -> None:
        self.threshold = threshold
        self.window_seconds = window_seconds
        self._failures: dict[str, Deque[float]] = defaultdict(deque)
        self._last_alert: dict[str, float] = {}
        self._lock = threading.Lock()

    def record_failure(self, key: str, now: Optional[float] = None) -> bool:
        """Retorna True quando o limite de anomalia é cruzado (uma vez por janela)."""
        now = time.monotonic() if now is None else now
        with self._lock:
            q = self._failures[key]
            cutoff = now - self.window_seconds
            while q and q[0] <= cutoff:
                q.popleft()
            q.append(now)
            if len(q) >= self.threshold and now - self._last_alert.get(key, -1e9) > self.window_seconds:
                self._last_alert[key] = now
                return True
            return False

    def reset(self) -> None:
        with self._lock:
            self._failures.clear()
            self._last_alert.clear()


def request_fingerprint(endpoint: str, payload: dict) -> str:
    """Hash estável do endpoint + payload para detectar reuso indevido de chave."""
    import json

    raw = json.dumps({"endpoint": endpoint, "payload": payload}, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return sha256(raw.encode("utf-8")).hexdigest()
