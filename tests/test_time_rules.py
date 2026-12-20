"""Regras puras de tempo: virada do dia (Brasília) e mundo determinístico."""
from __future__ import annotations

from datetime import datetime, timezone

from backend import content, engine


def _ts(y, m, d, hh, mm=0, ss=0) -> float:
    return datetime(y, m, d, hh, mm, ss, tzinfo=timezone.utc).timestamp()


def test_day_key_rolls_over_at_brasilia_midnight():
    # 02:59 UTC = 23:59 do dia anterior em Brasília (UTC-3).
    assert engine.utc_day(_ts(2026, 3, 10, 2, 59, 59)) == "2026-03-09"
    # 03:00 UTC = 00:00 em Brasília.
    assert engine.utc_day(_ts(2026, 3, 10, 3, 0, 0)) == "2026-03-10"
    assert engine.previous_utc_day(_ts(2026, 3, 10, 3, 0, 0)) == "2026-03-09"


def test_effective_streak_respects_brasilia_day_boundary():
    # Resgate às 23:00 de Brasília (02:00 UTC do dia seguinte em UTC).
    last_claim = engine.utc_day(_ts(2026, 3, 10, 2, 0, 0))
    # 10 minutos depois (00:10 em Brasília) ainda é o mesmo dia do jogo.
    assert engine.daily_effective_streak(last_claim, 3, _ts(2026, 3, 10, 3, 10, 0)) == 3
    # 23h50 depois (23:50 do dia seguinte em Brasília): sequência continua válida.
    assert engine.daily_effective_streak(last_claim, 3, _ts(2026, 3, 11, 2, 50, 0)) == 3
    # Dois dias depois: sequência expira.
    assert engine.daily_effective_streak(last_claim, 3, _ts(2026, 3, 12, 3, 0, 0)) == 0


def test_world_clock_is_deterministic_and_has_station_fair_on_last_two_days():
    kwargs = dict(epoch=_ts(2026, 1, 1, 0), day_length_seconds=1200, season_days=7, weather_salt="sal")
    first = engine.compute_world(kwargs["epoch"], **kwargs)
    same = engine.compute_world(kwargs["epoch"] + 1, **kwargs)
    assert first["season_id"] == "primavera" and first["day"] == 1
    assert first["weather_id"] == same["weather_id"]
    assert first["event"] is None
    day6 = engine.compute_world(kwargs["epoch"] + 1200 * 5 + 10, **kwargs)
    day7 = engine.compute_world(kwargs["epoch"] + 1200 * 6 + 10, **kwargs)
    assert day6["day"] == 6 and day6["event"] and day6["event"]["bonus_percent"] == content.EVENT_BONUS_PERCENT
    assert day7["day"] == 7 and day7["event"]["id"] == "feira_estacao"
    next_season = engine.compute_world(kwargs["epoch"] + 1200 * 7 + 10, **kwargs)
    assert next_season["season_id"] == "verao" and next_season["day"] == 1 and next_season["event"] is None
