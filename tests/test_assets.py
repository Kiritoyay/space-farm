"""Conteúdo e recursos visuais: integridade do catálogo e dos sprites originais."""
from __future__ import annotations

from pathlib import Path

from PIL import Image

from backend import content

ROOT = Path(__file__).resolve().parent.parent


def test_catalog_is_consistent():
    assert len(content.CROPS) == 40 and len(content.TREES) == 18
    assert len(content.CROPS) + len(content.TREES) == 58
    assert len(content.RECIPES) == 10 and len(content.DECORATIONS) == 6
    assert len(content.DAILY_QUESTS) == 5 and len(content.ACHIEVEMENTS) == 15
    assert sorted(content.SEASONS[i]["id"] for i in range(4)) == ["inverno", "outono", "primavera", "verao"]
    valid_seasons = {s["id"] for s in content.SEASONS}
    for crop in content.CROPS.values():
        assert crop["season"] in valid_seasons
        assert 1 <= crop["level"] <= content.MAX_LEVEL
        assert crop["seed_cost"] > 0 and crop["grow_seconds"] > 0
        assert crop["sell_value"] * crop["yield"] > crop["seed_cost"], crop["id"]
        assert crop["xp"] > 0 and crop["yield"] >= 1
        assert len(crop["stages"]) == 4
    for tree in content.TREES.values():
        assert tree["season"] in valid_seasons
        assert tree["level"] <= content.MAX_LEVEL
        assert tree["sell_value"] * tree["yield"] * 3 > tree["cost"]  # pomar é investimento de longo prazo
        assert tree["grow_seconds"] > 0 and tree["regrow_seconds"] > 0
    for recipe in content.RECIPES.values():
        for inp in recipe["inputs"]:
            assert inp["item_id"] in content.CROPS, recipe["id"]
        assert 1 <= recipe["mill_level"] <= content.BUILDINGS["moinho"]["max_level"]
        total_input_value = sum(content.CROPS[i["item_id"]]["sell_value"] * i["qty"] for i in recipe["inputs"])
        assert recipe["base_value"] > total_input_value, recipe["id"]
    for bid, b in content.BUILDINGS.items():
        assert b["initial_level"] <= b["max_level"]
        for lvl in range(b["initial_level"] + 1, b["max_level"] + 1):
            assert str(lvl) in b["costs"] and str(lvl) in b["req_levels"]
            assert 1 <= b["req_levels"][str(lvl)] <= content.MAX_LEVEL
    for decor in content.DECORATIONS.values():
        assert decor["cost"] > 0 and 1 <= decor["level"] <= content.MAX_LEVEL
    for q in content.DAILY_QUESTS:
        assert q["target"] > 0 and q["reward_coins"] > 0 and q["reward_xp"] > 0
    for a in content.ACHIEVEMENTS:
        assert a["target"] > 0 and a["reward_coins"] > 0 and a["reward_xp"] > 0
    starting = [c for c in content.CROPS.values() if c["level"] == 1]
    assert len(starting) >= 3
    assert min(c["seed_cost"] for c in starting) <= content.STARTING_COINS
    # O catálogo público é serializável e não contém campos internos.
    public = content.public_content()
    assert "secret" not in str(public).lower()
    assert len(public["crops"]) == 40


def test_plot_unlock_table_is_monotonic_and_reasonable():
    prev_cost = 0
    unlocked = 0
    for i in range(content.STARTING_PLOTS, content.TOTAL_PLOTS):
        info = content.plot_unlock_info(i)
        assert info["cost"] >= prev_cost and info["cost"] > 0
        assert 1 <= info["level"] <= content.MAX_LEVEL
        prev_cost = info["cost"]
        unlocked += 1
    assert unlocked == 45
    total = sum(content.plot_unlock_info(i)["cost"] for i in range(content.STARTING_PLOTS, content.TOTAL_PLOTS))
    assert 20_000 <= total <= 1_000_000


def test_all_crop_and_tree_sprites_exist_and_have_transparency():
    for crop in content.CROPS.values():
        for stage in range(4):
            path = ROOT / "frontend" / "assets" / "plants" / crop["id"] / f"stage_{stage}.png"
            assert path.exists(), path
            img = Image.open(path)
            assert img.mode == "RGBA" and img.size == (112, 112)
            alpha = img.getchannel("A")
            assert alpha.getextrema() == (0, 255), path
            assert sum(1 for a in alpha.getdata() if a > 16) > 80, path  # sprite visível
    for tree in content.TREES.values():
        for stage in range(4):
            path = ROOT / "frontend" / "assets" / "trees" / tree["id"] / f"stage_{stage}.png"
            assert path.exists(), path
            img = Image.open(path)
            assert img.mode == "RGBA" and img.size == (160, 160)
            alpha = img.getchannel("A")
            assert alpha.getextrema() == (0, 255), path
            assert sum(1 for a in alpha.getdata() if a > 16) > 80, path
    for font in ["PressStart2P-Regular.ttf", "PixelifySans.ttf"]:
        p = ROOT / "frontend" / "assets" / "fonts" / font
        assert p.exists() and p.stat().st_size > 10_000
