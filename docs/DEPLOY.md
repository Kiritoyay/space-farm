# Publicação — Fazenda Pixel no Telegram

Este guia leva o projeto do zero até um **Telegram Mini App** funcionando em produção. O repositório está pronto; o que depende de você é criar o bot, configurar os segredos, hospedar com HTTPS e apontar o Mini App para a URL pública.

> **Importante:** o jogo ainda **não está publicado**. Siga os passos abaixo e valide o checklist final antes de divulgar.

## 1. Pré-requisitos

- Um bot no Telegram criado no [@BotFather](https://t.me/BotFather).
- Um domínio com **HTTPS válido** apontando para o servidor (o Telegram exige HTTPS para Mini Apps). Pode ser um VPS com Caddy/Nginx, um PaaS com TLS automático (Render, Railway, Fly.io etc.) ou um túnel HTTPS apenas para testes.
- Python 3.12+ (execução direta) **ou** Docker (recomendado em produção).
- Armazenamento persistente para o banco SQLite (volume Docker ou disco do servidor).

## 2. Criar o bot e obter o token

1. No Telegram, fale com [@BotFather](https://t.me/BotFather) e envie `/newbot`.
2. Escolha nome e `@username` do bot.
3. Copie o **token** (`123456789:AA…`) e guarde como `TELEGRAM_BOT_TOKEN`. Nunca comite esse valor.
4. Opcional: `/setdescription`, `/setuserpic` e `/setcommands` para deixar o bot bonito (ex.: comando `start` → abrir o jogo).

## 3. Configuração de produção

Crie o `.env` no servidor (ou passe as variáveis pelo provedor):

```dotenv
APP_ENV=production
TELEGRAM_BOT_TOKEN=123456789:SEU_TOKEN_AQUI
SESSION_SECRET=cole_aqui_uma_string_aleatoria_com_48_caracteres_ou_mais
ALLOW_DEV_AUTH=false
DB_PATH=/data/fazenda_pixel.db
WEATHER_SALT=troque-por-uma-frase-aleatoria
# Opcionais (padrões entre parênteses):
# SESSION_TTL_SECONDS=2592000
# INIT_DATA_MAX_AGE_SECONDS=86400
# GAME_EPOCH=2026-01-01T00:00:00Z
# GAME_DAY_SECONDS=1200
# SEASON_DAYS=7
# ACTION_LIMIT_PER_10S=45
# DEV_AUTH_LIMIT_PER_MINUTE=10
```

Gere o segredo com:

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Com `APP_ENV=production`, o servidor **se recusa a iniciar** se faltar `TELEGRAM_BOT_TOKEN`, se `SESSION_SECRET` tiver menos de 32 caracteres ou se `ALLOW_DEV_AUTH` não for `false`. Também desliga `/api/docs` e `/api/openapi.json`, e o login local `/api/auth/dev` passa a responder `404`.

## 4. Hospedagem

### Opção A — Docker (recomendada)

```bash
docker build -t fazenda-pixel .
docker volume create fpx_data
docker run -d --name fazenda-pixel --restart unless-stopped \
  -p 127.0.0.1:8000:8000 \
  --env-file .env \
  -v fpx_data:/data \
  fazenda-pixel
```

- O container roda como usuário não-root, com **um único worker** (`--workers 1`) — obrigatório porque o lock de escrita e o rate limit são por processo.
- O healthcheck usa `GET /api/health`.
- A imagem já define `APP_ENV=production` e `DB_PATH=/data/fazenda_pixel.db`.
- Ajuste `DB_PATH` no `.env` para `/data/fazenda_pixel.db` (o `--env-file` sobrescreve o padrão da imagem se você usar o valor local `data/fazenda_pixel.db`; nesse caso o banco ficaria dentro do container e não no volume).

### Opção B — Uvicorn direto em um VPS

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt

# Exemplo de unidade systemd (/etc/systemd/system/fazenda-pixel.service)
[Unit]
Description=Fazenda Pixel
After=network.target

[Service]
User=fazenda
WorkingDirectory=/opt/fazenda-pixel
EnvironmentFile=/opt/fazenda-pixel/.env
ExecStart=/opt/fazenda-pixel/.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --workers 1 --proxy-headers
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

### HTTPS na frente do app

Use um proxy reverso com TLS (Caddy é o mais simples):

```caddyfile
jogo.seudominio.com.br {
    reverse_proxy 127.0.0.1:8000
}
```

Com Nginx, faça `proxy_pass http://127.0.0.1:8000;` e repasse `Host`, `X-Forwarded-For` e `X-Forwarded-Proto`. O app já é servido em `--proxy-headers`; para rate limit por IP atrás de proxy, garanta que o proxy envie `X-Forwarded-For` e que a porta da aplicação não esteja exposta publicamente.

Confira `https://jogo.seudominio.com.br/api/health` — deve responder `"status":"ok"`, `"env":"production"`, `"telegram_configured":true`, `"dev_auth":false`.

## 5. Configurar o Mini App no BotFather

1. Envie `/newapp` ao BotFather e escolha o seu bot.
2. Informe título, descrição, a **URL HTTPS** do jogo (ex.: `https://jogo.seudominio.com.br/`) e, se pedido, a imagem 640×360.
3. Informe o `@username` do bot (ou o link `t.me/seubot/app`).
4. Opcional: `/setmenubutton` → escolha o bot → envie a URL do jogo e o texto do botão (ex.: "Abrir Fazenda").
5. Opcional: `/myapps` para revisar nome, URL e descrição.

Para testar sem publicar, abra o bot no Telegram e toque no botão de menu (ou no link do app). O Telegram abrirá o WebView com `initData` assinado, que o servidor valida e usa para criar/retomar a fazenda daquele usuário.

## 6. Checklist de verificação em produção

- [ ] `GET /api/health` responde `status: ok`, `env: production`, `telegram_configured: true`, `dev_auth: false`.
- [ ] `/api/docs` e `/api/auth/dev` retornam `404`.
- [ ] No Telegram, o jogo abre na tela inicial; "JOGAR" mostra a tela de carregamento com o coração e entra no tutorial.
- [ ] O nome exibido na HUD é o nome do seu perfil do Telegram.
- [ ] Plantar, regar, colher e vender concluem o tutorial e o ranking passa a listar você após recarregar.
- [ ] Fechar e reabrir o Mini App mantém moedas, XP, parcelas e ajustes.
- [ ] Ativar texto grande e movimento reduzido em Configurações e confirmar a persistência após reabrir.
- [ ] Colocar o celular em modo avião, tentar uma ação e ver o modal "Sem conexão"; voltar a conexão e tentar de novo sem duplicar efeitos.
- [ ] Conferir os cabeçalhos de segurança (`curl -I https://jogo.seudominio.com.br/`): CSP, `nosniff`, `Referrer-Policy`.
- [ ] `.env` fora do controle de versão e com permissões restritas (`chmod 600`).
- [ ] Backup do banco agendado (ver abaixo).

## 7. Operação

### Backup do SQLite

```bash
# Backup consistente com o servidor em uso
sqlite3 /data/fazenda_pixel.db ".backup '/backups/fazenda_pixel_$(date +%F).db'"
```

Em Docker:

```bash
docker exec fazenda-pixel sh -c "python -c \"import sqlite3; src=sqlite3.connect('/data/fazenda_pixel.db'); dst=sqlite3.connect('/data/backup.db'); src.backup(dst); dst.close(); src.close()\""
docker cp fazenda-pixel:/data/backup.db ./fazenda_pixel_$(date +%F).db
```

### Logs e monitoramento

- O Uvicorn registra acessos e erros em `stdout` (`docker logs -f fazenda-pixel` ou `journalctl -u fazenda-pixel -f`).
- Eventos de segurança (rejeições, anomalias, rate limit) ficam em `audit_log`; jogadores com `risk_flags > 0` merecem revisão manual. **Não há banimento automático.**
- Erros 500 são registrados com stack trace no log do servidor e respondem mensagem genérica ao jogador.

### Atualizações

1. Faça backup do banco.
2. Substitua o código (ou reconstrua a imagem Docker).
3. Reinicie o processo. O esquema é idempotente (`CREATE TABLE IF NOT EXISTS`); mudanças de esquema futuras devem trazer migração em `backend/db.py`.
4. Rode `python -m pytest -q` antes de subir (60 testes).

Observação: sem `SESSION_SECRET` fixo, todas as sessões caem a cada reinício — em produção ele é obrigatório e persistente.

### Escala

O projeto foi desenhado para **um único processo**. Para mais tráfego:

- Migre o banco para PostgreSQL e o rate limit para Redis (ver `docs/ARCHITECTURE.md`, seção 8).
- Enquanto permanecer em SQLite, mantenha `--workers 1` e um único container; para disponibilidade, prefira reinício automático e backups frequentes a múltiplas réplicas.

## 8. Solução de problemas

| Sintoma | Causa provável | O que fazer |
| --- | --- | --- |
| Servidor não inicia em produção | Falta `TELEGRAM_BOT_TOKEN` / `SESSION_SECRET` curto / `ALLOW_DEV_AUTH=true` | Corrija o `.env`; a mensagem de erro indica o item. |
| Tela inicial mostra "Modo desenvolvedor" dentro do Telegram | O jogo foi aberto fora do Mini App ou o SDK não carregou | Abra pelo botão do bot no Telegram; verifique se `telegram.org` não está bloqueado no cliente. |
| `503 telegram_not_configured` no login | `TELEGRAM_BOT_TOKEN` ausente | Configure o token e reinicie. |
| `401 invalid_init_data` ou `init_data_expired` | Token de outro bot, `initData` adulterado, relógio do servidor muito diferente do Telegram ou app aberto há mais de 24 h | Use o token do mesmo bot; ajuste o relógio (NTP); reabra o Mini App. |
| `401 unauthorized` durante o jogo | Sessão expirada ou servidor reiniciado sem `SESSION_SECRET` fixo | O cliente tenta reautenticar; garanta `SESSION_SECRET` persistente. |
| `429 rate_limited` | Muitas ações em pouco tempo | Aguarde o tempo de `Retry-After`; ajuste `ACTION_LIMIT_PER_10S` se necessário. |
| Ranking vazio | Nenhum jogador concluiu o tutorial ainda | Termine o tutorial (vender a primeira colheita) para entrar no ranking. |
| `dev_auth_disabled` (404) | `ALLOW_DEV_AUTH=false` | Esperado em produção; use o Telegram. Para testar localmente use `APP_ENV=development`. |
| Mini App não abre no Telegram | URL sem HTTPS válido ou não configurada no `/newapp` | Verifique o certificado e refaça `/newapp`/`/setmenubutton`. |

## 9. Teste local antes de publicar

```powershell
pip install -r requirements-dev.txt
python -m pytest -q                      # 60 testes
powershell -ExecutionPolicy Bypass -File scripts/run_local.ps1
```

Abra `http://127.0.0.1:8000`, clique em **JOGAR** e jogue pelo menos até concluir o tutorial. Para validar o login real do Telegram antes de expor ao público, use um túnel HTTPS (ex.: `cloudflared tunnel --url http://127.0.0.1:8000`) e aponte um bot de testes para a URL do túnel.
