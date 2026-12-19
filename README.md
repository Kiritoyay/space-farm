# 🌌 SPACE FARM — Fazenda Espacial

Um jogo de fazenda cósmica em ilhas flutuantes no espaço, feito para rodar como **Telegram Mini App** (e também em qualquer navegador moderno). Plante sementes estelares, regue, colha, **evolua sua ilha de 9 até 35 terrenos**, desbloqueie **6 mundos diferentes**, complete missões, suba no ranking galáctico e visite as fazendas de outros comandantes.

- Interface responsiva (celular, tablet, desktop), com suporte a `safe-area` do iPhone e Telegram Desktop.
- Visual isométrico em SVG procedural + canvas de fundo espacial (estrelas, nebulosas, planetas girando, meteoros).
- Trilha sonora e efeitos sonoros **sintetizados em tempo real** via WebAudio (sem arquivos de áudio): clique, plantar, regar, colher, comprar, evoluir, desbloquear ilha, recompensa, subir de nível...
- Progresso **salvo no servidor por conta do Telegram** (ou por dispositivo no modo convidado), com crescimento das plantas continuando offline.

---

## 📋 Sumário

1. [Requisitos](#-requisitos)
2. [Início rápido](#-início-rápido)
3. [Modos de execução](#-modos-de-execução)
4. [Configuração (.env)](#-configuração-env)
5. [Bot do Telegram (@BotFather)](#-bot-do-telegram-botfather)
6. [Banco de dados PostgreSQL](#-banco-de-dados-postgresql)
7. [Colocando em produção](#-colocando-em-produção)
8. [Scripts e testes](#-scripts-e-testes)
9. [Como jogar](#-como-jogar)
10. [Arquitetura](#-arquitetura)
11. [Segurança](#-segurança)
12. [Solução de problemas](#-solução-de-problemas)

---

## 🧰 Requisitos

- **Node.js 18 ou superior** (testado com Node 20). Verifique com `node --version`.
- **npm** (vem com o Node).
- Opcional: **PostgreSQL 13+** para produção.
- Opcional: um bot do Telegram (via [@BotFather](https://t.me/BotFather)) e um domínio com **HTTPS** para publicar o Mini App.

> O projeto não tem etapa de build: o front-end usa módulos ES nativos servidos pelo próprio Express e o back-end usa o mesmo código de regras (`shared/`) do cliente. Basta `npm install` e `npm start`.

---

## 🚀 Início rápido

```bash
npm install
cp .env.example .env    # no Windows: copy .env.example .env
npm start
```

Abra **http://localhost:8080** no navegador.

- Sem `BOT_TOKEN`/`WEBAPP_URL`, o jogo roda em **modo convidado** (`ALLOW_GUEST=true`): cada navegador ganha uma conta própria salva em `data/players.json`.
- Para desenvolvimento com recarga de arquivos do servidor use `npm run dev`.
- Abrir `public/index.html` direto pelo `file://` **não funciona** (módulos ES exigem HTTP). Use o servidor.

---

## 🎮 Modos de execução

O cliente detecta automaticamente o ambiente e se adapta:

| Modo | Quando acontece | Como funciona |
|---|---|---|
| **online** | Servidor acessível (dentro ou fora do Telegram) | Todas as ações são enviadas para `POST /api/action` e validadas pelo motor no servidor. O estado oficial é o do servidor. |
| **offline** | O servidor já respondeu antes, mas caiu no meio do jogo | As ações são aplicadas localmente com o mesmo motor (`shared/engine.js`), guardadas numa fila em `localStorage` e reenviadas em lote (`/api/actions`) quando a conexão volta. Cada ação tem um `clientId` para não ser aplicada duas vezes. |
| **local** | Nenhum servidor foi encontrado (ex.: abrindo só os estáticos) | Jogo 100% local no navegador, salvo em `localStorage`. Ideal para testar a interface sem back-end. |

O indicador de conexão fica no topo da tela (ponto verde = online, azul = local, laranja = offline). Em modo local, o painel **Mundo/ Ouro / Ranking** usa dados de demonstração e em **Ajustes** existe a opção de reiniciar o progresso local.

No **Telegram**, o login é feito com `Telegram.WebApp.initData`, validado no servidor com o HMAC oficial (sha256). O jogador é identificado pelo `user.id` do Telegram — o cliente nunca escolhe a conta.

---

## ⚙️ Configuração (.env)

Copie `.env.example` para `.env` e ajuste:

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `8080` | Porta HTTP do servidor. |
| `NODE_ENV` | `development` | Use `production` em produção (cache dos estáticos, avisos). |
| `TRUST_PROXY` | `0` | `1` quando estiver atrás de Nginx/Caddy/Cloudflare (confia em `X-Forwarded-*`). |
| `SESSION_SECRET` | valor de desenvolvimento | Segredo HMAC dos tokens de sessão. Em produção **defina um valor longo, aleatório e fixo** (senão qualquer um conhece o padrão e todos deslogam se o valor mudar). |
| `SESSION_DAYS` | `30` | Validade do token de sessão em dias. |
| `BOT_TOKEN` | — | Token do bot gerado pelo @BotFather. Necessário para validar `initData`, rodar o bot e enviar notificações. |
| `WEBAPP_URL` | — | URL pública **HTTPS** do Mini App (sem barra no final), ex.: `https://farm.seudominio.com`. Usada pelo botão "ABRIR SPACE FARM" e pelo botão de menu do bot. |
| `WEBHOOK_SECRET` | — | Segredo opcional do webhook (o Telegram envia em `X-Telegram-Bot-Api-Secret-Token`; o servidor confere). Recomendado em produção. |
| `BOT_WEBHOOK_URL` | `${WEBAPP_URL}/api/bot/webhook` | Sobrescreve a URL registrada pelo `npm run bot:webhook`. |
| `DATABASE_URL` | — | String do PostgreSQL (`postgres://usuario:senha@host:5432/spacefarm`). Sem ela, usa arquivo JSON. |
| `PGSSL` | desligado | `1` para conectar ao PostgreSQL com SSL. |
| `DATA_DIR` | `data` | Pasta do `players.json` quando não há `DATABASE_URL`. |
| `ALLOW_GUEST` | `true` | `false` desativa `/api/auth/guest` (recomendado em produção com bot). |
| `ALLOW_INSECURE_INITDATA` | — | **Somente desenvolvimento**: `1` aceita `initData` sem assinatura (útil para testar dentro do Telegram com token inválido). Nunca use em produção. |
| `ADMIN_KEY` | — | Habilita `GET /api/admin/stats` com o cabeçalho `x-admin-key`. Vazio = rota 404. |
| `MAX_PLAYERS` | `0` (sem limite) | Limite opcional de contas (0 = ilimitado). |

---

## 🤖 Bot do Telegram (@BotFather)

1. No Telegram, fale com [@BotFather](https://t.me/BotFather) → `/newbot`, escolha nome e usuário. Guarde o **token**.
2. Publique o jogo em uma URL **HTTPS** (veja [produção](#-colocando-em-produção)).
3. No `.env`:
   ```env
   BOT_TOKEN=123456789:AA...seu-token
   WEBAPP_URL=https://farm.seudominio.com
   WEBHOOK_SECRET=um-segredo-aleatorio-longo
   ```
4. Coloque o bot para rodar (escolha **uma** das opções):
   - **Polling** (mais simples, bom para VPS/PC ligado):
     ```bash
     npm run bot
     ```
     O bot responde a `/start` com a mensagem de boas-vindas e um botão **"ABRIR SPACE FARM"** (WebApp). Também configura o botão de menu do chat.
   - **Webhook** (recomendado em produção): o próprio servidor Express expõe `POST /api/bot/webhook`. Registre-o uma vez:
     ```bash
     npm run bot:webhook
     ```
     Isso chama `setWebhook` apontando para `${WEBAPP_URL}/api/bot/webhook` com `secret_token=${WEBHOOK_SECRET}`. O bot então responde pelo servidor já publicado.
5. Abra o chat do bot e toque em **ABRIR SPACE FARM** (ou no botão de menu). O jogo abre como Mini App em tela cheia, com o tema do Telegram.

**Comandos do bot:** `/start` (boas-vindas + abrir o jogo), `/jogar` e `/play` (abrir o jogo), `/ajuda` e `/help` (dicas rápidas), `/id` (mostra seu ID do Telegram).

**Notificações (opcional):** com `BOT_TOKEN` configurado, `bot/handlers.js` exporta `sendNotification(telegramId, texto)` para enviar mensagens do bot a um jogador (ex.: plantas prontas, presentes recebidos) a partir de rotinas próprias ou jobs agendados.

---

## 🐘 Banco de dados PostgreSQL

Em produção use PostgreSQL (o modo arquivo é ótimo para desenvolvimento/testes, mas não para múltiplas instâncias):

```env
DATABASE_URL=postgres://spacefarm:senha@localhost:5432/spacefarm
PGSSL=1   # se o provedor exigir SSL (Heroku, Render, Railway, Neon...)
```

O servidor cria a tabela automaticamente na inicialização (`server/db.js`). O estado completo do jogador (moedas, gemas, XP, nível, energia, água, sementes, plantações com timestamps, ilhas desbloqueadas, evoluções, melhorias, decorações, missões, eventos, presentes, mensagens) fica salvo como JSONB por `player_id`, com gravação debounced e `flush` no encerramento.

---

## 🌍 Colocando em produção

O Telegram exige **HTTPS** para abrir Mini Apps. O servidor Express roda em HTTP e deve ficar atrás de um proxy reverso com TLS.

Checklist:

- [ ] `NODE_ENV=production`
- [ ] `SESSION_SECRET` longo, aleatório e fixo (ex.: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`)
- [ ] `ALLOW_GUEST=false` (só contas reais do Telegram)
- [ ] `ALLOW_INSECURE_INITDATA` ausente
- [ ] `BOT_TOKEN`, `WEBAPP_URL` (HTTPS) e `WEBHOOK_SECRET` definidos
- [ ] `DATABASE_URL` apontando para PostgreSQL
- [ ] `TRUST_PROXY=1` se atrás de proxy reverso
- [ ] HTTPS via Caddy/Nginx/Cloudflare Tunnel
- [ ] `ADMIN_KEY` definido se quiser métricas (`/api/admin/stats`)
- [ ] `npm run bot:webhook` executado (ou `npm run bot` em polling)

Exemplo de `Caddyfile` (HTTPS automático):

```caddy
farm.seudominio.com {
    reverse_proxy 127.0.0.1:8080
}
```

Exemplo de Nginx:

```nginx
server {
    listen 443 ssl http2;
    server_name farm.seudominio.com;
    # ssl_certificate ...; ssl_certificate_key ...;
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

O servidor já envia cabeçalhos de segurança (CSP restritiva permitindo apenas `self`, `telegram.org` e fontes do Google, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`/`frame-ancestors` para o Telegram) e limita taxa de requisições.

---

## 🧪 Scripts e testes

| Comando | O que faz |
|---|---|
| `npm start` | Sobe o servidor Express (HTTP + estáticos + API + bot webhook). |
| `npm run dev` | Igual ao start, com recarga automática do Node (`--watch`, Node 18.11+). |
| `npm run bot` | Roda o bot em **polling** (precisa de `BOT_TOKEN`). |
| `npm run bot:webhook` | Registra o webhook em `${WEBAPP_URL}/api/bot/webhook` (precisa de `BOT_TOKEN`, `WEBAPP_URL`, `WEBHOOK_SECRET`). |
| `npm run smoke` | **Teste de fumaça do back-end**: sobe um servidor temporário em porta aleatória com dados em pasta temporária e valida health, estáticos, CSP, initData Telegram (HMAC oficial, adulterado e expirado), login convidado, plantio, rega, colheita prematura, loja, presente diário, ações em lote, ranking, perfis, admin desabilitado e persistência em arquivo. Não precisa de servidor rodando nem de banco. |

Exemplo de saída do `npm run smoke`: 24 verificações passando e código de saída 0. Qualquer falha retorna código diferente de zero (útil em CI).

> Dica: `npm start` + abra `http://localhost:8080`. Para testar o login do Telegram localmente, use um túnel HTTPS (ex.: `cloudflared tunnel --url http://localhost:8080`) e aponte `WEBAPP_URL` para a URL gerada.

---

## 🕹️ Como jogar

- **Plantar:** toque em um terreno vazio → escolha uma semente (cada uma tem raridade, preço, tempo de crescimento e recompensa) → **Plantar**. Custa 1 de energia e 1 semente do estoque (as sementes iniciais já vêm no inventário; compre mais na Loja).
- **Regar:** toque em uma planta crescendo para usar 1 de água e reduzir o tempo restante (~18%), uma vez por planta.
- **Colher:** quando a planta fica pronta (brilho + selo "Colher"), toque nela ou no botão **Colher tudo**. Você recebe moedas, XP, às vezes materiais e sementes extras.
- **Energia e água:** regeneram com o tempo (1 de energia a cada 100 s, 1 de água a cada 120 s), continuam crescendo offline e podem ser recarregadas com gemas no painel **Ouro** (toque nas gemas do topo ou em **Ouro**).
- **EVOLUIR:** aumenta a ilha de 9 → 16 → 25 → 35 terrenos (3×3 → 4×4 → 5×5 → 7×5), gastando moedas e materiais. A ilha cresce visualmente com animação.
- **MUNDO:** viaje entre ilhas e compre novas: **Terra Nova**, **Forja Vulcânica**, **Geleira Nébula**, **Base Lunar**, **Jardim de Cristal** e **Ilha Galáctica** — cada uma com paleta, decorações, bônus de crescimento/rendimento e evolução próprios. Trocar de ilha não perde progresso.
- **Loja Cósmica:** sementes, melhorias (oficinas), decorações e recursos (materiais e ilhas).
- **Missões** (diárias e permanentes), **Presente Diário** (sequência de 7 dias), **Eventos Cósmicos** semanais, **Amigos** (presentes de 30 moedas e visitas às fazendas), **Ranking Galáctico** (global, semanal, riqueza, ilhas, colheitas) com perfis públicos e visitas.
- **Mercado Estelar:** venda e compre materiais (liga, cristal, bio) por moedas/gemas; produza-os colhendo ou coletando eventos.
- **Ajustes:** sliders separados de música e efeitos, mudo, reduzir animações (modo econômico para aparelhos fracos), tutorial, renomear e reiniciar progresso local.
- **Teclado (desktop):** `Esc` fecha painéis, `Enter` confirma a ação principal do painel; botões e terrenos são focáveis e acionáveis por teclado.

---

## 🏗️ Arquitetura

```
.
├── shared/                 # Regras e dados compartilhados entre cliente e servidor
│   ├── config.js           # Culturas, ilhas, evoluções, melhorias, decorações, missões, eventos, mercado
│   ├── engine.js           # Motor puro: createState, tick, applyAction, plotStage, etc.
│   └── bots.js             # Jogadores de demonstração (modo local/offline e ranking de exemplo)
├── server/
│   ├── config.js           # Leitura das variáveis de ambiente
│   ├── auth.js             # initData (HMAC oficial do Telegram), tokens de sessão, rate limit
│   ├── db.js               # Persistência: PostgreSQL ou arquivo JSON (com debounce/flush)
│   └── index.js            # Express: estáticos, /api/*, webhook do bot, CSP e cabeçalhos
├── bot/
│   ├── handlers.js         # Mensagens, comandos, teclado WebApp, notificações
│   └── bot.js              # Runner do bot (polling ou registro de webhook)
├── public/
│   ├── index.html          # Shell do app (HUD, palco da ilha, navegação, contêiner de modais)
│   ├── manifest.webmanifest, icons/icon.svg
│   ├── css/                # base, hud, island, panels, social
│   └── js/
│       ├── core/           # store, api, telegram, audio, inbox, utils
│       ├── game/           # background (canvas), sprites (SVG), particles (FX), island (render/tick)
│       ├── ui/             # hud, panels (17 painéis: loja, mundo, evoluir, missões, ranking...)
│       └── main.js         # Boot e fiação: eventos, ações, animações, discovery overlay
├── scripts/smoke-test.js   # Teste de fumaça do back-end
├── .env.example
└── package.json
```

### API HTTP

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/health` | `{ ok, mode, guest, time }` |
| `POST` | `/api/auth/telegram` | `{ initData }` → valida com HMAC oficial e retorna `{ token, state, mode }`. |
| `POST` | `/api/auth/guest` | `{ deviceId }` → conta convidada (se `ALLOW_GUEST`). |
| `GET` | `/api/state` | Estado atual (requer `Authorization: Bearer <token>`). |
| `POST` | `/api/action` | `{ action }` → `{ ok, state, events, error? }`. |
| `POST` | `/api/actions` | `{ actions: [...] }` → reenvio em lote da fila offline + eventos consolidados. |
| `GET` | `/api/leaderboard` | Rankings em cache (15 s): global, semanal, riqueza, ilhas, colheitas. |
| `GET` | `/api/players/:id` | Perfil público (sem inventário/estado privado). |
| `POST` | `/api/bot/webhook` | Webhook do Telegram (se `WEBHOOK_SECRET` configurado). |
| `GET` | `/api/admin/stats` | Métricas simples (se `ADMIN_KEY`, cabeçalho `x-admin-key`). |

Os arquivos de `shared/` são servidos em `/shared/*` para o navegador importar (`../../../shared/...`). Todos os estáticos ficam em `public/`. Rotas desconhecidas que não começam com `/api` caem no `index.html` (SPA fallback).

### Regras de negócio (resumo)

- **Moedas iniciais:** 500 moedas, 15 gemas, energia 30/30, água 20/20, 1.ª ilha (9 terrenos) e algumas sementes.
- **Energia:** máx. 30 (+5 por nível do Painel Solar, +5 por nível de jogador); 1 a cada 100 s. Recarregar: 5 gemas.
- **Água:** máx. 20 (+5 por nível do Tanque); 1 a cada 120 s. Recarregar: 3 gemas. Regar reduz ~18% do tempo restante.
- **Gemas:** 1 gema = 500 moedas no Cofre de Ouro (`GEM_COIN_RATE * 20`). Subir de nível dá +2 gemas e enche a energia.
- **Evolução da ilha:** 4 níveis → grades 3×3 (9 terrenos), 4×4 (16), 5×5 (25) e 7×5 (35); custo em moedas + materiais (`shared/config.js → EVOLUTIONS`). Ilhas mais avançadas têm multiplicador de custo próprio.
- **Culturas:** 9 espécies em 4 raridades (comum, incomum, raro, épico), desbloqueadas por nível; cada uma tem preço de semente, tempo, venda, XP, sprite e drops de materiais.
- **Crescimento:** baseado em timestamps (`plantedAt`, `readyAt`, `duration`); `tick()` e `plotStage()` calculam o progresso mesmo com o app fechado.
- **Anti-duplicidade:** cada ação pode levar `clientId`; o servidor ignora repetições (guarda os 60 últimos ids).
- **Eventos:** semanais (chave ISO `weekKey`), com progresso por métricas e recompensas; missões diárias renovam por `dailyKey`.

---

## 🔒 Segurança

- `initData` do Telegram validado com o algoritmo oficial (`HMAC-SHA256("WebAppData", BOT_TOKEN)` → `HMAC-SHA256(secret, data_check_string)`), ordenação por code point e `auth_date` expirado rejeitado.
- A identidade do jogador vem **somente** do `user.id` validado no servidor (`tg_<id>`), nunca de um id enviado pelo cliente.
- Tokens de sessão assinados com HMAC e `SESSION_SECRET` (comparação em tempo constante).
- Todas as compras, colheitas, evoluções, recompensas e desbloqueios são aplicados pelo motor no servidor (`shared/engine.js`), com validação de saldo, nível, estoque, espaço e cooldown.
- Limitador de taxa por IP nas rotas de autenticação e ação.
- CSP restritiva; perfis públicos não expõem inventário nem estado privado.
- Webhook do bot exige `X-Telegram-Bot-Api-Secret-Token` igual a `WEBHOOK_SECRET`.

---

## 🩺 Solução de problemas

- **Tela em branco abrindo `index.html` direto:** use `npm start` e acesse `http://localhost:8080` (módulos ES precisam de HTTP).
- **`window.Telegram` indefinido / botão não abre:** fora do Telegram o jogo usa o modo convidado automaticamente; teste o bot configurando `WEBAPP_URL` com HTTPS.
- **initData inválido dentro do Telegram:** confira se `BOT_TOKEN` é o mesmo bot que abriu o app e se `WEBAPP_URL` é HTTPS. Para desenvolvimento, `ALLOW_INSECURE_INITDATA=1` libera temporariamente.
- **Todos deslogam ao reiniciar:** defina `SESSION_SECRET` fixo no `.env`.
- **Mudanças não aparecem:** em produção (`NODE_ENV=production`) os estáticos têm cache; faça um hard refresh ou reinicie o servidor após editar `public/`.
- **Bot não responde:** verifique `BOT_TOKEN`; em polling rode `npm run bot`; em webhook rode `npm run bot:webhook` com `WEBAPP_URL` público HTTPS e `WEBHOOK_SECRET` igual ao configurado no servidor.
- **PostgreSQL não conecta:** confira `DATABASE_URL` e `PGSSL=1` quando exigido pelo provedor; veja os logs `[db]` no console do servidor.

---

Feito com 💚 para quem quer plantar entre as estrelas. Boa colheita, comandante! 🚀🌱
