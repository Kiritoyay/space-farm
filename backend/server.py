#!/usr/bin/env python3
"""Fazenda Pixel — jogo + chat público + salvamento por conta.

- GET  /              -> frontend/index.html (o jogo)
- GET  /api/health    -> estado do servidor/banco/autenticação
- GET  /api/chat      -> mensagens de todos os jogadores
- POST /api/chat      -> envia mensagem
- GET  /api/save      -> progresso salvo da conta
- POST /api/save      -> salva progresso da conta

Identidade:
- Dentro do Telegram, o frontend envia o initData. Se BOT_TOKEN (ou
  TELEGRAM_BOT_TOKEN) estiver definido no servidor, a assinatura HMAC do
  Telegram é conferida e o save fica ligado ao id real da conta.
- Fora do Telegram, usa um id aleatório guardado no aparelho (fallback
  identificado como "device"; não é conta do Telegram).

Banco: PostgreSQL se DATABASE_URL estiver definida (recomendado no Render,
ex.: Neon grátis); senão SQLite local. No Render Free sem DATABASE_URL, o
disco é temporário e chat/save podem zerar em reinício/deploy.
"""
import hashlib
import hmac
import json
import os
import re
import sqlite3
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX = ROOT / "frontend" / "index.html"
PORT = int(os.environ.get("PORT", "8000"))
DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
BOT_TOKEN = (os.environ.get("BOT_TOKEN") or os.environ.get("TELEGRAM_BOT_TOKEN") or "").strip()
MAX_SAVE_BYTES = 2 * 1024 * 1024
MAX_CHAT_BYTES = 4096

_lock = threading.Lock()
_rate = {}  # chave -> [timestamps]


# ------------------------------------------------------------------ banco
class SqliteStore:
    kind = "sqlite"

    def __init__(self):
        path = Path(os.environ.get("CHAT_DB", str(ROOT / "data" / "chat.db")))
        path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(str(path), check_same_thread=False)
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS chat_messages ("
            "id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT, "
            "display_name TEXT, text TEXT, created_at INTEGER, photo_url TEXT)"
        )
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS player_saves ("
            "account_id TEXT PRIMARY KEY, display_name TEXT, save_json TEXT NOT NULL, "
            "client_updated_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, "
            "revision INTEGER NOT NULL DEFAULT 1, photo_url TEXT)"
        )
        for table in ("chat_messages", "player_saves"):
            cols = [r[1] for r in self.db.execute(f"PRAGMA table_info({table})")]
            if "photo_url" not in cols:
                self.db.execute(f"ALTER TABLE {table} ADD COLUMN photo_url TEXT")
        self.db.commit()

    def add_chat(self, client_id, name, text, now, photo_url=None):
        cur = self.db.execute(
            "INSERT INTO chat_messages (client_id, display_name, text, created_at, photo_url)"
            " VALUES (?, ?, ?, ?, ?)",
            (client_id, name, text, now, photo_url),
        )
        self.db.commit()
        return cur.lastrowid

    def list_chat(self, after_id, limit):
        if after_id is None:
            rows = self.db.execute(
                "SELECT id, client_id, display_name, text, created_at, photo_url"
                " FROM chat_messages ORDER BY id DESC LIMIT ?",
                (limit,),
            ).fetchall()[::-1]
        else:
            rows = self.db.execute(
                "SELECT id, client_id, display_name, text, created_at, photo_url"
                " FROM chat_messages WHERE id > ? ORDER BY id ASC LIMIT ?",
                (after_id, limit),
            ).fetchall()
        return rows

    def get_save(self, account_id):
        return self.db.execute(
            "SELECT account_id, display_name, save_json, client_updated_at, updated_at, revision"
            " FROM player_saves WHERE account_id = ?",
            (account_id,),
        ).fetchone()

    def list_saves(self, limit):
        return self.db.execute(
            "SELECT account_id, display_name, save_json, photo_url FROM player_saves LIMIT ?",
            (limit,),
        ).fetchall()

    def put_save(self, account_id, name, save_json, client_updated_at, now, photo_url=None):
        old = self.get_save(account_id)
        revision = int(old[5]) + 1 if old else 1
        self.db.execute(
            "INSERT INTO player_saves"
            " (account_id, display_name, save_json, client_updated_at, updated_at, revision, photo_url)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)"
            " ON CONFLICT(account_id) DO UPDATE SET display_name=excluded.display_name,"
            " save_json=excluded.save_json, client_updated_at=excluded.client_updated_at,"
            " updated_at=excluded.updated_at, revision=excluded.revision, photo_url=excluded.photo_url",
            (account_id, name, save_json, client_updated_at, now, revision, photo_url),
        )
        self.db.commit()
        return revision


class PgStore:
    kind = "postgres"

    def __init__(self, url):
        import psycopg  # instalado via requirements.txt no Docker

        self.db = psycopg.connect(url, autocommit=True)
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS chat_messages ("
            "id BIGSERIAL PRIMARY KEY, client_id TEXT, "
            "display_name TEXT, text TEXT, created_at BIGINT, photo_url TEXT)"
        )
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS player_saves ("
            "account_id TEXT PRIMARY KEY, display_name TEXT, save_json TEXT NOT NULL, "
            "client_updated_at BIGINT NOT NULL, updated_at BIGINT NOT NULL, "
            "revision BIGINT NOT NULL DEFAULT 1, photo_url TEXT)"
        )
        self.db.execute("ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS photo_url TEXT")
        self.db.execute("ALTER TABLE player_saves ADD COLUMN IF NOT EXISTS photo_url TEXT")

    def add_chat(self, client_id, name, text, now, photo_url=None):
        cur = self.db.execute(
            "INSERT INTO chat_messages (client_id, display_name, text, created_at, photo_url)"
            " VALUES (%s, %s, %s, %s, %s) RETURNING id",
            (client_id, name, text, now, photo_url),
        )
        return cur.fetchone()[0]

    def list_chat(self, after_id, limit):
        if after_id is None:
            rows = self.db.execute(
                "SELECT id, client_id, display_name, text, created_at, photo_url"
                " FROM chat_messages ORDER BY id DESC LIMIT %s",
                (limit,),
            ).fetchall()[::-1]
        else:
            rows = self.db.execute(
                "SELECT id, client_id, display_name, text, created_at, photo_url"
                " FROM chat_messages WHERE id > %s ORDER BY id ASC LIMIT %s",
                (after_id, limit),
            ).fetchall()
        return rows

    def get_save(self, account_id):
        return self.db.execute(
            "SELECT account_id, display_name, save_json, client_updated_at, updated_at, revision"
            " FROM player_saves WHERE account_id = %s",
            (account_id,),
        ).fetchone()

    def list_saves(self, limit):
        return self.db.execute(
            "SELECT account_id, display_name, save_json, photo_url FROM player_saves LIMIT %s",
            (limit,),
        ).fetchall()

    def put_save(self, account_id, name, save_json, client_updated_at, now, photo_url=None):
        cur = self.db.execute(
            "INSERT INTO player_saves"
            " (account_id, display_name, save_json, client_updated_at, updated_at, revision, photo_url)"
            " VALUES (%s, %s, %s, %s, %s, 1, %s)"
            " ON CONFLICT(account_id) DO UPDATE SET display_name=EXCLUDED.display_name,"
            " save_json=EXCLUDED.save_json, client_updated_at=EXCLUDED.client_updated_at,"
            " updated_at=EXCLUDED.updated_at, revision=player_saves.revision + 1, photo_url=EXCLUDED.photo_url"
            " RETURNING revision",
            (account_id, name, save_json, client_updated_at, now, photo_url),
        )
        return int(cur.fetchone()[0])


def make_store():
    if DATABASE_URL:
        try:
            store = PgStore(DATABASE_URL)
            print("Banco: PostgreSQL (DATABASE_URL) — chat e save persistentes.", flush=True)
            return store
        except Exception as exc:  # não derruba o jogo por causa do banco
            print(f"Banco: PostgreSQL falhou ({type(exc).__name__}); usando SQLite temporário.", flush=True)
    print("Banco: SQLite local (sem DATABASE_URL, pode zerar no Render Free).", flush=True)
    return SqliteStore()


STORE = make_store()


# -------------------------------------------------------------- utilidades
def clean(value, limit, fallback=""):
    text = re.sub(r"[\x00-\x1f\x7f]", " ", str(value or ""))
    text = re.sub(r"\s+", " ", text).strip()[:limit]
    return text or fallback


def rate_ok(key, max_per_minute, min_interval):
    now = time.time()
    hits = [t for t in _rate.get(key, []) if now - t < 60]
    if hits and now - hits[-1] < min_interval:
        _rate[key] = hits
        return False
    if len(hits) >= max_per_minute:
        _rate[key] = hits
        return False
    hits.append(now)
    _rate[key] = hits
    return True


def parse_telegram_init_data(init_data):
    """Valida o initData do Telegram e devolve o usuário (ou None)."""
    if not init_data or len(init_data) > 8192:
        return None
    pairs = urllib.parse.parse_qsl(init_data, keep_blank_values=True)
    data = dict(pairs)
    received_hash = data.pop("hash", "")
    if not received_hash:
        return None
    if BOT_TOKEN:
        check_string = "\n".join(f"{k}={v}" for k, v in sorted(data.items()))
        secret = hmac.new(b"WebAppData", BOT_TOKEN.encode(), hashlib.sha256).digest()
        expected = hmac.new(secret, check_string.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, received_hash):
            return None
        try:
            auth_date = int(data.get("auth_date", "0"))
        except ValueError:
            return None
        # initData novo a cada abertura; 7 dias evita aceitar replay antigo.
        if auth_date <= 0 or abs(int(time.time()) - auth_date) > 7 * 24 * 3600:
            return None
    try:
        user = json.loads(data.get("user", "{}"))
    except Exception:
        return None
    if not isinstance(user, dict) or not str(user.get("id", "")).isdigit():
        return None
    return user


def telegram_display_name(user):
    name = " ".join(
        part for part in [clean(user.get("first_name"), 24), clean(user.get("last_name"), 24)] if part
    ).strip()
    return (name or clean(user.get("username"), 24) or "Fazendeiro")[:24]


def valid_save_shape(save):
    """Aceita só o formato do save do jogo (evita guardar lixo qualquer)."""
    if not isinstance(save, dict):
        return False
    player = save.get("player")
    return (
        isinstance(player, dict)
        and isinstance(player.get("coins"), (int, float))
        and isinstance(player.get("xp"), (int, float))
        and isinstance(save.get("plots"), list)
        and 1 <= len(save["plots"]) <= 500
        and isinstance(save.get("inventory"), dict)
    )


def telegram_photo_url(user):
    url = str((user or {}).get("photo_url") or "").strip()
    if len(url) <= 512 and re.fullmatch(r"https://[^\s\"'<>\\]+", url):
        return url
    return None


def message_out(row, my_client_id):
    mid, client_id, name, text, created_at = row[:5]
    photo_url = row[5] if len(row) > 5 else None
    return {
        "id": int(mid),
        "display_name": name or "Fazendeiro",
        "photo_url": photo_url,
        "text": text,
        "created_at": int(created_at),
        "mine": bool(my_client_id) and client_id == my_client_id,
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "FazendaPixel/2.0"

    def log_message(self, fmt, *args):
        print("%s - %s" % (self.address_string(), fmt % args), flush=True)

    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_error_json(self, status, code, message, details=None):
        self.send_json(status, {"error": {"code": code, "message": message, "details": details or {}}})

    def read_json(self, max_bytes):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > max_bytes:
            return None
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            return None
        return body if isinstance(body, dict) else None

    def identity(self, body=None):
        """Devolve (account_id, nome, tipo) ou None se a identidade é inválida.

        Telegram tem prioridade. Fora do Telegram, o id do aparelho é o
        fallback (tipo "device", identificado como tal na resposta).
        """
        body = body or {}
        init_data = self.headers.get("X-Telegram-Init-Data", "") or str(body.get("init_data") or "")
        if init_data:
            user = parse_telegram_init_data(init_data)
            if not user:
                return None
            return (f"tg:{user['id']}", telegram_display_name(user), "telegram", telegram_photo_url(user))
        device_id = clean(self.headers.get("X-Player-Id", "") or str(body.get("device_id") or ""), 80)
        if not re.fullmatch(r"[A-Za-z0-9_-]{8,80}", device_id or ""):
            return None
        raw_name = self.headers.get("X-Player-Name", "") or str(body.get("display_name") or "")
        try:
            raw_name = urllib.parse.unquote(raw_name)
        except Exception:
            pass
        return (f"device:{device_id}", clean(raw_name, 24, "Fazendeiro"), "device", None)

    # ---------------------------------------------------------------- GET
    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path in ("/", "/index.html"):
            try:
                data = INDEX.read_bytes()
            except OSError:
                return self.send_error_json(500, "index_missing", "Jogo não encontrado no servidor.")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError):
                pass  # jogador fechou no meio do download; normal
            return
        if path == "/api/health":
            return self.send_json(200, {
                "ok": True, "status": "ok", "app": "fazenda-pixel",
                "telegram_configured": bool(BOT_TOKEN), "dev_auth": True,
                "max_level": 50,
                "server_time": int(time.time()),
                "database": STORE.kind,
                "telegram_auth": bool(BOT_TOKEN),
                "save": True,
                "chat": True,
            })
        if path == "/api/save":
            ident = self.identity()
            if not ident:
                return self.send_error_json(401, "unauthorized", "Entre pelo Telegram para carregar seu progresso.")
            account_id, _name, kind = ident
            with _lock:
                row = STORE.get_save(account_id)
            if not row:
                return self.send_json(200, {
                    "save": None, "revision": 0, "client_updated_at": 0,
                    "updated_at": 0, "account_type": kind,
                    "server_time": int(time.time()),
                })
            try:
                save = json.loads(row[2])
            except Exception:
                save = None
            return self.send_json(200, {
                "save": save,
                "display_name": row[1],
                "client_updated_at": int(row[3]),
                "updated_at": int(row[4]),
                "revision": int(row[5]),
                "account_type": kind,
                "server_time": int(time.time()),
            })
        if path == "/api/leaderboard":
            query = urllib.parse.parse_qs(parsed.query)
            try:
                limit = max(1, min(int(query.get("limit", ["50"])[0]), 100))
            except ValueError:
                limit = 50
            ident = self.identity()
            my_id = ident[0] if ident else ""
            with _lock:
                rows = STORE.list_saves(1000)
            entries = []
            for account_id, display_name, save_json, photo_url in rows:
                try:
                    save = json.loads(save_json)
                    player = save.get("player") or {}
                    xp = int(player.get("xp") or 0)
                except Exception:
                    continue
                if xp <= 0:
                    continue
                achievements = save.get("achievements") or {}
                claimed = sum(1 for a in achievements.values() if isinstance(a, dict) and a.get("claimed_at"))
                # nível aproximado pela mesma curva do jogo
                level, remaining = 1, xp
                while level < 50:
                    need = 60 + 45 * (level - 1) + 3 * (level - 1) ** 2
                    if remaining < need:
                        break
                    remaining -= need
                    level += 1
                entries.append({
                    "display_name": display_name or clean(player.get("display_name"), 24, "Fazendeiro"), "photo_url": photo_url,
                    "level": level, "xp": xp, "achievements": claimed,
                    "score": xp + 25 * claimed, "is_you": account_id == my_id,
                })
            entries.sort(key=lambda e: (-e["score"], -e["xp"]))
            total = len(entries)
            entries = entries[:limit]
            me = None
            for i, entry in enumerate(entries, 1):
                entry["rank"] = i
                if entry["is_you"]:
                    me = entry
            return self.send_json(200, {
                "entries": entries, "me": me, "eligible": me is not None,
                "total_players": total, "updated_at": int(time.time()),
            })
        if path == "/api/chat":
            query = urllib.parse.parse_qs(parsed.query)
            try:
                limit = max(1, min(int(query.get("limit", ["60"])[0]), 100))
            except ValueError:
                limit = 60
            after_raw = query.get("after_id", [None])[0]
            after_id = None
            if after_raw not in (None, ""):
                try:
                    after_id = int(after_raw)
                except ValueError:
                    after_id = None
            ident = self.identity()
            my_id = ident[0] if ident else clean(self.headers.get("X-Player-Id", ""), 80)
            with _lock:
                rows = STORE.list_chat(after_id, limit)
            messages = [message_out(r, my_id) for r in rows]
            latest = messages[-1]["id"] if messages else None
            return self.send_json(200, {
                "messages": messages,
                "latest_id": latest,
                "server_time": int(time.time()),
                "local_only": False,
            })
        return self.send_error_json(404, "not_found", "Rota não encontrada.")

    # --------------------------------------------------------------- POST
    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        if path in ("/api/auth/telegram", "/api/auth/dev", "/api/logout"):
            body = self.read_json(16384) or {}
            if path == "/api/logout":
                return self.send_json(200, {"ok": True})
            if path == "/api/auth/telegram":
                user = parse_telegram_init_data(str(body.get("init_data") or ""))
                if not user:
                    return self.send_error_json(401, "telegram_auth_failed", "Não foi possível confirmar sua conta do Telegram.")
                return self.send_json(200, {
                    "token": "telegram", "expires_at": int(time.time()) + 30 * 24 * 3600,
                    "is_new": False, "account_type": "telegram",
                    "display_name": telegram_display_name(user), "photo_url": telegram_photo_url(user),
                })
            device_id = clean(str(body.get("dev_id") or ""), 80)
            if not re.fullmatch(r"[A-Za-z0-9_-]{8,80}", device_id or ""):
                return self.send_error_json(422, "validation_error", "Dados inválidos.")
            return self.send_json(200, {
                "token": "device", "expires_at": int(time.time()) + 30 * 24 * 3600,
                "is_new": False, "account_type": "device",
            })
        if path == "/api/save":
            return self.post_save()
        if path == "/api/chat":
            return self.post_chat()
        return self.send_error_json(404, "not_found", "Rota não encontrada.")

    def post_save(self):
        body = self.read_json(MAX_SAVE_BYTES)
        if body is None:
            return self.send_error_json(413, "save_too_large", "Progresso grande demais ou inválido.")
        ident = self.identity(body)
        if not ident:
            return self.send_error_json(401, "unauthorized", "Entre pelo Telegram para salvar seu progresso.")
        account_id, name, kind, photo_url = ident
        save = body.get("save")
        if isinstance(save, str):
            try:
                save = json.loads(save)
            except Exception:
                save = None
        if not valid_save_shape(save):
            return self.send_error_json(422, "validation_error", "Progresso inválido.")
        # Nome exibido: o do Telegram manda; fora dele, o nome do save.
        save_name = clean((save.get("player") or {}).get("display_name"), 24)
        if kind != "telegram" and save_name:
            name = save_name
        try:
            client_updated_at = int(body.get("client_updated_at") or 0)
        except (TypeError, ValueError):
            client_updated_at = 0
        now_ms = int(time.time() * 1000)
        if client_updated_at <= 0 or client_updated_at > now_ms + 5 * 60 * 1000:
            client_updated_at = now_ms
        if not rate_ok("save|" + account_id + "|" + self.client_address[0], 30, 1):
            return self.send_error_json(429, "save_rate_limited", "Salvando rápido demais; espera um pouquinho.")
        save_json = json.dumps(save, ensure_ascii=False, separators=(",", ":"))
        if len(save_json.encode("utf-8")) > MAX_SAVE_BYTES:
            return self.send_error_json(413, "save_too_large", "Progresso grande demais.")
        with _lock:
            old = STORE.get_save(account_id)
            # Não deixa um aparelho atrasado apagar um save mais novo do
            # servidor: se o cliente manda data anterior à já guardada
            # (sem declarar que viu a revisão atual), recusa com conflito
            # e o frontend decide pelo critério dele.
            if old and client_updated_at < int(old[3]) - 1000:
                try:
                    base_revision = int(body.get("base_revision") or 0)
                except (TypeError, ValueError):
                    base_revision = 0
                if base_revision != int(old[5]):
                    return self.send_error_json(
                        409, "save_conflict",
                        "Existe um progresso mais novo salvo no servidor.",
                        {"revision": int(old[5]), "client_updated_at": int(old[3])},
                    )
            revision = STORE.put_save(account_id, name, save_json, client_updated_at, now_ms, photo_url)
        return self.send_json(200, {
            "ok": True,
            "revision": revision,
            "client_updated_at": client_updated_at,
            "updated_at": now_ms,
            "account_type": kind,
            "server_time": int(time.time()),
        })

    def post_chat(self):
        body = self.read_json(MAX_CHAT_BYTES)
        if body is None:
            return self.send_error_json(422, "validation_error", "Dados inválidos.")
        raw = body.get("text")
        if not isinstance(raw, str) or not (1 <= len(raw) <= 200):
            return self.send_error_json(422, "validation_error", "Dados inválidos.")
        text = clean(raw, 200)
        if not text:
            return self.send_error_json(422, "chat_empty", "Escreva uma mensagem antes de enviar.")
        ident = self.identity(body)
        if ident:
            cid, name, _kind, photo_url = ident
        else:
            cid = "ip:" + self.client_address[0]
            raw_name = self.headers.get("X-Player-Name", "")
            try:
                raw_name = urllib.parse.unquote(raw_name)
            except Exception:
                pass
            name = clean(raw_name, 24, "Fazendeiro")
            photo_url = None
        if not rate_ok("chat|" + cid + "|" + self.client_address[0], 10, 2):
            return self.send_error_json(
                429, "chat_rate_limited", "Calma aí: espera um pouquinho pra mandar outra."
            )
        now = int(time.time())
        with _lock:
            mid = STORE.add_chat(cid, name, text, now, photo_url)
        message = message_out((mid, cid, name, text, now, photo_url), cid)
        return self.send_json(200, {"message": message, "server_time": now, "local_only": False})


if __name__ == "__main__":
    print(f"Fazenda Pixel rodando na porta {PORT} (jogo + chat + save por conta).", flush=True)
    if not BOT_TOKEN:
        print("Aviso: BOT_TOKEN não definido; initData do Telegram não será conferido por HMAC.", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
