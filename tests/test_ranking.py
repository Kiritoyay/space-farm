"""Ranking: fórmula transparente, elegibilidade, desempate e proteção contra fraude."""
from __future__ import annotations

import uuid

from tests.helpers import (
    act, add_inventory, db_exec, finish_tutorial, make_player, run, set_coins,
    setup_service_player, state_of,
)


def test_ranking_formula_eligibility_and_tie_break(app, clock_ctl):
    svc = app.state.service
    # A e B concluem o tutorial com o mesmo XP; A é mais antigo e vence o desempate.
    pid_a = setup_service_player(app, clock_ctl, name="Alice", dev_id="rank-alice-0001")
    finish_tutorial(app, clock_ctl, pid_a)  # 39 XP, tutorial completo
    clock_ctl.advance(10)
    pid_b = setup_service_player(app, clock_ctl, name="Bruno", dev_id="rank-bruno-0001")
    finish_tutorial(app, clock_ctl, pid_b)  # 39 XP

    # C resgata a conquista "Primeira colheita": +20 XP e +1 conquista resgatada (+25 pontos).
    clock_ctl.advance(10)
    pid_c = setup_service_player(app, clock_ctl, name="Carla", dev_id="rank-carla-0001")
    finish_tutorial(app, clock_ctl, pid_c)
    run(svc, pid_c, "claim_achievement", {"achievement_id": "primeira_colheita"})

    # D não concluiu o tutorial (não aparece, mesmo com XP alto).
    clock_ctl.advance(10)
    pid_d = setup_service_player(app, clock_ctl, name="Duda", dev_id="rank-duda-0001")
    run(svc, pid_d, "plant", {"plot_index": 0, "crop_id": "trigo"})
    db_exec(app, "UPDATE players SET xp = 99999 WHERE id = ?", (pid_d,))

    # E pulou o tutorial, mas tem 0 XP: não aparece.
    pid_e = setup_service_player(app, clock_ctl, name="Eva", dev_id="rank-eva-00001")
    run(svc, pid_e, "skip_tutorial", {})

    # F pulou o tutorial e tem 1 XP: elegível.
    pid_f = setup_service_player(app, clock_ctl, name="Fábio", dev_id="rank-fabio-0001")
    run(svc, pid_f, "skip_tutorial", {})
    run(svc, pid_f, "plant", {"plot_index": 0, "crop_id": "trigo"})

    board = svc.leaderboard(pid_a)
    names = [e["display_name"] for e in board["entries"]]
    assert names == ["Carla", "Alice", "Bruno", "Fábio"]
    assert "Duda" not in names and "Eva" not in names
    by_name = {e["display_name"]: e for e in board["entries"]}
    assert by_name["Carla"]["xp"] == 59
    assert by_name["Carla"]["achievements"] == 1
    assert by_name["Carla"]["score"] == 59 + 25
    assert by_name["Alice"]["score"] == 39
    assert by_name["Alice"]["rank"] == 2 and by_name["Bruno"]["rank"] == 3
    assert by_name["Alice"]["is_you"] is True and by_name["Bruno"]["is_you"] is False
    assert by_name["Fábio"]["rank"] == 4 and by_name["Fábio"]["xp"] == 1
    assert board["me"]["display_name"] == "Alice"
    assert board["total_players"] == 4

    # D não é elegível e não vaza posição.
    board_d = svc.leaderboard(pid_d)
    assert board_d["eligible"] is False and board_d["me"] is None
    # C é o primeiro.
    assert svc.leaderboard(pid_c)["me"]["rank"] == 1
    assert board["rules"]["score_formula"] == "XP total + 25 × conquistas resgatadas"


def test_leaderboard_api_limit_me_and_no_private_fields(app, client, clock_ctl):
    svc = app.state.service
    ids = []
    for i, name in enumerate(["Ana", "Bia", "Caio", "Davi"]):
        pid = setup_service_player(app, clock_ctl, name=name, dev_id=f"api-rank-{i:04d}-xx")
        finish_tutorial(app, clock_ctl, pid)
        clock_ctl.advance(5)
        ids.append(pid)
    # Davi (último criado) resgata conquista e lidera.
    run(svc, ids[3], "claim_achievement", {"achievement_id": "primeira_colheita"})
    # Gera um token HTTP para Ana (mesmo dev_id), a segunda colocada.
    login = svc.authenticate_dev("api-rank-0000-xx", "Ana HTTP", "ip", clock_ctl.t)
    token = login["token"]
    headers = {"Authorization": f"Bearer {token}"}
    r = client.get("/api/leaderboard?limit=1", headers=headers)
    assert r.status_code == 200, r.text
    data = r.json()
    assert len(data["entries"]) == 1
    assert data["entries"][0]["display_name"] == "Davi"
    assert data["me"]["display_name"] == "Ana HTTP" and data["me"]["rank"] == 2
    assert data["me"]["is_you"] is True
    allowed = {"rank", "display_name", "level", "xp", "achievements", "score", "is_you"}
    for entry in data["entries"]:
        assert set(entry.keys()) == allowed
    raw = str(data)
    assert "telegram_id" not in raw and "dev_key" not in raw and token not in raw
    # Limites inválidos são rejeitados.
    assert client.get("/api/leaderboard?limit=0", headers=headers).status_code == 422
    assert client.get("/api/leaderboard?limit=101", headers=headers).status_code == 422
    # Sem sessão não acessa ranking.
    assert client.get("/api/leaderboard").status_code == 401


def test_ranking_cannot_be_inflated_by_replays_or_client_fields(app, client, clock_ctl):
    svc = app.state.service
    pid = setup_service_player(app, clock_ctl)
    finish_tutorial(app, clock_ctl, pid)
    score_before = svc.get_state(pid)["profile"]["score"]
    # Tenta enviar campos de pontuação: rejeitado.
    login = svc.authenticate_dev("rank-inflate-01", "Trapaceiro", "ip", clock_ctl.t)
    headers = {"Authorization": f"Bearer {login['token']}"}
    hmm = client.post(
        "/api/actions/claim_daily", json={"score": 999999, "xp": 999999},
        headers={**headers, "Idempotency-Key": "rank-inflate-key-0001"},
    )
    assert hmm.status_code == 422
    assert svc.get_state(pid)["profile"]["score"] == score_before

    # Replay de colheita idempotente não aumenta XP nem ranking.
    run(svc, pid, "plant", {"plot_index": 0, "crop_id": "trigo"})
    clock_ctl.advance(31)
    first = run(svc, pid, "harvest", {"plot_index": 0}, "rank-replay-harvest-01")
    after_first = svc.get_state(pid)["profile"]["score"]
    again = run(svc, pid, "harvest", {"plot_index": 0}, "rank-replay-harvest-01")
    assert again["replayed"] is True
    assert svc.get_state(pid)["profile"]["score"] == after_first
    assert after_first == first["state"]["profile"]["score"]

    # Chamar a ação de novo com OUTRA chave não colhe duas vezes.
    import pytest
    from backend.errors import DomainError
    with pytest.raises(DomainError):
        run(svc, pid, "harvest", {"plot_index": 0}, "rank-replay-harvest-02")
    assert svc.get_state(pid)["profile"]["score"] == after_first
