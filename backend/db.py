"""Camada SQLite: conexão, esquema e migrações simples.

Todas as mutações de jogo acontecem dentro de transações `BEGIN IMMEDIATE`,
serializadas também por um lock em processo. O SQLite em modo WAL garante
atomicidade e durabilidade sem exigir um servidor de banco separado.
"""
from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Union

SCHEMA_VERSION = 1

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS schema_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS players (
    id TEXT PRIMARY KEY,
    telegram_id INTEGER UNIQUE,
    dev_key TEXT UNIQUE,
    display_name TEXT NOT NULL,
    username TEXT,
    language_code TEXT,
    coins INTEGER NOT NULL DEFAULT 150 CHECK (coins >= 0),
    xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
    selected_seed TEXT NOT NULL DEFAULT 'trigo',
    tutorial_step INTEGER NOT NULL DEFAULT 0 CHECK (tutorial_step BETWEEN 0 AND 4),
    last_daily_claim TEXT,
    daily_streak INTEGER NOT NULL DEFAULT 0 CHECK (daily_streak >= 0),
    daily_best_streak INTEGER NOT NULL DEFAULT 0 CHECK (daily_best_streak >= 0),
    settings_json TEXT NOT NULL DEFAULT '{}',
    total_planted INTEGER NOT NULL DEFAULT 0,
    total_watered INTEGER NOT NULL DEFAULT 0,
    total_harvested INTEGER NOT NULL DEFAULT 0,
    total_sold INTEGER NOT NULL DEFAULT 0,
    total_earned INTEGER NOT NULL DEFAULT 0,
    total_spent INTEGER NOT NULL DEFAULT 0,
    total_crafted INTEGER NOT NULL DEFAULT 0,
    total_builds INTEGER NOT NULL DEFAULT 0,
    total_orchard_harvests INTEGER NOT NULL DEFAULT 0,
    total_quests INTEGER NOT NULL DEFAULT 0,
    risk_flags INTEGER NOT NULL DEFAULT 0,
    created_at REAL NOT NULL,
    last_seen_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_players_xp ON players(xp DESC);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    created_at REAL NOT NULL,
    expires_at REAL NOT NULL,
    last_used_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_player ON sessions(player_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS plots (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    plot_index INTEGER NOT NULL CHECK (plot_index BETWEEN 0 AND 49),
    unlocked INTEGER NOT NULL DEFAULT 0 CHECK (unlocked IN (0, 1)),
    crop_id TEXT,
    planted_at REAL,
    ready_at REAL,
    watered INTEGER NOT NULL DEFAULT 0 CHECK (watered IN (0, 1)),
    PRIMARY KEY (player_id, plot_index)
);

CREATE TABLE IF NOT EXISTS inventory (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    item_type TEXT NOT NULL CHECK (item_type IN ('crop', 'product', 'tree')),
    item_id TEXT NOT NULL,
    qty INTEGER NOT NULL CHECK (qty > 0),
    PRIMARY KEY (player_id, item_type, item_id)
);

CREATE TABLE IF NOT EXISTS player_crops (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    crop_id TEXT NOT NULL,
    planted INTEGER NOT NULL DEFAULT 0,
    harvested INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (player_id, crop_id)
);

CREATE TABLE IF NOT EXISTS buildings (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    building_id TEXT NOT NULL,
    level INTEGER NOT NULL CHECK (level >= 0),
    updated_at REAL NOT NULL,
    PRIMARY KEY (player_id, building_id)
);

CREATE TABLE IF NOT EXISTS decorations (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    decor_id TEXT NOT NULL,
    bought_at REAL NOT NULL,
    PRIMARY KEY (player_id, decor_id)
);

CREATE TABLE IF NOT EXISTS orchard (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    slot INTEGER NOT NULL CHECK (slot BETWEEN 0 AND 5),
    tree_id TEXT NOT NULL,
    planted_at REAL NOT NULL,
    ready_at REAL NOT NULL,
    times_harvested INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (player_id, slot)
);

CREATE TABLE IF NOT EXISTS quest_progress (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    period_key TEXT NOT NULL,
    quest_id TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    claimed_at REAL,
    PRIMARY KEY (player_id, period_key, quest_id)
);

CREATE TABLE IF NOT EXISTS achievements (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    achievement_id TEXT NOT NULL,
    unlocked_at REAL NOT NULL,
    claimed_at REAL,
    PRIMARY KEY (player_id, achievement_id)
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    idem_key TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    result_json TEXT NOT NULL,
    created_at REAL NOT NULL,
    PRIMARY KEY (player_id, idem_key)
);
CREATE INDEX IF NOT EXISTS idx_idem_created ON idempotency_keys(created_at);

CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id TEXT,
    kind TEXT NOT NULL,
    detail_json TEXT NOT NULL,
    ip_hash TEXT,
    created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_player_time ON audit_log(player_id, created_at);
"""


def connect(db_path: Union[str, Path]) -> sqlite3.Connection:
    conn = sqlite3.connect(str(db_path), timeout=15.0, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 15000")
    return conn


def init_db(db_path: Union[str, Path]) -> None:
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = connect(path)
    try:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("PRAGMA synchronous = NORMAL")
        conn.executescript(SCHEMA_SQL)
        conn.execute(
            "INSERT INTO schema_meta(key, value) VALUES('schema_version', ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (str(SCHEMA_VERSION),),
        )
    finally:
        conn.close()
