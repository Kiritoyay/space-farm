/* Camada de persistência: PostgreSQL em produção, arquivo JSON em dev.
   A interface é a mesma para o resto do servidor. */

import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';

let pool = null;
let mode = 'file';
let filePath = '';
const memory = new Map();
const dirty = new Set();
let flushTimer = null;
let flushing = null;

export function dbMode() {
  return mode;
}

/* --------------------------------- Init --------------------------------- */
export async function initDb() {
  if (config.databaseUrl) {
    const { default: pg } = await import('pg');
    pool = new pg.Pool({
      connectionString: config.databaseUrl,
      ssl: config.pgSsl ? { rejectUnauthorized: false } : undefined,
      max: 10,
      idleTimeoutMillis: 30000,
    });
    await pool.query(`
      CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY,
        telegram_id TEXT,
        name TEXT,
        username TEXT,
        avatar_url TEXT,
        level INTEGER DEFAULT 1,
        coins BIGINT DEFAULT 0,
        gems INTEGER DEFAULT 0,
        islands INTEGER DEFAULT 1,
        harvest INTEGER DEFAULT 0,
        plots INTEGER DEFAULT 9,
        weekly_harvest INTEGER DEFAULT 0,
        state JSONB NOT NULL,
        created_at TIMESTAMPTZ DEFAULT now(),
        updated_at TIMESTAMPTZ DEFAULT now()
      );
    `);
    await pool.query('CREATE INDEX IF NOT EXISTS players_level_idx ON players (level DESC);');
    await pool.query('CREATE INDEX IF NOT EXISTS players_coins_idx ON players (coins DESC);');
    await pool.query('CREATE INDEX IF NOT EXISTS players_weekly_idx ON players (weekly_harvest DESC);');
    mode = 'postgres';
    console.log('[db] PostgreSQL conectado');
    return;
  }

  mode = 'file';
  filePath = path.resolve(config.dataDir, 'players.json');
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    for (const [id, state] of Object.entries(parsed.players || {})) {
      memory.set(id, state);
    }
    console.log(`[db] Arquivo local carregado (${memory.size} jogadores)`);
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[db] Não foi possível ler o arquivo, começando vazio:', err.message);
    console.log('[db] Modo arquivo local (dev). Configure DATABASE_URL para produção.');
  }
}

/* ------------------------------- Leitura -------------------------------- */
export async function getState(playerId) {
  if (mode === 'postgres') {
    const { rows } = await pool.query('SELECT state FROM players WHERE id = $1', [String(playerId)]);
    return rows[0]?.state || null;
  }
  return memory.get(String(playerId)) || null;
}

export async function getStates(limit = 1000) {
  if (mode === 'postgres') {
    const { rows } = await pool.query(
      'SELECT state FROM players ORDER BY updated_at DESC LIMIT $1',
      [Math.min(5000, limit)],
    );
    return rows.map((r) => r.state);
  }
  return [...memory.values()];
}

/* ------------------------------- Escrita -------------------------------- */
export async function saveState(state) {
  if (!state?.player?.id) return;
  const id = String(state.player.id);

  if (mode === 'postgres') {
    const p = state.player;
    await pool.query(
      `INSERT INTO players
        (id, telegram_id, name, username, avatar_url, level, coins, gems, islands, harvest, plots, weekly_harvest, state, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, now())
       ON CONFLICT (id) DO UPDATE SET
        telegram_id = EXCLUDED.telegram_id,
        name = EXCLUDED.name,
        username = EXCLUDED.username,
        avatar_url = EXCLUDED.avatar_url,
        level = EXCLUDED.level,
        coins = EXCLUDED.coins,
        gems = EXCLUDED.gems,
        islands = EXCLUDED.islands,
        harvest = EXCLUDED.harvest,
        plots = EXCLUDED.plots,
        weekly_harvest = EXCLUDED.weekly_harvest,
        state = EXCLUDED.state,
        updated_at = now()`,
      [
        id,
        p.isGuest ? null : id,
        p.name,
        p.username || '',
        p.avatarUrl || '',
        p.level || 1,
        Math.round(p.coins || 0),
        Math.round(p.gems || 0),
        Object.keys(state.islands || {}).length,
        state.stats?.harvested || 0,
        state.stats?.maxPlots || 9,
        state.stats?.week?.harvest || 0,
        JSON.stringify(state),
      ],
    );
    return;
  }

  memory.set(id, state);
  dirty.add(id);
  if (!flushTimer) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flush().catch((err) => console.error('[db] flush falhou:', err.message));
    }, 400);
  }
}

/* Grava o arquivo de forma atômica (tmp + rename). */
export async function flush() {
  if (mode !== 'file') return;
  if (flushing) return flushing;
  if (!dirty.size) return;
  const ids = [...dirty];
  dirty.clear();

  flushing = (async () => {
    const players = {};
    for (const [id, state] of memory.entries()) players[id] = state;
    const tmp = `${filePath}.tmp`;
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(tmp, JSON.stringify({ savedAt: Date.now(), players }), 'utf8');
    await fs.rename(tmp, filePath);
    console.log(`[db] ${ids.length} jogador(es) salvos`);
  })().finally(() => { flushing = null; });

  return flushing;
}

export async function closeDb() {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  await flush();
  if (pool) await pool.end();
}

/* ------------------------------ Consultas ------------------------------- */
function summarize(state) {
  return {
    id: String(state.player.id),
    name: state.player.name,
    username: state.player.username || '',
    avatarUrl: state.player.avatarUrl || '',
    level: state.player.level || 1,
    coins: state.player.coins || 0,
    gems: state.player.gems || 0,
    islands: Object.keys(state.islands || {}).length,
    harvest: state.stats?.harvested || 0,
    plots: state.stats?.maxPlots || 9,
    weeklyHarvest: state.stats?.week?.harvest || 0,
    weeklyXp: state.stats?.week?.xp || 0,
    rare: state.stats?.rare || 0,
    isBot: false,
  };
}

let lbCache = { at: 0, rows: [] };
export async function getLeaderboardRows(force = false) {
  if (!force && Date.now() - lbCache.at < 15000) return lbCache.rows;
  const states = await getStates(800);
  const rows = states.filter((s) => s?.player?.id).map(summarize);
  lbCache = { at: Date.now(), rows };
  return rows;
}

export async function getPublicProfile(playerId) {
  const state = await getState(playerId);
  if (!state) return null;
  const s = summarize(state);
  const islands = {};
  for (const [id, island] of Object.entries(state.islands || {})) {
    islands[id] = {
      evolution: island.evolution,
      plots: (island.plots || []).map((plot) => (plot ? { cropId: plot.cropId, readyAt: plot.readyAt, plantedAt: plot.plantedAt, duration: plot.duration } : null)),
      decor: island.decor || [],
    };
  }
  return {
    ...s,
    activeIsland: state.activeIsland,
    createdAt: state.player.createdAt,
    stats: {
      planted: state.stats?.planted || 0,
      harvested: state.stats?.harvested || 0,
      evolutions: state.stats?.evolutions || 0,
      rare: state.stats?.rare || 0,
    },
    islandsPublic: islands,
  };
}

export async function countPlayers() {
  if (mode === 'postgres') {
    const { rows } = await pool.query('SELECT count(*)::int AS count FROM players');
    return rows[0].count;
  }
  return memory.size;
}
