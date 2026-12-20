"""Regras puras de tempo de jogo: mundo, estações, clima, estágios e datas."""
from __future__ import annotations

import hashlib
import math
from datetime import datetime, timezone
from typing import Any, Optional

from . import content


# A virada do dia (missões diárias e presente) acontece à meia-noite de
# Brasília (UTC-3, sem horário de verão desde 2019).
DAY_TZ_OFFSET_SECONDS = -3 * 3600


def utc_day(ts: float) -> str:
    """Chave do dia do jogador (AAAA-MM-DD no fuso de Brasília/UTC-3)."""
    return datetime.fromtimestamp(ts + DAY_TZ_OFFSET_SECONDS, tz=timezone.utc).strftime("%Y-%m-%d")


def previous_utc_day(ts: float) -> str:
    return datetime.fromtimestamp(ts + DAY_TZ_OFFSET_SECONDS - 86400, tz=timezone.utc).strftime("%Y-%m-%d")


def _weather_for(day_number_abs: int, season_id: str, salt: str) -> str:
    digest = hashlib.sha256(f"{salt}:{day_number_abs}".encode("utf-8")).digest()
    roll = int.from_bytes(digest[:2], "big") % 100
    if season_id == "inverno":
        if roll < 16:
            return "neve"
        if roll < 32:
            return "chuva"
        if roll < 62:
            return "nuvem"
        return "sol"
    if roll < 14:
        return "chuva"
    if roll < 38:
        return "nuvem"
    return "sol"


def compute_world(now: float, *, epoch: float, day_length_seconds: int, season_days: int, weather_salt: str) -> dict[str, Any]:
    """Deriva o estado do mundo apenas do relógio do servidor."""
    day_length = max(60, int(day_length_seconds))
    season_days = max(2, int(season_days))
    elapsed = now - epoch
    day_number_abs = math.floor(elapsed / day_length)
    season_index = (day_number_abs // season_days) % len(content.SEASONS)
    day_in_season = day_number_abs % season_days
    year = day_number_abs // (season_days * len(content.SEASONS)) + 1
    season = content.SEASONS[season_index]
    weather_id = _weather_for(day_number_abs, season["id"], weather_salt)
    event: Optional[dict[str, Any]] = None
    if day_in_season >= season_days - 2:
        event = {
            "id": "feira_estacao",
            "name": "Feira da Estação",
            "description": f"Últimos dias da estação: +{content.EVENT_BONUS_PERCENT}% no valor de venda de tudo.",
            "bonus_percent": content.EVENT_BONUS_PERCENT,
        }
    seconds_into_day = elapsed - day_number_abs * day_length
    return {
        "day_abs": day_number_abs,
        "day": day_in_season + 1,
        "season_days": season_days,
        "season_index": season_index,
        "season_id": season["id"],
        "season_name": season["name"],
        "season_emoji": season["emoji"],
        "season_tagline": season["tagline"],
        "year": year,
        "weather_id": weather_id,
        "weather_name": content.WEATHERS[weather_id]["name"],
        "weather_emoji": content.WEATHERS[weather_id]["emoji"],
        "event": event,
        "day_length_seconds": day_length,
        "seconds_into_day": max(0.0, seconds_into_day),
        "seconds_to_next_day": max(0.0, day_length - seconds_into_day),
        "server_time": now,
    }


def growth_snapshot(planted_at: float, ready_at: float, now: float) -> dict[str, Any]:
    """Progresso e estágio visual (0..3) calculados no servidor."""
    total = max(0.001, ready_at - planted_at)
    remaining = max(0.0, ready_at - now)
    progress = min(1.0, max(0.0, (now - planted_at) / total))
    ready = now >= ready_at
    if ready:
        stage = 3
    else:
        stage = min(2, int(progress * 3))
    return {"progress": progress, "stage": stage, "ready": ready, "remaining": remaining}


def daily_effective_streak(last_claim: Optional[str], streak: int, now: float) -> int:
    """Sequência válida hoje: só continua se o último resgate foi hoje ou ontem."""
    if not last_claim:
        return 0
    today = utc_day(now)
    if last_claim == today or last_claim == previous_utc_day(now):
        return max(0, int(streak))
    return 0
