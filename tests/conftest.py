"""Fixtures compartilhadas pelos testes do backend."""
from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

# Evita que o app global de backend.main crie o banco de desenvolvimento durante os testes.
_BOOT_DB = Path(tempfile.gettempdir()) / "fazenda_pixel_pytest_boot.db"
os.environ.setdefault("DB_PATH", str(_BOOT_DB))
os.environ.setdefault("ALLOW_DEV_AUTH", "true")
os.environ.setdefault("SESSION_SECRET", "pytest-session-secret-with-more-than-32-chars")
os.environ.setdefault("TELEGRAM_BOT_TOKEN", "123456:PYTEST_BOT_TOKEN")
os.environ.setdefault("APP_ENV", "development")

from fastapi.testclient import TestClient  # noqa: E402

from backend import clock  # noqa: E402
from backend.config import Settings  # noqa: E402
from backend.main import create_app  # noqa: E402

FIXED_NOW = 1_800_000_000.0
BOT_TOKEN = "123456:PYTEST_BOT_TOKEN"
TEST_SECRET = "test-session-secret-0123456789-abcdefghijklmnop"


class ClockControl:
    def __init__(self, start: float = FIXED_NOW) -> None:
        self.t = float(start)

    def now(self) -> float:
        return self.t

    def advance(self, seconds: float) -> float:
        self.t += seconds
        return self.t

    def set(self, ts: float) -> None:
        self.t = float(ts)


@pytest.fixture
def clock_ctl(monkeypatch):
    ctl = ClockControl(FIXED_NOW)
    monkeypatch.setattr(clock, "now", ctl.now)
    return ctl


@pytest.fixture
def make_settings(tmp_path, clock_ctl):
    counter = {"n": 0}

    def _make(**overrides) -> Settings:
        counter["n"] += 1
        values = dict(
            env="development",
            db_path=tmp_path / f"fazenda_{counter['n']}.db",
            static_dir=ROOT / "frontend",
            bot_token=BOT_TOKEN,
            session_secret=TEST_SECRET,
            session_ttl_seconds=30 * 86400,
            init_data_max_age_seconds=86400,
            allow_dev_auth=True,
            game_epoch=FIXED_NOW,
            day_length_seconds=1200,
            season_days=7,
            weather_salt="test-weather",
            dev_auth_limit_per_minute=10,
            action_limit_per_10s=45,
        )
        values.update(overrides)
        return Settings(**values)

    return _make


@pytest.fixture
def settings(make_settings):
    return make_settings()


@pytest.fixture
def app(settings):
    return create_app(settings)


@pytest.fixture
def client(app):
    with TestClient(app) as c:
        yield c
