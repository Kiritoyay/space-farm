# 🌱 Fazenda Pixel

Jogo 2D de fazenda em **pixel art** para **Telegram Mini App**, feito para celular: plante, regue, colha, venda, cumpra missões, desbloqueie conquistas, expanda o terreno, melhore construções e suba no ranking — com **servidor autoritativo**, segurança antifraude e testes automatizados.

> **Status:** projeto completo e jogável localmente + suíte de testes automatizados. A publicação no Telegram depende de você criar o bot no `@BotFather`, configurar as variáveis de ambiente e hospedar o servidor com HTTPS (passo a passo em [`docs/DEPLOY.md`](docs/DEPLOY.md)). Nada de credenciais vive no código.

| Início | Carregando | Campo |
| :---: | :---: | :---: |
| ![Tela inicial](docs/screenshots/01_tela_inicial.png) | ![Carregando](docs/screenshots/02_carregamento.png) | ![Campo](docs/screenshots/03_campo.png) |
| **Sementes** | **Missões** | **Ranking** |
| ![Sementes](docs/screenshots/04_sementes.png) | ![Missões](docs/screenshots/05_missoes.png) | ![Ranking](docs/screenshots/06_ranking.png) |

---

## Sumário

- [O que o jogo tem](#o-que-o-jogo-tem)
- [Tecnologias](#tecnologias)
- [Estrutura de pastas](#estrutura-de-pastas)
- [Rodando localmente](#rodando-localmente)
- [Testes automatizados](#testes-automatizados)
- [Regras do jogo e balanceamento](#regras-do-jogo-e-balanceamento)
- [Arquitetura e segurança](#arquitetura-e-segurança)
- [API REST](#api-rest)
- [Banco de dados](#banco-de-dados)
- [Acessibilidade](#acessibilidade)
- [Publicação no Telegram](#publicação-no-telegram)
- [Limitações e próximos passos](#limitações-e-próximos-passos)

---

## O que o jogo tem

- **Tela inicial e carregamento:** capa com botão **JOGAR**, tela de carregamento com **coração pixelado** que enche conforme o mundo carrega (conteúdo, autenticação, estado da fazenda e sprites) e tela de erro amigável com **Tentar novamente**.
- **Tutorial guiado em 4 passos:** plantar → regar → colher → vender. Ao concluir, o jogador recebe **+50 moedas e +25 XP** (pular o tutorial não dá bônus).
- **50 parcelas** em grade 5×10 (5 liberadas no início), com desbloqueio sequencial por nível e custo em moedas.
- **40 culturas** e **18 árvores frutíferas** (pomar com 6 espaços) usando os sprites em pixel art do pacote fornecido, com 4 fases de crescimento cada.
- **Ciclo de estações** (Primavera → Verão → Outono → Inverno), **clima determinístico** e evento **Feira da Estação** (+10% na venda nos 2 últimos dias da estação).
- **Loja com abas:** vender (itens e "vender tudo"), melhorias (Depósito, Moinho, Loja da Vila), receitas artesanais (10 produtos) e decorações (6 itens).
- **Missões diárias** (5 por dia), **conquistas** (15), **presente diário** com sequência de 7 dias e **ranking** por pontuação.
- **Barra de ação contextual** e mundo em canvas com ciclo dia/noite, construções e decoração visíveis.
- **Acessibilidade:** texto grande, movimento reduzido, vibração e sons desligáveis, volume de música e efeitos separados, botões grandes e foco por teclado.
- **Tratamento de rede:** sessão em memória, reenvio idempotente, banner "Sem conexão", modal de erro com "Tentar novamente" e retry de carregamento.
- **Modo desenvolvedor local:** quando não há `initData` do Telegram, o jogo permite criar uma fazenda de teste local (desativado em produção).

## Tecnologias

| Camada | Escolha | Motivo |
| --- | --- | --- |
| Backend | **Python 3.12+**, **FastAPI**, **Pydantic**, **Uvicorn** | Validação estrita de payloads, Docs OpenAPI automáticas, async para os handlers e stack estável. |
| Banco | **SQLite** (stdlib `sqlite3`, WAL) | Zero infraestrutura, transações ACID com `BEGIN IMMEDIATE`, ideal para um jogo single-node. |
| Frontend | **HTML + CSS + JavaScript puro (ES Modules)** e **Canvas 2D** | Sem build step, carregamento rápido no Telegram, controle total sobre pixel art. |
| Autenticação | `initData` do Telegram validado por **HMAC-SHA256** no servidor | Padrão oficial de Mini Apps; o cliente nunca é fonte de verdade. |
| Testes | **pytest + httpx** (API/regras/concorrência) e **Playwright** (E2E mobile) | Cobre duplicação, valores inválidos, repetição, desconexão e ações simultâneas. |
| Assets | **Pillow + NumPy + SciPy** (apenas ferramenta de extração) | Sprites recortados do pacote com transparência real. |

Sem credenciais no código: toda configuração vem de variáveis de ambiente (veja [`.env.example`](.env.example)).

## Estrutura de pastas

```text
fazeenda/
├── backend/                 # API FastAPI e regras autoritativas
│   ├── main.py              # Rotas, middlewares de segurança, limites e arquivos estáticos
│   ├── service.py           # GameService: transações, ações, XP, moedas, ranking e auditoria
│   ├── auth.py              # Validação do initData do Telegram e sessões opacas
│   ├── content.py           # Catálogo do jogo (culturas, árvores, construções, receitas, missões...)
│   ├── engine.py            # Regras puras de tempo: estações, clima, estágios, sequência diária
│   ├── db.py                # Conexão SQLite e esquema
│   ├── schemas.py           # Modelos Pydantic (extra="forbid")
│   ├── security.py          # Rate limit, fingerprint, regex de Idempotency-Key, anomalias
│   ├── config.py            # Configuração via ambiente (.env opcional)
│   ├── clock.py             # Relógio do servidor (com override para testes)
│   └── errors.py            # DomainError padronizado
├── frontend/                # App estático (servido pela própria API)
│   ├── index.html
│   ├── css/styles.css
│   ├── js/
│   │   ├── main.js          # Boot, telas, carregamento, ciclo de vida e rede
│   │   ├── api.js           # Cliente HTTP com Bearer, Idempotency-Key e retry
│   │   ├── store.js         # Estado local espelhado do servidor
│   │   ├── world.js         # Canvas 2D do mundo, input e animação
│   │   ├── ui.js            # HUD, sheets, modais, telas e componentes
│   │   ├── art.js / icons.js / sprites.js / util.js / audio.js
│   └── assets/
│       ├── plants/<cultura>/stage_0..3.png   # 40 culturas
│       ├── trees/<árvore>/stage_0..3.png     # 18 árvores
│       ├── fonts/                            # Press Start 2P e Pixelify Sans (OFL 1.1)
│       └── ui/favicon.svg
├── tests/                   # 60 testes pytest (auth, regras, segurança, ranking, assets)
├── scripts/
│   ├── run_local.ps1        # Sobe o servidor no Windows
│   ├── run_local.sh         # Sobe o servidor no Linux/macOS
│   └── extract_sprites.py   # Ferramenta que gerou os sprites a partir do pacote
├── docs/
│   ├── ARCHITECTURE.md      # Arquitetura, fluxos e decisões
│   ├── DATABASE.md          # Esquema do banco e invariantes
│   ├── DEPLOY.md            # Publicação no Telegram e em produção
│   └── screenshots/
├── data/                    # Banco SQLite local (ignorado pelo git)
├── .env.example
├── requirements.txt / requirements-dev.txt
├── Dockerfile / .dockerignore
└── README.md
```

## Rodando localmente

**Requisitos:** Python 3.12+ (testado em 3.14) e, para o E2E, Google Chrome. No Windows, se o comando `python` abrir a Microsoft Store, defina a variável `PYTHON` com o caminho do `python.exe` (ex.: `$env:PYTHON = "C:\Users\voce\AppData\Local\Python\bin\python.exe"`) ou use um venv — o script `run_local.ps1` testa `PYTHON`, `.venv`, `python` e `python3` nessa ordem.

```powershell
# Windows (PowerShell), na raiz do projeto
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt

# Opcional: copie o exemplo de configuração
Copy-Item .env.example .env

# Sobe o servidor em http://127.0.0.1:8000
powershell -ExecutionPolicy Bypass -File scripts/run_local.ps1
```

```bash
# Linux / macOS
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env   # opcional
./scripts/run_local.sh
```

Abra **http://127.0.0.1:8000** no navegador (ou nas ferramentas de desenvolvedor em modo celular, ex.: 390×844). Sem `.env`, o servidor usa padrões de desenvolvimento: banco em `data/fazenda_pixel.db`, login local habilitado e segredo de sessão aleatório por boot.

Para simular a abertura como Mini App do Telegram localmente, use o botão de menu do bot com uma URL pública HTTPS (veja [`docs/DEPLOY.md`](docs/DEPLOY.md)).

### Variáveis de ambiente

Todas lidas de `.env` (via `ENV_FILE`, opcional) ou do ambiente do processo. Veja [`.env.example`](.env.example).

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `APP_ENV` | `development` | `production` ativa exigências de segurança e desliga docs/OpenAPI. |
| `DB_PATH` | `data/fazenda_pixel.db` | Caminho do SQLite. |
| `STATIC_DIR` | `frontend` | Pasta dos arquivos estáticos. |
| `TELEGRAM_BOT_TOKEN` | — | Token do bot; obrigatório em produção e usado no HMAC do `initData`. |
| `SESSION_SECRET` | aleatório (dev) | Assina sessões, hash de IP e chave de dev. Obrigatório (32+ chars) em produção. |
| `ALLOW_DEV_AUTH` | `true` (dev) / `false` (prod) | Habilita `POST /api/auth/dev`. Em produção precisa ser `false`. |
| `SESSION_TTL_SECONDS` | `2592000` | Validade da sessão (30 dias). |
| `INIT_DATA_MAX_AGE_SECONDS` | `86400` | Idade máxima do `auth_date` do Telegram. |
| `GAME_EPOCH` | `2026-01-01T00:00:00Z` | Início do relógio do jogo. |
| `GAME_DAY_SECONDS` | `1200` | Duração de um dia do jogo (mínimo 60). |
| `SEASON_DAYS` | `7` | Dias por estação (mínimo 2). |
| `WEATHER_SALT` | `fazenda-pixel-clima` | Sal do clima determinístico. |
| `DEV_AUTH_LIMIT_PER_MINUTE` | `10` | Limite de logins locais por IP/minuto. |
| `ACTION_LIMIT_PER_10S` | `45` | Limite de ações por jogador a cada 10 s. |

## Testes automatizados

```powershell
# Suíte completa (60 testes): autenticação, regras, idempotência, concorrência, ranking e assets
python -m pytest -q
```

O que a suíte cobre:

- **Autenticação:** `initData` válido, adulterado, token errado, expirado/futuro, payloads malformados, ausência de token (503), login dev ligado/desligado, expiração e logout de sessão, cabeçalhos de segurança e ausência de segredos nas respostas.
- **Regras do jogo:** plantio, rega, crescimento, colheita, venda (bônus de estação, evento, loja e moinho), capacidade do depósito, `harvest_all` atômico, desbloqueio de parcelas, construções, receitas, decorações, pomar com rebrota, missões, presente diário com sequência, conquistas, ajustes e tutorial.
- **Segurança e antifraude:** `Idempotency-Key` ausente/inválida, replay com a mesma chave (não duplica efeitos), replay após o estado mudar, requisições concorrentes com a mesma chave e com chaves diferentes (colheita, plantio, venda, presente diário), campos extras e valores inválidos sem mutação, rate limit `429` com `Retry-After`, payload grande, log de auditoria sem tokens, falhas sem estado parcial, anomalias sem banimento automático.
- **Ranking:** fórmula `XP + 25 × conquistas resgatadas`, elegibilidade, desempate, limite da API, campos privados ausentes e imunidade a replay/campos do cliente.
- **Assets:** catálogo consistente, tabela de desbloqueio monotônica e todos os sprites existindo com transparência real.

**Teste ponta a ponta (navegador):** o roteiro Playwright usado no desenvolvimento abre o jogo em viewport 390×844 com o Chrome (headless), percorre tela inicial → carregamento → tutorial → tarefas → sementes → plantio/rega/colheita → pomar → melhorias → receitas → venda → decoração → desbloqueio de parcela → Mais (ranking, progresso, ajuda, configurações, sobre) → persistência após reload → pomar pronto → modo offline e reconexão → logout → erro de carregamento e retry. Foram 32 ações de jogo, 0 erros de página e apenas os erros de rede simulados intencionalmente. Esse roteiro vive fora do repositório (depende de Chrome instalado); a suíte `pytest` é a verificação reproduzível incluída no projeto.

## Regras do jogo e balanceamento

### Progressão

- Moedas iniciais: **150**. Nível máximo: **60**.
- XP para sair do nível `L`: `60 + 45·(L−1) + 3·(L−1)²` (nível 1→2: 60; 2→3: 108; 3→4: 162; 4→5: 222; 5→6: 288).
- Cada nível alcançado paga **20 moedas × novo nível** e libera conteúdo.
- Ganhos de XP: plantar **+1**, regar **+1**, colher **XP da cultura** (+6 extra durante o tutorial), desbloquear parcela **+5**, construir/melhorar **+10**, fabricar **+4 por lote**, comprar decoração **+5**, plantar árvore **+5**, colher árvore **XP da árvore**, vender no tutorial **+25** (e +50 moedas).
- Vender normalmente **não dá XP** — o XP vem do cultivo e das recompensas.

### Parcelas

- Grade 5×10; 5 primeiras liberadas. Desbloqueio sequencial na ordem da grade (índice após índice).
- Nível mínimo por linha: `[1, 2, 3, 5, 7, 9, 12, 15, 18, 21]`.
- Custo base por linha: `[0, 80, 120, 180, 260, 380, 560, 850, 1250, 1800]` (+8% por coluna dentro da linha).

### Pomar

- 6 espaços liberados nos níveis `[3, 5, 7, 9, 11, 13]`; as 18 árvores têm níveis próprios de desbloqueio.
- Árvores rendem várias colheitas: após colher, ficam em rebrota e produzem novamente.

### Construções, receitas e decorações

| Construção | Nível inicial / máx. | Custo por nível | Requisito de nível | Efeito |
| --- | --- | --- | --- | --- |
| **Depósito** | 1 / 5 | 220 · 600 · 1500 · 3500 | 2 · 5 · 9 · 14 | Capacidade 40 → 80 → 140 → 220 → 340 espaços. |
| **Moinho** | 0 / 3 | 350 · 900 · 2000 | 4 · 8 · 14 | Habilita receitas e dá +8% no valor de produtos artesanais por nível extra. |
| **Loja da Vila** | 0 / 5 | 280 · 750 · 1600 · 3200 · 6000 | 3 · 6 · 10 · 15 · 20 | Aumenta o preço de venda de tudo que você produz em +4% por nível. |

- **Receitas (10):** farinha, fubá, açúcar mascavo, molho de tomate, óleo de girassol, suco de morango, doce de abóbora, geleia de mirtilo, suco de uva e essência de cristal — cada uma exige nível do moinho e insumos do depósito.
- **Decorações (6):** canteiro de flores (140, nv 1), espantalho (180, nv 2), poço (320, nv 3), lanternas (260, nv 4), fonte de pedra (500, nv 5) e lago dos patos (850, nv 6).
- Capacidade do depósito é validada antes de colher; se faltar espaço, a colheita é recusada sem perder a planta.

### Venda, estações e evento

- Preço unitário calculado **só no servidor**: valor base + **15%** se for a estação da cultura/árvore + **10%** do evento Feira da Estação + bônus da Loja + bônus do Moinho (produtos artesanais).
- Estações: Primavera → Verão → Outono → Inverno (7 dias cada, 20 min por dia por padrão). Últimos 2 dias da estação: **Feira da Estação**.
- Clima do dia é determinístico (derivado de `WEATHER_SALT` + número do dia) e muda o cenário, sem penalidades escondidas.

### Missões, conquistas, presente e ranking

- **5 missões diárias** por dia (a virada acontece à meia-noite de Brasília, UTC-3), com recompensas em moedas e XP resgatáveis manualmente.
- **15 conquistas** permanentes, resgatáveis uma única vez.
- **Presente diário** com ciclo de 7 dias; dias pulados reiniciam a sequência (o recorde é mantido).
- **Ranking:** pontuação = `XP total + 25 × conquistas resgatadas`; elegível quem concluiu o tutorial (`tutorial_step ≥ 4`) e tem XP > 0. Desempate: mais XP, depois conta mais antiga. A API não expõe IDs do Telegram nem campos privados.

### Tutorial

Passos `0 → plantar → 1 → regar → 2 → colher → 3 → vender → 4`. Concluir o passo de venda dá **+50 moedas e +25 XP** e libera o ranking. Pular o tutorial não concede bônus.

## Arquitetura e segurança

Detalhes completos em [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Em resumo:

- **Servidor autoritativo:** o cliente só envia a intenção (`POST /api/actions/{ação}` com um payload mínimo validado por Pydantic, `extra="forbid"`). Moedas, XP, tempos, capacidade, preços, recompensas e ranking são recalculados no servidor; o cliente nunca envia saldo, preço ou XP.
- **Autenticação Telegram oficial:** `POST /api/auth/telegram` valida `initData` com HMAC-SHA256 usando o token do bot, confere `auth_date` e devolve uma **sessão opaca** `fpx_…` (armazenada apenas como HMAC-SHA256). O frontend guarda o token só em memória.
- **Transações atômicas:** toda ação roda em `BEGIN IMMEDIATE` com lock de escrita em processo e `busy_timeout`; ou tudo é aplicado (mutação + XP + moedas + missões + conquistas + auditoria), ou nada é.
- **Idempotência:** `Idempotency-Key` obrigatória; a chave fica ligada ao jogador, endpoint e fingerprint do payload. Repetir a mesma chave devolve exatamente o mesmo resultado sem reaplicar; reutilizar a chave para outra ação retorna `409 idempotency_conflict`. Retenção de 7 dias.
- **Rate limit e abuso:** limite deslizante por IP (login, conteúdo) e por jogador (ações, estado, ranking) com `429` + `Retry-After`; limites de tamanho de corpo; log de auditoria; sinalização de anomalias (`risk_flags`) **sem banimento automático** e sem coleta invasiva.
- **Cabeçalhos:** CSP restritiva (`script-src 'self' https://telegram.org`), `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` sem câmera/microfone/localização/pagamento, `Cache-Control: no-store` nas rotas `/api/`.
- **Monetização:** sem anúncios, loot boxes ou compras com dinheiro real; sem pay-to-win.

## API REST

Todas as respostas de erro seguem `{"error": {"code", "message", "details"}}`. Rotas autenticadas exigem `Authorization: Bearer <token>`.

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/api/health` | Status, ambiente, relógio do servidor e configuração do Telegram. |
| `GET` | `/api/content` | Catálogo público do jogo (culturas, árvores, construções, receitas, regras). |
| `POST` | `/api/auth/telegram` | Valida `initData` e cria/retoma o jogador; retorna `{token, expires_at, is_new}`. |
| `POST` | `/api/auth/dev` | Login local de desenvolvimento (`ALLOW_DEV_AUTH=true`). |
| `POST` | `/api/logout` | Invalida a sessão atual. |
| `GET` | `/api/state` | Estado completo do jogador (perfil, parcelas, pomar, depósito, missões, conquistas...). |
| `GET` | `/api/leaderboard?limit=50` | Ranking (`limit` 1..100) com regras e posição do jogador. |
| `POST` | `/api/actions/{action}` | Executa uma ação. Exige `Idempotency-Key` (8–128 chars `[A-Za-z0-9_.:-]`). Devolve `{result, state, replayed}`. |

**Ações disponíveis:** `plant`, `water`, `harvest`, `harvest_all`, `unlock_plot`, `sell`, `build`, `craft`, `buy_decor`, `plant_tree`, `harvest_tree`, `claim_quest`, `claim_achievement`, `claim_daily`, `select_seed`, `update_settings`, `skip_tutorial`.

Em desenvolvimento, a documentação interativa fica em `/api/docs`.

## Banco de dados

Esquema completo, colunas e invariantes em [`docs/DATABASE.md`](docs/DATABASE.md). Tabelas: `players`, `sessions`, `plots`, `inventory`, `player_crops`, `buildings`, `decorations`, `orchard`, `quest_progress`, `achievements`, `idempotency_keys`, `audit_log` — SQLite em modo WAL, com chaves estrangeiras, `CHECK` constraints e `ON DELETE CASCADE`.

## Acessibilidade

- **Texto grande** (`large_text`): aumenta fontes da HUD, cartões, abas e barra de ação (que passa a quebrar em duas linhas para não cortar o botão).
- **Movimento reduzido** (`reduced_motion`): desliga animações decorativas e transições.
- **Som:** música e efeitos com volumes separados; mudo desabilita os controles de volume.
- **Vibração** (haptics) opcional, quando suportada pelo Telegram.
- **Toque e teclado:** botões grandes, foco visível, navegação por teclado no campo (setas/Tab + Enter) e rótulos ARIA nos controles.
- Textos em português claro, sem jargão, e mensagens de erro que explicam o que fazer.

## Publicação no Telegram

Passo a passo completo em [`docs/DEPLOY.md`](docs/DEPLOY.md), incluindo: criar o bot no `@BotFather`, configurar `.env` de produção, subir com Docker ou Uvicorn atrás de HTTPS, configurar o Mini App e o botão de menu, e checklist de verificação.

Resumo:

1. Crie o bot no `@BotFather` (`/newbot`) e guarde o token.
2. Defina `APP_ENV=production`, `TELEGRAM_BOT_TOKEN`, `SESSION_SECRET` (32+ chars), `ALLOW_DEV_AUTH=false`.
3. Hospede a aplicação com **HTTPS** (o Telegram exige) apontando o banco para um volume persistente.
4. No `@BotFather`: `/newapp` (ou `/setmenubutton`) com a URL pública do jogo.
5. Abra o Mini App pelo Telegram e confirme login, tutorial e persistência.

## Limitações e próximos passos

- **Deploy real não incluído:** o repositório está pronto para publicar, mas o bot, o domínio HTTPS e a hospedagem são seus. Por isso não há afirmação de "publicado".
- **SQLite single-node:** o lock de escrita e o rate limit em memória valem para **um processo** (`--workers 1`). Para escalar horizontalmente, migre para PostgreSQL e um armazenamento de rate limit compartilhado.
- **Roteiro E2E Playwright** não está versionado (depende do Chrome local); a suíte `pytest` cobre as regras, a segurança e a API.
- **Idioma:** interface e conteúdo em pt-BR.
- Os valores de `docs/screenshots/` foram capturados em execução local com dados de teste.

## Créditos e licenças

- **Sprites de plantas e árvores:** pacote de pixel art fornecido para o projeto (40 culturas e 18 árvores, 4 fases cada).
- **Fontes:** Press Start 2P e Pixelify Sans, sob SIL Open Font License 1.1 (textos em `frontend/assets/fonts/`).
- **Cenário, interface, ícones e sons:** desenhados/sintetizados pelo próprio jogo.
