"""Catálogo e regras de conteúdo do jogo (fonte única da verdade).

Todo conteúdo novo (culturas, árvores, receitas, construções, decorações,
missões, conquistas) é declarado aqui em dados. O servidor usa estes dados
para validar cada ação e o cliente recebe uma cópia pública via /api/content.
"""
from __future__ import annotations

from typing import Any, Optional

# ---------------------------------------------------------------------------
# Constantes gerais
# ---------------------------------------------------------------------------
STARTING_COINS = 150
STARTING_PLOTS = 5
GRID_COLS = 5
GRID_ROWS = 10
TOTAL_PLOTS = GRID_COLS * GRID_ROWS
MAX_LEVEL = 60
TUTORIAL_COMPLETE_STEP = 4
TUTORIAL_REWARD_COINS = 50
TUTORIAL_REWARD_XP = 25
TUTORIAL_HARVEST_XP = 6

PLOT_ROW_LEVELS = [1, 2, 3, 5, 7, 9, 12, 15, 18, 21]
PLOT_ROW_BASE_COSTS = [0, 80, 120, 180, 260, 380, 560, 850, 1250, 1800]
PLOT_COL_STEP = 0.08

# ---------------------------------------------------------------------------
# XP e níveis
# ---------------------------------------------------------------------------


def xp_needed(level: int) -> int:
    """XP para sair do nível informado. Curva suave, sem pay-to-win."""
    if level >= MAX_LEVEL:
        return 0
    n = level - 1
    return 60 + 45 * n + 3 * n * n


def level_from_xp(total_xp: int) -> tuple[int, int, int]:
    """Retorna (nível, xp dentro do nível, xp necessário para o próximo)."""
    level = 1
    remaining = max(0, int(total_xp))
    while level < MAX_LEVEL:
        need = xp_needed(level)
        if remaining < need:
            return level, remaining, need
        remaining -= need
        level += 1
    return MAX_LEVEL, 0, 0


# ---------------------------------------------------------------------------
# Estações, clima e eventos
# ---------------------------------------------------------------------------
SEASONS = [
    {"id": "primavera", "name": "Primavera", "emoji": "🌸", "tagline": "Tudo floresce e os brotos agradecem."},
    {"id": "verao", "name": "Verão", "emoji": "☀️", "tagline": "Sol forte, dias longos e muita cor."},
    {"id": "outono", "name": "Outono", "emoji": "🍂", "tagline": "Tempo de colheita e tons dourados."},
    {"id": "inverno", "name": "Inverno", "emoji": "❄️", "tagline": "Geada, aconchego e cultivos especiais."},
]
SEASON_IDS = [s["id"] for s in SEASONS]
SEASON_BONUS_PERCENT = 15
EVENT_BONUS_PERCENT = 10

WEATHERS = {
    "sol": {"name": "Ensolarado", "emoji": "☀️"},
    "nuvem": {"name": "Nublado", "emoji": "⛅"},
    "chuva": {"name": "Chuva fina", "emoji": "🌧️"},
    "neve": {"name": "Neve", "emoji": "🌨️"},
}

# ---------------------------------------------------------------------------
# Culturas (40) — sprites em frontend/assets/plants/<id>/stage_0..3.png
# ---------------------------------------------------------------------------
_CROP_ROWS: list[tuple[Any, ...]] = [
    # id, nome, categoria, nível, custo, crescimento(s), venda(un), xp, rendimento, estação, descrição
    ("trigo", "Trigo", "grão", 1, 10, 30, 18, 6, 2, "verao", "Dourado e versátil. Amigo de todo início de fazenda."),
    ("cenoura", "Cenoura", "raiz", 1, 14, 45, 25, 8, 2, "outono", "Crocante, docinha e sempre bem-vinda na cesta."),
    ("alface", "Alface", "vegetal", 1, 22, 70, 36, 12, 2, "primavera", "Folhas viçosas que alegram qualquer salada."),
    ("rabanete", "Rabanete", "raiz", 1, 30, 100, 50, 16, 2, "primavera", "Cresce rápido e dá um toque apimentado."),
    ("batata", "Batata", "raiz", 2, 24, 75, 42, 14, 2, "inverno", "Cave com carinho: ela adora terra fofa."),
    ("tomate", "Tomate", "fruta", 2, 32, 95, 55, 17, 2, "verao", "Vermelhinhos, suculentos e cheios de sol."),
    ("feijao", "Feijão", "grão", 2, 36, 110, 62, 19, 2, "primavera", "Vagens verdes que viram um bom prato."),
    ("ervilha", "Ervilha", "grão", 2, 28, 85, 47, 15, 2, "primavera", "Pequenas esferas verdes em vagens delicadas."),
    ("beterraba", "Beterraba", "raiz", 2, 30, 90, 50, 16, 2, "outono", "Cor intensa por dentro e por fora."),
    ("morango", "Morango", "fruta", 3, 42, 130, 72, 22, 2, "primavera", "Vermelho, perfumado e irresistível."),
    ("milho", "Milho", "grão", 3, 50, 150, 85, 25, 2, "verao", "Espigas amarelas que adoram sol."),
    ("cebola", "Cebola", "raiz", 3, 40, 125, 70, 21, 2, "inverno", "Bulbos dourados que dão sabor a tudo."),
    ("vagem", "Vagem", "vegetal", 3, 38, 115, 66, 20, 2, "verao", "Leve, crocante e cheia de frescor."),
    ("alho_poro", "Alho-poró", "vegetal", 3, 44, 135, 74, 23, 2, "outono", "Folhas altas e um perfume inconfundível."),
    ("abobora", "Abóbora", "fruta", 4, 65, 200, 110, 32, 2, "outono", "Grande, alaranjada e perfeita para doces."),
    ("repolho", "Repolho", "vegetal", 4, 60, 180, 102, 30, 2, "inverno", "Folhas apertadas e resistentes ao frio."),
    ("pimentao", "Pimentão", "fruta", 4, 58, 170, 98, 29, 2, "verao", "Verde, amarelo ou vermelho: pura cor."),
    ("brocolis", "Brócolis", "vegetal", 4, 62, 185, 105, 31, 2, "inverno", "Pequenas árvores verdes cheias de sabor."),
    ("alho", "Alho", "raiz", 4, 55, 165, 94, 28, 2, "inverno", "Bulbos brancos que espantam até mosquito."),
    ("girassol", "Girassol", "flor", 5, 80, 240, 135, 38, 2, "verao", "Uma flor que parece sorrir para o sol."),
    ("arroz", "Arroz", "grão", 5, 72, 220, 122, 35, 2, "primavera", "Espigas arqueadas que pedem água e paciência."),
    ("pimenta", "Pimenta", "fruta", 5, 70, 210, 120, 34, 2, "verao", "Ardida na medida certa para temperar a vida."),
    ("berinjela", "Berinjela", "fruta", 5, 74, 230, 126, 36, 2, "verao", "Roxa, brilhante e cheia de personalidade."),
    ("couve_flor", "Couve-flor", "vegetal", 5, 76, 235, 128, 36, 2, "inverno", "Uma nuvem branca no meio das folhas."),
    ("aipo", "Aipo", "vegetal", 5, 66, 205, 114, 33, 2, "outono", "Talos crocantes com aroma marcante."),
    ("mirtilo", "Mirtilo", "fruta", 6, 95, 280, 160, 44, 3, "primavera", "Bagas azuis colhidas em ramalhetes generosos."),
    ("cogumelo_azul", "Cogumelo azul", "especial", 6, 100, 300, 170, 46, 2, "outono", "Brilha discreto nas noites úmidas do outono."),
    ("berinjela_roxa", "Berinjela-roxa", "fruta", 6, 96, 285, 160, 44, 2, "outono", "Variedade rústica, de casca bem escura."),
    ("pimenta_carmesim", "Pimenta-carmesim", "fruta", 6, 90, 270, 150, 42, 2, "verao", "Pendurada em cachos vermelhos e vibrantes."),
    ("aspargo", "Aspargo", "vegetal", 6, 88, 265, 148, 41, 2, "primavera", "Broto fino que exige capricho no canteiro."),
    ("melancia", "Melancia", "fruta", 7, 120, 360, 200, 55, 2, "verao", "Listrada, gigante e cheia de frescor."),
    ("framboesa", "Framboesa", "fruta", 7, 115, 340, 190, 52, 2, "primavera", "Docinha e delicada, colhida no ponto."),
    ("flor_estelar", "Flor-estelar", "flor", 8, 150, 420, 250, 65, 2, "outono", "Pétalas em formato de estrela que brilham ao entardecer."),
    ("mirtilo_gigante", "Mirtilo-gigante", "fruta", 8, 135, 390, 225, 58, 2, "primavera", "Bagas graúdas e suculentas, um doce à parte."),
    ("amora", "Amora", "fruta", 8, 140, 400, 235, 60, 2, "outono", "Escura, intensa e cheia de pequenas surpresas."),
    ("uva", "Uva", "fruta", 9, 165, 460, 280, 70, 3, "outono", "Cachos roxos que parecem joias no parreiral."),
    ("melao", "Melão", "fruta", 9, 175, 480, 295, 73, 2, "verao", "Polpa dourada e perfume de feira boa."),
    ("abacaxi", "Abacaxi", "fruta", 10, 200, 540, 340, 82, 2, "verao", "Coroa verde e coração tropical."),
    ("flor_de_gelo", "Flor-de-gelo", "flor", 11, 230, 600, 400, 95, 2, "inverno", "Pétalas cristalinas que florescem no auge do frio."),
    ("flor_cristal", "Flor-de-cristal", "flor", 12, 260, 660, 460, 105, 2, "inverno", "Rara e luminosa: o orgulho de qualquer jardim."),
]

CROPS: dict[str, dict[str, Any]] = {}
for row in _CROP_ROWS:
    cid, name, cat, lvl, cost, grow, value, xp, yld, season, desc = row
    CROPS[cid] = {
        "id": cid,
        "name": name,
        "category": cat,
        "category_name": {
            "grão": "Grão", "raiz": "Raiz", "fruta": "Fruta", "vegetal": "Vegetal",
            "flor": "Flor", "especial": "Especial",
        }[cat],
        "level": lvl,
        "seed_cost": cost,
        "grow_seconds": grow,
        "sell_value": value,
        "xp": xp,
        "yield": yld,
        "season": season,
        "description": desc,
        "sprite": f"assets/plants/{cid}/stage_3.png",
        "stages": [f"assets/plants/{cid}/stage_{s}.png" for s in range(4)],
    }
assert len(CROPS) == 40, len(CROPS)

# ---------------------------------------------------------------------------
# Árvores do pomar (18) — sprites em frontend/assets/trees/<id>/stage_0..3.png
# ---------------------------------------------------------------------------
_TREE_ROWS: list[tuple[Any, ...]] = [
    # id, nome, fruto, nível, custo, 1ª colheita(s), rebrota(s), venda(un), xp, rendimento, estação, descrição
    ("macieira", "Macieira", "Maçã", 3, 180, 300, 240, 70, 28, 2, "outono", "Maçãs vermelhas e crocantes todo outono."),
    ("pereira", "Pereira", "Pera", 3, 200, 330, 260, 80, 30, 2, "outono", "Peras douradas que amadurecem devagar."),
    ("pessegueiro", "Pessegueiro", "Pêssego", 4, 260, 380, 300, 98, 36, 2, "verao", "Pêssegos aveludados com cheiro de verão."),
    ("cerejeira", "Cerejeira", "Cereja", 5, 340, 450, 330, 125, 44, 2, "primavera", "Flores rosas e cerejas aos pares."),
    ("laranjeira", "Laranjeira", "Laranja", 5, 380, 480, 360, 135, 48, 2, "verao", "Laranjas doces e perfumadas."),
    ("limoeiro", "Limoeiro", "Limão", 4, 280, 400, 300, 100, 38, 2, "verao", "A acidez perfeita para refrescar o dia."),
    ("ameixeira", "Ameixeira", "Ameixa", 6, 420, 520, 400, 150, 52, 2, "outono", "Ameixas roxas de polpa macia."),
    ("mangueira", "Mangueira", "Manga", 8, 650, 700, 480, 220, 75, 2, "verao", "Copa larga e mangas tropicais."),
    ("coqueiro", "Coqueiro", "Coco", 8, 700, 720, 520, 240, 80, 2, "verao", "Folhas ao vento e cocos fresquinhos."),
    ("bananeira", "Bananeira", "Banana", 7, 540, 620, 420, 185, 64, 3, "primavera", "Cachos generosos de banana."),
    ("romazeira", "Romãzeira", "Romã", 9, 820, 800, 540, 280, 92, 2, "outono", "Romãs cheias de rubis suculentos."),
    ("nogueira", "Nogueira", "Noz", 9, 900, 840, 600, 300, 98, 2, "outono", "Casca dura, sabor marcante."),
    ("pinheiro", "Pinheiro", "Pinha", 6, 450, 560, 420, 155, 55, 2, "inverno", "Resiste ao frio e produz pinhas aromáticas."),
    ("bordo", "Bordo", "Seiva doce", 10, 1000, 900, 600, 330, 108, 2, "outono", "Vermelho fogo no auge do outono."),
    ("sakura", "Sakura", "Flor de sakura", 11, 1200, 960, 660, 390, 122, 2, "primavera", "Um espetáculo de flores cor-de-rosa."),
    ("arvore_cristal", "Árvore de cristal", "Fruto de cristal", 12, 1500, 1080, 720, 480, 145, 2, "inverno", "Galhos que refletem a luz da lua."),
    ("arvore_arcana", "Árvore arcana", "Fruto arcano", 13, 1900, 1200, 780, 600, 170, 2, "inverno", "Frutos luminosos de origem misteriosa."),
    ("arvore_dourada", "Árvore dourada", "Fruto dourado", 14, 2400, 1380, 840, 760, 205, 2, "outono", "Lendária: cada fruto reluz como ouro."),
]

TREES: dict[str, dict[str, Any]] = {}
for row in _TREE_ROWS:
    tid, name, fruit, lvl, cost, grow, regrow, value, xp, yld, season, desc = row
    TREES[tid] = {
        "id": tid,
        "name": name,
        "fruit_name": fruit,
        "level": lvl,
        "cost": cost,
        "grow_seconds": grow,
        "regrow_seconds": regrow,
        "sell_value": value,
        "xp": xp,
        "yield": yld,
        "season": season,
        "description": desc,
        "sprite": f"assets/trees/{tid}/stage_3.png",
        "stages": [f"assets/trees/{tid}/stage_{s}.png" for s in range(4)],
    }
assert len(TREES) == 18, len(TREES)

ORCHARD_SLOTS = 6
# O primeiro pomo (macieira/pereira) só libera no nível 3; os espaços do pomar
# acompanham os níveis das árvores para nunca haver espaço vazio sem opção.
ORCHARD_SLOT_LEVELS = [3, 5, 7, 9, 11, 13]

# ---------------------------------------------------------------------------
# Construções e receitas do moinho
# ---------------------------------------------------------------------------
BUILDINGS: dict[str, dict[str, Any]] = {
    "deposito": {
        "id": "deposito", "name": "Depósito", "icon": "crate", "initial_level": 1, "max_level": 5,
        "description": "Guarda colheitas e produtos. Cada nível aumenta a capacidade total.",
        "capacity_by_level": [40, 80, 140, 220, 340],
        "costs": {"2": 220, "3": 600, "4": 1500, "5": 3500},
        "req_levels": {"2": 2, "3": 5, "4": 9, "5": 14},
    },
    "moinho": {
        "id": "moinho", "name": "Moinho", "icon": "mill", "initial_level": 0, "max_level": 3,
        "description": "Transforma colheitas em produtos artesanais mais valiosos.",
        "costs": {"1": 350, "2": 900, "3": 2000},
        "req_levels": {"1": 4, "2": 8, "3": 14},
        "product_bonus_per_level_percent": 8,
    },
    "loja": {
        "id": "loja", "name": "Loja da Vila", "icon": "shop", "initial_level": 0, "max_level": 5,
        "description": "Aumenta o preço de venda de tudo que você produz.",
        "costs": {"1": 280, "2": 750, "3": 1600, "4": 3200, "5": 6000},
        "req_levels": {"1": 3, "2": 6, "3": 10, "4": 15, "5": 20},
        "sale_bonus_per_level_percent": 4,
    },
}

RECIPES: dict[str, dict[str, Any]] = {}


def _recipe(rid: str, name: str, inputs: list[tuple[str, int]], value: int, mill_level: int, desc: str) -> None:
    RECIPES[rid] = {
        "id": rid,
        "name": name,
        "inputs": [{"item_type": "crop", "item_id": cid, "qty": qty} for cid, qty in inputs],
        "output_item_type": "product",
        "output_item_id": rid,
        "base_value": value,
        "mill_level": mill_level,
        "description": desc,
    }


_recipe("farinha", "Farinha de trigo", [("trigo", 3)], 120, 1, "3 trigos viram um pacote de farinha macia.")
_recipe("fuba", "Fubá dourado", [("milho", 3)], 560, 1, "Milho moído para bolos e broas.")
_recipe("acucar", "Açúcar mascavo", [("beterraba", 3)], 330, 1, "Adoça as vendas com um toque rústico.")
_recipe("molho_tomate", "Molho de tomate", [("tomate", 4)], 480, 1, "Tomates maduros em um molho encorpado.")
_recipe("oleo_girassol", "Óleo de girassol", [("girassol", 3)], 900, 2, "Prensado das pétalas e sementes.")
_recipe("suco_morango", "Suco de morango", [("morango", 4)], 660, 2, "Refrescante e cor de rosa vivo.")
_recipe("doce_abobora", "Doce de abóbora", [("abobora", 3)], 760, 2, "Receita de fogão a lenha.")
_recipe("geleia_mirtilo", "Geleia de mirtilo", [("mirtilo", 4)], 1450, 3, "Potes azulados que voam da prateleira.")
_recipe("suco_uva", "Suco de uva", [("uva", 4)], 2600, 3, "Cachos inteiros em uma bebida encorpada.")
_recipe("essencia_cristal", "Essência de cristal", [("flor_cristal", 3)], 3200, 3, "Frasco luminoso, quase mágico.")

PRODUCT_BONUS_PER_LEVEL_PERCENT = 8

# ---------------------------------------------------------------------------
# Decorações (cosméticas, compradas uma vez)
# ---------------------------------------------------------------------------
DECORATIONS: dict[str, dict[str, Any]] = {
    "canteiro_flores": {"id": "canteiro_flores", "name": "Canteiro de flores", "cost": 140, "level": 1, "description": "Um arco-íris de flores ao lado da horta."},
    "espantalho": {"id": "espantalho", "name": "Espantalho", "cost": 180, "level": 2, "description": "Ele espanta os pássaros e rouba a cena."},
    "poco": {"id": "poco", "name": "Poço de pedra", "cost": 320, "level": 3, "description": "Água fresquinha e um charme rústico."},
    "lanternas": {"id": "lanternas", "name": "Lanternas", "cost": 260, "level": 4, "description": "Luzes quentinhas para colheitas ao anoitecer."},
    "fonte_pedra": {"id": "fonte_pedra", "name": "Fonte de pedra", "cost": 500, "level": 5, "description": "O centro perfeito para o jardim."},
    "lago_patos": {"id": "lago_patos", "name": "Lago dos patos", "cost": 850, "level": 6, "description": "Um lago sereno com patos nadando."},
}

# ---------------------------------------------------------------------------
# Missões diárias e conquistas
# ---------------------------------------------------------------------------
DAILY_QUESTS: list[dict[str, Any]] = [
    {"id": "plantar", "title": "Mãos na terra", "description": "Plante 5 sementes", "metric": "plant", "target": 5, "reward_coins": 35, "reward_xp": 20, "icon": "sprout"},
    {"id": "regar", "title": "Hora de regar", "description": "Regue 3 plantações", "metric": "water", "target": 3, "reward_coins": 30, "reward_xp": 18, "icon": "drop"},
    {"id": "colher", "title": "Cesta cheia", "description": "Colha 4 plantações", "metric": "harvest", "target": 4, "reward_coins": 50, "reward_xp": 30, "icon": "basket"},
    {"id": "vender", "title": "Bom negócio", "description": "Venda 5 produtos", "metric": "sell", "target": 5, "reward_coins": 45, "reward_xp": 25, "icon": "coin"},
    {"id": "faturar", "title": "Caixa da feira", "description": "Fature 150 moedas em vendas", "metric": "earn", "target": 150, "reward_coins": 40, "reward_xp": 22, "icon": "chest"},
]
QUESTS_BY_ID = {q["id"]: q for q in DAILY_QUESTS}

ACHIEVEMENTS: list[dict[str, Any]] = [
    {"id": "primeira_colheita", "title": "Primeira colheita", "description": "Colha sua primeira plantação.", "metric": "total_harvested", "target": 1, "reward_coins": 30, "reward_xp": 20},
    {"id": "colhedor_10", "title": "Cesta de fôlego", "description": "Colha 10 plantações.", "metric": "total_harvested", "target": 10, "reward_coins": 60, "reward_xp": 40},
    {"id": "fazendeiro_100", "title": "Mãos calejadas", "description": "Colha 100 plantações.", "metric": "total_harvested", "target": 100, "reward_coins": 250, "reward_xp": 150},
    {"id": "primeiro_talhao", "title": "Novos horizontes", "description": "Desbloqueie uma nova parcela.", "metric": "plots_unlocked", "target": 6, "reward_coins": 40, "reward_xp": 25},
    {"id": "latifundiario", "title": "Latifundiário", "description": "Tenha 25 parcelas desbloqueadas.", "metric": "plots_unlocked", "target": 25, "reward_coins": 300, "reward_xp": 180},
    {"id": "deposito_grande", "title": "Celeiro reforçado", "description": "Leve o depósito ao nível 3.", "metric": "deposito_level", "target": 3, "reward_coins": 120, "reward_xp": 70},
    {"id": "artesao", "title": "Primeiro artesão", "description": "Produza 1 item no moinho.", "metric": "total_crafted", "target": 1, "reward_coins": 70, "reward_xp": 45},
    {"id": "mestre_moinho", "title": "Mestre do moinho", "description": "Produza 25 itens artesanais.", "metric": "total_crafted", "target": 25, "reward_coins": 220, "reward_xp": 130},
    {"id": "comerciante", "title": "Estrela da feira", "description": "Venda 50 produtos.", "metric": "total_sold", "target": 50, "reward_coins": 150, "reward_xp": 90},
    {"id": "botanico", "title": "Botânico dedicado", "description": "Colha 15 tipos diferentes de cultura.", "metric": "unique_harvested", "target": 15, "reward_coins": 200, "reward_xp": 120},
    {"id": "fortuna", "title": "Fortuna na praça", "description": "Acumule 10.000 moedas em vendas.", "metric": "total_earned", "target": 10000, "reward_coins": 250, "reward_xp": 200},
    {"id": "pomar_feliz", "title": "Pomar feliz", "description": "Faça 10 colheitas no pomar.", "metric": "total_orchard_harvests", "target": 10, "reward_coins": 120, "reward_xp": 80},
    {"id": "construtor", "title": "Mestre de obras", "description": "Faça 5 construções ou melhorias.", "metric": "total_builds", "target": 5, "reward_coins": 130, "reward_xp": 75},
    {"id": "sete_dias", "title": "Semana completa", "description": "Alcance 7 dias seguidos de recompensa diária.", "metric": "daily_best_streak", "target": 7, "reward_coins": 200, "reward_xp": 140},
    {"id": "nivel_10", "title": "Fazendeiro experiente", "description": "Alcance o nível 10.", "metric": "player_level", "target": 10, "reward_coins": 150, "reward_xp": 100},
]
ACHIEVEMENTS_BY_ID = {a["id"]: a for a in ACHIEVEMENTS}

# ---------------------------------------------------------------------------
# Recompensas diárias (ciclo de 7 dias)
# ---------------------------------------------------------------------------
DAILY_REWARDS: list[dict[str, int]] = [
    {"day": 1, "coins": 50, "xp": 10},
    {"day": 2, "coins": 75, "xp": 15},
    {"day": 3, "coins": 100, "xp": 20},
    {"day": 4, "coins": 140, "xp": 25},
    {"day": 5, "coins": 180, "xp": 30},
    {"day": 6, "coins": 230, "xp": 40},
    {"day": 7, "coins": 350, "xp": 60},
]

# ---------------------------------------------------------------------------
# Regras de ranking e ajuda
# ---------------------------------------------------------------------------
RANKING_RULES = {
    "score_formula": "XP total + 25 × conquistas resgatadas",
    "eligibility": "Ter concluído o tutorial (ou pulado) e possuir ao menos 1 XP.",
    "tie_breaker": "Maior XP total; em empate, conta mais antiga.",
    "notes": "Moedas, itens e XP só são concedidos pelo servidor. Não há compra de vantagens nem bots.",
}
SELL_RULES = {
    "season_bonus_percent": SEASON_BONUS_PERCENT,
    "event_bonus_percent": EVENT_BONUS_PERCENT,
    "shop_bonus_per_level_percent": 4,
    "mill_product_bonus_per_level_percent": PRODUCT_BONUS_PER_LEVEL_PERCENT,
    "formula": "preço = valor base × (1 + bônus da Loja + bônus de estação + bônus do evento + bônus do Moinho para artesanais)",
}


# ---------------------------------------------------------------------------
# Helpers de domínio
# ---------------------------------------------------------------------------
def season_bonus_for_crop(crop_id: str, season_id: str) -> int:
    crop = CROPS.get(crop_id)
    return 1 if crop and crop["season"] == season_id else 0


def season_bonus_for_tree(tree_id: str, season_id: str) -> int:
    tree = TREES.get(tree_id)
    return 1 if tree and tree["season"] == season_id else 0


def plot_unlock_info(index: int) -> dict[str, Any]:
    """Custo e nível para desbloquear a parcela `index` (0..49)."""
    if index < STARTING_PLOTS:
        return {"cost": 0, "level": 1}
    row, col = divmod(index, GRID_COLS)
    base = PLOT_ROW_BASE_COSTS[row]
    cost = int(round((base * (1 + PLOT_COL_STEP * col)) / 5.0) * 5)
    return {"cost": cost, "level": PLOT_ROW_LEVELS[row]}


def storage_capacity(deposito_level: int) -> int:
    caps = BUILDINGS["deposito"]["capacity_by_level"]
    lvl = max(1, min(int(deposito_level), len(caps)))
    return int(caps[lvl - 1])


def all_item_definitions() -> dict[str, dict[str, Any]]:
    """Mapa item_type:item_id -> metadados para inventário e mercado."""
    defs: dict[str, dict[str, Any]] = {}
    for c in CROPS.values():
        defs[f"crop:{c['id']}"] = {
            "item_type": "crop", "item_id": c["id"], "name": c["name"], "base_value": c["sell_value"],
            "season": c["season"], "sprite": c["sprite"],
        }
    for r in RECIPES.values():
        defs[f"product:{r['id']}"] = {
            "item_type": "product", "item_id": r["id"], "name": r["name"], "base_value": r["base_value"],
            "season": None, "sprite": f"assets/plants/{r['inputs'][0]['item_id']}/stage_3.png",
        }
    for t in TREES.values():
        defs[f"tree:{t['id']}"] = {
            "item_type": "tree", "item_id": t["id"], "name": t["fruit_name"], "base_value": t["sell_value"],
            "season": t["season"], "sprite": t["sprite"],
        }
    return defs


ITEM_DEFINITIONS = all_item_definitions()


def sell_unit_price(item_type: str, item_id: str, *, season_id: str, event_active: bool,
                    loja_level: int, moinho_level: int) -> int:
    """Preço de venda unitário calculado exclusivamente no servidor."""
    item = ITEM_DEFINITIONS.get(f"{item_type}:{item_id}")
    if item is None:
        raise KeyError(item_id)
    bonus = 0.0
    if item["season"] and item["season"] == season_id:
        bonus += SEASON_BONUS_PERCENT / 100.0
    if event_active:
        bonus += EVENT_BONUS_PERCENT / 100.0
    if loja_level > 0:
        bonus += (BUILDINGS["loja"]["sale_bonus_per_level_percent"] * loja_level) / 100.0
    if item_type == "product" and moinho_level > 0:
        bonus += (PRODUCT_BONUS_PER_LEVEL_PERCENT * (moinho_level - 1)) / 100.0
    return max(1, int(round(item["base_value"] * (1.0 + bonus))))


def public_content() -> dict[str, Any]:
    """Conteúdo enviado ao cliente. Não inclui segredos nem lógica de servidor."""
    return {
        "version": 1,
        "crops": list(CROPS.values()),
        "trees": list(TREES.values()),
        "recipes": list(RECIPES.values()),
        "buildings": list(BUILDINGS.values()),
        "decorations": list(DECORATIONS.values()),
        "quests": DAILY_QUESTS,
        "achievements": ACHIEVEMENTS,
        "daily_rewards": DAILY_REWARDS,
        "seasons": SEASONS,
        "weathers": WEATHERS,
        "rules": {
            "ranking": RANKING_RULES,
            "selling": SELL_RULES,
            "plots": {
                "grid_cols": GRID_COLS, "grid_rows": GRID_ROWS, "starting_plots": STARTING_PLOTS,
                "total_plots": TOTAL_PLOTS,
                "unlock_order": "Sequencial: sempre a próxima parcela bloqueada.",
                "starting_coins": STARTING_COINS,
            },
            "tutorial": {"reward_coins": TUTORIAL_REWARD_COINS, "reward_xp": TUTORIAL_REWARD_XP, "harvest_xp": TUTORIAL_HARVEST_XP},
            "orchard": {"slots": ORCHARD_SLOTS, "slot_levels": ORCHARD_SLOT_LEVELS},
            "max_level": MAX_LEVEL,
        },
    }


def crop_by_id(crop_id: str) -> Optional[dict[str, Any]]:
    return CROPS.get(crop_id)


def tree_by_id(tree_id: str) -> Optional[dict[str, Any]]:
    return TREES.get(tree_id)


def recipe_by_id(recipe_id: str) -> Optional[dict[str, Any]]:
    return RECIPES.get(recipe_id)
