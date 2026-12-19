/* Fazendeiros fictícios para dar vida ao ranking, amigos e visitas
   (usados no modo local e para preencher o ranking em servidores novos). */

import { ISLAND_LIST, CROPS } from './config.js';

const RAW = [
  // nome, emoji, nível, moedas, ilhas, colheitas, colheitasSemana, raras, terrenos
  ['Nova', '🚀', 22, 96400, 5, 1280, 172, 148, 49],
  ['Kai', '🧑‍🚀', 19, 74200, 4, 1045, 141, 96, 36],
  ['Luna', '🌙', 17, 61800, 4, 920, 118, 74, 36],
  ['Orion', '⭐', 16, 52300, 3, 812, 132, 61, 25],
  ['Vega', '☄️', 15, 48100, 3, 770, 96, 55, 25],
  ['Mira', '🪐', 14, 39900, 3, 688, 104, 48, 25],
  ['Atlas', '🛰️', 13, 35100, 3, 602, 88, 39, 16],
  ['Lyra', '✨', 13, 32700, 2, 577, 122, 44, 25],
  ['Ryo', '🤖', 12, 29800, 3, 540, 79, 35, 16],
  ['Sena', '👩‍🚀', 12, 27500, 2, 512, 91, 33, 16],
  ['Íris', '🌸', 11, 24100, 2, 470, 84, 29, 16],
  ['Theo', '🔭', 10, 21300, 2, 421, 70, 24, 16],
  ['Zara', '💎', 10, 19800, 2, 398, 75, 26, 16],
  ['Nilo', '🛸', 9, 17200, 2, 355, 64, 21, 9],
  ['Aurora', '🌈', 8, 14900, 2, 326, 69, 18, 9],
  ['Cael', '🌟', 7, 12300, 1, 288, 52, 15, 16],
  ['Duna', '🏜️', 6, 9800, 1, 240, 47, 12, 9],
  ['Eos', '🌅', 5, 7600, 1, 198, 41, 9, 9],
  ['Fénix', '🔥', 4, 5400, 1, 150, 35, 6, 9],
  ['Gaia', '🌱', 3, 3400, 1, 110, 28, 4, 9],
];

const EVO_BY_PLOTS = { 9: 1, 16: 2, 25: 3, 36: 4, 49: 5, 64: 6 };

export const BOT_PLAYERS = RAW.map(([name, emoji, level, coins, islands, harvest, weeklyHarvest, rare, plots], i) => ({
  id: `bot_${i + 1}`,
  name, emoji, avatarUrl: '', level, coins, islands, harvest, weeklyHarvest, rare, plots,
  xp: (level * 100) % 400,
  isBot: true,
  islandsOwned: ISLAND_LIST.slice(0, Math.min(islands, ISLAND_LIST.length)).map((x) => x.id),
}));

export function botProfile(bot) {
  return {
    id: bot.id, name: bot.name, avatarUrl: '', emoji: bot.emoji,
    level: bot.level, coins: bot.coins, gems: 0,
    islands: bot.islands, harvest: bot.harvest, plots: bot.plots,
    weeklyHarvest: bot.weeklyHarvest, rare: bot.rare, isBot: true,
    islandsOwned: bot.islandsOwned,
    stats: { planted: bot.harvest + 40, harvested: bot.harvest, evolutions: bot.islands, rare: bot.rare },
  };
}

const CROP_ROTATION = ['broto', 'alga', 'cogumelo', 'raiz', 'quartzo', 'cometa', 'orquidea'];

/* Gera uma fazenda "viva" (somente leitura) para visitar a ilha de um bot. */
export function botFarm(bot, islandId) {
  const now = Date.now();
  const evo = EVO_BY_PLOTS[bot.plots] || 3;
  const grid = evo + 2;
  const total = grid * grid;
  const islands = {};
  const owned = bot.islandsOwned && bot.islandsOwned.length ? bot.islandsOwned : ['terra'];

  owned.forEach((id, idx) => {
    const plots = [];
    const ev = Math.max(1, Math.min(evo, 6 - (owned.length - 1 - idx) * 0));
    const n = (ev + 2) ** 2;
    for (let i = 0; i < n; i += 1) {
      const r = Math.floor(i / (ev + 2));
      const c = i % (ev + 2);
      // alguns terrenos vazios nas bordas para parecer natural
      if ((i * 7 + idx * 3) % 11 === 0) { plots.push(null); continue; }
      const cropId = CROP_ROTATION[(i + idx * 2 + bot.level) % Math.min(CROP_ROTATION.length, 3 + Math.floor(bot.level / 5))];
      const crop = CROPS[cropId];
      const duration = crop.growSec * 1000;
      const ready = (i + bot.level) % 4 !== 0;
      const phase = ready ? 1 : 0.2 + ((i * 13) % 40) / 100;
      plots.push({
        cropId,
        plantedAt: now - duration * phase,
        readyAt: now - duration * phase + duration,
        duration,
        watered: i % 5 === 0,
      });
    }
    islands[id] = { evolution: ev, plots: Array(n).fill(null), decor: [] };
    islands[id].plots = plots;
  });

  const active = islands[islandId] ? islandId : owned[0];
  return {
    player: { id: bot.id, name: bot.name, level: bot.level, avatarUrl: '', coins: bot.coins },
    activeIsland: active,
    islands,
    stats: { harvested: bot.harvest, planted: bot.harvest + 40 },
  };
}
