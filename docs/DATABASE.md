# Banco de dados — Fazenda Pixel

O banco é um único arquivo **SQLite** (padrão `data/fazenda_pixel.db`), em modo **WAL**, criado automaticamente na primeira execução (`backend/db.py: init_db`). Todas as escritas passam por `GameService._write_tx()`: um lock em processo + `BEGIN IMMEDIATE`, com `busy_timeout = 15000` ms, `foreign_keys = ON` e `synchronous = NORMAL`.

- Versão do esquema: `SCHEMA_VERSION = 1`, registrada em `schema_meta`.
- IDs de jogador são UUID hexadecimais (`players.id`); nunca aparecem para outros jogadores.
- Datas/horas são timestamps Unix em segundos (`REAL`).
- Não há `AUTOINCREMENT` exceto em `audit_log`; a maioria das tabelas usa chaves naturais compostas.

## Diagrama de relacionamentos

```text
players (1) ──< sessions
    │
    ├──< plots            (parcela: 0..49, cultura, tempos, regada)
    ├──< inventory        (item_type + item_id → quantidade)
    ├──< player_crops     (estatísticas por cultura)
    ├──< buildings        (deposito, moinho, loja → nível)
    ├──< decorations      (decoração comprada)
    ├──< orchard          (espaço 0..5 → árvore, tempos, colheitas)
    ├──< quest_progress   (período AAAA-MM-DD + missão → progresso/resgate)
    ├──< achievements     (conquista → desbloqueio/resgate)
    ├──< idempotency_keys (chave de operação → resultado gravado)
    └──< audit_log        (trilha de auditoria; player_id pode ser nulo)
```

Todas as tabelas filhas usam `ON DELETE CASCADE` para `players(id)`.

## Tabelas

### `players`
Um registro por fazendeiro.

| Coluna | Tipo | Notas |
| --- | --- | --- |
| `id` | TEXT PK | UUID hex. |
| `telegram_id` | INTEGER UNIQUE | Nulo no modo dev. |
| `dev_key` | TEXT UNIQUE | `HMAC(SESSION_SECRET, "dev:" + dev_id)`; nulo no login Telegram. |
| `display_name` | TEXT | Nome saneado (até 32 chars no Telegram, 24 no modo dev). |
| `username`, `language_code` | TEXT | Opcionais, vindos do Telegram. |
| `coins` | INTEGER | `CHECK (coins >= 0)`, padrão 150. |
| `xp` | INTEGER | `CHECK (xp >= 0)`. Nível derivado por `content.level_from_xp`. |
| `selected_seed` | TEXT | Cultura selecionada para plantio; padrão `trigo`. |
| `tutorial_step` | INTEGER | `CHECK (0..4)`; 4 = tutorial concluído. |
| `last_daily_claim` | TEXT | Dia do último presente (`AAAA-MM-DD`, fuso de Brasília). |
| `daily_streak`, `daily_best_streak` | INTEGER | Sequência atual e recorde. |
| `settings_json` | TEXT | JSON: `music`, `sfx`, `muted`, `reduced_motion`, `large_text`, `haptics`. |
| `total_planted`, `total_watered`, `total_harvested`, `total_sold`, `total_earned`, `total_spent`, `total_crafted`, `total_builds`, `total_orchard_harvests`, `total_quests` | INTEGER | Contadores usados por missões, conquistas e progresso. |
| `risk_flags` | INTEGER | Incrementado quando o limiar de anomalias é cruzado (sem banimento automático). |
| `created_at`, `last_seen_at` | REAL | Criação e última atividade. |

Índice: `idx_players_xp (xp DESC)`.

### `sessions`
Sessões opacas emitidas após login.

| Coluna | Notas |
| --- | --- |
| `token_hash` TEXT PK | `HMAC-SHA256(SESSION_SECRET, token)` — o token `fpx_…` nunca é gravado. |
| `player_id` TEXT FK | Dono da sessão. |
| `source` TEXT | `telegram` ou `dev`. |
| `created_at`, `expires_at`, `last_used_at` REAL | Expiração padrão em 30 dias. |

Índices: `idx_sessions_player`, `idx_sessions_expires`. Sessões expiradas são removidas a cada nova emissão de sessão.

### `plots`
As 50 parcelas de cada jogador são criadas no cadastro (5 liberadas, 45 bloqueadas).

| Coluna | Notas |
| --- | --- |
| `player_id`, `plot_index` PK | `plot_index` entre 0 e 49 (linha = índice / 5, coluna = índice % 5). |
| `unlocked` INTEGER | `CHECK (unlocked IN (0,1))`. Desbloqueio sequencial: o próximo índice é sempre `COUNT(unlocked)`. |
| `crop_id` TEXT | Nulo quando vazia. |
| `planted_at`, `ready_at` REAL | `ready_at` considera o tempo de crescimento. |
| `watered` INTEGER | `CHECK (IN (0,1))`; regar uma vez por plantio reduz em 25% o tempo que falta (`ready_at = agora + 0,75 × restante`). |

### `inventory`
Depósito do jogador.

| Coluna | Notas |
| --- | --- |
| `player_id`, `item_type`, `item_id` PK | `item_type IN ('crop','product','tree')`. |
| `qty` INTEGER | `CHECK (qty > 0)`. Itens vendidos/consumidos são removidos ou decrementados. |

A capacidade é `content.storage_capacity(nível do depósito)` e é validada antes de adicionar itens (colheita, fabricação, colheita de árvore).

### `player_crops`
Estatísticas por cultura (`player_id`, `crop_id` PK; `planted`, `harvested`) usadas em conquistas e no progresso.

### `buildings`
`player_id`, `building_id` PK; `level INTEGER CHECK (level >= 0)`, `updated_at REAL`. Na criação do jogador são inseridas as três construções com o nível inicial (`deposito` 1, `moinho` 0, `loja` 0).

### `decorations`
`player_id`, `decor_id` PK; `bought_at REAL`. Compra única por decoração.

### `orchard`
`player_id`, `slot` PK (`0..5`); `tree_id`, `planted_at`, `ready_at`, `times_harvested`. Após a colheita, `ready_at` é atualizado para `agora + regrow_seconds` (rebrota); a árvore nunca é removida.

### `quest_progress`
`player_id`, `period_key`, `quest_id` PK; `progress INTEGER`, `claimed_at REAL` (nulo = não resgatada). `period_key` é o dia do jogador (Brasília). As linhas do dia são criadas sob demanda no primeiro evento que altera progresso. O progresso é limitado ao alvo da missão (`MIN(alvo, progress + delta)`).

### `achievements`
`player_id`, `achievement_id` PK; `unlocked_at REAL`, `claimed_at REAL`. Desbloqueios são detectados após cada ação (`_evaluate_achievements`) e o resgate é único.

### `idempotency_keys`
| Coluna | Notas |
| --- | --- |
| `player_id`, `idem_key` PK | Chave enviada pelo cliente no cabeçalho `Idempotency-Key`. |
| `endpoint` TEXT | Ex.: `action:harvest`. |
| `request_hash` TEXT | SHA-256 do endpoint + payload canônico. |
| `result_json` TEXT | Resultado serializado devolvido no replay. |
| `created_at` REAL | Retenção de 7 dias (limpeza na emissão de sessão). |

Regras: mesma chave + mesmo endpoint + mesmo hash → devolve `result_json` com `replayed: true`; caso contrário → `409 idempotency_conflict`. Índice: `idx_idem_created`.

### `audit_log`
| Coluna | Notas |
| --- | --- |
| `id` INTEGER PK AUTOINCREMENT | |
| `player_id` TEXT | Pode ser nulo (eventos sem jogador). |
| `kind` TEXT | `auth_telegram`, `auth_dev`, `action`, `action_rejected`, `anomaly_detected`, `rate_limit*`, etc. |
| `detail_json` TEXT | Resumo compacto (ação, valores, código de erro). **Não** grava tokens nem payloads completos. |
| `ip_hash` TEXT | HMAC do IP (nunca o IP puro). |
| `created_at` REAL | |

Índice: `idx_audit_player_time (player_id, created_at)`.

## Transações e invariantes

1. **Atomicidade:** cada ação (mutação + XP/moedas + missões + conquistas + idempotência + auditoria) ocorre em uma única transação. Erro em qualquer passo → `ROLLBACK`; nenhum estado parcial é visível.
2. **Saldo nunca negativo:** `_spend` executa `UPDATE players SET coins = coins - ? WHERE id = ? AND coins >= ?` e verifica `rowcount`; a constraint `CHECK (coins >= 0)` é a segunda barreira.
3. **Serialização:** `RLock` + `BEGIN IMMEDIATE` garantem que duas requisições não leiam o mesmo estado para decidir a mesma ação (ex.: duas colheitas simultâneas, dois resgates do presente diário, dois plantios com o mesmo saldo).
4. **Tempo:** `ready_at`, `expires_at` e o dia do jogador são sempre comparados com `clock.now()` do servidor.
5. **Idempotência:** o registro da chave e a mutação estão na mesma transação; um replay nunca reaplica efeitos.
6. **Nível e recompensas:** o XP só é somado via `_grant_xp`, que calcula os níveis atravessados e credita `20 × novo_nível` moedas por nível.

## Consultas úteis (diagnóstico)

```sql
-- Ranking (mesma regra do servidor)
SELECT p.display_name, p.xp,
       (SELECT COUNT(*) FROM achievements a WHERE a.player_id = p.id AND a.claimed_at IS NOT NULL) AS conquistas,
       p.xp + 25 * (SELECT COUNT(*) FROM achievements a WHERE a.player_id = p.id AND a.claimed_at IS NOT NULL) AS pontos
FROM players p
WHERE p.tutorial_step >= 4 AND p.xp > 0
ORDER BY pontos DESC, p.xp DESC, p.created_at ASC;

-- Últimas ações auditadas
SELECT created_at, player_id, kind, detail_json FROM audit_log ORDER BY id DESC LIMIT 20;

-- Jogadores sinalizados para revisão manual
SELECT id, display_name, risk_flags, last_seen_at FROM players WHERE risk_flags > 0 ORDER BY risk_flags DESC;
```

## Backup e manutenção

- **Backup consistente em uso:** `sqlite3 data/fazenda_pixel.db ".backup 'backup.db'"` ou copiar `fazenda_pixel.db`, `-wal` e `-shm` com o servidor parado.
- **Limpeza:** não há rotina apagando jogadores. Para zerar um ambiente de desenvolvimento, pare o servidor e remova `data/fazenda_pixel.db*` — o banco é recriado no próximo boot.
- **Migrações:** `SCHEMA_VERSION` em `schema_meta`; o esquema usa `CREATE TABLE IF NOT EXISTS`. Mudanças futuras devem adicionar um passo de migração explícito em `init_db` antes de alterar colunas existentes.

## Privacidade dos dados

- `players.telegram_id`, `username` e `language_code` ficam apenas no servidor e não são expostos em ranking ou respostas a outros jogadores.
- `sessions` e `idempotency_keys` guardam hashes/resultados, nunca o token de sessão em texto puro.
- `audit_log.ip_hash` é HMAC com `SESSION_SECRET`; não é possível recuperar o IP a partir dele sem o segredo.
- O modo dev usa `dev_key` com HMAC e `localStorage` apenas para o identificador local de teste.
