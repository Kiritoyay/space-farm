/* =========================================================================
   SPACE FARM — Ponto de entrada do cliente.
   Inicializa Telegram, áudio, fundo espacial, estado global, renderização
   da fazenda e toda a interação (cliques, teclado, eventos e efeitos).
   ========================================================================= */

import {
  CROPS, CROP_LIST, ISLANDS, WATER_REGEN_MS,
} from '../../shared/config.js';
import { plotStage, plotRemaining } from '../../shared/engine.js';
import { store } from './core/store.js';
import { telegram } from './core/telegram.js';
import { audio } from './core/audio.js';
import { INBOX } from './core/inbox.js';
import {
  icon, escapeHtml, attachRipple, shareOrCopy, formatNumber, formatTimeShort,
  prefersReducedMotion, isLowEndDevice,
} from './core/utils.js';
import { SpaceBackground } from './game/background.js?v=2';
import { fx } from './game/particles.js';
import { mountIsland, renderIsland, tickIsland, islandPreview } from './game/island.js';
import { renderChrome, tickChrome, setActiveNav } from './ui/hud.js';
import {
  openPanel, closeModal, refreshPanel, handleTab, patchPanelOpts,
  refreshRanking, getCurrent,
} from './ui/panels.js';

/* --------------------------------- Estado -------------------------------- */
let background = null;
let bootDone = false;
let activeNav = 'farm';
let lastMode = null;
let pendingNav = null;
let discoveryEl = null;
let audioUnlocked = false;
let hasRendered = false;

const reduceMotionMQ = typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null;

const NAV_PANELS = {
  oficinas: ['upgrades', {}],
  ouro: ['gold', {}],
  pedidos: ['missions', { tab: 'daily' }],
  mercado: ['market', {}],
};

/* --------------------------------- Helpers ------------------------------- */
const $ = (sel, root = document) => root.querySelector(sel);

function hudRes(key) {
  return document.querySelector(`.res.${key}`);
}

function rectOf(el, fallback = null) {
  const r = el?.getBoundingClientRect?.();
  if (r && r.width > 0 && r.height > 0) {
    return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
  }
  const f = (fallback || document.getElementById('island-host'))?.getBoundingClientRect?.();
  if (f && f.width > 0 && f.height > 0) {
    return { left: f.left, top: f.top, width: f.width, height: f.height, right: f.right, bottom: f.bottom };
  }
  return {
    left: window.innerWidth / 2 - 48, top: window.innerHeight / 2 - 48,
    width: 96, height: 96, right: window.innerWidth / 2 + 48, bottom: window.innerHeight / 2 + 48,
  };
}

function plotRect(plot) {
  const host = document.getElementById('island-host');
  const el = host?.querySelector(`.plot[data-plot="${Number(plot)}"]`);
  return rectOf(el, host);
}

function stageRect() {
  const host = document.getElementById('island-host');
  const stage = host?.querySelector('.island-scale');
  return rectOf(stage, host);
}

function modalCenter() {
  const sheet = document.querySelector('#modal-root .sheet');
  if (sheet) {
    const r = rectOf(sheet, null);
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, rect: { left: r.left + r.width / 2 - 30, top: r.top + r.height / 2 - 30, width: 60, height: 60 } };
  }
  return {
    x: window.innerWidth / 2, y: window.innerHeight / 2,
    rect: { left: window.innerWidth / 2 - 30, top: window.innerHeight / 2 - 30, width: 60, height: 60 },
  };
}

function safe(fn, label = 'main') {
  try { return fn(); } catch (err) { console.error(`[${label}]`, err); return undefined; }
}

/* ---------------------------------- Toast --------------------------------- */
function toast(message, type = 'info') {
  const root = document.getElementById('toast-root');
  if (!root || !message) return;
  const kind = type === 'error' ? 'error' : type === 'success' ? 'success' : 'info';
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `${icon(kind === 'error' ? 'alert' : kind === 'success' ? 'check' : 'info')}<span>${escapeHtml(String(message))}</span>`;
  root.appendChild(el);
  while (root.children.length > 3) root.firstElementChild?.remove();
  const timer = setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 320);
  }, kind === 'error' ? 3400 : 2800);
  el.addEventListener('animationend', (ev) => {
    if (ev.animationName === 'toastOut') { clearTimeout(timer); el.remove(); }
  });
}

window.addEventListener('sf:toast', (e) => {
  const d = e.detail;
  if (!d) return;
  if (typeof d === 'string') toast(d, 'info');
  else toast(d.message, d.type || 'info');
});

/* ---------------------------------- Áudio --------------------------------- */
function applyAudio() {
  if (store.state?.settings) audio.applySettings(store.state.settings);
}

function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  safe(() => {
    audio.unlock();
    if (store.state?.settings) audio.applySettings(store.state.settings);
  }, 'audio');
}

function applyMotionSettings() {
  const s = store.state?.settings || {};
  const reduced = !!(s.reducedMotion || prefersReducedMotion() || reduceMotionMQ?.matches);
  document.documentElement.dataset.reduced = reduced ? '1' : '0';
  if (background) background.setReduced(reduced);
  fx.reduced = reduced;
}

/* ----------------------------- Renderização ------------------------------- */
function renderAll(meta = {}) {
  const state = store.state;
  if (!state) return;
  hasRendered = true;
  applyMotionSettings();
  renderChrome(state, { mode: store.mode, activeNav });
  renderIsland(state, {
    events: meta.events || [],
    // somente o primeiro carregamento (boot/cache) silencia os sinos de "pronto"
    silent: !bootDone || meta.reason === 'boot' || meta.reason === 'cache',
  });
  if (bootDone) {
    refreshPanel({
      reason: meta.reason || 'state',
      action: meta.action || null,
      events: meta.events || [],
    });
  }
}

function onModeChange(mode) {
  if (store.state) renderChrome(store.state, { mode, activeNav });
  if (lastMode && lastMode !== mode) {
    if (mode === 'offline') {
      toast('Sem conexão com o servidor. Jogando offline — sincronizaremos depois.', 'info');
    } else if (mode === 'online' && lastMode === 'offline') {
      toast('Conexão restaurada! Progresso sincronizado.', 'success');
      audio.play('reward');
    }
  }
  // painel de ajustes mostra o modo de salvamento
  if (lastMode !== mode && getCurrent()?.name === 'settings') {
    safe(() => patchPanelOpts({}), 'settings-mode');
  }
  lastMode = mode;
}

/* -------------------------- Reações aos eventos --------------------------- */
function stagger(ms, fn) {
  if (ms <= 0) { safe(fn, 'event'); return; }
  setTimeout(() => safe(fn, 'event'), ms);
}

function floatText(x, y, text, color = '#ffe9a8', size = 18, duration = 1200) {
  fx.floatText(x, y, text, color, size, duration);
}

function reactEvent(ev) {
  const state = store.state;
  if (!state || !ev) return;

  switch (ev.type) {
    /* ------------------------------ Plantar ------------------------------ */
    case 'plant': {
      audio.play('plant');
      telegram.haptic('light');
      fx.plant(plotRect(ev.plot));
      break;
    }

    /* -------------------------------- Regar ------------------------------ */
    case 'water': {
      audio.play('water');
      if (ev.plot >= 0) {
        fx.water(plotRect(ev.plot));
      } else {
        const host = document.getElementById('island-host');
        const wet = [...(host?.querySelectorAll('.plot.watered') || [])].slice(0, 8);
        if (wet.length) wet.forEach((el, i) => setTimeout(() => safe(() => fx.water(rectOf(el)), 'fx'), i * 80));
        else fx.water(stageRect());
      }
      break;
    }

    /* ------------------------------- Colher ------------------------------ */
    case 'harvest': {
      const crop = CROPS[ev.cropId];
      const colors = crop ? [crop.sprite.fruit, crop.sprite.leaf, '#fff4c2'] : ['#7cf2b0', '#ffd166', '#fff'];
      const rect = plotRect(ev.plot);
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      audio.play('harvest');
      telegram.haptic('light');
      fx.harvest(rect, colors, `+${formatNumber(ev.coins)}`);
      fx.coins(rect, hudRes('coins'), Math.min(10, Math.max(4, Math.round(ev.coins / 30) + 4)), { duration: 760 });
      setTimeout(() => safe(() => floatText(cx, cy - 26, `+${ev.xp} XP`, '#cdbdff', 17, 1200), 'fx'), 240);
      if (ev.gotSeed) {
        setTimeout(() => safe(() => floatText(cx, cy - 50, 'Semente extra!', '#8ff7c6', 15, 1300), 'fx'), 430);
      }
      if (ev.materials) {
        Object.entries(ev.materials).forEach(([mat, qty], i) => {
          const name = mat === 'alloy' ? 'Liga' : mat === 'crystal' ? 'Cristal' : mat === 'bio' ? 'Biomassa' : mat;
          setTimeout(() => safe(() => floatText(cx + 8, cy - 68 - i * 18, `+${qty} ${name}`, '#9fe8ff', 15, 1300), 'fx'), 560 + i * 110);
        });
      }
      break;
    }

    /* ---------------------------- Colher tudo ---------------------------- */
    case 'harvestAll': {
      const list = Array.isArray(ev.harvested) ? ev.harvested : [];
      audio.play('harvest');
      telegram.haptic('medium');
      if (!list.length) {
        const rect = stageRect();
        fx.harvest(rect, ['#7cf2b0', '#ffd166', '#fff'], `+${formatNumber(ev.coins)}`);
        fx.coins(rect, hudRes('coins'), 6);
        break;
      }
      list.forEach((h, i) => {
        setTimeout(() => safe(() => {
          const crop = CROPS[h.cropId];
          const colors = crop ? [crop.sprite.fruit, crop.sprite.leaf, '#fff4c2'] : ['#7cf2b0', '#ffd166', '#fff'];
          const rect = plotRect(h.plot);
          fx.harvest(rect, colors, null);
          fx.coins(rect, hudRes('coins'), 3, { duration: 700, delayStep: 40 });
          if (h.materials) {
            const count = Object.values(h.materials).reduce((a, b) => a + b, 0);
            if (count > 0) floatText(rect.left + rect.width / 2, rect.top - 6, `+${count} materiais`, '#9fe8ff', 14, 1100);
          }
        }, 'fx'), i * 80);
      });
      const s = stageRect();
      setTimeout(() => safe(() => {
        floatText(s.left + s.width / 2, s.top + s.height * 0.26, `+${formatNumber(ev.coins)} moedas · +${ev.xp} XP`, '#ffe9a8', 22, 1500);
        fx.coins(s, hudRes('coins'), 8, { duration: 820 });
        fx.sparkle(s.left + s.width / 2, s.top + s.height * 0.3, ['#ffd166', '#ffffff', '#5ee6ff'], 14, 150);
      }, 'fx'), Math.min(900, 220 + list.length * 55));
      break;
    }

    /* ------------------------------- Evoluir ----------------------------- */
    case 'evolve': {
      audio.play('evolve');
      telegram.haptic('medium');
      const r = stageRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      fx.ring(cx, cy, '#ffd166', Math.max(200, Math.round(r.width * 0.55)), 1100);
      fx.ring(cx, cy, '#8b6cff', Math.max(260, Math.round(r.width * 0.72)), 1300);
      fx.glow(cx, cy, '#ffe9a8', 240, 900);
      fx.confetti(54);
      fx.sparkle(cx, cy - 20, ['#ffd166', '#ffffff', '#5ee6ff'], 22, 190);
      const total = ev.plots || (ev.grid ? ev.grid * ev.grid : 0);
      const shapeLabel = ev.cols && ev.rows ? `${ev.cols}×${ev.rows}` : `${ev.grid}×${ev.grid}`;
      setTimeout(() => toast(`Ilha evoluída! Agora com ${shapeLabel} terrenos (${total}) e +${ev.added} novos espaços.`, 'success'), 180);
      break;
    }

    /* ----------------------------- Nova ilha ----------------------------- */
    case 'unlockIsland': {
      audio.play('unlock');
      telegram.haptic('success');
      fx.confetti(60);
      setTimeout(() => safe(() => showDiscovery(ev.islandId), 'discovery'), 360);
      break;
    }

    /* ----------------------------- Trocar ilha --------------------------- */
    case 'setIsland': {
      audio.play('tap');
      const meta = ISLANDS[ev.islandId];
      if (meta) toast(`Ilha ativa: ${meta.name}`, 'success');
      break;
    }

    /* --------------------------------- Loja ------------------------------ */
    case 'buy': {
      switch (ev.kind) {
        case 'upgrade': {
          audio.play('buy');
          telegram.haptic('medium');
          const c = modalCenter();
          fx.sparkle(c.x, c.y, ['#ffd166', '#ffffff', '#8b6cff', '#5ee6ff'], 16, 110);
          fx.ring(c.x, c.y, '#ffd166', 110, 700);
          toast('Melhoria instalada em todas as ilhas!', 'success');
          break;
        }
        case 'decoration': {
          audio.play('buy');
          telegram.haptic('light');
          const r = stageRect();
          fx.sparkle(r.left + r.width / 2, r.top + r.height * 0.5, ['#ff8ad8', '#ffd166', '#ffffff'], 16, 120);
          fx.ring(r.left + r.width / 2, r.top + r.height * 0.5, '#ff8ad8', 120, 760);
          toast('Decoração instalada na ilha!', 'success');
          break;
        }
        case 'gems': {
          audio.play('coins');
          telegram.haptic('success');
          const target = hudRes('gems');
          const r = rectOf(target);
          fx.sparkle(r.left + r.width / 2, r.top + r.height / 2, ['#8eeeff', '#ffffff', '#5ee6ff'], 14, 90);
          fx.coins(modalCenter().rect, target, 4, { color: '#5ee6ff', duration: 700 });
          toast(`+${ev.qty} gema${ev.qty > 1 ? 's' : ''} adicionada${ev.qty > 1 ? 's' : ''} à sua conta!`, 'success');
          break;
        }
        case 'seed': {
          audio.play('buy');
          const target = hudRes('coins');
          const r = modalCenter().rect;
          fx.floatText(r.left + r.width / 2, r.top - 16, `-${formatNumber(ev.coins)}`, '#ffb3bf', 17, 950);
          if (target) target.classList.remove('bump');
          break;
        }
        default:
          audio.play('buy');
      }
      break;
    }

    case 'sellMaterial': {
      audio.play('sell');
      const c = modalCenter();
      const target = hudRes('coins');
      fx.coins(c.rect, target, 5, { duration: 780 });
      fx.floatText(c.x, c.y - 24, `+${formatNumber(ev.coins)}`, '#ffe08a', 21, 1100);
      const name = ev.material === 'alloy' ? 'Liga Estelar' : ev.material === 'crystal' ? 'Cristal Estelar' : 'Biomassa';
      toast(`Vendeu ${ev.qty} × ${name} por ${formatNumber(ev.coins)} moedas.`, 'success');
      break;
    }

    case 'buyMaterial': {
      audio.play('buy');
      const name = ev.material === 'alloy' ? 'Liga Estelar' : ev.material === 'crystal' ? 'Cristal Estelar' : 'Biomassa';
      toast(`Comprou ${ev.qty} × ${name}.`, 'success');
      break;
    }

    /* ---------------------------- Recompensas ---------------------------- */
    case 'reward': {
      audio.play('reward');
      telegram.haptic('success');
      const r = ev.reward || {};
      const parts = [];
      if (r.coins) parts.push(`+${formatNumber(r.coins)} moedas`);
      if (r.gems) parts.push(`+${r.gems} gemas`);
      if (r.xp) parts.push(`+${formatNumber(r.xp)} XP`);
      if (r.energy) parts.push(`+${r.energy} energia`);
      if (r.materials) {
        for (const [k, v] of Object.entries(r.materials)) {
          const name = k === 'alloy' ? 'liga' : k === 'crystal' ? 'cristais' : 'biomassa';
          parts.push(`+${v} ${name}`);
        }
      }
      const target = hudRes('coins') || document.querySelector('.hud-profile');
      const tr = rectOf(target);
      fx.sparkle(tr.left + tr.width / 2, tr.top + tr.height / 2, ['#ffd166', '#ffffff', '#5ee6ff'], 14, 96);
      if (parts.length) {
        setTimeout(() => safe(() => floatText(window.innerWidth / 2, Math.max(150, window.innerHeight * 0.26), parts.join('  ·  '), '#ffe9a8', 21, 1600), 'fx'), 140);
      }
      break;
    }

    case 'missionComplete': {
      toast('Missão concluída! Recompensa coletada.', 'success');
      break;
    }

    case 'eventComplete': {
      toast('Evento concluído! Recompensa coletada.', 'success');
      break;
    }

    case 'dailyClaim': {
      toast(`Presente do dia ${ev.day} coletado! Volte amanhã para continuar a sequência.`, 'success');
      break;
    }

    case 'gift': {
      audio.play('gift');
      telegram.haptic('light');
      toast(`Presente enviado ao amigo! +${formatNumber(ev.coins)} moedas`, 'success');
      break;
    }

    case 'levelUp': {
      audio.play('levelup');
      telegram.haptic('success');
      const el = document.querySelector('.hud-profile');
      fx.levelUp(el);
      toast(`Nível ${ev.level} alcançado! +${ev.gems} gemas e energia cheia.`, 'success');
      break;
    }

    /* ---------------------------- Recargas ------------------------------- */
    case 'energyRefill':
    case 'waterRefill': {
      audio.play('buy');
      const target = hudRes(ev.type === 'energyRefill' ? 'energy' : 'water');
      const r = rectOf(target);
      fx.sparkle(r.left + r.width / 2, r.top + r.height / 2, ['#ffd166', '#ffffff', '#8ff7c6'], 14, 90);
      if (target) {
        target.classList.remove('bump');
        void target.offsetWidth;
        target.classList.add('bump');
      }
      toast(ev.type === 'energyRefill' ? 'Energia recarregada!' : 'Água recarregada!', 'success');
      break;
    }

    /* ------------------------------- Outros ------------------------------ */
    case 'rename': {
      toast('Nome atualizado com sucesso!', 'success');
      break;
    }

    default:
      break;
  }
}

function handleEvents(events) {
  if (!Array.isArray(events) || !events.length) return;
  events.forEach((ev, i) => stagger(i * 85, () => reactEvent(ev)));
}

/* --------------------------- Descoberta de ilha --------------------------- */
function showDiscovery(islandId) {
  const meta = ISLANDS[islandId];
  if (!meta) return;
  closeDiscovery(true);

  const pal = meta.palette;
  const el = document.createElement('div');
  el.className = 'discovery';
  el.id = 'discovery';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', `Nova ilha desbloqueada: ${meta.name}`);
  el.innerHTML = `
    <div class="discovery-backdrop" data-action="close-discovery"></div>
    <div class="discovery-rays" aria-hidden="true"></div>
    <section class="discovery-card card" style="--dc:${pal.glow}">
      <button class="discovery-close" type="button" data-action="close-discovery" aria-label="Fechar">${icon('x')}</button>
      <span class="discovery-kicker">${icon('sparkle')} Nova ilha descoberta</span>
      <h2>${escapeHtml(meta.name)}</h2>
      <div class="discovery-preview island-preview" style="--pp-glow:${pal.glow}">${islandPreview(meta, { size: 220 })}</div>
      <p class="discovery-desc">${escapeHtml(meta.desc)}</p>
      <div class="discovery-bonus">
        <span class="pill mint">${icon('leaf')} +${Math.round((meta.growth - 1) * 100)}% crescimento</span>
        <span class="pill gold">${icon('coin')} +${Math.round((meta.yield - 1) * 100)}% colheita</span>
        <span class="pill violet">${icon('sparkle')} 9 terrenos iniciais</span>
      </div>
      <button class="btn btn-lg btn-gold" type="button" data-action="close-discovery">${icon('rocket')} Explorar ${escapeHtml(meta.name)}</button>
    </section>`;
  document.body.appendChild(el);
  discoveryEl = el;
  telegram.setBack(() => closeDiscovery());

  setTimeout(() => safe(() => {
    const r = el.querySelector('.discovery-preview')?.getBoundingClientRect();
    const cx = r ? r.left + r.width / 2 : window.innerWidth / 2;
    const cy = r ? r.top + r.height / 2 : window.innerHeight * 0.4;
    fx.sparkle(cx, cy, [pal.glow, '#ffffff', '#ffd166'], 18, 150);
    fx.ring(cx, cy, pal.glow, 190, 950);
    fx.confetti(28);
  }, 'fx'), 420);

  // foco acessível no botão principal
  const primary = el.querySelector('.btn');
  if (primary) setTimeout(() => { try { primary.focus({ preventScroll: true }); } catch { /* ignore */ } }, 60);
}

function closeDiscovery(silent = false) {
  if (!discoveryEl) return;
  const el = discoveryEl;
  discoveryEl = null;
  el.remove();
  if (!silent) audio.play('close');
  if (getCurrent()) telegram.setBack(() => closeModal());
  else telegram.setBack(null);
}

/* --------------------------- Ações assíncronas ---------------------------- */
async function runAction(action, { close = false } = {}) {
  const res = await store.dispatch(action);
  if (res?.ok) {
    if (close) closeModal();
    return res;
  }
  // erros já são exibidos via evento 'error' do store
  telegram.haptic('error');
  return res;
}

function markMessagesRead() {
  const state = store.state;
  if (!state) return;
  const read = state.messages?.read || [];
  const ids = INBOX.map((m) => m.id).filter((id) => !read.includes(id));
  if (!ids.length) return;
  store.dispatch({ type: 'readMessages', ids }).catch(() => {});
}

function defaultCropFor(state) {
  const p = state.player;
  const seeds = state.inventory.seeds || {};
  const unlocked = CROP_LIST.filter((c) => c.level <= p.level);
  const affordable = unlocked.filter((c) => (seeds[c.id] || 0) > 0 || c.seedPrice <= p.coins);
  const pool = affordable.length ? affordable : unlocked;
  return pool.slice().sort((a, b) => a.sell - b.sell).pop()?.id || 'broto';
}

function onPlotClick(el) {
  const state = store.state;
  if (!state) return;
  const islandId = state.activeIsland;
  const island = state.islands[islandId];
  const idx = Number(el.dataset.plot);
  if (!island || !Number.isInteger(idx) || idx < 0 || idx >= island.plots.length) return;
  const plot = island.plots[idx];

  if (!plot) {
    openPanel('seed', { islandId, plot: idx, crop: defaultCropFor(state) });
    return;
  }

  const now = Date.now();
  const stage = plotStage(plot, now);

  if (stage === 3) {
    runAction({ type: 'harvest', islandId, plot: idx });
    return;
  }

  if (!plot.watered) {
    if (state.player.water < 1) {
      const since = Math.max(0, now - (state.player.waterAt || now));
      const nextIn = Math.max(1000, WATER_REGEN_MS - (since % WATER_REGEN_MS));
      audio.play('error');
      toast(`Sem água! A próxima gota chega em ${formatTimeShort(nextIn)}. Recarregue no Cofre de Ouro.`, 'info');
      return;
    }
    runAction({ type: 'water', islandId, plot: idx });
  } else {
    const left = formatTimeShort(plotRemaining(plot, now));
    const crop = CROPS[plot.cropId];
    toast(`${crop?.name || 'Planta'} já regada — fica pronta em ${left}.`, 'info');
  }
}

/* ---------------------------------- Ações -------------------------------- */
const RIPPLE_MATCH = '.btn, .icon-btn, .tab, .rail-btn, .nav-item, .fab, .chip-btn, .rank-row, .toggle-row, .pick-card, .island-chip, .gold-pack, .ready-chip, .sheet-close, .discovery-close, .hud-profile, .res';

function handleOpenAction(el) {
  const ds = el.dataset;
  const panel = ds.panel;
  if (!panel) return;
  const opts = {};
  if (ds.tab) opts.tab = ds.tab;
  if (panel === 'evolve') opts.islandId = store.state?.activeIsland;
  if (panel === 'seed') {
    opts.islandId = ds.island || store.state?.activeIsland;
    opts.plot = Number(ds.plot ?? -1);
    opts.crop = ds.crop || defaultCropFor(store.state);
  }
  if ((panel === 'profile' || panel === 'visit') && ds.player) opts.playerId = ds.player;
  openPanel(panel, opts);
  if (panel === 'messages') markMessagesRead();
}

function handleNavClick(nav) {
  if (nav === 'farm') {
    activeNav = 'farm';
    closeModal();
    setActiveNav('farm');
    return;
  }
  const entry = NAV_PANELS[nav];
  if (!entry) return;
  const [panel, opts] = entry;
  pendingNav = nav;
  openPanel(panel, { ...opts });
  pendingNav = null;
}

function handleAction(action, el) {
  const ds = el.dataset;
  const state = store.state;

  switch (action) {
    /* ---------------------------- Navegação ----------------------------- */
    case 'open':
      handleOpenAction(el);
      break;
    case 'close-modal':
      closeModal();
      break;
    case 'tab':
      if (ds.group && ds.tab) handleTab(ds.group, ds.tab);
      break;
    case 'nav':
      if (ds.nav) handleNavClick(ds.nav);
      break;

    /* ------------------------------ Fazenda ----------------------------- */
    case 'plot':
      onPlotClick(el);
      break;
    case 'harvest-all': {
      if (!state) break;
      runAction({ type: 'harvestAll', islandId: state.activeIsland });
      break;
    }
    case 'pick-crop': {
      if (!ds.crop) break;
      patchPanelOpts({ crop: ds.crop });
      audio.play('tap');
      break;
    }
    case 'plant-confirm': {
      if (!state) break;
      const cur = getCurrent();
      const plot = Number(ds.plot ?? cur?.opts?.plot ?? -1);
      const cropId = ds.crop || cur?.opts?.crop || 'broto';
      const islandId = ds.island || cur?.opts?.islandId || state.activeIsland;
      runAction({ type: 'plant', islandId, plot, cropId }, { close: true });
      break;
    }

    /* -------------------------------- Loja ------------------------------ */
    case 'buy-seed':
      if (ds.crop) runAction({ type: 'buySeed', cropId: ds.crop, qty: Number(ds.qty) || 1 });
      break;
    case 'buy-upgrade':
      if (ds.upgrade) runAction({ type: 'buyUpgrade', upgradeId: ds.upgrade });
      break;
    case 'buy-decor':
      if (ds.decor) runAction({ type: 'buyDecoration', decorationId: ds.decor });
      break;
    case 'buy-island':
      if (ds.island) runAction({ type: 'buyIsland', islandId: ds.island });
      break;
    case 'go-island':
      if (ds.island) runAction({ type: 'setIsland', islandId: ds.island }, { close: true });
      break;
    case 'evolve': {
      if (!state) break;
      const islandId = ds.island || state.activeIsland;
      runAction({ type: 'evolve', islandId }, { close: true });
      break;
    }

    /* ------------------------------- Missões ---------------------------- */
    case 'claim-mission':
      if (ds.mission) runAction({ type: 'claimMission', kind: ds.kind || 'daily', missionId: ds.mission });
      break;
    case 'claim-event':
      if (ds.event) runAction({ type: 'claimEvent', eventId: ds.event });
      break;
    case 'claim-daily':
      runAction({ type: 'claimDaily' });
      break;
    case 'claim-gift':
      if (ds.friend) runAction({ type: 'claimGift', friendId: ds.friend });
      break;

    /* ------------------------- Social / Ranking ------------------------- */
    case 'visit':
      if (ds.player) openPanel('visit', { playerId: ds.player });
      break;
    case 'visit-island':
      if (ds.island) patchPanelOpts({ islandId: ds.island, ...(ds.player ? { playerId: ds.player } : {}) });
      audio.play('tap');
      break;
    case 'open-player':
      if (ds.player) openPanel('profile', { playerId: ds.player });
      break;
    case 'rank-refresh':
      refreshRanking();
      audio.play('tap');
      break;

    /* ------------------------------- Mercado ---------------------------- */
    case 'trade':
      if (ds.material) {
        runAction({
          type: 'tradeMaterial',
          material: ds.material,
          direction: ds.dir === 'buy' ? 'buy' : 'sell',
          qty: Number(ds.qty) || 1,
        });
      }
      break;
    case 'buy-gems':
      runAction({ type: 'buyGemsWithCoins', qty: Number(ds.qty) || 1 });
      break;
    case 'refill-energy':
      runAction({ type: 'refillEnergy' });
      break;
    case 'refill-water':
      runAction({ type: 'refillWater' });
      break;

    /* -------------------------------- Perfil ---------------------------- */
    case 'rename-edit':
      patchPanelOpts({ editing: true });
      break;
    case 'rename-cancel':
      patchPanelOpts({ editing: false });
      break;
    case 'rename-save': {
      const input = document.getElementById('rename-input');
      const name = (input?.value || '').trim();
      if (name.length < 2) {
        toast('O nome precisa ter ao menos 2 caracteres.', 'error');
        audio.play('error');
        input?.focus();
        break;
      }
      runAction({ type: 'rename', name }).then((res) => {
        if (res?.ok) patchPanelOpts({ editing: false });
      });
      break;
    }

    /* ------------------------------- Ajustes ---------------------------- */
    case 'toggle-mute': {
      if (!state) break;
      store.updateSettings({ muted: !state.settings.muted });
      applyAudio();
      audio.play('toggle');
      if (getCurrent()?.name === 'settings') patchPanelOpts({});
      break;
    }
    case 'toggle-reduced': {
      if (!state) break;
      store.updateSettings({ reducedMotion: !state.settings.reducedMotion });
      applyMotionSettings();
      audio.play('toggle');
      if (getCurrent()?.name === 'settings') patchPanelOpts({});
      break;
    }
    case 'reset-ask':
      patchPanelOpts({ confirmReset: true });
      break;
    case 'reset-cancel':
      patchPanelOpts({ confirmReset: false });
      break;
    case 'reset-confirm': {
      const ok = store.resetLocal();
      if (ok) {
        closeModal();
        toast('Progresso local reiniciado. Boa sorte na nova jornada!', 'success');
      } else {
        audio.play('error');
        toast('O progresso online é salvo na sua conta e não pode ser reiniciado por aqui.', 'info');
      }
      break;
    }
    case 'share-game':
      shareGame();
      break;
    case 'tutorial-open':
      openPanel('tutorial');
      break;
    case 'close-app':
      telegram.close();
      break;
    case 'close-discovery':
      closeDiscovery();
      break;

    default:
      console.warn('[main] ação não tratada:', action);
  }
}

function shareGame() {
  audio.play('tap');
  const isHttp = location.protocol === 'http:' || location.protocol === 'https:';
  const url = isHttp ? `${location.origin}${location.pathname}` : '';
  const text = 'Estou cultivando minha fazenda espacial no Space Farm! 🌌🚀 Venha plantar comigo!';
  if (telegram.isTelegram && url) telegram.share(url, text);
  else shareOrCopy(text, url);
}

/* ------------------------------ Eventos DOM ------------------------------- */
function wireInteractions() {
  document.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const el = e.target.closest('[data-action]');
    if (!el) return;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    const action = el.dataset.action;
    if (!action) return;

    // feedback tátil/visual/sonoro universal
    if (el.matches?.(RIPPLE_MATCH)) {
      safe(() => attachRipple({ currentTarget: el, clientX: e.clientX, clientY: e.clientY }), 'ripple');
    }
    telegram.haptic('light');
    if (action !== 'close-modal' && action !== 'close-discovery') audio.play('click');
    handleAction(action, el);
  });

  // Sliders de volume (painel de ajustes) — atualização ao vivo sem re-renderizar
  document.addEventListener('input', (e) => {
    const target = e.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (!target.classList.contains('range') || !target.dataset.setting) return;
    const key = target.dataset.setting;
    if (key !== 'music' && key !== 'sfx') return;
    const val = Math.max(0, Math.min(100, Number(target.value) || 0));
    target.style.setProperty('--p', `${val}%`);
    const label = document.getElementById(key === 'music' ? 'val-music' : 'val-sfx');
    if (label) label.textContent = `${Math.round(val)}%`;
    if (!store.state) return;
    store.updateSettings({ [key]: val / 100 });
    applyAudio();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (discoveryEl) { e.preventDefault(); closeDiscovery(); return; }
      if (getCurrent()) { e.preventDefault(); closeModal(); return; }
    }
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.id === 'rename-input') {
      e.preventDefault();
      document.getElementById('rename-input')?.closest('.rename-row')?.querySelector('[data-action="rename-save"]')?.click();
    }
  });

  // Desbloqueia o áudio no primeiro gesto do usuário (política de autoplay)
  window.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
  window.addEventListener('keydown', unlockAudio, { capture: true });

  // Destaque da navegação inferior conforme o painel aberto/fechado
  window.addEventListener('sf:panelopen', () => {
    if (pendingNav) {
      activeNav = pendingNav;
      pendingNav = null;
      setActiveNav(activeNav);
      return;
    }
    activeNav = 'farm';
    setActiveNav('farm');
  });
  window.addEventListener('sf:panelclose', () => {
    if (getCurrent()) return; // outro painel assumiu o lugar
    activeNav = 'farm';
    setActiveNav('farm');
  });

  window.addEventListener('pagehide', () => {
    safe(() => store.saveNow(), 'pagehide');
  });

  // Pausa a música e efeitos pesados quando o app vai para segundo plano
  document.addEventListener('visibilitychange', () => {
    safe(() => audio.onVisibility(document.hidden), 'audio-vis');
  });
}

/* ---------------------------------- Store --------------------------------- */
function wireStore() {
  store.on((kind, meta = {}) => {
    try {
      if (kind === 'state') {
        applyAudio();
        renderAll(meta);
        if (meta.events?.length) handleEvents(meta.events);
        if (meta.reason === 'dailyReset') toast('Novas missões diárias disponíveis!', 'info');
        if (meta.reason === 'reset') {
          closeModal();
          if (discoveryEl) closeDiscovery(true);
        }
        if (meta.reason === 'sync' && lastMode === 'offline') {
          // a transição de modo já exibe o aviso; nada extra aqui
        }
      } else if (kind === 'mode') {
        onModeChange(meta.mode);
      } else if (kind === 'tick') {
        if (!store.state) return;
        tickIsland(store.state);
        tickChrome(store.state);
      } else if (kind === 'error') {
        if (meta.message) toast(meta.message, 'error');
      }
    } catch (err) {
      console.error('[store listener]', err);
    }
  });
}

/* ---------------------------------- Boot ---------------------------------- */
async function boot() {
  safe(() => telegram.init(), 'telegram');
  fx.init();
  try {
    const canvas = document.getElementById('stars');
    if (canvas) {
      background = new SpaceBackground(canvas);
      background.init();
      if (isLowEndDevice()) document.documentElement.dataset.lowEnd = '1';
    }
  } catch (err) {
    console.warn('[background]', err);
    background = null;
  }

  mountIsland(document.getElementById('island-host'));
  wireInteractions();
  wireStore();

  try {
    await store.boot();
  } catch (err) {
    console.error('[boot]', err);
    toast('Não foi possível carregar o jogo. Recarregue a página.', 'error');
  }

  bootDone = true;
  applyAudio();
  if (store.state && !hasRendered) renderAll({ reason: 'boot' });
  lastMode = store.mode;

  const loader = document.getElementById('loader');
  if (loader) {
    loader.classList.add('done');
    setTimeout(() => loader.remove(), 750);
  }

  if (!store.state) {
    toast('Falha ao iniciar o jogo. Verifique sua conexão e recarregue.', 'error');
  }
}

boot();
