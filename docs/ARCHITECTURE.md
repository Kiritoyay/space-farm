# Arquitetura — Fazenda Pixel

Documento de referência para entender como o jogo é dividido, por que cada decisão foi tomada e onde mexer com segurança.

## 1. Visão geral

```text
┌──────────────────────────── Telegram Mini App (WebView) ────────────────────────────┐
│  frontend/  (HTML + CSS + ES Modules, sem build)                                    │
│                                                                                     │
│  index.html ──► main.js  (boot, telas, carregamento, rede, ciclo de vida)           │
│                   │                                                                 │
│                   ├─ api.js     HTTP + Bearer + Idempotency-Key + retry             │
│                   ├─ store.js   estado espelhado do servidor (nunca autoritativo)   │
│                   ├─ world.js   Canvas 2D: cenário, parcelas, pomar, dia/noite      │
│                   ├─ ui.js      HUD, sheets, modais, loja, tarefas, ranking...      │
│                   ├─ art.js / icons.js / sprites.js / audio.js / util.js            │
│                   └─ localStorage: só fpx_dev_id / fpx_dev_name (modo dev)          │
└───────────────────────────────────────┬─────────────────────────────────────────────┘
                                        │ HTTPS · JSON · Authorization: Bearer fpx_…
                                        ▼
┌──────────────────────────── FastAPI (backend/main.py) ─────────────────────────────┐
│  middlewares: limite de corpo, cabeçalhos de segurança, Cache-Control              │
│  rotas: /api/health, /api/content, /api/auth/*, /api/logout, /api/state,           │
│         /api/leaderboard, /api/actions/{action}                                    │
│  estáticos: /, /css, /js, /assets (o mesmo processo serve o frontend)              │
│                                                                                     │
│  auth.py     valida initData (HMAC-SHA256 oficial) → sessão opaca                   │
│  schemas.py  Pydantic com extra="forbid" (nenhum campo livre)                      │
│  security.py SlidingWindowLimiter, AnomalyTracker, fingerprint de payload           │
│  service.py  GameService: TODAS as regras e transações (fonte da verdade)           │
│  engine.py   regras puras de tempo: mundo, estações, clima, estágios, dia do jogo   │
│  content.py  catálogo: culturas, árvores, receitas, construções, missões, regras    │
│  db.py       SQLite WAL, esquema, conexão                                           │
└───────────────────────────────────────┬─────────────────────────────────────────────┘
                                        ▼
                         data/fazenda_pixel.db (SQLite em WAL)
```

**Princípio central:** o cliente só expressa *intenção* ("plante a cultura X na parcela 7"). Ele nunca envia saldo, preço, XP, tempo de crescimento ou recompensa. O servidor recalcula tudo a partir do banco e do relógio dele e devolve o estado completo atualizado.

## 2. Decisões e trade-offs

| Decisão | Alternativa descartada | Por quê |
| --- | --- | --- |
| Python + FastAPI | Node/TypeScript | Ambiente sem Node; FastAPI dá validação estrita, OpenAPI e testes rápidos com `pytest`/`httpx`. |
| SQLite (stdlib `sqlite3`) em WAL | PostgreSQL | Zero infraestrutura para jogar localmente e para um único servidor; transações ACID reais com `BEGIN IMMEDIATE`. Migrar para Postgres é possível (SQL é simples). |
| Frontend sem framework e sem build | React/Vite | Carregamento instantâneo no WebView do Telegram, sem pipeline de build, controle fino da pixel art e da CSP. |
| Canvas 2D para o mundo + DOM para a UI | Tudo em canvas / tudo em DOM | O canvas dá desempenho e visual de jogo; o DOM dá acessibilidade, foco, texto selecionável e componentes simples de manter. |
| Sessão opaca em memória no cliente | JWT no localStorage | Um token roubado por XSS vale pouco: CSP restritiva, token só em memória, prazo de 30 dias no servidor e hash HMAC no banco. |
| Login dev separado (`/api/auth/dev`) | Bypass de autenticação | Permite jogar e testar localmente sem bot, com o mesmo fluxo de sessão, e é bloqueado em produção. |
| Um processo (`--workers 1`) | Múltiplos workers | O lock de escrita e o rate limit em memória são por processo; um único worker elimina disputa entre instâncias. |

## 3. Autenticação e sessão

1. **Telegram:** o frontend carrega o SDK (`https://telegram.org/js/telegram-web-app.js`) dinamicamente com timeout e lê `Telegram.WebApp.initData`.
2. `POST /api/auth/telegram` envia `initData`; `auth.validate_init_data` refaz o cálculo oficial:
   - `secret_key = HMAC_SHA256("WebAppData", bot_token)`;
   - `hash = HMAC_SHA256(secret_key, data_check_string)` com os pares ordenados por chave (sem `hash`);
   - comparação em tempo constante (`hmac.compare_digest`);
   - `auth_date` não pode estar no futuro (>60 s) nem expirado (`INIT_DATA_MAX_AGE_SECONDS`, padrão 24 h);
   - `user.id` precisa ser inteiro positivo; nome saneado.
3. O jogador é localizado por `telegram_id`, criado se novo, e recebe uma **sessão opaca** `fpx_<aleatório>`; o banco guarda só `HMAC_SHA256(SESSION_SECRET, token)`.
4. Cada rota autenticada resolve o `Authorization: Bearer` para o jogador, verificando expiração (`sessions.expires_at`).
5. **Modo dev:** sem `initData`, o frontend gera um `dev_id` aleatório em `localStorage` (`fpx_dev_id`) e chama `POST /api/auth/dev` (somente se `ALLOW_DEV_AUTH=true`). O servidor guarda `HMAC_SHA256(SESSION_SECRET, "dev:" + dev_id)` em `players.dev_key`; o `dev_id` original nunca é armazenado.
6. **Logout:** `POST /api/logout` apaga a sessão atual; no modo dev o frontend também limpa `fpx_dev_id` e `fpx_dev_name`.

Em produção (`APP_ENV=production`), o servidor se recusa a iniciar sem `TELEGRAM_BOT_TOKEN`, sem `SESSION_SECRET` (32+ caracteres) ou com `ALLOW_DEV_AUTH=true`.

## 4. Fluxo de uma ação

`POST /api/actions/{action}` com `Authorization: Bearer …` e `Idempotency-Key: …`.

1. **Limite de corpo e taxa:** `content-length` ≤ 32 KB; limite deslizante de 45 ações/10 s por jogador (configurável). Excedeu → `429` com `Retry-After`.
2. **Validação do payload:** JSON ≤ 16 KB, objeto, modelo Pydantic específico da ação com `extra="forbid"`, inteiros estritos (sem bool), faixas e padrões de ID. Qualquer campo a mais → `422 validation_error`.
3. **Idempotência:** `Idempotency-Key` obrigatória (`[A-Za-z0-9_.:-]{8,128}`). Dentro da transação:
   - se a chave já existe para o jogador com mesmo endpoint e mesmo `request_hash` (SHA-256 do endpoint + payload canônico) → devolve exatamente o `result` gravado + estado atual, com `"replayed": true`, sem aplicar nada;
   - se existe com endpoint ou payload diferente → `409 idempotency_conflict`.
4. **Transação:** `GameService._write_tx()` adquire um `threading.RLock` e abre `BEGIN IMMEDIATE` (SQLite com `busy_timeout=15s`). Isso serializa escritas e evita corridas entre requisições simultâneas.
5. **Regras:** o handler específico relê o estado do banco (saldo, nível, tempo, capacidade, se já foi colhido etc.), aplica a mutação, concede XP/moedas (`_grant_xp`, com bônus de 20 moedas × novo nível), avalia conquistas e progresso de missões na **mesma transação**.
6. **Registro:** grava a linha em `idempotency_keys` (retenção de 7 dias), um resumo em `audit_log` e o estado completo (`_build_state`). Commit.
7. **Resposta:** `{ "result": {...}, "state": {...}, "replayed": false }`. O frontend substitui o estado pelo do servidor e renderiza.

Falha em qualquer ponto → `ROLLBACK` e nada muda. Erros de domínio (`DomainError`) têm `code`, `message`, `details` e status HTTP; rejeições também geram `action_rejected` na auditoria.

Todas as operações de escrita usam o mesmo caminho: login, logout, ações e eventos de segurança.

## 5. Segurança antifraude

| Ameaça | Mitigação |
| --- | --- |
| Cliente altera moedas/XP/preço | Servidor ignora qualquer valor vindo do cliente; preços e recompensas vêm de `content.py` e do banco. |
| Requisição repetida (duplo toque, retry de rede) | `Idempotency-Key` + resultado gravado; o frontend reenvia até 2× em erro de rede com a mesma chave. |
| Duas requisições simultâneas (mesma chave ou não) | Lock em processo + `BEGIN IMMEDIATE` + revalidação dentro da transação. Testado com threads concorrentes. |
| Colher antes da hora, plantar sem moedas, vender item inexistente | Revalidação de tempo (`ready_at`), saldo (`UPDATE … WHERE coins >= ?`) e inventário dentro da transação. |
| Payload malicioso / campos extras / tipos errados | Pydantic `StrictInt`, `StrictBool`, `Literal`, faixas, padrões e `extra="forbid"`; corpo limitado. |
| Força bruta / flood | Rate limit por IP (login, conteúdo) e por jogador (ações, estado, ranking) com `429` + `Retry-After`. |
| Automação agressiva | Rejeições repetidas geram `audit_log` e incrementam `risk_flags` (somente sinalização para revisão humana — **não há banimento automático**). |
| XSS / injeção | CSP restritiva sem `unsafe-inline` em scripts; todo texto dinâmico do DOM passa por escape (`esc`) ou `textContent`; SQL sempre parametrizado. |
| Vazamento de dados | Ranking não expõe IDs do Telegram; auditoria não grava tokens nem payloads completos; IPs são guardados só como hash HMAC. |
| Coleta invasiva | O jogo só usa o que o Telegram fornece no `initData` (id, nome, username, idioma). Sem telefone, contatos, localização, fotos ou mensagens. |
| Pay-to-win / monetização abusiva | Não existe compra com dinheiro real, loot box ou anúncio. |

Cabeçalhos enviados em todas as respostas: `Content-Security-Policy` (`default-src 'self'`, `script-src 'self' https://telegram.org`, `frame-ancestors 'self' https://web.telegram.org https://*.telegram.org`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` bloqueando câmera/microfone/geolocalização/pagamento. Rotas `/api/*` usam `Cache-Control: no-store`.

## 6. Tempo, mundo e conteúdo

- **Relógio do servidor** (`clock.now()`) é a única fonte de tempo; em testes é substituído por um relógio controlável.
- `engine.compute_world` deriva de `now`, `GAME_EPOCH`, `GAME_DAY_SECONDS` e `SEASON_DAYS`: número do dia, estação (Primavera → Verão → Outono → Inverno), dia dentro da estação, clima determinístico (SHA-256 de `WEATHER_SALT:dia`) e evento **Feira da Estação** nos 2 últimos dias da estação (+10% na venda).
- `engine.growth_snapshot` calcula progresso, estágio visual 0–3 e `ready` a partir de `planted_at`/`ready_at`; o cliente só desenha o que o servidor informa.
- **Dia do jogador** (missões diárias e presente): `engine.utc_day` usa o fuso de Brasília (UTC-3, sem horário de verão), então a virada ocorre à meia-noite de Brasília.
- `content.py` concentra o balanceamento (custos, níveis, XP, rendimentos, receitas, construções, decorações, 5 missões diárias, 15 conquistas, 7 recompensas diárias). Alterar um número lá muda servidor e catálogo público ao mesmo tempo.

## 7. Frontend

### Módulos (`frontend/js/`)

| Arquivo | Papel |
| --- | --- |
| `main.js` | Orquestra o boot: tela inicial → carregamento → jogo. Cuida do SDK do Telegram, autenticação, retry de carregamento, coração de progresso, timers de refresh mínimo, visibilidade da aba, logout e tratamento global de erros de rede. |
| `api.js` | `ApiClient`: `Bearer` token em memória, gera `Idempotency-Key` por ação, timeout com `AbortController`, reenvio com a mesma chave em falha de rede, reautenticação em `401`, tradução de erros para `ApiError` com `code`/`message`. |
| `store.js` | Espelho do último estado recebido, mapas auxiliares (culturas, receitas...), aplicação de configurações no `<html>` (`large-text`, `reduced-motion`). |
| `world.js` | Renderização em Canvas 2D: cenário por estação/clima/hora, ciclo dia/noite (`computePhase`), construções, decoração, parcelas com sprites por estágio, pomar, partículas leves, input por toque e teclado. |
| `ui.js` | Componentes: HUD, barra de ação contextual, coach do tutorial, sheet inferior com abas (Loja, Sementes, Tarefas, Pomar, Mais…), modais, toasts, ícones e telas de ranking/progresso/ajuda/configurações/sobre. |
| `art.js`, `icons.js`, `sprites.js` | Arte procedural do cenário/UI, ícones vetoriais e cache de sprites das plantas/árvores. |
| `audio.js` | Música e efeitos sintetizados via Web Audio, respeitando volumes e mudo. |
| `util.js` | Formatação (`fmt`), tempo relativo, DOM seguro (`esc`), helpers. |

### Estados de carregamento, erro e reconexão

- **Carregamento:** a barra de coração pixelado avança em etapas reais: catálogo (`/api/content`), autenticação (`/api/auth/*`), estado (`/api/state`) e pré-carregamento dos sprites. O texto de status e a porcentagem são atualizados no mesmo loop de animação do coração.
- **Erro de carregamento:** `#load-error` mostra a mensagem e o botão **Tentar novamente**, que repete o boot a partir da etapa necessária.
- **Rede caindo durante o jogo:** o `ApiClient` tenta reenviar a ação com a mesma `Idempotency-Key`; se não conseguir, mostra o banner "Sem conexão" e um modal com **Tentar novamente**. Como a chave é a mesma, o servidor nunca aplica a ação duas vezes.
- **Visibilidade:** ao voltar para a aba, o estado é atualizado; o refresh periódico é mínimo e só roda com a página visível.
- **Sessão expirada:** `401` dispara reautenticação (Telegram ou dev) e repete a ação com nova chave quando necessário.

### Acessibilidade

- `large_text` aumenta fontes por CSS (`html.large-text`) e a barra de ação quebra em duas linhas para não cortar informações.
- `reduced_motion` reduz transições/partículas.
- Foco visível (`:focus-visible`), `aria-label` nos botões de ícone, navegação por teclado no canvas e botões com área de toque confortável.
- Contraste alto no texto claro sobre painéis escuros e nos painéis claros sobre fundo creme.

## 8. Escalabilidade e evolução

- **Single-node por design:** SQLite + lock em processo + rate limit em memória. Para mais de um processo/instância: trocar o banco por PostgreSQL (as queries são SQL simples), usar um lock/transação no banco e mover o rate limit para Redis. A camada `GameService` já concentra as transações e as regras.
- **Retenção:** `idempotency_keys` com mais de 7 dias é limpa a cada emissão de sessão; `sessions` expiradas são removidas no mesmo ponto. `audit_log` cresce linearmente com o uso — se necessário, arquivar periodicamente.
- **Novos conteúdos:** culturas, árvores, receitas, construções, decorações, missões e conquistas são dados em `content.py`; sprites novos entram em `frontend/assets/plants/<id>/stage_{0..3}.png` (ou `trees/`).
- **Novas ações:** adicionar handler em `GameService._handlers`, modelo em `schemas.py`, item em `ACTION_MODELS` (`main.py`) e tratamento na UI. O fluxo de idempotência, auditoria e estado é automático.

## 9. Testes

| Arquivo | Foco |
| --- | --- |
| `tests/test_auth.py` | `initData` válido/adulterado/expirado, token errado, dev auth, sessão, logout, cabeçalhos, segredos. |
| `tests/test_gameplay.py` | Regras de plantio, colheita, venda, armazenamento, parcelas, construções, receitas, pomar, missões, diário, conquistas, tutorial. |
| `tests/test_security.py` | Idempotência (replay, conflito), concorrência real com threads, payloads inválidos, rate limit, anomalias, auditoria, atomicidade. |
| `tests/test_ranking.py` | Fórmula, elegibilidade, desempate, limite, privacidade e imunidade a fraude. |
| `tests/test_assets.py` | Catálogo e integridade dos sprites (dimensões e transparência). |
| `tests/test_time_rules.py` | Virada do dia em Brasília, sequência diária e mundo determinístico com Feira da Estação. |

O roteiro E2E em navegador (Playwright + Chrome, viewport 390×844) foi executado durante o desenvolvimento e cobre o fluxo completo descrito no README; ele depende de Chrome local e não faz parte do repositório.
