import crypto from 'node:crypto';
import { config } from './config.js';

const b64url = (buf) => Buffer.from(buf).toString('base64url');

/* Valida o initData oficial do Telegram.
   https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app */
export function validateInitData(initData, botToken = config.botToken) {
  if (!initData || typeof initData !== 'string') {
    return { ok: false, error: 'initData ausente' };
  }
  if (!botToken) {
    return { ok: false, error: 'BOT_TOKEN não configurado no servidor' };
  }

  let params;
  try {
    params = new URLSearchParams(initData);
  } catch {
    return { ok: false, error: 'initData inválido' };
  }

  const hash = params.get('hash');
  if (!hash) return { ok: false, error: 'hash ausente' };

  // Ordenação por code point, como no data-check-string oficial do Telegram
  const entries = [...params.entries()]
    .filter(([key]) => key !== 'hash' && key !== 'signature')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join('\n');

  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computed = crypto.createHmac('sha256', secret).update(dataCheckString).digest('hex');

  const a = Buffer.from(computed, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: 'Assinatura do Telegram inválida' };
  }

  const authDate = Number(params.get('auth_date') || 0);
  if (!authDate) return { ok: false, error: 'auth_date ausente' };
  const age = Math.floor(Date.now() / 1000) - authDate;
  if (age > 60 * 60 * 24) return { ok: false, error: 'initData expirado' };
  if (age < -300) return { ok: false, error: 'auth_date no futuro' };

  let user = null;
  try {
    user = JSON.parse(params.get('user') || 'null');
  } catch {
    return { ok: false, error: 'user inválido' };
  }
  if (!user || !user.id) return { ok: false, error: 'Usuário do Telegram ausente' };

  return {
    ok: true,
    user: {
      id: String(user.id),
      firstName: user.first_name || '',
      lastName: user.last_name || '',
      username: user.username || '',
      language: user.language_code || 'pt',
      isPremium: !!user.is_premium,
      photoUrl: user.photo_url || '',
    },
    startParam: params.get('start_param') || '',
    authDate,
  };
}

/* Sessão própria assinada pelo servidor (não confia em id vindo do cliente). */
export function signToken(playerId, days = config.sessionDays) {
  const payload = { id: String(playerId), exp: Date.now() + days * 86400000 };
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', config.sessionSecret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', config.sessionSecret).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.id || !payload.exp || payload.exp < Date.now()) return null;
    return String(payload.id);
  } catch {
    return null;
  }
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const playerId = verifyToken(token);
  if (!playerId) return res.status(401).json({ error: 'Sessão expirada. Reabra o jogo.' });
  req.playerId = playerId;
  next();
}

export function requireAdmin(req, res, next) {
  if (!config.adminKey) return res.status(404).json({ error: 'Not found' });
  const key = req.headers['x-admin-key'] || req.query.key;
  if (key !== config.adminKey) return res.status(403).json({ error: 'Acesso negado' });
  next();
}

/* Rate limit simples em memória (por jogador). */
const buckets = new Map();
export function rateLimit(max = 40, windowMs = 10000) {
  return (req, res, next) => {
    const key = req.playerId || req.ip;
    const now = Date.now();
    let entry = buckets.get(key);
    if (!entry || now - entry.start > windowMs) {
      entry = { start: now, count: 0 };
      buckets.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      return res.status(429).json({ error: 'Muitas ações. Respire um pouco 🌙' });
    }
    next();
  };
}
