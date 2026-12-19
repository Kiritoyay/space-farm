/* Sprites vetoriais procedurais — plantas, decorações e ícones de ilha.
   Tudo desenhado em SVG para carregar rápido e ficar nítido em qualquer tela. */

import { CROPS, DECORATIONS, ISLANDS } from '../../../shared/config.js';

function starPath(cx, cy, spikes, outer, inner, rotation = -Math.PI / 2) {
  const pts = [];
  for (let i = 0; i < spikes * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rotation + (i * Math.PI) / spikes;
    pts.push(`${(cx + Math.cos(a) * r).toFixed(2)},${(cy + Math.sin(a) * r).toFixed(2)}`);
  }
  return pts.join(' ');
}

const shadow = '<ellipse cx="50" cy="93" rx="24" ry="5.5" fill="#05030f" opacity=".35"/>';

function sparkles(color) {
  return `<g class="sprite-sparkles" fill="${color}">
    <path d="M22 38l1.4 4.2L28 43.6l-4.6 1.4L22 49l-1.4-4L16 43.6l4.6-1.4L22 38Z"/>
    <path d="M80 26l1.1 3.4 3.4 1.1-3.4 1.1L80 35l-1.1-3.4-3.4-1.1 3.4-1.1L80 26Z"/>
    <path d="M74 58l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6Z"/>
  </g>`;
}

function glowOrb(cx, cy, r, color, opacity = 0.28) {
  return `<circle class="sprite-glow" cx="${cx}" cy="${cy}" r="${r}" fill="${color}" opacity="${opacity}"/>`;
}

/* ------------------------------- Plantas -------------------------------- */
function drawSprout(c, stage) {
  const { leaf, leaf2, fruit } = c.sprite;
  const bud = stage >= 2
    ? `<circle cx="50" cy="47" r="${stage >= 3 ? 9 : 5.5}" fill="${fruit}"/>
       <circle cx="47" cy="44" r="${stage >= 3 ? 3 : 1.8}" fill="#fff" opacity=".75"/>`
    : '';
  return `
    <path d="M50 92 C48.5 76 49 62 50 50" stroke="${leaf2}" stroke-width="5" stroke-linecap="round" fill="none"/>
    <path d="M50 74 C36 75 26 67 25 56 C37 55 47 62 50 74Z" fill="${leaf}"/>
    <path d="M50 66 C64 67 74 59 75 48 C63 47 53 54 50 66Z" fill="${leaf2}"/>
    <path d="M50 58 C40 58 33 52 32 44 C41 43 48 48 50 58Z" fill="${leaf}" opacity=".85"/>
    ${stage >= 3 ? glowOrb(50, 44, 20, fruit, 0.25) : ''}
    ${bud}
    ${stage >= 3 ? sparkles(fruit) : ''}
  `;
}

function drawMushroom(c, stage) {
  const { leaf, leaf2, fruit } = c.sprite;
  const capW = stage >= 3 ? 27 : 20;
  return `
    <rect x="44" y="60" width="12" height="32" rx="6" fill="#f2e8ff" opacity=".9"/>
    <rect x="47" y="62" width="3" height="26" rx="1.5" fill="#fff" opacity=".6"/>
    <path d="M${50 - capW} 64 C${50 - capW} ${64 - capW * 0.9} ${50 + capW} ${64 - capW * 0.9} ${50 + capW} 64 C${50 + capW * 0.6} 70 ${50 - capW * 0.6} 70 ${50 - capW} 64Z" fill="${leaf2}"/>
    <path d="M${50 - capW + 4} 62 C${50 - capW + 6} ${62 - capW * 0.75} ${50 + capW - 6} ${62 - capW * 0.75} ${50 + capW - 4} 62 C${50 + capW * 0.5} 67 ${50 - capW * 0.5} 67 ${50 - capW + 4} 62Z" fill="${leaf}"/>
    <circle cx="42" cy="55" r="3" fill="${fruit}" opacity=".9"/>
    <circle cx="57" cy="51" r="2.4" fill="${fruit}" opacity=".8"/>
    <circle cx="50" cy="58" r="1.8" fill="${fruit}" opacity=".7"/>
    ${stage >= 3 ? `<g opacity=".9">
      <rect x="24" y="76" width="8" height="16" rx="4" fill="#f2e8ff"/>
      <path d="M18 78c0-8 14-8 14 0 0 3-3 4-7 4s-7-1-7-4Z" fill="${leaf}"/>
    </g>${glowOrb(50, 54, 26, leaf, 0.22)}${sparkles(fruit)}` : ''}
  `;
}

function drawFlower(c, stage) {
  const { leaf, leaf2, fruit } = c.sprite;
  let bloom = '';
  if (stage >= 3) {
    const petals = [];
    for (let i = 0; i < 6; i += 1) {
      const a = (i * Math.PI) / 3 - Math.PI / 2;
      petals.push(`<ellipse cx="${(50 + Math.cos(a) * 11).toFixed(2)}" cy="${(40 + Math.sin(a) * 11).toFixed(2)}" rx="8.5" ry="6.4" fill="${fruit}" transform="rotate(${(a * 180) / Math.PI + 90} ${(50 + Math.cos(a) * 11).toFixed(2)} ${(40 + Math.sin(a) * 11).toFixed(2)})"/>`);
    }
    bloom = `<g>${glowOrb(50, 40, 27, fruit, 0.22)}${petals.join('')}<circle cx="50" cy="40" r="6" fill="#ffe9a8"/><circle cx="50" cy="40" r="3" fill="#ffb84d"/></g>`;
  } else if (stage >= 2) {
    bloom = `<ellipse cx="50" cy="44" rx="7" ry="10" fill="${fruit}"/><path d="M50 54c-5 0-8-4-8-8 0-5 4-9 8-9s8 4 8 9c0 4-3 8-8 8Z" fill="${leaf}" opacity=".7"/>`;
  }
  return `
    <path d="M50 92 C48 76 49 62 50 48" stroke="${leaf2}" stroke-width="4.5" stroke-linecap="round" fill="none"/>
    <path d="M50 76 C38 77 30 70 29 60 C39 59 47 66 50 76Z" fill="${leaf}"/>
    <path d="M50 68 C62 69 70 62 71 52 C61 51 53 58 50 68Z" fill="${leaf2}"/>
    ${bloom}
    ${stage >= 3 ? sparkles('#ffe9a8') : ''}
  `;
}

function drawCrystal(c, stage) {
  const { leaf, leaf2, fruit } = c.sprite;
  const mainH = stage >= 3 ? 62 : stage >= 2 ? 48 : 34;
  return `
    <g>
      <path d="M50 ${92 - mainH} L64 60 L55 92 L45 92 L36 60 Z" fill="${leaf2}"/>
      <path d="M50 ${92 - mainH} L55 60 L55 92 L45 92 L45 60 Z" fill="${leaf}" opacity=".9"/>
      <path d="M50 ${92 - mainH} L55 60 L50 92 Z" fill="#fff" opacity=".35"/>
      <path d="M28 92 L34 68 L42 92 Z" fill="${leaf}" opacity=".85"/>
      <path d="M58 92 L68 72 L74 92 Z" fill="${leaf2}" opacity=".9"/>
      <path d="M68 72 L74 92 L71 92 L66 76 Z" fill="#fff" opacity=".3"/>
      ${stage >= 3 ? `<path d="M20 92 L24 80 L30 92 Z" fill="${leaf}" opacity=".6"/>
        ${glowOrb(50, 52, 30, fruit, 0.25)}${sparkles(fruit)}` : ''}
    </g>
  `;
}

function drawStar(c, stage) {
  const { leaf, leaf2, fruit } = c.sprite;
  const r = stage >= 3 ? 19 : 12;
  return `
    <path d="M50 92 C48 78 49 64 50 56" stroke="${leaf2}" stroke-width="5" stroke-linecap="round" fill="none"/>
    <path d="M50 78 C38 79 30 72 29 62 C39 61 47 68 50 78Z" fill="${leaf}"/>
    <path d="M50 70 C62 71 70 64 71 54 C61 53 53 60 50 70Z" fill="${leaf2}"/>
    ${stage >= 2 ? `<g>${glowOrb(50, 40, r + 12, fruit, 0.28)}
      <polygon points="${starPath(50, 40, 5, r, r * 0.44)}" fill="${fruit}"/>
      <polygon points="${starPath(50, 40, 5, r * 0.55, r * 0.24)}" fill="#fff8d6" opacity=".75"/>
    </g>` : ''}
    ${stage >= 3 ? sparkles('#fff3b0') : ''}
  `;
}

function drawPod(c, stage) {
  const { leaf, leaf2, fruit } = c.sprite;
  const pods = stage >= 3
    ? `<ellipse cx="36" cy="64" rx="6" ry="10" fill="${fruit}" transform="rotate(-14 36 64)"/>
       <ellipse cx="64" cy="60" rx="6" ry="10" fill="${fruit}" transform="rotate(12 64 60)"/>
       <ellipse cx="50" cy="52" rx="5.5" ry="9" fill="${fruit}"/>`
    : stage >= 2
      ? `<ellipse cx="46" cy="58" rx="4.5" ry="7" fill="${fruit}"/>`
      : '';
  return `
    <path d="M50 92 C48 78 50 66 50 56" stroke="${leaf2}" stroke-width="5" stroke-linecap="round" fill="none"/>
    <path d="M50 78 C36 80 26 72 25 60 C38 59 48 66 50 78Z" fill="${leaf2}"/>
    <path d="M50 70 C64 72 74 64 75 52 C62 51 52 58 50 70Z" fill="${leaf}"/>
    <path d="M50 60 C40 61 33 55 32 46 C41 45 48 50 50 60Z" fill="${leaf}" opacity=".9"/>
    ${pods}
    ${stage >= 3 ? glowOrb(50, 58, 26, fruit, 0.2) + sparkles(fruit) : ''}
  `;
}

const DRAWERS = {
  sprout: drawSprout,
  mushroom: drawMushroom,
  flower: drawFlower,
  crystal: drawCrystal,
  star: drawStar,
  pod: drawPod,
};

export function cropSprite(cropOrId, stage = 3, { size = 96, className = '' } = {}) {
  const crop = typeof cropOrId === 'string' ? CROPS[cropOrId] : cropOrId;
  if (!crop) return '';
  const draw = DRAWERS[crop.sprite.type] || drawSprout;
  const clamped = Math.max(0, Math.min(3, stage));
  const scale = [0, 0.52, 0.76, 1][clamped] || 1;
  const body = draw(crop, clamped);

  const seed = `
    <ellipse cx="50" cy="88" rx="18" ry="7" fill="${crop.sprite.leaf2}" opacity=".55"/>
    <ellipse cx="50" cy="85" rx="12" ry="5" fill="#3b2a4e"/>
    <path d="M50 84 C50 78 46 75 42 74 C44 80 47 83 50 84Z" fill="${crop.sprite.leaf}"/>
    <path d="M50 84 C50 79 53 76 57 75 C55 80 52 83 50 84Z" fill="${crop.sprite.leaf2}"/>
  `;

  return `<svg class="sprite-svg ${className}" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">
    ${clamped === 0 ? `${shadow}${seed}` : `${shadow}<g transform="translate(50 93) scale(${scale}) translate(-50 -93)">${body}</g>`}
  </svg>`;
}

/* ----------------------------- Decorações ------------------------------- */
export function decorSprite(idOrType, palette, { size = 84 } = {}) {
  const type = idOrType;
  const p = palette || { a: '#8ef0d0', b: '#2fae91', c: '#d8fff3' };
  let body = '';

  switch (type) {
    case 'tree':
      body = `
        <path d="M48 92 L48 62 L52 62 L52 92Z" fill="#6b4a3a"/>
        <circle cx="50" cy="46" r="20" fill="${p.b}"/>
        <circle cx="36" cy="56" r="14" fill="${p.a}"/>
        <circle cx="64" cy="55" r="15" fill="${p.a}"/>
        <circle cx="50" cy="34" r="15" fill="${p.c}" opacity=".8"/>
        <circle cx="42" cy="48" r="2.4" fill="${p.c}"/>
        <circle cx="60" cy="42" r="2" fill="${p.c}"/>
        <circle cx="55" cy="58" r="1.8" fill="${p.c}"/>
      `;
      break;
    case 'rock':
      body = `
        <path d="M22 92 L30 66 L46 56 L66 60 L78 76 L72 92 Z" fill="${p.b || '#5a6480'}"/>
        <path d="M30 66 L46 56 L52 70 L38 82 Z" fill="${p.a || '#8b96b5'}"/>
        <path d="M52 70 L66 60 L78 76 L62 86 Z" fill="${p.c || '#3c4258'}" opacity=".8"/>
        <path d="M46 56 L52 70 L58 60 Z" fill="#fff" opacity=".15"/>
      `;
      break;
    case 'flower':
      body = `
        <path d="M50 92 L50 68" stroke="${p.b}" stroke-width="3"/>
        <circle cx="50" cy="58" r="9" fill="${p.a}"/>
        <circle cx="50" cy="58" r="4" fill="${p.c}"/>
        <path d="M50 80 C42 80 37 75 36 69 C43 69 48 73 50 80Z" fill="${p.b}"/>
        <circle cx="34" cy="78" r="6" fill="${p.a}" opacity=".9"/>
        <circle cx="34" cy="78" r="2.5" fill="${p.c}"/>
        <circle cx="68" cy="84" r="5" fill="${p.a}" opacity=".8"/>
        <circle cx="68" cy="84" r="2" fill="${p.c}"/>
      `;
      break;
    case 'crystal':
      body = `
        <path d="M50 18 L62 56 L54 92 L44 92 L38 56 Z" fill="${p.b}"/>
        <path d="M50 18 L56 56 L50 92 L44 92 L44 56 Z" fill="${p.a}"/>
        <path d="M50 18 L56 56 L50 92 Z" fill="#fff" opacity=".3"/>
        <path d="M30 92 L36 64 L44 92 Z" fill="${p.a}" opacity=".8"/>
        <path d="M60 92 L70 68 L76 92 Z" fill="${p.b}" opacity=".9"/>
        <circle cx="50" cy="42" r="20" fill="${p.a}" opacity=".12"/>
      `;
      break;
    case 'ice':
      body = `
        <path d="M50 14 L60 52 L54 92 L46 92 L40 52 Z" fill="#9fd8ee"/>
        <path d="M50 14 L56 52 L50 92 L46 92 L46 52 Z" fill="#e8fbff"/>
        <path d="M28 92 L34 62 L42 92 Z" fill="#c9ecff" opacity=".85"/>
        <path d="M62 92 L70 70 L76 92 Z" fill="#9fd8ee" opacity=".8"/>
        <path d="M40 40 L50 18 L54 40 Z" fill="#fff" opacity=".5"/>
      `;
      break;
    case 'lava':
      body = `
        <ellipse cx="50" cy="80" rx="28" ry="12" fill="#2a1620"/>
        <ellipse cx="50" cy="78" rx="22" ry="8" fill="#ff6a2a"/>
        <ellipse cx="50" cy="77" rx="15" ry="5" fill="#ffc24c"/>
        <circle cx="38" cy="74" r="2.4" fill="#ffe9a8" class="bubble"/>
        <circle cx="58" cy="80" r="2" fill="#ffe9a8" class="bubble"/>
        <path d="M44 66 C44 58 50 56 50 48 C54 54 58 58 56 66 Z" fill="#ff8a4c" opacity=".8"/>
      `;
      break;
    case 'satellite':
      body = `
        <rect x="42" y="46" width="16" height="20" rx="3" fill="${p.b}"/>
        <rect x="44" y="48" width="12" height="8" rx="2" fill="${p.c}"/>
        <rect x="18" y="48" width="20" height="12" rx="2" fill="${p.a}"/>
        <rect x="62" y="48" width="20" height="12" rx="2" fill="${p.a}"/>
        <path d="M22 54h16M62 54h16" stroke="${p.b}" stroke-width="1.5"/>
        <path d="M50 46 L50 30" stroke="${p.b}" stroke-width="2"/>
        <circle cx="50" cy="26" r="4" fill="${p.c}"/>
        <path d="M50 66 L44 82 M50 66 L56 82" stroke="${p.b}" stroke-width="2"/>
      `;
      break;
    case 'fountain':
      body = `
        <ellipse cx="50" cy="84" rx="30" ry="10" fill="${p.b}"/>
        <ellipse cx="50" cy="82" rx="24" ry="7" fill="${p.a}"/>
        <path d="M50 78 C50 58 38 56 38 44 C46 46 50 54 50 62 C50 54 54 46 62 44 C62 56 50 58 50 78Z" fill="${p.c}" opacity=".9"/>
        <circle cx="38" cy="44" r="2.4" fill="${p.c}"/>
        <circle cx="62" cy="44" r="2.4" fill="${p.c}"/>
        <circle cx="50" cy="60" r="2" fill="#fff"/>
      `;
      break;
    case 'balloon':
      body = `
        <ellipse cx="50" cy="40" rx="22" ry="26" fill="${p.a}"/>
        <ellipse cx="42" cy="32" rx="8" ry="11" fill="#fff" opacity=".25"/>
        <path d="M50 66 L44 76 L56 76 Z" fill="${p.b}"/>
        <path d="M44 76 L46 84 M56 76 L54 84" stroke="${p.c}" stroke-width="1.6"/>
        <rect x="44" y="84" width="12" height="8" rx="2" fill="${p.b}"/>
      `;
      break;
    case 'beacon':
      body = `
        <path d="M40 92 L44 40 L56 40 L60 92 Z" fill="${p.b}"/>
        <path d="M44 40 L50 26 L56 40 Z" fill="${p.a}"/>
        <circle cx="50" cy="32" r="12" fill="${p.c}" opacity=".18"/>
        <circle cx="50" cy="32" r="5" fill="${p.c}"/>
        <path d="M38 92 L62 92" stroke="${p.c}" stroke-width="2" opacity=".6"/>
        <path d="M34 54 L44 58 M66 54 L56 58" stroke="${p.c}" stroke-width="1.4" opacity=".5"/>
      `;
      break;
    case 'star':
      body = `
        <g class="decor-float">
          <polygon points="${starPath(50, 48, 5, 24, 10)}" fill="${p.a}"/>
          <polygon points="${starPath(50, 48, 5, 14, 6)}" fill="${p.c}" opacity=".8"/>
          <circle cx="50" cy="48" r="30" fill="${p.a}" opacity=".12"/>
        </g>
      `;
      break;
    default:
      body = `<circle cx="50" cy="70" r="18" fill="${p.a}"/>`;
  }

  return `<svg class="decor-svg" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">
    <ellipse cx="50" cy="94" rx="20" ry="4" fill="#05030f" opacity=".3"/>${body}
  </svg>`;
}

export function decorPalette(id) {
  return DECORATIONS[id]?.palette || { a: '#8ef0d0', b: '#2fae91', c: '#d8fff3' };
}

export function decorType(id) {
  return DECORATIONS[id]?.type || 'rock';
}

/* --------------------------- Preview de ilha ---------------------------- */
export function islandPreview(meta, { size = 180, active = false } = {}) {
  const p = meta.palette;
  const W = 200;
  const H = 150;
  const cx = W / 2;
  const topY = 34;
  const midY = 74;
  const botY = 112;
  const left = 22;
  const right = 178;
  const gid = `pv_${meta.id}`;
  const tiles = [];
  const n = 3;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      const x = cx + (c - r) * 17;
      const y = 62 + (c + r) * 8.5;
      tiles.push(`<path d="M${x} ${y - 6} L${x + 15} ${y} L${x} ${y + 6} L${x - 15} ${y} Z" fill="${p.soil}" opacity=".9"/>`);
    }
  }
  return `<svg class="island-preview-svg ${active ? 'active' : ''}" viewBox="0 0 ${W} ${H}" width="${size}" height="${(size * H) / W}" aria-hidden="true">
    <defs>
      <linearGradient id="${gid}_g" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${p.grass}"/><stop offset="1" stop-color="${p.grass2}"/>
      </linearGradient>
      <linearGradient id="${gid}_r" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${p.rock}"/><stop offset="1" stop-color="${p.rock2}"/>
      </linearGradient>
    </defs>
    <ellipse cx="${cx}" cy="${botY + 26}" rx="66" ry="12" fill="${p.glow}" opacity=".16"/>
    <path d="M${left} ${midY} L${cx} ${botY} L${right} ${midY} L${right - 18} ${midY + 10} L${cx + 34} ${botY + 14} L${cx} ${botY + 30} L${cx - 34} ${botY + 14} L${left + 18} ${midY + 10} Z" fill="url(#${gid}_r)"/>
    <path d="M${left} ${midY} L${cx} ${topY} L${right} ${midY} L${cx} ${botY} Z" fill="url(#${gid}_g)"/>
    <path d="M${left} ${midY} L${cx} ${botY} L${right} ${midY}" fill="none" stroke="${p.glow}" stroke-width="2" opacity=".7"/>
    ${tiles.join('')}
    <g fill="${p.accent}">
      <circle cx="44" cy="70" r="2.2" opacity=".9"/>
      <circle cx="158" cy="76" r="1.8" opacity=".8"/>
      <circle cx="62" cy="96" r="1.6" opacity=".7"/>
    </g>
  </svg>`;
}

export function islandMeta(id) {
  return ISLANDS[id];
}
