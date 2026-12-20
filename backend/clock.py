"""Relógio central do servidor.

Todo o tempo de jogo (crescimento, clima, missões diárias, recompensas) usa
`clock.now()`. Nos testes, basta substituir `backend.clock.now` para simular
a passagem do tempo — o cliente nunca informa datas ao servidor.
"""
from __future__ import annotations

import time


def now() -> float:
    return time.time()
