/* HUD superior, trilha lateral, navegação inferior, botões flutuantes e chip
   de colheita. Tudo renderizado a partir do estado e com delegação de eventos. */

import {
  EVENTS, DAILY_MISSIONS, PERMANENT_MISSIONS, UPGRADES, DAILY_COOLDOWN_MS,
  upgradeCost,
} from '../../../shared/config.js';
import {
  energyMax, waterMax, xpNeeded, missionProgress, eventProgress, canEvolve,
  readyCount, formatNumber,
} from '../../../shared/engine.js';
import { icon, escapeHtml } from '../core/utils.js';
import { unreadCount } from '../core/inbox.js';

const RAIL = [
  { panel: 'missions', icon: 'missions', label: 'Missões' },
  { panel: 'rewards', icon: 'gift', label: 'Recompensas' },
  { panel: 'events', icon: 'star', label: 'Eventos' },
  { panel: 'friends', icon: 'users', label: 'Amigos' },
  { panel: 'ranking', icon: 'trophy', label: 'Ranking' },
  { panel: 'shop', icon: 'cart', label: 'Loja' },
  { panel: 'upgrades', icon: 'upgrade', label: 'Melhorias' },
  { panel: 'messages', icon: 'chat', label: 'Mensagens' },
];

const NAV = [
  { id: 'farm', icon: 'home', label: 'Fazenda' },
  { id: 'oficinas', icon: 'tools', label: 'Oficinas' },
  { id: 'ouro', icon: 'gold', label: 'Ouro' },
  { id: 'pedidos', icon: 'clipboard', label: 'Pedidos' },
  { id: 'mercado', icon: 'store', label: 'Mercado' },
];

function safeAvatar(url) {
  if (!url || typeof url !== 'string') return '';
  if (!/^https:\/\//i.test(url)) return '';
  return url.replace(/[^a-zA-Z0-9:/?=&%._~-]/g, '');
}

function claimableMissions(state) {
  const daily = DAILY_MISSIONS.filter((m) => !state.missions.dailyClaimed.includes(m.id)
    && missionProgress(state, m) >= m.target).length;
  const perm = PERMANENT_MISSIONS.filter((m) => !state.missions.permClaimed.includes(m.id)
    && missionProgress(state, m) >= m.target).length;
  return daily + perm;
}

function rewardsAvailable(state, now = Date.now()) {
  return !state.daily.lastClaim || now - state.daily.lastClaim >= DAILY_COOLDOWN_MS;
}

function claimableEvents(state) {
  return EVENTS.filter((e) => !state.missions.eventClaimed.includes(e.id)
    && eventProgress(state, e) >= e.target).length;
}

function affordableUpgrade(state) {
  return Object.values(UPGRADES).some((up) => {
    const lvl = state.upgrades[up.id] || 0;
    return lvl < up.max && state.player.coins >= upgradeCost(up, lvl);
  });
}

function badgeHtml(n, { dot = false } = {}) {
  if (!n) return '';
  if (dot) return '<span class="badge dot"></span>';
  return `<span class="badge">${n > 99 ? '99+' : n}</span>`;
}

function resourcePill(key, iconName, value, panel, tab, label, low = false) {
  return `<button class="res ${key} ${low ? 'low' : ''}" type="button" data-action="open" data-panel="${panel}" data-tab="${tab || ''}" aria-label="${label}: ${value}">
    <span class="res-ic">${icon(iconName)}</span>
    <span class="res-val">${value}</span>
    <span class="res-plus">+</span>
  </button>`;
}

export function renderHUD(state, { mode = 'local' } = {}) {
  const hud = document.getElementById('hud');
  if (!hud) return;
  const p = state.player;
  const need = xpNeeded(state);
  const pct = Math.max(0, Math.min(100, Math.round((p.xp / need) * 100)));
  const eMax = energyMax(state);
  const wMax = waterMax(state);
  const avatar = safeAvatar(p.avatarUrl);
  const initial = escapeHtml((p.name || 'C').trim().charAt(0).toUpperCase() || 'C');
  const netClass = mode === 'online' ? '' : mode === 'offline' ? 'off' : 'local';

  hud.innerHTML = `
    <button class="hud-profile" type="button" data-action="open" data-panel="profile" aria-label="Abrir perfil">
      <span class="avatar">${initial}${avatar ? `<span class="avatar-img" style="background-image:url(&quot;${avatar}&quot;)"></span>` : ''}</span>
      <span class="avatar-lvl">${p.level}</span>
    </button>
    <div class="hud-player">
      <div class="hud-name-row">
        <span class="hud-name">${escapeHtml(p.name)}</span>
      </div>
      <div class="xp-wrap" title="Experiência: ${p.xp} / ${need}">
        <div class="bar thin"><i style="--v:${pct}%"></i></div>
        <span class="xp-text">${p.xp}/${need}</span>
      </div>
    </div>
    <div class="hud-res">
      ${resourcePill('coins', 'coin', formatNumber(p.coins), 'shop', 'seeds', 'Moedas')}
      ${resourcePill('gems', 'gem', formatNumber(p.gems), 'gold', '', 'Gemas')}
      ${resourcePill('energy', 'bolt', `${p.energy}/${eMax}`, 'gold', '', 'Energia', p.energy < 1)}
      ${resourcePill('water', 'droplet', `${p.water}/${wMax}`, 'gold', '', 'Água', p.water < 1)}
    </div>
    <button class="icon-btn hud-gear" type="button" data-action="open" data-panel="settings" aria-label="Ajustes">
      ${icon('gear')}<span class="net-dot ${netClass}"></span>
    </button>
  `;
}

function renderRail(state) {
  const rail = document.getElementById('rail');
  if (!rail) return;
  const missions = claimableMissions(state);
  const events = claimableEvents(state);
  const messages = unreadCount(state);
  const rewards = rewardsAvailable(state);
  const upg = affordableUpgrade(state);
  const badges = {
    missions: badgeHtml(missions),
    rewards: badgeHtml(rewards ? 1 : 0, { dot: true }),
    events: badgeHtml(events),
    messages: badgeHtml(messages),
    upgrades: badgeHtml(upg ? 1 : 0, { dot: true }),
    friends: '',
    ranking: '',
    shop: '',
  };
  rail.innerHTML = RAIL.map((r) => `<button class="rail-btn" type="button" data-action="open" data-panel="${r.panel}" title="${r.label}" aria-label="${r.label}">${icon(r.icon)}${badges[r.panel] || ''}</button>`).join('');
}

function renderNav(state, activeNav) {
  const nav = document.getElementById('nav-inner');
  if (!nav) return;
  const pedidos = claimableMissions(state);
  const upg = affordableUpgrade(state);
  nav.innerHTML = NAV.map((n) => {
    let badge = '';
    if (n.id === 'pedidos') badge = badgeHtml(pedidos);
    if (n.id === 'oficinas') badge = badgeHtml(upg ? 1 : 0, { dot: true });
    return `<button class="nav-item ${activeNav === n.id ? 'active' : ''}" type="button" data-action="nav" data-nav="${n.id}" aria-label="${n.label}">
      <span class="nav-ic">${icon(n.icon)}</span>
      <span class="nav-label">${n.label}</span>
      ${badge}
    </button>`;
  }).join('');
}

function renderFabs(state) {
  const evoIc = document.getElementById('fab-evolve-ic');
  const worldIc = document.getElementById('fab-world-ic');
  if (evoIc && !evoIc.innerHTML) evoIc.innerHTML = icon('sparkle');
  if (worldIc && !worldIc.innerHTML) worldIc.innerHTML = icon('globe');
  const evoBtn = document.getElementById('fab-evolve');
  if (evoBtn) evoBtn.classList.toggle('ready', canEvolve(state, state.activeIsland).ok);
}

function renderReady(state) {
  const chip = document.getElementById('ready-chip');
  if (!chip) return;
  const n = readyCount(state, state.activeIsland);
  if (n > 0) {
    chip.classList.remove('hidden');
    chip.innerHTML = `<span class="rc-ic">${icon('basket')}</span><span class="rc-text">Colher tudo · ${n}</span>`;
  } else {
    chip.classList.add('hidden');
  }
}

export function renderChrome(state, opts = {}) {
  renderHUD(state, opts);
  renderRail(state);
  renderNav(state, opts.activeNav || 'farm');
  renderFabs(state);
  renderReady(state);
}

/* Atualização leve a cada segundo (energia/água e chip de colheita) */
export function setActiveNav(id) {
  document.querySelectorAll('.nav-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.nav === id);
  });
}

export function tickChrome(state) {
  const e = document.querySelector('.res.energy .res-val');
  if (e) e.textContent = `${state.player.energy}/${energyMax(state)}`;
  const w = document.querySelector('.res.water .res-val');
  if (w) w.textContent = `${state.player.water}/${waterMax(state)}`;
  renderReady(state);
  const evoBtn = document.getElementById('fab-evolve');
  if (evoBtn) evoBtn.classList.toggle('ready', canEvolve(state, state.activeIsland).ok);
}
