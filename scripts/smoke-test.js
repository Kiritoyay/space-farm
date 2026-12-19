/* =========================================================================
   SPACE FARM — Teste de fumaça (smoke test) do backend
   Sobe um servidor temporário (modo arquivo, porta aleatória, dados em pasta
   temporária), exercita autenticação, ações, ranking, perfis e arquivos
   estáticos, e encerra tudo no final.

   Uso:  npm run smoke     (requer dependências instaladas: npm install)
   ========================================================================= */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.SMOKE_PORT || 18000 + Math.floor(Math.random() * 1500));
const base = `http://127.0.0.1:${port}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'space-farm-smoke-'));
const BOT_TOKEN = '123456789:SMOKE_TEST_TOKEN_NOT_REAL';
const results = [];

function ok(name, detail = '') {
  results.push(name);
  console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`);
}

async function req(method, urlPath, { body, token, headers = {} } = {}) {
  const res = await fetch(`${base}${urlPath}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}

const action = (token, a) => req('POST', '/api/action', { token, body: { action: a } });

/* initData assinado com o algoritmo oficial do Telegram */
function signInitData(user, { authDate = Math.floor(Date.now() / 1000), token = BOT_TOKEN } = {}) {
  const params = new URLSearchParams();
  params.set('auth_date', String(authDate));
  params.set('query_id', 'AAFsmokeQueryId');
  params.set('user', JSON.stringify(user));
  const check = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = crypto.createHmac('sha256', secret).update(check).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

function startServer() {
  const env = {
    ...process.env,
    PORT: String(port),
    DATA_DIR: dataDir,
    BOT_TOKEN,
    ALLOW_GUEST: 'true',
    NODE_ENV: 'test',
  };
  delete env.DATABASE_URL;
  delete env.ALLOW_INSECURE_INITDATA;
  delete env.ADMIN_KEY;
  delete env.WEBAPP_URL;
  delete env.WEBHOOK_SECRET;

  const child = spawn(process.execPath, [path.join(root, 'server', 'index.js')], {
    cwd: dataDir, // evita carregar um .env real do projeto
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => { log += d.toString(); });
  child.stderr.on('data', (d) => { log += d.toString(); });
  return { child, getLog: () => log };
}

async function waitForHealth(child, getLog) {
  const until = Date.now() + 12000;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error(`Servidor encerrou antes de subir:\n${getLog()}`);
    try {
      const r = await req('GET', '/api/health');
      if (r.status === 200 && r.data?.ok) return r.data;
    } catch { /* ainda subindo */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Servidor não respondeu em 12s:\n${getLog()}`);
}

/* --------------------------------- Testes -------------------------------- */
async function run() {
  const { child, getLog } = startServer();
  let token = '';
  let playerId = '';

  try {
    const health = await waitForHealth(child, getLog);
    assert.equal(health.mode, 'file');
    assert.equal(health.guest, true);
    ok('health', `modo=${health.mode}`);

    /* ----------------------------- Estáticos ----------------------------- */
    const index = await req('GET', '/');
    assert.equal(index.status, 200);
    assert.match(String(index.data), /SPACE FARM/);
    assert.match(String(index.data), /js\/main\.js/);
    assert.match(index.headers.get('content-security-policy') || '', /telegram\.org/);
    ok('index.html + CSP');

    for (const p of ['/js/main.js', '/shared/engine.js', '/shared/config.js', '/css/base.css', '/manifest.webmanifest', '/icons/icon.svg']) {
      const r = await req('GET', p);
      assert.equal(r.status, 200, `${p} deveria responder 200`);
    }
    const mainJs = await req('GET', '/js/main.js');
    assert.match(mainJs.headers.get('content-type') || '', /javascript/);
    ok('arquivos estáticos (js/css/shared/manifest/icon)');

    /* --------------------------- Autenticação ---------------------------- */
    // initData inválido é rejeitado
    const badTg = await req('POST', '/api/auth/telegram', { body: { initData: 'auth_date=1&user=%7B%7D&hash=deadbeef' } });
    assert.equal(badTg.status, 401);
    ok('initData inválido → 401');

    // initData válido assinado com o BOT_TOKEN do servidor
    const tgUser = { id: 777001, first_name: 'Tester', last_name: 'Orbital', username: 'tester_orbital' };
    const initData = signInitData(tgUser);
    const tgAuth = await req('POST', '/api/auth/telegram', { body: { initData } });
    assert.equal(tgAuth.status, 200, JSON.stringify(tgAuth.data));
    assert.ok(tgAuth.data.token);
    assert.equal(tgAuth.data.state.player.id, 'tg_777001');
    assert.match(tgAuth.data.state.player.name, /Tester/);
    ok('initData válido (HMAC oficial) → sessão do jogador Telegram');

    // hash adulterado / expirado
    const tampered = initData.replace(/hash=[0-9a-f]+/, `hash=${'0'.repeat(64)}`);
    assert.equal((await req('POST', '/api/auth/telegram', { body: { initData: tampered } })).status, 401);
    const expired = signInitData(tgUser, { authDate: Math.floor(Date.now() / 1000) - 2 * 86400 });
    assert.equal((await req('POST', '/api/auth/telegram', { body: { initData: expired } })).status, 401);
    ok('initData adulterado/expirado → 401');

    // sem token não acessa estado
    assert.equal((await req('GET', '/api/state')).status, 401);
    ok('rota protegida sem token → 401');

    // convidado (fallback para navegador comum)
    const deviceId = `smoke_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const guest = await req('POST', '/api/auth/guest', { body: { deviceId, name: 'Smoke' } });
    assert.equal(guest.status, 200, JSON.stringify(guest.data));
    token = guest.data.token;
    playerId = guest.data.state.player.id;
    assert.equal(guest.data.state.player.coins, 500);
    assert.equal(guest.data.state.player.energy, 30);
    assert.deepEqual(guest.data.state.islands.terra.plots.length, 9);
    ok('login convidado', playerId);

    /* ------------------------------ Estado ------------------------------- */
    const st = await req('GET', '/api/state', { token });
    assert.equal(st.status, 200);
    assert.equal(st.data.state.player.id, playerId);
    ok('GET /api/state');

    /* ------------------------------ Plantar ------------------------------ */
    const plant = await action(token, { clientId: 'smoke_plant_1', type: 'plant', islandId: 'terra', plot: 0, cropId: 'broto' });
    assert.equal(plant.status, 200, JSON.stringify(plant.data));
    assert.equal(plant.data.error, undefined);
    assert.ok(plant.data.events.some((e) => e.type === 'plant' && e.plot === 0));
    assert.equal(plant.data.state.player.energy, 29);
    assert.equal(plant.data.state.islands.terra.plots[0].cropId, 'broto');
    assert.equal(plant.data.state.inventory.seeds.broto, 4);
    ok('plantar (usa estoque e 1 de energia)');

    // repetição da mesma ação (retry de rede) não planta duas vezes
    const dup = await action(token, { clientId: 'smoke_plant_1', type: 'plant', islandId: 'terra', plot: 0, cropId: 'broto' });
    assert.equal(dup.data.error, undefined);
    assert.equal(dup.data.events.length, 0);
    assert.equal(dup.data.state.player.energy, 29);
    assert.equal(dup.data.state.inventory.seeds.broto, 4);
    ok('deduplicação por clientId');

    // terreno ocupado / semente inválida → erro de regra (HTTP 200 com error)
    const busy = await action(token, { clientId: 'smoke_plant_2', type: 'plant', islandId: 'terra', plot: 0, cropId: 'broto' });
    assert.match(String(busy.data.error), /ocupado/i);
    const unknown = await action(token, { clientId: 'smoke_plant_3', type: 'plant', islandId: 'terra', plot: 1, cropId: 'nao_existe' });
    assert.match(String(unknown.data.error), /desconhecida/i);
    ok('regras de plantio rejeitam ações inválidas');

    /* ------------------------------- Regar ------------------------------- */
    const water = await action(token, { clientId: 'smoke_water_1', type: 'water', islandId: 'terra', plot: 0 });
    assert.equal(water.data.error, undefined);
    assert.ok(water.data.events.some((e) => e.type === 'water'));
    assert.equal(water.data.state.islands.terra.plots[0].watered, true);
    assert.equal(water.data.state.player.water, 19);
    const water2 = await action(token, { clientId: 'smoke_water_2', type: 'water', islandId: 'terra', plot: 0 });
    assert.match(String(water2.data.error), /regado/i);
    ok('regar (−1 água, acelera crescimento, não rega duas vezes)');

    // colher cedo demais falha
    const early = await action(token, { clientId: 'smoke_harvest_early', type: 'harvest', islandId: 'terra', plot: 0 });
    assert.ok(early.data.error, 'colheita antes da hora deveria falhar');
    ok('colheita prematura bloqueada', early.data.error);

    /* --------------------------- Loja e economia ------------------------- */
    const seedBuy = await action(token, { clientId: 'smoke_seed_1', type: 'buySeed', cropId: 'broto', qty: 2 });
    assert.equal(seedBuy.data.error, undefined);
    assert.ok(seedBuy.data.events.some((e) => e.type === 'buy' && e.kind === 'seed'));
    assert.equal(seedBuy.data.state.inventory.seeds.broto, 6);
    assert.ok(seedBuy.data.state.player.coins < 500);
    ok('comprar sementes');

    const daily = await action(token, { clientId: 'smoke_daily_1', type: 'claimDaily' });
    assert.equal(daily.data.error, undefined);
    assert.equal(daily.data.state.daily.streak, 1);
    assert.ok(daily.data.events.some((e) => e.type === 'dailyClaim'));
    const daily2 = await action(token, { clientId: 'smoke_daily_2', type: 'claimDaily' });
    assert.ok(daily2.data.error, 'segundo presente diário deveria falhar');
    ok('presente diário + cooldown');

    const locked = await action(token, { clientId: 'smoke_island_1', type: 'setIsland', islandId: 'vulcan' });
    assert.match(String(locked.data.error), /não desbloqueada/i);
    const badUpgrade = await action(token, { clientId: 'smoke_up_1', type: 'buyUpgrade', upgradeId: 'nao_existe' });
    assert.match(String(badUpgrade.data.error), /desconhecida/i);
    ok('ilha bloqueada e melhoria inválida rejeitadas');

    /* -------------------------- Lote /api/actions ------------------------ */
    const batch = await req('POST', '/api/actions', {
      token,
      body: {
        actions: [
          { clientId: 'smoke_batch_1', type: 'rename', name: 'Comandante Smoke' },
          { clientId: 'smoke_batch_2', type: 'readMessages', ids: ['welcome', 'patch_1'] },
        ],
      },
    });
    assert.equal(batch.status, 200, JSON.stringify(batch.data));
    assert.equal(batch.data.results.length, 2);
    assert.equal(batch.data.state.player.name, 'Comandante Smoke');
    assert.ok(batch.data.state.messages.read.includes('welcome'));
    ok('lote de ações (/api/actions)');

    const shortName = await action(token, { clientId: 'smoke_rename_bad', type: 'rename', name: 'X' });
    assert.ok(shortName.data.error);
    ok('nome curto rejeitado');

    /* ---------------------------- Ranking/perfis ------------------------- */
    const lb = await req('GET', '/api/leaderboard', { token });
    assert.equal(lb.status, 200);
    assert.ok(Array.isArray(lb.data.rows));
    assert.ok(lb.data.rows.some((r) => r.id === playerId), 'jogador deveria aparecer no ranking');
    ok('ranking global', `${lb.data.rows.length} jogador(es)`);

    const prof = await req('GET', `/api/players/${encodeURIComponent(playerId)}`, { token });
    assert.equal(prof.status, 200);
    assert.equal(prof.data.profile.id, playerId);
    assert.equal(prof.data.profile.islandsPublic.terra.plots.length, 9);
    assert.equal(prof.data.profile.islandsPublic.terra.plots[0].cropId, 'broto');
    assert.ok(!('inventory' in prof.data.profile), 'perfil público não deve vazar o estado privado');
    ok('perfil público', `${prof.data.profile.name} · nível ${prof.data.profile.level}`);

    const missing = await req('GET', '/api/players/guest_nao_existe_999', { token });
    assert.equal(missing.status, 404);
    ok('perfil inexistente → 404');

    /* ------------------------------ Admin -------------------------------- */
    assert.equal((await req('GET', '/api/admin/stats')).status, 404);
    ok('admin desabilitado sem ADMIN_KEY → 404');

    // persistência em arquivo
    const persisted = path.join(dataDir, 'players.json');
    await new Promise((r) => setTimeout(r, 700));
    assert.ok(fs.existsSync(persisted), 'players.json deveria ter sido gravado');
    const saved = JSON.parse(fs.readFileSync(persisted, 'utf8'));
    assert.ok(saved.players[playerId], 'jogador deveria estar salvo no arquivo');
    ok('persistência em arquivo (data/players.json)');

    console.log(`\n✅ Smoke test concluído: ${results.length} verificações passaram.\n`);
  } finally {
    try { child.kill(); } catch { /* ignore */ }
    await new Promise((r) => setTimeout(r, 250));
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

run().catch((err) => {
  console.error('\n❌ Smoke test falhou:', err?.stack || err);
  process.exitCode = 1;
});
