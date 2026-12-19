/* =========================================================================
   SPACE FARM — Motor de jogo compartilhado
   Funções puras sobre um estado serializável. O mesmo código roda no
   navegador (modo local / otimista) e no servidor (autoritativo).
   ========================================================================= */

import {
  STATE_VERSION, CROPS, ISLANDS, ISLAND_LIST, EVOLUTIONS, MAX_EVOLUTION,
  UPGRADES, DECORATIONS, DAILY_MISSIONS, PERMANENT_MISSIONS, EVENTS,
  STARTING, MATERIALS, MARKET, RARITY, ENERGY_REGEN_MS, WATER_REGEN_MS,
  DAILY_COOLDOWN_MS, FRIEND_GIFT_COINS, ENERGY_GEM_REFILL, GEM_COIN_RATE,
  BALANCE, xpToNext, shapeForEvolution, islandCostForEvolution,
  upgradeCost, dailyKey, weekKey, MATERIAL_LIST,
} from './config.js';

const clone = (v) => (typeof structuredClone === 'function'
  ? structuredClone(v)
  : JSON.parse(JSON.stringify(v)));

/* ------------------------------ Estado base ----------------------------- */
export function createState(profile = {}) {
  const now = Date.now();
  const id = profile.id || `guest_${Math.random().toString(36).slice(2, 10)}`;
  const state = {
    version: STATE_VERSION,
    player: {
      id: String(id),
      name: (profile.name || 'Comandante').slice(0, 24),
      username: profile.username || '',
      avatarUrl: profile.avatarUrl || '',
      isGuest: !!profile.isGuest,
      level: 1,
      xp: 0,
      coins: STARTING.coins,
      gems: STARTING.gems,
      energy: STARTING.energy,
      energyAt: now,
      water: STARTING.water,
      waterAt: now,
      createdAt: now,
      lastSeen: now,
    },
    activeIsland: 'terra',
    islands: {
      terra: { evolution: 1, plots: Array(9).fill(null), decor: [] },
    },
    inventory: {
      seeds: { ...STARTING.seeds },
      materials: { ...STARTING.materials },
    },
    upgrades: { irrigation: 0, fertilizer: 0, solar: 0, tank: 0, robotic: 0 },
    stats: {
      planted: 0, harvested: 0, watered: 0,
      coinsEarned: 0, coinsSpent: 0,
      upgrades: 0, evolutions: 0, islands: 1, rare: 0, maxPlots: 9,
      week: { key: weekKey(now), harvest: 0, coins: 0, xp: 0 },
    },
    missions: {
      dailyKey: dailyKey(now),
      daily: { plant: 0, harvest: 0, water: 0, earn: 0 },
      dailyClaimed: [],
      permClaimed: [],
      eventClaimed: [],
    },
    daily: { lastClaim: 0, streak: 0 },
    gifts: { date: '', ids: [] },
    messages: { read: [] },
    settings: { music: 0.45, sfx: 0.7, muted: false, reducedMotion: false },
    meta: { lastActionIds: [], createdAt: now },
  };
  return state;
}

/* Preenche campos ausentes em estados antigos (migração suave). */
function mergeDeep(base, override) {
  if (Array.isArray(base)) return Array.isArray(override) ? override : base;
  if (base && typeof base === 'object') {
    const out = { ...base };
    if (override && typeof override === 'object') {
      for (const key of Object.keys(override)) {
        out[key] = key in base ? mergeDeep(base[key], override[key]) : override[key];
      }
    }
    return out;
  }
  return override === undefined ? base : override;
}

export function normalizeState(state, profile = {}) {
  if (!state || typeof state !== 'object' || !state.player) {
    return createState(profile);
  }
  const base = createState({
    id: state.player.id || profile.id,
    name: state.player.name || profile.name,
    username: state.player.username || profile.username,
    avatarUrl: state.player.avatarUrl || profile.avatarUrl,
    isGuest: state.player.isGuest ?? profile.isGuest,
  });
  const merged = mergeDeep(base, state);
  merged.version = STATE_VERSION;

  // garante que todas as ilhas tenham a quantidade correta de terrenos
  for (const [id, island] of Object.entries(merged.islands)) {
    if (!island) continue;
    island.evolution = Math.min(MAX_EVOLUTION, Math.max(1, Math.floor(island.evolution || 1)));
    const total = shapeForEvolution(island.evolution).plots;
    if (!Array.isArray(island.plots)) island.plots = [];
    while (island.plots.length < total) island.plots.push(null);
    if (island.plots.length > total) island.plots.length = total;
    if (!Array.isArray(island.decor)) island.decor = [];
  }
  if (!merged.islands[merged.activeIsland]) {
    merged.activeIsland = Object.keys(merged.islands)[0] || 'terra';
  }
  merged.player.energy = Math.max(0, Math.min(energyMax(merged), merged.player.energy ?? 0));
  merged.player.water = Math.max(0, Math.min(waterMax(merged), merged.player.water ?? 0));
  merged.player.coins = Math.max(0, Math.floor(merged.player.coins || 0));
  merged.player.gems = Math.max(0, Math.floor(merged.player.gems || 0));
  merged.player.level = Math.max(1, Math.floor(merged.player.level || 1));
  syncMaxPlots(merged);
  return merged;
}

/* ------------------------------- Helpers -------------------------------- */
export function energyMax(state) {
  return 30 + (state.player.level - 1) * 5 + (state.upgrades.solar || 0) * 5;
}

export function waterMax(state) {
  return 20 + (state.upgrades.tank || 0) * 5;
}

export function growthMultiplier(state, islandId) {
  const island = ISLANDS[islandId];
  if (!island) return 1;
  const up = 1 + (state.upgrades.irrigation || 0) * 0.08;
  return island.growth * up;
}

export function yieldMultiplier(state, islandId) {
  const island = ISLANDS[islandId];
  if (!island) return 1;
  const up = 1 + (state.upgrades.fertilizer || 0) * 0.10;
  return island.yield * up;
}

export function islandUnlocked(state, islandId) {
  return !!state.islands[islandId];
}

export function unlockedIslands(state) {
  return Object.keys(state.islands);
}

export function gridSize(state, islandId) {
  const island = state.islands[islandId];
  if (!island) return 0;
  return shapeForEvolution(island.evolution).cols;
}

export function plotStage(plot, now = Date.now()) {
  if (!plot) return -1;
  const total = plot.readyAt - plot.plantedAt;
  if (total <= 0) return 3;
  const ratio = (now - plot.plantedAt) / total;
  if (ratio >= 1) return 3;
  if (ratio >= 0.66) return 2;
  if (ratio >= 0.28) return 1;
  return 0;
}

export function plotRemaining(plot, now = Date.now()) {
  if (!plot) return 0;
  return Math.max(0, plot.readyAt - now);
}

export function readyCount(state, islandId = state.activeIsland, now = Date.now()) {
  const island = state.islands[islandId];
  if (!island) return 0;
  return island.plots.reduce((acc, p) => acc + (p && plotStage(p, now) === 3 ? 1 : 0), 0);
}

export function plantedCount(state, islandId = state.activeIsland) {
  const island = state.islands[islandId];
  if (!island) return 0;
  return island.plots.filter(Boolean).length;
}

export function cropById(id) {
  return CROPS[id] || null;
}

export function xpNeeded(state) {
  return xpToNext(state.player.level);
}

export function missionProgress(state, mission) {
  if (mission.metric in state.missions.daily && DAILY_MISSIONS.some((m) => m.id === mission.id)) {
    return Math.min(state.missions.daily[mission.metric] || 0, mission.target);
  }
  const s = state.stats;
  switch (mission.metric) {
    case 'plant': return s.planted;
    case 'harvest': return s.harvested;
    case 'evolve': return s.evolutions;
    case 'islands': return s.islands;
    case 'level': return state.player.level;
    case 'rare': return s.rare;
    case 'plots': return s.maxPlots;
    case 'upgrade': return s.upgrades;
    case 'weekHarvest': return state.stats.week.harvest;
    case 'weekCoins': return state.stats.week.coins;
    default: return 0;
  }
}

export function eventProgress(state, event) {
  return Math.min(missionProgress(state, event), event.target);
}

/* --------------------------- Núcleo de mutação --------------------------- */
function addXp(state, amount, events) {
  if (amount <= 0) return;
  state.player.xp += amount;
  state.stats.week.xp += amount;
  let guard = 0;
  while (state.player.xp >= xpToNext(state.player.level) && guard < 50) {
    state.player.xp -= xpToNext(state.player.level);
    state.player.level += 1;
    state.player.gems += 2;
    state.player.energy = energyMax(state);
    state.player.energyAt = Date.now();
    events.push({ type: 'levelUp', level: state.player.level, gems: 2 });
    guard += 1;
  }
}

function addCoins(state, amount, events, reason) {
  if (amount <= 0) return;
  state.player.coins += amount;
  state.stats.coinsEarned += amount;
  state.stats.week.coins += amount;
  state.missions.daily.earn += amount;
  if (events) events.push({ type: 'coins', amount, reason });
}

function spendCoins(state, amount) {
  if (amount <= 0) return true;
  if (state.player.coins < amount) return false;
  state.player.coins -= amount;
  state.stats.coinsSpent += amount;
  return true;
}

function addMaterials(state, materials = {}) {
  for (const [id, qty] of Object.entries(materials)) {
    if (!qty) continue;
    state.inventory.materials[id] = (state.inventory.materials[id] || 0) + qty;
  }
}

function grantReward(state, reward, events, label) {
  if (!reward) return;
  if (reward.coins) addCoins(state, reward.coins, events, label);
  if (reward.gems) state.player.gems += reward.gems;
  if (reward.xp) addXp(state, reward.xp, events);
  if (reward.materials) addMaterials(state, reward.materials);
  if (reward.energy) {
    state.player.energy = Math.min(energyMax(state), state.player.energy + reward.energy);
  }
  events.push({ type: 'reward', label, reward });
}

function syncMaxPlots(state) {
  const max = Object.values(state.islands).reduce(
    (acc, isl) => Math.max(acc, isl.plots.length), 0,
  );
  state.stats.maxPlots = max;
}

function checkMaterials(state, cost = {}) {
  if (cost.alloy && (state.inventory.materials.alloy || 0) < cost.alloy) return 'alloy';
  if (cost.crystal && (state.inventory.materials.crystal || 0) < cost.crystal) return 'crystal';
  return null;
}

/* --------------------------------- Tick --------------------------------- */
/* Regenera energia/água, reseta missões diárias/semanais e devolve eventos.
   Idempotente em relação ao timestamp.                                       */
export function tick(state, now = Date.now()) {
  const events = [];
  const p = state.player;

  // proteção contra relógio adiantado
  if (p.energyAt > now) p.energyAt = now;
  if (p.waterAt > now) p.waterAt = now;

  const eMax = energyMax(state);
  if (p.energy < eMax) {
    const gain = Math.floor((now - p.energyAt) / ENERGY_REGEN_MS);
    if (gain > 0) {
      p.energy = Math.min(eMax, p.energy + gain);
      p.energyAt += gain * ENERGY_REGEN_MS;
      events.push({ type: 'energyRegen', amount: gain });
    }
  } else {
    p.energyAt = now;
  }

  const wMax = waterMax(state);
  if (p.water < wMax) {
    const gain = Math.floor((now - p.waterAt) / WATER_REGEN_MS);
    if (gain > 0) {
      p.water = Math.min(wMax, p.water + gain);
      p.waterAt += gain * WATER_REGEN_MS;
    }
  } else {
    p.waterAt = now;
  }

  const dk = dailyKey(now);
  if (state.missions.dailyKey !== dk) {
    state.missions.dailyKey = dk;
    state.missions.daily = { plant: 0, harvest: 0, water: 0, earn: 0 };
    state.missions.dailyClaimed = [];
    events.push({ type: 'dailyReset' });
  }

  const wk = weekKey(now);
  if (state.stats.week.key !== wk) {
    state.stats.week = { key: wk, harvest: 0, coins: 0, xp: 0 };
    state.missions.eventClaimed = [];
  }

  if (state.gifts.date !== dk) {
    state.gifts.date = dk;
    state.gifts.ids = [];
  }

  p.lastSeen = now;
  return events;
}

/* ------------------------------- Ações ---------------------------------- */
/* Cada ação retorna { ok, state, events, error }.                            */
export function applyAction(prevState, action, now = Date.now()) {
  const state = clone(prevState);
  const events = [];
  const fail = (error) => ({ ok: false, state: prevState, events: [], error });

  if (!action || typeof action.type !== 'string') return fail('Ação inválida.');
  const p = state.player;

  // deduplicação de ações repetidas (retry de rede)
  if (action.clientId) {
    state.meta.lastActionIds = state.meta.lastActionIds || [];
    if (state.meta.lastActionIds.includes(action.clientId)) {
      return { ok: true, state, events: [], duplicate: true };
    }
  }

  const remember = () => {
    if (!action.clientId) return;
    state.meta.lastActionIds.push(action.clientId);
    if (state.meta.lastActionIds.length > 60) {
      state.meta.lastActionIds.splice(0, state.meta.lastActionIds.length - 60);
    }
  };

  switch (action.type) {
    /* ------------------------------ Plantar ----------------------------- */
    case 'plant': {
      const { islandId = state.activeIsland, plot, cropId } = action;
      const island = state.islands[islandId];
      if (!island) return fail('Ilha não desbloqueada.');
      const idx = Number(plot);
      if (!Number.isInteger(idx) || idx < 0 || idx >= island.plots.length) return fail('Terreno inválido.');
      if (island.plots[idx]) return fail('Este terreno já está ocupado.');
      const crop = CROPS[cropId];
      if (!crop) return fail('Semente desconhecida.');
      if (p.level < crop.level) return fail(`Você precisa do nível ${crop.level} para plantar ${crop.name}.`);
      if (p.energy < 1) return fail('Sem energia. Aguarde a regeneração ou recarregue com gemas.');

      const stock = state.inventory.seeds[cropId] || 0;
      let usedSeed = false;
      if (stock > 0) {
        state.inventory.seeds[cropId] = stock - 1;
        usedSeed = true;
      } else {
        if (!spendCoins(state, crop.seedPrice)) return fail('Moedas insuficientes para comprar a semente.');
        events.push({ type: 'coins', amount: -crop.seedPrice, reason: 'seed' });
      }

      const duration = Math.max(3000, Math.round((crop.growSec * 1000) / growthMultiplier(state, islandId)));
      island.plots[idx] = {
        cropId, plantedAt: now, readyAt: now + duration, duration, watered: false,
      };
      p.energy -= 1;
      state.stats.planted += 1;
      state.missions.daily.plant += 1;

      events.push({ type: 'plant', islandId, plot: idx, cropId, duration, usedSeed });
      remember();
      return { ok: true, state, events };
    }

    /* ------------------------------- Regar ------------------------------ */
    case 'water': {
      const { islandId = state.activeIsland, plot } = action;
      const island = state.islands[islandId];
      if (!island) return fail('Ilha não desbloqueada.');
      const idx = Number(plot);
      const target = island.plots[idx];
      if (!target) return fail('Terreno vazio.');
      if (plotStage(target, now) === 3) return fail('A planta já está pronta para colher.');
      if (target.watered) return fail('Este terreno já foi regado.');
      if (p.water < 1) return fail('Sem água. A água se regenera com o tempo.');

      const speedup = Math.round(target.duration * BALANCE.waterSpeedup);
      target.readyAt = Math.max(now + 1500, target.readyAt - speedup);
      target.watered = true;
      p.water -= 1;
      state.stats.watered += 1;
      state.missions.daily.water += 1;

      events.push({ type: 'water', islandId, plot: idx, speedup });
      remember();
      return { ok: true, state, events };
    }

    case 'waterAll': {
      const islandId = action.islandId || state.activeIsland;
      const island = state.islands[islandId];
      if (!island) return fail('Ilha não desbloqueada.');
      let watered = 0;
      let speedupTotal = 0;
      island.plots.forEach((target, idx) => {
        if (!target || target.watered || plotStage(target, now) === 3) return;
        if (p.water < 1) return;
        const speedup = Math.round(target.duration * BALANCE.waterSpeedup);
        target.readyAt = Math.max(now + 1500, target.readyAt - speedup);
        target.watered = true;
        p.water -= 1;
        watered += 1;
        speedupTotal += speedup;
        state.stats.watered += 1;
        state.missions.daily.water += 1;
      });
      if (!watered) return fail('Nada para regar agora.');
      events.push({ type: 'water', islandId, plot: -1, watered, speedup: speedupTotal });
      remember();
      return { ok: true, state, events };
    }

    /* ------------------------------ Colher ------------------------------ */
    case 'harvest': {
      const { islandId = state.activeIsland, plot } = action;
      const island = state.islands[islandId];
      if (!island) return fail('Ilha não desbloqueada.');
      const idx = Number(plot);
      const target = island.plots[idx];
      if (!target) return fail('Terreno vazio.');
      if (plotStage(target, now) < 3) return fail('Ainda não está pronta.');

      const crop = CROPS[target.cropId];
      if (!crop) { island.plots[idx] = null; return fail('Cultura inválida. Terreno liberado.'); }

      const base = crop.sell * yieldMultiplier(state, islandId);
      const levelBonus = 1 + (p.level - 1) * 0.01;
      const coins = Math.max(1, Math.round(base * levelBonus));
      addCoins(state, coins, events, 'harvest');
      addXp(state, crop.xp, events);

      // materiais
      const materials = {};
      for (const [mat, chance] of Object.entries(crop.drops || {})) {
        if (Math.random() < chance) {
          const qty = RARITY[crop.rarity].tier >= 2 ? 2 : 1;
          materials[mat] = (materials[mat] || 0) + qty;
        }
      }
      addMaterials(state, materials);

      // semente de volta
      const seedChance = BALANCE.harvestSeedChance + (state.upgrades.robotic || 0) * 0.06;
      const gotSeed = Math.random() < seedChance;
      if (gotSeed) {
        state.inventory.seeds[crop.id] = (state.inventory.seeds[crop.id] || 0) + 1;
      }

      island.plots[idx] = null;
      state.stats.harvested += 1;
      state.stats.week.harvest += 1;
      state.missions.daily.harvest += 1;
      if (BALANCE.rareRarities.includes(crop.rarity)) state.stats.rare += 1;

      events.push({
        type: 'harvest', islandId, plot: idx, cropId: crop.id,
        coins, xp: crop.xp, materials, gotSeed,
      });
      remember();
      return { ok: true, state, events };
    }

    case 'harvestAll': {
      const islandId = action.islandId || state.activeIsland;
      const island = state.islands[islandId];
      if (!island) return fail('Ilha não desbloqueada.');
      let totalCoins = 0;
      let totalXp = 0;
      let count = 0;
      const harvested = [];
      island.plots.forEach((target, idx) => {
        if (!target || plotStage(target, now) < 3) return;
        const crop = CROPS[target.cropId];
        if (!crop) { island.plots[idx] = null; return; }
        const coins = Math.max(1, Math.round(crop.sell * yieldMultiplier(state, islandId) * (1 + (p.level - 1) * 0.01)));
        totalCoins += coins;
        totalXp += crop.xp;
        const materials = {};
        for (const [mat, chance] of Object.entries(crop.drops || {})) {
          if (Math.random() < chance) {
            materials[mat] = (materials[mat] || 0) + (RARITY[crop.rarity].tier >= 2 ? 2 : 1);
          }
        }
        addMaterials(state, materials);
        if (Math.random() < BALANCE.harvestSeedChance + (state.upgrades.robotic || 0) * 0.06) {
          state.inventory.seeds[crop.id] = (state.inventory.seeds[crop.id] || 0) + 1;
        }
        if (BALANCE.rareRarities.includes(crop.rarity)) state.stats.rare += 1;
        harvested.push({ plot: idx, cropId: crop.id, coins, materials });
        island.plots[idx] = null;
        count += 1;
      });
      if (!count) return fail('Nenhuma planta pronta para colher.');
      addCoins(state, totalCoins, events, 'harvestAll');
      addXp(state, totalXp, events);
      state.stats.harvested += count;
      state.stats.week.harvest += count;
      state.missions.daily.harvest += count;
      events.push({ type: 'harvestAll', islandId, count, coins: totalCoins, xp: totalXp, harvested });
      remember();
      return { ok: true, state, events };
    }

    /* ------------------------------ Evoluir ----------------------------- */
    case 'evolve': {
      const islandId = action.islandId || state.activeIsland;
      const island = state.islands[islandId];
      if (!island) return fail('Ilha não desbloqueada.');
      if (island.evolution >= MAX_EVOLUTION) return fail('Esta ilha já está no nível máximo.');
      const meta = ISLANDS[islandId];
      const next = island.evolution + 1;
      const cost = islandCostForEvolution(meta, next);
      if (p.level < cost.playerLevel) return fail(`Alcance o nível ${cost.playerLevel} para evoluir.`);
      if (p.coins < cost.coins) return fail('Moedas insuficientes.');
      const missing = checkMaterials(state, cost);
      if (missing) return fail(`Faltam ${MATERIALS[missing].name.toLowerCase()} para evoluir.`);
      spendCoins(state, cost.coins);
      state.inventory.materials.alloy -= cost.alloy;
      state.inventory.materials.crystal -= cost.crystal;

      const shape = shapeForEvolution(next);
      const total = shape.plots;
      const before = island.plots.length;
      while (island.plots.length < total) island.plots.push(null);
      island.evolution = next;
      state.stats.evolutions += 1;
      syncMaxPlots(state);

      events.push({
        type: 'evolve', islandId, level: next, grid: shape.cols,
        rows: shape.rows, cols: shape.cols, plots: shape.plots,
        added: total - before,
      });
      remember();
      return { ok: true, state, events };
    }

    /* ----------------------------- Comprar ilha ------------------------- */
    case 'buyIsland': {
      const islandId = action.islandId;
      const meta = ISLANDS[islandId];
      if (!meta) return fail('Ilha desconhecida.');
      if (state.islands[islandId]) return fail('Você já possui esta ilha.');
      if (p.level < meta.level) return fail(`Alcance o nível ${meta.level} para desbloquear ${meta.name}.`);
      if (p.coins < meta.cost.coins) return fail('Moedas insuficientes.');
      if ((state.inventory.materials.crystal || 0) < meta.cost.crystal) return fail('Cristais estelares insuficientes.');
      p.coins -= meta.cost.coins;
      state.stats.coinsSpent += meta.cost.coins;
      state.inventory.materials.crystal -= meta.cost.crystal;
      state.islands[islandId] = { evolution: 1, plots: Array(9).fill(null), decor: [] };
      state.stats.islands = Object.keys(state.islands).length;
      state.activeIsland = islandId;
      syncMaxPlots(state);
      events.push({ type: 'unlockIsland', islandId });
      remember();
      return { ok: true, state, events };
    }

    case 'setIsland': {
      if (!state.islands[action.islandId]) return fail('Ilha não desbloqueada.');
      state.activeIsland = action.islandId;
      events.push({ type: 'setIsland', islandId: action.islandId });
      remember();
      return { ok: true, state, events };
    }

    /* ------------------------------- Loja ------------------------------- */
    case 'buySeed': {
      const crop = CROPS[action.cropId];
      if (!crop) return fail('Semente desconhecida.');
      const qty = Math.max(1, Math.min(99, Math.floor(Number(action.qty) || 1)));
      if (p.level < crop.level) return fail(`Alcance o nível ${crop.level} para comprar esta semente.`);
      const total = crop.seedPrice * qty;
      if (!spendCoins(state, total)) return fail('Moedas insuficientes.');
      state.inventory.seeds[crop.id] = (state.inventory.seeds[crop.id] || 0) + qty;
      events.push({ type: 'buy', item: crop.id, qty, coins: total, kind: 'seed' });
      remember();
      return { ok: true, state, events };
    }

    case 'buyUpgrade': {
      const up = UPGRADES[action.upgradeId];
      if (!up) return fail('Melhoria desconhecida.');
      const level = state.upgrades[up.id] || 0;
      if (level >= up.max) return fail('Melhoria no nível máximo.');
      const cost = upgradeCost(up, level);
      if (!spendCoins(state, cost)) return fail('Moedas insuficientes.');
      state.upgrades[up.id] = level + 1;
      state.stats.upgrades += 1;
      if (up.id === 'solar') p.energy = Math.min(energyMax(state), p.energy + 5);
      if (up.id === 'tank') p.water = Math.min(waterMax(state), p.water + 5);
      events.push({ type: 'buy', kind: 'upgrade', item: up.id, level: level + 1, coins: cost });
      remember();
      return { ok: true, state, events };
    }

    case 'buyDecoration': {
      const decor = DECORATIONS[action.decorationId];
      if (!decor) return fail('Decoração desconhecida.');
      const islandId = action.islandId || state.activeIsland;
      const island = state.islands[islandId];
      if (!island) return fail('Ilha não desbloqueada.');
      if (island.decor.includes(decor.id)) return fail('Você já possui esta decoração nesta ilha.');
      if (!spendCoins(state, decor.price)) return fail('Moedas insuficientes.');
      island.decor.push(decor.id);
      events.push({ type: 'buy', kind: 'decoration', item: decor.id, coins: decor.price, islandId });
      remember();
      return { ok: true, state, events };
    }

    case 'buyGemsWithCoins': {
      const qty = Math.max(1, Math.min(50, Math.floor(Number(action.qty) || 1)));
      const cost = GEM_COIN_RATE * qty * 20; // 500 moedas por gema
      if (!spendCoins(state, cost)) return fail('Moedas insuficientes.');
      p.gems += qty;
      events.push({ type: 'buy', kind: 'gems', qty, coins: cost });
      remember();
      return { ok: true, state, events };
    }

    case 'tradeMaterial': {
      const mat = MATERIALS[action.material];
      if (!mat) return fail('Material desconhecido.');
      const qty = Math.max(1, Math.min(999, Math.floor(Number(action.qty) || 1)));
      const have = state.inventory.materials[mat.id] || 0;
      if (action.direction === 'sell') {
        if (have < qty) return fail('Quantidade insuficiente.');
        state.inventory.materials[mat.id] = have - qty;
        addCoins(state, MARKET.sell[mat.id] * qty, events, 'market');
        events.push({ type: 'sellMaterial', material: mat.id, qty, coins: MARKET.sell[mat.id] * qty });
      } else {
        const cost = MARKET.buy[mat.id] * qty;
        if (p.gems < cost) return fail('Gemas insuficientes.');
        p.gems -= cost;
        state.inventory.materials[mat.id] = have + qty;
        events.push({ type: 'buyMaterial', material: mat.id, qty, gems: cost });
      }
      remember();
      return { ok: true, state, events };
    }

    /* ----------------------------- Missões ------------------------------ */
    case 'claimMission': {
      const kind = action.kind === 'permanent' ? 'permanent' : 'daily';
      const list = kind === 'permanent' ? PERMANENT_MISSIONS : DAILY_MISSIONS;
      const mission = list.find((m) => m.id === action.missionId);
      if (!mission) return fail('Missão desconhecida.');
      const claimed = kind === 'permanent' ? state.missions.permClaimed : state.missions.dailyClaimed;
      if (claimed.includes(mission.id)) return fail('Recompensa já coletada.');
      if (missionProgress(state, mission) < mission.target) return fail('Missão ainda não concluída.');
      claimed.push(mission.id);
      grantReward(state, mission.reward, events, mission.title);
      events.push({ type: 'missionComplete', missionId: mission.id, kind });
      remember();
      return { ok: true, state, events };
    }

    case 'claimEvent': {
      const event = EVENTS.find((e) => e.id === action.eventId);
      if (!event) return fail('Evento desconhecido.');
      if (state.missions.eventClaimed.includes(event.id)) return fail('Recompensa já coletada.');
      if (eventProgress(state, event) < event.target) return fail('Evento ainda não concluído.');
      state.missions.eventClaimed.push(event.id);
      grantReward(state, event.reward, events, event.name);
      events.push({ type: 'eventComplete', eventId: event.id });
      remember();
      return { ok: true, state, events };
    }

    case 'claimDaily': {
      const elapsed = now - (state.daily.lastClaim || 0);
      if (state.daily.lastClaim && elapsed < DAILY_COOLDOWN_MS) {
        return fail('O próximo presente estará disponível em breve.');
      }
      if (state.daily.lastClaim && elapsed > 48 * 60 * 60 * 1000) state.daily.streak = 0;
      const day = (state.daily.streak % 7) + 1;
      const reward = {
        coins: 120 * day,
        gems: day >= 3 ? Math.ceil(day / 2) : 0,
        energy: 10,
        xp: 10 * day,
      };
      state.daily.streak = state.daily.streak % 7 + 1;
      state.daily.lastClaim = now;
      grantReward(state, reward, events, `Presente do dia ${day}`);
      events.push({ type: 'dailyClaim', day, reward });
      remember();
      return { ok: true, state, events };
    }

    case 'claimGift': {
      const friendId = String(action.friendId || '');
      if (!friendId) return fail('Amigo inválido.');
      if (state.gifts.ids.includes(friendId)) return fail('Você já enviou um presente hoje.');
      state.gifts.ids.push(friendId);
      addCoins(state, FRIEND_GIFT_COINS, events, 'gift');
      events.push({ type: 'gift', friendId, coins: FRIEND_GIFT_COINS });
      remember();
      return { ok: true, state, events };
    }

    case 'refillEnergy': {
      if (p.energy >= energyMax(state)) return fail('Sua energia já está cheia.');
      if (p.gems < ENERGY_GEM_REFILL) return fail('Gemas insuficientes.');
      p.gems -= ENERGY_GEM_REFILL;
      p.energy = energyMax(state);
      p.energyAt = now;
      events.push({ type: 'energyRefill', gems: ENERGY_GEM_REFILL });
      remember();
      return { ok: true, state, events };
    }

    case 'refillWater': {
      if (p.water >= waterMax(state)) return fail('Sua água já está cheia.');
      if (p.gems < 3) return fail('Gemas insuficientes.');
      p.gems -= 3;
      p.water = waterMax(state);
      p.waterAt = now;
      events.push({ type: 'waterRefill', gems: 3 });
      remember();
      return { ok: true, state, events };
    }

    /* ----------------------------- Ajustes ------------------------------ */
    case 'updateSettings': {
      const s = action.settings || {};
      if (typeof s.music === 'number') state.settings.music = Math.max(0, Math.min(1, s.music));
      if (typeof s.sfx === 'number') state.settings.sfx = Math.max(0, Math.min(1, s.sfx));
      if (typeof s.muted === 'boolean') state.settings.muted = s.muted;
      if (typeof s.reducedMotion === 'boolean') state.settings.reducedMotion = s.reducedMotion;
      return { ok: true, state, events: [] };
    }

    case 'rename': {
      const name = String(action.name || '').trim().slice(0, 20);
      if (name.length < 2) return fail('O nome precisa ter ao menos 2 caracteres.');
      p.name = name;
      events.push({ type: 'rename', name });
      remember();
      return { ok: true, state, events };
    }

    case 'readMessages': {
      const ids = Array.isArray(action.ids) ? action.ids : [];
      for (const id of ids) {
        if (!state.messages.read.includes(id)) state.messages.read.push(id);
      }
      return { ok: true, state, events: [] };
    }

    case 'syncSettings': {
      return { ok: true, state, events: [] };
    }

    default:
      return fail('Ação desconhecida.');
  }
}

/* --------------------------- Utilidades de UI --------------------------- */
export function formatNumber(n) {
  const num = Math.round(Number(n) || 0);
  if (Math.abs(num) >= 1e9) return `${(num / 1e9).toFixed(2).replace('.', ',')}B`;
  if (Math.abs(num) >= 1e6) return `${(num / 1e6).toFixed(2).replace('.', ',')}M`;
  if (Math.abs(num) >= 1e4) return `${(num / 1e3).toFixed(1).replace('.', ',')}k`;
  return num.toLocaleString('pt-BR');
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

export function nextLevelProgress(state) {
  return {
    xp: state.player.xp,
    needed: xpToNext(state.player.level),
    level: state.player.level,
  };
}

export function materialLabel(id) {
  return MATERIALS[id]?.name || id;
}

export function islandNextCost(state, islandId) {
  const island = state.islands[islandId];
  if (!island) return null;
  const next = island.evolution + 1;
  if (next > MAX_EVOLUTION) return null;
  return islandCostForEvolution(ISLANDS[islandId], next);
}

export function canEvolve(state, islandId) {
  const island = state.islands[islandId];
  if (!island || island.evolution >= MAX_EVOLUTION) return { ok: false, reason: 'Máximo' };
  const cost = islandNextCost(state, islandId);
  if (state.player.level < cost.playerLevel) return { ok: false, reason: `Nível ${cost.playerLevel}` };
  if (state.player.coins < cost.coins) return { ok: false, reason: 'Moedas' };
  if ((state.inventory.materials.alloy || 0) < cost.alloy) return { ok: false, reason: 'Liga' };
  if ((state.inventory.materials.crystal || 0) < cost.crystal) return { ok: false, reason: 'Cristal' };
  return { ok: true, cost };
}

/* Ranking local (modo offline) — gera fazendeiros fictícios estáveis. */
export function localLeaderboard(state, type = 'global') {
  const names = [
    'Nova', 'Kai', 'Luna', 'Orion', 'Vega', 'Mira', 'Atlas', 'Lyra', 'Ryo', 'Sena',
    'Íris', 'Theo', 'Zara', 'Nilo', 'Aurora', 'Cael', 'Duna', 'Eos', 'Fénix', 'Gaia',
  ];
  const avatars = ['🚀', '👩‍🚀', '🧑‍🚀', '🛰️', '🌙', '⭐', '🪐', '☄️', '🌌', '🤖'];
  const rows = [];
  const seedBase = 7;
  for (let i = 0; i < 24; i += 1) {
    const n = names[(i + seedBase) % names.length];
    const level = Math.max(2, 24 - i + ((i * 7) % 5));
    const coins = Math.round(180000 / (i + 1.7) + 1200);
    const islands = Math.max(1, 6 - Math.floor(i / 4));
    const harvest = Math.round(4200 / (i + 1.4));
    const plots = Math.max(9, 35 - i);
    let value = level * 100;
    if (type === 'wealth') value = coins;
    else if (type === 'islands') value = islands;
    else if (type === 'crops') value = harvest;
    else if (type === 'weekly') value = Math.round(harvest / 3);
    rows.push({
      id: `bot_${i}`, name: n, avatar: avatars[i % avatars.length],
      level, coins, islands, harvest, plots, value, isBot: true,
    });
  }
  const me = {
    id: state.player.id, name: state.player.name,
    avatar: state.player.avatarUrl || '🧑‍🚀',
    level: state.player.level, coins: state.player.coins,
    islands: Object.keys(state.islands).length,
    harvest: state.stats.harvested,
    plots: state.stats.maxPlots,
    isMe: true,
  };
  me.value = type === 'wealth' ? me.coins
    : type === 'islands' ? me.islands
      : type === 'crops' ? me.harvest
        : type === 'weekly' ? state.stats.week.harvest
          : me.level * 100 + me.harvest;
  rows.push(me);
  rows.sort((a, b) => b.value - a.value || b.level - a.level);
  return rows.map((r, i) => ({ ...r, rank: i + 1 }));
}

export { EVOLUTIONS, MAX_EVOLUTION, MATERIAL_LIST, ISLAND_LIST, DAILY_MISSIONS, PERMANENT_MISSIONS, EVENTS };
