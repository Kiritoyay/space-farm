"""Extrai os sprites individuais das folhas fornecidas pelo jogador.

Uso:
    python scripts/extract_sprites.py [pasta_de_entrada]

Por padrão lê `_pacote_extraido/` na raiz do projeto. Gera:
    frontend/assets/plants/<id>/stage_{0..3}.png  (112x112)
    frontend/assets/trees/<id>/stage_{0..3}.png   (160x160)
    _preview/*.png                                 (folhas de conferência)
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "_pacote_extraido"
OUT = ROOT / "frontend" / "assets"

SHEETS = {
    "colheitas": {
        "file": "plantas_colheitas.png",
        "row_centers": [78, 203, 334, 466, 594, 734, 868, 986, 1125],
        "col_centers": [93, 213, 344, 484, 784, 913, 1046, 1186],
        "window": 64,
        "names": [
            ["trigo", "cenoura"],
            ["batata", "tomate"],
            ["morango", "milho"],
            ["abobora", "repolho"],
            ["girassol", "arroz"],
            ["feijao", "cebola"],
            ["mirtilo", "melancia"],
            ["flor_estelar", "cogumelo_azul"],
            ["pimenta", "berinjela_roxa"],
        ],
    },
    "frutas_vegetais": {
        "file": "plantas_frutas_vegetais.png",
        "row_centers": [73, 190, 308, 428, 547, 666, 789, 909, 1015, 1128, 1231],
        "col_centers": [79, 187, 310, 438, 717, 831, 958, 1087],
        "window": 58,
        "names": [
            ["ervilha", "vagem"],
            ["pimentao", "berinjela"],
            ["beterraba", "rabanete"],
            ["brocolis", "couve_flor"],
            ["alface", "pimenta_carmesim"],
            ["alho_poro", "alho"],
            ["aspargo", "aipo"],
            ["mirtilo_gigante", "framboesa"],
            ["amora", "uva"],
            ["abacaxi", "melao"],
            ["flor_cristal", "flor_de_gelo"],
        ],
    },
    "arvores": {
        "file": "arvores_frutiferas_e_especiais.png",
        "row_centers": [109, 271, 436, 603, 760, 923],
        "col_centers": [68, 157, 262, 391, 576, 665, 771, 900, 1092, 1181, 1286, 1414],
        "window": 66,
        "names": [
            ["macieira", "pereira", "pessegueiro"],
            ["cerejeira", "laranjeira", "limoeiro"],
            ["ameixeira", "mangueira", "coqueiro"],
            ["bananeira", "romazeira", "nogueira"],
            ["pinheiro", "bordo", "sakura"],
            ["arvore_cristal", "arvore_arcana", "arvore_dourada"],
        ],
    },
}


def trim_sprite(rgba: np.ndarray, x0: int, y0: int, x1: int, y1: int) -> Image.Image:
    region = rgba[y0:y1, x0:x1]
    alpha = region[..., 3]
    ys, xs = np.where(alpha > 8)
    if len(xs) == 0:
        return Image.new("RGBA", (1, 1), (0, 0, 0, 0))
    bx0, bx1 = max(0, xs.min() - 1), min(region.shape[1], xs.max() + 2)
    by0, by1 = max(0, ys.min() - 1), min(region.shape[0], ys.max() + 2)
    crop = region[by0:by1, bx0:bx1].copy()
    # limpa pixels quase invisíveis que sobraram do fundo
    crop[crop[..., 3] < 8] = 0
    return Image.fromarray(crop)


def place(crop: Image.Image, size: int, bottom_margin: int = 2) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    w, h = crop.size
    scale = min(1.0, (size - 4) / max(w, h))
    if scale < 1.0:
        crop = crop.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)
        w, h = crop.size
    x = (size - w) // 2
    y = size - h - bottom_margin
    canvas.alpha_composite(crop, (x, y))
    return canvas


def extract(key: str, cfg: dict) -> list[tuple[str, list[Image.Image]]]:
    src = np.array(Image.open(SRC / cfg["file"]).convert("RGBA"))
    h, w = src.shape[:2]
    out: list[tuple[str, list[Image.Image]]] = []
    rows = cfg["row_centers"]
    cols = cfg["col_centers"]
    names = cfg["names"]
    win = cfg["window"]
    groups_per_row = len(names[0])
    for r, row_y in enumerate(rows):
        y0 = max(0, int(row_y - (rows[1] - rows[0]) * 0.48)) if r == 0 else int((rows[r - 1] + row_y) / 2)
        y1 = h if r == len(rows) - 1 else int((row_y + rows[r + 1]) / 2)
        for g in range(groups_per_row):
            stages = []
            for s in range(4):
                j = g * 4 + s
                cx = cols[j]
                # Limites pelo ponto médio entre colunas vizinhas: evita que
                # pedacinhos da planta ao lado entrem no sprite recortado.
                x0 = 0 if j == 0 else int((cols[j - 1] + cx) / 2) + 2
                x1 = w if j == len(cols) - 1 else int((cx + cols[j + 1]) / 2) - 2
                x0 = max(x0, cx - win)
                x1 = min(x1, cx + win)
                crop = trim_sprite(src, x0, y0, x1, y1)
                stages.append(crop)
            out.append((names[r][g], stages))
    return out


def preview(items: list[tuple[str, list[Image.Image]]], dest: Path, cell: int, cols: int, stage_w: int = 56) -> None:
    rows = (len(items) + cols - 1) // cols
    stage_h = cell
    sheet = Image.new("RGB", (cols * stage_w * 4, rows * (cell + 18)), (38, 48, 56))
    d = ImageDraw.Draw(sheet)
    for i, (name, stages) in enumerate(items):
        gx, gy = (i % cols) * stage_w * 4, (i // cols) * (cell + 18)
        d.text((gx + 4, gy + 3), name, fill=(255, 240, 180))
        for s, im in enumerate(stages):
            thumb = place(im, cell, 0).resize((stage_w - 4, stage_w - 4), Image.Resampling.NEAREST) if False else place(im, stage_w - 4, 0)
            sheet.paste(thumb, (gx + s * stage_w + 2, gy + 18), thumb)
    dest.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(dest)


def main() -> None:
    if not SRC.exists():
        raise SystemExit(f"Pasta de entrada não encontrada: {SRC}")
    preview_dir = ROOT / "_preview"
    for key, cfg in SHEETS.items():
        kind = "trees" if key == "arvores" else "plants"
        size = 160 if kind == "trees" else 112
        items = extract(key, cfg)
        for name, stages in items:
            folder = OUT / kind / name
            folder.mkdir(parents=True, exist_ok=True)
            for s, crop in enumerate(stages):
                place(crop, size).save(folder / f"stage_{s}.png", optimize=True)
        preview(items, preview_dir / f"{key}.png", size, 4 if kind == "trees" else 5, 64)
        print(f"{key}: {len(items)} culturas extraídas")


if __name__ == "__main__":
    main()
