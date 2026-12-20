"""Utilidades de teste (não são testes em si)."""
from __future__ import annotations

import hashlib
import hmac
import json
import sqlite3
import uuid
from typing import Any, Optional
from urllib.parse import urlencode


def sign_init_data(user: dict[str, Any], auth_date: int, bot_token: str, **extra: str) -> str:
    """Monta um initData válido exatamente como o Telegram faz."""
    params: dict[str, str] = {
        "auth_date": str(int(auth_date)),
        "query_id": "AAHdF6IQAAAAAN0XohDhrOrc",
        "user": json.dumps(user, separators=(",", ":"), ensure_ascii=False),
    }
    params.update(extra)
    data_check_string = "\n".join(f"{k}={params[k]}" for k in sorted(params))
    secret_key = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    params["hash"] = hmac.new(secret_key, data_check_string.encode(), hashlib.sha256).hexdigest()
    return urlencode(params)


def telegram_user(uid: int = 777001, first_name: str = "Ana", last_name: str = "Teste", username: str = "ana_teste") -> dict[str, Any]:
    return {"id": uid, "first_name": first_name, "last_name": last_name, "username": username, "language_code": "pt-BR"}


def make_player(client, dev_id: Optional[str] = None, name: str = "Jogador Teste") -> dict[str, str]:
    dev_id = dev_id or ("dev-" + uuid.uuid4().hex[:16])
    r = client.post("/api/auth/dev", json={"dev_id": dev_id, "display_name": name})
    assert r.status_code == 200, r.text
    token = r.json()["token"]
    return {"Authorization": f"Bearer {token}", "token": token, "dev_id": dev_id}


def act(client, headers: dict[str, str], action: str, body: Optional[dict[str, Any]] = None, key: Optional[str] = None):
    h = {"Authorization": headers["Authorization"], "Idempotency-Key": key or ("t-" + uuid.uuid4().hex)}
    return client.post(f"/api/actions/{action}", json=body if body is not None else {}, headers=h)


def state_of(client, headers: dict[str, str]) -> dict[str, Any]:
    r = client.get("/api/state", headers={"Authorization": headers["Authorization"]})
    assert r.status_code == 200, r.text
    return r.json()["state"]


def setup_service_player(app, clock_ctl, *, name: str = "Jogador", dev_id: Optional[str] = None) -> str:
    """Cria um jogador direto pelo serviço (sem passar pelo rate limit de auth)."""
    svc = app.state.service
    dev_id = dev_id or ("svc-" + uuid.uuid4().hex[:16])
    result = svc.authenticate_dev(dev_id, name, "test-ip-hash", clock_ctl.t)
    token = result["token"]
    from backend import auth

    return svc.resolve_session(token)


def run(svc, player_id: str, action: str, body: Optional[dict[str, Any]] = None, key: Optional[str] = None, ip_hash: str = "test-ip"):
    return svc.execute_action(player_id, action, body or {}, key or ("k-" + uuid.uuid4().hex), ip_hash)


def db_exec(app, sql: str, params: tuple = ()) -> None:
    conn = sqlite3.connect(str(app.state.settings.db_path))
    try:
        conn.execute(sql, params)
        conn.commit()
    finally:
        conn.close()


def db_query(app, sql: str, params: tuple = ()) -> list[sqlite3.Row]:
    conn = sqlite3.connect(str(app.state.settings.db_path))
    conn.row_factory = sqlite3.Row
    try:
        return conn.execute(sql, params).fetchall()
    finally:
        conn.close()


def set_coins(app, player_id: str, coins: int) -> None:
    db_exec(app, "UPDATE players SET coins = ? WHERE id = ?", (coins, player_id))


def add_inventory(app, player_id: str, item_type: str, item_id: str, qty: int) -> None:
    conn = sqlite3.connect(str(app.state.settings.db_path))
    try:
        conn.execute(
            """INSERT INTO inventory(player_id, item_type, item_id, qty) VALUES(?,?,?,?)
               ON CONFLICT(player_id, item_type, item_id) DO UPDATE SET qty = qty + excluded.qty""",
            (player_id, item_type, item_id, qty),
        )
        conn.commit()
    finally:
        conn.close()


def finish_tutorial(app, clock_ctl, player_id: str) -> None:
    """Percorre o tutorial via serviço: plantar, regar, colher e vender."""
    svc = app.state.service
    svc.execute_action(player_id, "plant", {"plot_index": 0, "crop_id": "trigo"}, "tut-plant-" + uuid.uuid4().hex)
    svc.execute_action(player_id, "water", {"plot_index": 0}, "tut-water-" + uuid.uuid4().hex)
    clock_ctl.advance(30)
    svc.execute_action(player_id, "harvest", {"plot_index": 0}, "tut-harvest-" + uuid.uuid4().hex)
    svc.execute_action(player_id, "sell", {"item_type": "crop", "item_id": "trigo", "qty": 2}, "tut-sell-" + uuid.uuid4().hex)
