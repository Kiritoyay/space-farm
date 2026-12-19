/* Runner do bot: polling (dev) ou webhook (produção).
   Uso:
     node bot/bot.js              → long polling
     node bot/bot.js --webhook    → registra webhook no Telegram
*/

import 'dotenv/config';
import { config } from '../server/config.js';
import { handleUpdate, tg, setMenuButton } from './handlers.js';

if (!config.botToken) {
  console.error('❌ Defina BOT_TOKEN no arquivo .env (veja .env.example).');
  process.exit(1);
}

const webhookMode = process.argv.includes('--webhook');

async function setupWebhook() {
  const url = process.env.BOT_WEBHOOK_URL || (config.webappUrl ? `${config.webappUrl}/api/bot/webhook` : '');
  if (!url) {
    console.error('❌ Defina WEBAPP_URL ou BOT_WEBHOOK_URL para usar webhook.');
    process.exit(1);
  }
  const payload = {
    url,
    allowed_updates: ['message', 'callback_query'],
    drop_pending_updates: true,
  };
  if (config.webhookSecret) payload.secret_token = config.webhookSecret;
  await tg('setWebhook', payload);
  console.log('✅ Webhook registrado em', url);
  await setMenuButton();
}

let running = true;
process.on('SIGINT', () => { running = false; console.log('\nEncerrando bot...'); });

async function poll() {
  await tg('deleteWebhook', { drop_pending_updates: false }).catch(() => {});
  await setMenuButton();
  console.log('🤖 Bot em long polling. Pressione Ctrl+C para parar.');
  let offset = 0;
  while (running) {
    try {
      const updates = await tg('getUpdates', {
        offset,
        timeout: 30,
        allowed_updates: ['message', 'callback_query'],
      });
      for (const update of updates || []) {
        offset = update.update_id + 1;
        await handleUpdate(update);
      }
    } catch (err) {
      if (!running) break;
      console.error('[bot] erro no polling:', err.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

if (webhookMode) {
  await setupWebhook();
  console.log('Webhook ativo. Encerrando processo local (o servidor Express trata os updates).');
} else {
  await poll();
}
