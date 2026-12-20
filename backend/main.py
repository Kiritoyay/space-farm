"""Aplicação FastAPI: API REST, autenticação, segurança e arquivos estáticos.

Execute localmente com:
    python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
"""
from __future__ import annotations

import json
import logging
import math
import os
from pathlib import Path
from typing import Any, Optional, Type

from fastapi import Depends, FastAPI, Header, Query, Request
from fastapi.exceptions import HTTPException, RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ValidationError

from . import auth, clock, content
from .config import Settings
from .errors import DomainError
from .schemas import (
    AchievementIn, BuildIn, CraftIn, DecorIn, DevAuthIn, EmptyIn, PlantIn, PlantTreeIn,
    PlotIn, QuestIn, SelectSeedIn, SellIn, SettingsIn, SlotIn, TelegramAuthIn,
)
from .service import GameService

logger = logging.getLogger("fazenda_pixel")

MAX_JSON_BYTES = 16 * 1024
MAX_ANY_BODY_BYTES = 32 * 1024

ACTION_MODELS: dict[str, Type[BaseModel]] = {
    "plant": PlantIn,
    "water": PlotIn,
    "harvest": PlotIn,
    "harvest_all": EmptyIn,
    "unlock_plot": PlotIn,
    "sell": SellIn,
    "build": BuildIn,
    "craft": CraftIn,
    "buy_decor": DecorIn,
    "plant_tree": PlantTreeIn,
    "harvest_tree": SlotIn,
    "claim_quest": QuestIn,
    "claim_achievement": AchievementIn,
    "claim_daily": EmptyIn,
    "select_seed": SelectSeedIn,
    "update_settings": SettingsIn,
    "skip_tutorial": EmptyIn,
}

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-XSS-Protection": "0",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Content-Security-Policy": (
        "default-src 'self'; "
        "script-src 'self' https://telegram.org; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: blob:; "
        "font-src 'self'; "
        "connect-src 'self'; "
        "media-src 'self' blob:; "
        "object-src 'none'; "
        "base-uri 'self'; form-action 'self'; "
        "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org"
    ),
}


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _error_payload(code: str, message: str, details: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    return {"error": {"code": code, "message": message, "details": details or {}}}


def create_app(settings: Optional[Settings] = None) -> FastAPI:
    settings = settings or Settings.from_env()
    service = GameService(settings)
    static_dir = Path(settings.static_dir)
    for sub in ("assets", "js", "css"):
        (static_dir / sub).mkdir(parents=True, exist_ok=True)

    app = FastAPI(
        title="Fazenda Pixel API",
        version="1.0.0",
        docs_url="/api/docs" if not settings.is_production else None,
        redoc_url=None,
        openapi_url="/api/openapi.json" if not settings.is_production else None,
    )
    app.state.settings = settings
    app.state.service = service

    # ------------------------------------------------------------------ middlewares
    @app.middleware("http")
    async def security_and_limits(request: Request, call_next):
        cl = request.headers.get("content-length")
        if cl is not None:
            try:
                length = int(cl)
            except ValueError:
                return JSONResponse(_error_payload("invalid_request", "Cabeçalho Content-Length inválido."), status_code=400)
            if length > MAX_ANY_BODY_BYTES:
                return JSONResponse(_error_payload("payload_too_large", "Requisição muito grande."), status_code=413)
        response = await call_next(request)
        for key, value in SECURITY_HEADERS.items():
            response.headers.setdefault(key, value)
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        elif request.url.path == "/" or request.url.path.endswith(".html"):
            response.headers["Cache-Control"] = "no-cache"
        return response

    # ------------------------------------------------------------------ tratamento de erros
    @app.exception_handler(DomainError)
    async def domain_error_handler(request: Request, exc: DomainError):
        headers = {}
        if exc.retry_after is not None:
            headers["Retry-After"] = str(max(1, int(math.ceil(exc.retry_after))))
        return JSONResponse(_error_payload(exc.code, exc.message, exc.details), status_code=exc.status, headers=headers)

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(request: Request, exc: RequestValidationError):
        fields = [{"location": ".".join(str(p) for p in e.get("loc", [])), "message": e.get("msg", "inválido")} for e in exc.errors()[:8]]
        return JSONResponse(_error_payload("validation_error", "Dados inválidos.", {"fields": fields}), status_code=422)

    @app.exception_handler(HTTPException)
    async def http_error_handler(request: Request, exc: HTTPException):
        code = {400: "bad_request", 401: "unauthorized", 403: "forbidden", 404: "not_found", 405: "method_not_allowed", 413: "payload_too_large"}.get(exc.status_code, "http_error")
        message = exc.detail if isinstance(exc.detail, str) and exc.status_code < 500 else "Requisição inválida."
        return JSONResponse(_error_payload(code, message), status_code=exc.status_code, headers=getattr(exc, "headers", None))

    @app.exception_handler(Exception)
    async def unhandled_error_handler(request: Request, exc: Exception):
        logger.exception("Erro não tratado em %s %s", request.method, request.url.path)
        return JSONResponse(_error_payload("internal_error", "Algo deu errado no servidor. Tente novamente em instantes."), status_code=500)

    # ------------------------------------------------------------------ dependências
    def client_context(request: Request) -> tuple[str, str]:
        ip = _client_ip(request)
        return ip, auth.hash_ip(settings.session_secret, ip)

    def current_player(request: Request, authorization: Optional[str] = Header(default=None)) -> str:
        token = auth.extract_bearer(authorization)
        return service.resolve_session(token)

    def enforce_limit(key: str, limit: int, window: float, request: Request, *, player_id: Optional[str] = None, event: str = "rate_limit") -> None:
        retry = service.limiter.check(key, limit, window)
        if retry > 0:
            _, ip_hash = client_context(request)
            service.record_security_event(event, {"key": key.split(":")[0], "retry_after": round(retry, 2)}, player_id=player_id, ip_hash=ip_hash)
            raise DomainError("rate_limited", "Muitas ações em pouco tempo. Respire e tente novamente em instantes.", status=429, retry_after=retry)

    async def read_json(request: Request, model: Type[BaseModel]) -> dict[str, Any]:
        raw = await request.body()
        if len(raw) > MAX_JSON_BYTES:
            raise DomainError("payload_too_large", "Requisição muito grande.", status=413)
        if not raw:
            raise DomainError("invalid_json", "Corpo da requisição vazio.", status=422)
        try:
            data = json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError) as exc:
            raise DomainError("invalid_json", "JSON inválido.", status=422) from exc
        if not isinstance(data, dict):
            raise DomainError("invalid_json", "O corpo da requisição deve ser um objeto JSON.", status=422)
        try:
            model_obj = model.model_validate(data)
        except ValidationError as exc:
            fields = [{"location": ".".join(str(p) for p in e.get("loc", [])), "message": e.get("msg", "inválido")} for e in exc.errors()[:8]]
            raise DomainError("validation_error", "Dados inválidos.", status=422, details={"fields": fields}) from exc
        return model_obj.model_dump(exclude_none=True)

    # ------------------------------------------------------------------ rotas públicas
    @app.get("/api/health")
    def health() -> dict[str, Any]:
        return {
            "status": "ok", "app": "fazenda-pixel", "version": "1.0.0", "env": settings.env,
            "telegram_configured": bool(settings.bot_token), "dev_auth": settings.allow_dev_auth,
            "server_time": clock.now(), "max_level": content.MAX_LEVEL,
        }

    @app.get("/api/content")
    def get_content(request: Request) -> dict[str, Any]:
        _, ip_hash = client_context(request)
        enforce_limit(f"content:{ip_hash}", 120, 60.0, request, event="rate_limit_content")
        return service.get_content()

    @app.post("/api/auth/telegram")
    async def auth_telegram(request: Request) -> dict[str, Any]:
        _, ip_hash = client_context(request)
        enforce_limit(f"auth:{ip_hash}", 20, 60.0, request, event="rate_limit_auth")
        payload = await read_json(request, TelegramAuthIn)
        result = service.authenticate_telegram(payload["init_data"], ip_hash)
        return result

    @app.post("/api/auth/dev")
    async def auth_dev(request: Request) -> dict[str, Any]:
        if not settings.allow_dev_auth:
            raise DomainError("dev_auth_disabled", "Login local desativado neste servidor.", status=404)
        _, ip_hash = client_context(request)
        enforce_limit(f"auth_dev:{ip_hash}", settings.dev_auth_limit_per_minute, 60.0, request, event="rate_limit_auth")
        payload = await read_json(request, DevAuthIn)
        return service.authenticate_dev(payload["dev_id"], payload.get("display_name"), ip_hash)

    @app.post("/api/logout")
    def logout(request: Request, authorization: Optional[str] = Header(default=None)) -> dict[str, Any]:
        token = auth.extract_bearer(authorization)
        service.resolve_session(token)
        service.logout(token)
        return {"ok": True}

    # ------------------------------------------------------------------ rotas autenticadas
    @app.get("/api/state")
    def get_state(request: Request, player_id: str = Depends(current_player)) -> dict[str, Any]:
        enforce_limit(f"state:{player_id}", 150, 10.0, request, player_id=player_id, event="rate_limit_state")
        return {"state": service.get_state(player_id)}

    @app.get("/api/leaderboard")
    def leaderboard(
        request: Request,
        limit: int = Query(default=50, ge=1, le=100),
        player_id: str = Depends(current_player),
    ) -> dict[str, Any]:
        enforce_limit(f"ranking:{player_id}", 60, 60.0, request, player_id=player_id, event="rate_limit_ranking")
        return service.leaderboard(player_id, limit)

    @app.post("/api/actions/{action}")
    async def run_action(
        action: str,
        request: Request,
        player_id: str = Depends(current_player),
        idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
    ) -> dict[str, Any]:
        model = ACTION_MODELS.get(action)
        if model is None:
            raise DomainError("unknown_action", "Ação desconhecida.", status=404)
        enforce_limit(f"action:{player_id}", settings.action_limit_per_10s, 10.0, request, player_id=player_id, event="rate_limit_action")
        payload = await read_json(request, model)
        _, ip_hash = client_context(request)
        if not idempotency_key:
            raise DomainError("invalid_idempotency_key", "Cabeçalho Idempotency-Key é obrigatório.", status=422)
        return service.execute_action(player_id, action, payload, idempotency_key, ip_hash)

    # ------------------------------------------------------------------ frontend
    app.mount("/assets", StaticFiles(directory=str(static_dir / "assets")), name="assets")
    app.mount("/js", StaticFiles(directory=str(static_dir / "js")), name="js")
    app.mount("/css", StaticFiles(directory=str(static_dir / "css")), name="css")

    @app.get("/", include_in_schema=False)
    def index() -> FileResponse:
        return FileResponse(str(static_dir / "index.html"), media_type="text/html; charset=utf-8")

    @app.get("/favicon.svg", include_in_schema=False)
    def favicon() -> FileResponse:
        return FileResponse(str(static_dir / "assets" / "ui" / "favicon.svg"), media_type="image/svg+xml")

    return app


app = create_app()
