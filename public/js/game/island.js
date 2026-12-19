/* Renderizador isométrico da ilha: estação espacial de neon com o campo de
   cultivo central, terrenos em losango, plantas, decorações e animações. */

import { CROPS, ISLANDS, shapeForEvolution } from '../../../shared/config.js';
import { plotStage, plotRemaining } from '../../../shared/engine.js';
import {
  cropSprite, decorSprite, decorPalette, decorType,
} from './sprites.js';
import { audio } from '../core/audio.js';
import { fx } from './particles.js';
import { icon, formatTimeShort } from '../core/utils.js';

const TW = 96;
const TH = 48;
const DEPTH = 96;

/* --------------------------------- Layout --------------------------------- */
export function layoutFor(shape) {
  const rows = typeof shape === 'object' ? shape.rows : shape;
  const cols = typeof shape === 'object' ? shape.cols : shape;
  const gridW = ((rows + cols) * TW) / 2;
  const gridH = ((rows + cols) * TH) / 2;
  const marginX = 128;
  const topMargin = 270;
  const bottomMargin = 200;
  const W = gridW + marginX * 2;
  const top = topMargin;
  const plotY0 = top;
  const fieldCx = W / 2;
  const cx = fieldCx - ((cols - rows) * TW) / 4;
  const midY = top + gridH / 2;
  const bottom = top + gridH;
  const H = bottom + bottomMargin;
  const hullHalfW = gridW / 2 + 112;
  const hullHalfH = gridH / 2 + 78;
  const hullTop = midY - hullHalfH;
  const hullBottom = midY + hullHalfH;
  const padHalfW = gridW / 2 + 30;
  const padHalfH = gridH / 2 + 24;
  const padTop = midY - padHalfH;
  const padBottom = midY + padHalfH;
  const padLeft = fieldCx - padHalfW;
  const padRight = fieldCx + padHalfW;
  return {
    rows, cols, gridW, gridH, W, H, TW, TH, cx, fieldCx, top, plotY0, midY,
    bottom, hullHalfW, hullHalfH, hullTop, hullBottom,
    hullLeft: fieldCx - hullHalfW, hullRight: fieldCx + hullHalfW,
    padHalfW, padHalfH, padTop, padBottom, padLeft, padRight,
    halfW: hullHalfW, depth: DEPTH,
    fieldTop: top, fieldBottom: bottom, fieldMidY: midY,
  };
}

function plotXY(lay, r, c) {
  return {
    x: lay.cx + ((c - r) * TW) / 2,
    y: lay.plotY0 + (r + c + 1) * (TH / 2),
  };
}

const lerpPt = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const ptStr = (p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;

/* ---------------------- Estruturas SVG da estação ------------------------- */
function pylonSVG(x, y, pal, s = 1, delay = 0) {
  return `<g transform="translate(${x} ${y}) scale(${s})">
    <path d="M -13 7 L -8 -24 L 8 -24 L 13 7 Z" fill="${pal.rock2}" stroke="${pal.glow}" stroke-width="1.3" stroke-opacity=".55"/>
    <rect x="-4.5" y="-37" width="9" height="14" rx="3" fill="${pal.rock}"/>
    <circle cx="0" cy="-39" r="3.8" fill="${pal.glow}" class="blink" style="animation-delay:${delay}s"/>
    <circle cx="0" cy="-39" r="10" fill="${pal.glow}" opacity=".16" class="dome-glow" style="animation-delay:${delay}s"/>
    <path d="M -13 7 L 13 7" stroke="${pal.glow}" stroke-width="1.6" opacity=".6"/>
  </g>`;
}

function floatRockSVG(x, y, s, delay, pal, flip = 1) {
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(s * flip).toFixed(2)} ${s})">
    <g class="float-rock" style="animation-delay:${delay}s">
      <path d="M -18 2 L -7 -12 L 13 -10 L 22 3 L 10 14 L -8 13 Z" fill="${pal.rock2}"/>
      <path d="M -7 -12 L 13 -10 L 22 3 L 2 1 Z" fill="${pal.rock}" opacity=".8"/>
      <path d="M -10 10 l 3 -7 l 3 5 l 3 -6 l 2 8 Z" fill="${pal.glow}" opacity=".55"/>
      <circle cx="6" cy="-4" r="1.5" fill="${pal.accent}" class="blink" style="animation-delay:${delay}s"/>
    </g>
  </g>`;
}

function towerSVG(lay, pal, id) {
  const x = lay.fieldCx;
  const y = lay.hullTop;
  const beamY = -y;
  const beamH = Math.max(10, y - 108);
  return `<g transform="translate(${x} ${y})">
    <ellipse cx="0" cy="10" rx="78" ry="18" fill="${pal.glow}" opacity=".1" class="dome-glow"/>
    <path d="M -72 20 L -46 -10 L 46 -10 L 72 20 Z" fill="url(#${id}-hull2)" stroke="${pal.glow}" stroke-opacity=".45" stroke-width="1.4"/>
    <path d="M -56 8 L -36 -10 M 56 8 L 36 -10" stroke="${pal.glow}" stroke-width="1.2" opacity=".45"/>
    <path d="M -36 -10 L -28 -94 L 28 -94 L 36 -10 Z" fill="url(#${id}-hull)" stroke="${pal.glow}" stroke-opacity=".35" stroke-width="1.4"/>
    <path d="M -28 -94 L -20 -100 L 20 -100 L 28 -94 Z" fill="${pal.rock}"/>
    <path d="M -31 -18 L -25 -88" stroke="${pal.glow}" stroke-width="2.2" opacity=".75" class="neon-line"/>
    <path d="M 31 -18 L 25 -88" stroke="${pal.glow}" stroke-width="2.2" opacity=".75" class="neon-line" style="animation-delay:-1.5s"/>
    <path d="M -22 -30 L 22 -30 M -24 -48 L 24 -48 M -26 -66 L 26 -66" stroke="#fff" stroke-width="1" opacity=".055"/>

    <circle cx="0" cy="-56" r="28" fill="${pal.glow}" opacity=".15" class="core-pulse"/>
    <circle cx="0" cy="-56" r="21" fill="#0b0918" stroke="${pal.glow}" stroke-width="1.6" opacity=".95"/>
    <circle cx="0" cy="-56" r="26" fill="none" stroke="${pal.accent}" stroke-width="1" stroke-dasharray="5 7" opacity=".6" class="holo-ring"/>
    <g transform="translate(0 -56)">
      <g class="core-pulse">
        <circle cx="-8" cy="-5.5" r="7" fill="${pal.grass}"/>
        <circle cx="8" cy="-5.5" r="7" fill="${pal.grass}"/>
        <circle cx="-8" cy="7.5" r="7" fill="${pal.grass}"/>
        <circle cx="8" cy="7.5" r="7" fill="${pal.grass}"/>
        <circle cx="0" cy="1" r="5.2" fill="${pal.grass2}"/>
        <path d="M 0 9 C 0 15 -4 18 -8 19 C -3 19 0 16 0 13 C 0 16 3 19 8 19 C 4 18 0 15 0 9 Z" fill="${pal.grass}" opacity=".9"/>
      </g>
    </g>

    <rect x="-42" y="-108" width="84" height="12" rx="6" fill="${pal.rock}" stroke="${pal.glow}" stroke-opacity=".5" stroke-width="1.2"/>
    <rect x="-24" y="-120" width="48" height="12" rx="5" fill="${pal.rock2}" stroke="${pal.glow}" stroke-opacity=".35" stroke-width="1"/>
    <path d="M -32 -108 L -40 -150" stroke="${pal.accent}" stroke-width="2" opacity=".65"/>
    <path d="M 32 -108 L 40 -150" stroke="${pal.accent}" stroke-width="2" opacity=".65"/>
    <circle cx="-40" cy="-152" r="3.2" fill="${pal.glow}" class="blink"/>
    <circle cx="40" cy="-152" r="3.2" fill="${pal.glow}" class="blink" style="animation-delay:-1.1s"/>
    <path d="M 0 -120 L 0 -160" stroke="${pal.glow}" stroke-width="2" opacity=".8"/>
    <circle cx="0" cy="-162" r="3.6" fill="${pal.accent}" class="blink" style="animation-delay:-.5s"/>

    <rect x="-18" y="${beamY}" width="36" height="${beamH.toFixed(1)}" fill="url(#${id}-beam)" class="core-beam"/>
    <rect x="-5" y="${beamY}" width="10" height="${beamH.toFixed(1)}" fill="${pal.accent}" opacity=".35" class="core-beam"/>
  </g>`;
}

function domeSVG(x, y, pal, id) {
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
    <ellipse cx="0" cy="12" rx="46" ry="12" fill="#05040e" opacity=".7"/>
    <path d="M -40 10 A 40 40 0 0 1 40 10 Z" fill="url(#${id}-dome)" stroke="${pal.glow}" stroke-width="2"/>
    <path d="M -28 10 A 28 28 0 0 1 28 10" fill="none" stroke="#fff" stroke-width="1" opacity=".22"/>
    <ellipse cx="-15" cy="-12" rx="7" ry="14" fill="#fff" opacity=".16" transform="rotate(-28 -15 -12)"/>
    <g transform="translate(0 10)">
      <path d="M 0 0 C 0 -14 -10 -20 -17 -29 C -6 -28 0 -19 0 -9 Z" fill="${pal.grass}"/>
      <path d="M 0 0 C 0 -14 10 -20 17 -29 C 6 -28 0 -19 0 -9 Z" fill="${pal.grass}" opacity=".72"/>
      <path d="M 0 -4 L 0 -23" stroke="${pal.glow}" stroke-width="2" opacity=".85"/>
    </g>
    <ellipse cx="0" cy="10" rx="45" ry="11" fill="${pal.glow}" opacity=".12" class="dome-glow"/>
    <ellipse cx="0" cy="12" rx="44" ry="9" fill="${pal.rock2}" stroke="${pal.glow}" stroke-width="1.4"/>
    <ellipse cx="0" cy="12" rx="26" ry="5" fill="none" stroke="${pal.glow}" stroke-width="1" opacity=".45"/>
    <circle cx="-30" cy="12" r="2.2" fill="${pal.accent}" class="blink"/>
    <circle cx="30" cy="12" r="2.2" fill="${pal.accent}" class="blink" style="animation-delay:-.8s"/>
  </g>`;
}

function dishSVG(x, y, pal, id) {
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
    <ellipse cx="0" cy="12" rx="26" ry="7" fill="#05040e" opacity=".65"/>
    <path d="M -16 12 L 0 -8 L 16 12 Z" fill="${pal.rock2}" stroke="${pal.glow}" stroke-opacity=".35" stroke-width="1"/>
    <rect x="-4" y="-34" width="8" height="44" rx="3" fill="${pal.rock}" stroke="${pal.glow}" stroke-opacity=".4"/>
    <circle cx="0" cy="-34" r="5" fill="${pal.rock2}" stroke="${pal.glow}" stroke-width="1.2"/>
    <g transform="translate(0 -38)">
      <g class="radar-spin">
        <g transform="rotate(36)">
          <ellipse cx="0" cy="0" rx="25" ry="14" fill="url(#${id}-hull)" stroke="${pal.glow}" stroke-width="2.2"/>
          <ellipse cx="0" cy="0" rx="17" ry="8" fill="${pal.glow}" opacity=".3"/>
          <path d="M -18 -1 A 18 9 0 0 1 18 -1" fill="none" stroke="${pal.accent}" stroke-width="1.6" opacity=".75"/>
          <path d="M 0 -2 L 0 -22" stroke="${pal.glow}" stroke-width="2.2" stroke-linecap="round"/>
          <circle cx="0" cy="-23" r="3.6" fill="${pal.accent}" class="blink"/>
          <circle cx="0" cy="0" r="2.6" fill="${pal.accent}"/>
        </g>
      </g>
    </g>
    <circle cx="0" cy="-38" r="34" fill="none" stroke="${pal.glow}" stroke-width="1.5" opacity=".4" class="signal-ring"/>
    <circle cx="0" cy="-38" r="22" fill="${pal.glow}" opacity=".12" class="dome-glow"/>
    <circle cx="-12" cy="12" r="2" fill="${pal.accent}" class="blink"/>
  </g>`;
}

function stallSVG(x, y, pal) {
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
    <ellipse cx="0" cy="12" rx="40" ry="10" fill="#05040e" opacity=".65"/>
    <circle cx="0" cy="-4" r="32" fill="${pal.glow}" opacity=".08" class="dome-glow"/>
    <path d="M -34 10 L -30 -22 L 30 -22 L 34 10 Z" fill="${pal.rock}" stroke="${pal.glow}" stroke-opacity=".45" stroke-width="1.2"/>
    <rect x="-23" y="-10" width="46" height="18" rx="3" fill="#0d0a1e" stroke="${pal.glow}" stroke-opacity=".3"/>
    <rect x="-18" y="-13" width="36" height="10" rx="2" fill="${pal.glow}" opacity=".28" class="neon-line"/>
    <circle cx="-12" cy="-1" r="3.2" fill="#ffd166"/>
    <circle cx="0" cy="-2" r="3.6" fill="#ff8ad8"/>
    <circle cx="12" cy="-1" r="3.2" fill="#7cf2b0"/>
    <path d="M -40 -20 L -30 -44 L -18 -44 L -22 -20 Z" fill="#ff5b78"/>
    <path d="M -22 -20 L -18 -44 L -6 -44 L -8 -20 Z" fill="#fff3e6"/>
    <path d="M -8 -20 L -6 -44 L 6 -44 L 8 -20 Z" fill="#ff5b78"/>
    <path d="M 8 -20 L 6 -44 L 18 -44 L 22 -20 Z" fill="#fff3e6"/>
    <path d="M 22 -20 L 18 -44 L 30 -44 L 40 -20 Z" fill="#ff5b78"/>
    <path d="M -40 -20 Q -35 -14 -30 -20 Q -25 -14 -20 -20 Q -15 -14 -10 -20 Q -5 -14 0 -20 Q 5 -14 10 -20 Q 15 -14 20 -20 Q 25 -14 30 -20 Q 35 -14 40 -20" fill="none" stroke="${pal.glow}" stroke-width="1.6" opacity=".75"/>
    <path d="M -40 -20 L 40 -20" stroke="${pal.accent}" stroke-width="2" opacity=".6"/>
  </g>`;
}

function chestSVG(x, y, pal) {
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
    <ellipse cx="0" cy="12" rx="36" ry="9" fill="#05040e" opacity=".65"/>
    <path d="M -30 10 L -26 -18 L 26 -18 L 30 10 Z" fill="#6b4413" stroke="#ffd166" stroke-width="1.5"/>
    <path d="M -26 -18 Q 0 -36 26 -18 Z" fill="#ffd166" stroke="#fff0b8" stroke-width="1.2"/>
    <rect x="-5" y="-20" width="10" height="14" rx="2" fill="#fff0b8"/>
    <circle cx="0" cy="-13" r="2.6" fill="#6b4413"/>
    <path d="M -30 2 L 30 2" stroke="#ffd166" stroke-width="2" opacity=".7"/>
    <circle cx="0" cy="-6" r="36" fill="#ffd166" opacity=".1" class="dome-glow"/>
    <circle cx="22" cy="-26" r="2" fill="#fff" class="blink"/>
    <circle cx="-24" cy="-30" r="1.5" fill="#fff0b8" class="blink" style="animation-delay:-.9s"/>
  </g>`;
}

function crystalSVG(x, y, pal) {
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
    <ellipse cx="0" cy="8" rx="32" ry="8" fill="#05040e" opacity=".6"/>
    <path d="M -24 8 L -18 -18 L -8 8 Z" fill="${pal.glow}" opacity=".9"/>
    <path d="M -6 8 L 2 -34 L 14 8 Z" fill="${pal.accent}"/>
    <path d="M 8 8 L 18 -16 L 26 8 Z" fill="${pal.glow}" opacity=".85"/>
    <path d="M 2 -34 L 8 -12 L 2 8 Z" fill="#fff" opacity=".3"/>
    <circle cx="2" cy="-10" r="28" fill="${pal.glow}" opacity=".12" class="dome-glow"/>
    <circle cx="2" cy="-34" r="2" fill="#fff" class="blink"/>
  </g>`;
}

function engineSVG(x, y, rot, pal, id) {
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot})">
    <circle cx="0" cy="0" r="50" fill="${pal.glow}" opacity=".08" class="dome-glow"/>
    <ellipse cx="0" cy="0" rx="40" ry="25" fill="url(#${id}-hull2)" stroke="${pal.glow}" stroke-width="2"/>
    <ellipse cx="0" cy="0" rx="30" ry="18" fill="#0a0816" stroke="${pal.glow}" stroke-opacity=".35"/>
    <ellipse cx="0" cy="2" rx="20" ry="12" fill="${pal.glow}" opacity=".85" class="thruster-core"/>
    <ellipse cx="0" cy="14" rx="17" ry="38" fill="url(#${id}-flame)" class="thruster-flame"/>
    <ellipse cx="0" cy="18" rx="8" ry="26" fill="${pal.accent}" opacity=".75" class="thruster-flame2"/>
    <path d="M -30 -12 L -42 -2 L -30 8" fill="none" stroke="${pal.glow}" stroke-width="2" opacity=".5"/>
    <path d="M 30 -12 L 42 -2 L 30 8" fill="none" stroke="${pal.glow}" stroke-width="2" opacity=".5"/>
  </g>`;
}

/* Cone de luz dos propulsores — o feixe triangular que aparece na referência. */
function thrusterBeamSVG(x, y, pal, id, { s = 1, delay = 0 } = {}) {
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s})">
    <ellipse cx="0" cy="0" rx="15" ry="5.5" fill="${pal.rock2}" stroke="${pal.glow}" stroke-width="1.2" stroke-opacity=".55"/>
    <ellipse cx="0" cy="1" rx="8" ry="3" fill="${pal.glow}" class="thruster-core" style="animation-delay:${delay}s"/>
    <path d="M -7 2 L 7 2 L 24 88 L -24 88 Z" fill="url(#${id}-cone)" class="thruster-cone" style="animation-delay:${delay}s"/>
    <path d="M -3 2 L 3 2 L 9 62 L -9 62 Z" fill="url(#${id}-cone2)" class="thruster-cone2" style="animation-delay:${delay}s"/>
    <g class="thruster-motes">
      <circle cx="-9" cy="24" r="2" fill="${pal.accent}"/>
      <circle cx="7" cy="42" r="1.4" fill="${pal.glow}"/>
      <circle cx="-3" cy="60" r="1.1" fill="${pal.accent}"/>
    </g>
  </g>`;
}

function portalSVG(lay, pal, id) {
  const x = lay.fieldCx;
  const y = lay.hullBottom + 18;
  return `<g transform="translate(${x} ${y})">
    <ellipse cx="0" cy="20" rx="62" ry="18" fill="${pal.glow}" opacity=".12" class="dome-glow"/>
    <path d="M -46 16 L -32 -26 L 32 -26 L 46 16 Z" fill="${pal.rock2}" stroke="${pal.glow}" stroke-width="1.6" stroke-opacity=".6"/>
    <rect x="-20" y="-24" width="40" height="38" rx="6" fill="url(#${id}-portal)" stroke="${pal.accent}" stroke-width="1.4" stroke-opacity=".8"/>
    <path d="M -13 -14 H 13 M -14 -4 H 14 M -15 6 H 15" stroke="#fff" stroke-width="1.4" opacity=".32"/>
    <path d="M -24 22 H 24 M -18 30 H 18 M -10 38 H 10" stroke="${pal.glow}" stroke-width="2.6" opacity=".6" stroke-linecap="round" class="neon-line"/>
    <circle cx="0" cy="-8" r="28" fill="${pal.glow}" opacity=".14" class="dome-glow"/>
    <circle cx="0" cy="-6" r="27" fill="none" stroke="${pal.accent}" stroke-width="2.2" opacity=".55" class="portal-ring"/>
    <circle cx="0" cy="-6" r="27" fill="none" stroke="${pal.glow}" stroke-width="1.4" opacity=".45" class="portal-ring" style="animation-delay:-1.1s"/>
    <circle cx="-32" cy="14" r="2.2" fill="${pal.accent}" class="blink"/>
    <circle cx="32" cy="14" r="2.2" fill="${pal.accent}" class="blink" style="animation-delay:-.9s"/>
  </g>`;
}

/* --------------------------- Plataforma SVG ------------------------------- */
function previewTiles(lay, pal) {
  let out = '';
  for (let r = 0; r < lay.rows; r += 1) {
    for (let c = 0; c < lay.cols; c += 1) {
      const { x, y } = plotXY(lay, r, c);
      const d = `M 0 -22 L 46 0 L 0 22 L -46 0 Z`;
      const inner = `M 0 -19 L 41 0 L 0 19 L -41 0 Z`;
      out += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
        <path d="${d}" fill="${pal.glow}" opacity=".8"/>
        <path d="${inner}" fill="${pal.soil}"/>
        <path d="${inner}" fill="none" stroke="#fff" stroke-opacity=".16"/>
        <path d="M 0 -9 V 9 M -9 0 H 9" stroke="${pal.accent}" stroke-width="3" stroke-linecap="round" opacity=".7"/>
      </g>`;
    }
  }
  return `<g class="preview-tiles">${out}</g>`;
}

function stationMarkup(lay, pal, id, { preview = false } = {}) {
  const {
    W, H, fieldCx, midY, hullHalfW, hullHalfH, hullTop, hullBottom,
    padTop, padBottom, padLeft, padRight, depth,
  } = lay;
  const left = fieldCx - hullHalfW;
  const right = fieldCx + hullHalfW;

  // Nave animada (imagem) como base da ilha no jogo principal.
  // Os terrenos clicáveis continuam por cima, alinhados ao centro da nave.
  if (!preview) {
    const imgW = lay.gridW / 0.7;
    const imgH = imgW * (509 / 480);
    const imgX = fieldCx - imgW / 2;
    const imgY = midY - imgH * 0.46;
    return `
      <ellipse cx="${fieldCx}" cy="${(midY + lay.gridH / 2 + 120).toFixed(1)}" rx="${(lay.gridW * 0.42).toFixed(1)}" ry="30" fill="${pal.glow}" opacity=".14" class="dome-glow"/>
      <image href="/assets/nave-space-farm-animada.webp?v=3" x="${imgX.toFixed(1)}" y="${imgY.toFixed(1)}" width="${imgW.toFixed(1)}" height="${imgH.toFixed(1)}" preserveAspectRatio="xMidYMid meet" style="pointer-events:none"/>
      ${floatRockSVG(left + 30, hullTop + 60, 0.65, 0.2, pal)}
      ${floatRockSVG(right - 30, hullTop + 70, 0.55, 1.3, pal, -1)}
      ${floatRockSVG(left - 2, midY + 70, 0.5, 0.7, pal)}
      ${floatRockSVG(right + 2, midY + 60, 0.6, 2.0, pal, -1)}`;
  }
  const by = hullBottom + depth;
  const wy = midY + depth * 0.78;
  const lx = left + 24;
  const rx = right - 24;

  const topD = `M ${fieldCx} ${hullTop} L ${right} ${midY} L ${fieldCx} ${hullBottom} L ${left} ${midY} Z`;
  const lipD = `M ${fieldCx} ${hullTop - 10} L ${right + 10} ${midY} L ${fieldCx} ${hullBottom + 10} L ${left - 10} ${midY} Z`;
  const innerD = `M ${fieldCx} ${hullTop + 12} L ${right - 16} ${midY} L ${fieldCx} ${hullBottom - 12} L ${left + 16} ${midY} Z`;
  const keelY = hullBottom + depth * 0.55;
  const underD = `M ${left} ${midY} L ${fieldCx} ${hullBottom} L ${right} ${midY}
    L ${rx} ${wy}
    L ${fieldCx + 90} ${keelY.toFixed(1)}
    L ${fieldCx + 34} ${by + 26}
    L ${fieldCx} ${by + 64}
    L ${fieldCx - 34} ${by + 26}
    L ${fieldCx - 90} ${keelY.toFixed(1)}
    L ${lx} ${wy} Z`;
  const leftWall = `M ${left} ${midY} L ${fieldCx} ${hullBottom} L ${fieldCx} ${keelY.toFixed(1)} L ${lx} ${wy} Z`;
  const rightWall = `M ${right} ${midY} L ${fieldCx} ${hullBottom} L ${fieldCx} ${keelY.toFixed(1)} L ${rx} ${wy} Z`;
  const padD = `M ${fieldCx} ${padTop} L ${padRight} ${midY} L ${fieldCx} ${padBottom} L ${padLeft} ${midY} Z`;
  const padLipD = `M ${fieldCx} ${padTop - 7} L ${padRight + 7} ${midY} L ${fieldCx} ${padBottom + 7} L ${padLeft - 7} ${midY} Z`;

  const A = { x: fieldCx, y: hullTop };
  const B = { x: right, y: midY };
  const C = { x: fieldCx, y: hullBottom };
  const D = { x: left, y: midY };
  const center = { x: fieldCx, y: midY };
  const toward = (p, dist) => {
    const vx = center.x - p.x;
    const vy = center.y - p.y;
    const len = Math.hypot(vx, vy) || 1;
    return { x: p.x + (vx / len) * dist, y: p.y + (vy / len) * dist };
  };

  // painéis do convés
  const seams = [];
  for (let i = 1; i <= 5; i += 1) {
    const t = i / 6;
    const s1 = lerpPt(A, D, t);
    const s2 = lerpPt(B, C, t);
    const s3 = lerpPt(A, B, t);
    const s4 = lerpPt(D, C, t);
    seams.push(`<path d="M ${ptStr(s1)} L ${ptStr(s2)}" stroke="#fff" stroke-width="1" opacity=".045"/>`);
    seams.push(`<path d="M ${ptStr(s3)} L ${ptStr(s4)}" stroke="#fff" stroke-width="1" opacity=".045"/>`);
  }

  // tiras de neon nas bordas
  const edgeStrips = [];
  [[A, B], [B, C], [C, D], [D, A]].forEach(([p, q], i) => {
    [[0.1, 0.2], [0.8, 0.9]].forEach(([t0, t1], j) => {
      const a = toward(lerpPt(p, q, t0), 7);
      const b = toward(lerpPt(p, q, t1), 7);
      edgeStrips.push(`<path d="M ${ptStr(a)} L ${ptStr(b)}" stroke="${pal.glow}" stroke-width="4" stroke-linecap="round" opacity=".55" class="neon-line" style="animation-delay:${(i * 0.55 + j * 0.8).toFixed(2)}s"/>`);
    });
  });

  // luzes que percorrem o contorno do convés
  const hullSweeps = `<path d="${topD}" pathLength="100" fill="none" stroke="${pal.accent}" stroke-width="3.2" stroke-linecap="round" class="hull-sweep"/>
    <path d="${topD}" pathLength="100" fill="none" stroke="${pal.glow}" stroke-width="2.2" stroke-linecap="round" class="hull-sweep" style="animation-delay:-3.6s"/>`;

  // janelas nas paredes laterais
  const wallDots = [];
  [0.14, 0.3, 0.46, 0.62, 0.78].forEach((t) => {
    [0.34, 0.66].forEach((s) => {
      const pL = lerpPt(lerpPt({ x: left, y: midY }, C, t), lerpPt({ x: lx, y: wy }, { x: fieldCx, y: keelY }, t), s);
      const pR = lerpPt(lerpPt({ x: right, y: midY }, C, t), lerpPt({ x: rx, y: wy }, { x: fieldCx, y: keelY }, t), s);
      const glowDot = s < 0.5;
      const r = glowDot ? 2.2 : 1.6;
      const fill = glowDot ? pal.glow : pal.accent;
      const op = glowDot ? 0.75 : 0.45;
      wallDots.push(`<circle cx="${pL.x.toFixed(1)}" cy="${pL.y.toFixed(1)}" r="${r}" fill="${fill}" opacity="${op}"/>`);
      wallDots.push(`<circle cx="${pR.x.toFixed(1)}" cy="${pR.y.toFixed(1)}" r="${r}" fill="${fill}" opacity="${op}"/>`);
    });
  });

  const keel = `<path d="M ${fieldCx} ${hullBottom} L ${fieldCx} ${by + 64}" stroke="#fff" stroke-width="1" opacity=".06"/>
    <path d="M ${fieldCx - 90} ${keelY.toFixed(1)} L ${fieldCx} ${by + 64} L ${fieldCx + 90} ${keelY.toFixed(1)}" fill="none" stroke="${pal.glow}" stroke-width="2" opacity=".35"/>
    <path d="M ${lx + 10} ${(wy + 8).toFixed(1)} L ${fieldCx} ${by + 40} L ${rx - 10} ${(wy + 8).toFixed(1)}" fill="none" stroke="${pal.glow}" stroke-width="2.4" opacity=".5" class="neon-line"/>`;

  const padLights = [[fieldCx, padTop], [padRight, midY], [fieldCx, padBottom], [padLeft, midY]]
    .map(([x, y], i) => `<g transform="translate(${x} ${y})">
      <circle r="9" fill="${pal.glow}" opacity=".18" class="dome-glow" style="animation-delay:${(i * 0.3).toFixed(1)}s"/>
      <circle r="3" fill="${pal.accent}" class="blink" style="animation-delay:${(i * 0.4).toFixed(1)}s"/>
    </g>`).join('');

  const glassBack = `<path d="M ${fieldCx} ${padTop} L ${padLeft} ${midY} L ${padLeft} ${midY + 12} L ${fieldCx} ${padTop + 12} Z" fill="url(#${id}-glass)" stroke="${pal.glow}" stroke-width="1" stroke-opacity=".4"/>
    <path d="M ${fieldCx} ${padTop} L ${padRight} ${midY} L ${padRight} ${midY + 12} L ${fieldCx} ${padTop + 12} Z" fill="url(#${id}-glass)" stroke="${pal.glow}" stroke-width="1" stroke-opacity=".4"/>`;

  // posições das estruturas ao redor do campo
  const domeX = fieldCx - hullHalfW * 0.5;
  const domeY = midY - hullHalfH * 0.5;
  const dishX = fieldCx + hullHalfW * 0.5;
  const dishY = midY - hullHalfH * 0.5;
  const stallX = fieldCx - hullHalfW * 0.5;
  const stallY = midY + hullHalfH * 0.5;
  const chestX = fieldCx + hullHalfW * 0.5;
  const chestY = midY + hullHalfH * 0.5;
  const crystX = fieldCx + hullHalfW * 0.78;
  const crystY = midY + hullHalfH * 0.22;
  const engLx = fieldCx - hullHalfW * 0.72;
  const engLy = midY + hullHalfH * 0.66;
  const engRx = fieldCx + hullHalfW * 0.72;
  const engRy = midY + hullHalfH * 0.66;

  const sparklePts = [
    [0.08, 0.18, 1.6, 0.2], [0.16, 0.07, 1.2, 1.1], [0.3, 0.04, 1.4, 0.6], [0.7, 0.05, 1.3, 1.6],
    [0.84, 0.07, 1.5, 0.4], [0.93, 0.2, 1.2, 1.3], [0.94, 0.58, 1.5, 0.9], [0.86, 0.88, 1.3, 1.8],
    [0.08, 0.6, 1.4, 0.7], [0.14, 0.9, 1.2, 1.5], [0.5, 0.03, 1.2, 2.1],
  ].map(([fx, fy, r, delay]) => `<circle cx="${(W * fx).toFixed(1)}" cy="${(H * fy).toFixed(1)}" r="${r}" fill="${pal.accent}" opacity=".7" style="animation-delay:${delay}s"/>`).join('');

  return `
    <defs>
      <linearGradient id="${id}-hull" x1="0" y1="0" x2="0.65" y2="1">
        <stop offset="0" stop-color="${pal.rock}"/>
        <stop offset="0.55" stop-color="${pal.rock2}"/>
        <stop offset="1" stop-color="#0b0918"/>
      </linearGradient>
      <linearGradient id="${id}-hull2" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${pal.rock2}"/>
        <stop offset="1" stop-color="#070511"/>
      </linearGradient>
      <radialGradient id="${id}-pad" cx="48%" cy="36%" r="78%">
        <stop offset="0" stop-color="#2c2658"/>
        <stop offset="0.55" stop-color="#17132f"/>
        <stop offset="1" stop-color="#0b091c"/>
      </radialGradient>
      <linearGradient id="${id}-glass" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${pal.glow}" stop-opacity=".26"/>
        <stop offset="1" stop-color="${pal.glow}" stop-opacity=".03"/>
      </linearGradient>
      <linearGradient id="${id}-beam" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${pal.glow}" stop-opacity="0"/>
        <stop offset="0.7" stop-color="${pal.glow}" stop-opacity=".3"/>
        <stop offset="1" stop-color="${pal.accent}" stop-opacity=".12"/>
      </linearGradient>
      <linearGradient id="${id}-dome" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${pal.glow}" stop-opacity=".5"/>
        <stop offset="1" stop-color="${pal.glow}" stop-opacity=".07"/>
      </linearGradient>
      <radialGradient id="${id}-flame" cx="50%" cy="26%" r="76%">
        <stop offset="0" stop-color="${pal.accent}"/>
        <stop offset="0.45" stop-color="${pal.glow}" stop-opacity=".82"/>
        <stop offset="1" stop-color="${pal.glow}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="${id}-cone" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${pal.accent}" stop-opacity=".62"/>
        <stop offset="0.38" stop-color="${pal.glow}" stop-opacity=".34"/>
        <stop offset="1" stop-color="${pal.glow}" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="${id}-cone2" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffffff" stop-opacity=".8"/>
        <stop offset="0.32" stop-color="${pal.accent}" stop-opacity=".6"/>
        <stop offset="1" stop-color="${pal.glow}" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="${id}-portal" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${pal.accent}"/>
        <stop offset="1" stop-color="${pal.glow}" stop-opacity=".35"/>
      </linearGradient>
      <clipPath id="${id}-clip"><path d="${topD}"/></clipPath>
    </defs>

    <!-- detritos flutuantes ao fundo -->
    ${floatRockSVG(left + 46, hullTop + 44, 0.72, 0.2, pal)}
    ${floatRockSVG(right - 46, hullTop + 54, 0.6, 1.3, pal, -1)}

    <!-- brilho sob o casco -->
    <ellipse cx="${fieldCx}" cy="${(by + 14).toFixed(1)}" rx="${(hullHalfW * 0.62).toFixed(1)}" ry="28" fill="${pal.glow}" opacity=".13" class="dome-glow"/>

    <!-- casco inferior -->
    <path d="${underD}" fill="url(#${id}-hull2)"/>
    <path d="M ${left} ${midY} L ${fieldCx} ${by + 64} L ${lx} ${wy} Z" fill="#000" opacity=".18"/>
    <path d="M ${right} ${midY} L ${fieldCx} ${by + 64} L ${rx} ${wy} Z" fill="#fff" opacity=".03"/>
    ${keel}
    <path d="${leftWall}" fill="url(#${id}-hull2)" opacity=".85"/>
    <path d="${rightWall}" fill="url(#${id}-hull2)" opacity=".85"/>
    ${wallDots.join('')}

    <!-- borda e convés superior -->
    <path d="${lipD}" fill="${pal.rock2}"/>
    <path d="${topD}" fill="url(#${id}-hull)"/>
    <g clip-path="url(#${id}-clip)">
      <ellipse cx="${(fieldCx - hullHalfW * 0.42).toFixed(1)}" cy="${(midY - hullHalfH * 0.25).toFixed(1)}" rx="${(hullHalfW * 0.55).toFixed(1)}" ry="${(hullHalfH * 0.45).toFixed(1)}" fill="${pal.glow}" opacity=".07"/>
      <ellipse cx="${(fieldCx + hullHalfW * 0.45).toFixed(1)}" cy="${(midY + hullHalfH * 0.22).toFixed(1)}" rx="${(hullHalfW * 0.5).toFixed(1)}" ry="${(hullHalfH * 0.4).toFixed(1)}" fill="${pal.glow}" opacity=".05"/>
      ${seams.join('')}
      ${edgeStrips.join('')}
      ${hullSweeps}
    </g>
    <path d="${innerD}" fill="none" stroke="${pal.accent}" stroke-width="1.1" opacity=".28"/>
    <path d="${lipD}" fill="none" stroke="${pal.glow}" stroke-width="2" opacity=".55"/>
    <path d="${topD}" fill="none" stroke="${pal.glow}" stroke-width="1.6" opacity=".85"/>

    <!-- pilares dos cantos -->
    ${pylonSVG(right, midY, pal, 1, 0.2)}
    ${pylonSVG(fieldCx, hullBottom, pal, 1, 0.5)}
    ${pylonSVG(left, midY, pal, 1, 0.8)}

    ${towerSVG(lay, pal, id)}

    <!-- plataforma elevada dos terrenos -->
    <path d="${padD}" transform="translate(0 11)" fill="#05040e" opacity=".8"/>
    <path d="${padLipD}" fill="${pal.rock2}" stroke="${pal.glow}" stroke-width="1.4" stroke-opacity=".5"/>
    ${glassBack}
    <path d="${padD}" fill="url(#${id}-pad)" stroke="${pal.glow}" stroke-width="2.6" stroke-opacity=".9"/>
    <path d="${padD}" fill="none" stroke="${pal.accent}" stroke-width="1" opacity=".45"/>
    <path d="${padD}" fill="none" stroke="${pal.accent}" stroke-width="2.2" opacity=".8" class="energy-dash"/>
    ${padLights}
    ${preview ? previewTiles(lay, pal) : ''}

    ${domeSVG(domeX, domeY, pal, id)}
    ${dishSVG(dishX, dishY, pal, id)}
    ${stallSVG(stallX, stallY, pal)}
    ${chestSVG(chestX, chestY, pal)}
    ${crystalSVG(crystX, crystY, pal)}
    ${engineSVG(engLx, engLy, -20, pal, id)}
    ${engineSVG(engRx, engRy, 20, pal, id)}
    ${thrusterBeamSVG(engLx, engLy + 24, pal, id, { s: 1, delay: 0 })}
    ${thrusterBeamSVG(engRx, engRy + 24, pal, id, { s: 1, delay: -0.9 })}
    ${thrusterBeamSVG(fieldCx - hullHalfW * 0.24, keelY + 30, pal, id, { s: 0.55, delay: -0.45 })}
    ${thrusterBeamSVG(fieldCx + hullHalfW * 0.24, keelY + 30, pal, id, { s: 0.55, delay: -1.35 })}
    ${portalSVG(lay, pal, id)}

    ${floatRockSVG(left - 6, midY + 40, 0.55, 0.7, pal)}
    ${floatRockSVG(right + 2, midY + 30, 0.66, 2.0, pal, -1)}
    ${floatRockSVG(fieldCx - hullHalfW * 0.6, H - 30, 0.6, 1.1, pal)}
    ${floatRockSVG(fieldCx + hullHalfW * 0.62, H - 24, 0.5, 1.7, pal, -1)}
    <g class="station-sparkles">${sparklePts}</g>`;
}

function platformSVG(lay, pal, id) {
  return `<svg class="island-platform" viewBox="0 0 ${lay.W} ${lay.H}" width="${lay.W}" height="${lay.H}" aria-hidden="true">${stationMarkup(lay, pal, id)}</svg>`;
}

/* Mini prévia da estação (loja, cartões do Mundo e descoberta de ilha). */
export function islandPreview(meta, { size = 180, active = false } = {}) {
  const lay = layoutFor(shapeForEvolution(1));
  const vw = lay.W;
  const vh = lay.H + 54;
  return `<svg class="island-preview-svg ${active ? 'active' : ''}" viewBox="0 -10 ${vw} ${vh}" width="${size}" height="${Math.round((size * vh) / vw)}" aria-hidden="true">${stationMarkup(lay, meta.palette, `pv_${meta.id}`, { preview: true })}</svg>`;
}

/* ------------------------- Slots de decoração --------------------------- */
function decorSlots(lay, count) {
  if (!count) return [];
  const { fieldCx, midY, hullHalfW, hullHalfH } = lay;
  const A = { x: fieldCx, y: midY - hullHalfH };
  const B = { x: fieldCx + hullHalfW, y: midY };
  const C = { x: fieldCx, y: midY + hullHalfH };
  const D = { x: fieldCx - hullHalfW, y: midY };
  const edges = [[A, D], [A, B], [B, C], [C, D]];
  const slots = [];
  for (const t of [0.26, 0.74]) {
    for (const [p, q] of edges) slots.push(lerpPt(p, q, t));
  }
  return slots.slice(0, count);
}

/* ---------------------------- Build do palco ---------------------------- */
export function buildStage(state, islandId, { prevCount = 0 } = {}) {
  const island = state.islands[islandId];
  const meta = ISLANDS[islandId];
  const pal = meta.palette;
  const shape = shapeForEvolution(island.evolution);
  const lay = layoutFor(shape);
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
    const html = `<div class="decor" style="left:${slot.x.toFixed(1)}px; top:${slot.y.toFixed(1)}px">${decorSprite(decorType(id), decorPalette(id), { size: 92 })}</div>`;
    if (slot.y < lay.midY + 10) decorBack += html;
    else decorFront += html;
  });

  // terrenos
  let plotsHtml = '';
  for (let i = 0; i < island.plots.length; i += 1) {
    const plot = island.plots[i];
    const r = Math.floor(i / shape.cols);
    const c = i % shape.cols;
    const { x, y } = plotXY(lay, r, c);
    const stage = plot ? plotStage(plot, now) : -1;
    const isNew = prevCount > 0 && i >= prevCount;
    const delay = isNew ? (i - prevCount) * 34 : 0;
    plotsHtml += `<button class="plot ${plot ? 'planted' : 'empty'} ${stage === 3 ? 'ready' : ''} ${plot?.watered && stage < 3 ? 'watered' : ''} ${isNew ? 'plot-new' : ''}"
      data-action="plot" data-plot="${i}" type="button"
      style="left:${x.toFixed(1)}px; top:${y.toFixed(1)}px; z-index:${10 + (r + c)}; --d:${delay}ms; --sheen:${((i * 0.37) % 4).toFixed(2)}s"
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
    const r = Math.floor(i / shape.cols);
    const c = i % shape.cols;
    const { x, y } = plotXY(lay, r, c);
    const stage = plotStage(plot, now);
    const ready = stage === 3;
    const badge = ready
      ? `${icon('basket')}<span>Colher</span>`
      : formatTimeShort(plotRemaining(plot, now));
    plantsHtml += `<div class="plant ${ready ? 'ready' : ''} ${stage === 0 ? 'seedling' : ''}"
      data-plot="${i}" data-stage="${stage}"
      style="left:${x.toFixed(1)}px; top:${(y + 4).toFixed(1)}px; z-index:${20 + (r + c) * 3 + (c % 2)}; --pdelay:${((i * 37) % 11) * -0.45}s">
      <div class="plant-sprite stage-${stage}" data-crop="${crop.id}">${cropSprite(crop, stage)}</div>
      <div class="plant-badge ${ready ? 'is-ready' : ''}">${badge}</div>
      ${plot.watered && !ready ? '<span class="plant-drop"></span>' : ''}
    </div>`;
  }

  const html = `<div class="island-scale island-theme-${islandId}" data-island="${islandId}" data-w="${lay.W}" data-h="${lay.H}" data-rows="${shape.rows}" data-cols="${shape.cols}"
    style="width:${lay.W}px; height:${lay.H}px; --soil:${pal.soil}; --soil2:${pal.soil2}; --grass:${pal.grass}; --glow:${pal.glow}; --accent:${pal.accent}; --ambient:${pal.ambient}">
    <div class="island-aura" style="left:${lay.fieldCx}px; top:${lay.midY}px; width:${Math.round(lay.W * 0.98)}px; height:${Math.round(lay.gridH + 430)}px; background: radial-gradient(ellipse at center, ${pal.glow}66 0%, ${pal.glow}22 40%, transparent 72%)"></div>
    ${platformSVG(lay, pal, svgId)}
    <div class="decor-layer back">${decorBack}</div>
    <div class="plot-layer">${plotsHtml}</div>
    <div class="plant-layer">${plantsHtml}</div>
    <div class="decor-layer front">${decorFront}</div>
    ${meta.decorFx && meta.decorFx !== 'none' ? `<div class="ambient-fx ambient-${meta.decorFx}" style="left:${lay.fieldCx}px; top:${lay.midY}px"></div>` : ''}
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
    const scale = Math.min((cw - 16) / W, (ch - 16) / H);
    el.style.setProperty('--fit', scale.toFixed(4));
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
