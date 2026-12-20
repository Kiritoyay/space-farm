"""Mecânicas principais: plantio, crescimento, colheita, venda, construções e recompensas."""
from __future__ import annotations

import math
import uuid

import pytest

from backend import content
from backend.errors import DomainError
from tests.conftest import BOT_TOKEN, TEST_SECRET
from tests.helpers import (
    act, add_inventory, db_exec, finish_tutorial, make_player, run, set_coins,
    setup_service_player, state_of,
)


def expect_error(fn, code: str):
    with pytest.raises(DomainError) as exc:
        fn()
    assert exc.value.code == code, f"esperava {code}, veio {exc.value.code}: {exc.value.message}"
    return exc.value


def test_initial_state_and_content_catalog(client):
    headers = make_player(client)
    state = state_of(client, headers)
    assert state["profile"]["coins"] == 150
    assert state["profile"]["level"] == 1
    assert state["capacity"] == {"used": 0, "total": 40}
    assert len(state["plots"]) == 50
    assert [p["index"] for p in state["plots"] if p["unlocked"]] == [0, 1, 2, 3, 4]
    assert state["tutorial"] == {"step": 0, "complete": False}
    assert state["selected_seed"] == "trigo"
    assert state["buildings"]["deposito"]["level"] == 1
    assert state["buildings"]["moinho"]["level"] == 0
    assert state["buildings"]["loja"]["level"] == 0
    assert len(state["orchard"]) == 6
    assert len(state["quests"]["items"]) == 5
    assert len(state["achievements"]) == len(content.ACHIEVEMENTS)
    assert len(state["daily"]["calendar"]) == 7 and state["daily"]["available"]

    data = client.get("/api/content").json()
    assert len(data["crops"]) == 40 and len(data["trees"]) == 18
    assert len(data["recipes"]) == 10 and len(data["decorations"]) == 6
    assert len(data["quests"]) == 5 and len(data["achievements"]) == 15
    # Nenhum segredo ou dado interno do servidor no catálogo público.
    raw = str(data)
    assert BOT_TOKEN not in raw and TEST_SECRET not in raw
    assert "session" not in raw.lower() and "secret" not in raw.lower()


def test_planting_validation_rules(app, client, clock_ctl):
    headers = make_player(client)
    pid = app.state.service.resolve_session(headers["token"])
    svc = app.state.service

    r = act(client, headers, "plant", {"plot_index": 5, "crop_id": "trigo"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "plot_locked"
    r = act(client, headers, "plant", {"plot_index": 0, "crop_id": "cafe_inexistente"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "unknown_crop"
    r = act(client, headers, "plant", {"plot_index": 0, "crop_id": "abacaxi"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "crop_locked"
    r = act(client, headers, "plant", {"plot_index": 50, "crop_id": "trigo"})
    assert r.status_code == 422

    ok = act(client, headers, "plant", {"plot_index": 0, "crop_id": "trigo"})
    assert ok.status_code == 200
    st = ok.json()["state"]
    assert st["profile"]["coins"] == 140
    assert st["plots"][0]["crop"]["crop_id"] == "trigo"
    assert st["plots"][0]["crop"]["ready"] is False
    assert st["quests"]["items"][0]["progress"] == 1

    r = act(client, headers, "plant", {"plot_index": 0, "crop_id": "trigo"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "plot_occupied"

    # Sem moedas: rejeita sem deixar saldo negativo.
    set_coins(app, pid, 5)
    r = act(client, headers, "plant", {"plot_index": 1, "crop_id": "trigo"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "insufficient_coins"
    assert state_of(client, headers)["profile"]["coins"] == 5

    # Parcela bloqueada não aceita regar/colher.
    r = act(client, headers, "water", {"plot_index": 4})
    assert r.status_code == 409 and r.json()["error"]["code"] == "empty_plot"


def test_growth_watering_harvest_and_sell_flow(app, client, clock_ctl):
    headers = make_player(client)
    svc = app.state.service
    pid = svc.resolve_session(headers["token"])
    t0 = clock_ctl.t

    r = act(client, headers, "plant", {"plot_index": 0, "crop_id": "trigo"})
    assert r.status_code == 200
    result = r.json()["result"]
    assert result["xp_gained"] == 1
    assert result["ready_at"] == t0 + 30
    assert r.json()["state"]["tutorial"]["step"] == 1

    # Não está pronta: colheita falha e não altera nada.
    r = act(client, headers, "harvest", {"plot_index": 0})
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_ready"
    assert "remaining_seconds" in r.json()["error"]["details"]

    # Regar reduz o tempo restante em 25% e só pode ser feito uma vez.
    clock_ctl.advance(5)
    r = act(client, headers, "water", {"plot_index": 0})
    assert r.status_code == 200
    assert r.json()["result"]["ready_at"] == pytest.approx(t0 + 5 + 25 * 0.75)
    assert r.json()["result"]["tutorial_step"] == 2
    r = act(client, headers, "water", {"plot_index": 0})
    assert r.status_code == 409 and r.json()["error"]["code"] == "already_watered"

    # Ainda não pronto em 18s após regar (faltam 18,75s).
    clock_ctl.advance(18.0)
    r = act(client, headers, "harvest", {"plot_index": 0})
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_ready"
    clock_ctl.advance(0.8)
    r = act(client, headers, "harvest", {"plot_index": 0})
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    assert res["qty"] == 2 and res["crop_id"] == "trigo"
    assert res["xp_gained"] == 12  # 6 da cultura + 6 de bônus do tutorial
    assert res["tutorial_step"] == 3
    st = r.json()["state"]
    assert st["plots"][0]["crop"] is None
    inv = [i for i in st["inventory"] if i["item_type"] == "crop"]
    assert len(inv) == 1 and inv[0]["qty"] == 2 and inv[0]["unit_price"] == 18
    assert any(a["id"] == "primeira_colheita" and a["claimable"] for a in st["achievements"])
    assert st["capacity"]["used"] == 2

    # Vender conclui o tutorial e paga o bônus uma única vez.
    r = act(client, headers, "sell", {"item_type": "crop", "item_id": "trigo", "qty": 2})
    assert r.status_code == 200
    res = r.json()["result"]
    assert res["unit_price"] == 18 and res["total"] == 36
    assert res["tutorial_completed"] is True
    assert res["reward_coins"] == 50 and res["xp_gained"] == 25
    st = r.json()["state"]
    assert st["profile"]["coins"] == 150 - 10 + 36 + 50
    assert st["tutorial"] == {"step": 4, "complete": True}
    assert st["inventory"] == []
    # XP: 1 (plantar) + 1 (regar) + 12 (colheita) + 25 (tutorial) = 39
    assert st["profile"]["xp_total"] == 39

    # Vender de novo não paga tutorial novamente.
    add_inventory(app, pid, "crop", "trigo", 2)
    r = act(client, headers, "sell", {"item_type": "crop", "item_id": "trigo", "qty": 2})
    assert r.status_code == 200
    assert r.json()["result"]["tutorial_completed"] is False
    assert r.json()["result"]["reward_coins"] == 0
    assert r.json()["state"]["profile"]["coins"] == 150 - 10 + 36 + 50 + 36


def test_sell_rules_season_event_shop_and_mill_bonuses(app, client, clock_ctl):
    headers = make_player(client)
    svc = app.state.service
    pid = svc.resolve_session(headers["token"])
    # Estado base: primavera, sem evento, sem loja.
    # Trigo gosta do verão: na primavera sai pelo valor base (18).
    add_inventory(app, pid, "crop", "trigo", 1)
    r = act(client, headers, "sell", {"item_type": "crop", "item_id": "trigo", "qty": 1})
    assert r.status_code == 200
    assert r.json()["result"]["unit_price"] == 18
    # Alface é da primavera: +15% => 36 × 1,15 = 41,4 => 41.
    add_inventory(app, pid, "crop", "alface", 5)
    r = act(client, headers, "sell", {"item_type": "crop", "item_id": "alface", "qty": 2})
    assert r.json()["result"]["unit_price"] == int(round(36 * 1.15))  # 41

    # Avança até o 6º dia da estação: Feira da Estação (+10% em tudo).
    clock_ctl.advance(5 * 1200)
    st = client.get("/api/state", headers={"Authorization": headers["Authorization"]}).json()["state"]
    assert st["world"]["event"]["id"] == "feira_estacao"
    assert st["world"]["season_id"] == "primavera"
    # Loja nível 2: +8%
    db_exec(app, "UPDATE buildings SET level = 2 WHERE player_id = ? AND building_id = 'loja'", (pid,))
    add_inventory(app, pid, "crop", "alface", 1)
    r = act(client, headers, "sell", {"item_type": "crop", "item_id": "alface", "qty": 1})
    assert r.json()["result"]["unit_price"] == int(round(36 * (1 + 0.15 + 0.10 + 0.08)))

    # Produto artesanal: bônus do moinho (+8% por nível acima do 1), sem bônus de estação.
    add_inventory(app, pid, "product", "fuba", 2)
    db_exec(app, "UPDATE buildings SET level = 3 WHERE player_id = ? AND building_id = 'moinho'", (pid,))
    r = act(client, headers, "sell", {"item_type": "product", "item_id": "fuba", "qty": 1})
    expected = int(round(560 * (1 + 0.10 + 0.08 + 0.16)))
    assert r.json()["result"]["unit_price"] == expected

    # Quantidade maior que o estoque e itens inválidos são rejeitados.
    before = state_of(client, headers)
    r = act(client, headers, "sell", {"item_type": "product", "item_id": "fuba", "qty": 99})
    assert r.status_code == 409 and r.json()["error"]["code"] == "insufficient_items"
    r = act(client, headers, "sell", {"item_type": "crop", "item_id": "nao_existe", "qty": 1})
    assert r.status_code == 422 and r.json()["error"]["code"] == "unknown_item"
    r = act(client, headers, "sell", {"item_type": "crop", "item_id": "fuba", "qty": 0})
    assert r.status_code == 422
    after = state_of(client, headers)
    assert after["inventory"] == before["inventory"]
    assert after["profile"]["coins"] == before["profile"]["coins"]


def test_storage_capacity_blocks_harvest_without_losing_crop(app, client, clock_ctl):
    headers = make_player(client)
    svc = app.state.service
    pid = svc.resolve_session(headers["token"])
    r = act(client, headers, "plant", {"plot_index": 0, "crop_id": "trigo"})
    assert r.status_code == 200
    add_inventory(app, pid, "crop", "cenoura", 39)
    clock_ctl.advance(31)
    before = state_of(client, headers)
    r = act(client, headers, "harvest", {"plot_index": 0})
    assert r.status_code == 409 and r.json()["error"]["code"] == "storage_full"
    after = state_of(client, headers)
    assert after["plots"][0]["crop"]["crop_id"] == "trigo"  # planta preservada
    assert after["profile"]["coins"] == before["profile"]["coins"]
    assert after["profile"]["xp_total"] == before["profile"]["xp_total"]
    # Libera espaço e colhe.
    db_exec(app, "UPDATE inventory SET qty = 30 WHERE player_id = ? AND item_type = 'crop' AND item_id = 'cenoura'", (pid,))
    r = act(client, headers, "harvest", {"plot_index": 0})
    assert r.status_code == 200
    assert r.json()["state"]["capacity"] == {"used": 32, "total": 40}


def test_harvest_all_is_atomic_and_reports_partial_storage(app, client, clock_ctl):
    headers = make_player(client)
    svc = app.state.service
    pid = svc.resolve_session(headers["token"])
    for idx, crop in enumerate(["trigo", "cenoura", "alface"]):
        assert act(client, headers, "plant", {"plot_index": idx, "crop_id": crop}).status_code == 200
    clock_ctl.advance(100)
    r = act(client, headers, "harvest_all", {})
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    assert res["total_plots"] == 3 and res["total_items"] == 6
    assert sorted(h["crop_id"] for h in res["harvested"]) == ["alface", "cenoura", "trigo"]
    inv = {i["item_id"]: i["qty"] for i in r.json()["state"]["inventory"]}
    assert inv == {"trigo": 2, "cenoura": 2, "alface": 2}

    # Sem nada pronto, a ação falha e não cria registro.
    r2 = act(client, headers, "harvest_all", {})
    assert r2.status_code == 409 and r2.json()["error"]["code"] == "nothing_ready"

    # Depósito quase cheio: colhe o que cabe e para sem corromper o restante.
    for idx, crop in enumerate(["trigo", "cenoura", "alface"]):
        assert act(client, headers, "plant", {"plot_index": idx, "crop_id": crop}).status_code == 200
    clock_ctl.advance(100)
    db_exec(app, "UPDATE inventory SET qty = 35 WHERE player_id = ? AND item_type = 'crop' AND item_id = 'trigo'", (pid,))
    # usado = 35 + 2 + 2 = 39; cabe +1? nenhum rendimento cabe (mínimo 2) => nada colhido.
    r3 = act(client, headers, "harvest_all", {})
    assert r3.status_code == 409 and r3.json()["error"]["code"] == "storage_full"
    # Libera 5 espaços (usado = 31 + 2 + 2 = 35): cabem 2 parcelas (4 itens); a terceira para.
    db_exec(app, "UPDATE inventory SET qty = 31 WHERE player_id = ? AND item_type = 'crop' AND item_id = 'trigo'", (pid,))
    r4 = act(client, headers, "harvest_all", {})
    assert r4.status_code == 200, r4.text
    res4 = r4.json()["result"]
    assert res4["total_plots"] == 2 and res4["stopped_by_storage"] is True
    remaining = [p for p in r4.json()["state"]["plots"][:3] if p["crop"]]
    assert len(remaining) == 1
    assert r4.json()["state"]["capacity"] == {"used": 39, "total": 40}


def test_unlock_plots_sequence_level_and_cost(app, client, clock_ctl):
    headers = make_player(client)
    svc = app.state.service
    pid = svc.resolve_session(headers["token"])
    set_coins(app, pid, 2000)
    r = act(client, headers, "unlock_plot", {"plot_index": 5})
    assert r.status_code == 409 and r.json()["error"]["code"] == "level_too_low"
    r = act(client, headers, "unlock_plot", {"plot_index": 6})
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_next_plot"
    # Sobe para nível 2 (60 XP). Parcela 5: base 80, nível 2. Parcela 6: 80 × 1,08 = 86,4 => 85.
    db_exec(app, "UPDATE players SET xp = 60 WHERE id = ?", (pid,))
    assert content.plot_unlock_info(5) == {"cost": 80, "level": 2}
    r = act(client, headers, "unlock_plot", {"plot_index": 6})
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_next_plot"  # ainda falta a 5
    r = act(client, headers, "unlock_plot", {"plot_index": 5})
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    assert res["cost"] == 80 and res["xp_gained"] == 5
    st = r.json()["state"]
    assert st["plots"][5]["unlocked"] is True and st["plots"][5].get("unlock") is None
    assert st["profile"]["coins"] == 2000 - 80
    sum_unlocked = sum(1 for p in st["plots"] if p["unlocked"])
    assert sum_unlocked == 6
    ach = [a for a in st["achievements"] if a["id"] == "primeiro_talhao"][0]
    assert ach["unlocked"] and ach["claimable"]
    assert content.plot_unlock_info(6)["cost"] == 85
    r = act(client, headers, "unlock_plot", {"plot_index": 6})
    assert r.status_code == 200 and r.json()["result"]["cost"] == 85
    r = act(client, headers, "unlock_plot", {"plot_index": 5})
    assert r.status_code == 409 and r.json()["error"]["code"] == "already_unlocked"


def test_buildings_crafting_and_decorations(app, client, clock_ctl):
    headers = make_player(client)
    svc = app.state.service
    pid = svc.resolve_session(headers["token"])

    def set_level(n: int) -> None:
        xp = sum(content.xp_needed(lvl) for lvl in range(1, n))
        db_exec(app, "UPDATE players SET xp = ? WHERE id = ?", (xp, pid))

    set_coins(app, pid, 5000)
    set_level(1)
    r = act(client, headers, "build", {"building_id": "deposito"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "level_too_low"
    set_level(2)
    r = act(client, headers, "build", {"building_id": "deposito"})
    assert r.status_code == 200, r.text
    assert r.json()["state"]["buildings"]["deposito"]["level"] == 2
    assert r.json()["state"]["capacity"]["total"] == 80
    assert r.json()["result"]["cost"] == 220
    r = act(client, headers, "build", {"building_id": "castelo"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "unknown_building"

    # Moinho exige nível 4.
    r = act(client, headers, "build", {"building_id": "moinho"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "level_too_low"
    set_level(4)
    r = act(client, headers, "build", {"building_id": "moinho"})
    assert r.status_code == 200, r.text
    assert r.json()["state"]["buildings"]["moinho"]["level"] == 1

    # Craft sem ingredientes falha e não consome nada.
    r = act(client, headers, "craft", {"recipe_id": "farinha", "qty": 1})
    assert r.status_code == 409 and r.json()["error"]["code"] == "insufficient_items"
    # Receita que pede moinho nível 2 é bloqueada.
    add_inventory(app, pid, "crop", "girassol", 10)
    r = act(client, headers, "craft", {"recipe_id": "oleo_girassol", "qty": 1})
    assert r.status_code == 409 and r.json()["error"]["code"] == "mill_level_required"
    add_inventory(app, pid, "crop", "trigo", 9)
    r = act(client, headers, "craft", {"recipe_id": "farinha", "qty": 2})
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    assert res["produced"] == {"item_type": "product", "item_id": "farinha", "qty": 2}
    assert res["consumed"] == [{"item_type": "crop", "item_id": "trigo", "qty": 6}]
    inv = {f"{i['item_type']}:{i['item_id']}": i["qty"] for i in r.json()["state"]["inventory"]}
    assert inv["crop:trigo"] == 3 and inv["product:farinha"] == 2
    assert r.json()["state"]["stats"]["total_crafted"] == 2
    assert any(a["id"] == "artesao" and a["unlocked"] for a in r.json()["state"]["achievements"])
    # Quantidade inválida no craft.
    r = act(client, headers, "craft", {"recipe_id": "farinha", "qty": 51})
    assert r.status_code == 422

    # Craft quando o depósito está cheio (mesmo liberando espaço, o saldo final precisa caber).
    set_coins(app, pid, 500)
    r = act(client, headers, "buy_decor", {"decor_id": "canteiro_flores"})
    assert r.status_code == 200, r.text
    assert "canteiro_flores" in r.json()["state"]["decorations"]
    r = act(client, headers, "buy_decor", {"decor_id": "canteiro_flores"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "already_owned"
    set_level(1)
    r = act(client, headers, "buy_decor", {"decor_id": "espantalho"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "level_too_low"


def test_orchard_plant_harvest_and_regrow(app, client, clock_ctl):
    headers = make_player(client)
    svc = app.state.service
    pid = svc.resolve_session(headers["token"])

    def set_level(n: int) -> None:
        xp = sum(content.xp_needed(lvl) for lvl in range(1, n))
        db_exec(app, "UPDATE players SET xp = ? WHERE id = ?", (xp, pid))

    set_coins(app, pid, 3000)
    set_level(1)
    r = act(client, headers, "plant_tree", {"slot": 0, "tree_id": "macieira"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "slot_locked"
    set_level(3)
    r = act(client, headers, "plant_tree", {"slot": 0, "tree_id": "arvore_dourada"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "tree_locked"
    r = act(client, headers, "plant_tree", {"slot": 2, "tree_id": "macieira"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "slot_locked"
    t0 = clock_ctl.t
    r = act(client, headers, "plant_tree", {"slot": 0, "tree_id": "macieira"})
    assert r.status_code == 200, r.text
    st = r.json()["state"]
    assert st["orchard"][0]["tree"]["tree_id"] == "macieira"
    assert st["orchard"][0]["tree"]["ready_at"] == t0 + 300
    r = act(client, headers, "plant_tree", {"slot": 0, "tree_id": "pereira"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "slot_occupied"
    r = act(client, headers, "harvest_tree", {"slot": 0})
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_ready"

    clock_ctl.advance(300)
    r = act(client, headers, "harvest_tree", {"slot": 0})
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    assert res["qty"] == 2 and res["fruit_name"] == "Maçã"
    assert res["next_ready_at"] == pytest.approx(t0 + 300 + 240)
    tree = r.json()["state"]["orchard"][0]["tree"]
    assert tree["ready"] is False and tree["regrowing"] is True
    inv = [i for i in r.json()["state"]["inventory"] if i["item_type"] == "tree"]
    assert len(inv) == 1 and inv[0]["item_id"] == "macieira" and inv[0]["qty"] == 2
    # Vender fruto do pomar (sem evento/bônus nesta janela de tempo: 2 × 70)
    r = act(client, headers, "sell", {"item_type": "tree", "item_id": "macieira", "qty": 2})
    assert r.status_code == 200 and r.json()["result"]["total"] == 140
    # Rebrote: só pode colher de novo depois de 240s.
    clock_ctl.advance(239)
    r = act(client, headers, "harvest_tree", {"slot": 0})
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_ready"
    clock_ctl.advance(2)
    r = act(client, headers, "harvest_tree", {"slot": 0})
    assert r.status_code == 200 and r.json()["result"]["qty"] == 2
    assert r.json()["state"]["stats"]["total_orchard_harvests"] == 2
    # Slot vazio
    r = act(client, headers, "harvest_tree", {"slot": 1})
    assert r.status_code == 409 and r.json()["error"]["code"] == "empty_slot"


def test_quests_claims_and_daily_reset(app, client, clock_ctl):
    headers = make_player(client)
    svc = app.state.service
    pid = svc.resolve_session(headers["token"])
    finish_tutorial(app, clock_ctl, pid)
    st = state_of(client, headers)
    q = {q["id"]: q for q in st["quests"]["items"]}
    assert q["plantar"]["progress"] == 1 and q["regar"]["progress"] == 1
    assert q["colher"]["progress"] == 1 and q["vender"]["progress"] == 2
    assert q["faturar"]["progress"] == 36 and q["faturar"]["target"] == 150

    r = act(client, headers, "claim_quest", {"quest_id": "plantar"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "quest_incomplete"

    # Preenche a missão de plantar diretamente para testar o resgate.
    db_exec(app, "UPDATE quest_progress SET progress = 5 WHERE player_id = ? AND quest_id = 'plantar'", (pid,))
    before = state_of(client, headers)
    claim_key = "quest-claim-fixed-0001"
    r = act(client, headers, "claim_quest", {"quest_id": "plantar"}, key=claim_key)
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    assert r.json()["replayed"] is False
    assert res["reward_coins"] == 35 and res["reward_xp"] == 20
    st = r.json()["state"]
    # 35 moedas + possível bônus de nível (20 × nível novo)
    assert st["profile"]["coins"] == before["profile"]["coins"] + 35 + res["level_bonus_coins"]
    assert st["profile"]["xp_total"] == before["profile"]["xp_total"] + 20
    r2 = act(client, headers, "claim_quest", {"quest_id": "plantar"})
    assert r2.status_code == 409 and r2.json()["error"]["code"] == "already_claimed"

    # Replay idempotente do resgate devolve o mesmo resultado e não paga de novo.
    coins_now = state_of(client, headers)["profile"]["coins"]
    replay = act(client, headers, "claim_quest", {"quest_id": "plantar"}, key=claim_key)
    assert replay.status_code == 200
    assert replay.json()["replayed"] is True
    assert replay.json()["result"]["reward_coins"] == 35
    assert replay.json()["state"]["profile"]["coins"] == coins_now

    # Próximo dia UTC: progresso zera e a missão pode ser resgatada novamente.
    clock_ctl.advance(86400)
    st2 = state_of(client, headers)
    q2 = {q["id"]: q for q in st2["quests"]["items"]}
    assert q2["plantar"]["progress"] == 0 and q2["plantar"]["claimed"] is False
    assert st2["quests"]["period"] != st["quests"]["period"]


def test_daily_reward_streak_cycle_gap_and_achievement(app, client, clock_ctl):
    headers = make_player(client)
    svc = app.state.service
    pid = svc.resolve_session(headers["token"])

    r = act(client, headers, "claim_daily", {})
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    assert res["day"] == 1 and res["streak"] == 1 and res["reward_coins"] == 50 and res["reward_xp"] == 10
    r2 = act(client, headers, "claim_daily", {})
    assert r2.status_code == 409 and r2.json()["error"]["code"] == "daily_already_claimed"
    st = state_of(client, headers)
    assert st["daily"]["claimed_today"] is True
    assert st["daily"]["calendar"][0]["claimed"] is True

    # Dia seguinte: sequência 2.
    clock_ctl.advance(86400)
    r = act(client, headers, "claim_daily", {})
    assert r.status_code == 200
    assert r.json()["result"]["day"] == 2 and r.json()["result"]["streak"] == 2
    assert r.json()["result"]["reward_coins"] == 75

    # Cinco dias seguidos até o 7º dia (bônus e conquista).
    for expected_streak in range(3, 8):
        clock_ctl.advance(86400)
        r = act(client, headers, "claim_daily", {})
        assert r.status_code == 200, r.text
        res = r.json()["result"]
        assert res["streak"] == expected_streak
        assert res["day"] == expected_streak
    assert res["reward_coins"] == 350 and res["reward_xp"] == 60
    st = state_of(client, headers)
    assert st["daily"]["best_streak"] == 7
    ach = [a for a in st["achievements"] if a["id"] == "sete_dias"][0]
    assert ach["unlocked"] and ach["claimable"]

    # 8º dia seguido reinicia o ciclo de prêmios (dia 1), mantendo a sequência.
    clock_ctl.advance(86400)
    r = act(client, headers, "claim_daily", {})
    assert r.json()["result"]["day"] == 1 and r.json()["result"]["streak"] == 8

    # Falta um dia inteiro: sequência reinicia em 1.
    clock_ctl.advance(2 * 86400)
    st = state_of(client, headers)
    assert st["daily"]["streak"] == 0
    r = act(client, headers, "claim_daily", {})
    assert r.json()["result"]["streak"] == 1 and r.json()["result"]["day"] == 1


def test_claim_achievement_once_and_level_up_bonus(app, client, clock_ctl):
    headers = make_player(client)
    svc = app.state.service
    pid = svc.resolve_session(headers["token"])
    finish_tutorial(app, clock_ctl, pid)
    st = state_of(client, headers)
    assert st["profile"]["xp_total"] == 39 and st["profile"]["level"] == 1
    r = act(client, headers, "claim_achievement", {"achievement_id": "primeira_colheita"})
    assert r.status_code == 200, r.text
    res = r.json()["result"]
    assert res["reward_coins"] == 30 and res["reward_xp"] == 20
    st = r.json()["state"]
    # 39 + 20 = 59 XP; ainda nível 1 (faltava 1 para 60).
    assert st["profile"]["xp_total"] == 59 and st["profile"]["level"] == 1
    r = act(client, headers, "claim_achievement", {"achievement_id": "primeira_colheita"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "already_claimed"
    # Agora planta e rega: 59 + 1 = 60 XP => sobe para nível 2 e ganha 20×2 = 40 moedas.
    before = state_of(client, headers)["profile"]["coins"]
    r = act(client, headers, "plant", {"plot_index": 0, "crop_id": "trigo"})
    assert r.status_code == 200
    res = r.json()["result"]
    assert res["xp_gained"] == 1 and res["level_ups"] == [2] and res["level_bonus_coins"] == 40
    st = r.json()["state"]
    assert st["profile"]["level"] == 2 and st["profile"]["xp_total"] == 60
    assert st["profile"]["coins"] == before - 10 + 40
    r = act(client, headers, "water", {"plot_index": 0})
    assert r.status_code == 200
    assert r.json()["result"]["level_ups"] == [] and r.json()["result"]["level_bonus_coins"] == 0
    assert r.json()["state"]["profile"]["xp_total"] == 61
    # Conquista bloqueada não pode ser resgatada.
    r = act(client, headers, "claim_achievement", {"achievement_id": "fazendeiro_100"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "achievement_locked"


def test_settings_and_skip_tutorial(app, client, clock_ctl):
    headers = make_player(client)
    r = act(client, headers, "update_settings", {"music": 0.5, "muted": True})
    assert r.status_code == 200, r.text
    st = r.json()["state"]
    assert st["settings"]["music"] == 0.5 and st["settings"]["muted"] is True
    assert st["settings"]["sfx"] == 0.6 and st["settings"]["reduced_motion"] is False
    r = act(client, headers, "update_settings", {"large_text": True, "reduced_motion": True})
    assert r.status_code == 200
    st = r.json()["state"]["settings"]
    assert st["large_text"] is True and st["reduced_motion"] is True and st["music"] == 0.5
    for bad in [{"music": 2}, {"sfx": -0.1}, {"muted": "sim"}, {"hack": True}, {"music": True}, {}]:
        r = act(client, headers, "update_settings", bad)
        assert r.status_code == 422, (bad, r.status_code, r.text)

    r = act(client, headers, "skip_tutorial", {})
    assert r.status_code == 200
    assert r.json()["state"]["tutorial"] == {"step": 4, "complete": True}
    # Depois de pular, vender não paga o bônus do tutorial.
    pid = app.state.service.resolve_session(headers["token"])
    add_inventory(app, pid, "crop", "trigo", 2)
    r = act(client, headers, "sell", {"item_type": "crop", "item_id": "trigo", "qty": 2})
    assert r.status_code == 200 and r.json()["result"]["tutorial_completed"] is False
    assert r.json()["result"]["reward_coins"] == 0
