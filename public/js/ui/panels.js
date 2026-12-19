/* =========================================================================
   SPACE FARM — Painéis e menus (loja, mundo, evoluir, missões, ranking,
   perfil, mercado, ouro, configurações, seletor de sementes, visitas...)
   ========================================================================= */

import {
  CROPS, CROP_LIST, ISLANDS, ISLAND_LIST, EVOLUTIONS, MAX_EVOLUTION, UPGRADES,
  UPGRADE_LIST, DECORATIONS, DECORATION_LIST, DAILY_MISSIONS, PERMANENT_MISSIONS,
  EVENTS, MATERIALS, MATERIAL_LIST, MARKET, RARITY, ENERGY_GEM_REFILL,
  GEM_COIN_RATE, DAILY_COOLDOWN_MS, upgradeCost,
} from '../../../shared/config.js';
import {
  energyMax, waterMax, growthMultiplier, yieldMultiplier, xpNeeded, missionProgress,
  eventProgress, canEvolve, islandNextCost, formatDuration,
} from '../../../shared/engine.js';
import { BOT_PLAYERS, botProfile, botFarm } from '../../../shared/bots.js';
import { store } from '../core/store.js';
import { api } from '../core/api.js';
import { telegram } from '../core/telegram.js';
import { audio } from '../core/audio.js';
import { INBOX } from '../core/inbox.js';
import {
  icon, escapeHtml, formatTimeShort, formatNumber,
} from '../core/utils.js';
import { cropSprite, decorSprite } from '../game/sprites.js';
import { buildStage, fitStage, islandPreview } from '../game/island.js';

/* --------------------------------- Estado -------------------------------- */
let current = null;
let resetScroll = false;
let lastRankFetch = 0;
let rankingRows = null;
let rankingLoading = false;
let rankingError = null;
const profileCache = new Map();
const visitCache = new Map();
const pendingLoads = new Set();

function toast(message, type = 'info') {
  window.dispatchEvent(new CustomEvent('sf:toast', { detail: { message, type } }));
}

/* --------------------------------- Helpers ------------------------------- */
function safeUrl(url) {
  if (!url || typeof url !== 'string' || !/^https:\/\//i.test(url)) return '';
  return url.replace(/[^a-zA-Z0-9:/?=&%._~-]/g, '');
}

function avatarHtml(obj, size = '') {
  const url = safeUrl(obj.avatarUrl || obj.photoUrl);
  if (url) return `<span class="avatar-img" style="background-image:url(&quot;${url}&quot;)"></span>`;
  const emoji = obj.emoji;
  if (emoji) return `<span class="avatar-emoji">${emoji}</span>`;
  const initial = escapeHtml((obj.name || 'C').trim().charAt(0).toUpperCase() || 'C');
  return `<span class="avatar-letter">${initial}</span>`;
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

function matIcon(id) {
  return icon(id === 'crystal' ? 'crystal' : id === 'alloy' ? 'alloy' : 'leaf');
}

function rewardChips(r, compact = false) {
  if (!r) return '';
  const parts = [];
  if (r.coins) parts.push(`<span class="pill gold">${icon('coin')} +${formatNumber(r.coins)}</span>`);
  if (r.gems) parts.push(`<span class="pill cyan">${icon('gem')} +${r.gems}</span>`);
  if (r.xp) parts.push(`<span class="pill violet">${icon('sparkle')} +${formatNumber(r.xp)} XP</span>`);
  if (r.energy) parts.push(`<span class="pill mint">${icon('bolt')} +${r.energy}</span>`);
  if (r.materials) {
    for (const [k, v] of Object.entries(r.materials)) {
      parts.push(`<span class="pill">${matIcon(k)} +${v}</span>`);
    }
  }
  return `<span class="reward-chips ${compact ? 'compact' : ''}">${parts.join('')}</span>`;
}

function costRow(iconName, label, have, need, color = '#8b6cff') {
  const ok = have >= need;
  return `<div class="cost-row ${ok ? 'ok' : 'lack'}">
    <span class="cost-ic" style="--cc:${color}">${icon(iconName)}</span>
    <span class="cost-name">${label}</span>
    <span class="cost-have">${formatNumber(have)} <em>/ ${formatNumber(need)}</em></span>
    <span class="cost-flag">${icon(ok ? 'check' : 'x')}</span>
  </div>`;
}

function tabsBar(group, active, items) {
  return `<div class="tabs" role="tablist">${items.map(([id, label, ic]) => `
    <button class="tab ${active === id ? 'active' : ''}" type="button" role="tab" aria-selected="${active === id}" data-action="tab" data-group="${group}" data-tab="${id}">
      ${ic ? icon(ic) : ''}<span>${label}</span>
    </button>`).join('')}</div>`;
}

function sheet({ name, title, subtitle = '', iconName = 'sparkle', accent = '', body = '', foot = '', bodyClass = '' }) {
  return `<div class="modal" data-modal="${name}">
    <div class="modal-backdrop" data-action="close-modal"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <header class="sheet-head">
        <div class="head-ic ${accent}">${icon(iconName)}</div>
        <div class="sheet-title">
          <h2>${title}</h2>
          ${subtitle ? `<p>${subtitle}</p>` : ''}
        </div>
        <button class="sheet-close" type="button" data-action="close-modal" aria-label="Fechar">${icon('x')}</button>
      </header>
      <div class="sheet-body ${bodyClass}">${body}</div>
      ${foot ? `<footer class="sheet-foot">${foot}</footer>` : ''}
    </section>
  </div>`;
}

/* ---------------------------- Blocos reutilizáveis ------------------------ */
function upgradesList(state) {
  const coins = state.player.coins;
  return `<div class="up-list">${UPGRADE_LIST.map((up) => {
    const lvl = state.upgrades[up.id] || 0;
    const maxed = lvl >= up.max;
    const cost = upgradeCost(up, lvl);
    const pips = Array.from({ length: up.max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
    const effectNow = up.unit === '%' ? `+${Math.round(lvl * up.per * 100)}%` : `+${lvl * up.per}`;
    const nextTxt = maxed ? 'Nível máximo alcançado' : `Próximo: ${up.unit === '%' ? `+${Math.round((lvl + 1) * up.per * 100)}%` : `+${(lvl + 1) * up.per}`}`;
    return `<article class="up-card card ${maxed ? 'maxed' : ''}">
      <div class="up-ic">${icon(up.icon)}</div>
      <div class="up-main">
        <div class="up-top">
          <h4>${up.name}</h4>
          <span class="pips" aria-label="Nível ${lvl} de ${up.max}">${pips}</span>
        </div>
        <p>${up.desc}</p>
        <div class="up-meta">
          <span class="pill violet">${icon('check')} Atual ${effectNow}</span>
          <span class="up-next">${nextTxt}</span>
        </div>
      </div>
      <div class="up-action">
        ${maxed
    ? `<span class="pill mint">${icon('check')} Máximo</span>`
    : `<button class="btn btn-sm ${coins >= cost ? 'btn-gold' : 'btn-ghost'}" type="button" data-action="buy-upgrade" data-upgrade="${up.id}" ${coins >= cost ? '' : 'disabled'}>
            ${icon('coin')} ${formatNumber(cost)}
          </button>`}
      </div>
    </article>`;
  }).join('')}</div>`;
}

function seedsList(state) {
  const p = state.player;
  const inv = state.inventory.seeds || {};
  return `<div class="info-strip">
      <span class="pill gold">${icon('coin')} ${formatNumber(p.coins)} moedas</span>
      <span class="pill violet">${icon('sparkle')} Nível ${p.level}</span>
      <span class="strip-note">Sementes compradas ficam no inventário e são usadas primeiro no plantio.</span>
    </div>
    <div class="seed-list">${CROP_LIST.map((crop) => {
    const rar = RARITY[crop.rarity];
    const locked = p.level < crop.level;
    const stock = inv[crop.id] || 0;
    return `<article class="seed-card card ${locked ? 'locked' : ''}" style="--rc:${rar.color}; --rc-glow:${rar.glow}">
        ${locked ? `<div class="lock-ribbon">${icon('lock')} Nível ${crop.level}</div>` : ''}
        <div class="seed-art">${cropSprite(crop, 3, { size: 72 })}</div>
        <div class="seed-info">
          <div class="seed-name-row">
            <h4>${crop.name}</h4>
            <span class="tag" style="--tag-color:${rar.color}">${rar.label}</span>
          </div>
          <p class="seed-desc">${crop.desc}</p>
          <div class="seed-stats">
            <span class="mini">${icon('clock')} ${formatDuration(crop.growSec * 1000)}</span>
            <span class="mini">${icon('coin')} ${formatNumber(crop.sell)}</span>
            <span class="mini">${icon('sparkle')} ${crop.xp} XP</span>
            <span class="mini stock">Estoque: <b>${stock}</b></span>
          </div>
        </div>
        <div class="seed-actions">
          <span class="price-line">${icon('coin')} <b>${formatNumber(crop.seedPrice)}</b></span>
          <div class="seed-btns">
            <button class="btn btn-sm btn-gold" type="button" data-action="buy-seed" data-crop="${crop.id}" data-qty="1" ${locked ? 'disabled' : ''}>Comprar 1</button>
            <button class="btn btn-sm btn-ghost" type="button" data-action="buy-seed" data-crop="${crop.id}" data-qty="10" ${locked ? 'disabled' : ''}>10x</button>
          </div>
        </div>
      </article>`;
  }).join('')}</div>`;
}

function upgradesPanelBody(state) {
  return `<div class="info-strip">
      <span class="pill gold">${icon('coin')} ${formatNumber(state.player.coins)} moedas</span>
      <span class="strip-note">As melhorias valem para todas as suas ilhas e são permanentes.</span>
    </div>${upgradesList(state)}`;
}

function decorGrid(state) {
  const islandId = state.activeIsland;
  const island = state.islands[islandId];
  const owned = island?.decor || [];
  const coins = state.player.coins;
  const meta = ISLANDS[islandId];
  return `<div class="info-strip">
      <span class="pill mint">${icon('globe')} ${meta.name}</span>
      <span class="pill">${icon('sparkle')} ${owned.length} decoração(ões)</span>
      <span class="strip-note">As decorações são instaladas na ilha ativa.</span>
    </div>
    <div class="decor-grid">${DECORATION_LIST.map((d) => {
    const has = owned.includes(d.id);
    return `<article class="decor-card card ${has ? 'owned' : ''}">
        <div class="decor-art">${decorSprite(d.type, d.palette, { size: 84 })}${has ? `<span class="owned-check">${icon('check')}</span>` : ''}</div>
        <h4>${d.name}</h4>
        <p>${d.desc}</p>
        ${has
    ? '<span class="pill mint">Instalada</span>'
    : `<button class="btn btn-sm ${coins >= d.price ? 'btn-gold' : 'btn-ghost'}" type="button" data-action="buy-decor" data-decor="${d.id}" ${coins >= d.price ? '' : 'disabled'}>${icon('coin')} ${formatNumber(d.price)}</button>`}
      </article>`;
  }).join('')}</div>`;
}

function shopIslandsBody(state) {
  return `<div class="info-strip">
      <span class="pill cyan">${icon('globe')} ${Object.keys(state.islands).length} de ${ISLAND_LIST.length} ilhas</span>
      <span class="strip-note">Cada ilha é um espaço independente de plantio, com bônus próprios.</span>
    </div>
    <div class="world-list compact">${ISLAND_LIST.map((meta) => {
    const owned = !!state.islands[meta.id];
    const active = state.activeIsland === meta.id;
    return `<article class="world-mini card ${owned ? 'owned' : 'locked'} ${active ? 'active' : ''}">
        <div class="world-mini-art island-preview" style="--pp-glow:${meta.palette.glow}">${islandPreview(meta, { size: 150 })}</div>
        <div class="world-mini-info">
          <h4>${meta.name} ${active ? `<span class="tag" style="--tag-color:#7cf2b0">Ativa</span>` : owned ? `<span class="tag" style="--tag-color:#8eeeff">Sua</span>` : ''}</h4>
          <p>${meta.desc}</p>
          <div class="world-bonus">
            <span class="pill mint">${icon('leaf')} +${Math.round((meta.growth - 1) * 100)}% crescimento</span>
            <span class="pill gold">${icon('coin')} +${Math.round((meta.yield - 1) * 100)}% colheita</span>
          </div>
        </div>
        <div class="world-mini-action">
          ${owned
    ? (active ? '<span class="pill mint">Você está aqui</span>' : `<button class="btn btn-sm btn-mint" type="button" data-action="go-island" data-island="${meta.id}">${icon('play')} Ir</button>`)
    : `<button class="btn btn-sm btn-cyan" type="button" data-action="open" data-panel="world">${icon('globe')} Ver no Mundo</button>`}
        </div>
      </article>`;
  }).join('')}</div>`;
}

function resourcesBody(state) {
  const m = state.inventory.materials || {};
  const gems = state.player.gems;
  return `<div class="info-strip">
      <span class="pill cyan">${icon('gem')} ${formatNumber(gems)} gemas</span>
      <span class="pill gold">${icon('coin')} ${formatNumber(state.player.coins)} moedas</span>
    </div>
    <div class="mat-list">${MATERIAL_LIST.map((mat) => {
    const have = m[mat.id] || 0;
    return `<article class="mat-row card">
          <span class="mat-ic" style="--mc:${mat.color}">${matIcon(mat.id)}</span>
          <div class="mat-info">
            <h4>${mat.name} <b class="mat-qty">${formatNumber(have)}</b></h4>
            <p>${mat.desc}</p>
            <div class="mat-prices">
              <span class="mini">${icon('coin')} vende por ${MARKET.sell[mat.id]}</span>
              <span class="mini">${icon('gem')} compra por ${MARKET.buy[mat.id]}</span>
            </div>
          </div>
          <div class="mat-actions">
            <button class="btn btn-sm btn-gold" type="button" data-action="trade" data-material="${mat.id}" data-dir="sell" data-qty="10" ${have >= 10 ? '' : 'disabled'}>Vender 10</button>
            <button class="btn btn-sm btn-cyan" type="button" data-action="trade" data-material="${mat.id}" data-dir="buy" data-qty="10" ${gems >= MARKET.buy[mat.id] * 10 ? '' : 'disabled'}>${icon('gem')} ${MARKET.buy[mat.id] * 10} · 10x</button>
          </div>
        </article>`;
  }).join('')}</div>
    <p class="panel-note">${icon('info')} Os materiais são obtidos nas colheitas e usados para evoluir ilhas. Venda o excedente ou compre o que falta no Mercado.</p>`;
}

/* ================================= PAINÉIS ================================ */
const PANELS = {};

/* -------------------------------- 1. LOJA -------------------------------- */
PANELS.shop = (state, opts) => {
  const tab = opts.tab || 'seeds';
  const tabs = [
    ['seeds', 'Sementes', 'seed'],
    ['upgrades', 'Melhorias', 'upgrade'],
    ['decor', 'Decorações', 'sparkle'],
    ['islands', 'Ilhas', 'globe'],
    ['resources', 'Recursos', 'crystal'],
  ];
  let body = tabsBar('shop', tab, tabs);
  if (tab === 'seeds') body += seedsList(state);
  else if (tab === 'upgrades') body += upgradesPanelBody(state);
  else if (tab === 'decor') body += decorGrid(state);
  else if (tab === 'islands') body += shopIslandsBody(state);
  else body += resourcesBody(state);
  return sheet({
    name: 'shop', title: 'Loja Cósmica', subtitle: 'Sementes, melhorias e decorações',
    iconName: 'cart', accent: 'gold', body,
  });
};

/* ------------------------------- 2. EVOLUIR ------------------------------- */
PANELS.evolve = (state, opts) => {
  const islandId = opts.islandId || state.activeIsland;
  const island = state.islands[islandId];
  const meta = ISLANDS[islandId];
  const evo = island.evolution;
  const shape = EVOLUTIONS[Math.min(MAX_EVOLUTION, Math.max(1, evo)) - 1];
  const maxed = evo >= MAX_EVOLUTION;
  const next = !maxed ? islandNextCost(state, islandId) : null;
  const nextShape = !maxed ? EVOLUTIONS[evo] : null;
  const nextPlots = nextShape ? nextShape.plots : shape.plots;
  const have = {
    coins: state.player.coins,
    alloy: state.inventory.materials.alloy || 0,
    crystal: state.inventory.materials.crystal || 0,
    level: state.player.level,
  };
  const status = canEvolve(state, islandId);

  let body = `
    <div class="evo-hero card" style="--wc:${meta.palette.glow}">
      <div class="evo-side">
        <span class="evo-label">Atual</span>
        <span class="evo-grid">${shape.cols}×${shape.rows}</span>
        <small>${shape.plots} terrenos</small>
      </div>
      <div class="evo-arrow ${maxed ? 'hidden' : ''}">${icon('chevronRight')}</div>
      <div class="evo-side next ${maxed ? 'hidden' : ''}">
        <span class="evo-label">Próximo</span>
        <span class="evo-grid">${nextShape ? `${nextShape.cols}×${nextShape.rows}` : ''}</span>
        <small>${nextPlots} terrenos</small>
      </div>
      ${maxed ? `<div class="evo-max"><span class="big">${icon('crown')}</span><b>${meta.name} está no nível máximo!</b><small>${shape.cols}×${shape.rows} terrenos · ${shape.plots} espaços de plantio</small></div>` : ''}
      <div class="evo-island-name">${icon('globe')} ${meta.name} · Evolução ${evo}/${MAX_EVOLUTION}</div>
    </div>
    <div class="evo-path">${EVOLUTIONS.map((e) => {
    const stateCls = e.level < evo ? 'done' : e.level === evo ? 'current' : 'todo';
    return `<div class="evo-step ${stateCls}"><i>${e.level < evo ? icon('check') : e.level}</i><b>${e.cols}×${e.rows}</b><small>${e.plots}</small></div>`;
  }).join('')}</div>`;

  if (!maxed) {
    body += `<div class="section-title">${icon('clipboard')} Requisitos para a próxima evolução <small>+${nextPlots - shape.plots} novos terrenos</small></div>
      <div class="cost-list">
        ${costRow('coin', 'Moedas', have.coins, next.coins, '#ffd166')}
        ${costRow('alloy', 'Liga Estelar', have.alloy, next.alloy, '#9fd8ff')}
        ${costRow('crystal', 'Cristal Estelar', have.crystal, next.crystal, '#c9a8ff')}
        ${costRow('star', 'Nível do jogador', have.level, next.playerLevel, '#ff9ad5')}
      </div>
      <p class="panel-note">${icon('sparkle')} Ao evoluir, a estação cresce em uma explosão de energia estelar e os novos terrenos surgem com animação de construção.</p>`;
  } else {
    body += `<p class="panel-note">${icon('crown')} Sua estação já está no tamanho máximo! Continue evoluindo outras ilhas no Mundo.</p>`;
  }

  const foot = maxed
    ? `<button class="btn btn-block btn-ghost" type="button" data-action="open" data-panel="world">${icon('globe')} Explorar outras ilhas</button>`
    : `<div class="foot-info"><b>${formatNumber(next.coins)} moedas</b><span>+ ${next.alloy} ligas${next.crystal ? ` + ${next.crystal} cristais` : ''}</span></div>
       <button class="btn btn-lg btn-gold" type="button" data-action="evolve" data-island="${islandId}" ${status.ok ? '' : 'disabled'}>
         ${icon('sparkle')} EVOLUIR AGORA
       </button>`;

  return sheet({
    name: 'evolve', title: 'Evoluir Ilha', subtitle: `${meta.name} · ${shape.plots} terrenos`,
    iconName: 'upgrade', accent: 'gold', body, foot,
  });
};

/* ------------------------------- 3. MUNDO --------------------------------- */
PANELS.world = (state) => {
  const p = state.player;
  const crystals = state.inventory.materials.crystal || 0;
  const ownedCount = Object.keys(state.islands).length;

  const cards = ISLAND_LIST.map((meta) => {
    const owned = !!state.islands[meta.id];
    const active = state.activeIsland === meta.id;
    const levelOk = p.level >= meta.level;
    const coinsOk = p.coins >= meta.cost.coins;
    const crystalOk = crystals >= meta.cost.crystal;
    const can = levelOk && coinsOk && crystalOk;
    const gaps = [];
    if (!levelOk) gaps.push(`Nível ${meta.level}`);
    if (!coinsOk) gaps.push(`${formatNumber(meta.cost.coins)} moedas`);
    if (!crystalOk) gaps.push(`${meta.cost.crystal} cristais`);

    let action;
    if (owned) {
      action = active
        ? `<span class="pill mint">${icon('check')} Você está aqui</span>`
        : `<button class="btn btn-mint" type="button" data-action="go-island" data-island="${meta.id}">${icon('play')} Ir para esta ilha</button>`;
    } else {
      action = `<button class="btn ${can ? 'btn-gold' : 'btn-ghost'}" type="button" data-action="buy-island" data-island="${meta.id}" ${can ? '' : 'disabled'}>
          ${icon(can ? 'sparkle' : 'lock')} ${can ? 'Desbloquear ilha' : `Falta: ${gaps.join(' · ')}`}
        </button>`;
    }

    return `<article class="world-card card ${owned ? 'owned' : 'locked'} ${active ? 'active' : ''}" style="--wc:${meta.palette.glow}">
      <div class="world-art island-preview" style="--pp-glow:${meta.palette.glow}">
        ${islandPreview(meta, { size: 190 })}
        <span class="world-status ${active ? 'active' : owned ? 'owned' : 'locked'}">${active ? `${icon('star')} Ativa` : owned ? `${icon('check')} Possuída` : `${icon('lock')} Nível ${meta.level}`}</span>
      </div>
      <div class="world-info">
        <div class="world-head">
          <h3>${meta.name}</h3>
          <span class="world-sub">${meta.subtitle}</span>
        </div>
        <p class="world-desc">${meta.desc}</p>
        <div class="world-bonus">
          <span class="pill mint">${icon('leaf')} +${Math.round((meta.growth - 1) * 100)}% crescimento</span>
          <span class="pill gold">${icon('coin')} +${Math.round((meta.yield - 1) * 100)}% colheita</span>
          ${owned ? `<span class="pill violet">${icon('sparkle')} Evolução ${state.islands[meta.id].evolution}/${MAX_EVOLUTION}</span>` : ''}
        </div>
        ${owned ? '' : `<div class="world-cost">
          <span class="cost-chip ${coinsOk ? 'ok' : 'lack'}">${icon('coin')} ${formatNumber(meta.cost.coins)}</span>
          <span class="cost-chip ${crystalOk ? 'ok' : 'lack'}">${icon('crystal')} ${meta.cost.crystal} cristais</span>
          <span class="cost-chip ${levelOk ? 'ok' : 'lack'}">${icon('star')} Nível ${meta.level}</span>
        </div>`}
        <div class="world-actions">${action}</div>
      </div>
    </article>`;
  }).join('');

  const body = `<div class="info-strip">
      <span class="pill cyan">${icon('globe')} ${ownedCount}/${ISLAND_LIST.length} ilhas desbloqueadas</span>
      <span class="pill gold">${icon('coin')} ${formatNumber(p.coins)}</span>
      <span class="pill violet">${icon('crystal')} ${formatNumber(crystals)} cristais</span>
      <span class="strip-note">Cada ilha tem plantações, evolução e decoração independentes. Alterne entre elas quando quiser.</span>
    </div>
    <div class="world-grid">${cards}</div>`;

  return sheet({
    name: 'world', title: 'Mundo das Ilhas', subtitle: 'Descubra e cultive novos mundos',
    iconName: 'globe', accent: 'cyan', body,
  });
};

/* ------------------------------ 4. MISSÕES -------------------------------- */
const METRIC_ICON = {
  plant: 'seed', harvest: 'basket', water: 'droplet', earn: 'coin',
  evolve: 'upgrade', islands: 'globe', level: 'star', rare: 'crystal', plots: 'sparkle', upgrade: 'tools',
};

function missionRow(state, mission, kind) {
  const claimedList = kind === 'daily' ? state.missions.dailyClaimed : state.missions.permClaimed;
  const claimed = claimedList.includes(mission.id);
  const prog = Math.min(mission.target, missionProgress(state, mission));
  const done = prog >= mission.target;
  const pct = Math.round((prog / mission.target) * 100);
  let btn;
  if (claimed) btn = `<button class="btn btn-sm btn-ghost" type="button" disabled>${icon('check')} Coletado</button>`;
  else if (done) btn = `<button class="btn btn-sm btn-gold pulse-soft" type="button" data-action="claim-mission" data-kind="${kind}" data-mission="${mission.id}">${icon('gift')} Coletar</button>`;
  else btn = `<button class="btn btn-sm btn-ghost" type="button" disabled>${icon('clock')} Em curso</button>`;

  return `<article class="mission card ${claimed ? 'done' : ''} ${done && !claimed ? 'claimable' : ''}" style="--mc:${kind === 'daily' ? '#5ee6ff' : '#c9a8ff'}">
    <div class="mission-ic">${icon(METRIC_ICON[mission.metric] || 'star')}</div>
    <div class="mission-main">
      <div class="mission-top"><h4>${mission.title}</h4><span class="mission-prog">${prog}/${mission.target}</span></div>
      <p>${mission.desc}</p>
      <div class="bar thin ${done ? 'done' : ''}"><i style="--v:${pct}%"></i></div>
      <div class="mission-rewards">${rewardChips(mission.reward, true)}</div>
    </div>
    <div class="mission-action">${btn}</div>
  </article>`;
}

PANELS.missions = (state, opts) => {
  const tab = opts.tab || 'daily';
  const tabs = tabsBar('missions', tab, [['daily', 'Diárias', 'clock'], ['permanent', 'Permanentes', 'crown']]);
  const now = Date.now();
  const endOfDay = new Date(now);
  endOfDay.setHours(24, 0, 0, 0);
  const dailyLeft = endOfDay.getTime() - now;
  const list = tab === 'daily' ? DAILY_MISSIONS : PERMANENT_MISSIONS;
  const body = `${tabs}
    <div class="info-strip">
      ${tab === 'daily' ? `<span class="pill cyan">${icon('clock')} Renova em ${formatDuration(dailyLeft)}</span>` : `<span class="pill violet">${icon('crown')} Conquistas para sempre</span>`}
      <span class="strip-note">${tab === 'daily' ? 'As missões diárias zeram à meia-noite.' : 'As missões permanentes ficam disponíveis para sempre.'}</span>
    </div>
    <div class="mission-list">${list.map((m) => missionRow(state, m, tab)).join('')}</div>`;
  return sheet({
    name: 'missions', title: 'Missões', subtitle: tab === 'daily' ? 'Tarefas que renovam todos os dias' : 'Conquistas permanentes',
    iconName: 'missions', accent: 'cyan', body,
  });
};

/* ----------------------------- 5. RECOMPENSAS ----------------------------- */
function dailyReward(day) {
  return { coins: 120 * day, gems: day >= 3 ? Math.ceil(day / 2) : 0, energy: 10, xp: 10 * day };
}

PANELS.rewards = (state) => {
  const now = Date.now();
  const elapsed = now - (state.daily.lastClaim || 0);
  const available = !state.daily.lastClaim || elapsed >= DAILY_COOLDOWN_MS;
  const nextDay = (state.daily.streak % 7) + 1;
  const left = available ? 0 : DAILY_COOLDOWN_MS - elapsed;

  const days = Array.from({ length: 7 }, (_, i) => {
    const day = i + 1;
    const r = dailyReward(day);
    const claimed = day < nextDay;
    const isNext = day === nextDay;
    return `<div class="day-card card ${claimed ? 'claimed' : ''} ${isNext ? 'current' : ''}">
      <span class="day-tag">Dia ${day}</span>
      <div class="day-gift">${claimed ? icon('check') : day === 7 ? icon('crown') : icon('gift')}</div>
      <div class="day-rewards">
        <span class="dr coins">${icon('coin')} ${r.coins}</span>
        ${r.gems ? `<span class="dr gems">${icon('gem')} ${r.gems}</span>` : ''}
        <span class="dr xp">${icon('sparkle')} ${r.xp} XP</span>
        <span class="dr energy">${icon('bolt')} ${r.energy}</span>
      </div>
      ${isNext ? '<span class="day-badge">Próximo</span>' : ''}
    </div>`;
  }).join('');

  const body = `<div class="info-strip">
      <span class="pill pink">${icon('heart')} Sequência: ${plural(state.daily.streak, 'dia', 'dias')}</span>
      <span class="strip-note">Volte todos os dias para completar o ciclo de 7 presentes.</span>
    </div>
    <div class="days-grid">${days}</div>
    <p class="panel-note">${icon('info')} O ciclo recomeça depois do 7º dia. Se ficar mais de 48h sem coletar, a sequência reinicia.</p>`;

  const foot = available
    ? `<button class="btn btn-lg btn-gold btn-block" type="button" data-action="claim-daily">${icon('gift')} Coletar presente do dia ${nextDay}</button>`
    : `<button class="btn btn-lg btn-ghost btn-block" type="button" disabled>${icon('clock')} Próximo presente em ${formatTimeShort(left)}</button>`;

  return sheet({
    name: 'rewards', title: 'Presente Diário', subtitle: 'Recompensas por visitar sua fazenda',
    iconName: 'gift', accent: 'pink', body, foot,
  });
};

/* ------------------------------- 6. EVENTOS ------------------------------- */
PANELS.events = (state) => {
  const cards = EVENTS.map((ev) => {
    const claimed = state.missions.eventClaimed.includes(ev.id);
    const prog = Math.min(ev.target, eventProgress(state, ev));
    const done = prog >= ev.target;
    const pct = Math.round((prog / ev.target) * 100);
    return `<article class="event-card card ${claimed ? 'done' : ''}" style="--ec:${ev.icon === 'meteor' ? '#ff9f5a' : '#c9a8ff'}">
      <div class="event-banner">
        <span class="event-ic">${icon(ev.icon)}</span>
        <div><h3>${ev.name}</h3><p>${ev.desc}</p></div>
      </div>
      <div class="event-progress">
        <div class="mission-top"><span>Progresso semanal</span><b>${prog}/${ev.target}</b></div>
        <div class="bar ${done ? 'done' : ''}"><i style="--v:${pct}%"></i></div>
      </div>
      <div class="event-foot">
        ${rewardChips(ev.reward)}
        ${claimed ? `<span class="pill mint">${icon('check')} Recompensa coletada</span>`
    : `<button class="btn btn-sm ${done ? 'btn-gold pulse-soft' : 'btn-ghost'}" type="button" data-action="claim-event" data-event="${ev.id}" ${done ? '' : 'disabled'}>${icon(done ? 'gift' : 'clock')} ${done ? 'Coletar' : 'Em andamento'}</button>`}
      </div>
    </article>`;
  }).join('');
  return sheet({
    name: 'events', title: 'Eventos Cósmicos', subtitle: 'Acontecimentos especiais desta semana',
    iconName: 'star', accent: 'pink',
    body: `<div class="info-strip"><span class="pill gold">${icon('star')} Eventos da semana</span><span class="strip-note">Os eventos acompanham suas colheitas e moedas semanais.</span></div><div class="event-list">${cards}</div>`,
  });
};

/* ------------------------------- 7. AMIGOS -------------------------------- */
function friendRow(state, bot) {
  const sent = (state.gifts.ids || []).includes(bot.id);
  return `<article class="friend-row card">
    <span class="friend-avatar">${avatarHtml({ emoji: bot.emoji, name: bot.name })}</span>
    <div class="friend-info">
      <h4>${bot.name}</h4>
      <p>Nível ${bot.level} · ${plural(bot.islands, 'ilha', 'ilhas')} · ${plural(formatNumber(bot.harvest), 'colheita', 'colheitas')}</p>
    </div>
    <div class="friend-actions">
      <button class="btn btn-sm ${sent ? 'btn-ghost' : 'btn-pink'}" type="button" data-action="claim-gift" data-friend="${bot.id}" ${sent ? 'disabled' : ''}>${icon(sent ? 'check' : 'gift')} ${sent ? 'Enviado' : '+30'}</button>
      <button class="btn btn-sm btn-mint" type="button" data-action="visit" data-player="${bot.id}">${icon('eye')} Visitar</button>
    </div>
  </article>`;
}

PANELS.friends = (state) => {
  const friends = BOT_PLAYERS.slice(0, 8);
  const body = `<div class="info-strip">
      <span class="pill pink">${icon('gift')} Presentes diários: +30 moedas por amigo</span>
      <span class="strip-note">Visite as fazendas para ver como outros comandantes organizam suas ilhas.</span>
    </div>
    <div class="friend-list">${friends.map((b) => friendRow(state, b)).join('')}</div>
    <div class="section-title">${icon('users')} Convide seus amigos</div>
    <p class="panel-note">Chame amigos para o Space Farm pelo Telegram e monte uma rede de fazendas espaciais.</p>`;
  const foot = `<button class="btn btn-block btn-cyan" type="button" data-action="share-game">${icon('send')} Convidar amigos</button>`;
  return sheet({
    name: 'friends', title: 'Amigos', subtitle: 'Presentes diários e visitas às fazendas',
    iconName: 'users', accent: '', body, foot,
  });
};

/* ------------------------------- 8. RANKING ------------------------------- */
const RANK_TABS = [
  ['global', 'Global', 'trophy'],
  ['weekly', 'Semanal', 'star'],
  ['wealth', 'Riqueza', 'coin'],
  ['islands', 'Ilhas', 'globe'],
  ['crops', 'Plantações', 'leaf'],
];

function rankMetric(type, r) {
  switch (type) {
    case 'weekly': return (r.weeklyHarvest || 0) * 1000 + (r.level || 1);
    case 'wealth': return (r.coins || 0);
    case 'islands': return (r.islands || 0) * 1e12 + (r.coins || 0);
    case 'crops': return (r.harvest || 0) * 1000 + (r.level || 1);
    default: return (r.level || 1) * 1000000 + (r.harvest || 0);
  }
}

function rankValue(type, r) {
  switch (type) {
    case 'weekly': return `${formatNumber(r.weeklyHarvest || 0)} colheitas`;
    case 'wealth': return `${formatNumber(r.coins || 0)} moedas`;
    case 'islands': return `${r.islands || 1} ilha${(r.islands || 1) > 1 ? 's' : ''}`;
    case 'crops': return `${formatNumber(r.harvest || 0)} colheitas`;
    default: return `Nível ${r.level || 1}`;
  }
}

function getRankedRows(state, type) {
  const me = {
    id: state.player.id, name: state.player.name, avatarUrl: state.player.avatarUrl,
    emoji: '', level: state.player.level, coins: state.player.coins,
    islands: Object.keys(state.islands).length, harvest: state.stats.harvested,
    weeklyHarvest: state.stats.week.harvest, plots: state.stats.maxPlots, isMe: true,
  };
  const map = new Map();
  for (const b of BOT_PLAYERS) map.set(b.id, { ...b });
  if (rankingRows) {
    for (const r of rankingRows) {
      map.set(String(r.id), { ...r, isMe: String(r.id) === String(me.id) || r.id === state.player.id });
    }
  }
  map.set(me.id, me);
  const rows = [...map.values()];
  rows.sort((a, b) => rankMetric(type, b) - rankMetric(type, a));
  return rows.map((r, i) => ({ ...r, rank: i + 1, isMe: r.id === me.id }));
}

function rankRowHtml(type, r, avatarResolver) {
  const medal = r.rank === 1 ? 'g' : r.rank === 2 ? 's' : r.rank === 3 ? 'b' : '';
  return `<button class="rank-row ${r.isMe ? 'me' : ''} ${medal ? `top top-${medal}` : ''}" type="button" data-action="open-player" data-player="${escapeHtml(r.id)}">
    <span class="rank-pos">${r.rank <= 3 ? icon('trophy') : r.rank}</span>
    <span class="rank-avatar">${avatarResolver(r)}</span>
    <span class="rank-main">
      <span class="rank-name">${escapeHtml(r.name || 'Comandante')}${r.isMe ? '<em>Você</em>' : ''}</span>
      <span class="rank-sub">Nível ${r.level || 1} · ${r.islands || 1} ilha${(r.islands || 1) > 1 ? 's' : ''}</span>
    </span>
    <span class="rank-val">${rankValue(type, r)}</span>
  </button>`;
}

PANELS.ranking = (state, opts, ctx) => {
  const tab = opts.tab || 'global';
  const tabs = tabsBar('ranking', tab, RANK_TABS);
  let body = `${tabs}<div class="rank-summary" id="rank-summary"></div>`;

  if (store.mode === 'online' && !rankingRows && !rankingError) {
    body += `<div class="rank-loading"><div class="skeleton-row"></div><div class="skeleton-row"></div><div class="skeleton-row"></div><div class="skeleton-row"></div><div class="skeleton-row"></div></div>`;
  } else {
    const rows = getRankedRows(state, tab);
    const meRow = rows.find((r) => r.isMe);
    const top3 = rows.slice(0, 3);
    body += `<div class="podium">
        ${[1, 0, 2].map((i) => {
    const r = top3[i];
    if (!r) return '';
    return `<div class="podium-item place-${r.rank}">
            <span class="podium-avatar">${avatarHtml(r)}</span>
            <span class="podium-name">${escapeHtml(r.name || 'Comandante')}</span>
            <span class="podium-bar"><b>${r.rank}</b><small>${rankValue(tab, r)}</small></span>
          </div>`;
  }).join('')}
      </div>
      <div class="rank-list">${rows.map((r) => rankRowHtml(tab, r, (x) => avatarHtml(x))).join('')}</div>`;
    if (meRow) {
      // posição do jogador aparece fixa no rodapé
    }
    if (rankingError) body += `<p class="panel-note">${icon('alert')} Não foi possível atualizar o ranking online agora. Mostrando resultados locais.</p>`;
  }

  const meRowFinal = getRankedRows(state, tab).find((r) => r.isMe);
  const foot = meRowFinal ? `<div class="rank-mypos"><span class="rank-pos-badge">#${meRowFinal.rank}</span><span>Sua posição · ${rankValue(tab, meRowFinal)}</span></div>
    <button class="btn btn-ghost btn-sm" type="button" data-action="rank-refresh" aria-label="Atualizar ranking">${icon('refresh')}</button>` : '';

  return sheet({
    name: 'ranking', title: 'Ranking Galáctico', subtitle: 'Sua posição entre os comandantes',
    iconName: 'trophy', accent: 'gold', body, foot,
  });
};

async function loadRanking() {
  if (rankingLoading) return;
  rankingLoading = true;
  rankingError = null;
  lastRankFetch = Date.now();
  try {
    if (store.mode === 'online') {
      const res = await api.leaderboard();
      rankingRows = Array.isArray(res.rows) ? res.rows : [];
    } else {
      rankingRows = null;
    }
  } catch (err) {
    rankingError = err.message || 'offline';
    if (!rankingRows) rankingRows = null;
  } finally {
    rankingLoading = false;
  }
  if (current && current.name === 'ranking') renderPanel();
}

/* -------------------------------- 9. PERFIL ------------------------------- */
function ownProfileBody(state, opts, ctx) {
  const p = state.player;
  const s = state.stats;
  const need = xpNeeded(state);
  const pct = Math.min(100, Math.round((p.xp / need) * 100));
  const islandsOwned = Object.keys(state.islands);
  const permDone = PERMANENT_MISSIONS.filter((m) => state.missions.permClaimed.includes(m.id)).length;
  const dailyDone = DAILY_MISSIONS.filter((m) => state.missions.dailyClaimed.includes(m.id)).length;

  const renameRow = opts.editing
    ? `<div class="rename-row">
        <input class="text-input" id="rename-input" maxlength="20" value="${escapeHtml(p.name)}" placeholder="Seu nome" aria-label="Nome do jogador">
        <button class="btn btn-sm btn-mint" type="button" data-action="rename-save">${icon('check')} Salvar</button>
        <button class="btn btn-sm btn-ghost" type="button" data-action="rename-cancel">${icon('x')}</button>
      </div>`
    : '';

  return `
    <div class="profile-hero card">
      <div class="profile-avatar big">${avatarHtml(p)}</div>
      <div class="profile-id">
        <h3>${escapeHtml(p.name)}</h3>
        <p>${p.username ? `@${escapeHtml(p.username)} · ` : ''}Comandante desde ${new Date(p.createdAt).toLocaleDateString('pt-BR')}</p>
        <div class="profile-level">
          <span class="pill gold">${icon('star')} Nível ${p.level}</span>
          <div class="bar thin" style="flex:1"><i style="--v:${pct}%"></i></div>
          <span class="xp-text">${p.xp}/${need} XP</span>
        </div>
      </div>
      ${opts.editing ? '' : `<button class="icon-btn sm" type="button" data-action="rename-edit" aria-label="Editar nome">${icon('edit')}</button>`}
    </div>
    ${renameRow}
    <div class="section-title">${icon('sparkle')} Estatísticas</div>
    <div class="stat-grid">
      <div class="stat card"><b>${formatNumber(s.harvested)}</b><span>Colheitas</span></div>
      <div class="stat card"><b>${formatNumber(s.planted)}</b><span>Plantios</span></div>
      <div class="stat card"><b>${formatNumber(s.coinsEarned)}</b><span>Moedas ganhas</span></div>
      <div class="stat card"><b>${islandsOwned.length}/${ISLAND_LIST.length}</b><span>Ilhas</span></div>
      <div class="stat card"><b>${s.maxPlots}</b><span>Maior fazenda</span></div>
      <div class="stat card"><b>${formatNumber(s.rare)}</b><span>Plantas raras</span></div>
      <div class="stat card"><b>${s.evolutions}</b><span>Evoluções</span></div>
      <div class="stat card"><b>${s.upgrades}</b><span>Melhorias</span></div>
    </div>
    <div class="section-title">${icon('globe')} Minhas ilhas <small>${plural(islandsOwned.length, 'desbloqueada', 'desbloqueadas')}</small></div>
    <div class="island-chips">
      ${islandsOwned.map((id) => {
    const meta = ISLANDS[id];
    const isl = state.islands[id];
    const active = state.activeIsland === id;
    return `<button class="island-chip card ${active ? 'active' : ''}" type="button" data-action="go-island" data-island="${id}" style="--ic:${meta.palette.glow}">
          <span class="island-chip-dot"></span>
          <span class="island-chip-main"><b>${meta.name}</b><small>Evolução ${isl.evolution} · ${isl.plots.length} terrenos · ${isl.plots.filter(Boolean).length} plantados</small></span>
          ${active ? `<span class="tag" style="--tag-color:#7cf2b0">Ativa</span>` : icon('chevronRight')}
        </button>`;
  }).join('')}
    </div>
    <div class="section-title">${icon('trophy')} Conquistas</div>
    <div class="achievement-row">
      <span class="pill violet">${icon('missions')} Diárias hoje: ${dailyDone}/${DAILY_MISSIONS.length}</span>
      <span class="pill gold">${icon('crown')} Permanentes: ${permDone}/${PERMANENT_MISSIONS.length}</span>
      <span class="pill mint">${icon('clock')} Sequência: ${plural(state.daily.streak, 'dia', 'dias')}</span>
    </div>`;
}

function publicProfileBody(state, opts) {
  const id = opts.playerId;
  const cached = profileCache.get(id);
  const bot = BOT_PLAYERS.find((b) => b.id === id);
  const data = bot ? botProfile(bot) : cached?.data;
  if (!data) {
    if (cached?.error) {
      return `<div class="empty-state"><span class="big">📡</span><b>Não foi possível carregar este perfil.</b><small>${escapeHtml(cached.error)}</small><button class="btn btn-sm btn-ghost" type="button" data-action="open-player" data-player="${escapeHtml(id)}">${icon('refresh')} Tentar novamente</button></div>`;
    }
    return `<div class="empty-state"><span class="big">🔭</span><b>Buscando comandante...</b></div>`;
  }
  const islands = data.islandsOwned || ISLAND_LIST.slice(0, data.islands || 1).map((x) => x.id);
  return `
    <div class="profile-hero card">
      <div class="profile-avatar big">${avatarHtml({ ...data, emoji: data.emoji || '' })}</div>
      <div class="profile-id">
        <h3>${escapeHtml(data.name)}</h3>
        <p>${data.username ? `@${escapeHtml(data.username)} · ` : ''}Comandante espacial</p>
        <div class="profile-level">
          <span class="pill gold">${icon('star')} Nível ${data.level || 1}</span>
          <span class="pill cyan">${icon('globe')} ${plural(data.islands || 1, 'ilha', 'ilhas')}</span>
          <span class="pill mint">${icon('basket')} ${formatNumber(data.harvest || 0)} colheitas</span>
        </div>
      </div>
    </div>
    <div class="section-title">${icon('sparkle')} Estatísticas públicas</div>
    <div class="stat-grid">
      <div class="stat card"><b>${formatNumber(data.harvest || 0)}</b><span>Colheitas</span></div>
      <div class="stat card"><b>${formatNumber(data.plots || 9)}</b><span>Terrenos</span></div>
      <div class="stat card"><b>${formatNumber(data.weeklyHarvest || 0)}</b><span>Semana</span></div>
      <div class="stat card"><b>${formatNumber(data.rare || 0)}</b><span>Raras</span></div>
      <div class="stat card"><b>${formatNumber(data.coins || 0)}</b><span>Moedas</span></div>
      <div class="stat card"><b>${data.islands || 1}</b><span>Ilhas</span></div>
    </div>
    <div class="section-title">${icon('globe')} Ilhas visitadas</div>
    <div class="island-chips">
      ${islands.map((iid) => {
    const meta = ISLANDS[iid];
    if (!meta) return '';
    return `<span class="island-chip card" style="--ic:${meta.palette.glow}"><span class="island-chip-dot"></span><span class="island-chip-main"><b>${meta.name}</b><small>${meta.subtitle}</small></span></span>`;
  }).join('')}
    </div>`;
}

function profileFoot(state, opts) {
  if (opts.playerId && opts.playerId !== state.player.id) {
    const bot = BOT_PLAYERS.find((b) => b.id === opts.playerId);
    const cached = profileCache.get(opts.playerId);
    const ready = bot || cached?.data;
    return `<button class="btn btn-block btn-mint" type="button" data-action="visit" data-player="${escapeHtml(opts.playerId)}" ${ready ? '' : 'disabled'}>${icon('eye')} Visitar fazenda</button>`;
  }
  return `<button class="btn btn-ghost" type="button" data-action="open" data-panel="settings" aria-label="Ajustes">${icon('gear')}</button>
    <button class="btn btn-block btn-cyan" type="button" data-action="share-game">${icon('send')} Convidar amigos</button>`;
}

PANELS.profile = (state, opts) => {
  const isOther = opts.playerId && opts.playerId !== state.player.id;
  const bot = isOther ? BOT_PLAYERS.find((b) => b.id === opts.playerId) : null;
  const cached = isOther ? profileCache.get(opts.playerId) : null;
  const other = isOther ? (bot ? botProfile(bot) : cached?.data) : null;
  const title = isOther ? (other ? escapeHtml(other.name) : 'Perfil do Comandante') : 'Meu Perfil';
  const subtitle = isOther ? 'Perfil público' : 'Sua jornada pela galáxia';
  const body = isOther ? publicProfileBody(state, opts) : ownProfileBody(state, opts);
  return sheet({
    name: 'profile', title, subtitle, iconName: 'user', accent: '',
    body, foot: profileFoot(state, opts),
  });
};

/* -------------------------------- 10. VISITA ------------------------------ */
function safeDecorList(profile) {
  return profile.islandsPublic || profile.islands || {};
}

function visitFarm(profile, islandId) {
  const islands = safeDecorList(profile);
  const ids = Object.keys(islands);
  const active = islandId && islands[islandId] ? islandId : (islands[profile.activeIsland] ? profile.activeIsland : ids[0]);
  if (!active) return null;
  const normalized = {};
  for (const [id, isl] of Object.entries(islands)) {
    normalized[id] = { evolution: isl.evolution || 1, plots: isl.plots || [], decor: isl.decor || [] };
  }
  return {
    player: { id: profile.id, name: profile.name, level: profile.level },
    activeIsland: active,
    islands: normalized,
    stats: profile.stats || {},
  };
}

PANELS.visit = (state, opts, ctx) => {
  const id = opts.playerId;
  const bot = BOT_PLAYERS.find((b) => b.id === id);
  const profile = bot ? botProfile(bot) : visitCache.get(id)?.data;
  const error = !bot ? visitCache.get(id)?.error : null;

  if (!profile) {
    const body = error
      ? `<div class="empty-state"><span class="big">📡</span><b>Não foi possível visitar agora.</b><small>${escapeHtml(error)}</small></div>`
      : `<div class="empty-state"><span class="big">🛸</span><b>Viajando até a fazenda...</b></div>`;
    return sheet({
      name: 'visit', title: 'Visita Espacial', subtitle: 'Preparando a nave...', iconName: 'rocket', accent: 'cyan', body,
      foot: `<button class="btn btn-block btn-ghost" type="button" data-action="close-modal">${icon('arrowLeft')} Voltar</button>`,
    });
  }

  const islandsMap = bot ? botFarm(bot, opts.islandId).islands : safeDecorList(profile);
  const ids = Object.keys(islandsMap);
  const islandId = opts.islandId && islandsMap[opts.islandId] ? opts.islandId : Object.keys(safeDecorList(profile))[0] || 'terra';
  const farm = bot ? botFarm(bot, islandId) : visitFarm(profile, islandId);
  const built = farm ? buildStage(farm, farm.activeIsland) : null;
  const meta = ISLANDS[islandId];

  const body = `
    <div class="visit-head">
      <span class="friend-avatar big">${avatarHtml({ ...profile, emoji: profile.emoji || '' })}</span>
      <div class="visit-who">
        <h3>${escapeHtml(profile.name)}</h3>
        <p>Nível ${profile.level} · ${plural(ids.length, 'ilha', 'ilhas')} · ${plural(formatNumber(profile.harvest || 0), 'colheita', 'colheitas')}</p>
      </div>
      <span class="pill gold">${icon('eye')} Visitando</span>
    </div>
    ${built ? `<div class="visit-stage" id="visit-stage">${built.html}</div>` : '<div class="empty-state">Esta fazenda ainda não tem ilhas públicas.</div>'}
    <div class="visit-islands">${ids.map((iid) => {
    const m = ISLANDS[iid];
    if (!m) return '';
    return `<button class="chip-btn ${iid === islandId ? 'active' : ''}" type="button" data-action="visit-island" data-island="${iid}" data-player="${escapeHtml(id)}">${icon('globe')} ${m.name}</button>`;
  }).join('')}</div>
    <div class="visit-meta">
      <span class="pill mint">${icon('leaf')} +${Math.round(((meta?.growth || 1) - 1) * 100)}% crescimento</span>
      <span class="pill gold">${icon('coin')} +${Math.round(((meta?.yield || 1) - 1) * 100)}% colheita</span>
      <span class="pill violet">${icon('sparkle')} ${islandsMap[islandId]?.plots?.filter(Boolean).length || 0} plantas</span>
    </div>
    <p class="panel-note">${icon('info')} Você está apenas visitando. Nada do que acontece aqui altera a sua fazenda.</p>`;

  return sheet({
    name: 'visit', title: `Fazenda de ${escapeHtml(profile.name)}`, subtitle: `${meta?.name || 'Ilha'} · modo visita`,
    iconName: 'eye', accent: 'cyan', body,
    foot: `<button class="btn btn-ghost" type="button" data-action="open" data-panel="ranking">${icon('trophy')} Ranking</button>
      <button class="btn btn-block btn-mint" type="button" data-action="close-modal">${icon('home')} Voltar para minha fazenda</button>`,
  });
};

/* ------------------------------- 11. MERCADO ------------------------------ */
PANELS.market = (state) => {
  const m = state.inventory.materials || {};
  const gems = state.player.gems;
  const rows = MATERIAL_LIST.map((mat) => {
    const have = m[mat.id] || 0;
    const sell = MARKET.sell[mat.id];
    const buy = MARKET.buy[mat.id];
    return `<article class="mat-row card">
      <span class="mat-ic" style="--mc:${mat.color}">${matIcon(mat.id)}</span>
      <div class="mat-info">
        <h4>${mat.name} <b class="mat-qty">${formatNumber(have)}</b></h4>
        <p>${mat.desc}</p>
        <div class="mat-prices">
          <span class="mini">${icon('coin')} Venda: ${sell} moedas / un.</span>
          <span class="mini">${icon('gem')} Compra: ${buy} gemas / un.</span>
        </div>
      </div>
      <div class="mat-actions">
        <div class="mat-group">
          <button class="btn btn-sm btn-gold" type="button" data-action="trade" data-material="${mat.id}" data-dir="sell" data-qty="1" ${have >= 1 ? '' : 'disabled'}>Vender 1</button>
          <button class="btn btn-sm btn-gold" type="button" data-action="trade" data-material="${mat.id}" data-dir="sell" data-qty="10" ${have >= 10 ? '' : 'disabled'}>Vender 10</button>
        </div>
        <div class="mat-group">
          <button class="btn btn-sm btn-cyan" type="button" data-action="trade" data-material="${mat.id}" data-dir="buy" data-qty="1" ${gems >= buy ? '' : 'disabled'}>${icon('gem')} ${buy} · Comprar 1</button>
          <button class="btn btn-sm btn-cyan" type="button" data-action="trade" data-material="${mat.id}" data-dir="buy" data-qty="10" ${gems >= buy * 10 ? '' : 'disabled'}>${icon('gem')} ${buy * 10} · 10x</button>
        </div>
      </div>
    </article>`;
  }).join('');

  const body = `<div class="info-strip">
      <span class="pill cyan">${icon('gem')} ${formatNumber(gems)} gemas</span>
      <span class="pill gold">${icon('coin')} ${formatNumber(state.player.coins)} moedas</span>
      <span class="strip-note">Venda materiais das colheitas por moedas ou compre com gemas.</span>
    </div>
    <div class="mat-list">${rows}</div>
    <div class="section-title">${icon('gem')} Câmbio de gemas</div>
    <div class="exchange card">
      <div class="exchange-info"><b>Comprar gemas com moedas</b><small>1 gema = ${formatNumber(GEM_COIN_RATE * 20)} moedas</small></div>
      <div class="exchange-btns">
        <button class="btn btn-sm btn-gold" type="button" data-action="buy-gems" data-qty="1" ${state.player.coins >= GEM_COIN_RATE * 20 ? '' : 'disabled'}>${icon('gem')} 1</button>
        <button class="btn btn-sm btn-gold" type="button" data-action="buy-gems" data-qty="5" ${state.player.coins >= GEM_COIN_RATE * 100 ? '' : 'disabled'}>${icon('gem')} 5</button>
      </div>
    </div>`;

  return sheet({
    name: 'market', title: 'Mercado Estelar', subtitle: 'Troque materiais e recursos com segurança',
    iconName: 'store', accent: 'pink', body,
  });
};

/* -------------------------------- 12. OURO -------------------------------- */
PANELS.gold = (state) => {
  const p = state.player;
  const eMax = energyMax(state);
  const wMax = waterMax(state);
  const ePct = Math.round((p.energy / eMax) * 100);
  const wPct = Math.round((p.water / wMax) * 100);
  const gemRate = GEM_COIN_RATE * 20;

  const body = `
    <div class="wallet-row">
      <div class="wallet card"><span class="wallet-ic gold">${icon('coin')}</span><b>${formatNumber(p.coins)}</b><small>Moedas</small></div>
      <div class="wallet card"><span class="wallet-ic cyan">${icon('gem')}</span><b>${formatNumber(p.gems)}</b><small>Gemas</small></div>
      <div class="wallet card"><span class="wallet-ic mint">${icon('bolt')}</span><b>${p.energy}/${eMax}</b><small>Energia</small></div>
      <div class="wallet card"><span class="wallet-ic blue">${icon('droplet')}</span><b>${p.water}/${wMax}</b><small>Água</small></div>
    </div>

    <div class="section-title">${icon('gem')} Câmbio de gemas <small>1 gema = ${formatNumber(gemRate)} moedas</small></div>
    <div class="gold-packs">
      ${[1, 5, 15].map((qty) => {
    const cost = gemRate * qty;
    const can = p.coins >= cost;
    return `<button class="gold-pack card ${can ? '' : 'locked'}" type="button" data-action="buy-gems" data-qty="${qty}" ${can ? '' : 'disabled'}>
          <span class="gp-gem">${icon('gem')}</span>
          <b>+${qty} gema${qty > 1 ? 's' : ''}</b>
          <span class="gp-cost">${icon('coin')} ${formatNumber(cost)}</span>
        </button>`;
  }).join('')}
    </div>

    <div class="section-title">${icon('bolt')} Recarregar recursos</div>
    <div class="refill-list">
      <article class="refill card">
        <span class="wallet-ic mint">${icon('bolt')}</span>
        <div class="refill-info">
          <h4>Energia completa</h4>
          <p>Plantar consome 1 de energia. A energia se regenera sozinha com o tempo.</p>
          <div class="bar thin mint"><i style="--v:${ePct}%"></i></div>
        </div>
        <button class="btn btn-sm ${p.energy < eMax && p.gems >= ENERGY_GEM_REFILL ? 'btn-gold' : 'btn-ghost'}" type="button" data-action="refill-energy" ${p.energy < eMax && p.gems >= ENERGY_GEM_REFILL ? '' : 'disabled'}>
          ${p.energy >= eMax ? 'Cheia' : `${icon('gem')} ${ENERGY_GEM_REFILL}`}
        </button>
      </article>
      <article class="refill card">
        <span class="wallet-ic blue">${icon('droplet')}</span>
        <div class="refill-info">
          <h4>Água completa</h4>
          <p>Regar acelera o crescimento em 18%. A água se regenera com o tempo.</p>
          <div class="bar thin cyan"><i style="--v:${wPct}%"></i></div>
        </div>
        <button class="btn btn-sm ${p.water < wMax && p.gems >= 3 ? 'btn-gold' : 'btn-ghost'}" type="button" data-action="refill-water" ${p.water < wMax && p.gems >= 3 ? '' : 'disabled'}>
          ${p.water >= wMax ? 'Cheia' : `${icon('gem')} 3`}
        </button>
      </article>
    </div>
    <p class="panel-note">${icon('info')} Ganhe gemas subindo de nível, completando missões, eventos e presentes diários.</p>`;

  return sheet({
    name: 'gold', title: 'Cofre de Ouro', subtitle: 'Gemas, energia e água para sua fazenda',
    iconName: 'gold', accent: 'gold', body,
  });
};

/* ------------------------------ 13. OFICINAS ------------------------------ */
PANELS.upgrades = (state) => sheet({
  name: 'upgrades', title: 'Oficinas Orbitais', subtitle: 'Melhorias permanentes para todas as ilhas',
  iconName: 'tools', accent: 'cyan', body: upgradesPanelBody(state),
});

/* ------------------------------ 14. MENSAGENS ----------------------------- */
PANELS.messages = (state) => {
  const read = state.messages.read || [];
  const unread = INBOX.filter((m) => !read.includes(m.id)).length;
  const body = `<div class="info-strip">
      <span class="pill ${unread ? 'pink' : 'mint'}">${icon('chat')} ${unread ? `${plural(unread, 'não lida', 'não lidas')}` : 'Tudo lido'}</span>
      <span class="strip-note">Avisos, dicas e novidades da estação orbital.</span>
    </div>
    <div class="msg-list">${INBOX.map((m) => `<article class="msg-card card ${read.includes(m.id) ? '' : 'unread'}">
      <span class="msg-ic">${icon(m.icon)}</span>
      <div class="msg-main">
        <div class="msg-top"><h4>${m.title}</h4><span class="tag" style="--tag-color:${m.tag === 'Sistema' ? '#8eeeff' : '#ffd166'}">${m.tag}</span></div>
        <p>${m.body}</p>
      </div>
    </article>`).join('')}</div>`;
  return sheet({
    name: 'messages', title: 'Central de Mensagens', subtitle: 'Dicas e avisos da Space Farm',
    iconName: 'chat', accent: 'cyan', body,
  });
};

/* ----------------------------- 15. CONFIGURAÇÕES -------------------------- */
function toggleRow({ action, iconName, title, desc, on, accent = '' }) {
  return `<button class="toggle-row card ${on ? 'on' : ''}" type="button" data-action="${action}" role="switch" aria-checked="${on}">
    <span class="toggle-ic ${accent}">${icon(iconName)}</span>
    <span class="toggle-text"><b>${title}</b><small>${desc}</small></span>
    <span class="switch"><i></i></span>
  </button>`;
}

PANELS.settings = (state, opts) => {
  const s = state.settings || {};
  const muted = !!s.muted;
  const modeLabel = store.mode === 'online' ? 'Online · salvo no servidor' : store.mode === 'offline' ? 'Offline · sincroniza depois' : 'Local · salvo neste aparelho';
  const p = state.player;
  const resetZone = store.mode === 'online'
    ? `<p class="panel-note">${icon('info')} Seu progresso está salvo na sua conta. Para recomeçar do zero, fale com o suporte do bot.</p>`
    : opts.confirmReset
      ? `<div class="danger-box card">
          <b>${icon('alert')} Tem certeza?</b>
          <p>Todo o progresso local (moedas, ilhas, plantas e missões) será apagado. Não há como desfazer.</p>
          <div class="danger-actions">
            <button class="btn btn-sm btn-ghost" type="button" data-action="reset-cancel">Cancelar</button>
            <button class="btn btn-sm btn-danger" type="button" data-action="reset-confirm">${icon('trash')} Apagar tudo</button>
          </div>
        </div>`
      : `<button class="btn btn-block btn-danger" type="button" data-action="reset-ask">${icon('trash')} Reiniciar progresso local</button>`;

  const musicPct = Math.round((s.music ?? 0.45) * 100);
  const sfxPct = Math.round((s.sfx ?? 0.7) * 100);
  const body = `
    <div class="section-title">${icon('music')} Áudio</div>
    <div class="settings-group card">
      <div class="slider-row">
        <span class="slider-head"><span class="slider-ic">${icon('music')}</span><b>Música ambiente</b><span class="range-val" id="val-music">${musicPct}%</span></span>
        <input class="range" type="range" min="0" max="100" step="1" value="${musicPct}" style="--p:${musicPct}%" data-setting="music" aria-label="Volume da música">
      </div>
      <div class="slider-row">
        <span class="slider-head"><span class="slider-ic">${icon('volume')}</span><b>Efeitos sonoros</b><span class="range-val" id="val-sfx">${sfxPct}%</span></span>
        <input class="range" type="range" min="0" max="100" step="1" value="${sfxPct}" style="--p:${sfxPct}%" data-setting="sfx" aria-label="Volume dos efeitos sonoros">
      </div>
      ${toggleRow({ action: 'toggle-mute', iconName: muted ? 'mute' : 'volume', title: 'Silenciar tudo', desc: 'Desliga música e efeitos neste aparelho', on: muted, accent: 'pink' })}
    </div>

    <div class="section-title">${icon('sparkle')} Experiência</div>
    <div class="settings-group">
      ${toggleRow({ action: 'toggle-reduced', iconName: 'leaf', title: 'Reduzir animações', desc: 'Menos efeitos para aparelhos mais simples', on: !!s.reducedMotion, accent: 'mint' })}
    </div>

    <div class="section-title">${icon('user')} Conta</div>
    <div class="account-card card">
      <div class="account-row"><span>Comandante</span><b>${escapeHtml(p.name)}</b></div>
      ${p.username ? `<div class="account-row"><span>Telegram</span><b>@${escapeHtml(p.username)}</b></div>` : ''}
      <div class="account-row"><span>ID</span><b class="mono">${escapeHtml(String(p.id).slice(0, 18))}${String(p.id).length > 18 ? '…' : ''}</b></div>
      <div class="account-row"><span>Salvamento</span><b>${icon(store.mode === 'online' ? 'wifi' : 'wifiOff')} ${modeLabel}</b></div>
      <div class="account-row"><span>Versão</span><b>1.0.0 · Space Farm</b></div>
    </div>

    <div class="section-title">${icon('send')} Jogo</div>
    <div class="settings-actions">
      <button class="btn btn-cyan" type="button" data-action="share-game">${icon('send')} Convidar amigos</button>
      <button class="btn btn-ghost" type="button" data-action="tutorial-open">${icon('info')} Ver tutorial</button>
      ${telegram.isTelegram ? `<button class="btn btn-ghost" type="button" data-action="close-app">${icon('x')} Fechar Mini App</button>` : ''}
    </div>

    <div class="section-title">${icon('alert')} Zona de risco</div>
    ${resetZone}

    <p class="panel-note center">${icon('heart')} Space Farm · feito com carinho para o cosmos 🌌</p>`;

  return sheet({
    name: 'settings', title: 'Ajustes', subtitle: 'Som, acessibilidade e conta',
    iconName: 'gear', accent: '', body,
  });
};

/* --------------------------- 16. SELETOR DE SEMENTE ----------------------- */
PANELS.seed = (state, opts) => {
  const islandId = opts.islandId || state.activeIsland;
  const island = state.islands[islandId];
  const meta = ISLANDS[islandId];
  const plotIdx = Number(opts.plot ?? -1);
  const plotExists = plotIdx >= 0 && plotIdx < island.plots.length;
  const occupied = plotExists && !!island.plots[plotIdx];
  const p = state.player;
  const inv = state.inventory.seeds || {};
  const selectedId = opts.crop || 'broto';
  const selected = CROPS[selectedId] || CROPS.broto;

  const growth = growthMultiplier(state, islandId);
  const ymult = yieldMultiplier(state, islandId);

  const pickerCards = CROP_LIST.map((crop) => {
    const locked = p.level < crop.level;
    const stock = inv[crop.id] || 0;
    const sel = crop.id === selected.id;
    const rar = RARITY[crop.rarity];
    return `<button class="pick-card card ${locked ? 'locked' : ''} ${sel ? 'selected' : ''}" type="button" data-action="pick-crop" data-crop="${crop.id}" ${locked ? 'disabled' : ''} style="--rc:${rar.color}; --rc-glow:${rar.glow}">
      <span class="pick-art">${cropSprite(crop, 3, { size: 58 })}</span>
      <span class="pick-name">${crop.name}</span>
      <span class="pick-meta">${icon('clock')} ${formatDuration((crop.growSec * 1000) / growth)}</span>
      <span class="pick-price">${stock > 0 ? `${icon('seed')} ${stock} no estoque` : `${icon('coin')} ${crop.seedPrice}`}</span>
      ${locked ? `<span class="pick-lock">${icon('lock')} Nv ${crop.level}</span>` : ''}
      ${sel ? `<span class="pick-check">${icon('check')}</span>` : ''}
    </button>`;
  }).join('');

  const dur = Math.round((selected.growSec * 1000) / growth);
  const stock = inv[selected.id] || 0;
  const useStock = stock > 0;
  const estCoins = Math.max(1, Math.round(selected.sell * ymult * (1 + (p.level - 1) * 0.01)));
  const locked = p.level < selected.level;
  const canPay = useStock || p.coins >= selected.seedPrice;
  const hasEnergy = p.energy >= 1;
  const canPlant = plotExists && !occupied && !locked && canPay && hasEnergy;
  const rar = RARITY[selected.rarity];

  let blockReason = '';
  if (occupied) blockReason = 'Este terreno já está ocupado.';
  else if (locked) blockReason = `Alcance o nível ${selected.level} para plantar ${selected.name}.`;
  else if (!hasEnergy) blockReason = 'Sem energia. Recarregue no Cofre de Ouro.';
  else if (!canPay) blockReason = 'Moedas insuficientes para esta semente.';

  const body = `
    <div class="picker-selected card" style="--rc:${rar.color}; --rc-glow:${rar.glow}">
      <div class="picker-art">${cropSprite(selected, 3, { size: 96 })}</div>
      <div class="picker-info">
        <div class="seed-name-row">
          <h3>${selected.name}</h3>
          <span class="tag" style="--tag-color:${rar.color}">${rar.label}</span>
        </div>
        <p>${selected.desc}</p>
        <div class="picker-stats">
          <span class="mini">${icon('clock')} ${formatDuration(dur)}</span>
          <span class="mini">${icon('coin')} ~${formatNumber(estCoins)} na colheita</span>
          <span class="mini">${icon('sparkle')} +${selected.xp} XP</span>
        </div>
        <div class="picker-cost">
          ${useStock
    ? `<span class="pill mint">${icon('seed')} Usa 1 semente do estoque (${stock})</span>`
    : `<span class="pill gold">${icon('coin')} ${formatNumber(selected.seedPrice)} moedas por semente</span>`}
          <span class="pill ${hasEnergy ? 'mint' : 'red'}">${icon('bolt')} 1 energia</span>
          <span class="pill violet">${icon('leaf')} +${Math.round((ymult - 1) * 100)}% bônus de colheita</span>
        </div>
      </div>
    </div>
    <div class="section-title">${icon('seed')} Escolha a semente <small>${CROP_LIST.filter((c) => p.level >= c.level).length} desbloqueadas</small></div>
    <div class="picker-grid">${pickerCards}</div>
    ${blockReason ? `<p class="panel-note warn">${icon('alert')} ${blockReason}</p>` : ''}
    <p class="panel-note">${icon('info')} Plantas prontas brilham em dourado. Toque nelas para colher moedas, XP e materiais.</p>`;

  const foot = `
    <div class="foot-info">
      <b>${meta.name}</b>
      <span>Terreno #${plotIdx + 1} · ${useStock ? 'semente do estoque' : `${formatNumber(selected.seedPrice)} moedas`}</span>
    </div>
    <button class="btn btn-lg btn-mint" type="button" data-action="plant-confirm" data-plot="${plotIdx}" data-crop="${selected.id}" data-island="${islandId}" ${canPlant ? '' : 'disabled'}>
      ${icon('seed')} Plantar
    </button>`;

  const built = sheet({
    name: 'seed', title: 'Escolher Semente', subtitle: `${meta.name} · Terreno #${plotIdx + 1}`,
    iconName: 'seed', accent: 'mint', body, foot,
  });
  return built;
};

/* ------------------------------ 17. TUTORIAL ------------------------------ */
const TUTORIAL_STEPS = [
  ['seed', 'Plante', 'Toque em um terreno vazio, escolha a semente e confirme o plantio. Cada plantio usa 1 de energia.'],
  ['droplet', 'Regue', 'Toque em uma planta crescendo para regar e acelerar o crescimento em 18%. Cada rega usa 1 de água.'],
  ['basket', 'Colha', 'Quando a planta brilhar em dourado, toque nela ou no botão “Colher tudo” para ganhar moedas, XP e materiais.'],
  ['upgrade', 'Evolua a ilha', 'Use o botão EVOLUIR para ampliar a ilha: 9, 16, 25 e 35 terrenos, com animação de construção.'],
  ['globe', 'Explore o Mundo', 'No botão MUNDO você desbloqueia novas ilhas — cada uma com bônus, evolução e decorações próprios.'],
  ['gift', 'Missões, presentes e eventos', 'Complete missões diárias e permanentes, colete o presente diário e resgate eventos para ganhar moedas, gemas e XP.'],
  ['gold', 'Cofre de Ouro e Mercado', 'No Cofre você troca moedas por gemas, recarrega energia e água. No Mercado, vende e compra materiais.'],
  ['gear', 'Ajustes', 'No ícone de engrenagem você controla a música, os efeitos sonoros, a redução de animações e o nome do comandante.'],
];

PANELS.tutorial = () => {
  const steps = TUTORIAL_STEPS.map(([ic, title, text], i) => `<div class="tut-step card">
      <span class="tut-num">${i + 1}</span>
      <span class="tut-ic">${icon(ic)}</span>
      <div class="tut-text"><b>${title}</b><p>${text}</p></div>
    </div>`).join('');
  const body = `<div class="info-strip">
      <span class="pill mint">${icon('rocket')} Guia rápido</span>
      <span class="strip-note">Tudo o que você precisa para prosperar no espaço.</span>
    </div>
    <div class="tut-list">${steps}</div>
    <p class="panel-note">${icon('info')} Seu progresso é salvo automaticamente e as plantas continuam crescendo mesmo com o jogo fechado.</p>`;
  return sheet({
    name: 'tutorial', title: 'Como jogar', subtitle: 'Guia rápido do comandante',
    iconName: 'rocket', accent: 'cyan', body,
    foot: `<button class="btn btn-block btn-mint" type="button" data-action="close-modal">${icon('play')} Entendi, vamos plantar!</button>`,
  });
};

/* ---------------------- Abrindo, fechando e atualizando ------------------- */
function renderPanel() {
  if (!current) return;
  const root = document.getElementById('modal-root');
  if (!root) return;
  const renderer = PANELS[current.name];
  if (!renderer) { current = null; return; }
  const prevBody = root.querySelector('.sheet-body');
  const scroll = resetScroll ? 0 : (prevBody?.scrollTop || 0);
  resetScroll = false;

  const state = store.state;
  let html;
  try {
    html = renderer(state, current.opts, current);
  } catch (err) {
    console.error('[painel]', err);
    html = sheet({
      name: current.name, title: 'Ops!', subtitle: 'Algo saiu da órbita',
      iconName: 'alert', body: `<div class="empty-state"><span class="big">🛰️</span><b>Não foi possível abrir este painel.</b></div>`,
      foot: `<button class="btn btn-block btn-ghost" type="button" data-action="close-modal">Fechar</button>`,
    });
  }
  root.innerHTML = html;
  const body = root.querySelector('.sheet-body');
  if (body && scroll) body.scrollTop = scroll;
  afterRender();
}

function afterRender() {
  const root = document.getElementById('modal-root');
  if (!root || !current) return;

  // ajusta palcos de visita
  const visitStage = root.querySelector('.visit-stage');
  if (visitStage) requestAnimationFrame(() => fitStage(visitStage));

  if (current.name === 'ranking') {
    if (!rankingRows && !rankingLoading && (Date.now() - lastRankFetch > 5000 || !lastRankFetch)) {
      loadRanking();
    }
  }

  if (current.name === 'profile') {
    const id = current.opts.playerId;
    if (id && id !== store.state.player.id && !BOT_PLAYERS.some((b) => b.id === id)) {
      const cached = profileCache.get(id);
      if (!cached && !pendingLoads.has(`p:${id}`)) {
        pendingLoads.add(`p:${id}`);
        if (store.mode === 'online') {
          api.profile(id).then((res) => {
            profileCache.set(id, { data: res.profile });
          }).catch((err) => {
            profileCache.set(id, { error: err.message || 'Perfil indisponível' });
          }).finally(() => {
            pendingLoads.delete(`p:${id}`);
            if (current?.name === 'profile' && current.opts.playerId === id) renderPanel();
          });
        } else {
          profileCache.set(id, { error: 'Perfil disponível apenas com conexão ao servidor.' });
          pendingLoads.delete(`p:${id}`);
          renderPanel();
        }
      }
    }
  }

  if (current.name === 'visit') {
    const id = current.opts.playerId;
    if (id && !BOT_PLAYERS.some((b) => b.id === id) && !visitCache.get(id) && !pendingLoads.has(`v:${id}`)) {
      pendingLoads.add(`v:${id}`);
      if (store.mode === 'online') {
        api.profile(id).then((res) => {
          visitCache.set(id, { data: res.profile });
        }).catch((err) => {
          visitCache.set(id, { error: err.message || 'Fazenda indisponível' });
        }).finally(() => {
          pendingLoads.delete(`v:${id}`);
          if (current?.name === 'visit' && current.opts.playerId === id) renderPanel();
        });
      } else {
        visitCache.set(id, { error: 'Visitas a jogadores reais precisam de conexão.' });
        pendingLoads.delete(`v:${id}`);
        renderPanel();
      }
    }
  }

  // foco no campo de renomear
  if (current.name === 'profile' && current.opts.editing) {
    const input = root.querySelector('#rename-input');
    if (input) { input.focus(); input.select?.(); }
  }
}

/* ------------------------------ API pública ------------------------------- */
export function openPanel(name, opts = {}) {
  if (!PANELS[name]) return;
  if (name === 'profile' && opts.playerId === store.state?.player?.id) delete opts.playerId;
  if (name === 'profile' && opts.playerId) opts = { ...opts, editing: false };
  current = { name, opts: { ...opts }, data: {} };
  resetScroll = true;
  renderPanel();
  audio.play('open');
  telegram.setBack(() => closeModal());
  window.dispatchEvent(new CustomEvent('sf:panelopen', { detail: { name, opts: current.opts } }));
}

export function closeModal(silent = false) {
  if (!current) return;
  const root = document.getElementById('modal-root');
  const modal = root?.querySelector('.modal');
  const name = current.name;
  current = null;
  if (!silent) audio.play('close');
  if (modal) {
    modal.querySelector('.modal-backdrop')?.classList.add('closing');
    modal.querySelector('.sheet')?.classList.add('closing');
    setTimeout(() => { if (!current && root) root.innerHTML = ''; }, 190);
  } else if (root) {
    root.innerHTML = '';
  }
  telegram.setBack(null);
  window.dispatchEvent(new CustomEvent('sf:panelclose', { detail: { name } }));
}

export function refreshPanel(meta = {}) {
  if (!current) return;
  if (current.name === 'visit' && meta?.reason !== 'action') return;
  if (current.name === 'profile' && current.opts.editing && meta?.action?.type !== 'rename' && meta?.action?.type !== 'rename-cancel') return;
  if (current.name === 'settings') return; // settings se atualiza localmente
  renderPanel();
}

export function handleTab(group, tab) {
  if (!current) return;
  if (group !== 'ranking' && group !== current.name) return;
  current.opts.tab = tab;
  resetScroll = true;
  renderPanel();
  audio.play('tap');
}

export function getCurrent() {
  return current;
}

export function openPlayer(playerId) {
  if (!playerId) return;
  openPanel('profile', { playerId });
}

export function refreshAfterPanelAction() {
  if (current && current.name === 'ranking') { /* ranking recarrega sob demanda */ }
}

/* Atualiza opções do painel aberto sem fechar (ex.: trocar a semente escolhida) */
export function patchPanelOpts(patch = {}, { keepScroll = true } = {}) {
  if (!current) return;
  current.opts = { ...current.opts, ...patch };
  resetScroll = !keepScroll;
  renderPanel();
}

/* Força o ranking a buscar dados novos e recarregar o painel */
export function refreshRanking() {
  rankingRows = null;
  rankingError = null;
  lastRankFetch = 0;
  if (current && current.name === 'ranking') {
    resetScroll = false;
    renderPanel();
  }
}
