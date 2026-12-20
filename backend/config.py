"""Configuração do servidor, carregada exclusivamente de variáveis de ambiente.

Nenhum token ou segredo real vive no repositório. Para desenvolvimento local,
copie `.env.example` para `.env` e preencha os valores.
"""
from __future__ import annotations

import os
import secrets
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional


ROOT_DIR = Path(__file__).resolve().parent.parent


def load_dotenv(path: Path) -> None:
    """Carrega um .env simples sem sobrescrever variáveis já definidas."""
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


def _as_bool(value: Optional[str], default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "sim", "on"}


def _as_int(value: Optional[str], default: int) -> int:
    try:
        return int(value) if value is not None else default
    except ValueError:
        return default


def _parse_epoch(value: Optional[str]) -> float:
    if not value:
        return datetime(2026, 1, 1, tzinfo=timezone.utc).timestamp()
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    except ValueError:
        return datetime(2026, 1, 1, tzinfo=timezone.utc).timestamp()


def _env_file() -> Path:
    return Path(os.environ.get("ENV_FILE", ROOT_DIR / ".env"))


@dataclass(frozen=True)
class Settings:
    env: str
    db_path: Path
    static_dir: Path
    bot_token: Optional[str]
    session_secret: str
    session_ttl_seconds: int
    init_data_max_age_seconds: int
    allow_dev_auth: bool
    game_epoch: float
    day_length_seconds: int
    season_days: int
    weather_salt: str
    dev_auth_limit_per_minute: int = 10
    action_limit_per_10s: int = 45

    @property
    def is_production(self) -> bool:
        return self.env.lower() == "production"

    @classmethod
    def from_env(cls, *, load_env_file: bool = True) -> "Settings":
        env_file = _env_file()
        if load_env_file:
            load_dotenv(env_file)
        env = os.environ.get("APP_ENV", "development").strip().lower()
        db_raw = os.environ.get("DB_PATH", str(ROOT_DIR / "data" / "fazenda_pixel.db"))
        static_dir = Path(os.environ.get("STATIC_DIR", str(ROOT_DIR / "frontend"))).resolve()
        bot_token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip() or None
        secret = os.environ.get("SESSION_SECRET", "").strip()
        if not secret:
            if env == "production":
                raise RuntimeError("SESSION_SECRET é obrigatório em produção (mínimo de 32 caracteres).")
            secret = secrets.token_urlsafe(48)  # sessões locais caem ao reiniciar
        if env == "production":
            if len(secret) < 32:
                raise RuntimeError("SESSION_SECRET deve ter pelo menos 32 caracteres em produção.")
            if not bot_token:
                raise RuntimeError("TELEGRAM_BOT_TOKEN é obrigatório em produção.")
        allow_dev_auth = _as_bool(os.environ.get("ALLOW_DEV_AUTH"), default=env != "production")
        if env == "production" and allow_dev_auth:
            raise RuntimeError("ALLOW_DEV_AUTH precisa ficar desativado em produção.")
        db_path = Path(db_raw)
        if not db_path.is_absolute():
            db_path = (ROOT_DIR / db_path).resolve()
        return cls(
            env=env,
            db_path=db_path,
            static_dir=static_dir,
            bot_token=bot_token,
            session_secret=secret,
            session_ttl_seconds=_as_int(os.environ.get("SESSION_TTL_SECONDS"), 30 * 24 * 3600),
            init_data_max_age_seconds=_as_int(os.environ.get("INIT_DATA_MAX_AGE_SECONDS"), 86400),
            allow_dev_auth=allow_dev_auth,
            game_epoch=_parse_epoch(os.environ.get("GAME_EPOCH")),
            day_length_seconds=max(60, _as_int(os.environ.get("GAME_DAY_SECONDS"), 1200)),
            season_days=max(2, _as_int(os.environ.get("SEASON_DAYS"), 7)),
            weather_salt=os.environ.get("WEATHER_SALT", "fazenda-pixel-clima"),
            dev_auth_limit_per_minute=_as_int(os.environ.get("DEV_AUTH_LIMIT_PER_MINUTE"), 10),
            action_limit_per_10s=_as_int(os.environ.get("ACTION_LIMIT_PER_10S"), 45),
        )
