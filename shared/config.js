/* =========================================================================
   SPACE FARM — Configuração compartilhada (cliente + servidor)
   Todos os números do jogo vivem aqui para manter a economia equilibrada
   e permitir ajustes sem tocar na lógica.
   ========================================================================= */

export const STATE_VERSION = 4;

export const GRID_SIZES = { 1: 3, 2: 4, 3: 5, 4: 6, 5: 7, 6: 8 };
export const MAX_EVOLUTION = 6;

export const ENERGY_REGEN_MS = 100 * 1000; // 1 energia a cada 100s
export const WATER_REGEN_MS = 120 * 1000;  // 1 água a cada 120s
export const DAILY_COOLDOWN_MS = 22 * 60 * 60 * 1000;
export const FRIEND_GIFT_COINS = 30;

export const RARITY = {
  common:    { id: 'common',    label: 'Comum',    color: '#9fb3c8', glow: '#dbe8f5', tier: 0 },
  uncommon:  { id: 'uncommon',  label: 'Incomum',  color: '#54e6a5', glow: '#a7ffd4', tier: 1 },
  rare:      { id: 'rare',      label: 'Raro',     color: '#59b4ff', glow: '#b6e2ff', tier: 2 },
  epic:      { id: 'epic',      label: 'Épico',    color: '#c084fc', glow: '#e9d2ff', tier: 3 },
  legendary: { id: 'legendary', label: 'Lendário', color: '#ffd166', glow: '#fff0bd', tier: 4 },
};

/* ------------------------------- Plantações ------------------------------ */
/* sprite.type define o desenho procedural: sprout | mushroom | flower |
   crystal | star | pod                                                      */
export const CROPS = {
  broto: {
    id: 'broto', name: 'Broto Lunar', rarity: 'common', level: 1,
    seedPrice: 8, growSec: 45, sell: 16, xp: 4,
    desc: 'O primeiro broto cultivado em solo espacial. Cresce rápido e alegra a ilha.',
    sprite: { type: 'sprout', leaf: '#7cf2b0', leaf2: '#37c785', fruit: '#b9ffe0' },
    drops: { alloy: 0.12 },
  },
  alga: {
    id: 'alga', name: 'Alga Estelar', rarity: 'common', level: 1,
    seedPrice: 18, growSec: 180, sell: 46, xp: 9,
    desc: 'Algas bioluminescentes que filtram a poeira cósmica e brilham à noite.',
    sprite: { type: 'sprout', leaf: '#5ce1e6', leaf2: '#1f9fb8', fruit: '#b8fbff' },
    drops: { alloy: 0.18, bio: 0.06 },
  },
  cogumelo: {
    id: 'cogumelo', name: 'Cogumelo Nebuloso', rarity: 'uncommon', level: 2,
    seedPrice: 45, growSec: 420, sell: 118, xp: 20,
    desc: 'Cresce em bolsões de nebulosa. Suas esporos têm propriedades curativas.',
    sprite: { type: 'mushroom', leaf: '#9d7bff', leaf2: '#6a4bd8', fruit: '#ff9de2' },
    drops: { alloy: 0.22, bio: 0.14 },
  },
  raiz: {
    id: 'raiz', name: 'Raiz de Plasma', rarity: 'uncommon', level: 3,
    seedPrice: 90, growSec: 900, sell: 262, xp: 40,
    desc: 'Absorve energia de tempestades solares. Pode ser usada em ligas raras.',
    sprite: { type: 'pod', leaf: '#ff9f5a', leaf2: '#e2662f', fruit: '#ffd7a1' },
    drops: { alloy: 0.3, bio: 0.2, crystal: 0.02 },
  },
  quartzo: {
    id: 'quartzo', name: 'Flor de Quartzo', rarity: 'rare', level: 5,
    seedPrice: 180, growSec: 1800, sell: 585, xp: 80,
    desc: 'Pétalas de quartzo puro. Cada flor guarda uma pequena quantidade de luz.',
    sprite: { type: 'flower', leaf: '#5ef0c0', leaf2: '#1fb892', fruit: '#ff9ad5' },
    drops: { alloy: 0.35, crystal: 0.12, bio: 0.25 },
  },
  cometa: {
    id: 'cometa', name: 'Fruta de Cometa', rarity: 'rare', level: 8,
    seedPrice: 320, growSec: 3600, sell: 1120, xp: 150,
    desc: 'Nasce de sementes que viajam em cometas. Doce como poeira de estrelas.',
    sprite: { type: 'pod', leaf: '#8ab4ff', leaf2: '#4f74e0', fruit: '#ffe9a8' },
    drops: { alloy: 0.4, crystal: 0.18, bio: 0.3 },
  },
  orquidea: {
    id: 'orquidea', name: 'Orquídea de Cristal', rarity: 'epic', level: 12,
    seedPrice: 700, growSec: 7200, sell: 2650, xp: 320,
    desc: 'Raríssima. Suas raízes se entrelaçam com veios de cristal estelar.',
    sprite: { type: 'crystal', leaf: '#7ad7ff', leaf2: '#3a7bd5', fruit: '#e0c3ff' },
    drops: { alloy: 0.45, crystal: 0.35, bio: 0.35 },
  },
  estrela: {
    id: 'estrela', name: 'Estrela Dourada', rarity: 'legendary', level: 18,
    seedPrice: 1500, growSec: 14400, sell: 6400, xp: 700,
    desc: 'A colheita mais valiosa do universo conhecido. Brilha como um sol em miniatura.',
    sprite: { type: 'star', leaf: '#ffd166', leaf2: '#e09b2d', fruit: '#fff4c2' },
    drops: { alloy: 0.5, crystal: 0.5, bio: 0.5 },
  },
};

export const CROP_LIST = Object.values(CROPS);

/* --------------------------------- Ilhas -------------------------------- */
export const ISLANDS = {
  terra: {
    id: 'terra', name: 'Terra Nova', subtitle: 'Berço da fazenda', level: 1,
    cost: { coins: 0, crystal: 0 }, evolveMult: 1, growth: 1, yield: 1,
    desc: 'Uma ilha verde e acolhedora, cercada por um oceano de estrelas. Perfeita para começar.',
    palette: {
      grass: '#6ee08a', grass2: '#3fae62', soil: '#8a5a3b', soil2: '#5b3a27',
      rock: '#3a2c4e', rock2: '#241a33', glow: '#7cf2b0', accent: '#b8ffd9',
      ambient: '#123b3a',
    },
    decorTypes: ['tree', 'rock', 'tree', 'flower'],
  },
  vulcan: {
    id: 'vulcan', name: 'Forja Vulcânica', subtitle: 'Fogo e magma', level: 4,
    cost: { coins: 2500, crystal: 8 }, evolveMult: 1.4, growth: 1.15, yield: 1.1,
    desc: 'Solo escuro banhado por rios de lava. O calor acelera o crescimento das plantas.',
    palette: {
      grass: '#6b4b5a', grass2: '#3c2937', soil: '#3a2b2b', soil2: '#241a1a',
      rock: '#2a1a24', rock2: '#170f17', glow: '#ff8a4c', accent: '#ffc27a',
      ambient: '#3a1620',
    },
    decorTypes: ['lava', 'rock', 'crystal', 'rock'],
  },
  gelo: {
    id: 'gelo', name: 'Geleira Nébula', subtitle: 'Silêncio congelado', level: 6,
    cost: { coins: 6000, crystal: 15 }, evolveMult: 1.9, growth: 1.25, yield: 1.15,
    desc: 'Uma geleira flutuante onde a neve cai para cima. Plantas raras florescem no gelo.',
    palette: {
      grass: '#d9f6ff', grass2: '#9fd8ee', soil: '#7fa7c4', soil2: '#527a99',
      rock: '#3d5a78', rock2: '#243b52', glow: '#8fe6ff', accent: '#e8fbff',
      ambient: '#123246',
    },
    decorTypes: ['ice', 'crystal', 'ice', 'rock'],
  },
  lua: {
    id: 'lua', name: 'Base Lunar', subtitle: 'Crateras prateadas', level: 9,
    cost: { coins: 14000, crystal: 25 }, evolveMult: 2.6, growth: 1.3, yield: 1.2,
    desc: 'Antiga base de pesquisa abandonada. Os cristais lunares nutrem o solo cinzento.',
    palette: {
      grass: '#b9c4d6', grass2: '#8996ad', soil: '#6f7789', soil2: '#4b5261',
      rock: '#3b4152', rock2: '#242834', glow: '#cfd8ff', accent: '#f0f3ff',
      ambient: '#1c2340',
    },
    decorTypes: ['crystal', 'rock', 'satellite', 'rock'],
  },
  cristal: {
    id: 'cristal', name: 'Jardim de Cristal', subtitle: 'Luz prismática', level: 13,
    cost: { coins: 32000, crystal: 60 }, evolveMult: 3.4, growth: 1.4, yield: 1.25,
    desc: 'Uma ilha inteira formada por cristais vivos que cantam quando o vento solar passa.',
    palette: {
      grass: '#c9a8ff', grass2: '#9a6fe0', soil: '#6b4e9e', soil2: '#48326f',
      rock: '#372a5c', rock2: '#211838', glow: '#e0b8ff', accent: '#f6e6ff',
      ambient: '#2a1c4d',
    },
    decorTypes: ['crystal', 'crystal', 'flower', 'crystal'],
  },
  galaxia: {
    id: 'galaxia', name: 'Ilha Galáctica', subtitle: 'Nebulosa viva', level: 18,
    cost: { coins: 80000, crystal: 150 }, evolveMult: 4.4, growth: 1.5, yield: 1.35,
    desc: 'Um fragmento de nebulosa solidificado. A ilha mais rara e produtiva de Space Farm.',
    palette: {
      grass: '#7a8cff', grass2: '#4a58d6', soil: '#3c3f8f', soil2: '#25275e',
      rock: '#221f52', rock2: '#131130', glow: '#9db4ff', accent: '#e2e8ff',
      ambient: '#1a1850',
    },
    decorTypes: ['star', 'crystal', 'star', 'satellite'],
  },
};

export const ISLAND_LIST = Object.values(ISLANDS);

/* ------------------------------- Evoluções ------------------------------- */
/* Custo base multiplicado por evolveMult da ilha.                              */
export const EVOLUTIONS = [
  { level: 1, grid: 3, plots: 9,  cost: { coins: 0,     alloy: 0,   crystal: 0 },  playerLevel: 1 },
  { level: 2, grid: 4, plots: 16, cost: { coins: 800,   alloy: 5,   crystal: 0 },  playerLevel: 2 },
  { level: 3, grid: 5, plots: 25, cost: { coins: 2600,  alloy: 12,  crystal: 3 },  playerLevel: 4 },
  { level: 4, grid: 6, plots: 36, cost: { coins: 8000,  alloy: 30,  crystal: 8 },  playerLevel: 7 },
  { level: 5, grid: 7, plots: 49, cost: { coins: 24000, alloy: 70,  crystal: 20 }, playerLevel: 11 },
  { level: 6, grid: 8, plots: 64, cost: { coins: 60000, alloy: 150, crystal: 50 }, playerLevel: 16 },
];

/* ------------------------------- Melhorias ------------------------------- */
export const UPGRADES = {
  irrigation: {
    id: 'irrigation', name: 'Irrigação Orbital', icon: 'droplet',
    desc: '+8% de velocidade de crescimento por nível.', max: 5, base: 1200, per: 0.08, unit: '%',
  },
  fertilizer: {
    id: 'fertilizer', name: 'Fertilizante Quântico', icon: 'flask',
    desc: '+10% de moedas na colheita por nível.', max: 5, base: 1500, per: 0.10, unit: '%',
  },
  solar: {
    id: 'solar', name: 'Painel Solar', icon: 'sun',
    desc: '+5 de energia máxima por nível.', max: 5, base: 900, per: 5, unit: '',
  },
  tank: {
    id: 'tank', name: 'Tanque de Água', icon: 'wave',
    desc: '+5 de água máxima por nível.', max: 5, base: 900, per: 5, unit: '',
  },
  robotic: {
    id: 'robotic', name: 'Braço Robótico', icon: 'bot',
    desc: '+6% de chance de sementes extras na colheita.', max: 5, base: 2000, per: 0.06, unit: '%',
  },
};

export const UPGRADE_LIST = Object.values(UPGRADES);

/* ------------------------------- Decorações ------------------------------ */
export const DECORATIONS = {
  arvore_cristal: {
    id: 'arvore_cristal', name: 'Árvore de Cristal', type: 'tree', price: 450,
    desc: 'Uma árvore que refrata a luz das estrelas.', palette: { a: '#8ef0d0', b: '#2fae91', c: '#d8fff3' },
  },
  fonte_estelar: {
    id: 'fonte_estelar', name: 'Fonte de Estrelas', type: 'fountain', price: 900,
    desc: 'Um jato de poeira estelar que nunca se esgota.', palette: { a: '#8fd8ff', b: '#4a7bd8', c: '#e8f7ff' },
  },
  cristal_flutuante: {
    id: 'cristal_flutuante', name: 'Cristal Flutuante', type: 'crystal', price: 1200,
    desc: 'Um cristal que levita e pulsa lentamente.', palette: { a: '#c9a8ff', b: '#7b4fd8', c: '#f2e6ff' },
  },
  satelite: {
    id: 'satelite', name: 'Satélite Antigo', type: 'satellite', price: 1600,
    desc: 'Ainda transmite sinais de uma galáxia distante.', palette: { a: '#cfd8ea', b: '#6b7694', c: '#ffd166' },
  },
  balao_nebulosa: {
    id: 'balao_nebulosa', name: 'Balão Nebulosa', type: 'balloon', price: 2200,
    desc: 'Flutua preso por um fio de luz.', palette: { a: '#ff9ad5', b: '#a44fd8', c: '#ffe0f4' },
  },
  farol_cosmico: {
    id: 'farol_cosmico', name: 'Farol Cósmico', type: 'beacon', price: 3000,
    desc: 'Guia viajantes perdidos até sua fazenda.', palette: { a: '#ffe08a', b: '#d89b2d', c: '#fff6d6' },
  },
};

export const DECORATION_LIST = Object.values(DECORATIONS);

/* -------------------------------- Missões -------------------------------- */
export const DAILY_MISSIONS = [
  { id: 'd_plant',  title: 'Semear o cosmos', desc: 'Plante 12 sementes',            metric: 'plant',   target: 12,   reward: { coins: 250, gems: 3, xp: 40 } },
  { id: 'd_harvest', title: 'Colheita estelar', desc: 'Colha 8 plantas',              metric: 'harvest', target: 8,    reward: { coins: 300, gems: 4, xp: 55 } },
  { id: 'd_water',  title: 'Chuva de nébula', desc: 'Regue 6 terrenos',               metric: 'water',   target: 6,    reward: { coins: 150, gems: 2, xp: 25 } },
  { id: 'd_earn',   title: 'Créditos cósmicos', desc: 'Ganhe 800 moedas',             metric: 'earn',    target: 800,  reward: { coins: 400, gems: 5, xp: 60 } },
];

export const PERMANENT_MISSIONS = [
  { id: 'p_plant',   title: 'Jardineiro galáctico', desc: 'Plante 50 sementes',        metric: 'plant',    target: 50,   reward: { coins: 1000, gems: 10, xp: 120 } },
  { id: 'p_harvest', title: 'Mestre da colheita',   desc: 'Colha 100 plantas',         metric: 'harvest',  target: 100,  reward: { coins: 2500, gems: 20, xp: 260 } },
  { id: 'p_evolve',  title: 'Crescer sem limites',  desc: 'Evolua uma ilha',           metric: 'evolve',   target: 1,    reward: { coins: 1500, gems: 8, xp: 150, materials: { alloy: 8 } } },
  { id: 'p_islands', title: 'Explorador de mundos', desc: 'Desbloqueie 2 ilhas',       metric: 'islands',  target: 2,    reward: { coins: 5000, gems: 20, xp: 400 } },
  { id: 'p_level',   title: 'Ascensão estelar',     desc: 'Alcance o nível 10',        metric: 'level',    target: 10,   reward: { coins: 3000, gems: 15, xp: 0 } },
  { id: 'p_rare',    title: 'Caçador de raridades', desc: 'Colha 10 plantas raras',    metric: 'rare',     target: 10,   reward: { coins: 2000, gems: 10, xp: 200, materials: { crystal: 25 } } },
  { id: 'p_plots',   title: 'Fazenda infinita',     desc: 'Tenha 36 terrenos',         metric: 'plots',    target: 36,   reward: { coins: 4000, gems: 12, xp: 300 } },
];

/* -------------------------------- Eventos -------------------------------- */
export const EVENTS = [
  {
    id: 'meteoros', name: 'Chuva de Meteoros', icon: 'meteor',
    desc: 'Colha plantas durante a semana para coletar poeira estelar.',
    metric: 'weekHarvest', target: 15,
    reward: { coins: 800, gems: 5, xp: 120, materials: { crystal: 5 } },
  },
  {
    id: 'colheita_dupla', name: 'Festival da Colheita Dupla', icon: 'star',
    desc: 'Ganhe moedas nesta semana para desbloquear o baú do festival.',
    metric: 'weekCoins', target: 3000,
    reward: { coins: 1500, gems: 8, xp: 200 },
  },
];

/* ------------------------------- Constantes ------------------------------ */
export const STARTING = {
  coins: 500,
  gems: 15,
  energy: 30,
  water: 20,
  seeds: { broto: 5 },
  materials: { alloy: 0, crystal: 0, bio: 0 },
};

export const MATERIALS = {
  alloy:   { id: 'alloy',   name: 'Liga Estelar',   color: '#9fd8ff', desc: 'Liga metálica usada em evoluções.' },
  crystal: { id: 'crystal', name: 'Cristal Estelar', color: '#c9a8ff', desc: 'Cristal raro usado em ilhas e evoluções.' },
  bio:     { id: 'bio',     name: 'Biomassa',        color: '#7cf2b0', desc: 'Matéria orgânica para trocas no mercado.' },
};

export const MATERIAL_LIST = Object.values(MATERIALS);

export const MARKET = {
  sell: { alloy: 12, crystal: 35, bio: 6 },   // moedas por unidade
  buy:  { alloy: 3,  crystal: 8,  bio: 2 },   // gemas por unidade
};

export const ENERGY_GEM_REFILL = 5;
export const GEM_COIN_RATE = 25; // moedas por gema na loja de ouro

/* Curva de experiência: XP necessária para ir do nível atual ao próximo. */
export function xpToNext(level) {
  return Math.round(80 * Math.pow(level, 1.42) + 20 * level);
}

export function levelFromXp(totalXp) {
  let level = 1;
  let remaining = totalXp;
  while (level < 60 && remaining >= xpToNext(level)) {
    remaining -= xpToNext(level);
    level += 1;
  }
  return { level, xp: remaining, needed: xpToNext(level) };
}

export function gridForEvolution(evolution) {
  return GRID_SIZES[Math.min(MAX_EVOLUTION, Math.max(1, evolution))];
}

export function islandCostForEvolution(island, level) {
  const evo = EVOLUTIONS.find((e) => e.level === level);
  if (!evo) return null;
  const mult = island.evolveMult || 1;
  return {
    coins: Math.round(evo.cost.coins * mult),
    alloy: Math.round(evo.cost.alloy * mult),
    crystal: Math.round(evo.cost.crystal * mult),
    playerLevel: evo.playerLevel,
  };
}

export function upgradeCost(upgrade, currentLevel) {
  return Math.round(upgrade.base * Math.pow(currentLevel + 1, 1.55));
}

export function dailyKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

export function weekKey(now = Date.now()) {
  const d = new Date(now);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/* Curva de dificuldade das missões diárias (mantida para futuro balanceamento) */
export const BALANCE = {
  harvestSeedChance: 0.28,
  rareRarities: ['rare', 'epic', 'legendary'],
  waterSpeedup: 0.18,
  maxOfflineHours: 24 * 14,
};
