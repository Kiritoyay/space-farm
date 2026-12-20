"""Idempotência, concorrência, limites, anomalias e validação de entrada."""
from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from backend.errors import DomainError
from backend.main import create_app
from tests.helpers import (
    act, add_inventory, db_exec, db_query, finish_tutorial, make_player, run,
    set_coins, setup_service_player, state_of,
)


def _inventory_map(app, player_id: str) -> dict[str, int]:
    rows = db_query(app, "SELECT item_type, item_id, qty FROM inventory WHERE player_id = ?", (player_id,))
    return {f"{r['item_type']}:{r['item_id']}": r["qty"] for r in rows}


def _player(app, player_id: str):
    return db_query(app, "SELECT * FROM players WHERE id = ?", (player_id,))[0]


def test_missing_or_malformed_idempotency_key_is_rejected(client):
    headers = make_player(client)
    auth = {"Authorization": headers["Authorization"]}
    r = client.post("/api/actions/plant", json={"plot_index": 0, "crop_id": "trigo"}, headers=auth)
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_idempotency_key"
    for bad in ["short", "tem espaco aqui!", "a" * 129, "../../etc"]:
        r = client.post("/api/actions/plant", json={"plot_index": 0, "crop_id": "trigo"}, headers={**auth, "Idempotency-Key": bad})
        assert r.status_code == 422, bad
    assert state_of(client, headers)["plots"][0]["crop"] is None


def test_replay_same_key_does_not_duplicate_effects(client, clock_ctl):
    headers = make_player(client)
    pid = client.get("/api/state", headers={"Authorization": headers["Authorization"]}).json()["state"]
    key = "replay-plant-key-0001"
    r1 = act(client, headers, "plant", {"plot_index": 0, "crop_id": "trigo"}, key=key)
    assert r1.status_code == 200 and r1.json()["replayed"] is False
    clocks_before = r1.json()["state"]["profile"]["coins"]
    assert clocks_before == 140
    clock_ctl.advance(5)
    r2 = act(client, headers, "plant", {"plot_index": 0, "crop_id": "trigo"}, key=key)
    assert r2.status_code == 200
    body = r2.json()
    assert body["replayed"] is True
    assert body["result"] == r1.json()["result"]
    assert body["state"]["profile"]["coins"] == 140
    assert body["state"]["profile"]["xp_total"] == 1
    # A chave também não pode ser reutilizada para outro payload ou outra ação.
    r3 = act(client, headers, "plant", {"plot_index": 1, "crop_id": "trigo"}, key=key)
    assert r3.status_code == 409 and r3.json()["error"]["code"] == "idempotency_conflict"
    r4 = act(client, headers, "water", {"plot_index": 0}, key=key)
    assert r4.status_code == 409 and r4.json()["error"]["code"] == "idempotency_conflict"
    assert state_of(client, headers)["profile"]["coins"] == 140


def test_replay_of_harvest_after_state_changed_returns_same_result_without_items(client, clock_ctl):
    headers = make_player(client)
    svc = app_pid = client.app.state.service.resolve_session(headers["token"])
    req = client.app.state.service.execute_action
    req(app_pid, "plant", {"plot_index": 0, "crop_id": "trigo"}, "replay-h-plant-01")
    clock_ctl.advance(31)
    key = "replay-harvest-key-01"
    r1 = act(client, headers, "harvest", {"plot_index": 0}, key=key)
    assert r1.status_code == 200
    inv1 = {i["item_id"]: i["qty"] for i in r1.json()["state"]["inventory"]}
    assert inv1 == {"trigo": 2}
    # Mesmo muito depois, o replay devolve o resultado original e não colhe nada de novo.
    clock_ctl.advance(999)
    r2 = act(client, headers, "harvest", {"plot_index": 0}, key=key)
    assert r2.status_code == 200 and r2.json()["replayed"] is True
    assert r2.json()["result"] == r1.json()["result"]
    inv2 = {i["item_id"]: i["qty"] for i in r2.json()["state"]["inventory"]}
    assert inv2 == {"trigo": 2}
    assert r2.json()["state"]["stats"]["total_harvested"] == 1


def test_concurrent_same_key_harvest_runs_exactly_once(app, clock_ctl):
    svc = app.state.service
    pid = setup_service_player(app, clock_ctl)
    run(svc, pid, "plant", {"plot_index": 0, "crop_id": "trigo"}, "conc-same-plant-01")
    clock_ctl.advance(31)

    def do_harvest(_):
        return run(svc, pid, "harvest", {"plot_index": 0}, "conc-same-harvest-key-01")

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(do_harvest, range(4)))
    assert all(isinstance(r, dict) for r in results)
    assert sum(1 for r in results if r["replayed"] is False) == 1
    assert sum(1 for r in results if r["replayed"] is True) == 3
    assert len({str(r["result"]) for r in results}) == 1
    assert _inventory_map(app, pid) == {"crop:trigo": 2}
    p = _player(app, pid)
    assert p["total_harvested"] == 1
    assert p["xp"] == 13  # 1 (plantar) + 6 (colheita) + 6 (bônus da primeira colheita)


def test_concurrent_different_keys_harvest_only_once(app, clock_ctl):
    svc = app.state.service
    pid = setup_service_player(app, clock_ctl)
    run(svc, pid, "plant", {"plot_index": 0, "crop_id": "trigo"}, "conc-diff-plant-01")
    clock_ctl.advance(31)

    def do_harvest(i):
        try:
            return ("ok", run(svc, pid, "harvest", {"plot_index": 0}, f"conc-diff-harvest-{i:04d}"))
        except DomainError as exc:
            return ("err", exc.code)

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(do_harvest, range(4)))
    oks = [r for r in results if r[0] == "ok"]
    errs = [r for r in results if r[0] == "err"]
    assert len(oks) == 1 and len(errs) == 3
    assert all(code == "empty_plot" for _, code in errs)
    assert _inventory_map(app, pid) == {"crop:trigo": 2}
    assert _player(app, pid)["total_harvested"] == 1


def test_concurrent_plants_cannot_overspend(app, clock_ctl):
    svc = app.state.service
    pid = setup_service_player(app, clock_ctl)
    set_coins(app, pid, 10)  # exatamente o custo de um trigo

    def do_plant(i):
        try:
            return ("ok", run(svc, pid, "plant", {"plot_index": i, "crop_id": "trigo"}, f"conc-plant-key-{i:04d}"))
        except DomainError as exc:
            return ("err", exc.code)

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(do_plant, range(4)))
    oks = [r for r in results if r[0] == "ok"]
    errs = [r for r in results if r[0] == "err"]
    assert len(oks) == 1 and len(errs) == 3
    assert all(code == "insufficient_coins" for _, code in errs)
    p = _player(app, pid)
    assert p["coins"] == 0 and p["total_planted"] == 1
    planted = db_query(app, "SELECT plot_index FROM plots WHERE player_id = ? AND crop_id IS NOT NULL", (pid,))
    assert len(planted) == 1


def test_concurrent_sell_cannot_duplicate_coins(app, clock_ctl):
    svc = app.state.service
    pid = setup_service_player(app, clock_ctl)
    add_inventory(app, pid, "crop", "trigo", 2)
    set_coins(app, pid, 10)

    def do_sell(i):
        try:
            return ("ok", run(svc, pid, "sell", {"item_type": "crop", "item_id": "trigo", "qty": 2}, f"conc-sell-key-{i:04d}"))
        except DomainError as exc:
            return ("err", exc.code)

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(do_sell, range(4)))
    oks = [r for r in results if r[0] == "ok"]
    errs = [r for r in results if r[0] == "err"]
    assert len(oks) == 1 and len(errs) == 3
    assert all(code == "insufficient_items" for _, code in errs)
    p = _player(app, pid)
    assert p["coins"] == 10 + 36 and p["total_sold"] == 2 and p["total_earned"] == 36
    assert _inventory_map(app, pid) == {}


def test_concurrent_daily_claims_pay_once(app, clock_ctl):
    svc = app.state.service
    pid = setup_service_player(app, clock_ctl)

    def claim(i):
        try:
            return ("ok", run(svc, pid, "claim_daily", {}, f"conc-daily-key-{i:04d}"))
        except DomainError as exc:
            return ("err", exc.code)

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(claim, range(4)))
    assert sum(1 for r in results if r[0] == "ok") == 1
    assert sum(1 for r in results if r == ("err", "daily_already_claimed")) == 3
    p = _player(app, pid)
    assert p["coins"] == 150 + 50 and p["xp"] == 10 and p["daily_streak"] == 1


def test_concurrent_same_key_sell_is_replayed_not_reapplied(app, clock_ctl):
    svc = app.state.service
    pid = setup_service_player(app, clock_ctl)
    add_inventory(app, pid, "crop", "cenoura", 4)

    def do_sell(_):
        return run(svc, pid, "sell", {"item_type": "crop", "item_id": "cenoura", "qty": 2}, "conc-same-sell-key-01")

    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(do_sell, range(3)))
    assert sum(1 for r in results if r["replayed"] is False) == 1
    p = _player(app, pid)
    assert p["total_sold"] == 2
    assert _inventory_map(app, pid) == {"crop:cenoura": 2}
    assert p["coins"] == 150 + 2 * 25  # sem bônus sazonais na primavera para cenoura? +15% outono apenas


@pytest.mark.parametrize("action,body", [
    ("plant", {"plot_index": 0, "crop_id": "trigo", "coins": 999999}),
    ("plant", {"plot_index": True, "crop_id": "trigo"}),
    ("plant", {"plot_index": 0, "crop_id": "TRIGO"}),
    ("plant", {"plot_index": 0, "crop_id": "trigo", "ready_at": 1}),
    ("sell", {"item_type": "crop", "item_id": "trigo", "qty": "2"}),
    ("sell", {"item_type": "crop", "item_id": "trigo", "qty": 1.5}),
    ("sell", {"item_type": "crop", "item_id": "trigo", "qty": -5}),
    ("sell", {"item_type": "coins", "item_id": "trigo", "qty": 1}),
    ("unlock_plot", {"plot_index": 5, "cost": 0}),
    ("claim_daily", {"coins": 99999}),
    ("update_settings", {"music": 7}),
    ("update_settings", {"volume": 1}),
])
def test_invalid_payloads_and_extra_fields_are_rejected_without_mutation(client, action, body):
    headers = make_player(client)
    before = state_of(client, headers)
    r = act(client, headers, action, body)
    assert r.status_code == 422, r.text
    assert r.json()["error"]["code"] in {"validation_error", "invalid_setting"}
    after = state_of(client, headers)
    assert after["profile"]["coins"] == before["profile"]["coins"]
    assert after["profile"]["xp_total"] == before["profile"]["xp_total"]


def test_rate_limit_returns_429_with_retry_after(make_settings, clock_ctl):
    app = create_app(make_settings(action_limit_per_10s=3))
    app.state.service.limiter._time_fn = clock_ctl.now
    with TestClient(app) as client:
        headers = make_player(client)
        for i in range(3):
            r = act(client, headers, "select_seed", {"crop_id": "trigo"})
            assert r.status_code == 200, r.text
        r = act(client, headers, "select_seed", {"crop_id": "cenoura"})
        assert r.status_code == 429
        assert r.json()["error"]["code"] == "rate_limited"
        assert int(r.headers["Retry-After"]) >= 1
        logs = db_query(app, "SELECT kind FROM audit_log WHERE kind = 'rate_limit_action'")
        assert len(logs) == 1
        # Depois da janela, volta a funcionar.
        for _ in range(11):
            clock_ctl.advance(1)
        r = act(client, headers, "select_seed", {"crop_id": "cenoura"})
        assert r.status_code == 200


def test_repeated_rejections_flag_anomaly_but_never_autoban(app, clock_ctl):
    svc = app.state.service
    pid = setup_service_player(app, clock_ctl)
    for i in range(15):
        with pytest.raises(DomainError) as exc:
            run(svc, pid, "harvest", {"plot_index": 0}, f"anomaly-harvest-{i:04d}")
        assert exc.value.code == "empty_plot"
    p = _player(app, pid)
    assert p["risk_flags"] == 1
    anomalies = db_query(app, "SELECT detail_json FROM audit_log WHERE kind = 'anomaly_detected' AND player_id = ?", (pid,))
    assert len(anomalies) == 1 and "auto_ban" in anomalies[0]["detail_json"]
    # Jogador legítimo com muitas falhas continua podendo jogar normalmente.
    res = run(svc, pid, "plant", {"plot_index": 0, "crop_id": "trigo"}, "anomaly-after-plant-01")
    assert res["result"]["action"] == "plant"
    assert res["state"]["plots"][0]["crop"]["crop_id"] == "trigo"


def test_oversized_request_is_rejected(client):
    headers = make_player(client)
    big = b'{"plot_index":0,"crop_id":"' + b"a" * 40000 + b'"}'
    r = client.post(
        "/api/actions/plant", content=big,
        headers={**headers, "Idempotency-Key": "oversized-key-0001", "Content-Type": "application/json"},
    )
    assert r.status_code == 413


def test_audit_log_records_actions_without_tokens(client, clock_ctl):
    headers = make_player(client)
    r = act(client, headers, "plant", {"plot_index": 0, "crop_id": "trigo"})
    assert r.status_code == 200
    logs = db_query(client.app, "SELECT kind, detail_json FROM audit_log ORDER BY id")
    kinds = [row["kind"] for row in logs]
    assert "auth_dev" in kinds and "action" in kinds
    blob = "\n".join(row["detail_json"] for row in logs)
    assert headers["token"] not in blob
    assert "password" not in blob.lower()
    action_log = [row for row in logs if row["kind"] == "action"][-1]
    assert '"action":"plant"' in action_log["detail_json"]


def test_failed_actions_leave_no_partial_state(app, clock_ctl):
    svc = app.state.service
    pid = setup_service_player(app, clock_ctl)
    # Compra um moinho sem ter nível suficiente: nada muda.
    set_coins(app, pid, 1000)
    with pytest.raises(DomainError):
        run(svc, pid, "build", {"building_id": "moinho"}, "partial-build-key-01")
    assert _player(app, pid)["coins"] == 1000
    assert db_query(app, "SELECT level FROM buildings WHERE player_id = ? AND building_id = 'moinho'", (pid,))[0]["level"] == 0
    # Regar parcela vazia não cria XP nem altera plots.
    with pytest.raises(DomainError):
        run(svc, pid, "water", {"plot_index": 0}, "partial-water-key-01")
    assert _player(app, pid)["xp"] == 0
    # Vender item inexistente não altera moedas.
    with pytest.raises(DomainError):
        run(svc, pid, "sell", {"item_type": "crop", "item_id": "trigo", "qty": 1}, "partial-sell-key-01")
    assert _player(app, pid)["coins"] == 1000
