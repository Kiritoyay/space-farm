"""Regras transacionais do jogo. O servidor é a autoridade sobre todo o estado.

Fluxo de cada ação:
  1. valida a chave de idempotência (replay devolve o mesmo resultado, sem reaplicar);
  2. abre `BEGIN IMMEDIATE` (serializa escritas);
  3. revalida estado, saldo, nível, tempo e capacidade no banco;
  4. aplica a mutação, XP, moedas, missões e conquistas na mesma transação;
  5. grava resultado idempotente + auditoria e devolve o estado completo.
"""
from __future__ import annotations

import json
import math
import threading
import uuid
from contextlib import contextmanager
from typing import Any, Callable, Iterator, Optional

from . import auth, clock, content, db, engine
from .config import Settings
from .errors import DomainError
from .security import (
    IDEM_KEY_RE,
    AnomalyTracker,
    SlidingWindowLimiter,
    request_fingerprint,
)

DEFAULT_USER_SETTINGS: dict[str, Any] = {
    "music": 0.35,
    "sfx": 0.6,
    "muted": False,
    "reduced_motion": False,
    "large_text": False,
    "haptics": True,
}

EFFECTIVE_STREAK_FIELDS = (
    "total_planted", "total_watered", "total_harvested", "total_sold", "total_earned",
    "total_spent", "total_crafted", "total_builds", "total_orchard_harvests", "total_quests",
    "daily_best_streak",
)

IDEM_RETENTION_SECONDS = 7 * 24 * 3600
PLOT_UNLOCK_XP = 5
BUILD_XP = 10
TREE_PLANT_XP = 5
CRAFT_XP_PER_BATCH = 4
DECOR_XP = 5


class GameService:
    def __init__(self, settings: Settings, limiter: Optional[SlidingWindowLimiter] = None) -> None:
        self.settings = settings
        self.limiter = limiter or SlidingWindowLimiter()
        self.anomaly = AnomalyTracker()
        self._write_lock = threading.RLock()
        db.init_db(settings.db_path)
        self._handlers: dict[str, Callable[[Any, str, dict[str, Any], float], dict[str, Any]]] = {
            "plant": self._act_plant,
            "water": self._act_water,
            "harvest": self._act_harvest,
            "harvest_all": self._act_harvest_all,
            "unlock_plot": self._act_unlock_plot,
            "sell": self._act_sell,
            "build": self._act_build,
            "craft": self._act_craft,
            "buy_decor": self._act_buy_decor,
            "plant_tree": self._act_plant_tree,
            "harvest_tree": self._act_harvest_tree,
            "claim_quest": self._act_claim_quest,
            "claim_achievement": self._act_claim_achievement,
            "claim_daily": self._act_claim_daily,
            "select_seed": self._act_select_seed,
            "update_settings": self._act_update_settings,
            "skip_tutorial": self._act_skip_tutorial,
        }

    # ------------------------------------------------------------------ infra
    def _new_conn(self):
        return db.connect(self.settings.db_path)

    @contextmanager
    def _write_tx(self) -> Iterator[Any]:
        """Transação de escrita serializada (lock em processo + BEGIN IMMEDIATE)."""
        with self._write_lock:
            conn = self._new_conn()
            begun = False
            try:
                conn.execute("BEGIN IMMEDIATE")
                begun = True
                yield conn
                conn.execute("COMMIT")
                begun = False
            except BaseException:
                if begun:
                    try:
                        conn.execute("ROLLBACK")
                    except Exception:
                        pass
                raise
            finally:
                conn.close()

    def _audit(self, conn, player_id: Optional[str], kind: str, detail: dict[str, Any], ip_hash: Optional[str], now: float) -> None:
        conn.execute(
            "INSERT INTO audit_log(player_id, kind, detail_json, ip_hash, created_at) VALUES(?,?,?,?,?)",
            (player_id, kind, json.dumps(detail, ensure_ascii=False, separators=(",", ":"), default=str), ip_hash, now),
        )

    def record_security_event(self, kind: str, detail: dict[str, Any], *, player_id: Optional[str] = None, ip_hash: Optional[str] = None) -> None:
        """Registra evento de segurança fora de uma transação de jogo."""
        try:
            with self._write_tx() as conn:
                self._audit(conn, player_id, kind, detail, ip_hash, clock.now())
        except Exception:
            pass

    # ------------------------------------------------------------------ jogador
    def _create_player(
        self,
        conn,
        *,
        now: float,
        display_name: str,
        telegram_id: Optional[int] = None,
        dev_key: Optional[str] = None,
        username: Optional[str] = None,
        language_code: Optional[str] = None,
    ) -> str:
        pid = uuid.uuid4().hex
        conn.execute(
            """INSERT INTO players(id, telegram_id, dev_key, display_name, username, language_code, coins, selected_seed, settings_json, created_at, last_seen_at)
               VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
            (
                pid, telegram_id, dev_key, display_name, username, language_code,
                content.STARTING_COINS, "trigo",
                json.dumps(DEFAULT_USER_SETTINGS, separators=(",", ":")), now, now,
            ),
        )
        conn.executemany(
            "INSERT INTO plots(player_id, plot_index, unlocked) VALUES(?,?,?)",
            [(pid, i, 1 if i < content.STARTING_PLOTS else 0) for i in range(content.TOTAL_PLOTS)],
        )
        for building in content.BUILDINGS.values():
            conn.execute(
                "INSERT INTO buildings(player_id, building_id, level, updated_at) VALUES(?,?,?,?)",
                (pid, building["id"], building["initial_level"], now),
            )
        return pid

    def _issue_session(self, conn, player_id: str, source: str, now: float) -> tuple[str, float]:
        token = auth.generate_session_token()
        token_hash = auth.hash_token(self.settings.session_secret, token)
        expires_at = now + self.settings.session_ttl_seconds
        conn.execute(
            "INSERT INTO sessions(token_hash, player_id, source, created_at, expires_at, last_used_at) VALUES(?,?,?,?,?,?)",
            (token_hash, player_id, source, now, expires_at, now),
        )
        conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (now,))
        conn.execute("DELETE FROM idempotency_keys WHERE created_at < ?", (now - IDEM_RETENTION_SECONDS,))
        return token, expires_at

    def authenticate_telegram(self, init_data: str, ip_hash: Optional[str], now: Optional[float] = None) -> dict[str, Any]:
        now = clock.now() if now is None else now
        user = auth.validate_init_data(init_data, self.settings.bot_token or "", self.settings.init_data_max_age_seconds)
        display_name = auth.display_name_from_telegram(user)
        username = user.get("username")
        if username is not None:
            username = auth.sanitize_display_name(username, 32) or None
        lang = (user.get("language_code") or "")[:8] or None
        with self._write_tx() as conn:
            row = conn.execute("SELECT id FROM players WHERE telegram_id = ?", (user["telegram_id"],)).fetchone()
            if row:
                player_id = row["id"]
                conn.execute(
                    "UPDATE players SET display_name=?, username=?, language_code=?, last_seen_at=? WHERE id=?",
                    (display_name, username, lang, now, player_id),
                )
                is_new = False
            else:
                player_id = self._create_player(
                    conn, now=now, display_name=display_name, telegram_id=user["telegram_id"],
                    username=username, language_code=lang,
                )
                is_new = True
            token, expires_at = self._issue_session(conn, player_id, "telegram", now)
            self._audit(conn, player_id, "auth_telegram", {"is_new": is_new}, ip_hash, now)
        return {"token": token, "expires_at": expires_at, "is_new": is_new}

    def authenticate_dev(self, dev_id: str, display_name: Optional[str], ip_hash: Optional[str], now: Optional[float] = None) -> dict[str, Any]:
        if not self.settings.allow_dev_auth:
            raise DomainError("dev_auth_disabled", "Login local desativado neste servidor.", status=404)
        now = clock.now() if now is None else now
        dev_id = auth.validate_dev_id(dev_id)
        dev_key = auth.hash_dev_key(self.settings.session_secret, dev_id)
        clean_name = auth.sanitize_display_name(display_name or "", 24) or "Fazendeiro Local"
        if len(clean_name) < 2:
            clean_name = "Fazendeiro Local"
        with self._write_tx() as conn:
            row = conn.execute("SELECT id FROM players WHERE dev_key = ?", (dev_key,)).fetchone()
            if row:
                player_id = row["id"]
                conn.execute("UPDATE players SET display_name=?, last_seen_at=? WHERE id=?", (clean_name, now, player_id))
                is_new = False
            else:
                player_id = self._create_player(conn, now=now, display_name=clean_name, dev_key=dev_key, language_code="pt-BR")
                is_new = True
            token, expires_at = self._issue_session(conn, player_id, "dev", now)
            self._audit(conn, player_id, "auth_dev", {"is_new": is_new}, ip_hash, now)
        return {"token": token, "expires_at": expires_at, "is_new": is_new}

    def resolve_session(self, token: str, now: Optional[float] = None) -> str:
        now = clock.now() if now is None else now
        token_hash = auth.hash_token(self.settings.session_secret, token)
        conn = self._new_conn()
        try:
            row = conn.execute("SELECT player_id, expires_at FROM sessions WHERE token_hash = ?", (token_hash,)).fetchone()
            if not row or row["expires_at"] <= now:
                raise DomainError("session_expired", "Sua sessão expirou. Entre novamente para continuar.", status=401)
            return row["player_id"]
        finally:
            conn.close()

    def logout(self, token: str) -> None:
        token_hash = auth.hash_token(self.settings.session_secret, token)
        with self._write_tx() as conn:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))

    def _require_player(self, conn, player_id: str):
        row = conn.execute("SELECT * FROM players WHERE id = ?", (player_id,)).fetchone()
        if not row:
            raise DomainError("player_not_found", "Jogador não encontrado.", status=404)
        return row

    def _levels(self, conn, player_id: str) -> dict[str, int]:
        levels = {b["id"]: int(b["initial_level"]) for b in content.BUILDINGS.values()}
        for row in conn.execute("SELECT building_id, level FROM buildings WHERE player_id = ?", (player_id,)):
            if row["building_id"] in levels:
                levels[row["building_id"]] = int(row["level"])
        return levels

    def _world(self, now: float) -> dict[str, Any]:
        return engine.compute_world(
            now,
            epoch=self.settings.game_epoch,
            day_length_seconds=self.settings.day_length_seconds,
            season_days=self.settings.season_days,
            weather_salt=self.settings.weather_salt,
        )

    # ------------------------------------------------------------------ leitura
    def get_content(self) -> dict[str, Any]:
        return content.public_content()

    def get_state(self, player_id: str, now: Optional[float] = None) -> dict[str, Any]:
        now = clock.now() if now is None else now
        conn = self._new_conn()
        try:
            return self._build_state(conn, player_id, now)
        finally:
            conn.close()

    def _build_state(self, conn, player_id: str, now: float) -> dict[str, Any]:
        player = self._require_player(conn, player_id)
        world = self._world(now)
        level, xp_into, xp_next = content.level_from_xp(player["xp"])
        levels = self._levels(conn, player_id)
        capacity = content.storage_capacity(levels["deposito"])
        loja_level = levels.get("loja", 0)
        moinho_level = levels.get("moinho", 0)

        def unit_price(item_type: str, item_id: str) -> int:
            return content.sell_unit_price(
                item_type, item_id, season_id=world["season_id"], event_active=bool(world["event"]),
                loja_level=loja_level, moinho_level=moinho_level,
            )

        # Parcelas
        plots: list[dict[str, Any]] = []
        for row in conn.execute("SELECT * FROM plots WHERE player_id = ? ORDER BY plot_index", (player_id,)):
            item: dict[str, Any] = {"index": int(row["plot_index"]), "unlocked": bool(row["unlocked"]), "crop": None}
            if not row["unlocked"]:
                item["unlock"] = content.plot_unlock_info(int(row["plot_index"]))
            elif row["crop_id"] and row["crop_id"] in content.CROPS and row["planted_at"] is not None and row["ready_at"] is not None:
                crop = content.CROPS[row["crop_id"]]
                snap = engine.growth_snapshot(float(row["planted_at"]), float(row["ready_at"]), now)
                item["crop"] = {
                    "crop_id": crop["id"], "name": crop["name"],
                    "planted_at": float(row["planted_at"]), "ready_at": float(row["ready_at"]),
                    "watered": bool(row["watered"]), "grow_seconds": crop["grow_seconds"], **snap,
                }
            plots.append(item)

        # Inventário
        inventory: list[dict[str, Any]] = []
        used = 0
        for row in conn.execute("SELECT item_type, item_id, qty FROM inventory WHERE player_id = ? ORDER BY item_type, item_id", (player_id,)):
            used += int(row["qty"])
            meta = content.ITEM_DEFINITIONS.get(f"{row['item_type']}:{row['item_id']}")
            if not meta:
                continue
            price = unit_price(row["item_type"], row["item_id"])
            inventory.append({
                **meta, "qty": int(row["qty"]), "unit_price": price, "total_value": price * int(row["qty"]),
            })
        inventory.sort(key=lambda i: (-i["total_value"], i["name"]))

        # Construções
        buildings: dict[str, dict[str, Any]] = {}
        for bid, b in content.BUILDINGS.items():
            cur = levels.get(bid, b["initial_level"])
            nxt = cur + 1
            has_next = nxt <= b["max_level"]
            buildings[bid] = {
                "id": bid, "name": b["name"], "icon": b.get("icon", "building"),
                "description": b["description"], "level": cur, "max_level": b["max_level"],
                "next_level": nxt if has_next else None,
                "next_cost": b["costs"].get(str(nxt)) if has_next else None,
                "next_req_level": b["req_levels"].get(str(nxt)) if has_next else None,
            }

        # Decorações
        decorations = [r["decor_id"] for r in conn.execute("SELECT decor_id FROM decorations WHERE player_id = ? ORDER BY bought_at", (player_id,))]

        # Pomar
        orchard_rows = {int(r["slot"]): r for r in conn.execute("SELECT * FROM orchard WHERE player_id = ?", (player_id,))}
        orchard: list[dict[str, Any]] = []
        for slot in range(content.ORCHARD_SLOTS):
            req_level = content.ORCHARD_SLOT_LEVELS[slot]
            unlocked = level >= req_level
            node: dict[str, Any] = {"slot": slot, "unlocked": unlocked, "required_level": req_level, "tree": None}
            row = orchard_rows.get(slot)
            if unlocked and row and row["tree_id"] in content.TREES:
                tree = content.TREES[row["tree_id"]]
                snap = engine.growth_snapshot(float(row["planted_at"]), float(row["ready_at"]), now)
                regrowing = int(row["times_harvested"]) > 0 and not snap["ready"]
                stage = snap["stage"]
                if regrowing:
                    stage = 2 if snap["progress"] >= 0.5 else 1
                node["tree"] = {
                    "tree_id": tree["id"], "name": tree["name"], "fruit_name": tree["fruit_name"],
                    "planted_at": float(row["planted_at"]), "ready_at": float(row["ready_at"]),
                    "times_harvested": int(row["times_harvested"]), "regrowing": regrowing,
                    "grow_seconds": tree["grow_seconds"], "regrow_seconds": tree["regrow_seconds"],
                    "yield": tree["yield"], "unit_price": unit_price("tree", tree["id"]),
                    "stage": stage, **snap,
                }
            orchard.append(node)

        # Missões diárias
        period = engine.utc_day(now)
        quest_rows = {r["quest_id"]: r for r in conn.execute(
            "SELECT quest_id, progress, claimed_at FROM quest_progress WHERE player_id = ? AND period_key = ?",
            (player_id, period),
        )}
        quests: list[dict[str, Any]] = []
        for q in content.DAILY_QUESTS:
            qr = quest_rows.get(q["id"])
            progress = int(qr["progress"]) if qr else 0
            claimed = bool(qr and qr["claimed_at"] is not None)
            quests.append({
                "id": q["id"], "title": q["title"], "description": q["description"], "icon": q.get("icon", "star"),
                "target": q["target"], "progress": min(progress, q["target"]), "reward_coins": q["reward_coins"],
                "reward_xp": q["reward_xp"], "claimed": claimed, "claimable": (not claimed) and progress >= q["target"],
            })

        # Conquistas
        stats = self._achievement_stats(conn, player_id, player, levels)
        ach_rows = {r["achievement_id"]: r for r in conn.execute(
            "SELECT achievement_id, unlocked_at, claimed_at FROM achievements WHERE player_id = ?", (player_id,),
        )}
        achievements: list[dict[str, Any]] = []
        claimed_achievements = 0
        for a in content.ACHIEVEMENTS:
            ar = ach_rows.get(a["id"])
            unlocked = ar is not None
            claimed = bool(ar and ar["claimed_at"] is not None)
            if claimed:
                claimed_achievements += 1
            current = int(stats.get(a["metric"], 0))
            achievements.append({
                "id": a["id"], "title": a["title"], "description": a["description"],
                "metric": a["metric"], "target": a["target"], "current": min(current, a["target"]),
                "unlocked": unlocked, "claimed": claimed, "claimable": unlocked and not claimed,
                "reward_coins": a["reward_coins"], "reward_xp": a["reward_xp"],
            })

        # Recompensa diária
        today = engine.utc_day(now)
        claimed_today = player["last_daily_claim"] == today
        effective_streak = engine.daily_effective_streak(player["last_daily_claim"], player["daily_streak"], now)
        cycle_pos = (effective_streak - 1) % 7 if effective_streak > 0 else -1
        if claimed_today:
            next_index = (cycle_pos + 1) % 7
        else:
            next_index = effective_streak % 7 if effective_streak > 0 else 0
        calendar = []
        for i, rw in enumerate(content.DAILY_REWARDS):
            already = effective_streak > 0 and i <= cycle_pos
            calendar.append({
                "day": i + 1, "coins": rw["coins"], "xp": rw["xp"],
                "claimed": already, "is_next": (i == next_index) and not claimed_today,
            })
        daily = {
            "available": not claimed_today, "claimed_today": claimed_today,
            "streak": effective_streak, "best_streak": int(player["daily_best_streak"]),
            "cycle_position": cycle_pos, "next_day_index": next_index,
            "next_reward": content.DAILY_REWARDS[next_index],
            "calendar": calendar,
        }

        try:
            user_settings = {**DEFAULT_USER_SETTINGS, **json.loads(player["settings_json"] or "{}")}
        except (ValueError, TypeError):
            user_settings = dict(DEFAULT_USER_SETTINGS)

        selected_seed = player["selected_seed"] if player["selected_seed"] in content.CROPS else "trigo"
        score = int(player["xp"]) + 25 * claimed_achievements
        return {
            "profile": {
                "display_name": player["display_name"],
                "level": level, "xp_total": int(player["xp"]), "xp_into_level": xp_into, "xp_next": xp_next,
                "xp_progress": (xp_into / xp_next) if xp_next else 1.0,
                "coins": int(player["coins"]), "max_level": content.MAX_LEVEL,
                "score": score, "achievements_claimed": claimed_achievements,
                "created_at": float(player["created_at"]),
            },
            "selected_seed": selected_seed,
            "world": world,
            "plots": plots,
            "inventory": inventory,
            "capacity": {"used": used, "total": capacity},
            "buildings": buildings,
            "decorations": decorations,
            "orchard": orchard,
            "quests": {"period": period, "items": quests},
            "achievements": achievements,
            "daily": daily,
            "tutorial": {"step": int(player["tutorial_step"]), "complete": int(player["tutorial_step"]) >= content.TUTORIAL_COMPLETE_STEP},
            "settings": user_settings,
            "stats": {
                "plots_unlocked": stats["plots_unlocked"], "types_harvested": stats["unique_harvested"],
                "total_harvested": int(player["total_harvested"]), "total_sold": int(player["total_sold"]),
                "total_earned": int(player["total_earned"]), "total_crafted": int(player["total_crafted"]),
                "total_builds": int(player["total_builds"]), "total_quests": int(player["total_quests"]),
                "total_orchard_harvests": int(player["total_orchard_harvests"]),
            },
            "market": {
                "season_id": world["season_id"], "event_active": bool(world["event"]),
                "loja_level": loja_level, "moinho_level": moinho_level,
                "season_bonus_percent": content.SEASON_BONUS_PERCENT,
                "event_bonus_percent": content.EVENT_BONUS_PERCENT if world["event"] else 0,
                "shop_bonus_percent": 4 * loja_level,
                "mill_bonus_percent": content.PRODUCT_BONUS_PER_LEVEL_PERCENT * max(0, moinho_level - 1),
            },
        }

    def _achievement_stats(self, conn, player_id: str, player, levels: Optional[dict[str, int]] = None) -> dict[str, int]:
        if levels is None:
            levels = self._levels(conn, player_id)
        level, _, _ = content.level_from_xp(player["xp"])
        plots_unlocked = conn.execute("SELECT COUNT(*) AS c FROM plots WHERE player_id = ? AND unlocked = 1", (player_id,)).fetchone()["c"]
        unique_harvested = conn.execute("SELECT COUNT(*) AS c FROM player_crops WHERE player_id = ? AND harvested > 0", (player_id,)).fetchone()["c"]
        stats = {field: int(player[field]) for field in EFFECTIVE_STREAK_FIELDS}
        stats.update({
            "plots_unlocked": int(plots_unlocked), "unique_harvested": int(unique_harvested),
            "deposito_level": int(levels.get("deposito", 1)), "player_level": int(level),
        })
        return stats

    # ------------------------------------------------------------------ ranking
    def leaderboard(self, player_id: Optional[str] = None, limit: int = 50) -> dict[str, Any]:
        limit = max(1, min(int(limit), 100))
        conn = self._new_conn()
        try:
            rows = conn.execute(
                """SELECT p.id, p.display_name, p.xp, p.created_at,
                          (SELECT COUNT(*) FROM achievements a WHERE a.player_id = p.id AND a.claimed_at IS NOT NULL) AS ach
                   FROM players p
                   WHERE p.tutorial_step >= ? AND p.xp > 0""",
                (content.TUTORIAL_COMPLETE_STEP,),
            ).fetchall()
        finally:
            conn.close()
        ranked = []
        for r in rows:
            ach = int(r["ach"])
            score = int(r["xp"]) + 25 * ach
            ranked.append({
                "player_id": r["id"], "display_name": r["display_name"],
                "level": content.level_from_xp(int(r["xp"]))[0], "xp": int(r["xp"]),
                "achievements": ach, "score": score, "created_at": float(r["created_at"]),
            })
        ranked.sort(key=lambda e: (-e["score"], -e["xp"], e["created_at"], e["player_id"]))
        entries = []
        me = None
        for idx, e in enumerate(ranked, start=1):
            is_you = player_id is not None and e["player_id"] == player_id
            row = {
                "rank": idx, "display_name": e["display_name"], "level": e["level"], "xp": e["xp"],
                "achievements": e["achievements"], "score": e["score"], "is_you": is_you,
            }
            if is_you:
                me = row
            if idx <= limit:
                entries.append(row)
        return {
            "entries": entries, "me": me, "eligible": me is not None, "total_players": len(ranked),
            "rules": content.RANKING_RULES, "updated_at": clock.now(),
        }

    # ------------------------------------------------------------------ ações
    def execute_action(self, player_id: str, action: str, payload: dict[str, Any], idem_key: str, ip_hash: Optional[str] = None) -> dict[str, Any]:
        if not isinstance(idem_key, str) or not IDEM_KEY_RE.fullmatch(idem_key):
            raise DomainError("invalid_idempotency_key", "Cabeçalho Idempotency-Key ausente ou inválido.", status=422)
        handler = self._handlers.get(action)
        if handler is None:
            raise DomainError("unknown_action", "Ação desconhecida.", status=404)
        now = clock.now()
        endpoint = f"action:{action}"
        fingerprint = request_fingerprint(endpoint, payload)
        try:
            with self._write_tx() as conn:
                player = self._require_player(conn, player_id)
                prior = conn.execute(
                    "SELECT endpoint, request_hash, result_json FROM idempotency_keys WHERE player_id = ? AND idem_key = ?",
                    (player_id, idem_key),
                ).fetchone()
                if prior is not None:
                    if prior["endpoint"] != endpoint or prior["request_hash"] != fingerprint:
                        raise DomainError(
                            "idempotency_conflict",
                            "Esta chave de operação já foi usada para outra ação. Recarregue o jogo.",
                            status=409,
                        )
                    result = json.loads(prior["result_json"])
                    state = self._build_state(conn, player_id, now)
                    return {"state": state, "result": result, "replayed": True}

                before_step = int(player["tutorial_step"])
                result = handler(conn, player_id, payload, now)
                result["action"] = action
                result["newly_unlocked_achievements"] = self._evaluate_achievements(conn, player_id, now)

                if action == "sell" and before_step == 3 and result.get("tutorial_completed"):
                    result["tutorial_completed"] = True
                grants: list[dict[str, Any]] = result.pop("grants", [])
                result["xp_gained"] = sum(int(g["xp"]) for g in grants)
                result["reward_coins"] = sum(int(g["base_coins"]) for g in grants)
                result["level_bonus_coins"] = sum(int(g["level_bonus"]) for g in grants)
                result["level_ups"] = [lvl for g in grants for lvl in g["level_ups"]]
                result["new_level"] = content.level_from_xp(self._require_player(conn, player_id)["xp"])[0]

                conn.execute("UPDATE players SET last_seen_at = ? WHERE id = ?", (now, player_id))
                compact = {k: v for k, v in result.items() if k not in {"grants", "newly_unlocked_achievements"} and isinstance(v, (str, int, float, bool, type(None)))}
                self._audit(conn, player_id, "action", {"action": action, "summary": compact, "unlocked": [a["id"] for a in result["newly_unlocked_achievements"]]}, ip_hash, now)
                conn.execute(
                    "INSERT INTO idempotency_keys(player_id, idem_key, endpoint, request_hash, result_json, created_at) VALUES(?,?,?,?,?,?)",
                    (player_id, idem_key, endpoint, fingerprint, json.dumps(result, ensure_ascii=False, separators=(",", ":")), now),
                )
                state = self._build_state(conn, player_id, now)
                return {"state": state, "result": result, "replayed": False}
        except DomainError as exc:
            self._record_rejection(player_id, action, exc, ip_hash)
            raise

    def _record_rejection(self, player_id: str, action: str, exc: DomainError, ip_hash: Optional[str]) -> None:
        try:
            anomaly = self.anomaly.record_failure(player_id)
            with self._write_tx() as conn:
                now = clock.now()
                exists = conn.execute("SELECT 1 FROM players WHERE id = ?", (player_id,)).fetchone()
                if not exists:
                    return
                self._audit(conn, player_id, "action_rejected", {"action": action, "code": exc.code}, ip_hash, now)
                if anomaly:
                    conn.execute("UPDATE players SET risk_flags = risk_flags + 1 WHERE id = ?", (player_id,))
                    self._audit(conn, player_id, "anomaly_detected", {"action": action, "reason": "muitas_rejeicoes_na_janela", "auto_ban": False}, ip_hash, now)
        except Exception:
            pass

    def _grant_xp(self, conn, player_id: str, xp: int, now: float, base_coins: int = 0) -> dict[str, Any]:
        """Concede XP e moedas base; bônus de nível = 20 × novo nível."""
        xp = max(0, int(xp))
        base_coins = max(0, int(base_coins))
        row = conn.execute("SELECT xp FROM players WHERE id = ?", (player_id,)).fetchone()
        old_xp = int(row["xp"])
        old_level = content.level_from_xp(old_xp)[0]
        new_xp = old_xp + xp
        new_level = content.level_from_xp(new_xp)[0]
        level_ups = list(range(old_level + 1, new_level + 1))
        level_bonus = sum(20 * lvl for lvl in level_ups)
        conn.execute("UPDATE players SET xp = ?, coins = coins + ? WHERE id = ?", (new_xp, base_coins + level_bonus, player_id))
        return {
            "xp": xp, "base_coins": base_coins, "level_bonus": level_bonus, "coins": base_coins + level_bonus,
            "level_ups": level_ups, "new_level": new_level,
        }

    def _spend(self, conn, player_id: str, amount: int, now: float) -> None:
        if not isinstance(amount, int) or isinstance(amount, bool) or amount < 0:
            raise DomainError("invalid_amount", "Valor inválido.", status=422)
        cur = conn.execute(
            "UPDATE players SET coins = coins - ?, total_spent = total_spent + ? WHERE id = ? AND coins >= ?",
            (amount, amount, player_id, amount),
        )
        if cur.rowcount != 1:
            available = conn.execute("SELECT coins FROM players WHERE id = ?", (player_id,)).fetchone()["coins"]
            raise DomainError("insufficient_coins", "Moedas insuficientes.", status=409, details={"needed": amount, "available": int(available)})

    def _inventory_used(self, conn, player_id: str) -> int:
        return int(conn.execute("SELECT COALESCE(SUM(qty), 0) AS s FROM inventory WHERE player_id = ?", (player_id,)).fetchone()["s"])

    def _add_item(self, conn, player_id: str, item_type: str, item_id: str, qty: int) -> None:
        conn.execute(
            """INSERT INTO inventory(player_id, item_type, item_id, qty) VALUES(?,?,?,?)
               ON CONFLICT(player_id, item_type, item_id) DO UPDATE SET qty = qty + excluded.qty""",
            (player_id, item_type, item_id, qty),
        )

    def _remove_item(self, conn, player_id: str, item_type: str, item_id: str, qty: int) -> None:
        row = conn.execute(
            "SELECT qty FROM inventory WHERE player_id = ? AND item_type = ? AND item_id = ?",
            (player_id, item_type, item_id),
        ).fetchone()
        owned = int(row["qty"]) if row else 0
        if owned < qty:
            raise DomainError("insufficient_items", "Você não tem essa quantidade no inventário.", status=409)
        if owned == qty:
            conn.execute("DELETE FROM inventory WHERE player_id = ? AND item_type = ? AND item_id = ?", (player_id, item_type, item_id))
        else:
            conn.execute(
                "UPDATE inventory SET qty = qty - ? WHERE player_id = ? AND item_type = ? AND item_id = ?",
                (qty, player_id, item_type, item_id),
            )

    def _capacity(self, conn, player_id: str) -> int:
        return content.storage_capacity(self._levels(conn, player_id)["deposito"])

    def _check_space(self, conn, player_id: str, adding: int) -> None:
        used = self._inventory_used(conn, player_id)
        cap = self._capacity(conn, player_id)
        if used + adding > cap:
            raise DomainError(
                "storage_full", "O depósito está cheio! Venda alguns itens ou melhore o depósito.",
                status=409, details={"used": used, "capacity": cap, "needed": adding},
            )

    def _bump_quest(self, conn, player_id: str, quest_id: str, amount: int, now: float) -> None:
        quest = content.QUESTS_BY_ID.get(quest_id)
        if not quest or amount <= 0:
            return
        period = engine.utc_day(now)
        conn.execute(
            "INSERT INTO quest_progress(player_id, period_key, quest_id, progress) VALUES(?,?,?,0) ON CONFLICT DO NOTHING",
            (player_id, period, quest_id),
        )
        conn.execute(
            "UPDATE quest_progress SET progress = MIN(?, progress + ?) WHERE player_id = ? AND period_key = ? AND quest_id = ?",
            (int(quest["target"]), int(amount), player_id, period, quest_id),
        )

    def _set_plot(self, conn, player_id: str, plot_index: int, **fields: Any) -> None:
        cols = ", ".join(f"{k} = ?" for k in fields)
        conn.execute(f"UPDATE plots SET {cols} WHERE player_id = ? AND plot_index = ?", (*fields.values(), player_id, plot_index))

    @staticmethod
    def _plot_index(payload: dict[str, Any]) -> int:
        idx = payload.get("plot_index")
        if isinstance(idx, bool) or not isinstance(idx, int) or idx < 0 or idx >= content.TOTAL_PLOTS:
            raise DomainError("invalid_plot", "Parcela inválida.", status=422)
        return idx

    # ------------------------------------------------------------------ plantio
    def _act_plant(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        idx = self._plot_index(payload)
        crop = content.crop_by_id(payload.get("crop_id", ""))
        if not crop:
            raise DomainError("unknown_crop", "Semente desconhecida.", status=422)
        plot = conn.execute("SELECT * FROM plots WHERE player_id = ? AND plot_index = ?", (player_id, idx)).fetchone()
        if not plot or not plot["unlocked"]:
            raise DomainError("plot_locked", "Esta parcela ainda está bloqueada.", status=409)
        if plot["crop_id"]:
            raise DomainError("plot_occupied", "Esta parcela já está cultivada.", status=409)
        level = content.level_from_xp(conn.execute("SELECT xp FROM players WHERE id = ?", (player_id,)).fetchone()["xp"])[0]
        if level < crop["level"]:
            raise DomainError("crop_locked", f"O {crop['name']} é liberado no nível {crop['level']}.", status=409, details={"required_level": crop["level"]})
        self._spend(conn, player_id, crop["seed_cost"], now)
        ready_at = now + crop["grow_seconds"]
        self._set_plot(conn, player_id, idx, crop_id=crop["id"], planted_at=now, ready_at=ready_at, watered=0)
        conn.execute("UPDATE players SET selected_seed = ?, total_planted = total_planted + 1 WHERE id = ?", (crop["id"], player_id))
        conn.execute(
            """INSERT INTO player_crops(player_id, crop_id, planted, harvested) VALUES(?,?,1,0)
               ON CONFLICT(player_id, crop_id) DO UPDATE SET planted = planted + 1""",
            (player_id, crop["id"]),
        )
        self._bump_quest(conn, player_id, "plantar", 1, now)
        grant = self._grant_xp(conn, player_id, 1, now)
        conn.execute("UPDATE players SET tutorial_step = CASE WHEN tutorial_step = 0 THEN 1 ELSE tutorial_step END WHERE id = ?", (player_id,))
        return {
            "plot_index": idx, "crop_id": crop["id"], "cost": crop["seed_cost"],
            "ready_at": ready_at, "grow_seconds": crop["grow_seconds"], "grants": [grant],
            "tutorial_step": int(self._require_player(conn, player_id)["tutorial_step"]),
        }

    def _act_water(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        idx = self._plot_index(payload)
        plot = conn.execute("SELECT * FROM plots WHERE player_id = ? AND plot_index = ?", (player_id, idx)).fetchone()
        if not plot or not plot["unlocked"] or not plot["crop_id"]:
            raise DomainError("empty_plot", "Não há nada plantado nesta parcela.", status=409)
        if plot["watered"]:
            raise DomainError("already_watered", "Esta planta já foi regada.", status=409)
        if now >= float(plot["ready_at"]):
            raise DomainError("already_ready", "Esta planta já está pronta para colher.", status=409)
        old_ready = float(plot["ready_at"])
        new_ready = now + (old_ready - now) * 0.75
        self._set_plot(conn, player_id, idx, watered=1, ready_at=new_ready)
        conn.execute("UPDATE players SET total_watered = total_watered + 1 WHERE id = ?", (player_id,))
        self._bump_quest(conn, player_id, "regar", 1, now)
        grant = self._grant_xp(conn, player_id, 1, now)
        conn.execute("UPDATE players SET tutorial_step = CASE WHEN tutorial_step = 1 THEN 2 ELSE tutorial_step END WHERE id = ?", (player_id,))
        return {
            "plot_index": idx, "watered": True, "ready_at": new_ready, "saved_seconds": old_ready - new_ready,
            "grants": [grant], "tutorial_step": int(self._require_player(conn, player_id)["tutorial_step"]),
        }

    def _harvest_one(self, conn, player_id: str, plot, now: float) -> dict[str, Any]:
        """Núcleo de colheita — chamado por `harvest` e `harvest_all` na mesma transação."""
        idx = int(plot["plot_index"])
        crop = content.CROPS.get(plot["crop_id"] or "")
        if not crop:
            raise DomainError("empty_plot", "Não há nada plantado nesta parcela.", status=409)
        snap = engine.growth_snapshot(float(plot["planted_at"]), float(plot["ready_at"]), now)
        if not snap["ready"]:
            raise DomainError("not_ready", "Ainda não está pronta. Um pouco de paciência!", status=409, details={"remaining_seconds": snap["remaining"]})
        self._check_space(conn, player_id, crop["yield"])
        self._set_plot(conn, player_id, idx, crop_id=None, planted_at=None, ready_at=None, watered=0)
        self._add_item(conn, player_id, "crop", crop["id"], crop["yield"])
        conn.execute(
            """INSERT INTO player_crops(player_id, crop_id, planted, harvested) VALUES(?,?,0,?)
               ON CONFLICT(player_id, crop_id) DO UPDATE SET harvested = harvested + excluded.harvested""",
            (player_id, crop["id"], crop["yield"]),
        )
        conn.execute("UPDATE players SET total_harvested = total_harvested + 1 WHERE id = ?", (player_id,))
        self._bump_quest(conn, player_id, "colher", 1, now)
        step = int(self._require_player(conn, player_id)["tutorial_step"])
        bonus_xp = content.TUTORIAL_HARVEST_XP if step < 3 else 0
        grant = self._grant_xp(conn, player_id, crop["xp"] + bonus_xp, now)
        conn.execute("UPDATE players SET tutorial_step = CASE WHEN tutorial_step < 3 THEN 3 ELSE tutorial_step END WHERE id = ?", (player_id,))
        return {
            "plot_index": idx, "crop_id": crop["id"], "crop_name": crop["name"], "qty": crop["yield"],
            "grant": grant, "tutorial_harvest_bonus_xp": bonus_xp,
        }

    def _act_harvest(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        idx = self._plot_index(payload)
        plot = conn.execute("SELECT * FROM plots WHERE player_id = ? AND plot_index = ?", (player_id, idx)).fetchone()
        if not plot or not plot["unlocked"] or not plot["crop_id"]:
            raise DomainError("empty_plot", "Não há nada plantado nesta parcela.", status=409)
        out = self._harvest_one(conn, player_id, plot, now)
        grant = out.pop("grant")
        return {
            **out, "grants": [grant], "tutorial_step": int(self._require_player(conn, player_id)["tutorial_step"]),
        }

    def _act_harvest_all(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        plots = conn.execute(
            "SELECT * FROM plots WHERE player_id = ? AND unlocked = 1 AND crop_id IS NOT NULL ORDER BY plot_index",
            (player_id,),
        ).fetchall()
        harvested: list[dict[str, Any]] = []
        grants: list[dict[str, Any]] = []
        stopped_by_storage = False
        for plot in plots:
            snap = engine.growth_snapshot(float(plot["planted_at"]), float(plot["ready_at"]), now)
            if not snap["ready"]:
                continue
            try:
                out = self._harvest_one(conn, player_id, plot, now)
            except DomainError as exc:
                if exc.code == "storage_full":
                    stopped_by_storage = True
                    break
                raise
            grants.append(out.pop("grant"))
            harvested.append(out)
        if not harvested:
            if stopped_by_storage:
                raise DomainError("storage_full", "O depósito está cheio! Venda alguns itens ou melhore o depósito.", status=409)
            raise DomainError("nothing_ready", "Nenhuma plantação está pronta para colher.", status=409)
        return {
            "harvested": harvested, "total_plots": len(harvested), "total_items": sum(h["qty"] for h in harvested),
            "stopped_by_storage": stopped_by_storage, "grants": grants,
            "tutorial_step": int(self._require_player(conn, player_id)["tutorial_step"]),
        }

    # ------------------------------------------------------------------ terreno e venda
    def _act_unlock_plot(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        idx = self._plot_index(payload)
        plot = conn.execute("SELECT * FROM plots WHERE player_id = ? AND plot_index = ?", (player_id, idx)).fetchone()
        if not plot:
            raise DomainError("invalid_plot", "Parcela inválida.", status=422)
        if plot["unlocked"]:
            raise DomainError("already_unlocked", "Esta parcela já está desbloqueada.", status=409)
        unlocked_count = int(conn.execute("SELECT COUNT(*) AS c FROM plots WHERE player_id = ? AND unlocked = 1", (player_id,)).fetchone()["c"])
        if idx != unlocked_count:
            raise DomainError("not_next_plot", "Desbloqueie as parcelas em ordem: a próxima é a primeira bloqueada.", status=409, details={"next_plot": unlocked_count})
        info = content.plot_unlock_info(idx)
        level = content.level_from_xp(conn.execute("SELECT xp FROM players WHERE id = ?", (player_id,)).fetchone()["xp"])[0]
        if level < info["level"]:
            raise DomainError("level_too_low", f"Você precisa do nível {info['level']} para esta parcela.", status=409, details={"required_level": info["level"]})
        self._spend(conn, player_id, info["cost"], now)
        self._set_plot(conn, player_id, idx, unlocked=1)
        grant = self._grant_xp(conn, player_id, PLOT_UNLOCK_XP, now)
        return {"plot_index": idx, "cost": info["cost"], "level_required": info["level"], "grants": [grant]}

    def _act_sell(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        item_type = payload.get("item_type")
        item_id = payload.get("item_id")
        qty = payload.get("qty")
        if item_type not in {"crop", "product", "tree"} or not isinstance(item_id, str):
            raise DomainError("invalid_item", "Item inválido.", status=422)
        if isinstance(qty, bool) or not isinstance(qty, int) or qty < 1 or qty > 10000:
            raise DomainError("invalid_quantity", "Quantidade inválida.", status=422)
        meta = content.ITEM_DEFINITIONS.get(f"{item_type}:{item_id}")
        if not meta:
            raise DomainError("unknown_item", "Item desconhecido.", status=422)
        inv = conn.execute(
            "SELECT qty FROM inventory WHERE player_id = ? AND item_type = ? AND item_id = ?",
            (player_id, item_type, item_id),
        ).fetchone()
        owned = int(inv["qty"]) if inv else 0
        if owned < qty:
            raise DomainError("insufficient_items", "Você não tem essa quantidade no inventário.", status=409, details={"owned": owned, "requested": qty})
        world = self._world(now)
        levels = self._levels(conn, player_id)
        unit = content.sell_unit_price(
            item_type, item_id, season_id=world["season_id"], event_active=bool(world["event"]),
            loja_level=levels.get("loja", 0), moinho_level=levels.get("moinho", 0),
        )
        total = unit * qty
        self._remove_item(conn, player_id, item_type, item_id, qty)
        conn.execute(
            "UPDATE players SET coins = coins + ?, total_earned = total_earned + ?, total_sold = total_sold + ? WHERE id = ?",
            (total, total, qty, player_id),
        )
        self._bump_quest(conn, player_id, "vender", qty, now)
        self._bump_quest(conn, player_id, "faturar", total, now)
        grants: list[dict[str, Any]] = []
        tutorial_completed = False
        step = int(self._require_player(conn, player_id)["tutorial_step"])
        if step == 3:
            grants.append(self._grant_xp(conn, player_id, content.TUTORIAL_REWARD_XP, now, base_coins=content.TUTORIAL_REWARD_COINS))
            conn.execute("UPDATE players SET tutorial_step = 4 WHERE id = ?", (player_id,))
            tutorial_completed = True
        return {
            "item_type": item_type, "item_id": item_id, "name": meta["name"], "qty": qty,
            "unit_price": unit, "total": total, "tutorial_completed": tutorial_completed, "grants": grants,
        }

    # ------------------------------------------------------------------ construções
    def _act_build(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        bid = payload.get("building_id")
        b = content.BUILDINGS.get(bid) if isinstance(bid, str) else None
        if not b:
            raise DomainError("unknown_building", "Construção desconhecida.", status=422)
        levels = self._levels(conn, player_id)
        cur = levels[bid]
        nxt = cur + 1
        if nxt > b["max_level"]:
            raise DomainError("max_level", "Esta construção já está no nível máximo.", status=409)
        req = int(b["req_levels"][str(nxt)])
        level = content.level_from_xp(conn.execute("SELECT xp FROM players WHERE id = ?", (player_id,)).fetchone()["xp"])[0]
        if level < req:
            raise DomainError("level_too_low", f"Você precisa do nível {req} para esta melhoria.", status=409, details={"required_level": req})
        cost = int(b["costs"][str(nxt)])
        self._spend(conn, player_id, cost, now)
        conn.execute(
            """INSERT INTO buildings(player_id, building_id, level, updated_at) VALUES(?,?,?,?)
               ON CONFLICT(player_id, building_id) DO UPDATE SET level = excluded.level, updated_at = excluded.updated_at""",
            (player_id, bid, nxt, now),
        )
        conn.execute("UPDATE players SET total_builds = total_builds + 1 WHERE id = ?", (player_id,))
        grant = self._grant_xp(conn, player_id, BUILD_XP, now)
        return {"building_id": bid, "new_level": nxt, "cost": cost, "grants": [grant]}

    def _act_craft(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        rid = payload.get("recipe_id")
        recipe = content.RECIPES.get(rid) if isinstance(rid, str) else None
        if not recipe:
            raise DomainError("unknown_recipe", "Receita desconhecida.", status=422)
        qty = payload.get("qty", 1)
        if isinstance(qty, bool) or not isinstance(qty, int) or qty < 1 or qty > 50:
            raise DomainError("invalid_quantity", "Quantidade inválida.", status=422)
        mill_level = self._levels(conn, player_id).get("moinho", 0)
        if mill_level < 1:
            raise DomainError("mill_required", "Construa o Moinho para produzir artesanais.", status=409)
        if mill_level < recipe["mill_level"]:
            raise DomainError("mill_level_required", f"Esta receita pede o Moinho nível {recipe['mill_level']}.", status=409, details={"required_level": recipe["mill_level"]})
        consumed: list[dict[str, Any]] = []
        used = self._inventory_used(conn, player_id)
        cap = self._capacity(conn, player_id)
        for inp in recipe["inputs"]:
            need = inp["qty"] * qty
            row = conn.execute(
                "SELECT qty FROM inventory WHERE player_id = ? AND item_type = ? AND item_id = ?",
                (player_id, inp["item_type"], inp["item_id"]),
            ).fetchone()
            owned = int(row["qty"]) if row else 0
            if owned < need:
                name = content.ITEM_DEFINITIONS.get(f"{inp['item_type']}:{inp['item_id']}", {}).get("name", inp["item_id"])
                raise DomainError("insufficient_items", f"Faltam {name}: você tem {owned} e precisa de {need}.", status=409, details={"item_id": inp["item_id"], "owned": owned, "needed": need})
            consumed.append({"item_type": inp["item_type"], "item_id": inp["item_id"], "qty": need})
        output_qty = qty
        if used - sum(c["qty"] for c in consumed) + output_qty > cap:
            raise DomainError("storage_full", "O depósito está cheio! Venda alguns itens ou melhore o depósito.", status=409)
        for c in consumed:
            self._remove_item(conn, player_id, c["item_type"], c["item_id"], c["qty"])
        self._add_item(conn, player_id, "product", recipe["id"], output_qty)
        conn.execute("UPDATE players SET total_crafted = total_crafted + ? WHERE id = ?", (output_qty, player_id))
        grant = self._grant_xp(conn, player_id, CRAFT_XP_PER_BATCH * qty, now)
        return {
            "recipe_id": recipe["id"], "name": recipe["name"], "qty": output_qty,
            "consumed": consumed, "produced": {"item_type": "product", "item_id": recipe["id"], "qty": output_qty},
            "grants": [grant],
        }

    def _act_buy_decor(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        did = payload.get("decor_id")
        decor = content.DECORATIONS.get(did) if isinstance(did, str) else None
        if not decor:
            raise DomainError("unknown_decoration", "Decoração desconhecida.", status=422)
        if conn.execute("SELECT 1 FROM decorations WHERE player_id = ? AND decor_id = ?", (player_id, did)).fetchone():
            raise DomainError("already_owned", "Você já possui esta decoração.", status=409)
        level = content.level_from_xp(conn.execute("SELECT xp FROM players WHERE id = ?", (player_id,)).fetchone()["xp"])[0]
        if level < decor["level"]:
            raise DomainError("level_too_low", f"Esta decoração é liberada no nível {decor['level']}.", status=409, details={"required_level": decor["level"]})
        self._spend(conn, player_id, decor["cost"], now)
        conn.execute("INSERT INTO decorations(player_id, decor_id, bought_at) VALUES(?,?,?)", (player_id, did, now))
        grant = self._grant_xp(conn, player_id, DECOR_XP, now)
        return {"decor_id": did, "cost": decor["cost"], "grants": [grant]}

    # ------------------------------------------------------------------ pomar
    def _slot_index(self, payload: dict[str, Any]) -> int:
        slot = payload.get("slot")
        if isinstance(slot, bool) or not isinstance(slot, int) or slot < 0 or slot >= content.ORCHARD_SLOTS:
            raise DomainError("invalid_slot", " Espaço do pomar inválido.".strip(), status=422)
        return slot

    def _act_plant_tree(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        slot = self._slot_index(payload)
        tree = content.tree_by_id(payload.get("tree_id", ""))
        if not tree:
            raise DomainError("unknown_tree", "Árvore desconhecida.", status=422)
        level = content.level_from_xp(conn.execute("SELECT xp FROM players WHERE id = ?", (player_id,)).fetchone()["xp"])[0]
        req_slot = content.ORCHARD_SLOT_LEVELS[slot]
        if level < req_slot:
            raise DomainError("slot_locked", f"Este espaço do pomar é liberado no nível {req_slot}.", status=409, details={"required_level": req_slot})
        if level < tree["level"]:
            raise DomainError("tree_locked", f"A {tree['name']} é liberada no nível {tree['level']}.", status=409, details={"required_level": tree["level"]})
        if conn.execute("SELECT 1 FROM orchard WHERE player_id = ? AND slot = ?", (player_id, slot)).fetchone():
            raise DomainError("slot_occupied", "Este espaço do pomar já tem uma árvore.", status=409)
        self._spend(conn, player_id, tree["cost"], now)
        conn.execute(
            "INSERT INTO orchard(player_id, slot, tree_id, planted_at, ready_at, times_harvested) VALUES(?,?,?,?,?,0)",
            (player_id, slot, tree["id"], now, now + tree["grow_seconds"]),
        )
        grant = self._grant_xp(conn, player_id, TREE_PLANT_XP, now)
        return {"slot": slot, "tree_id": tree["id"], "cost": tree["cost"], "ready_at": now + tree["grow_seconds"], "grants": [grant]}

    def _act_harvest_tree(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        slot = self._slot_index(payload)
        row = conn.execute("SELECT * FROM orchard WHERE player_id = ? AND slot = ?", (player_id, slot)).fetchone()
        if not row:
            raise DomainError("empty_slot", "Não há árvore neste espaço do pomar.", status=409)
        tree = content.TREES.get(row["tree_id"])
        if not tree:
            raise DomainError("unknown_tree", "Árvore desconhecida.", status=422)
        snap = engine.growth_snapshot(float(row["planted_at"]), float(row["ready_at"]), now)
        if not snap["ready"]:
            raise DomainError("not_ready", "Esta árvore ainda está crescendo.", status=409, details={"remaining_seconds": snap["remaining"]})
        self._check_space(conn, player_id, tree["yield"])
        self._add_item(conn, player_id, "tree", tree["id"], tree["yield"])
        new_ready = now + tree["regrow_seconds"]
        conn.execute(
            "UPDATE orchard SET ready_at = ?, times_harvested = times_harvested + 1 WHERE player_id = ? AND slot = ?",
            (new_ready, player_id, slot),
        )
        conn.execute("UPDATE players SET total_orchard_harvests = total_orchard_harvests + 1 WHERE id = ?", (player_id,))
        self._bump_quest(conn, player_id, "colher", 1, now)
        grant = self._grant_xp(conn, player_id, tree["xp"], now)
        return {
            "slot": slot, "tree_id": tree["id"], "fruit_name": tree["fruit_name"], "qty": tree["yield"],
            "next_ready_at": new_ready, "grants": [grant],
        }

    # ------------------------------------------------------------------ recompensas
    def _act_claim_quest(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        qid = payload.get("quest_id")
        quest = content.QUESTS_BY_ID.get(qid) if isinstance(qid, str) else None
        if not quest:
            raise DomainError("unknown_quest", "Missão desconhecida.", status=422)
        period = engine.utc_day(now)
        row = conn.execute(
            "SELECT progress, claimed_at FROM quest_progress WHERE player_id = ? AND period_key = ? AND quest_id = ?",
            (player_id, period, qid),
        ).fetchone()
        if row and row["claimed_at"] is not None:
            raise DomainError("already_claimed", "Recompensa já resgatada hoje.", status=409)
        if not row or int(row["progress"]) < quest["target"]:
            raise DomainError("quest_incomplete", "Essa missão ainda não foi concluída.", status=409)
        conn.execute(
            "UPDATE quest_progress SET claimed_at = ? WHERE player_id = ? AND period_key = ? AND quest_id = ?",
            (now, player_id, period, qid),
        )
        conn.execute("UPDATE players SET total_quests = total_quests + 1 WHERE id = ?", (player_id,))
        grant = self._grant_xp(conn, player_id, quest["reward_xp"], now, base_coins=quest["reward_coins"])
        return {"quest_id": qid, "title": quest["title"], "reward_coins": quest["reward_coins"], "reward_xp": quest["reward_xp"], "grants": [grant]}

    def _act_claim_achievement(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        aid = payload.get("achievement_id")
        ach = content.ACHIEVEMENTS_BY_ID.get(aid) if isinstance(aid, str) else None
        if not ach:
            raise DomainError("unknown_achievement", "Conquista desconhecida.", status=422)
        row = conn.execute(
            "SELECT claimed_at FROM achievements WHERE player_id = ? AND achievement_id = ?", (player_id, aid),
        ).fetchone()
        if not row:
            raise DomainError("achievement_locked", "Essa conquista ainda não foi desbloqueada.", status=409)
        if row["claimed_at"] is not None:
            raise DomainError("already_claimed", "Recompensa já resgatada.", status=409)
        conn.execute("UPDATE achievements SET claimed_at = ? WHERE player_id = ? AND achievement_id = ?", (now, player_id, aid))
        grant = self._grant_xp(conn, player_id, ach["reward_xp"], now, base_coins=ach["reward_coins"])
        return {"achievement_id": aid, "title": ach["title"], "reward_coins": ach["reward_coins"], "reward_xp": ach["reward_xp"], "grants": [grant]}

    def _act_claim_daily(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        player = self._require_player(conn, player_id)
        today = engine.utc_day(now)
        if player["last_daily_claim"] == today:
            raise DomainError("daily_already_claimed", "Você já resgatou a recompensa de hoje. Volte amanhã!", status=409)
        effective = engine.daily_effective_streak(player["last_daily_claim"], player["daily_streak"], now)
        new_streak = effective + 1
        day_index = (new_streak - 1) % len(content.DAILY_REWARDS)
        reward = content.DAILY_REWARDS[day_index]
        conn.execute(
            "UPDATE players SET last_daily_claim = ?, daily_streak = ?, daily_best_streak = MAX(daily_best_streak, ?) WHERE id = ?",
            (today, new_streak, new_streak, player_id),
        )
        grant = self._grant_xp(conn, player_id, reward["xp"], now, base_coins=reward["coins"])
        return {
            "day": day_index + 1, "streak": new_streak, "reward_coins": reward["coins"], "reward_xp": reward["xp"], "grants": [grant],
        }

    def _evaluate_achievements(self, conn, player_id: str, now: float) -> list[dict[str, Any]]:
        player = self._require_player(conn, player_id)
        stats = self._achievement_stats(conn, player_id, player)
        existing = {r["achievement_id"] for r in conn.execute("SELECT achievement_id FROM achievements WHERE player_id = ?", (player_id,))}
        newly: list[dict[str, Any]] = []
        for ach in content.ACHIEVEMENTS:
            if ach["id"] in existing:
                continue
            if int(stats.get(ach["metric"], 0)) >= int(ach["target"]):
                conn.execute(
                    "INSERT INTO achievements(player_id, achievement_id, unlocked_at, claimed_at) VALUES(?,?,?,NULL)",
                    (player_id, ach["id"], now),
                )
                newly.append({
                    "id": ach["id"], "title": ach["title"], "description": ach["description"],
                    "reward_coins": ach["reward_coins"], "reward_xp": ach["reward_xp"],
                })
        return newly

    # ------------------------------------------------------------------ preferências
    def _act_select_seed(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        crop = content.crop_by_id(payload.get("crop_id", ""))
        if not crop:
            raise DomainError("unknown_crop", "Semente desconhecida.", status=422)
        level = content.level_from_xp(self._require_player(conn, player_id)["xp"])[0]
        if level < crop["level"]:
            raise DomainError("crop_locked", f"O {crop['name']} é liberado no nível {crop['level']}.", status=409, details={"required_level": crop["level"]})
        conn.execute("UPDATE players SET selected_seed = ? WHERE id = ?", (crop["id"], player_id))
        return {"selected_seed": crop["id"]}

    def _act_update_settings(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        player = self._require_player(conn, player_id)
        try:
            current = {**DEFAULT_USER_SETTINGS, **json.loads(player["settings_json"] or "{}")}
        except (ValueError, TypeError):
            current = dict(DEFAULT_USER_SETTINGS)
        allowed_float = {"music", "sfx"}
        allowed_bool = {"muted", "reduced_motion", "large_text", "haptics"}
        for key, value in payload.items():
            if key in allowed_float:
                if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not (0.0 <= float(value) <= 1.0):
                    raise DomainError("invalid_setting", f"Valor inválido para {key}.", status=422)
                current[key] = round(float(value), 3)
            elif key in allowed_bool:
                if not isinstance(value, bool):
                    raise DomainError("invalid_setting", f"Valor inválido para {key}.", status=422)
                current[key] = value
            else:
                raise DomainError("invalid_setting", f"Configuração desconhecida: {key}.", status=422)
        conn.execute("UPDATE players SET settings_json = ? WHERE id = ?", (json.dumps(current, separators=(",", ":")), player_id))
        return {"settings": current}

    def _act_skip_tutorial(self, conn, player_id: str, payload: dict[str, Any], now: float) -> dict[str, Any]:
        player = self._require_player(conn, player_id)
        conn.execute(
            "UPDATE players SET tutorial_step = CASE WHEN tutorial_step < ? THEN ? ELSE tutorial_step END WHERE id = ?",
            (content.TUTORIAL_COMPLETE_STEP, content.TUTORIAL_COMPLETE_STEP, player_id),
        )
        return {"skipped": int(player["tutorial_step"]) < content.TUTORIAL_COMPLETE_STEP}
