"""Autenticação Telegram, sessões e cabeçalhos de segurança."""
from __future__ import annotations

import dataclasses
import json

from fastapi.testclient import TestClient

from backend.main import create_app
from tests.conftest import BOT_TOKEN, FIXED_NOW
from tests.helpers import make_player, sign_init_data, state_of, telegram_user


def test_telegram_auth_valid_creates_player_and_reuses_account(app, client, clock_ctl):
    init_data = sign_init_data(telegram_user(), int(clock_ctl.t), BOT_TOKEN)
    r = client.post("/api/auth/telegram", json={"init_data": init_data})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["is_new"] is True
    token = data["token"]
    headers = {"Authorization": f"Bearer {token}"}
    state = state_of(client, headers)
    assert state["profile"]["display_name"] == "Ana Teste"
    assert state["profile"]["coins"] == 150
    assert sum(1 for p in state["plots"] if p["unlocked"]) == 5

    # Segundo login do mesmo telegram_id reutiliza o mesmo jogador.
    client.post("/api/actions/plant", json={"plot_index": 0, "crop_id": "trigo"}, headers={**headers, "Idempotency-Key": "auth-flow-0001"})
    init_data2 = sign_init_data(telegram_user(first_name="Ana Maria"), int(clock_ctl.t), BOT_TOKEN)
    r2 = client.post("/api/auth/telegram", json={"init_data": init_data2})
    assert r2.status_code == 200
    assert r2.json()["is_new"] is False
    headers2 = {"Authorization": f"Bearer {r2.json()['token']}"}
    state2 = state_of(client, headers2)
    assert state2["profile"]["display_name"] == "Ana Maria Teste"
    assert state2["plots"][0]["crop"]["crop_id"] == "trigo"
    # O token antigo continua válido até expirar.
    assert state_of(client, headers)["plots"][0]["crop"]["crop_id"] == "trigo"


def test_telegram_auth_rejects_tampered_data(client, clock_ctl):
    init_data = sign_init_data(telegram_user(), int(clock_ctl.t), BOT_TOKEN)
    tampered = init_data.replace("Ana", "Eva")
    r = client.post("/api/auth/telegram", json={"init_data": tampered})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "invalid_init_data"


def test_telegram_auth_rejects_wrong_bot_token(client, clock_ctl):
    init_data = sign_init_data(telegram_user(), int(clock_ctl.t), "999:OTHER_BOT_TOKEN")
    r = client.post("/api/auth/telegram", json={"init_data": init_data})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "invalid_init_data"


def test_telegram_auth_rejects_expired_and_future_init_data(client, clock_ctl):
    old = sign_init_data(telegram_user(), int(clock_ctl.t) - 90000, BOT_TOKEN)
    r = client.post("/api/auth/telegram", json={"init_data": old})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "init_data_expired"

    future = sign_init_data(telegram_user(), int(clock_ctl.t) + 3600, BOT_TOKEN)
    r2 = client.post("/api/auth/telegram", json={"init_data": future})
    assert r2.status_code == 401
    assert r2.json()["error"]["code"] == "init_data_expired"


def test_telegram_auth_rejects_malformed_payloads(client, clock_ctl):
    assert client.post("/api/auth/telegram", json={"init_data": "abc"}).status_code == 422
    assert client.post("/api/auth/telegram", json={"init_data": "x" * 20}).status_code == 401
    # Usuário inválido, porém corretamente assinado.
    bad = sign_init_data({"id": "não-numérico", "first_name": "X"}, int(clock_ctl.t), BOT_TOKEN)
    r = client.post("/api/auth/telegram", json={"init_data": bad})
    assert r.status_code == 401


def test_telegram_auth_returns_503_when_bot_not_configured(make_settings, clock_ctl):
    app = create_app(make_settings(bot_token=None))
    with TestClient(app) as c:
        init_data = sign_init_data(telegram_user(), int(clock_ctl.t), "123:ANY")
        r = c.post("/api/auth/telegram", json={"init_data": init_data})
        assert r.status_code == 503
        assert r.json()["error"]["code"] == "telegram_not_configured"


def test_dev_auth_can_be_disabled(make_settings, clock_ctl):
    app = create_app(make_settings(allow_dev_auth=False))
    with TestClient(app) as c:
        r = c.post("/api/auth/dev", json={"dev_id": "dev-disabled-01", "display_name": "Nope"})
        assert r.status_code == 404
        assert r.json()["error"]["code"] == "dev_auth_disabled"


def test_dev_auth_same_id_resumes_same_account(client):
    h1 = make_player(client, dev_id="device-resume-01", name="Lia")
    h2 = make_player(client, dev_id="device-resume-01", name="Lia")
    before = state_of(client, h1)
    assert before["profile"]["display_name"] == "Lia"
    assert h1["token"] != h2["token"]


def test_session_required_and_expiry(client, clock_ctl):
    r = client.get("/api/state")
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "unauthorized"
    assert client.get("/api/state", headers={"Authorization": "Basic abc"}).status_code == 401
    assert client.get("/api/state", headers={"Authorization": "Bearer token-inexistente"}).status_code == 401

    headers = make_player(client)
    assert client.get("/api/state", headers={"Authorization": headers["Authorization"]}).status_code == 200
    clock_ctl.advance(30 * 86400 + 100)  # TTL de teste = 30 dias
    r = client.get("/api/state", headers={"Authorization": headers["Authorization"]})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "session_expired"


def test_logout_invalidates_only_current_session(client, clock_ctl):
    h1 = make_player(client, dev_id="logout-device-01")
    r = client.post("/api/auth/dev", json={"dev_id": "logout-device-01", "display_name": "Logout"})
    h2 = {"Authorization": f"Bearer {r.json()['token']}"}
    assert client.post("/api/logout", headers={"Authorization": h1["Authorization"]}).status_code == 200
    assert client.get("/api/state", headers={"Authorization": h1["Authorization"]}).status_code == 401
    assert client.get("/api/state", headers={"Authorization": h2["Authorization"]}).status_code == 200


def test_security_headers_and_no_secret_leak(client, clock_ctl):
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert "secret" not in json.dumps(body).lower()
    assert "no-store" in r.headers.get("cache-control", "")
    assert r.headers["x-content-type-options"] == "nosniff"
    csp = r.headers["content-security-policy"]
    assert "frame-ancestors" in csp and "telegram.org" in csp

    headers = make_player(client)
    state = state_of(client, headers)
    serialized = json.dumps(state, ensure_ascii=False)
    assert headers["token"] not in serialized
    assert BOT_TOKEN not in serialized
    assert "telegram_id" not in serialized
    assert "dev_key" not in serialized


def test_invalid_bodies_are_rejected(client):
    headers = make_player(client)
    r = client.post(
        "/api/actions/select_seed", content=b"not-json",
        headers={**headers, "Idempotency-Key": "invalid-json-001", "Content-Type": "application/json"},
    )
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "invalid_json"
    r = client.post(
        "/api/actions/select_seed", json=["trigo"],
        headers={**headers, "Idempotency-Key": "array-body-0001"},
    )
    assert r.status_code == 422
