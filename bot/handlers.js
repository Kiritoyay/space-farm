/* Handlers do bot do Telegram — usados tanto por webhook quanto por polling. */

import { config } from '../server/config.js';

const apiBase = () => `https://api.telegram.org/bot${config.botToken}`;

export async function tg(method, payload = {}) {
  if (!config.botToken) throw new Error('BOT_TOKEN não configurado');
  const res = await fetch(`${apiBase()}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(data.description || `Telegram ${method} falhou`);
  return data.result;
}

export function playKeyboard() {
  if (!config.webappUrl) return undefined;
  return {
    inline_keyboard: [[
      { text: '🚀 ABRIR SPACE FARM', web_app: { url: config.webappUrl } },
    ]],
  };
}

const htmlEscape = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const WELCOME = [
  '<b>🌌 SPACE FARM</b>',
  '',
  '{greeting}',
  '',
  '🌱 Plante sementes cósmicas em ilhas flutuantes',
  '🪐 Evolua sua ilha de 9 até 64 terrenos',
  '💎 Desbloqueie mundos como a Forja Vulcânica e a Ilha Galáctica',
  '🏆 Suba no ranking e visite as fazendas de outros comandantes',
  '',
  'Toque no botão abaixo para começar. Seu progresso é salvo automaticamente.',
].join('\n');

export async function sendWelcome(chatId, from) {
  const firstName = String(from?.first_name || '').trim().slice(0, 40);
  const greeting = firstName
    ? `Olá, ${htmlEscape(firstName)}! Sua fazenda entre as estrelas está pronta. 🚀`
    : 'Bem-vindo(a) à sua fazenda entre as estrelas! 🚀';
  await tg('sendMessage', {
    chat_id: chatId,
    text: WELCOME.replace('{greeting}', greeting),
    parse_mode: 'HTML',
    reply_markup: playKeyboard(),
    disable_web_page_preview: true,
  });
}

export async function handleUpdate(update) {
  try {
    const msg = update?.message;
    if (!msg) return;
    const chatId = msg.chat.id;
    const text = (msg.text || '').trim();
    const command = text.split(/\s+/)[0].toLowerCase().replace(/@.*$/, '');

    switch (command) {
      case '/start':
      case '/play':
      case '/jogar':
        await sendWelcome(chatId, msg.from);
        break;
      case '/ajuda':
      case '/help':
        await tg('sendMessage', {
          chat_id: chatId,
          text: [
            '<b>Como jogar SPACE FARM</b>',
            '',
            '• Toque em um terreno vazio para escolher uma semente.',
            '• Toque em uma planta pronta para colher moedas e XP.',
            '• Use EVOLUIR para expandir a ilha (9 → 16 → 25 → 36 → 49 → 64).',
            '• Use MUNDO para comprar novas ilhas com visuais e bônus exclusivos.',
            '• Complete missões diárias para ganhar gemas.',
            '• Seu progresso fica salvo na sua conta do Telegram.',
            '',
            'Comandos: /start · /jogar · /ajuda · /id',
          ].join('\n'),
          parse_mode: 'HTML',
          reply_markup: playKeyboard(),
        });
        break;
      case '/id':
        await tg('sendMessage', {
          chat_id: chatId,
          text: `Seu ID do Telegram: <code>${msg.from?.id}</code>`,
          parse_mode: 'HTML',
        });
        break;
      default:
        if (text && !text.startsWith('/')) {
          await tg('sendMessage', {
            chat_id: chatId,
            text: 'Para entrar na fazenda, toque no botão abaixo 🚀',
            reply_markup: playKeyboard(),
          });
        }
    }
  } catch (err) {
    console.error('[bot] erro ao processar update:', err.message);
  }
}

/* Botão de menu fixo no chat (abre o Mini App) */
export async function setMenuButton() {
  if (!config.webappUrl) {
    console.warn('[bot] WEBAPP_URL não configurado — botão de menu não criado.');
    return;
  }
  await tg('setChatMenuButton', {
    menu_button: {
      type: 'web_app',
      text: 'Abrir Space Farm',
      web_app: { url: config.webappUrl },
    },
  });
  console.log('[bot] botão de menu configurado →', config.webappUrl);
}

export async function sendNotification(telegramId, text) {
  try {
    await tg('sendMessage', {
      chat_id: telegramId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
  } catch (err) {
    console.error('[bot] notificação falhou:', err.message);
  }
}
