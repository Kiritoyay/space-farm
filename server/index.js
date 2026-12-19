import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, isProd } from './config.js';
import {
  initDb, getState, saveState, getLeaderboardRows, getPublicProfile,
  dbMode, countPlayers, closeDb,
} from './db.js';
import {
  validateInitData, signToken, requireAuth, requireAdmin, rateLimit,
} from './auth.js';
import { createState, normalizeState, tick, applyAction } from '../shared/engine.js';
import { handleUpdate } from '../bot/handlers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy ? 1 : false);
app.use(express.json({ limit: '256kb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'ALLOWALL');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: https:; media-src 'self' data:; "
    + "script-src 'self' 'unsafe-inline' https://telegram.org; "
    + "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
    + "font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https:; "
    + "frame-ancestors https://web.telegram.org https://*.telegram.org;");
  next();
});

/* ------------------------------ Autenticação ----------------------------- */
function telegramProfile(result) {
  const u = result.user;
  const name = [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.username || 'Comandante';
  return {
    id: `tg_${u.id}`,
    telegramId: u.id,
    name,
    username: u.username,
    avatarUrl: u.photoUrl,
    isGuest: false,
  };
}

async function loadOrCreate(profile) {
  let state = await getState(profile.id);
  if (!state) {
    if (config.maxPlayers > 0 && (await countPlayers()) >= config.maxPlayers) {
      const err = new Error('Limite de jogadores atingido. Tente novamente mais tarde.');
      err.status = 503;
      throw err;
    }
    state = createState(profile);
    tick(state);
    await saveState(state);
  } else {
    state = normalizeState(state, profile);
    // perfil público do Telegram é sempre atualizado
    if (!profile.isGuest) {
      state.player.name = state.player.name || profile.name;
      state.player.username = profile.username || state.player.username;
      state.player.avatarUrl = profile.avatarUrl || state.player.avatarUrl;
    }
    tick(state);
    await saveState(state);
  }
  return state;
}

app.post('/api/auth/telegram', async (req, res) => {
  try {
    let result = validateInitData(req.body?.initData);
    if (!result.ok && config.insecureInitData) {
      // modo de desenvolvimento explícito: NUNCA use em produção
      const params = new URLSearchParams(req.body?.initData || '');
      try {
        const user = JSON.parse(params.get('user') || 'null');
        if (user?.id) {
          result = {
            ok: true,
            user: {
              id: String(user.id), firstName: user.first_name || 'Dev',
              lastName: '', username: user.username || '', photoUrl: user.photo_url || '',
            },
          };
        }
      } catch { /* ignore */ }
    }
    if (!result.ok) {
      return res.status(401).json({ error: result.error || 'Autenticação do Telegram falhou.' });
    }
    const profile = telegramProfile(result);
    const state = await loadOrCreate(profile);
    res.json({ token: signToken(profile.id), state, serverTime: Date.now(), mode: dbMode() });
  } catch (err) {
    console.error('[auth/telegram]', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Erro ao autenticar.' });
  }
});

app.post('/api/auth/guest', async (req, res) => {
  try {
    if (!config.allowGuest) return res.status(403).json({ error: 'Contas convidadas desativadas.' });
    const raw = String(req.body?.deviceId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (raw.length < 8) return res.status(400).json({ error: 'deviceId inválido.' });
    const name = String(req.body?.name || 'Comandante').slice(0, 20);
    const profile = {
      id: `guest_${raw}`, name, username: '', avatarUrl: '', isGuest: true,
    };
    const state = await loadOrCreate(profile);
    res.json({ token: signToken(profile.id), state, serverTime: Date.now(), mode: dbMode() });
  } catch (err) {
    console.error('[auth/guest]', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Erro ao criar sessão.' });
  }
});

/* --------------------------------- Estado -------------------------------- */
app.get('/api/state', requireAuth, async (req, res) => {
  try {
    const state = await getState(req.playerId);
    if (!state) return res.status(404).json({ error: 'Jogador não encontrado.' });
    const normalized = normalizeState(state);
    const events = tick(normalized);
    await saveState(normalized);
    res.json({ state: normalized, events, serverTime: Date.now() });
  } catch (err) {
    console.error('[state]', err);
    res.status(500).json({ error: 'Erro ao carregar estado.' });
  }
});

async function runActions(playerId, actions) {
  const existing = await getState(playerId);
  if (!existing) return { status: 404, body: { error: 'Jogador não encontrado.' } };
  let state = normalizeState(existing);
  const events = tick(state);
  const results = [];
  for (const action of actions) {
    const result = applyAction(state, action);
    if (!result.ok) {
      results.push({ error: result.error, type: action?.type });
      // continua aplicando as ações seguintes? Não: aborta para manter consistência.
      await saveState(state);
      return {
        status: 200,
        body: { state, events, results, error: result.error, serverTime: Date.now() },
      };
    }
    state = result.state;
    events.push(...result.events);
    results.push({ ok: true, type: action?.type });
  }
  tick(state);
  await saveState(state);
  return { status: 200, body: { state, events, results, serverTime: Date.now() } };
}

app.post('/api/action', requireAuth, rateLimit(60, 10000), async (req, res) => {
  try {
    const action = req.body?.action;
    if (!action || typeof action.type !== 'string') {
      return res.status(400).json({ error: 'Ação inválida.' });
    }
    const out = await runActions(req.playerId, [action]);
    res.status(out.status).json(out.body);
  } catch (err) {
    console.error('[action]', err);
    res.status(500).json({ error: 'Erro ao processar ação.' });
  }
});

app.post('/api/actions', requireAuth, rateLimit(20, 10000), async (req, res) => {
  try {
    const actions = Array.isArray(req.body?.actions) ? req.body.actions.slice(0, 40) : [];
    if (!actions.length) return res.status(400).json({ error: 'Nenhuma ação enviada.' });
    const out = await runActions(req.playerId, actions);
    res.status(out.status).json(out.body);
  } catch (err) {
    console.error('[actions]', err);
    res.status(500).json({ error: 'Erro ao sincronizar ações.' });
  }
});

/* -------------------------------- Ranking -------------------------------- */
app.get('/api/leaderboard', requireAuth, rateLimit(30, 10000), async (req, res) => {
  try {
    const rows = await getLeaderboardRows();
    res.json({ rows, serverTime: Date.now() });
  } catch (err) {
    console.error('[leaderboard]', err);
    res.status(500).json({ error: 'Erro ao carregar ranking.' });
  }
});

app.get('/api/players/:id', requireAuth, rateLimit(40, 10000), async (req, res) => {
  try {
    const id = String(req.params.id || '').slice(0, 64);
    const profile = await getPublicProfile(id);
    if (!profile) return res.status(404).json({ error: 'Jogador não encontrado.' });
    res.json({ profile });
  } catch (err) {
    console.error('[profile]', err);
    res.status(500).json({ error: 'Erro ao carregar perfil.' });
  }
});

/* --------------------------------- Admin --------------------------------- */
app.get('/api/admin/stats', requireAdmin, async (req, res) => {
  res.json({
    mode: dbMode(),
    players: await countPlayers(),
    uptime: process.uptime(),
    memory: process.memoryUsage().rss,
    time: Date.now(),
  });
});

/* ------------------------------ Bot Telegram ----------------------------- */
app.post('/api/bot/webhook', async (req, res) => {
  try {
    if (config.webhookSecret) {
      const secret = req.headers['x-telegram-bot-api-secret-token'];
      if (secret !== config.webhookSecret) return res.status(403).end();
    }
    res.json({ ok: true });
    handleUpdate(req.body).catch((err) => console.error('[bot]', err));
  } catch (err) {
    console.error('[webhook]', err);
    res.status(200).end();
  }
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, mode: dbMode(), guest: config.allowGuest, time: Date.now() });
});

app.get('/api/bot/status', (req, res) => {
  res.json({
    configured: !!config.botToken,
    webappUrl: config.webappUrl || null,
    webhook: config.webhookSecret ? 'secret-configurado' : 'sem-secret',
  });
});

/* -------------------------------- Estático ------------------------------- */
const staticOpts = {
  maxAge: 0,
  etag: true,
  setHeaders: (res, filePath) => {
    if (/\.(html|js|css)$/.test(filePath)) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    } else {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
};
app.use('/shared', express.static(path.join(root, 'shared'), staticOpts));
app.use(express.static(path.join(root, 'public'), staticOpts));

app.get('/api/*', (req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

app.get('*', (req, res) => {
  res.sendFile(path.join(root, 'public', 'index.html'));
});

app.use((err, req, res, next) => {
  console.error('[erro]', err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Erro interno.' });
});

/* --------------------------------- Start --------------------------------- */
const server = await (async () => {
  await initDb();
  return app.listen(config.port, () => {
    console.log(`\n🌌 SPACE FARM no ar em http://localhost:${config.port}`);
    console.log(`   banco: ${dbMode()} | bot: ${config.botToken ? 'configurado' : 'não configurado'} | webapp: ${config.webappUrl || 'não configurado'}\n`);
  });
})();

async function shutdown(signal) {
  console.log(`\n[server] ${signal} recebido, encerrando...`);
  server.close();
  await closeDb();
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

export default app;
