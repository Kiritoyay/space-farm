import 'dotenv/config';

export const config = {
  port: Number(process.env.PORT || 8080),
  botToken: process.env.BOT_TOKEN || '',
  webappUrl: (process.env.WEBAPP_URL || '').replace(/\/+$/, ''),
  sessionSecret: process.env.SESSION_SECRET || 'space-farm-dev-secret-change-me',
  databaseUrl: process.env.DATABASE_URL || '',
  pgSsl: process.env.PGSSL === '1' || process.env.PGSSL === 'true',
  allowGuest: process.env.ALLOW_GUEST !== 'false',
  insecureInitData: process.env.ALLOW_INSECURE_INITDATA === '1',
  adminKey: process.env.ADMIN_KEY || '',
  dataDir: process.env.DATA_DIR || 'data',
  webhookSecret: process.env.WEBHOOK_SECRET || '',
  sessionDays: Number(process.env.SESSION_DAYS || 30),
  trustProxy: process.env.TRUST_PROXY === '1',
  maxPlayers: Number(process.env.MAX_PLAYERS || 0),
};

export const isProd = process.env.NODE_ENV === 'production';
