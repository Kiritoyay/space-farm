/* Renderizador isométrico da ilha: plataforma flutuante em SVG, terrenos
   em losango, plantas com estágios de crescimento, decorações e animações. */

import { CROPS, ISLANDS, gridForEvolution } from '../../../shared/config.js';
import { plotStage, plotRemaining } from '../../../shared/engine.js';
import {
  cropSprite, decorSprite, decorPalette, decorType,
} from './sprites.js';
import { audio } from '../core/audio.js';
import { fx } from './particles.js';
import { icon, formatTimeShort } from '../core/utils.js';

const TW = 96;
const TH = 48;
const DEPTH = 58;
const ROCK_EXTRA = 78;

export function layoutFor(grid) {
  const gridW = grid * TW;
  const gridH = grid * TH;
  const W = gridW + 132;
  const top = 34;
  const bottom = top + gridH + 64;
  const midY = top + gridH / 2 + 32;
  const cx = W / 2;
  const H = bottom + DEPTH + ROCK_EXTRA + 24;
  return {
    grid, gridW, gridH, W, H, TW, TH, cx, top, midY, bottom,
    halfW: gridW / 2 + 66, depth: DEPTH, plotY0: top + 32,
  };
}

function plotXY(lay, r, c) {
  return {
    x: lay.cx + ((c - r) * lay.TW) / 2,
    y: lay.plotY0 + (r + c + 1) * (lay.TH / 2),
  };
}

/* --------------------------- Plataforma SVG ----------------------------- */
function platformSVG(lay, pal, id, islandId) {
  const { cx, top, midY, bottom, halfW, depth: d } = lay;
  const left = cx - halfW;
  const right = cx + halfW;
  const lipTop = top - 6;
  const lipBottom = bottom + 10;
  const lipLeft = left - 8;
  const lipRight = right + 8;

  const topD = `M ${cx} ${top} L ${right} ${midY} L ${cx} ${bottom} L ${left} ${midY} Z`;
  const lipD = `M ${cx} ${lipTop} L ${lipRight} ${midY} L ${cx} ${lipBottom} L ${lipLeft} ${midY} Z`;

  const wy = midY + d * 0.86;
  const by = lipBottom + d;
  const wallL = `M ${lipLeft} ${midY} L ${cx} ${lipBottom} L ${cx} ${by} L ${lipLeft + 16} ${wy} Z`;
  const wallR = `M ${lipRight} ${midY} L ${cx} ${lipBottom} L ${cx} ${by} L ${lipRight - 16} ${wy} Z`;

  const lx = lipLeft + 16;
  const rx = lipRight - 16;
  const rockD = `M ${lx} ${wy}
    L ${cx} ${by}
    L ${rx} ${wy}
    L ${rx - 30} ${wy + 12}
    L ${rx - 40} ${wy + 34}
    L ${cx + 104} ${by - 10}
    L ${cx + 94} ${by + 26}
    L ${cx + 54} ${by + 6}
    L ${cx + 48} ${by + 54}
    L ${cx + 12} ${by + 22}
    L ${cx - 4} ${by + ROCK_EXTRA}
    L ${cx - 40} ${by + 24}
    L ${cx - 64} ${by + 50}
    L ${cx - 90} ${by + 8}
    L ${cx - 118} ${by + 26}
    L ${lx + 44} ${wy + 38}
    Z`;

  // tufos de grama e detalhes espalhados pela borda
  const tufts = [];
  const dots = [];
  const edges = [
    [cx, top, right, midY, 5],
    [right, midY, cx, bottom, 5],
    [cx, bottom, left, midY, 5],
    [left, midY, cx, top, 5],
  ];
  edges.forEach(([x1, y1, x2, y2, n], ei) => {
    for (let i = 1; i <= n; i += 1) {
      const f = i / (n + 1);
      const px = x1 + (x2 - x1) * f + (ei % 2 === 0 ? -10 : 10);
      const py = y1 + (y2 - y1) * f + (ei < 2 ? -10 : 10);
      if (i % 2 === 0) {
        tufts.push(`<path d="M ${px - 5} ${py} l 2 -7 l 2 6 l 3 -8 l 2 8 l 3 -5 l 1 6 Z" fill="${pal.accent}" opacity=".38"/>`);
      } else {
        dots.push(`<circle cx="${px}" cy="${py}" r="2.2" fill="${pal.accent}" opacity=".45"/>`);
      }
    }
  });

  const crystalGlow = `
    <g class="hang-crystal">
      <path d="M ${cx - 10} ${by + 4} L ${cx - 2} ${by + 34} L ${cx + 4} ${by + 6} Z" fill="${pal.glow}" opacity=".55"/>
      <path d="M ${cx + 20} ${by + 10} L ${cx + 28} ${by + 44} L ${cx + 34} ${by + 14} Z" fill="${pal.glow}" opacity=".35"/>
      <path d="M ${cx - 34} ${by + 14} L ${cx - 28} ${by + 40} L ${cx - 22} ${by + 16} Z" fill="${pal.glow}" opacity=".3"/>
      <circle cx="${cx - 2}" cy="${by + 30}" r="16" fill="${pal.glow}" opacity=".14"/>
    </g>`;

  const facets = `
    <path d="M ${left + 26} ${midY + d * 0.5} L ${cx - 70} ${bottom + 14} L ${cx - 86} ${by - 8} Z" fill="#ffffff" opacity=".05"/>
    <path d="M ${right - 26} ${midY + d * 0.5} L ${cx + 70} ${bottom + 14} L ${cx + 86} ${by - 8} Z" fill="#000000" opacity=".14"/>
    <path d="M ${cx - 64} ${by + 50} L ${cx - 4} ${by + ROCK_EXTRA} L ${cx - 8} ${by + 32} Z" fill="#ffffff" opacity=".05"/>
  `;

  const glowLine = `<path d="${topD}" fill="none" stroke="${pal.glow}" stroke-width="2.6" opacity=".8"/>
    <path d="M ${cx} ${top + 5} L ${right - 9} ${midY} L ${cx} ${bottom - 6} L ${left + 9} ${midY} Z" fill="none" stroke="#ffffff" stroke-width="1.1" opacity=".18"/>`;

  const floatRock = (x, y, s, delay, flip = 1) => `
    <g transform="translate(${x} ${y}) scale(${s * flip} ${s})">
      <g class="float-rock" style="animation-delay:${delay}s">
        <path d="M -16 2 L -6 -11 L 12 -9 L 20 3 L 9 13 L -7 12 Z" fill="${pal.rock}"/>
        <path d="M -6 -11 L 12 -9 L 20 3 L 2 1 Z" fill="${pal.rock2}" opacity=".7"/>
        <path d="M -9 9 l 3 -7 l 3 5 l 3 -6 l 2 8 Z" fill="${pal.glow}" opacity=".55"/>
      </g>
    </g>`;

  return `<svg class="island-platform" viewBox="0 0 ${lay.W} ${lay.H}" width="${lay.W}" height="${lay.H}" aria-hidden="true">
    <defs>
      <linearGradient id="${id}-grass" x1="0" y1="0" x2="0.9" y2="1">
        <stop offset="0" stop-color="${pal.grass}"/>
        <stop offset="1" stop-color="${pal.grass2}"/>
      </linearGradient>
      <linearGradient id="${id}-rock" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${pal.rock}"/>
        <stop offset="1" stop-color="${pal.rock2}"/>
      </linearGradient>
      <linearGradient id="${id}-rock2" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${pal.rock2}"/>
        <stop offset="1" stop-color="${pal.rock}"/>
      </linearGradient>
      <radialGradient id="${id}-soil" cx="42%" cy="30%" r="80%">
        <stop offset="0" stop-color="${pal.soil}"/>
        <stop offset="1" stop-color="${pal.soil2}"/>
      </radialGradient>
      <clipPath id="${id}-clip"><path d="${topD}"/></clipPath>
      <filter id="${id}-soft" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="9"/>
      </filter>
    </defs>

    <!-- pedras flutuantes ao redor -->
    ${floatRock(left + 24, midY + 30, 0.72, 0.2)}
    ${floatRock(right - 18, midY - 12, 0.58, 1.4, -1)}
    ${floatRock(cx + lay.gridW * 0.27, bottom + 96, 0.66, 0.7)}
    ${floatRock(cx - lay.gridW * 0.33, midY + 64, 0.46, 2.1, -1)}

    <!-- rocha inferior -->
    <ellipse cx="${cx}" cy="${by + 20}" rx="${halfW * 0.62}" ry="18" fill="${pal.glow}" opacity=".14" filter="url(#${id}-soft)"/>
    <path d="${rockD}" fill="url(#${id}-rock)"/>
    ${facets}
    ${crystalGlow}

    <!-- paredes laterais -->
    <path d="${wallL}" fill="url(#${id}-rock2)"/>
    <path d="${wallR}" fill="url(#${id}-rock)"/>
    <path d="M ${lipLeft + 16} ${wy} L ${cx} ${by} L ${cx} ${bottom + 22} L ${lipLeft + 16} ${midY + 14} Z" fill="#000" opacity=".16"/>

    <!-- borda de terra -->
    <path d="${lipD}" fill="${pal.grass2}"/>
    <path d="M ${cx} ${lipTop} L ${lipRight} ${midY} L ${cx} ${lipBottom} L ${lipLeft} ${midY} Z" fill="${pal.soil2}" opacity=".55"/>

    <!-- superfície -->
    <path d="${topD}" fill="url(#${id}-soil)"/>
    <path d="${topD}" fill="url(#${id}-grass)"/>
    <g clip-path="url(#${id}-clip)">
      <ellipse cx="${cx - halfW * 0.35}" cy="${midY - 20}" rx="${halfW * 0.6}" ry="${lay.gridH * 0.45}" fill="${pal.accent}" opacity=".14"/>
      <ellipse cx="${cx + halfW * 0.4}" cy="${midY + lay.gridH * 0.32}" rx="${halfW * 0.45}" ry="${lay.gridH * 0.32}" fill="${pal.glow}" opacity=".12"/>
      <ellipse cx="${cx}" cy="${midY - lay.gridH * 0.38}" rx="${halfW * 0.5}" ry="${lay.gridH * 0.2}" fill="#ffffff" opacity=".08"/>
      ${dots.join('')}
    </g>
    ${tufts.join('')}
    ${glowLine}

    <!-- vinhas/cristais pendentes -->
    <g class="island-vines" opacity=".85">
      <path d="M ${cx - 140} ${bottom + 14} q -10 26 -22 34 q 14 -4 20 -2" fill="none" stroke="${pal.glow}" stroke-width="3" stroke-linecap="round" opacity=".5"/>
      <path d="M ${cx + 120} ${bottom + 22} q 8 22 20 30" fill="none" stroke="${pal.glow}" stroke-width="3" stroke-linecap="round" opacity=".4"/>
      <circle cx="${cx - 162}" cy="${bottom + 48}" r="5" fill="${pal.glow}" opacity=".7" class="vine-orb"/>
      <circle cx="${cx + 140}" cy="${bottom + 52}" r="4" fill="${pal.glow}" opacity=".7" class="vine-orb"/>
    </g>
  </svg>`;
}

/* ------------------------- Slots de decoração --------------------------- */
function decorSlots(lay, count) {
  const hw = lay.halfW - 36;
  const vh = (lay.bottom - lay.top) / 2 - 28;
  const slots = [];
  for (let i = 0; i < count; i += 1) {
    const t = ((i + 0.5) / count) * 4;
    const side = Math.floor(t) % 4;
    const f = t - Math.floor(t);
    let x;
    let y;
    if (side === 0) { x = lay.cx + f * hw; y = lay.midY - vh + f * vh; }
    else if (side === 1) { x = lay.cx + (1 - f) * hw; y = lay.midY + f * vh; }
    else if (side === 2) { x = lay.cx - f * hw; y = lay.midY + (1 - f) * vh; }
    else { x = lay.cx - (1 - f) * hw; y = lay.midY - f * vh; }
    slots.push({ x, y });
  }
  return slots;
}

/* ---------------------------- Build do palco ---------------------------- */
export function buildStage(state, islandId, { prevCount = 0 } = {}) {
  const island = state.islands[islandId];
  const meta = ISLANDS[islandId];
  const pal = meta.palette;
  const grid = gridForEvolution(island.evolution);
  const lay = layoutFor(grid);
  const now = Date.now();
  const svgId = `isl-${islandId}`;

  // decorações
  const decor = island.decor || [];
  const slots = decorSlots(lay, decor.length);
  let decorBack = '';
  let decorFront = '';
  decor.forEach((id, i) => {
    const slot = slots[i];
    if (!slot) return;
    const html = `<div class="decor" style="left:${slot.x}px; top:${slot.y}px">${decorSprite(decorType(id), decorPalette(id), { size: 92 })}</div>`;
    if (slot.y < lay.midY + 10) decorBack += html;
    else decorFront += html;
  });

  // terrenos
  let plotsHtml = '';
  for (let i = 0; i < island.plots.length; i += 1) {
    const plot = island.plots[i];
    const r = Math.floor(i / grid);
    const c = i % grid;
    const { x, y } = plotXY(lay, r, c);
    const stage = plot ? plotStage(plot, now) : -1;
    const isNew = prevCount > 0 && i >= prevCount;
    const delay = isNew ? (i - prevCount) * 34 : 0;
    plotsHtml += `<button class="plot ${plot ? 'planted' : 'empty'} ${stage === 3 ? 'ready' : ''} ${plot?.watered && stage < 3 ? 'watered' : ''} ${isNew ? 'plot-new' : ''}"
      data-action="plot" data-plot="${i}" type="button"
      style="left:${x}px; top:${y}px; z-index:${10 + (r + c)}; --d:${delay}ms"
      aria-label="Terreno ${i + 1}${plot ? ` — ${CROPS[plot.cropId]?.name || ''}` : ' vazio'}">
      <span class="plot-rim"></span>
      <span class="plot-soil"></span>
      ${plot ? '' : `<span class="plot-plus">${icon('plus')}</span>`}
      ${plot?.watered && stage < 3 ? '<span class="plot-wet"></span>' : ''}
    </button>`;
  }

  // plantas
  let plantsHtml = '';
  for (let i = 0; i < island.plots.length; i += 1) {
    const plot = island.plots[i];
    if (!plot) continue;
    const crop = CROPS[plot.cropId];
    if (!crop) continue;
    const r = Math.floor(i / grid);
    const c = i % grid;
    const { x, y } = plotXY(lay, r, c);
    const stage = plotStage(plot, now);
    const ready = stage === 3;
    const badge = ready
      ? `${icon('basket')}<span>Colher</span>`
      : formatTimeShort(plotRemaining(plot, now));
    plantsHtml += `<div class="plant ${ready ? 'ready' : ''} ${stage === 0 ? 'seedling' : ''}"
      data-plot="${i}" data-stage="${stage}"
      style="left:${x}px; top:${y + 4}px; z-index:${20 + (r + c) * 3 + (c % 2)}; --pdelay:${((i * 37) % 11) * -0.45}s">
      <div class="plant-sprite stage-${stage}" data-crop="${crop.id}">${cropSprite(crop, stage)}</div>
      <div class="plant-badge ${ready ? 'is-ready' : ''}">${badge}</div>
      ${plot.watered && !ready ? '<span class="plant-drop"></span>' : ''}
    </div>`;
  }

  const html = `<div class="island-scale island-theme-${islandId}" data-island="${islandId}" data-w="${lay.W}" data-h="${lay.H}"
    style="width:${lay.W}px; height:${lay.H}px; --soil:${pal.soil}; --soil2:${pal.soil2}; --grass:${pal.grass}; --glow:${pal.glow}; --accent:${pal.accent}; --ambient:${pal.ambient}">
    <div class="island-aura" style="left:${lay.cx}px; top:${lay.midY}px; width:${Math.round(lay.W * 1.02)}px; height:${Math.round(lay.gridH + 250)}px; background: radial-gradient(ellipse at center, ${pal.glow}66 0%, ${pal.glow}22 40%, transparent 72%)"></div>
    ${platformSVG(lay, pal, svgId, islandId)}
    <div class="decor-layer back">${decorBack}</div>
    <div class="plot-layer">${plotsHtml}</div>
    <div class="plant-layer">${plantsHtml}</div>
    <div class="decor-layer front">${decorFront}</div>
    ${meta.decorFx && meta.decorFx !== 'none' ? `<div class="ambient-fx ambient-${meta.decorFx}" style="left:${lay.cx}px; top:${lay.midY}px"></div>` : ''}
  </div>`;

  return { html, W: lay.W, H: lay.H, lay };
}

/* Ajusta o palco para caber no contêiner */
export function fitStage(root) {
  const stages = root.querySelectorAll('.island-scale[data-w]');
  stages.forEach((el) => {
    const host = el.parentElement;
    if (!host) return;
    const W = Number(el.dataset.w);
    const H = Number(el.dataset.h);
    const cw = host.clientWidth;
    const ch = host.clientHeight;
    if (!cw || !ch) return;
    const scale = Math.min((cw - 6) / W, (ch - 6) / H);
    el.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(4)})`;
  });
}

/* ------------------------------ Renderer -------------------------------- */
let mountedHost = null;
let lastIsland = null;
let lastCount = 0;
let ro = null;
const readyNotified = new Set();

export function mountIsland(host) {
  mountedHost = host;
  if (ro) ro.disconnect();
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => fitStage(host));
    ro.observe(host);
  }
  window.addEventListener('resize', () => fitStage(host), { passive: true });
}

export function renderIsland(state, meta = {}) {
  if (!mountedHost) return;
  const islandId = state.activeIsland;
  const island = state.islands[islandId];
  if (!island) return;
  const events = meta.events || [];
  const evolved = events.find((e) => e.type === 'evolve' && e.islandId === islandId);
  const same = lastIsland === islandId;
  const prevCount = same ? lastCount : 0;
  const built = buildStage(state, islandId, { prevCount: evolved ? prevCount : 0 });
  mountedHost.innerHTML = built.html;
  fitStage(mountedHost);

  const stage = mountedHost.querySelector('.island-scale');
  if (stage && evolved) {
    stage.classList.add('evolving');
    setTimeout(() => { if (stage.isConnected) stage.classList.remove('evolving'); }, 2800);
  }
  lastIsland = islandId;
  lastCount = island.plots.length;
  tickIsland(state, { silent: meta.silent !== false });
}

export function tickIsland(state, { silent = false } = {}) {
  if (!mountedHost || !state) return;
  const islandId = state.activeIsland;
  const island = state.islands[islandId];
  if (!island) return;
  const now = Date.now();
  const plants = mountedHost.querySelectorAll('.plant');
  for (const el of plants) {
    const idx = Number(el.dataset.plot);
    const plot = island.plots[idx];
    if (!plot) continue;
    const crop = CROPS[plot.cropId];
    if (!crop) continue;
    const stage = plotStage(plot, now);
    const prevStage = Number(el.dataset.stage);
    const spriteEl = el.querySelector('.plant-sprite');
    const badgeEl = el.querySelector('.plant-badge');

    if (stage !== prevStage && spriteEl) {
      el.dataset.stage = stage;
      const ready = stage === 3;
      el.classList.toggle('ready', ready);
      el.classList.toggle('seedling', stage === 0);
      spriteEl.className = `plant-sprite stage-${stage}`;
      spriteEl.innerHTML = cropSprite(crop, stage);
      // animação de pulso na troca de estágio
      spriteEl.classList.remove('pop');
      void spriteEl.offsetWidth;
      spriteEl.classList.add('pop');
      const tile = mountedHost.querySelector(`.plot[data-plot="${idx}"]`);
      if (tile) tile.classList.toggle('ready', ready);
      if (ready) {
        // a chave inclui plantedAt: ao colher e replantar, a nova planta volta a tocar o sino
        const key = `${islandId}:${idx}:${plot.plantedAt || 0}`;
        if (silent) {
          readyNotified.add(key);
        } else if (!readyNotified.has(key)) {
          readyNotified.add(key);
          audio.play('ready');
          const r = el.getBoundingClientRect();
          fx.sparkle(r.left, r.top + 4, ['#ffe9a8', '#ffffff', crop.sprite.fruit], 10, 56);
        }
      }
    }

    if (badgeEl) {
      if (stage === 3) {
        if (!badgeEl.classList.contains('is-ready')) {
          badgeEl.classList.add('is-ready');
          badgeEl.innerHTML = `${icon('basket')}<span>Colher</span>`;
        }
      } else {
        if (badgeEl.classList.contains('is-ready')) badgeEl.classList.remove('is-ready');
        badgeEl.textContent = formatTimeShort(plotRemaining(plot, now));
      }
    }
  }
}

export function getIslandStageEl() {
  return mountedHost ? mountedHost.querySelector('.island-scale') : null;
}
