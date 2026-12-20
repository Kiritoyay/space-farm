"""Autenticação: validação oficial do initData do Telegram e sessões opacas."""
from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
from typing import Any, Optional
from urllib.parse import parse_qsl

from . import clock
from .errors import DomainError

_ID_RE = re.compile(r"^[0-9]{1,20}$")
_DEV_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
_NAME_BAD_RE = re.compile(r"[\x00-\x1f\x7f<>]")


def _hmac_sha256(key: bytes, msg: bytes) -> bytes:
    return hmac.new(key, msg, hashlib.sha256).digest()


def validate_init_data(init_data: str, bot_token: str, max_age_seconds: int = 86400) -> dict[str, Any]:
    """Valida `Telegram.WebApp.initData` conforme a documentação oficial.

    Retorna o dicionário do usuário autenticado. Lança DomainError(401) em
    qualquer falha de assinatura, formato ou validade.
    """
    if not bot_token:
        raise DomainError("telegram_not_configured", "O login pelo Telegram não está configurado neste servidor.", status=503)
    if not isinstance(init_data, str) or not init_data or len(init_data) > 8192:
        raise DomainError("invalid_init_data", "Dados de inicialização do Telegram inválidos.", status=401)
    try:
        pairs = parse_qsl(init_data, keep_blank_values=True, strict_parsing=True)
    except ValueError as exc:
        raise DomainError("invalid_init_data", "Dados de inicialização do Telegram inválidos.", status=401) from exc
    if not pairs:
        raise DomainError("invalid_init_data", "Dados de inicialização do Telegram inválidos.", status=401)
    params: dict[str, str] = {}
    for k, v in pairs:
        if k in params:
            raise DomainError("invalid_init_data", "Dados de inicialização do Telegram inválidos.", status=401)
        params[k] = v
    received_hash = params.get("hash", "")
    if not re.fullmatch(r"[0-9a-fA-F]{64}", received_hash):
        raise DomainError("invalid_init_data", "Assinatura do Telegram ausente ou inválida.", status=401)

    data_check_string = "\n".join(f"{k}={params[k]}" for k in sorted(params) if k != "hash")
    secret_key = _hmac_sha256(b"WebAppData", bot_token.encode("utf-8"))
    expected_hash = hmac.new(secret_key, data_check_string.encode("utf-8"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected_hash, received_hash.lower()):
        raise DomainError("invalid_init_data", "Não foi possível confirmar sua identidade do Telegram.", status=401)

    try:
        auth_date = int(params.get("auth_date", ""))
    except ValueError as exc:
        raise DomainError("invalid_init_data", "Data de autenticação inválida.", status=401) from exc
    now = clock.now()
    if auth_date > now + 60 or now - auth_date > max_age_seconds:
        raise DomainError("init_data_expired", "Sua sessão do Telegram expirou. Feche e abra o jogo novamente.", status=401)

    raw_user = params.get("user", "")
    if not raw_user or len(raw_user) > 4096:
        raise DomainError("invalid_init_data", "Usuário do Telegram não informado.", status=401)
    try:
        user = json.loads(raw_user)
    except (ValueError, TypeError) as exc:
        raise DomainError("invalid_init_data", "Usuário do Telegram inválido.", status=401) from exc
    if not isinstance(user, dict):
        raise DomainError("invalid_init_data", "Usuário do Telegram inválido.", status=401)
    uid = user.get("id")
    if isinstance(uid, bool) or not isinstance(uid, int) or uid <= 0 or uid >= 2**63:
        raise DomainError("invalid_init_data", "Usuário do Telegram inválido.", status=401)
    first_name = user.get("first_name")
    if not isinstance(first_name, str) or not sanitize_display_name(first_name, 32):
        raise DomainError("invalid_init_data", "Usuário do Telegram inválido.", status=401)
    return {
        "telegram_id": uid,
        "first_name": first_name[:64],
        "last_name": user.get("last_name") if isinstance(user.get("last_name"), str) else None,
        "username": user.get("username") if isinstance(user.get("username"), str) else None,
        "language_code": user.get("language_code") if isinstance(user.get("language_code"), str) else None,
        "auth_date": auth_date,
    }


def sanitize_display_name(value: str, max_len: int = 32) -> str:
    if not isinstance(value, str):
        return ""
    cleaned = _NAME_BAD_RE.sub("", value)
    cleaned = " ".join(cleaned.split()).strip()
    return cleaned[:max_len]


def display_name_from_telegram(user: dict[str, Any]) -> str:
    parts = [user.get("first_name") or ""]
    if user.get("last_name"):
        parts.append(user["last_name"])
    name = sanitize_display_name(" ".join(parts), 32)
    return name or "Fazendeiro"


def generate_session_token() -> str:
    return "fpx_" + secrets.token_urlsafe(32)


def hash_token(secret: str, token: str) -> str:
    return hmac.new(secret.encode("utf-8"), token.encode("utf-8"), hashlib.sha256).hexdigest()


def hash_ip(secret: str, ip: str) -> str:
    return hmac.new(secret.encode("utf-8"), f"ip:{ip}".encode("utf-8"), hashlib.sha256).hexdigest()[:24]


def hash_dev_key(secret: str, dev_id: str) -> str:
    return hmac.new(secret.encode("utf-8"), f"dev:{dev_id}".encode("utf-8"), hashlib.sha256).hexdigest()


def validate_dev_id(dev_id: str) -> str:
    if not isinstance(dev_id, str) or not _DEV_ID_RE.fullmatch(dev_id):
        raise DomainError("invalid_dev_id", "Identificador local inválido.", status=422)
    return dev_id


def extract_bearer(authorization: Optional[str]) -> str:
    if not authorization:
        raise DomainError("unauthorized", "Faça login para continuar.", status=401)
    parts = authorization.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise DomainError("unauthorized", "Faça login para continuar.", status=401)
    token = parts[1].strip()
    if len(token) > 256:
        raise DomainError("unauthorized", "Sessão inválida.", status=401)
    return token
