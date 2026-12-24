import asyncio
import base64
import hashlib
import hmac
import html
import json
import math
import mimetypes
import os
import re
import secrets
import shutil
import sqlite3
import time
from collections import defaultdict
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Dict, List, Optional, Set
from urllib.parse import urlparse

from fastapi import (
    Depends,
    FastAPI,
    File,
    Form,
    Header,
    HTTPException,
    Query,
    Request,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

try:
    from pywebpush import WebPushException, webpush
except ImportError:
    webpush = None
    WebPushException = Exception

from .auth import (
    create_action_token,
    create_token,
    dummy_verify_password,
    generate_otp_code,
    hash_otp,
    hash_password,
    verify_action_token,
    verify_otp,
    verify_password,
    verify_token,
)
from .db import DATA_DIR, ROOT_DIR, db_conn, get_conn, init_db
from .otp import (
    generate_initials_avatar,
    is_dev_otp_enabled,
    is_valid_email,
    is_valid_phone,
    mask_email,
    mask_phone,
    normalize_email,
    normalize_phone,
    normalize_username,
    send_otp,
    username_error,
)
from .seed_media import ensure_seed_media

BUNDLED_UPLOADS_DIR = ROOT_DIR / "uploads"
if os.environ.get("QUKI_UPLOADS_DIR"):
    UPLOADS_DIR = Path(os.environ["QUKI_UPLOADS_DIR"])
elif os.environ.get("QUKI_DATA_DIR"):
    UPLOADS_DIR = DATA_DIR / "uploads"
else:
    UPLOADS_DIR = BUNDLED_UPLOADS_DIR
SECRET_MEDIA_DIR = DATA_DIR / "secret_media"
DIST_DIR = ROOT_DIR / "client" / "dist"
ASSETS_DIR = ROOT_DIR / "client" / "public" / "assets"

UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
SECRET_MEDIA_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
ALLOWED_VIDEO_EXTS = {".mp4", ".webm", ".mov", ".m4v"}
ALLOWED_AUDIO_EXTS = {".webm", ".ogg", ".mp3", ".wav", ".m4a", ".mp4", ".aac"}
ALLOWED_ALL_EXTS = ALLOWED_IMAGE_EXTS | ALLOWED_VIDEO_EXTS | ALLOWED_AUDIO_EXTS
MAX_SQLITE_ID = 9_223_372_036_854_775_807

_cors_origins = [
    "http://127.0.0.1:8000",
    "http://localhost:8000",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
]
if os.environ.get("RENDER_EXTERNAL_URL"):
    _ext_url = os.environ["RENDER_EXTERNAL_URL"].strip().rstrip("/")
    if _ext_url and _ext_url != "*":
        _cors_origins.append(_ext_url)
if os.environ.get("CORS_ORIGINS"):
    _cors_origins.extend(
        [o.strip().rstrip("/") for o in os.environ["CORS_ORIGINS"].split(",") if o.strip() and o.strip() != "*"]
    )
_cors_origins = list(dict.fromkeys(_cors_origins))


def _cleanup_expired_data():
    now = int(time.time())
    expired_story_urls: List[str] = []
    with db_conn() as conn:
        rows = conn.execute("SELECT media_url FROM stories WHERE expires_at <= ?", (now,)).fetchall()
        expired_story_urls = [r["media_url"] for r in rows if r["media_url"]]
        conn.execute("DELETE FROM stories WHERE expires_at <= ?", (now,))
        conn.execute("DELETE FROM notes WHERE expires_at <= ?", (now,))
        conn.execute("DELETE FROM verification_codes WHERE expires_at <= ? OR used = 1", (now - 3600,))
        conn.execute("DELETE FROM used_action_tokens WHERE expires_at <= ?", (now,))
        conn.execute("DELETE FROM user_sessions WHERE revoked = 1 AND last_active_at <= ?", (now - 7 * 86400,))
        conn.commit()
    for u in set(expired_story_urls):
        _remove_local_upload(u)


async def _periodic_cleanup_loop():
    while True:
        try:
            await asyncio.sleep(900)
            await asyncio.to_thread(_cleanup_expired_data)
            now_ts = time.time()
            stale_calls = [
                k for k, info in list(hub.active_calls.items())
                if info.get("status") == "ringing" and now_ts - float(info.get("updated_at") or 0) > 120
            ]
            for k in stale_calls:
                hub.active_calls.pop(k, None)
        except asyncio.CancelledError:
            raise
        except Exception:
            pass


_IS_PROD = bool(os.environ.get("RENDER") or os.environ.get("QUKI_ENV") == "prod")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    bundled_seed = BUNDLED_UPLOADS_DIR / "seed"
    target_seed = UPLOADS_DIR / "seed"
    if bundled_seed.exists() and bundled_seed.resolve() != target_seed.resolve():
        target_seed.mkdir(parents=True, exist_ok=True)
        for src in bundled_seed.glob("*"):
            dst = target_seed / src.name
            if src.is_file() and not dst.exists():
                shutil.copy2(src, dst)
    ensure_seed_media(UPLOADS_DIR, ASSETS_DIR)
    init_db()
    _cleanup_expired_data()
    cleanup_task = asyncio.create_task(_periodic_cleanup_loop())
    try:
        yield
    finally:
        cleanup_task.cancel()
        try:
            await cleanup_task
        except asyncio.CancelledError:
            pass


app = FastAPI(
    title="Quki Messenger API",
    version="3.1.0",
    lifespan=lifespan,
    docs_url=None if _IS_PROD else "/docs",
    redoc_url=None if _IS_PROD else "/redoc",
    openapi_url=None if _IS_PROD else "/openapi.json",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _is_https_request(request: Request) -> bool:
    return request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"


def _set_media_auth_cookie(response: Response, request: Request, token: str) -> None:
    if not token:
        return
    response.set_cookie(
        "quki_media_auth",
        token,
        path="/uploads",
        httponly=True,
        samesite="lax",
        secure=_is_https_request(request),
        max_age=30 * 86400,
    )


@app.middleware("http")
async def _security_headers_middleware(request: Request, call_next):
    resp = await call_next(request)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "no-referrer"
    if _is_https_request(request):
        resp.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    if request.url.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    if request.url.path.startswith("/uploads/"):
        resp.headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
    if request.url.path in {"/api/auth/logout", "/api/users/me/delete"}:
        resp.delete_cookie("quki_media_auth", path="/uploads")
    else:
        auth_hdr = request.headers.get("authorization", "")
        if auth_hdr.startswith("Bearer ") and resp.status_code < 400:
            bearer_tok = auth_hdr.split(" ", 1)[1].strip()
            if bearer_tok and request.cookies.get("quki_media_auth") != bearer_tok:
                _set_media_auth_cookie(resp, request, bearer_tok)
    return resp


_AUTH_RATE_BUCKETS: Dict[str, List[float]] = defaultdict(list)
_USER_RATE_BUCKETS: Dict[str, List[float]] = defaultdict(list)

_PRIVATE_USER_KEYS = {
    "email", "phone", "first_name", "last_name", "is_dev",
    "privacy_last_seen", "privacy_read_receipts", "privacy_messages",
    "privacy_calls", "privacy_groups", "privacy_stories", "privacy_typing",
}


def _sanitize_broadcast(obj):
    if isinstance(obj, dict):
        return {k: _sanitize_broadcast(v) for k, v in obj.items() if k not in _PRIVATE_USER_KEYS}
    if isinstance(obj, list):
        return [_sanitize_broadcast(x) for x in obj]
    return obj


def _check_user_rate(user_id: int, action: str, limit: int, window_sec: float = 60.0):
    key = f"{user_id}:{action}"
    now = time.monotonic()
    if len(_USER_RATE_BUCKETS) > 2000:
        stale_keys = [k for k, vals in _USER_RATE_BUCKETS.items() if not vals or now - vals[-1] >= window_sec]
        for k in stale_keys:
            _USER_RATE_BUCKETS.pop(k, None)
    bucket = [t for t in _USER_RATE_BUCKETS[key] if now - t < window_sec]
    if len(bucket) >= limit:
        _USER_RATE_BUCKETS[key] = bucket
        raise HTTPException(status_code=429, detail="Слишком много действий — подождите немного")
    bucket.append(now)
    _USER_RATE_BUCKETS[key] = bucket


def _check_auth_rate(request: Request, limit: int = 20, window_sec: float = 60.0):
    ip = (request.client.host if request.client else "") or "unknown"
    route = ""
    try:
        route = getattr(request, "url", None).path if getattr(request, "url", None) else ""
    except Exception:
        route = ""
    key = f"{ip}:{route}" if route else ip
    now = time.monotonic()
    if len(_AUTH_RATE_BUCKETS) > 1000:
        stale_keys = [k for k, vals in _AUTH_RATE_BUCKETS.items() if not vals or now - vals[-1] >= window_sec]
        for k in stale_keys:
            _AUTH_RATE_BUCKETS.pop(k, None)
    bucket = [t for t in _AUTH_RATE_BUCKETS[key] if now - t < window_sec]
    if len(bucket) >= limit:
        _AUTH_RATE_BUCKETS[key] = bucket
        raise HTTPException(status_code=429, detail="Слишком много попыток — подождите минуту")
    bucket.append(now)
    _AUTH_RATE_BUCKETS[key] = bucket


def _assert_db_id(value: int, status_code: int = 404, detail: str = "Не найдено") -> int:
    if value < 1 or value > MAX_SQLITE_ID:
        raise HTTPException(status_code=status_code, detail=detail)
    return value


def _escape_like(q: str) -> str:
    return q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _consume_action_jti(conn: sqlite3.Connection, payload: dict) -> None:
    jti = payload.get("jti")
    exp = int(payload.get("exp") or (int(time.time()) + 1800))
    if not jti or not isinstance(jti, str):
        return
    now = int(time.time())
    conn.execute("DELETE FROM used_action_tokens WHERE expires_at <= ?", (now,))
    try:
        conn.execute("INSERT INTO used_action_tokens(jti, expires_at) VALUES (?,?)", (jti, exp))
    except sqlite3.IntegrityError:
        raise HTTPException(status_code=400, detail="Код подтверждения уже был использован. Запросите новый")


# -------------------- WebSocket Connection Hub --------------------
class ConnectionHub:
    def __init__(self):
        self.user_sockets: Dict[int, Set[WebSocket]] = {}
        self.ws_sessions: Dict[WebSocket, str] = {}
        self.active_calls: Dict[frozenset, dict] = {}

    def _can_see_presence(self, conn: sqlite3.Connection, owner_id: int, viewer_id: int) -> bool:
        if owner_id == viewer_id:
            return True
        row = conn.execute("SELECT privacy_last_seen FROM users WHERE id=?", (owner_id,)).fetchone()
        if not row:
            return False
        ls = _row_get(row, "privacy_last_seen", "everyone") or "everyone"
        if ls == "everyone":
            return True
        if ls == "close_friends":
            return _is_close_friend(conn, owner_id, viewer_id)
        return False

    def _online_ids(self) -> List[int]:
        return [uid for uid, socks in self.user_sockets.items() if socks]

    def _presence_recipients(self, conn: sqlite3.Connection, owner_id: int) -> List[int]:
        all_online = self._online_ids()
        row = conn.execute("SELECT privacy_last_seen FROM users WHERE id=?", (owner_id,)).fetchone()
        ls = (_row_get(row, "privacy_last_seen", "everyone") or "everyone") if row else "nobody"
        if ls == "everyone":
            return all_online
        if ls == "close_friends":
            cf = set(_close_friend_ids(conn, owner_id))
            cf.add(owner_id)
            return [u for u in all_online if u in cf]
        return [owner_id] if owner_id in all_online else []

    def _visible_online_for(self, conn: sqlite3.Connection, viewer_id: int) -> List[int]:
        online_ids = self._online_ids()
        return [u for u in online_ids if self._can_see_presence(conn, u, viewer_id)]

    async def connect(self, user_id: int, ws: WebSocket, session_id: Optional[str] = None):
        await ws.accept()
        was_online = bool(self.user_sockets.get(user_id))
        self.user_sockets.setdefault(user_id, set()).add(ws)
        if session_id:
            self.ws_sessions[ws] = session_id
        def _prep():
            with db_conn() as conn:
                vis = self._visible_online_for(conn, user_id)
                recips = self._presence_recipients(conn, user_id) if not was_online else []
                return vis, recips
        visible_ids, recipients = await asyncio.to_thread(_prep)
        await self._safe_send_raw(
            user_id,
            ws,
            json.dumps({"type": "presence:init", "online_user_ids": visible_ids}, ensure_ascii=False),
        )
        if not was_online and recipients:
            await self.send_to_users(recipients, {"type": "presence:update", "user_id": user_id, "online": True})

    async def disconnect(self, user_id: int, ws: WebSocket):
        self.ws_sessions.pop(ws, None)
        sockets = self.user_sockets.get(user_id)
        if sockets and ws in sockets:
            sockets.remove(ws)
        if sockets is not None and len(sockets) == 0:
            self.user_sockets.pop(user_id, None)
            now = int(time.time())
            def _mark_offline():
                with db_conn() as conn:
                    conn.execute("UPDATE users SET last_seen=? WHERE id=?", (now, user_id))
                    conn.commit()
                    return self._presence_recipients(conn, user_id)
            recipients = await asyncio.to_thread(_mark_offline)
            # Clear stale call records for user if completely offline
            stale_keys = [k for k in list(self.active_calls.keys()) if user_id in k]
            for k in stale_keys:
                self.active_calls.pop(k, None)
            if not self.is_online(user_id) and recipients:
                await self.send_to_users(
                    recipients,
                    {"type": "presence:update", "user_id": user_id, "online": False, "last_seen": now},
                )

    async def disconnect_session(self, user_id: int, session_id: str):
        socks = [ws for ws in list(self.user_sockets.get(user_id, set())) if self.ws_sessions.get(ws) == session_id]
        for ws in socks:
            try:
                await ws.close(code=4001)
            except Exception:
                pass
            await self.disconnect(user_id, ws)

    def end_calls_for_pair(self, uid1: int, uid2: int):
        self.active_calls.pop(frozenset((uid1, uid2)), None)

    async def disconnect_user(self, user_id: int):
        socks = list(self.user_sockets.get(user_id, set()))
        for ws in socks:
            try:
                await ws.close(code=4001)
            except Exception:
                pass
            await self.disconnect(user_id, ws)

    def is_online(self, user_id: int) -> bool:
        return bool(self.user_sockets.get(user_id))

    async def _safe_send_raw(self, user_id: int, ws: WebSocket, raw_text: str):
        try:
            await asyncio.wait_for(ws.send_text(raw_text), timeout=2.0)
        except Exception:
            try:
                await ws.close()
            except Exception:
                pass
            await self.disconnect(user_id, ws)

    async def _safe_send(self, ws: WebSocket, data: dict):
        try:
            await asyncio.wait_for(ws.send_text(json.dumps(data, ensure_ascii=False, allow_nan=False)), timeout=2.0)
        except Exception:
            pass

    async def send_to_users(self, user_ids: List[int], data: dict, exclude_ws: Optional[WebSocket] = None):
        raw_text = json.dumps(data, ensure_ascii=False, allow_nan=False)
        tasks = []
        for uid in set(user_ids):
            for ws in list(self.user_sockets.get(uid, [])):
                if exclude_ws is not None and ws is exclude_ws:
                    continue
                tasks.append(self._safe_send_raw(uid, ws, raw_text))
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)

    async def broadcast_all(self, data: dict):
        await self.send_to_users(self._online_ids(), data)


hub = ConnectionHub()


@app.get("/healthz")
def healthz():
    with db_conn() as conn:
        conn.execute("SELECT 1").fetchone()
    return {"status": "ok", "app": "quki", "db": "ok"}


# -------------------- Helpers & Auth Security --------------------
def _row_get(row, key: str, default=None):
    try:
        if isinstance(row, dict):
            return row.get(key, default)
        return row[key] if key in row.keys() else default
    except Exception:
        return default


def _is_blocked(conn, u1: int, u2: int) -> bool:
    if u1 == u2:
        return False
    return (
        conn.execute(
            "SELECT 1 FROM blocked_users WHERE (user_id=? AND blocked_id=?) OR (user_id=? AND blocked_id=?)",
            (u1, u2, u2, u1),
        ).fetchone()
        is not None
    )


def _user_brief(row, viewer_id: Optional[int] = None, conn=None) -> dict:
    uid = row["id"]
    privacy_ls = _row_get(row, "privacy_last_seen", "everyone") or "everyone"
    privacy_rr = bool(_row_get(row, "privacy_read_receipts", 1))
    last_seen = _row_get(row, "last_seen", 0) or 0
    online = hub.is_online(uid)

    if viewer_id is None:
        if privacy_ls != "everyone":
            online = False
            last_seen = 0
    elif viewer_id != uid:
        can_see = privacy_ls == "everyone"
        if privacy_ls == "close_friends" and conn is not None:
            can_see = _is_close_friend(conn, uid, viewer_id)
        if not can_see:
            online = False
            last_seen = 0

    data = {
        "id": uid,
        "username": row["username"],
        "display_name": row["display_name"],
        "bio": _row_get(row, "bio", "") or "",
        "avatar_url": _row_get(row, "avatar_url", "") or "",
        "is_verified": bool(_row_get(row, "is_verified", 0)),
        "theme_accent": _row_get(row, "theme_accent", "blue") or "blue",
        "last_seen": last_seen,
        "online": online,
    }
    if viewer_id is not None and viewer_id == uid:
        data["privacy_last_seen"] = privacy_ls
        data["privacy_read_receipts"] = privacy_rr
        data["privacy_messages"] = _row_get(row, "privacy_messages", "everyone") or "everyone"
        data["privacy_calls"] = _row_get(row, "privacy_calls", "everyone") or "everyone"
        data["privacy_groups"] = _row_get(row, "privacy_groups", "everyone") or "everyone"
        data["privacy_stories"] = _row_get(row, "privacy_stories", "everyone") or "everyone"
        data["privacy_typing"] = bool(_row_get(row, "privacy_typing", 1))
        data["first_name"] = _row_get(row, "first_name", "") or ""
        data["last_name"] = _row_get(row, "last_name", "") or ""
        data["phone"] = _row_get(row, "phone", "") or ""
        data["email"] = _row_get(row, "email", "") or ""
        data["is_dev"] = bool(_row_get(row, "is_dev", 0))
    return data


def _parse_device_name(ua: str) -> str:
    s = (ua or "").lower()
    if "edg/" in s:
        browser = "Edge"
    elif "opr/" in s or "opera" in s:
        browser = "Opera"
    elif "firefox/" in s:
        browser = "Firefox"
    elif "safari/" in s and "chrome/" not in s and "chromium/" not in s:
        browser = "Safari"
    elif "chrome/" in s or "chromium/" in s:
        browser = "Chrome"
    else:
        browser = "Браузер"

    if "iphone" in s:
        os_name = "iPhone"
    elif "ipad" in s:
        os_name = "iPad"
    elif "android" in s:
        os_name = "Android"
    elif "windows" in s:
        os_name = "Windows"
    elif "mac os" in s or "macintosh" in s:
        os_name = "macOS"
    elif "linux" in s:
        os_name = "Linux"
    else:
        os_name = "Устройство"
    return f"{browser} · {os_name}"


def _create_session(conn, user_id: int, request: Request) -> str:
    sid = secrets.token_hex(12)
    ua = (request.headers.get("user-agent") or "")[:240]
    ip = ""
    if request.headers.get("x-forwarded-for"):
        ip = request.headers["x-forwarded-for"].split(",")[0].strip()[:64]
    elif request.client and request.client.host:
        ip = request.client.host[:64]
    now = int(time.time())
    conn.execute(
        "INSERT INTO user_sessions(id, user_id, device_name, ip_address, user_agent, created_at, last_active_at, revoked) VALUES (?,?,?,?,?,?,?,0)",
        (sid, user_id, _parse_device_name(ua), ip, ua, now, now),
    )
    conn.commit()
    return sid


def _check_privacy_rule(conn, owner_row, viewer_id: int, field: str) -> bool:
    if not owner_row:
        return False
    owner_id = owner_row["id"]
    if owner_id == viewer_id:
        return True
    rule = _row_get(owner_row, field, "everyone") or "everyone"
    if rule == "everyone":
        return True
    if rule == "nobody":
        return False
    if rule == "close_friends":
        return _is_close_friend(conn, owner_id, viewer_id)
    if rule == "followers":
        row = conn.execute(
            "SELECT 1 FROM follows WHERE (follower_id=? AND following_id=?) OR (follower_id=? AND following_id=?) LIMIT 1",
            (viewer_id, owner_id, owner_id, viewer_id),
        ).fetchone()
        return row is not None
    return True


def _create_notification(
    conn,
    user_id: int,
    actor_id: int,
    kind: str,
    entity_id: int = 0,
    text: str = "",
) -> Optional[dict]:
    if not user_id or user_id == actor_id:
        return None
    now = int(time.time())
    cur = conn.cursor()
    if kind in {"like", "follow"}:
        dup = cur.execute(
            "SELECT 1 FROM notifications WHERE user_id=? AND actor_id=? AND kind=? AND entity_id=? AND is_read=0 LIMIT 1",
            (user_id, actor_id, kind, entity_id),
        ).fetchone()
        if dup:
            return None
    cur.execute(
        "INSERT INTO notifications(user_id, actor_id, kind, entity_id, text, is_read, created_at) VALUES (?,?,?,?,?,0,?)",
        (user_id, actor_id, kind, entity_id, text[:240], now),
    )
    nid = cur.lastrowid
    actor_row = conn.execute("SELECT * FROM users WHERE id=?", (actor_id,)).fetchone()
    return {
        "id": nid,
        "kind": kind,
        "entity_id": entity_id,
        "text": text[:240],
        "is_read": False,
        "created_at": now,
        "actor": _user_brief(actor_row, user_id, conn) if actor_row else None,
    }


def _authenticate_token(token: str) -> Optional[dict]:
    if not token:
        return None
    payload = verify_token(token)
    if not payload:
        return None
    sid = payload.get("sid")
    now = int(time.time())
    with db_conn() as conn:
        user = conn.execute("SELECT * FROM users WHERE id=?", (payload["uid"],)).fetchone()
        if not user:
            return None
        if payload.get("u") is not None and payload.get("u") != user["username"]:
            return None
        if int(payload.get("tv", 0)) != int(_row_get(user, "token_version", 0) or 0):
            return None
        if "iat" in payload and int(payload["iat"]) < int(user["created_at"]):
            return None
        if sid:
            srow = conn.execute(
                "SELECT revoked, last_active_at FROM user_sessions WHERE id=? AND user_id=?",
                (sid, user["id"]),
            ).fetchone()
            if not srow or int(srow["revoked"] or 0) == 1:
                return None
            if now - int(srow["last_active_at"] or 0) > 60:
                conn.execute("UPDATE user_sessions SET last_active_at=? WHERE id=?", (now, sid))
                conn.commit()
    res = dict(user)
    res["_sid"] = sid
    return res


def get_current_user(authorization: Optional[str] = Header(default=None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Требуется авторизация")
    token = authorization.split(" ", 1)[1].strip()
    user = _authenticate_token(token)
    if not user:
        raise HTTPException(status_code=401, detail="Недействительный токен или сессия завершена")
    return user


def _require_chat_member(conn, chat_id: int, user_id: int):
    mem = conn.execute(
        "SELECT * FROM chat_members WHERE chat_id=? AND user_id=?",
        (chat_id, user_id),
    ).fetchone()
    if not mem:
        raise HTTPException(status_code=403, detail="Нет доступа к этому чату")
    return mem


def _is_close_friend(conn, owner_id: int, viewer_id: int) -> bool:
    if owner_id == viewer_id:
        return True
    return (
        conn.execute(
            "SELECT 1 FROM close_friends WHERE user_id=? AND friend_id=?",
            (owner_id, viewer_id),
        ).fetchone()
        is not None
    )


def _process_uploaded_image(content: bytes, subdir: str) -> bytes:
    import io
    from PIL import Image, ImageOps

    Image.MAX_IMAGE_PIXELS = 16_000_000
    im = Image.open(io.BytesIO(content))
    im.verify()
    im = Image.open(io.BytesIO(content))
    im = ImageOps.exif_transpose(im)
    max_side = 512 if subdir == "avatars" else 1280
    if max(im.size) > max_side:
        im.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    im.convert("RGB").save(buf, format="JPEG", quality=82, optimize=True)
    return buf.getvalue()


def _remove_local_upload(url: str, conn: Optional[sqlite3.Connection] = None) -> None:
    if not url:
        return
    if url.startswith("secret://"):
        try:
            fname = url[len("secret://"):]
            secret_root = SECRET_MEDIA_DIR.resolve()
            target = (SECRET_MEDIA_DIR / fname).resolve()
            if target.is_relative_to(secret_root) and target.is_file():
                target.unlink(missing_ok=True)
        except Exception:
            pass
        return
    if not url.startswith("/uploads/") or url.startswith("/uploads/seed/"):
        return
    try:
        # Reference check: never unlink a media file still used by another message/post/story/avatar
        def _is_still_referenced(c: sqlite3.Connection) -> bool:
            if c.execute("SELECT 1 FROM messages WHERE is_deleted=0 AND media_url=? LIMIT 1", (url,)).fetchone():
                return True
            if c.execute(
                "SELECT 1 FROM posts WHERE media_url=? OR media_items LIKE ? ESCAPE '\\' LIMIT 1",
                (url, f"%{_escape_like(url)}%"),
            ).fetchone():
                return True
            if c.execute("SELECT 1 FROM stories WHERE media_url=? LIMIT 1", (url,)).fetchone():
                return True
            if c.execute("SELECT 1 FROM users WHERE avatar_url=? LIMIT 1", (url,)).fetchone():
                return True
            if c.execute("SELECT 1 FROM chats WHERE avatar_url=? LIMIT 1", (url,)).fetchone():
                return True
            return False

        if conn is not None:
            if _is_still_referenced(conn):
                return
        else:
            with db_conn() as check_conn:
                if _is_still_referenced(check_conn):
                    return

        rel = url[len("/uploads/"):]
        uploads_root = UPLOADS_DIR.resolve()
        target = (UPLOADS_DIR / rel).resolve()
        if target.is_relative_to(uploads_root) and target.is_file():
            target.unlink(missing_ok=True)
    except Exception:
        pass


def _close_friend_ids(conn, owner_id: int) -> List[int]:
    return [r["friend_id"] for r in conn.execute("SELECT friend_id FROM close_friends WHERE user_id=?", (owner_id,)).fetchall()]


def _has_valid_media_magic(content: bytes, ext: str, mtype: str) -> bool:
    if mtype == "image" and ext == ".gif":
        return content[:6] in {b"GIF87a", b"GIF89a"}
    if ext in {".mp4", ".mov", ".m4v", ".m4a"}:
        return len(content) >= 12 and (content[4:8] == b"ftyp" or b"moov" in content[:64] or b"mdat" in content[:64])
    if ext == ".webm":
        return content[:4] == b"\x1a\x45\xdf\xa3"
    if ext == ".ogg":
        return content[:4] == b"OggS"
    if ext == ".wav":
        return len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WAVE"
    if ext == ".mp3":
        return content[:3] == b"ID3" or (len(content) >= 2 and content[0] == 0xFF and (content[1] & 0xE0) == 0xE0)
    if ext == ".aac":
        return len(content) >= 2 and (content[0] == 0xFF and (content[1] & 0xF0) == 0xF0 or content[4:8] == b"ftyp")
    return True


def _verify_gif_pillow(content: bytes) -> None:
    import io
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = 16_000_000
    im = Image.open(io.BytesIO(content))
    im.verify()


async def _save_upload(
    upload: UploadFile,
    subdir: str,
    private_secret: bool = False,
    allowed_types: Optional[Set[str]] = None,
) -> tuple[str, str]:
    orig = upload.filename or "file"
    ext = Path(orig).suffix.lower()
    ctype = (upload.content_type or "").lower()

    if not ext:
        ext = (mimetypes.guess_extension(ctype) or "").lower()
    if ext == ".jpe":
        ext = ".jpg"

    if ext not in ALLOWED_ALL_EXTS:
        raise HTTPException(status_code=400, detail="Неподдерживаемый формат файла")

    max_bytes = 20 * 1024 * 1024
    chunks: List[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(65536)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(status_code=413, detail="Файл слишком большой (макс. 20 МБ)")
        chunks.append(chunk)
    content = b"".join(chunks)
    if total == 0:
        raise HTTPException(status_code=400, detail="Пустой файл")

    # Strip UTF-8 BOM + whitespace to prevent SVG/HTML/XML XSS disguised with media extensions
    head = content[:512].lstrip(b"\xef\xbb\xbf \t\r\n").lower()
    if (
        head.startswith(b"<svg")
        or head.startswith(b"<!doctype html")
        or head.startswith(b"<html")
        or head.startswith(b"<script")
        or head.startswith(b"<?xml")
    ):
        raise HTTPException(status_code=400, detail="Недопустимое содержимое файла")

    if ctype.startswith("audio/") or (ext in ALLOWED_AUDIO_EXTS and ext not in {".webm", ".mp4"}):
        mtype = "audio"
    elif ctype.startswith("video/") or ext in ALLOWED_VIDEO_EXTS:
        mtype = "video"
    else:
        mtype = "image"

    if allowed_types is not None and mtype not in allowed_types:
        raise HTTPException(status_code=400, detail="Недопустимый тип медиафайла для этого раздела")

    if mtype == "image" and ext in {".jpg", ".jpeg", ".png", ".webp"}:
        try:
            content = await asyncio.to_thread(_process_uploaded_image, content, subdir)
            ext = ".jpg"
        except Exception:
            raise HTTPException(status_code=400, detail="Повреждённое или недопустимое изображение")
    elif mtype == "image" and ext == ".gif":
        if not _has_valid_media_magic(content, ext, mtype):
            raise HTTPException(status_code=400, detail="Недопустимый GIF-файл")
        try:
            await asyncio.to_thread(_verify_gif_pillow, content)
        except Exception:
            raise HTTPException(status_code=400, detail="Повреждённый GIF-файл")
    else:
        if not _has_valid_media_magic(content, ext, mtype):
            raise HTTPException(status_code=400, detail="Повреждённый или подменённый медиафайл")

    safe_name = f"{int(time.time())}_{secrets.token_hex(6)}{ext}"
    if private_secret:
        SECRET_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
        dest = SECRET_MEDIA_DIR / safe_name
        await asyncio.to_thread(dest.write_bytes, content)
        return f"secret://{safe_name}", mtype

    target_dir = UPLOADS_DIR / subdir
    target_dir.mkdir(parents=True, exist_ok=True)
    dest = target_dir / safe_name
    await asyncio.to_thread(dest.write_bytes, content)
    if mtype in {"audio", "video"}:
        dest = await _transcode_for_safari(dest, mtype)
    return f"/uploads/{subdir}/{dest.name}", mtype


async def _transcode_for_safari(dest: Path, mtype: str) -> Path:
    if dest.suffix.lower() not in {".webm", ".ogg"}:
        return dest
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return dest
    if mtype == "audio":
        out = dest.with_suffix(".m4a")
        cmd = [ffmpeg, "-y", "-i", str(dest), "-vn", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", str(out)]
        timeout = 25
    elif mtype == "video":
        out = dest.with_suffix(".mp4")
        cmd = [
            ffmpeg, "-y", "-i", str(dest),
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "25", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", str(out),
        ]
        timeout = 45
    else:
        return dest
    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
        )
        await asyncio.wait_for(proc.wait(), timeout=timeout)
        if proc.returncode == 0 and out.exists() and out.stat().st_size > 0:
            try:
                dest.unlink(missing_ok=True)
            except Exception:
                pass
            return out
        try:
            out.unlink(missing_ok=True)
        except Exception:
            pass
    except Exception:
        try:
            out.unlink(missing_ok=True)
        except Exception:
            pass
    return dest


def _vapid_config() -> tuple[str, str, str]:
    pub = (os.environ.get("QUKI_VAPID_PUBLIC_KEY") or "").strip()
    priv = (os.environ.get("QUKI_VAPID_PRIVATE_KEY") or "").strip()
    subj = (os.environ.get("QUKI_VAPID_SUBJECT") or "mailto:noreply@quki.app").strip()
    return pub, priv, subj


def _send_push_sync(user_ids: List[int], title: str, body: str, url: str = "/", tag: str = "quki") -> None:
    pub, priv, subj = _vapid_config()
    if webpush is None or not pub or not priv or not user_ids:
        return
    placeholders = ",".join("?" for _ in user_ids)
    with db_conn() as conn:
        rows = conn.execute(
            f"SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id IN ({placeholders})",
            tuple(user_ids),
        ).fetchall()
    if not rows:
        return
    payload = json.dumps({"title": title[:80], "body": body[:160], "url": url, "tag": tag})
    dead_ids: List[int] = []
    for r in rows:
        try:
            webpush(
                subscription_info={
                    "endpoint": r["endpoint"],
                    "keys": {"p256dh": r["p256dh"], "auth": r["auth"]},
                },
                data=payload,
                vapid_private_key=priv,
                vapid_claims={"sub": subj},
                ttl=300,
            )
        except WebPushException as exc:
            resp_obj = getattr(exc, "response", None)
            if resp_obj is not None and getattr(resp_obj, "status_code", 0) in {404, 410}:
                dead_ids.append(r["id"])
        except Exception:
            pass
    if dead_ids:
        with db_conn() as conn:
            conn.executemany("DELETE FROM push_subscriptions WHERE id=?", [(i,) for i in dead_ids])
            conn.commit()


def _dispatch_web_push(user_ids: List[int], title: str, body: str, url: str = "/", tag: str = "quki") -> None:
    pub, priv, _ = _vapid_config()
    if webpush is None or not pub or not priv:
        return
    offline_ids = [u for u in set(user_ids) if not hub.user_sockets.get(u)]
    if not offline_ids:
        return
    try:
        asyncio.create_task(asyncio.to_thread(_send_push_sync, offline_ids, title, body, url, tag))
    except RuntimeError:
        pass


    return





def _enrich_post(conn, row, viewer_id: int) -> dict:
    pid = row["id"]
    author = conn.execute("SELECT * FROM users WHERE id=?", (row["user_id"],)).fetchone()
    likes_count = conn.execute("SELECT COUNT(*) FROM post_likes WHERE post_id=?", (pid,)).fetchone()[0]
    liked = conn.execute("SELECT 1 FROM post_likes WHERE post_id=? AND user_id=?", (pid, viewer_id)).fetchone() is not None
    bookmarked = conn.execute("SELECT 1 FROM post_bookmarks WHERE post_id=? AND user_id=?", (pid, viewer_id)).fetchone() is not None
    comments_count = conn.execute("SELECT COUNT(*) FROM post_comments WHERE post_id=?", (pid,)).fetchone()[0]
    following = conn.execute("SELECT 1 FROM follows WHERE follower_id=? AND following_id=?", (viewer_id, row["user_id"])).fetchone() is not None

    media_items = []
    try:
        raw_items = row["media_items"]
        if raw_items:
            parsed = json.loads(raw_items)
            if isinstance(parsed, list) and len(parsed) > 0:
                media_items = parsed
    except Exception:
        pass
    if not media_items:
        media_items = [{"url": row["media_url"], "type": row["media_type"] or "image"}]

    return {
        "id": pid,
        "user_id": row["user_id"],
        "author": _user_brief(author, viewer_id, conn) if author else None,
        "author_following": following,
        "media_url": row["media_url"],
        "media_type": row["media_type"] or "image",
        "media_items": media_items,
        "caption": row["caption"] or "",
        "location": row["location"] or "",
        "channel_id": row["channel_id"],
        "created_at": row["created_at"],
        "likes_count": likes_count,
        "liked": liked,
        "bookmarked": bookmarked,
        "comments_count": comments_count,
    }


def _enrich_message(conn, row, viewer_id: int) -> dict:
    mid = row["id"]
    sender = conn.execute("SELECT * FROM users WHERE id=?", (row["sender_id"],)).fetchone()

    rx_rows = conn.execute("SELECT emoji, user_id FROM message_reactions WHERE message_id=?", (mid,)).fetchall()
    rx_map: Dict[str, List[int]] = {}
    for r in rx_rows:
        rx_map.setdefault(r["emoji"], []).append(r["user_id"])
    reactions = [{"emoji": em, "count": len(uids), "me": viewer_id in uids} for em, uids in rx_map.items()]

    reply_to = None
    if row["reply_to_id"]:
        rrow = conn.execute(
            "SELECT m.id, m.text, m.kind, m.is_deleted, u.display_name FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.id=? AND m.chat_id=?",
            (row["reply_to_id"], row["chat_id"]),
        ).fetchone()
        if rrow:
            reply_to = {
                "id": rrow["id"],
                "text": "Сообщение удалено" if rrow["is_deleted"] else (
                    rrow["text"] or (
                        "Фото" if rrow["kind"] == "image" else
                        "Видео" if rrow["kind"] == "video" else
                        "Видеосообщение" if rrow["kind"] == "video_note" else
                        "Секретное фото" if rrow["kind"] == "secret_image" else
                        "Голосовое" if rrow["kind"] == "voice" else
                        "Публикация" if rrow["kind"] == "shared_post" else "Медиа"
                    )
                ),
                "sender_name": rrow["display_name"],
            }

    shared_post = None
    if row["shared_post_id"] and not row["is_deleted"]:
        prow = conn.execute("SELECT * FROM posts WHERE id=?", (row["shared_post_id"],)).fetchone()
        if prow:
            shared_post = _enrich_post(conn, prow, viewer_id)

    story_preview = None
    if row["story_id"] and not row["is_deleted"]:
        now_ts = int(time.time())
        srow = conn.execute(
            "SELECT s.id, s.user_id, s.media_url, s.media_type, s.caption, s.close_friends_only, s.expires_at, u.username, u.display_name, u.avatar_url FROM stories s JOIN users u ON u.id=s.user_id WHERE s.id=?",
            (row["story_id"],),
        ).fetchone()
        if srow and int(srow["expires_at"]) > now_ts and not _is_blocked(conn, srow["user_id"], viewer_id):
            can_view_story = (
                not bool(srow["close_friends_only"])
                or viewer_id == srow["user_id"]
                or _is_close_friend(conn, srow["user_id"], viewer_id)
            )
            if can_view_story:
                story_preview = {
                    "id": srow["id"],
                    "media_url": srow["media_url"],
                    "media_type": srow["media_type"],
                    "caption": srow["caption"],
                    "username": srow["username"],
                    "display_name": srow["display_name"],
                    "avatar_url": srow["avatar_url"],
                }

    other_read = conn.execute(
        """
        SELECT 1 FROM chat_members cm
        JOIN users u ON u.id = cm.user_id
        WHERE cm.chat_id=? AND cm.user_id!=? AND cm.last_read_msg_id>=?
          AND COALESCE(u.privacy_read_receipts, 1) = 1
        """,
        (row["chat_id"], row["sender_id"], mid),
    ).fetchone() is not None

    is_burned = bool(row["is_burned"])
    is_deleted = bool(row["is_deleted"])
    # Never leak secret_image media_url in regular message payload (served only via /burn!)
    if is_deleted or row["kind"] == "secret_image":
        media_url = ""
    else:
        media_url = row["media_url"] or ""

    return {
        "id": mid,
        "chat_id": row["chat_id"],
        "sender_id": row["sender_id"],
        "sender": _user_brief(sender, viewer_id, conn) if sender else None,
        "kind": "text" if is_deleted else row["kind"],
        "text": "" if is_deleted else (row["text"] or ""),
        "media_url": media_url,
        "reply_to": reply_to,
        "shared_post": shared_post,
        "story_preview": story_preview,
        "is_burned": is_burned,
        "is_deleted": is_deleted,
        "edited_at": row["edited_at"] or 0,
        "forwarded_from": "" if is_deleted else (row["forwarded_from"] or ""),
        "duration_sec": row["duration_sec"] or 0,
        "reactions": [] if is_deleted else reactions,
        "is_read": other_read,
        "created_at": row["created_at"],
    }


def _chat_member_ids(conn, chat_id: int) -> List[int]:
    return [r["user_id"] for r in conn.execute("SELECT user_id FROM chat_members WHERE chat_id=?", (chat_id,)).fetchall()]


def _enrich_chat(conn, chat_row, viewer_id: int) -> dict:
    cid = chat_row["id"]
    membership = conn.execute("SELECT * FROM chat_members WHERE chat_id=? AND user_id=?", (cid, viewer_id)).fetchone()
    last_read_id = membership["last_read_msg_id"] if membership else 0
    pinned = bool(membership["pinned"]) if membership else False
    muted = bool(_row_get(membership, "muted", 0)) if membership else False
    role = membership["role"] if membership else "member"

    members_rows = conn.execute(
        "SELECT u.*, cm.role FROM chat_members cm JOIN users u ON u.id=cm.user_id WHERE cm.chat_id=?",
        (cid,),
    ).fetchall()
    members = [_user_brief(m, viewer_id, conn) for m in members_rows]

    other_user = None
    title = chat_row["title"] or ""
    avatar_url = chat_row["avatar_url"] or ""
    online = False
    is_verified = False
    is_saved = chat_row["type"] == "dm" and len(members) == 1

    if chat_row["type"] == "dm":
        if is_saved:
            title = "Избранное"
            avatar_url = ""
            online = True
            other_user = None
        else:
            others = [m for m in members if m["id"] != viewer_id]
            other_user = others[0] if others else (members[0] if members else None)
            if other_user:
                title = other_user["display_name"]
                avatar_url = other_user["avatar_url"]
                online = other_user["online"]
                is_verified = other_user["is_verified"]

    last_msg_row = conn.execute(
        "SELECT * FROM messages WHERE chat_id=? AND is_deleted=0 ORDER BY id DESC LIMIT 1",
        (cid,),
    ).fetchone()
    last_message = _enrich_message(conn, last_msg_row, viewer_id) if last_msg_row else None

    pinned_message = None
    if chat_row["pinned_msg_id"]:
        prow = conn.execute(
            "SELECT * FROM messages WHERE id=? AND chat_id=? AND is_deleted=0",
            (chat_row["pinned_msg_id"], cid),
        ).fetchone()
        if prow:
            pinned_message = _enrich_message(conn, prow, viewer_id)

    unread_count = conn.execute(
        "SELECT COUNT(*) FROM messages WHERE chat_id=? AND id>? AND sender_id!=? AND is_deleted=0",
        (cid, last_read_id, viewer_id),
    ).fetchone()[0]

    return {
        "id": cid,
        "type": chat_row["type"],
        "title": title,
        "description": chat_row["description"] or "",
        "avatar_url": avatar_url,
        "theme": chat_row["theme"] or "obsidian",
        "pinned": pinned,
        "muted": muted,
        "is_saved": is_saved,
        "pinned_message": pinned_message,
        "linked_user_id": chat_row["linked_user_id"],
        "role": role,
        "online": online,
        "is_verified": is_verified,
        "other_user": other_user,
        "members_count": len(members),
        "members": members,
        "last_message": last_message,
        "unread_count": unread_count,
        "updated_at": chat_row["updated_at"],
    }


# -------------------- Auth Endpoints --------------------
def _issue_otp(conn, target: str, channel: str, purpose: str) -> dict:
    now = int(time.time())
    last = conn.execute(
        "SELECT created_at FROM verification_codes WHERE target=? AND channel=? AND purpose=? ORDER BY id DESC LIMIT 1",
        (target, channel, purpose),
    ).fetchone()
    if last and now - int(last["created_at"]) < 30:
        wait = 30 - (now - int(last["created_at"]))
        raise HTTPException(
            status_code=429,
            detail=f"Подождите {wait} сек. перед повторной отправкой кода",
        )
    hour_count = conn.execute(
        "SELECT COUNT(*) FROM verification_codes WHERE target=? AND channel=? AND created_at > ?",
        (target, channel, now - 3600),
    ).fetchone()[0]
    if hour_count >= 10:
        raise HTTPException(
            status_code=429,
            detail="Превышен лимит отправки кодов за час. Попробуйте позже",
        )
    conn.execute(
        "UPDATE verification_codes SET used=1 WHERE target=? AND channel=? AND purpose=? AND used=0",
        (target, channel, purpose),
    )
    code = generate_otp_code()
    code_hash = hash_otp(code, target, purpose)
    cur = conn.cursor()
    cur.execute(
        "INSERT INTO verification_codes(target, channel, purpose, code_hash, attempts, expires_at, used, created_at) VALUES (?,?,?,?,0,?,0,?)",
        (target, channel, purpose, code_hash, now + 600, now),
    )
    vc_id = cur.lastrowid
    conn.commit()
    mode, delivered = send_otp(channel, target, code, purpose)
    if not delivered and mode != "dev":
        conn.execute("DELETE FROM verification_codes WHERE id=?", (vc_id,))
        conn.commit()
        if mode == "unconfigured":
            raise HTTPException(
                status_code=503,
                detail="Отправка писем ещё не настроена. Задайте SMTP, Resend или Brevo в файле .env (см. .env.example)",
            )
        raise HTTPException(
            status_code=503,
            detail="Не удалось отправить письмо с кодом. Попробуйте позже или проверьте настройки почты",
        )
    res = {
        "sent": True,
        "channel": channel,
        "delivery_mode": mode,
        "masked_target": mask_phone(target) if channel == "phone" else mask_email(target),
        "expires_in": 600,
        "cooldown": 30,
        "dev_mode": not delivered,
    }
    if not delivered and mode == "dev" and is_dev_otp_enabled():
        res["dev_code"] = code
    return res


def _check_otp(conn, target: str, channel: str, purpose: str, code: str) -> None:
    clean_code = re.sub(r"\D", "", code or "")
    if len(clean_code) != 6:
        raise HTTPException(status_code=400, detail="Введите 6-значный код")
    now = int(time.time())
    row = conn.execute(
        "SELECT * FROM verification_codes WHERE target=? AND channel=? AND purpose=? AND used=0 ORDER BY id DESC LIMIT 1",
        (target, channel, purpose),
    ).fetchone()
    if not row or int(row["expires_at"]) < now:
        raise HTTPException(status_code=400, detail="Код истёк или не найден. Запросите новый")
    if int(row["attempts"]) >= 5:
        conn.execute("UPDATE verification_codes SET used=1 WHERE id=?", (row["id"],))
        conn.commit()
        raise HTTPException(status_code=429, detail="Слишком много неверных попыток. Запросите новый код")
    if not verify_otp(clean_code, target, purpose, row["code_hash"]):
        conn.execute("UPDATE verification_codes SET attempts=attempts+1 WHERE id=?", (row["id"],))
        conn.commit()
        left = max(0, 4 - int(row["attempts"]))
        raise HTTPException(status_code=400, detail=f"Неверный код (осталось попыток: {left})")
    conn.execute("UPDATE verification_codes SET used=1 WHERE id=?", (row["id"],))
    conn.commit()


class PhoneReq(BaseModel):
    phone: str


class EmailReq(BaseModel):
    email: str


class VerifyCodeReq(BaseModel):
    target: str
    code: str


class LoginStartReq(BaseModel):
    identifier: str


class LoginEmailReq(BaseModel):
    phone: str
    email: str
    channel: str = "email"


class LoginVerifyReq(BaseModel):
    phone: str
    email: str
    channel: str = "email"
    code: str


class LoginCompleteReq(BaseModel):
    login_proof: str
    password: str


class LoginReq(BaseModel):
    identifier: Optional[str] = None
    email: Optional[str] = None
    password: str


class DevLoginReq(BaseModel):
    email: str
    password: str


class ForgotSendReq(BaseModel):
    identifier: str


class ForgotVerifyReq(BaseModel):
    target: str
    channel: str = "email"
    code: str


class ForgotResetReq(BaseModel):
    reset_proof: str
    new_password: str


@app.get("/api/demo-accounts")
def get_demo_accounts():
    return {"accounts": []}


@app.get("/api/auth/check-username")
def check_username(request: Request, username: str = Query(default="")):
    _check_auth_rate(request, limit=60)
    clean = normalize_username(username)
    err = username_error(clean)
    if err:
        return {"username": clean, "valid": False, "available": False, "reason": err}
    with db_conn() as conn:
        taken = conn.execute(
            "SELECT 1 FROM users WHERE lower(username)=?", (clean,)
        ).fetchone() is not None
    return {
        "username": clean,
        "valid": True,
        "available": not taken,
        "reason": "Этот юзернейм уже занят" if taken else "Юзернейм свободен",
    }


@app.post("/api/auth/register/check-phone")
def register_check_phone(req: PhoneReq, request: Request):
    _check_auth_rate(request, limit=30)
    phone = normalize_phone(req.phone)
    if not is_valid_phone(phone):
        raise HTTPException(status_code=400, detail="Введите корректный номер телефона")
    with db_conn() as conn:
        if conn.execute("SELECT 1 FROM users WHERE phone=?", (phone,)).fetchone():
            raise HTTPException(status_code=409, detail="Этот номер уже зарегистрирован")
    return {"ok": True, "phone": phone}


@app.post("/api/auth/register/check-email")
def register_check_email(req: EmailReq, request: Request):
    _check_auth_rate(request, limit=30)
    email = normalize_email(req.email)
    if not is_valid_email(email):
        raise HTTPException(status_code=400, detail="Введите корректную почту")
    with db_conn() as conn:
        if conn.execute("SELECT 1 FROM users WHERE lower(email)=?", (email,)).fetchone():
            raise HTTPException(status_code=409, detail="Эта почта уже зарегистрирована")
    return {"ok": True, "email": email}


@app.post("/api/auth/register/send-phone-code")
def register_send_phone_code(req: PhoneReq, request: Request):
    _check_auth_rate(request, limit=20)
    phone = normalize_phone(req.phone)
    if not is_valid_phone(phone):
        raise HTTPException(status_code=400, detail="Введите корректный номер телефона")
    with db_conn() as conn:
        if conn.execute("SELECT 1 FROM users WHERE phone=?", (phone,)).fetchone():
            raise HTTPException(status_code=409, detail="Этот номер уже зарегистрирован")
        return _issue_otp(conn, phone, "phone", "register")


@app.post("/api/auth/register/verify-phone-code")
def register_verify_phone_code(req: VerifyCodeReq, request: Request):
    _check_auth_rate(request, limit=25)
    phone = normalize_phone(req.target)
    if not is_valid_phone(phone):
        raise HTTPException(status_code=400, detail="Некорректный номер телефона")
    with db_conn() as conn:
        _check_otp(conn, phone, "phone", "register", req.code)
    return {
        "verified": True,
        "phone": phone,
        "phone_proof": create_action_token("reg_phone", {"phone": phone}, 1800),
    }


@app.post("/api/auth/register/send-email-code")
def register_send_email_code(req: EmailReq, request: Request):
    _check_auth_rate(request, limit=20)
    email = normalize_email(req.email)
    if not is_valid_email(email):
        raise HTTPException(status_code=400, detail="Введите корректную почту")
    with db_conn() as conn:
        if conn.execute("SELECT 1 FROM users WHERE lower(email)=?", (email,)).fetchone():
            raise HTTPException(status_code=409, detail="Эта почта уже зарегистрирована")
        return _issue_otp(conn, email, "email", "register")


@app.post("/api/auth/register/verify-email-code")
def register_verify_email_code(req: VerifyCodeReq, request: Request):
    _check_auth_rate(request, limit=25)
    email = normalize_email(req.target)
    if not is_valid_email(email):
        raise HTTPException(status_code=400, detail="Некорректная почта")
    with db_conn() as conn:
        _check_otp(conn, email, "email", "register", req.code)
    return {
        "verified": True,
        "email": email,
        "email_proof": create_action_token("reg_email", {"email": email}, 1800),
    }


@app.post("/api/auth/register")
async def register(
    request: Request,
    response: Response,
    phone: str = Form(default=""),
    email: str = Form(...),
    phone_proof: str = Form(default=""),
    email_proof: str = Form(...),
    password: str = Form(...),
    first_name: str = Form(...),
    last_name: str = Form(default=""),
    username: str = Form(...),
    bio: str = Form(default=""),
    avatar: Optional[UploadFile] = File(default=None),
):
    _check_auth_rate(request, limit=20)
    norm_phone = normalize_phone(phone) if phone.strip() else ""
    norm_email = normalize_email(email)
    norm_username = normalize_username(username)

    if norm_phone and not is_valid_phone(norm_phone):
        raise HTTPException(status_code=400, detail="Введите корректный номер телефона")

    phone_verified = 0
    if phone_proof.strip():
        phone_tok = verify_action_token(phone_proof, "reg_phone")
        if phone_tok and phone_tok.get("phone") == norm_phone:
            phone_verified = 1

    email_tok = verify_action_token(email_proof, "reg_email")
    if not email_tok or email_tok.get("email") != norm_email:
        raise HTTPException(status_code=400, detail="Подтвердите почту заново")

    if len(password) < 6 or len(password) > 128 or not password.strip():
        raise HTTPException(status_code=400, detail="Пароль: от 6 до 128 символов (не из одних пробелов)")

    u_err = username_error(norm_username)
    if u_err:
        raise HTTPException(status_code=400, detail=u_err)

    fn = first_name.strip()[:40]
    ln = last_name.strip()[:40]
    if not fn:
        raise HTTPException(status_code=400, detail="Введите имя")
    display_name = f"{fn} {ln}".strip()[:50]
    clean_bio = bio.strip()[:240]

    # Check uniqueness BEFORE writing any avatar files to disk (prevents orphan files on 409)
    with db_conn() as conn:
        if norm_phone and conn.execute("SELECT 1 FROM users WHERE phone=?", (norm_phone,)).fetchone():
            raise HTTPException(status_code=409, detail="Этот номер уже зарегистрирован")
        if conn.execute("SELECT 1 FROM users WHERE lower(email)=?", (norm_email,)).fetchone():
            raise HTTPException(status_code=409, detail="Эта почта уже зарегистрирована")
        if conn.execute("SELECT 1 FROM users WHERE lower(username)=?", (norm_username,)).fetchone():
            raise HTTPException(status_code=409, detail="Этот юзернейм уже занят")

    avatar_url = ""
    if avatar and avatar.filename:
        avatar_url, _ = await _save_upload(avatar, "avatars", allowed_types={"image"})
    else:
        avatar_url = await asyncio.to_thread(generate_initials_avatar, fn, ln, norm_username, UPLOADS_DIR)

    pw_hash = await asyncio.to_thread(hash_password, password)

    try:
        with db_conn() as conn:
            _consume_action_jti(conn, email_tok)
            if norm_phone and conn.execute("SELECT 1 FROM users WHERE phone=?", (norm_phone,)).fetchone():
                raise HTTPException(status_code=409, detail="Этот номер уже зарегистрирован")
            if conn.execute("SELECT 1 FROM users WHERE lower(email)=?", (norm_email,)).fetchone():
                raise HTTPException(status_code=409, detail="Эта почта уже зарегистрирована")
            if conn.execute("SELECT 1 FROM users WHERE lower(username)=?", (norm_username,)).fetchone():
                raise HTTPException(status_code=409, detail="Этот юзернейм уже занят")

            now = int(time.time())
            cur = conn.cursor()
            cur.execute(
                """
                INSERT INTO users(
                    username, display_name, first_name, last_name,
                    phone, email, phone_verified, email_verified, is_dev, token_version,
                    password_hash, bio, avatar_url, is_verified, theme_accent, last_seen, created_at
                ) VALUES (?,?,?,?,?,?,?,1,0,0,?,?,?,0,'blue',?,?)
                """,
                (
                    norm_username,
                    display_name,
                    fn,
                    ln,
                    norm_phone,
                    norm_email,
                    phone_verified,
                    pw_hash,
                    clean_bio,
                    avatar_url,
                    now,
                    now,
                ),
            )
            uid = cur.lastrowid

            for crow in cur.execute("SELECT id FROM chats WHERE type='channel' AND title='Quki Updates'").fetchall():
                max_mid = cur.execute("SELECT COALESCE(MAX(id), 0) FROM messages WHERE chat_id=?", (crow["id"],)).fetchone()[0]
                cur.execute(
                    "INSERT OR IGNORE INTO chat_members(chat_id, user_id, role, last_read_msg_id, joined_at) VALUES (?,?,'member',?,?)",
                    (crow["id"], uid, max_mid, now),
                )

            conn.commit()
            sid = _create_session(conn, uid, request)
            user = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            token = create_token(uid, norm_username, 0, session_id=sid)
            _set_media_auth_cookie(response, request, token)
            return {"token": token, "user": _user_brief(user, uid, conn)}
    except HTTPException:
        _remove_local_upload(avatar_url)
        raise
    except sqlite3.IntegrityError:
        _remove_local_upload(avatar_url)
        raise HTTPException(status_code=409, detail="Пользователь с такими данными уже существует")


@app.post("/api/auth/login/start")
def login_start(req: LoginStartReq, request: Request):
    _check_auth_rate(request, limit=30)
    raw = (req.identifier or "").strip()
    if not raw:
        raise HTTPException(status_code=400, detail="Введите телефон, почту или @username")
    return {"mode": "password", "identifier": raw}


@app.post("/api/auth/login/email")
def login_email_step(req: LoginEmailReq, request: Request):
    _check_auth_rate(request, limit=20)
    phone = normalize_phone(req.phone)
    email = normalize_email(req.email)
    if not is_valid_phone(phone):
        raise HTTPException(status_code=400, detail="Некорректный номер телефона")
    if not is_valid_email(email):
        raise HTTPException(status_code=400, detail="Введите корректную почту")
    with db_conn() as conn:
        user = conn.execute(
            "SELECT * FROM users WHERE phone=? AND lower(email)=?",
            (phone, email),
        ).fetchone()
        if not user:
            raise HTTPException(status_code=401, detail="Номер телефона и почта не совпадают")
        return _issue_otp(conn, user["email"], "email", "login")


@app.post("/api/auth/login/verify-code")
def login_verify_code(req: LoginVerifyReq, request: Request):
    _check_auth_rate(request, limit=25)
    phone = normalize_phone(req.phone)
    email = normalize_email(req.email)
    with db_conn() as conn:
        user = conn.execute(
            "SELECT * FROM users WHERE phone=? AND lower(email)=?",
            (phone, email),
        ).fetchone()
        if not user:
            raise HTTPException(status_code=401, detail="Сессия входа недействительна")
        _check_otp(conn, user["email"], "email", "login", req.code)
        return {
            "verified": True,
            "login_proof": create_action_token("login_2fa", {"uid": user["id"]}, 900),
        }


@app.post("/api/auth/login/complete")
def login_complete(req: LoginCompleteReq, request: Request, response: Response):
    _check_auth_rate(request, limit=20)
    tok = verify_action_token(req.login_proof, "login_2fa")
    if not tok:
        raise HTTPException(status_code=400, detail="Время подтверждения истекло. Войдите заново")
    with db_conn() as conn:
        user = conn.execute("SELECT * FROM users WHERE id=?", (tok["uid"],)).fetchone()
        if not user or not verify_password(req.password, user["password_hash"]):
            raise HTTPException(status_code=401, detail="Неверный пароль")
        sid = _create_session(conn, user["id"], request)
        token = create_token(user["id"], user["username"], int(_row_get(user, "token_version", 0) or 0), session_id=sid)
        _set_media_auth_cookie(response, request, token)
        return {"token": token, "user": _user_brief(user, user["id"], conn)}


@app.post("/api/auth/login")
async def login_password(req: LoginReq, request: Request, response: Response):
    """Unified password login (accepts phone, email, @username, or dev account 123456)."""
    _check_auth_rate(request, limit=20)
    raw = (req.identifier or req.email or "").strip()
    if not raw or not req.password:
        raise HTTPException(status_code=400, detail="Введите логин и пароль")
    low = raw.lower()

    with db_conn() as conn:
        # 1. Dev shortcut account (123456)
        user = conn.execute("SELECT * FROM users WHERE is_dev=1 AND lower(email)=?", (low,)).fetchone()
        # 2. Email
        if not user and "@" in raw and not raw.startswith("@"):
            user = conn.execute("SELECT * FROM users WHERE lower(email)=?", (normalize_email(raw),)).fetchone()
        # 3. Username
        if not user:
            uname = normalize_username(raw)
            if uname:
                user = conn.execute("SELECT * FROM users WHERE lower(username)=?", (uname,)).fetchone()
        # 4. Phone
        if not user:
            phone = normalize_phone(raw)
            if is_valid_phone(phone):
                user = conn.execute("SELECT * FROM users WHERE phone=?", (phone,)).fetchone()

    if not user:
        await asyncio.to_thread(dummy_verify_password, req.password)
        raise HTTPException(status_code=401, detail="Неверный логин или пароль")
    ok = await asyncio.to_thread(verify_password, req.password, user["password_hash"])
    if not ok:
        raise HTTPException(status_code=401, detail="Неверный логин или пароль")
    tv = int(_row_get(user, "token_version", 0) or 0)
    with db_conn() as conn:
        sid = _create_session(conn, user["id"], request)
        token = create_token(user["id"], user["username"], tv, session_id=sid)
        _set_media_auth_cookie(response, request, token)
        return {"token": token, "user": _user_brief(user, user["id"], conn)}


class LogoutAllReq(BaseModel):
    keep_current: bool = True


@app.post("/api/auth/logout-all")
async def logout_all_sessions(
    request: Request,
    req: Optional[LogoutAllReq] = None,
    user=Depends(get_current_user),
):
    keep_current = True if req is None else bool(req.keep_current)
    with db_conn() as conn:
        row = conn.execute(
            "SELECT username, token_version FROM users WHERE id=?",
            (user["id"],),
        ).fetchone()
        new_tv = int(_row_get(row, "token_version", 0) or 0) + 1
        conn.execute("UPDATE users SET token_version=? WHERE id=?", (new_tv, user["id"]))
        conn.execute("UPDATE user_sessions SET revoked=1 WHERE user_id=?", (user["id"],))
        conn.commit()
        new_token = None
        if keep_current and row:
            new_sid = _create_session(conn, user["id"], request)
            new_token = create_token(user["id"], row["username"], new_tv, session_id=new_sid)
    await hub.disconnect_user(user["id"])
    return {"ok": True, "token": new_token}


@app.get("/api/auth/sessions")
def list_sessions(request: Request, user=Depends(get_current_user)):
    current_sid = user.get("_sid")
    with db_conn() as conn:
        rows = conn.execute(
            "SELECT id, device_name, ip_address, created_at, last_active_at FROM user_sessions WHERE user_id=? AND revoked=0 ORDER BY last_active_at DESC",
            (user["id"],),
        ).fetchall()
    sessions = [
        {
            "id": r["id"],
            "device_name": r["device_name"] or "Браузер",
            "ip_address": r["ip_address"] or "",
            "created_at": r["created_at"],
            "last_active_at": r["last_active_at"],
            "is_current": bool(current_sid and r["id"] == current_sid),
        }
        for r in rows
    ]
    if not any(s["is_current"] for s in sessions):
        ua = request.headers.get("user-agent") or ""
        now = int(time.time())
        sessions.insert(
            0,
            {
                "id": "current",
                "device_name": _parse_device_name(ua),
                "ip_address": (request.client.host if request.client else "") or "",
                "created_at": now,
                "last_active_at": now,
                "is_current": True,
            },
        )
    return {"sessions": sessions}


@app.delete("/api/auth/sessions/{session_id}")
async def revoke_session(session_id: str, user=Depends(get_current_user)):
    if session_id == "current":
        raise HTTPException(status_code=400, detail="Используйте кнопку выхода для текущего сеанса")
    with db_conn() as conn:
        row = conn.execute(
            "SELECT id FROM user_sessions WHERE id=? AND user_id=? AND revoked=0",
            (session_id, user["id"]),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Сеанс не найден")
        conn.execute("UPDATE user_sessions SET revoked=1 WHERE id=?", (session_id,))
        conn.commit()
    await hub.disconnect_session(user["id"], session_id)
    return {"ok": True, "is_current": bool(user.get("_sid") == session_id)}


@app.post("/api/auth/logout")
async def logout_current(user=Depends(get_current_user)):
    sid = user.get("_sid")
    if sid:
        with db_conn() as conn:
            conn.execute("UPDATE user_sessions SET revoked=1 WHERE id=? AND user_id=?", (sid, user["id"]))
            conn.commit()
        await hub.disconnect_session(user["id"], sid)
    return {"ok": True}


@app.post("/api/auth/ws-ticket")
def issue_ws_ticket(user=Depends(get_current_user)):
    ticket = create_action_token(
        "ws_ticket",
        {
            "uid": user["id"],
            "u": user["username"],
            "tv": int(_row_get(user, "token_version", 0) or 0),
            "sid": user.get("_sid"),
        },
        45,
    )
    return {"ticket": ticket}


@app.post("/api/auth/forgot/send-code")
def forgot_send_code(req: ForgotSendReq, request: Request):
    _check_auth_rate(request, limit=15)
    raw = (req.identifier or "").strip()
    if not raw:
        raise HTTPException(status_code=400, detail="Введите почту, телефон или @username")

    with db_conn() as conn:
        user = None
        if "@" in raw and not raw.startswith("@"):
            email = normalize_email(raw)
            if not is_valid_email(email):
                raise HTTPException(status_code=400, detail="Введите корректную почту")
            user = conn.execute("SELECT * FROM users WHERE lower(email)=? AND is_dev=0", (email,)).fetchone()
        else:
            phone = normalize_phone(raw)
            if is_valid_phone(phone):
                user = conn.execute("SELECT * FROM users WHERE phone=? AND is_dev=0", (phone,)).fetchone()
            if not user:
                uname = normalize_username(raw)
                if uname:
                    user = conn.execute("SELECT * FROM users WHERE lower(username)=? AND is_dev=0", (uname,)).fetchone()

        if not user:
            raise HTTPException(status_code=404, detail="Аккаунт с такими данными не найден")
        user_email = (user["email"] or "").strip().lower()
        if not is_valid_email(user_email):
            raise HTTPException(status_code=400, detail="У этого аккаунта не привязана почта для восстановления")

        res = _issue_otp(conn, user_email, "email", "reset")
        res["target"] = create_action_token("pwd_reset_target", {"email": user_email}, 900)
        return res


@app.post("/api/auth/forgot/verify-code")
def forgot_verify_code(req: ForgotVerifyReq, request: Request):
    _check_auth_rate(request, limit=25)
    tok_target = verify_action_token(req.target, "pwd_reset_target")
    if tok_target and tok_target.get("email"):
        target = normalize_email(tok_target["email"])
    else:
        target = normalize_email(req.target)
    if not is_valid_email(target):
        raise HTTPException(status_code=400, detail="Некорректная почта")
    with db_conn() as conn:
        user = conn.execute("SELECT id FROM users WHERE lower(email)=? AND is_dev=0", (target,)).fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="Аккаунт не найден")
        _check_otp(conn, target, "email", "reset", req.code)
        return {
            "verified": True,
            "reset_proof": create_action_token("pwd_reset", {"uid": user["id"]}, 900),
        }


@app.post("/api/auth/forgot/reset")
async def forgot_reset_password(req: ForgotResetReq, request: Request, response: Response):
    _check_auth_rate(request, limit=15)
    if len(req.new_password) < 6 or len(req.new_password) > 128 or not req.new_password.strip():
        raise HTTPException(status_code=400, detail="Пароль: от 6 до 128 символов (не из одних пробелов)")
    tok = verify_action_token(req.reset_proof, "pwd_reset")
    if not tok:
        raise HTTPException(status_code=400, detail="Время сброса пароля истекло. Начните заново")
    pw_hash = await asyncio.to_thread(hash_password, req.new_password)
    with db_conn() as conn:
        _consume_action_jti(conn, tok)
        user = conn.execute("SELECT * FROM users WHERE id=?", (tok["uid"],)).fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="Пользователь не найден")
        new_tv = int(_row_get(user, "token_version", 0) or 0) + 1
        conn.execute(
            "UPDATE users SET password_hash=?, token_version=? WHERE id=?",
            (pw_hash, new_tv, user["id"]),
        )
        conn.execute("UPDATE user_sessions SET revoked=1 WHERE user_id=?", (user["id"],))
        new_sid = _create_session(conn, user["id"], request)
        conn.commit()
        updated = conn.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
        token = create_token(updated["id"], updated["username"], new_tv, session_id=new_sid)
        user_data = _user_brief(updated, updated["id"], conn)
    await hub.disconnect_user(user["id"])
    _set_media_auth_cookie(response, request, token)
    return {"token": token, "user": user_data}


@app.get("/api/auth/me")
def get_me(user=Depends(get_current_user)):
    with db_conn() as conn:
        row = conn.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
        return {"user": _user_brief(row, user["id"], conn)}


# -------------------- Users, Profiles & Close Friends --------------------
@app.get("/api/users")
def list_users(q: str = Query(default=""), user=Depends(get_current_user)):
    with db_conn() as conn:
        q_clean = _escape_like(q.strip().casefold())
        like = f"%{q_clean}%"
        rows = conn.execute(
            "SELECT * FROM users WHERE u_lower(username) LIKE ? ESCAPE '\\' OR u_lower(display_name) LIKE ? ESCAPE '\\' ORDER BY is_verified DESC, id ASC LIMIT 50",
            (like, like),
        ).fetchall()
        res = []
        for r in rows:
            info = _user_brief(r, user["id"], conn)
            info["following"] = conn.execute(
                "SELECT 1 FROM follows WHERE follower_id=? AND following_id=?", (user["id"], r["id"])
            ).fetchone() is not None
            info["followers_count"] = conn.execute(
                "SELECT COUNT(*) FROM follows WHERE following_id=?", (r["id"],)
            ).fetchone()[0]
            info["is_close_friend"] = conn.execute(
                "SELECT 1 FROM close_friends WHERE user_id=? AND friend_id=?", (user["id"], r["id"])
            ).fetchone() is not None
            res.append(info)
        return {"users": res}


@app.get("/api/close-friends")
def get_close_friends(user=Depends(get_current_user)):
    with db_conn() as conn:
        rows = conn.execute(
            "SELECT u.* FROM close_friends cf JOIN users u ON u.id=cf.friend_id WHERE cf.user_id=? ORDER BY cf.created_at DESC",
            (user["id"],),
        ).fetchall()
        return {"close_friends": [_user_brief(r, user["id"], conn) for r in rows]}


@app.post("/api/close-friends/{friend_id}")
def toggle_close_friend(friend_id: int, user=Depends(get_current_user)):
    _assert_db_id(friend_id, detail="Пользователь не найден")
    if friend_id == user["id"]:
        raise HTTPException(status_code=400, detail="Нельзя добавить себя")
    with db_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        if not conn.execute("SELECT 1 FROM users WHERE id=?", (friend_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Пользователь не найден")
        cur = conn.execute(
            "DELETE FROM close_friends WHERE user_id=? AND friend_id=?",
            (user["id"], friend_id),
        )
        if cur.rowcount > 0:
            is_cf = False
        else:
            conn.execute(
                "INSERT OR IGNORE INTO close_friends(user_id, friend_id, created_at) VALUES (?,?,?)",
                (user["id"], friend_id, int(time.time())),
            )
            is_cf = True
        conn.commit()
        return {"is_close_friend": is_cf}


@app.get("/api/users/{username}")
def get_profile(username: str, user=Depends(get_current_user)):
    with db_conn() as conn:
        target = conn.execute("SELECT * FROM users WHERE lower(username)=?", (username.lower().lstrip("@"),)).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="Профиль не найден")
        tid = target["id"]
        profile = _user_brief(target, user["id"], conn)
        profile["followers_count"] = conn.execute("SELECT COUNT(*) FROM follows WHERE following_id=?", (tid,)).fetchone()[0]
        profile["following_count"] = conn.execute("SELECT COUNT(*) FROM follows WHERE follower_id=?", (tid,)).fetchone()[0]
        profile["posts_count"] = conn.execute("SELECT COUNT(*) FROM posts WHERE user_id=?", (tid,)).fetchone()[0]
        profile["is_me"] = tid == user["id"]
        profile["following"] = conn.execute(
            "SELECT 1 FROM follows WHERE follower_id=? AND following_id=?", (user["id"], tid)
        ).fetchone() is not None
        profile["is_close_friend"] = conn.execute(
            "SELECT 1 FROM close_friends WHERE user_id=? AND friend_id=?", (user["id"], tid)
        ).fetchone() is not None
        profile["is_blocked"] = conn.execute(
            "SELECT 1 FROM blocked_users WHERE user_id=? AND blocked_id=?", (user["id"], tid)
        ).fetchone() is not None

        posts_rows = conn.execute("SELECT * FROM posts WHERE user_id=? ORDER BY created_at DESC, id DESC", (tid,)).fetchall()
        posts = [_enrich_post(conn, p, user["id"]) for p in posts_rows]

        saved = []
        if tid == user["id"]:
            saved_rows = conn.execute(
                "SELECT p.* FROM post_bookmarks b JOIN posts p ON p.id=b.post_id WHERE b.user_id=? ORDER BY b.created_at DESC, p.id DESC",
                (tid,),
            ).fetchall()
            saved = [_enrich_post(conn, p, user["id"]) for p in saved_rows]

        linked_channel = None
        ch_row = conn.execute(
            "SELECT * FROM chats WHERE type='channel' AND linked_user_id=? ORDER BY id ASC LIMIT 1",
            (tid,),
        ).fetchone()
        if ch_row:
            ch_msgs = conn.execute(
                "SELECT * FROM messages WHERE chat_id=? AND is_deleted=0 ORDER BY id DESC LIMIT 20",
                (ch_row["id"],),
            ).fetchall()
            linked_channel = {
                "id": ch_row["id"],
                "title": ch_row["title"],
                "description": ch_row["description"] or "",
                "members_count": conn.execute("SELECT COUNT(*) FROM chat_members WHERE chat_id=?", (ch_row["id"],)).fetchone()[0],
                "is_member": conn.execute(
                    "SELECT 1 FROM chat_members WHERE chat_id=? AND user_id=?", (ch_row["id"], user["id"])
                ).fetchone() is not None,
                "messages": [_enrich_message(conn, m, user["id"]) for m in ch_msgs],
            }

        return {"profile": profile, "posts": posts, "saved": saved, "linked_channel": linked_channel}


@app.get("/api/users/{username}/followers")
def list_followers(username: str, user=Depends(get_current_user)):
    with db_conn() as conn:
        target = conn.execute("SELECT id FROM users WHERE lower(username)=?", (username.lower().lstrip("@"),)).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="Профиль не найден")
        rows = conn.execute(
            "SELECT u.* FROM follows f JOIN users u ON u.id=f.follower_id WHERE f.following_id=? ORDER BY f.created_at DESC",
            (target["id"],),
        ).fetchall()
        my_following = {
            r["following_id"]
            for r in conn.execute("SELECT following_id FROM follows WHERE follower_id=?", (user["id"],)).fetchall()
        }
        users = []
        for r in rows:
            item = _user_brief(r, user["id"], conn)
            item["following"] = r["id"] in my_following
            item["is_me"] = r["id"] == user["id"]
            users.append(item)
        return {"users": users}


@app.get("/api/users/{username}/following")
def list_following(username: str, user=Depends(get_current_user)):
    with db_conn() as conn:
        target = conn.execute("SELECT id FROM users WHERE lower(username)=?", (username.lower().lstrip("@"),)).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="Профиль не найден")
        rows = conn.execute(
            "SELECT u.* FROM follows f JOIN users u ON u.id=f.following_id WHERE f.follower_id=? ORDER BY f.created_at DESC",
            (target["id"],),
        ).fetchall()
        my_following = {
            r["following_id"]
            for r in conn.execute("SELECT following_id FROM follows WHERE follower_id=?", (user["id"],)).fetchall()
        }
        users = []
        for r in rows:
            item = _user_brief(r, user["id"], conn)
            item["following"] = r["id"] in my_following
            item["is_me"] = r["id"] == user["id"]
            users.append(item)
        return {"users": users}


@app.patch("/api/users/me")
async def update_profile(
    username: Optional[str] = Form(default=None),
    display_name: Optional[str] = Form(default=None),
    bio: Optional[str] = Form(default=None),
    phone: Optional[str] = Form(default=None),
    email: Optional[str] = Form(default=None),
    theme_accent: Optional[str] = Form(default=None),
    privacy_last_seen: Optional[str] = Form(default=None),
    privacy_read_receipts: Optional[str] = Form(default=None),
    privacy_messages: Optional[str] = Form(default=None),
    privacy_calls: Optional[str] = Form(default=None),
    privacy_groups: Optional[str] = Form(default=None),
    privacy_stories: Optional[str] = Form(default=None),
    privacy_typing: Optional[str] = Form(default=None),
    current_password: Optional[str] = Form(default=None),
    avatar: Optional[UploadFile] = File(default=None),
    user=Depends(get_current_user),
):
    if display_name is not None:
        if not display_name.strip():
            raise HTTPException(status_code=400, detail="Имя не может быть пустым")
        dn = display_name.strip()[:50]
    else:
        dn = user["display_name"]
    new_bio = bio.strip()[:240] if bio is not None else (user["bio"] or "")
    accent = (
        theme_accent
        if theme_accent in {"blue", "violet", "pink", "cyan", "emerald", "orange"}
        else (user["theme_accent"] or "blue")
    )
    new_username = user["username"]
    if username is not None and username.strip():
        candidate = normalize_username(username)
        if candidate != user["username"].lower():
            u_err = username_error(candidate)
            if u_err:
                raise HTTPException(status_code=400, detail=u_err)
            new_username = candidate

    new_phone = _row_get(user, "phone", "") or ""
    if phone is not None:
        p_raw = phone.strip()
        if p_raw:
            p_norm = normalize_phone(p_raw)
            if not is_valid_phone(p_norm):
                raise HTTPException(status_code=400, detail="Введите корректный номер телефона")
            new_phone = p_norm
        else:
            new_phone = ""

    new_email = _row_get(user, "email", "") or ""
    if email is not None:
        e_raw = email.strip()
        if not e_raw:
            new_email = ""
        elif bool(_row_get(user, "is_dev", 0)) and e_raw == new_email:
            pass
        else:
            e_norm = normalize_email(e_raw)
            if not is_valid_email(e_norm):
                raise HTTPException(status_code=400, detail="Введите корректный email")
            new_email = e_norm

    valid_rules = {"everyone", "followers", "close_friends", "nobody"}
    ls = (
        privacy_last_seen
        if privacy_last_seen in {"everyone", "close_friends", "nobody"}
        else (_row_get(user, "privacy_last_seen", "everyone") or "everyone")
    )
    rr = int(_row_get(user, "privacy_read_receipts", 1))
    if privacy_read_receipts is not None:
        rr = 1 if privacy_read_receipts.lower() in {"1", "true", "yes"} else 0

    p_msg = privacy_messages if privacy_messages in valid_rules else (_row_get(user, "privacy_messages", "everyone") or "everyone")
    p_call = privacy_calls if privacy_calls in valid_rules else (_row_get(user, "privacy_calls", "everyone") or "everyone")
    p_grp = privacy_groups if privacy_groups in valid_rules else (_row_get(user, "privacy_groups", "everyone") or "everyone")
    p_sto = privacy_stories if privacy_stories in {"everyone", "followers", "close_friends"} else (_row_get(user, "privacy_stories", "everyone") or "everyone")
    p_typ = int(_row_get(user, "privacy_typing", 1))
    if privacy_typing is not None:
        p_typ = 1 if privacy_typing.lower() in {"1", "true", "yes"} else 0

    email_changed = new_email.lower() != (_row_get(user, "email", "") or "").lower()
    phone_changed = new_phone != (_row_get(user, "phone", "") or "")
    if email_changed or phone_changed:
        if not current_password:
            raise HTTPException(status_code=400, detail="Для смены email или телефона введите текущий пароль")
        pw_ok = await asyncio.to_thread(verify_password, current_password, user["password_hash"])
        if not pw_ok:
            raise HTTPException(status_code=400, detail="Неверный текущий пароль")

    with db_conn() as conn:
        if new_username.lower() != user["username"].lower():
            taken = conn.execute(
                "SELECT 1 FROM users WHERE lower(username)=? AND id!=?",
                (new_username.lower(), user["id"]),
            ).fetchone()
            if taken:
                raise HTTPException(status_code=409, detail="Этот @username уже занят")
        if new_phone and new_phone != (_row_get(user, "phone", "") or ""):
            if conn.execute("SELECT 1 FROM users WHERE phone=? AND id!=?", (new_phone, user["id"])).fetchone():
                raise HTTPException(status_code=409, detail="Этот телефон уже привязан к другому аккаунту")
        if new_email and new_email.lower() != (_row_get(user, "email", "") or "").lower():
            if conn.execute("SELECT 1 FROM users WHERE lower(email)=? AND id!=?", (new_email.lower(), user["id"])).fetchone():
                raise HTTPException(status_code=409, detail="Этот email уже привязан к другому аккаунту")

    old_avatar = user["avatar_url"] or ""
    avatar_url = old_avatar
    if avatar and avatar.filename:
        avatar_url, _ = await _save_upload(avatar, "avatars", allowed_types={"image"})

    try:
        with db_conn() as conn:
            conn.execute(
                """UPDATE users SET
                    username=?, display_name=?, bio=?, phone=?, email=?, avatar_url=?, theme_accent=?,
                    privacy_last_seen=?, privacy_read_receipts=?,
                    privacy_messages=?, privacy_calls=?, privacy_groups=?, privacy_stories=?, privacy_typing=?
                WHERE id=?""",
                (
                    new_username, dn, new_bio, new_phone, new_email, avatar_url, accent,
                    ls, rr, p_msg, p_call, p_grp, p_sto, p_typ, user["id"],
                ),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            user_data = _user_brief(updated, user["id"], conn)
            tv = int(_row_get(updated, "token_version", 0) or 0)
    except sqlite3.IntegrityError:
        if avatar_url != old_avatar:
            _remove_local_upload(avatar_url)
        raise HTTPException(status_code=409, detail="Эти данные (@username, телефон или email) уже заняты")
    if avatar_url != old_avatar:
        _remove_local_upload(old_avatar)
    resp = {"user": user_data}
    if new_username != user["username"]:
        resp["token"] = create_token(user["id"], new_username, tv, session_id=user.get("_sid"))
    return resp


@app.get("/api/users/me/export")
def export_my_data(user=Depends(get_current_user)):
    uid = user["id"]
    with db_conn() as conn:
        u = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        posts = conn.execute(
            "SELECT id, caption, location, media_type, media_url, created_at FROM posts WHERE user_id=? ORDER BY created_at DESC",
            (uid,),
        ).fetchall()
        bookmarks_count = conn.execute(
            "SELECT COUNT(*) FROM post_bookmarks WHERE user_id=?",
            (uid,),
        ).fetchone()[0]
        chats = conn.execute(
            "SELECT c.id, c.type, c.title, c.created_at FROM chats c JOIN chat_members m ON m.chat_id=c.id WHERE m.user_id=?",
            (uid,),
        ).fetchall()
        blocks = conn.execute(
            "SELECT u.username, u.display_name, b.created_at FROM blocked_users b JOIN users u ON u.id=b.blocked_id WHERE b.user_id=?",
            (uid,),
        ).fetchall()
    return {
        "exported_at": int(time.time()),
        "profile": {
            "username": u["username"],
            "display_name": u["display_name"],
            "bio": u["bio"] or "",
            "phone": _row_get(u, "phone", "") or "",
            "email": _row_get(u, "email", "") or "",
            "theme_accent": u["theme_accent"] or "blue",
            "created_at": u["created_at"],
        },
        "privacy": {
            "privacy_last_seen": _row_get(u, "privacy_last_seen", "everyone"),
            "privacy_read_receipts": bool(_row_get(u, "privacy_read_receipts", 1)),
            "privacy_messages": _row_get(u, "privacy_messages", "everyone"),
            "privacy_calls": _row_get(u, "privacy_calls", "everyone"),
            "privacy_groups": _row_get(u, "privacy_groups", "everyone"),
            "privacy_stories": _row_get(u, "privacy_stories", "everyone"),
            "privacy_typing": bool(_row_get(u, "privacy_typing", 1)),
        },
        "posts": [dict(p) for p in posts],
        "bookmarks_count": bookmarks_count,
        "chats": [dict(c) for c in chats],
        "blocked_users": [dict(b) for b in blocks],
    }


class DeleteAccountReq(BaseModel):
    password: str


@app.post("/api/users/me/delete")
async def delete_my_account(req: DeleteAccountReq, request: Request, user=Depends(get_current_user)):
    _check_auth_rate(request, limit=10)
    if bool(_row_get(user, "is_dev", 0)):
        raise HTTPException(status_code=400, detail="Тестовый аккаунт разработчика нельзя удалить")
    uid = user["id"]
    with db_conn() as conn:
        row = conn.execute("SELECT password_hash FROM users WHERE id=?", (uid,)).fetchone()
    if not row or not await asyncio.to_thread(verify_password, req.password, row["password_hash"]):
        raise HTTPException(status_code=400, detail="Неверный пароль")

    media_to_remove: List[str] = []
    with db_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        urow = conn.execute("SELECT avatar_url FROM users WHERE id=?", (uid,)).fetchone()
        if urow and urow["avatar_url"]:
            media_to_remove.append(urow["avatar_url"])
        for prow in conn.execute("SELECT media_url, media_items FROM posts WHERE user_id=?", (uid,)).fetchall():
            if prow["media_url"]:
                media_to_remove.append(prow["media_url"])
            try:
                for item in json.loads(prow["media_items"] or "[]"):
                    if isinstance(item, dict) and item.get("url"):
                        media_to_remove.append(item["url"])
            except Exception:
                pass
        for srow in conn.execute("SELECT media_url FROM stories WHERE user_id=?", (uid,)).fetchall():
            if srow["media_url"]:
                media_to_remove.append(srow["media_url"])
        for mrow in conn.execute("SELECT media_url FROM messages WHERE sender_id=? AND media_url!=''", (uid,)).fetchall():
            if mrow["media_url"]:
                media_to_remove.append(mrow["media_url"])

        # Remove 1:1 DM chats cleanly so surviving peer does NOT get a fake Saved Messages chat
        dm_rows = conn.execute(
            """
            SELECT c.id FROM chats c
            JOIN chat_members cm ON cm.chat_id=c.id
            WHERE c.type='dm' AND cm.user_id=?
            """,
            (uid,),
        ).fetchall()
        for dr in dm_rows:
            cid = dr["id"]
            cnt = conn.execute("SELECT COUNT(*) FROM chat_members WHERE chat_id=?", (cid,)).fetchone()[0]
            if cnt <= 2:
                for mrow in conn.execute("SELECT media_url FROM messages WHERE chat_id=? AND media_url!=''", (cid,)).fetchall():
                    if mrow["media_url"]:
                        media_to_remove.append(mrow["media_url"])
                conn.execute("DELETE FROM chats WHERE id=?", (cid,))

        # Transfer group/channel ownership or delete empty owned chats
        owned_rows = conn.execute(
            """
            SELECT c.id FROM chats c
            JOIN chat_members cm ON cm.chat_id=c.id
            WHERE c.type IN ('group', 'channel') AND cm.user_id=? AND cm.role='owner'
            """,
            (uid,),
        ).fetchall()
        for crow in owned_rows:
            cid = crow["id"]
            successor = conn.execute(
                """
                SELECT user_id FROM chat_members
                WHERE chat_id=? AND user_id!=?
                ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, joined_at ASC
                LIMIT 1
                """,
                (cid, uid),
            ).fetchone()
            if successor:
                conn.execute(
                    "UPDATE chat_members SET role='owner' WHERE chat_id=? AND user_id=?",
                    (cid, successor["user_id"]),
                )
            else:
                for mrow in conn.execute("SELECT media_url FROM messages WHERE chat_id=? AND media_url!=''", (cid,)).fetchall():
                    if mrow["media_url"]:
                        media_to_remove.append(mrow["media_url"])
                conn.execute("DELETE FROM chats WHERE id=?", (cid,))

        conn.execute("UPDATE chats SET linked_user_id=NULL WHERE linked_user_id=?", (uid,))
        conn.execute("DELETE FROM users WHERE id=?", (uid,))
        conn.commit()

    await hub.disconnect_user(uid)
    for url in set(media_to_remove):
        _remove_local_upload(url)
    return {"ok": True}


class ChangePasswordReq(BaseModel):
    current_password: str
    new_password: str


@app.post("/api/auth/change-password")
async def change_password(req: ChangePasswordReq, request: Request, user=Depends(get_current_user)):
    _check_auth_rate(request, limit=15)
    if len(req.new_password) < 6 or len(req.new_password) > 128 or not req.new_password.strip():
        raise HTTPException(status_code=400, detail="Новый пароль должен быть от 6 до 128 символов (не из одних пробелов)")
    with db_conn() as conn:
        row = conn.execute("SELECT password_hash, username, token_version FROM users WHERE id=?", (user["id"],)).fetchone()
    if not row or not await asyncio.to_thread(verify_password, req.current_password, row["password_hash"]):
        raise HTTPException(status_code=400, detail="Неверный текущий пароль")
    new_hash = await asyncio.to_thread(hash_password, req.new_password)
    with db_conn() as conn:
        new_tv = int(_row_get(row, "token_version", 0) or 0) + 1
        conn.execute("UPDATE users SET password_hash=?, token_version=? WHERE id=?", (new_hash, new_tv, user["id"]))
        conn.execute("UPDATE user_sessions SET revoked=1 WHERE user_id=?", (user["id"],))
        new_sid = _create_session(conn, user["id"], request)
        conn.commit()
    await hub.disconnect_user(user["id"])
    new_token = create_token(user["id"], row["username"], new_tv, session_id=new_sid)
    return {"ok": True, "token": new_token}


@app.get("/api/blocks")
def list_blocked_users(user=Depends(get_current_user)):
    with db_conn() as conn:
        rows = conn.execute(
            "SELECT u.* FROM blocked_users b JOIN users u ON u.id=b.blocked_id WHERE b.user_id=? ORDER BY b.created_at DESC",
            (user["id"],),
        ).fetchall()
        return {"users": [_user_brief(r, user["id"], conn) for r in rows]}


@app.post("/api/blocks/{target_id}")
def block_user(target_id: int, user=Depends(get_current_user)):
    _assert_db_id(target_id, detail="Пользователь не найден")
    if target_id == user["id"]:
        raise HTTPException(status_code=400, detail="Нельзя заблокировать себя")
    with db_conn() as conn:
        if not conn.execute("SELECT id FROM users WHERE id=?", (target_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Пользователь не найден")
        conn.execute(
            "INSERT OR IGNORE INTO blocked_users(user_id, blocked_id, created_at) VALUES (?,?,?)",
            (user["id"], target_id, int(time.time())),
        )
        conn.commit()
        hub.end_calls_for_pair(user["id"], target_id)
        return {"blocked": True}


@app.delete("/api/blocks/{target_id}")
def unblock_user(target_id: int, user=Depends(get_current_user)):
    _assert_db_id(target_id, detail="Пользователь не найден")
    with db_conn() as conn:
        conn.execute("DELETE FROM blocked_users WHERE user_id=? AND blocked_id=?", (user["id"], target_id))
        conn.commit()
        return {"blocked": False}


@app.get("/api/notifications")
def list_notifications(user=Depends(get_current_user)):
    with db_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50",
            (user["id"],),
        ).fetchall()
        unread = conn.execute(
            "SELECT COUNT(*) FROM notifications WHERE user_id=? AND is_read=0",
            (user["id"],),
        ).fetchone()[0]
        items = []
        for r in rows:
            actor = conn.execute("SELECT * FROM users WHERE id=?", (r["actor_id"],)).fetchone()
            items.append({
                "id": r["id"],
                "kind": r["kind"],
                "entity_id": r["entity_id"],
                "text": r["text"] or "",
                "is_read": bool(r["is_read"]),
                "created_at": r["created_at"],
                "actor": _user_brief(actor, user["id"], conn) if actor else None,
            })
        return {"notifications": items, "unread_count": unread}


@app.post("/api/notifications/read")
def mark_notifications_read(user=Depends(get_current_user)):
    with db_conn() as conn:
        conn.execute("UPDATE notifications SET is_read=1 WHERE user_id=?", (user["id"],))
        conn.commit()
        return {"ok": True}


@app.post("/api/users/{target_id}/follow")
async def toggle_follow(target_id: int, user=Depends(get_current_user)):
    _assert_db_id(target_id, detail="Пользователь не найден")
    if target_id == user["id"]:
        raise HTTPException(status_code=400, detail="Нельзя подписаться на себя")
    notif = None
    with db_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        if not conn.execute("SELECT 1 FROM users WHERE id=?", (target_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Пользователь не найден")
        if _is_blocked(conn, user["id"], target_id):
            raise HTTPException(status_code=403, detail="Пользователь заблокирован")
        cur = conn.execute(
            "DELETE FROM follows WHERE follower_id=? AND following_id=?",
            (user["id"], target_id),
        )
        if cur.rowcount > 0:
            following = False
        else:
            conn.execute(
                "INSERT OR IGNORE INTO follows(follower_id, following_id, created_at) VALUES (?,?,?)",
                (user["id"], target_id, int(time.time())),
            )
            following = True
            notif = _create_notification(conn, target_id, user["id"], "follow", user["id"], "подписался(-ась) на вас")
        conn.commit()
        count = conn.execute("SELECT COUNT(*) FROM follows WHERE following_id=?", (target_id,)).fetchone()[0]
    if notif:
        await hub.send_to_users([target_id], {"type": "notification:new", "notification": notif})
        _dispatch_web_push([target_id], "Новый подписчик", f"{user['display_name']} подписался(-ась) на вас", f"/u/{user['username']}", f"follow-{user['id']}")
    return {"following": following, "followers_count": count}


# -------------------- Notes (24h bubbles + Close Friends) --------------------
class NoteReq(BaseModel):
    text: str
    mood_emoji: str = "☕"
    close_friends_only: bool = False


@app.get("/api/notes")
def get_notes(user=Depends(get_current_user)):
    now = int(time.time())
    with db_conn() as conn:
        rows = conn.execute(
            """
            SELECT n.*, u.id AS uid, u.username, u.display_name, u.bio, u.avatar_url,
                   u.is_verified, u.theme_accent, u.last_seen, u.privacy_last_seen, u.privacy_read_receipts
            FROM notes n JOIN users u ON u.id=n.user_id
            WHERE n.expires_at > ?
            ORDER BY (n.user_id = ?) DESC, n.created_at DESC
            """,
            (now, user["id"]),
        ).fetchall()
        notes = []
        for r in rows:
            if r["close_friends_only"] and not _is_close_friend(conn, r["user_id"], user["id"]):
                continue
            if _is_blocked(conn, user["id"], r["user_id"]):
                continue
            user_row = {
                "id": r["user_id"],
                "username": r["username"],
                "display_name": r["display_name"],
                "bio": r["bio"],
                "avatar_url": r["avatar_url"],
                "is_verified": r["is_verified"],
                "theme_accent": r["theme_accent"],
                "last_seen": r["last_seen"],
                "privacy_last_seen": r["privacy_last_seen"],
                "privacy_read_receipts": r["privacy_read_receipts"],
            }
            notes.append({
                "id": r["id"],
                "user_id": r["user_id"],
                "text": r["text"],
                "mood_emoji": r["mood_emoji"] or "☕",
                "close_friends_only": bool(r["close_friends_only"]),
                "created_at": r["created_at"],
                "user": _user_brief(user_row, user["id"], conn),
            })
        return {"notes": notes}


@app.post("/api/notes")
async def upsert_note(req: NoteReq, user=Depends(get_current_user)):
    text = req.text.strip()[:70]
    if not text:
        raise HTTPException(status_code=400, detail="Заметка не может быть пустой")
    now = int(time.time())
    cf_only = 1 if req.close_friends_only else 0
    with db_conn() as conn:
        conn.execute(
            """
            INSERT INTO notes(user_id, text, mood_emoji, close_friends_only, created_at, expires_at)
            VALUES (?,?,?,?,?,?)
            ON CONFLICT(user_id) DO UPDATE SET
              text=excluded.text,
              mood_emoji=excluded.mood_emoji,
              close_friends_only=excluded.close_friends_only,
              created_at=excluded.created_at,
              expires_at=excluded.expires_at
            """,
            (user["id"], text, req.mood_emoji.strip()[:16] or "☕", cf_only, now, now + 86400),
        )
        conn.commit()
        cf_targets = [user["id"], *_close_friend_ids(conn, user["id"])] if cf_only else None
    if cf_targets is not None:
        await hub.send_to_users(cf_targets, {"type": "note:updated", "user_id": user["id"]})
    else:
        await hub.broadcast_all({"type": "note:updated", "user_id": user["id"]})
    return {"ok": True}


@app.delete("/api/notes")
async def delete_note(user=Depends(get_current_user)):
    with db_conn() as conn:
        conn.execute("DELETE FROM notes WHERE user_id=?", (user["id"],))
        conn.commit()
    await hub.broadcast_all({"type": "note:updated", "user_id": user["id"]})
    return {"ok": True}


# -------------------- Stories (24h + Close Friends + Delete) --------------------
@app.get("/api/stories")
def get_stories(user=Depends(get_current_user)):
    now = int(time.time())
    with db_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM stories WHERE expires_at > ? ORDER BY created_at ASC",
            (now,),
        ).fetchall()
        grouped: Dict[int, dict] = {}
        for s in rows:
            uid = s["user_id"]
            if s["close_friends_only"] and not _is_close_friend(conn, uid, user["id"]):
                continue
            if _is_blocked(conn, user["id"], uid):
                continue
            if uid not in grouped:
                u = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
                if not u:
                    continue
                if not _check_privacy_rule(conn, u, user["id"], "privacy_stories"):
                    continue
                grouped[uid] = {"user": _user_brief(u, user["id"], conn), "stories": [], "has_unseen": False, "has_close_friends": False}
            if uid not in grouped:
                continue
            viewed = conn.execute("SELECT 1 FROM story_views WHERE story_id=? AND user_id=?", (s["id"], user["id"])).fetchone() is not None
            views_count = conn.execute("SELECT COUNT(*) FROM story_views WHERE story_id=?", (s["id"],)).fetchone()[0]
            if not viewed and uid != user["id"]:
                grouped[uid]["has_unseen"] = True
            if s["close_friends_only"]:
                grouped[uid]["has_close_friends"] = True
            grouped[uid]["stories"].append({
                "id": s["id"],
                "user_id": uid,
                "media_url": s["media_url"],
                "media_type": s["media_type"] or "image",
                "caption": s["caption"] or "",
                "close_friends_only": bool(s["close_friends_only"]),
                "created_at": s["created_at"],
                "viewed": viewed,
                "views_count": views_count,
            })
        groups = list(grouped.values())
    groups.sort(key=lambda g: (0 if g["user"]["id"] == user["id"] else 1, 0 if g["has_unseen"] else 1, -g["stories"][-1]["created_at"]))
    return {"story_groups": groups}


@app.post("/api/stories")
async def create_story(
    caption: str = Form(default=""),
    close_friends_only: bool = Form(default=False),
    file: UploadFile = File(...),
    user=Depends(get_current_user),
):
    _check_user_rate(user["id"], "story", limit=15)
    url, mtype = await _save_upload(file, "stories", allowed_types={"image", "video"})
    now = int(time.time())
    cf_only = 1 if close_friends_only else 0
    conn = get_conn()
    try:
        cur = conn.cursor()
        cur.execute(
            "INSERT INTO stories(user_id, media_url, media_type, caption, close_friends_only, created_at, expires_at) VALUES (?,?,?,?,?,?,?)",
            (user["id"], url, mtype, caption.strip()[:200], cf_only, now, now + 86400),
        )
        sid = cur.lastrowid
        conn.commit()
        cf_targets = [user["id"], *_close_friend_ids(conn, user["id"])] if cf_only else None
    finally:
        conn.close()
    if cf_targets is not None:
        await hub.send_to_users(cf_targets, {"type": "story:new", "story_id": sid, "user_id": user["id"]})
    else:
        await hub.broadcast_all({"type": "story:new", "story_id": sid, "user_id": user["id"]})
    return {"id": sid, "media_url": url}


@app.delete("/api/stories/{story_id}")
async def delete_story(story_id: int, user=Depends(get_current_user)):
    conn = get_conn()
    try:
        s = conn.execute("SELECT user_id, media_url, close_friends_only FROM stories WHERE id=?", (story_id,)).fetchone()
        if not s or s["user_id"] != user["id"]:
            raise HTTPException(status_code=403, detail="Нет прав на удаление сторис")
        media_url = s["media_url"]
        cf_only = bool(s["close_friends_only"])
        conn.execute("DELETE FROM stories WHERE id=?", (story_id,))
        conn.commit()
        cf_targets = [user["id"], *_close_friend_ids(conn, user["id"])] if cf_only else None
    finally:
        conn.close()
    _remove_local_upload(media_url)
    if cf_targets is not None:
        await hub.send_to_users(cf_targets, {"type": "story:new", "story_id": story_id, "user_id": user["id"]})
    else:
        await hub.broadcast_all({"type": "story:new", "story_id": story_id, "user_id": user["id"]})
    return {"ok": True}


@app.post("/api/stories/{story_id}/view")
def mark_story_viewed(story_id: int, user=Depends(get_current_user)):
    now = int(time.time())
    conn = get_conn()
    try:
        s = conn.execute("SELECT user_id, close_friends_only, expires_at FROM stories WHERE id=?", (story_id,)).fetchone()
        if not s or s["expires_at"] <= now:
            raise HTTPException(status_code=404, detail="Сторис не найдена")
        owner_row = conn.execute("SELECT * FROM users WHERE id=?", (s["user_id"],)).fetchone()
        if _is_blocked(conn, user["id"], s["user_id"]):
            raise HTTPException(status_code=403, detail="Нет доступа к сторис")
        if not _check_privacy_rule(conn, owner_row, user["id"], "privacy_stories"):
            raise HTTPException(status_code=403, detail="Нет доступа к сторис")
        if s["close_friends_only"] and not _is_close_friend(conn, s["user_id"], user["id"]):
            raise HTTPException(status_code=403, detail="Нет доступа к сторис")
        conn.execute(
            "INSERT OR IGNORE INTO story_views(story_id, user_id, viewed_at) VALUES (?,?,?)",
            (story_id, user["id"], now),
        )
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@app.get("/api/stories/{story_id}/views")
def list_story_viewers(story_id: int, user=Depends(get_current_user)):
    conn = get_conn()
    try:
        s = conn.execute("SELECT user_id FROM stories WHERE id=?", (story_id,)).fetchone()
        if not s:
            raise HTTPException(status_code=404, detail="Сторис не найдена")
        if s["user_id"] != user["id"]:
            raise HTTPException(status_code=403, detail="Просмотры видны только автору")
        rows = conn.execute(
            "SELECT u.*, sv.viewed_at FROM story_views sv JOIN users u ON u.id=sv.user_id WHERE sv.story_id=? ORDER BY sv.viewed_at DESC",
            (story_id,),
        ).fetchall()
        return {
            "viewers": [
                {"user": _user_brief(r, user["id"], conn), "viewed_at": r["viewed_at"]}
                for r in rows
            ]
        }
    finally:
        conn.close()


class StoryReplyReq(BaseModel):
    text: str


@app.post("/api/stories/{story_id}/reply")
async def reply_to_story(story_id: int, req: StoryReplyReq, user=Depends(get_current_user)):
    txt = req.text.strip()[:2000]
    if not txt:
        raise HTTPException(status_code=400, detail="Пустой ответ")
    now = int(time.time())
    conn = get_conn()
    notif = None
    try:
        story = conn.execute("SELECT * FROM stories WHERE id=?", (story_id,)).fetchone()
        if not story or story["expires_at"] <= now:
            raise HTTPException(status_code=404, detail="Сторис не найдена")
        if story["close_friends_only"] and not _is_close_friend(conn, story["user_id"], user["id"]):
            raise HTTPException(status_code=403, detail="Нет доступа к сторис")
        target_uid = story["user_id"]
        if _is_blocked(conn, user["id"], target_uid):
            raise HTTPException(status_code=403, detail="Собеседник заблокирован")
        owner_row = conn.execute("SELECT * FROM users WHERE id=?", (target_uid,)).fetchone()
        if not _check_privacy_rule(conn, owner_row, user["id"], "privacy_stories"):
            raise HTTPException(status_code=403, detail="Нет доступа к сторис")
        if not _check_privacy_rule(conn, owner_row, user["id"], "privacy_messages"):
            raise HTTPException(status_code=403, detail="Пользователь ограничил входящие сообщения")
        chat_id = _get_or_create_dm(conn, user["id"], target_uid)
        cur = conn.cursor()
        cur.execute(
            "INSERT INTO messages(chat_id, sender_id, kind, text, story_id, created_at) VALUES (?,?,?,?,?,?)",
            (chat_id, user["id"], "story_reply", txt, story_id, now),
        )
        mid = cur.lastrowid
        cur.execute("UPDATE chats SET updated_at=? WHERE id=?", (now, chat_id))
        cur.execute("UPDATE chat_members SET last_read_msg_id=? WHERE chat_id=? AND user_id=?", (mid, chat_id, user["id"]))
        notif = _create_notification(conn, target_uid, user["id"], "story_reply", chat_id, txt[:80])
        conn.commit()
        msg_row = conn.execute("SELECT * FROM messages WHERE id=?", (mid,)).fetchone()
        member_ids = _chat_member_ids(conn, chat_id)
        msg_data = _enrich_message(conn, msg_row, user["id"])
    finally:
        conn.close()
    await hub.send_to_users(member_ids, {"type": "message:new", "chat_id": chat_id, "message": _sanitize_broadcast(msg_data)})
    if notif:
        await hub.send_to_users([target_uid], {"type": "notification:new", "notification": notif})
    return {"chat_id": chat_id, "message": msg_data}


# -------------------- Posts (Feed, Following, Carousels, Channel Sync) --------------------
@app.get("/api/posts")
def list_posts(
    tab: str = Query(default="feed"),  # feed | following | saved
    before_id: Optional[int] = Query(default=None, ge=1),
    limit: int = Query(default=40, ge=1, le=100),
    user=Depends(get_current_user),
):
    if tab not in {"feed", "following", "saved"}:
        raise HTTPException(status_code=400, detail="Неизвестная вкладка ленты")
    if before_id is not None:
        _assert_db_id(before_id, status_code=400, detail="Некорректный before_id")
    fetch_limit = limit + 1
    with db_conn() as conn:
        if tab == "saved":
            if before_id is not None:
                rows = conn.execute(
                    "SELECT p.* FROM post_bookmarks b JOIN posts p ON p.id=b.post_id WHERE b.user_id=? AND p.id < ? ORDER BY p.id DESC LIMIT ?",
                    (user["id"], before_id, fetch_limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT p.* FROM post_bookmarks b JOIN posts p ON p.id=b.post_id WHERE b.user_id=? ORDER BY p.id DESC LIMIT ?",
                    (user["id"], fetch_limit),
                ).fetchall()
        elif tab == "following":
            if before_id is not None:
                rows = conn.execute(
                    """
                    SELECT p.* FROM posts p
                    WHERE (p.user_id = ? OR p.user_id IN (SELECT following_id FROM follows WHERE follower_id = ?))
                      AND p.id < ?
                    ORDER BY p.id DESC LIMIT ?
                    """,
                    (user["id"], user["id"], before_id, fetch_limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT p.* FROM posts p
                    WHERE p.user_id = ? OR p.user_id IN (SELECT following_id FROM follows WHERE follower_id = ?)
                    ORDER BY p.id DESC LIMIT ?
                    """,
                    (user["id"], user["id"], fetch_limit),
                ).fetchall()
        else:
            if before_id is not None:
                rows = conn.execute("SELECT * FROM posts WHERE id < ? ORDER BY id DESC LIMIT ?", (before_id, fetch_limit)).fetchall()
            else:
                rows = conn.execute("SELECT * FROM posts ORDER BY id DESC LIMIT ?", (fetch_limit,)).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]
        posts = [_enrich_post(conn, r, user["id"]) for r in rows]
        return {"posts": posts, "has_more": has_more}


@app.post("/api/posts")
async def create_post(
    caption: str = Form(default=""),
    location: str = Form(default=""),
    crosspost_channel_id: Optional[int] = Form(default=None),
    file: Optional[UploadFile] = File(default=None),
    files: Optional[List[UploadFile]] = File(default=None),
    user=Depends(get_current_user),
):
    _check_user_rate(user["id"], "post", limit=15)
    uploads: List[UploadFile] = []
    if files:
        uploads.extend([f for f in files if f and f.filename])
    if file and file.filename:
        uploads.append(file)
    if not uploads:
        raise HTTPException(status_code=400, detail="Выберите хотя бы один файл")
    if len(uploads) > 10:
        raise HTTPException(status_code=400, detail="Максимум 10 файлов в карусели")

    media_items = []
    for up in uploads:
        url, mtype = await _save_upload(up, "posts", allowed_types={"image", "video"})
        media_items.append({"url": url, "type": mtype})

    first_url = media_items[0]["url"]
    first_type = media_items[0]["type"]
    cap_clean = caption.strip()[:2200]
    now = int(time.time())
    with db_conn() as conn:
        # Validate channel type + admin permission BEFORE writing channel_id onto the post
        valid_channel_id = None
        if crosspost_channel_id:
            mem = conn.execute(
                """
                SELECT cm.role FROM chat_members cm
                JOIN chats c ON c.id = cm.chat_id
                WHERE cm.chat_id=? AND cm.user_id=? AND c.type='channel'
                """,
                (crosspost_channel_id, user["id"]),
            ).fetchone()
            if mem and mem["role"] in {"owner", "admin"}:
                valid_channel_id = crosspost_channel_id

        cur = conn.cursor()
        cur.execute(
            "INSERT INTO posts(user_id, media_url, media_type, media_items, caption, location, channel_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
            (user["id"], first_url, first_type, json.dumps(media_items), cap_clean, location.strip()[:80], valid_channel_id, now),
        )
        pid = cur.lastrowid

        crossposted_msg = None
        crossposted_members: List[int] = []
        if valid_channel_id:
            cur.execute(
                "INSERT INTO messages(chat_id, sender_id, kind, text, media_url, created_at) VALUES (?,?,?,?,?,?)",
                (valid_channel_id, user["id"], first_type, cap_clean, first_url, now),
            )
            cmid = cur.lastrowid
            cur.execute("UPDATE chats SET updated_at=? WHERE id=?", (now, valid_channel_id))
            crow = conn.execute("SELECT * FROM messages WHERE id=?", (cmid,)).fetchone()
            crossposted_msg = _enrich_message(conn, crow, user["id"])
            crossposted_members = _chat_member_ids(conn, valid_channel_id)

        conn.commit()
        row = conn.execute("SELECT * FROM posts WHERE id=?", (pid,)).fetchone()
        post = _enrich_post(conn, row, user["id"])
        follower_ids = [
            r["follower_id"]
            for r in conn.execute("SELECT follower_id FROM follows WHERE following_id=?", (user["id"],)).fetchall()
        ]

    # Broadcast viewer-accurate author_following flag so followers' Following tab receives the post
    online_all = hub._online_ids()
    follower_set = set(follower_ids)
    followers_online = [u for u in online_all if u in follower_set]
    others_online = [u for u in online_all if u not in follower_set]
    safe_post = _sanitize_broadcast(post)
    if followers_online:
        await hub.send_to_users(followers_online, {"type": "post:new", "post": {**safe_post, "author_following": True}})
    if others_online:
        await hub.send_to_users(others_online, {"type": "post:new", "post": {**safe_post, "author_following": False}})
    if crossposted_msg and valid_channel_id:
        await hub.send_to_users(
            crossposted_members,
            {"type": "message:new", "chat_id": valid_channel_id, "message": _sanitize_broadcast(crossposted_msg)},
        )
    return {"post": post}


@app.post("/api/posts/{post_id}/like")
async def toggle_like(post_id: int, user=Depends(get_current_user)):
    _assert_db_id(post_id, detail="Публикация не найдена")
    notif = None
    owner_id = 0
    with db_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        post = conn.execute("SELECT user_id FROM posts WHERE id=?", (post_id,)).fetchone()
        if not post:
            raise HTTPException(status_code=404, detail="Публикация не найдена")
        owner_id = post["user_id"]
        if _is_blocked(conn, user["id"], owner_id):
            raise HTTPException(status_code=403, detail="Действие недоступно")
        cur = conn.execute("DELETE FROM post_likes WHERE post_id=? AND user_id=?", (post_id, user["id"]))
        if cur.rowcount > 0:
            liked = False
        else:
            conn.execute("INSERT OR IGNORE INTO post_likes(post_id, user_id, created_at) VALUES (?,?,?)", (post_id, user["id"], int(time.time())))
            liked = True
            notif = _create_notification(conn, owner_id, user["id"], "like", post_id, "оценил(а) вашу публикацию")
        conn.commit()
        count = conn.execute("SELECT COUNT(*) FROM post_likes WHERE post_id=?", (post_id,)).fetchone()[0]
    if notif and owner_id:
        await hub.send_to_users([owner_id], {"type": "notification:new", "notification": notif})
        _dispatch_web_push([owner_id], "Новый лайк", f"{user['display_name']} оценил(а) вашу публикацию", f"/post/{post_id}", f"post-{post_id}")
    return {"liked": liked, "likes_count": count}


@app.get("/api/posts/{post_id}/likes")
def list_post_likes(post_id: int, user=Depends(get_current_user)):
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT u.* FROM post_likes pl JOIN users u ON u.id=pl.user_id WHERE pl.post_id=? ORDER BY pl.created_at DESC",
            (post_id,),
        ).fetchall()
        my_following = {
            r["following_id"]
            for r in conn.execute("SELECT following_id FROM follows WHERE follower_id=?", (user["id"],)).fetchall()
        }
        users = []
        for r in rows:
            item = _user_brief(r, user["id"], conn)
            item["following"] = r["id"] in my_following
            item["is_me"] = r["id"] == user["id"]
            users.append(item)
        return {"users": users}
    finally:
        conn.close()


@app.post("/api/posts/{post_id}/bookmark")
def toggle_bookmark(post_id: int, user=Depends(get_current_user)):
    _assert_db_id(post_id, detail="Публикация не найдена")
    with db_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        if not conn.execute("SELECT 1 FROM posts WHERE id=?", (post_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Публикация не найдена")
        cur = conn.execute(
            "DELETE FROM post_bookmarks WHERE post_id=? AND user_id=?",
            (post_id, user["id"]),
        )
        if cur.rowcount > 0:
            bookmarked = False
        else:
            conn.execute(
                "INSERT OR IGNORE INTO post_bookmarks(post_id, user_id, created_at) VALUES (?,?,?)",
                (post_id, user["id"], int(time.time())),
            )
            bookmarked = True
        conn.commit()
        return {"bookmarked": bookmarked}


@app.get("/api/posts/{post_id}/comments")
def list_comments(post_id: int, user=Depends(get_current_user)):
    _assert_db_id(post_id, detail="Публикация не найдена")
    with db_conn() as conn:
        rows = conn.execute(
            "SELECT c.id, c.text, c.created_at, u.* FROM post_comments c JOIN users u ON u.id=c.user_id WHERE c.post_id=? ORDER BY c.created_at ASC, c.id ASC",
            (post_id,),
        ).fetchall()
        return {
            "comments": [
                {
                    "id": r["id"],
                    "text": r["text"],
                    "created_at": r["created_at"],
                    "author": _user_brief(r, user["id"], conn),
                }
                for r in rows
            ]
        }


class CommentReq(BaseModel):
    text: str


@app.post("/api/posts/{post_id}/comments")
async def add_comment(post_id: int, req: CommentReq, user=Depends(get_current_user)):
    _check_user_rate(user["id"], "comment", limit=30)
    txt = req.text.strip()[:1000]
    if not txt:
        raise HTTPException(status_code=400, detail="Пустой комментарий")
    now = int(time.time())
    conn = get_conn()
    notif = None
    owner_id = 0
    try:
        post = conn.execute("SELECT user_id FROM posts WHERE id=?", (post_id,)).fetchone()
        if not post:
            raise HTTPException(status_code=404, detail="Публикация не найдена")
        owner_id = post["user_id"]
        if _is_blocked(conn, user["id"], owner_id):
            raise HTTPException(status_code=403, detail="Нельзя комментировать публикации этого пользователя")
        cur = conn.cursor()
        cur.execute("INSERT INTO post_comments(post_id, user_id, text, created_at) VALUES (?,?,?,?)", (post_id, user["id"], txt, now))
        cid = cur.lastrowid
        notif = _create_notification(conn, owner_id, user["id"], "comment", post_id, txt[:80])
        conn.commit()
        count = conn.execute("SELECT COUNT(*) FROM post_comments WHERE post_id=?", (post_id,)).fetchone()[0]
    finally:
        conn.close()
    if notif and owner_id:
        await hub.send_to_users([owner_id], {"type": "notification:new", "notification": notif})
        _dispatch_web_push([owner_id], f"Комментарий от {user['display_name']}", txt[:120], f"/post/{post_id}", f"post-{post_id}")
    return {
        "comment": {
            "id": cid,
            "text": txt,
            "created_at": now,
            "author": {
                "id": user["id"],
                "username": user["username"],
                "display_name": user["display_name"],
                "avatar_url": user["avatar_url"],
                "is_verified": bool(user["is_verified"]),
            },
        },
        "comments_count": count,
    }


@app.delete("/api/comments/{comment_id}")
def delete_comment(comment_id: int, user=Depends(get_current_user)):
    conn = get_conn()
    try:
        row = conn.execute(
            "SELECT c.id, c.post_id, c.user_id, p.user_id AS post_owner_id FROM post_comments c JOIN posts p ON p.id=c.post_id WHERE c.id=?",
            (comment_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Комментарий не найден")
        if row["user_id"] != user["id"] and row["post_owner_id"] != user["id"]:
            raise HTTPException(status_code=403, detail="Нельзя удалить чужой комментарий")
        conn.execute("DELETE FROM post_comments WHERE id=?", (comment_id,))
        conn.commit()
        count = conn.execute("SELECT COUNT(*) FROM post_comments WHERE post_id=?", (row["post_id"],)).fetchone()[0]
        return {"ok": True, "comments_count": count}
    finally:
        conn.close()


@app.get("/api/posts/{post_id}")
def get_post(post_id: int, user=Depends(get_current_user)):
    _assert_db_id(post_id, detail="Публикация не найдена")
    with db_conn() as conn:
        row = conn.execute("SELECT * FROM posts WHERE id=?", (post_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Публикация не найдена")
        if row["user_id"] != user["id"] and _is_blocked(conn, user["id"], row["user_id"]):
            raise HTTPException(status_code=403, detail="Публикация недоступна")
        return {"post": _enrich_post(conn, row, user["id"])}


class UpdatePostReq(BaseModel):
    caption: Optional[str] = None
    location: Optional[str] = None


@app.patch("/api/posts/{post_id}")
async def update_post(post_id: int, req: UpdatePostReq, user=Depends(get_current_user)):
    _assert_db_id(post_id, detail="Публикация не найдена")
    with db_conn() as conn:
        row = conn.execute("SELECT * FROM posts WHERE id=?", (post_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Публикация не найдена")
        if row["user_id"] != user["id"]:
            raise HTTPException(status_code=403, detail="Можно редактировать только свои публикации")
        new_caption = row["caption"] if req.caption is None else req.caption.strip()[:2200]
        new_location = row["location"] if req.location is None else req.location.strip()[:80]
        conn.execute(
            "UPDATE posts SET caption=?, location=? WHERE id=?",
            (new_caption, new_location, post_id),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM posts WHERE id=?", (post_id,)).fetchone()
        post_data = _enrich_post(conn, updated, user["id"])
    await hub.broadcast_all({"type": "post:updated", "post": _sanitize_broadcast(post_data)})
    return {"post": post_data}


class CreateReportReq(BaseModel):
    target_type: str
    target_id: int
    reason: str
    details: str = ""


@app.post("/api/reports")
def create_report(req: CreateReportReq, user=Depends(get_current_user)):
    _check_user_rate(user["id"], "report", limit=20)
    ttype = (req.target_type or "").strip().lower()
    if ttype not in {"user", "post", "comment", "message", "story", "chat"}:
        raise HTTPException(status_code=400, detail="Некорректный тип жалобы")
    _assert_db_id(req.target_id, status_code=400, detail="Некорректный объект жалобы")
    reason = (req.reason or "").strip()[:80]
    if not reason:
        raise HTTPException(status_code=400, detail="Укажите причину жалобы")
    details = (req.details or "").strip()[:500]
    now = int(time.time())
    with db_conn() as conn:
        conn.execute(
            "INSERT INTO reports(reporter_id, target_type, target_id, reason, details, created_at) VALUES (?,?,?,?,?,?)",
            (user["id"], ttype, req.target_id, reason, details, now),
        )
        conn.commit()
    return {"ok": True}


@app.delete("/api/posts/{post_id}")
async def delete_post(post_id: int, user=Depends(get_current_user)):
    conn = get_conn()
    urls_to_clean: List[str] = []
    try:
        p = conn.execute("SELECT user_id, media_url, media_items FROM posts WHERE id=?", (post_id,)).fetchone()
        if not p or p["user_id"] != user["id"]:
            raise HTTPException(status_code=403, detail="Нет прав на удаление")
        if p["media_url"]:
            urls_to_clean.append(p["media_url"])
        try:
            for item in json.loads(p["media_items"] or "[]"):
                if isinstance(item, dict) and item.get("url"):
                    urls_to_clean.append(item["url"])
        except Exception:
            pass
        conn.execute("DELETE FROM posts WHERE id=?", (post_id,))
        conn.commit()
    finally:
        conn.close()
    for u in set(urls_to_clean):
        _remove_local_upload(u)
    await hub.broadcast_all({"type": "post:deleted", "post_id": post_id})
    return {"ok": True}


# -------------------- Chats & Messages (Secured + Paginated + Full CRUD) --------------------
def _get_or_create_dm(conn, u1: int, u2: int) -> int:
    if u1 == u2:
        pair_key = f"saved:{u1}"
    else:
        a, b = sorted((u1, u2))
        pair_key = f"dm:{a}:{b}"

    row = conn.execute("SELECT id FROM chats WHERE dm_pair_key=? LIMIT 1", (pair_key,)).fetchone()
    if row:
        return row["id"]

    now = int(time.time())
    cur = conn.cursor()
    try:
        if not conn.in_transaction:
            cur.execute("BEGIN IMMEDIATE")
        row = cur.execute("SELECT id FROM chats WHERE dm_pair_key=? LIMIT 1", (pair_key,)).fetchone()
        if row:
            return row["id"]
        cur.execute(
            "INSERT INTO chats(type, title, theme, dm_pair_key, created_by, created_at, updated_at) VALUES ('dm','','obsidian',?,?,?,?)",
            (pair_key, u1, now, now),
        )
        cid = cur.lastrowid
        cur.execute("INSERT INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?,?,'member',?)", (cid, u1, now))
        if u1 != u2:
            cur.execute("INSERT INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?,?,'member',?)", (cid, u2, now))
        conn.commit()
        return cid
    except sqlite3.IntegrityError:
        conn.rollback()
        row = conn.execute("SELECT id FROM chats WHERE dm_pair_key=? LIMIT 1", (pair_key,)).fetchone()
        if row:
            return row["id"]
        raise


@app.get("/api/chats")
def list_chats(user=Depends(get_current_user)):
    with db_conn() as conn:
        rows = conn.execute(
            """
            SELECT c.* FROM chats c
            JOIN chat_members cm ON cm.chat_id=c.id
            WHERE cm.user_id=?
            ORDER BY cm.pinned DESC, c.updated_at DESC, c.id DESC
            """,
            (user["id"],),
        ).fetchall()
        return {"chats": [_enrich_chat(conn, r, user["id"]) for r in rows]}


class StartDmReq(BaseModel):
    user_id: int


@app.post("/api/chats/saved")
def get_saved_chat(user=Depends(get_current_user)):
    with db_conn() as conn:
        cid = _get_or_create_dm(conn, user["id"], user["id"])
        row = conn.execute("SELECT * FROM chats WHERE id=?", (cid,)).fetchone()
        return {"chat": _enrich_chat(conn, row, user["id"])}


@app.post("/api/chats/dm")
def start_dm(req: StartDmReq, user=Depends(get_current_user)):
    _assert_db_id(req.user_id, detail="Пользователь не найден")
    with db_conn() as conn:
        target_u = conn.execute("SELECT * FROM users WHERE id=?", (req.user_id,)).fetchone()
        if not target_u:
            raise HTTPException(status_code=404, detail="Пользователь не найден")
        if req.user_id != user["id"] and _is_blocked(conn, user["id"], req.user_id):
            raise HTTPException(status_code=403, detail="Собеседник заблокирован")
        if req.user_id != user["id"]:
            pair_key = f"dm:{min(user['id'], req.user_id)}:{max(user['id'], req.user_id)}"
            existing_dm = conn.execute("SELECT id FROM chats WHERE dm_pair_key=? LIMIT 1", (pair_key,)).fetchone()
            if not existing_dm and not _check_privacy_rule(conn, target_u, user["id"], "privacy_messages"):
                raise HTTPException(status_code=403, detail="Пользователь ограничил круг тех, кто может ему писать")
        cid = _get_or_create_dm(conn, user["id"], req.user_id)
        row = conn.execute("SELECT * FROM chats WHERE id=?", (cid,)).fetchone()
        return {"chat": _enrich_chat(conn, row, user["id"])}


class CreateGroupReq(BaseModel):
    type: str = "group"
    title: str
    description: str = ""
    member_ids: List[int] = []
    link_to_profile: bool = False


@app.post("/api/chats/group")
async def create_group(req: CreateGroupReq, user=Depends(get_current_user)):
    _check_user_rate(user["id"], "group", limit=10)
    ctype = "channel" if req.type == "channel" else "group"
    title = req.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="Введите название")
    raw_mids = list(dict.fromkeys(req.member_ids))[:100]
    now = int(time.time())
    linked_uid = user["id"] if (ctype == "channel" and req.link_to_profile) else None
    with db_conn() as conn:
        valid_mids: List[int] = []
        for mid in raw_mids:
            if not isinstance(mid, int) or mid == user["id"] or mid < 1 or mid > MAX_SQLITE_ID:
                continue
            target_m = conn.execute("SELECT * FROM users WHERE id=?", (mid,)).fetchone()
            if not target_m:
                raise HTTPException(status_code=404, detail=f"Пользователь {mid} не найден")
            if _is_blocked(conn, user["id"], mid):
                continue
            if not _check_privacy_rule(conn, target_m, user["id"], "privacy_groups"):
                continue
            valid_mids.append(mid)
        cur = conn.cursor()
        cur.execute(
            "INSERT INTO chats(type, title, description, avatar_url, theme, linked_user_id, created_by, created_at, updated_at) VALUES (?,?,?,?, 'obsidian',?,?,?,?)",
            (ctype, title[:60], req.description.strip()[:200], "/assets/quki-logo.png", linked_uid, user["id"], now, now),
        )
        cid = cur.lastrowid
        cur.execute("INSERT INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?,?,'owner',?)", (cid, user["id"], now))
        all_members = [user["id"]]
        for mid in valid_mids:
            cur.execute("INSERT OR IGNORE INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?,?,'member',?)", (cid, mid, now))
            all_members.append(mid)
        cur.execute(
            "INSERT INTO messages(chat_id, sender_id, kind, text, created_at) VALUES (?,?,'text',?,?)",
            (cid, user["id"], f"{'Канал' if ctype == 'channel' else 'Группа'} «{title[:60]}» создана", now),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM chats WHERE id=?", (cid,)).fetchone()
        chat = _enrich_chat(conn, row, user["id"])
    await hub.send_to_users(all_members, {"type": "chat:created", "chat_id": cid})
    return {"chat": chat}


@app.post("/api/chats/{chat_id}/join")
def join_channel(chat_id: int, user=Depends(get_current_user)):
    _assert_db_id(chat_id, detail="Канал не найден")
    with db_conn() as conn:
        ch = conn.execute("SELECT * FROM chats WHERE id=? AND type='channel'", (chat_id,)).fetchone()
        if not ch:
            raise HTTPException(status_code=404, detail="Канал не найден")
        max_mid = conn.execute("SELECT COALESCE(MAX(id), 0) FROM messages WHERE chat_id=?", (chat_id,)).fetchone()[0]
        conn.execute(
            "INSERT OR IGNORE INTO chat_members(chat_id, user_id, role, last_read_msg_id, joined_at) VALUES (?,?,'member',?,?)",
            (chat_id, user["id"], max_mid, int(time.time())),
        )
        conn.commit()
        return {"chat": _enrich_chat(conn, ch, user["id"])}


@app.post("/api/chats/{chat_id}/leave")
async def leave_chat(chat_id: int, user=Depends(get_current_user)):
    _assert_db_id(chat_id, detail="Чат не найден")
    with db_conn() as conn:
        ch = conn.execute("SELECT * FROM chats WHERE id=?", (chat_id,)).fetchone()
        if not ch:
            raise HTTPException(status_code=404, detail="Чат не найден")
        if ch["type"] == "dm":
            raise HTTPException(status_code=400, detail="Личный чат нельзя покинуть")
        mem = _require_chat_member(conn, chat_id, user["id"])
        conn.execute("DELETE FROM chat_members WHERE chat_id=? AND user_id=?", (chat_id, user["id"]))
        if ch["linked_user_id"] == user["id"]:
            conn.execute("UPDATE chats SET linked_user_id=NULL WHERE id=?", (chat_id,))
        remaining = conn.execute(
            "SELECT user_id, role FROM chat_members WHERE chat_id=? ORDER BY joined_at ASC LIMIT 1",
            (chat_id,),
        ).fetchone()
        if mem["role"] == "owner" and remaining:
            conn.execute(
                "UPDATE chat_members SET role='owner' WHERE chat_id=? AND user_id=?",
                (chat_id, remaining["user_id"]),
            )
        conn.commit()
        left_members = _chat_member_ids(conn, chat_id)
    await hub.send_to_users(left_members, {"type": "chat:member_left", "chat_id": chat_id, "user_id": user["id"]})
    return {"ok": True}


@app.post("/api/chats/{chat_id}/link-profile")
def toggle_link_channel_profile(chat_id: int, user=Depends(get_current_user)):
    _assert_db_id(chat_id, detail="Канал не найден")
    with db_conn() as conn:
        ch = conn.execute("SELECT * FROM chats WHERE id=? AND type='channel'", (chat_id,)).fetchone()
        if not ch:
            raise HTTPException(status_code=404, detail="Канал не найден")
        mem = _require_chat_member(conn, chat_id, user["id"])
        if mem["role"] != "owner":
            raise HTTPException(status_code=403, detail="Только владелец канала может привязать его к профилю")
        new_uid = None if ch["linked_user_id"] == user["id"] else user["id"]
        if new_uid:
            conn.execute("UPDATE chats SET linked_user_id=NULL WHERE linked_user_id=?", (user["id"],))
        conn.execute("UPDATE chats SET linked_user_id=? WHERE id=?", (new_uid, chat_id))
        conn.commit()
        is_linked = new_uid is not None
        return {"linked": is_linked, "linked_to_profile": is_linked}


class AddChatMemberReq(BaseModel):
    user_id: int


@app.post("/api/chats/{chat_id}/members")
async def add_chat_member(chat_id: int, req: AddChatMemberReq, user=Depends(get_current_user)):
    _assert_db_id(chat_id, detail="Чат не найден")
    _assert_db_id(req.user_id, detail="Пользователь не найден")
    with db_conn() as conn:
        ch = conn.execute("SELECT * FROM chats WHERE id=?", (chat_id,)).fetchone()
        if not ch or ch["type"] == "dm":
            raise HTTPException(status_code=404, detail="Группа или канал не найдены")
        mem = _require_chat_member(conn, chat_id, user["id"])
        if mem["role"] not in {"owner", "admin"}:
            raise HTTPException(status_code=403, detail="Добавлять участников могут только админы")
        target = conn.execute("SELECT * FROM users WHERE id=?", (req.user_id,)).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="Пользователь не найден")
        if _is_blocked(conn, user["id"], req.user_id):
            raise HTTPException(status_code=403, detail="Нельзя добавить этого пользователя")
        if not _check_privacy_rule(conn, target, user["id"], "privacy_groups"):
            raise HTTPException(status_code=403, detail="Пользователь ограничил приглашения в группы")
        exists = conn.execute(
            "SELECT 1 FROM chat_members WHERE chat_id=? AND user_id=?",
            (chat_id, req.user_id),
        ).fetchone()
        if exists:
            raise HTTPException(status_code=400, detail="Пользователь уже в чате")
        max_mid = conn.execute("SELECT COALESCE(MAX(id), 0) FROM messages WHERE chat_id=?", (chat_id,)).fetchone()[0]
        conn.execute(
            "INSERT INTO chat_members(chat_id, user_id, role, last_read_msg_id, joined_at) VALUES (?,?,'member',?,?)",
            (chat_id, req.user_id, max_mid, int(time.time())),
        )
        conn.commit()
        member_ids = _chat_member_ids(conn, chat_id)
        chat_data = _enrich_chat(conn, ch, user["id"])
    await hub.send_to_users([req.user_id], {"type": "chat:created", "chat_id": chat_id})
    await hub.send_to_users(member_ids, {"type": "chat:updated", "chat_id": chat_id})
    return {"chat": chat_data}


@app.delete("/api/chats/{chat_id}/members/{member_id}")
async def remove_chat_member(chat_id: int, member_id: int, user=Depends(get_current_user)):
    _assert_db_id(chat_id, detail="Чат не найден")
    _assert_db_id(member_id, detail="Пользователь не найден")
    with db_conn() as conn:
        ch = conn.execute("SELECT * FROM chats WHERE id=?", (chat_id,)).fetchone()
        if not ch or ch["type"] == "dm":
            raise HTTPException(status_code=404, detail="Группа или канал не найдены")
        mem = _require_chat_member(conn, chat_id, user["id"])
        if mem["role"] not in {"owner", "admin"}:
            raise HTTPException(status_code=403, detail="Удалять участников могут только админы")
        target_mem = conn.execute(
            "SELECT role FROM chat_members WHERE chat_id=? AND user_id=?",
            (chat_id, member_id),
        ).fetchone()
        if not target_mem:
            raise HTTPException(status_code=404, detail="Участник не найден")
        if target_mem["role"] == "owner":
            raise HTTPException(status_code=403, detail="Нельзя удалить владельца")
        if target_mem["role"] == "admin" and mem["role"] != "owner":
            raise HTTPException(status_code=403, detail="Удалять админов может только владелец")
        notify_ids = _chat_member_ids(conn, chat_id)
        conn.execute("DELETE FROM chat_members WHERE chat_id=? AND user_id=?", (chat_id, member_id))
        conn.commit()
        chat_data = _enrich_chat(conn, ch, user["id"])
    await hub.send_to_users(notify_ids, {"type": "chat:member_left", "chat_id": chat_id, "user_id": member_id})
    return {"chat": chat_data}


class ChatUpdateReq(BaseModel):
    theme: Optional[str] = None
    pinned: Optional[bool] = None
    muted: Optional[bool] = None
    title: Optional[str] = None
    description: Optional[str] = None


@app.patch("/api/chats/{chat_id}")
async def update_chat(chat_id: int, req: ChatUpdateReq, user=Depends(get_current_user)):
    _assert_db_id(chat_id, detail="Чат не найден")
    theme_event = None
    self_event = None
    meta_event = None
    with db_conn() as conn:
        ch = conn.execute("SELECT type FROM chats WHERE id=?", (chat_id,)).fetchone()
        if not ch:
            raise HTTPException(status_code=404, detail="Чат не найден")
        mem = _require_chat_member(conn, chat_id, user["id"])
        if req.title is not None or req.description is not None:
            if ch["type"] not in {"channel", "group"}:
                raise HTTPException(status_code=400, detail="Название можно менять только у групп и каналов")
            if mem["role"] not in {"owner", "admin"}:
                raise HTTPException(status_code=403, detail="Редактировать группу или канал могут только админы")
            if req.title is not None:
                clean_title = req.title.strip()[:60]
                if not clean_title:
                    raise HTTPException(status_code=400, detail="Введите название")
                conn.execute("UPDATE chats SET title=? WHERE id=?", (clean_title, chat_id))
            if req.description is not None:
                conn.execute("UPDATE chats SET description=? WHERE id=?", (req.description.strip()[:200], chat_id))
            meta_event = (_chat_member_ids(conn, chat_id), {"type": "chat:updated", "chat_id": chat_id})
        if req.theme is not None:
            if req.theme not in {"obsidian", "neon", "aurora", "sunset"}:
                raise HTTPException(status_code=400, detail="Неизвестная тема чата")
            if ch["type"] in {"channel", "group"} and mem["role"] not in {"owner", "admin"}:
                raise HTTPException(status_code=403, detail="Тему группы или канала могут менять только админы")
            if ch["type"] == "dm":
                for pid in _chat_member_ids(conn, chat_id):
                    if pid != user["id"] and _is_blocked(conn, user["id"], pid):
                        raise HTTPException(status_code=403, detail="Собеседник заблокирован")
            conn.execute("UPDATE chats SET theme=? WHERE id=?", (req.theme, chat_id))
            member_ids = _chat_member_ids(conn, chat_id)
            theme_event = (member_ids, {"type": "chat:theme", "chat_id": chat_id, "theme": req.theme})
        if req.pinned is not None:
            conn.execute("UPDATE chat_members SET pinned=? WHERE chat_id=? AND user_id=?", (1 if req.pinned else 0, chat_id, user["id"]))
            self_event = {"type": "chat:updated", "chat_id": chat_id, "pinned": bool(req.pinned)}
        if req.muted is not None:
            conn.execute("UPDATE chat_members SET muted=? WHERE chat_id=? AND user_id=?", (1 if req.muted else 0, chat_id, user["id"]))
            if self_event is None:
                self_event = {"type": "chat:updated", "chat_id": chat_id}
            self_event["muted"] = bool(req.muted)
        conn.commit()
    if meta_event:
        await hub.send_to_users(meta_event[0], meta_event[1])
    if theme_event:
        await hub.send_to_users(theme_event[0], theme_event[1])
    if self_event:
        await hub.send_to_users([user["id"]], self_event)
    return {"ok": True}


class PinMsgReq(BaseModel):
    message_id: Optional[int] = None


@app.post("/api/chats/{chat_id}/pin-message")
async def pin_chat_message(chat_id: int, req: PinMsgReq, user=Depends(get_current_user)):
    _assert_db_id(chat_id, detail="Чат не найден")
    with db_conn() as conn:
        ch = conn.execute("SELECT type FROM chats WHERE id=?", (chat_id,)).fetchone()
        if not ch:
            raise HTTPException(status_code=404, detail="Чат не найден")
        mem = _require_chat_member(conn, chat_id, user["id"])
        if ch["type"] in {"channel", "group"} and mem["role"] not in {"owner", "admin"}:
            raise HTTPException(status_code=403, detail="Закреплять сообщения в группе или канале могут только админы")
        if ch["type"] == "dm":
            for pid in _chat_member_ids(conn, chat_id):
                if pid != user["id"] and _is_blocked(conn, user["id"], pid):
                    raise HTTPException(status_code=403, detail="Собеседник заблокирован")
        pinned_msg = None
        if req.message_id is not None:
            _assert_db_id(req.message_id, detail="Сообщение не найдено")
            mrow = conn.execute(
                "SELECT * FROM messages WHERE id=? AND chat_id=? AND is_deleted=0",
                (req.message_id, chat_id),
            ).fetchone()
            if not mrow:
                raise HTTPException(status_code=404, detail="Сообщение не найдено")
            conn.execute("UPDATE chats SET pinned_msg_id=? WHERE id=?", (req.message_id, chat_id))
            pinned_msg = _enrich_message(conn, mrow, user["id"])
        else:
            conn.execute("UPDATE chats SET pinned_msg_id=NULL WHERE id=?", (chat_id,))
        member_ids = _chat_member_ids(conn, chat_id)
        conn.commit()
    await hub.send_to_users(member_ids, {"type": "chat:pinned_msg", "chat_id": chat_id, "pinned_message": _sanitize_broadcast(pinned_msg)})
    return {"pinned_message": pinned_msg}


@app.get("/api/chats/{chat_id}/messages")
def get_messages(
    chat_id: int,
    before_id: Optional[int] = Query(default=None, ge=1),
    limit: int = Query(default=50, ge=1, le=100),
    q: str = Query(default=""),
    user=Depends(get_current_user),
):
    _assert_db_id(chat_id, detail="Чат не найден")
    if before_id is not None:
        _assert_db_id(before_id, status_code=400, detail="Некорректный before_id")
    with db_conn() as conn:
        _require_chat_member(conn, chat_id, user["id"])
        q_clean = _escape_like(q.strip().casefold())
        if q_clean:
            rows = conn.execute(
                "SELECT * FROM messages WHERE chat_id=? AND is_deleted=0 AND u_lower(text) LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT ?",
                (chat_id, f"%{q_clean}%", limit),
            ).fetchall()
            has_more = False
        elif before_id is not None:
            rows = conn.execute(
                "SELECT * FROM messages WHERE chat_id=? AND is_deleted=0 AND id < ? ORDER BY id DESC LIMIT ?",
                (chat_id, before_id, limit + 1),
            ).fetchall()
            has_more = len(rows) > limit
            rows = rows[:limit]
        else:
            rows = conn.execute(
                "SELECT * FROM messages WHERE chat_id=? AND is_deleted=0 ORDER BY id DESC LIMIT ?",
                (chat_id, limit + 1),
            ).fetchall()
            has_more = len(rows) > limit
            rows = rows[:limit]

        rows = list(reversed(rows))
        msgs = [_enrich_message(conn, r, user["id"]) for r in rows]
        return {"messages": msgs, "has_more": has_more}


@app.delete("/api/chats/{chat_id}/messages")
async def clear_chat_messages(chat_id: int, user=Depends(get_current_user)):
    conn = get_conn()
    media_urls: List[str] = []
    try:
        ch = conn.execute("SELECT type FROM chats WHERE id=?", (chat_id,)).fetchone()
        if not ch:
            raise HTTPException(status_code=404, detail="Чат не найден")
        mem = _require_chat_member(conn, chat_id, user["id"])
        if ch["type"] != "dm" and mem["role"] not in {"owner", "admin"}:
            raise HTTPException(status_code=403, detail="Очистить историю группы или канала могут только админы")
        if ch["type"] == "dm":
            for pid in _chat_member_ids(conn, chat_id):
                if pid != user["id"] and _is_blocked(conn, user["id"], pid):
                    raise HTTPException(status_code=403, detail="Собеседник заблокирован")
        rows = conn.execute("SELECT media_url FROM messages WHERE chat_id=? AND is_deleted=0", (chat_id,)).fetchall()
        media_urls = [r["media_url"] for r in rows if r["media_url"]]
        conn.execute("UPDATE messages SET is_deleted=1, text='', media_url='' WHERE chat_id=?", (chat_id,))
        conn.execute("UPDATE chats SET pinned_msg_id=NULL WHERE id=?", (chat_id,))
        member_ids = _chat_member_ids(conn, chat_id)
        conn.commit()
    finally:
        conn.close()
    for url in media_urls:
        _remove_local_upload(url)
    await hub.send_to_users(member_ids, {"type": "chat:cleared", "chat_id": chat_id})
    return {"ok": True}


@app.post("/api/chats/{chat_id}/messages")
async def send_message(
    chat_id: int,
    kind: str = Form(default="text"),
    text: str = Form(default=""),
    reply_to_id: Optional[int] = Form(default=None),
    shared_post_id: Optional[int] = Form(default=None),
    duration_sec: int = Form(default=0),
    file: Optional[UploadFile] = File(default=None),
    user=Depends(get_current_user),
):
    if kind not in {"text", "image", "video", "voice", "video_note", "secret_image", "shared_post", "call"}:
        raise HTTPException(status_code=400, detail="Недопустимый тип сообщения")
    _check_user_rate(user["id"], "message", limit=60)
    clean_text = text.strip()[:4000]
    safe_duration = max(0, min(36000, int(duration_sec or 0)))

    conn = get_conn()
    try:
        chat = conn.execute("SELECT * FROM chats WHERE id=?", (chat_id,)).fetchone()
        if not chat:
            raise HTTPException(status_code=404, detail="Чат не найден")
        mem = _require_chat_member(conn, chat_id, user["id"])
        if chat["type"] == "dm":
            mids = _chat_member_ids(conn, chat_id)
            for peer_id in mids:
                if peer_id != user["id"] and _is_blocked(conn, user["id"], peer_id):
                    raise HTTPException(status_code=403, detail="Собеседник заблокирован")
        if chat["type"] == "channel" and mem["role"] not in {"owner", "admin"}:
            raise HTTPException(status_code=403, detail="В канал могут писать только админы")
        if reply_to_id is not None:
            r_ok = conn.execute(
                "SELECT 1 FROM messages WHERE id=? AND chat_id=? AND is_deleted=0",
                (reply_to_id, chat_id),
            ).fetchone()
            if not r_ok:
                raise HTTPException(status_code=400, detail="Сообщение для ответа не найдено в этом чате")
    finally:
        conn.close()

    media_url = ""
    actual_kind = kind
    if file and file.filename:
        is_secret = kind == "secret_image"
        allowed = (
            {"image"}
            if is_secret
            else {"video"}
            if kind == "video_note"
            else {"audio", "video"}
            if kind == "voice"
            else None
        )
        media_url, mtype = await _save_upload(file, "chat", private_secret=is_secret, allowed_types=allowed)
        if is_secret:
            actual_kind = "secret_image"
        elif kind == "video_note":
            actual_kind = "video_note"
        elif kind == "voice" or mtype == "audio":
            actual_kind = "voice"
        elif mtype == "video":
            actual_kind = "video"
        else:
            actual_kind = "image"
    elif kind in {"image", "video", "voice", "video_note", "secret_image"}:
        raise HTTPException(status_code=400, detail="Не прикреплён медиафайл")

    if actual_kind == "text" and not clean_text:
        raise HTTPException(status_code=400, detail="Пустое сообщение")
    if actual_kind == "call" and not clean_text:
        raise HTTPException(status_code=400, detail="Пустая запись о звонке")
    if actual_kind == "shared_post":
        if shared_post_id is None:
            raise HTTPException(status_code=400, detail="Не указан shared_post_id")
        _assert_db_id(shared_post_id, detail="Публикация не найдена")
        with db_conn() as pconn:
            if not pconn.execute("SELECT 1 FROM posts WHERE id=?", (shared_post_id,)).fetchone():
                raise HTTPException(status_code=404, detail="Публикация не найдена")

    now = int(time.time())
    conn = get_conn()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            INSERT INTO messages(chat_id, sender_id, kind, text, media_url, reply_to_id, shared_post_id, duration_sec, created_at)
            VALUES (?,?,?,?,?,?,?,?,?)
            """,
            (chat_id, user["id"], actual_kind, clean_text, media_url, reply_to_id, shared_post_id, safe_duration, now),
        )
        mid = cur.lastrowid
        cur.execute("UPDATE chats SET updated_at=? WHERE id=?", (now, chat_id))
        cur.execute("UPDATE chat_members SET last_read_msg_id=? WHERE chat_id=? AND user_id=?", (mid, chat_id, user["id"]))
        conn.commit()
        msg_row = conn.execute("SELECT * FROM messages WHERE id=?", (mid,)).fetchone()
        member_ids = _chat_member_ids(conn, chat_id)
        muted_rows = conn.execute("SELECT user_id FROM chat_members WHERE chat_id=? AND muted=1", (chat_id,)).fetchall()
        muted_ids = {r["user_id"] for r in muted_rows}
        push_targets = [m for m in member_ids if m != user["id"] and m not in muted_ids]
        chat_title = chat["title"] if chat["type"] in {"group", "channel"} else user["display_name"]
        msg_data = _enrich_message(conn, msg_row, user["id"])
    finally:
        conn.close()

    await hub.send_to_users(member_ids, {"type": "message:new", "chat_id": chat_id, "message": _sanitize_broadcast(msg_data)})
    if push_targets:
        _dispatch_web_push(
            push_targets,
            chat_title or user["display_name"],
            clean_text[:120] or "Новое сообщение",
            f"/chat/{chat_id}",
            f"chat-{chat_id}",
        )
    return {"message": msg_data}


class EditMsgReq(BaseModel):
    text: str


@app.patch("/api/messages/{message_id}")
async def edit_message(message_id: int, req: EditMsgReq, user=Depends(get_current_user)):
    _assert_db_id(message_id, detail="Сообщение не найдено")
    new_text = req.text.strip()[:4000]
    with db_conn() as conn:
        msg = conn.execute("SELECT * FROM messages WHERE id=? AND is_deleted=0", (message_id,)).fetchone()
        if not msg:
            raise HTTPException(status_code=404, detail="Сообщение не найдено")
        _require_chat_member(conn, msg["chat_id"], user["id"])
        if msg["sender_id"] != user["id"]:
            raise HTTPException(status_code=403, detail="Можно редактировать только свои сообщения")
        if msg["kind"] not in {"text", "image", "video"}:
            raise HTTPException(status_code=400, detail="Этот тип сообщения нельзя редактировать")
        if msg["kind"] == "text" and not new_text:
            raise HTTPException(status_code=400, detail="Текст не может быть пустым")
        now = int(time.time())
        conn.execute("UPDATE messages SET text=?, edited_at=? WHERE id=?", (new_text, now, message_id))
        member_ids = _chat_member_ids(conn, msg["chat_id"])
        conn.commit()
    await hub.send_to_users(
        member_ids,
        {"type": "message:edited", "chat_id": msg["chat_id"], "message_id": message_id, "text": new_text, "edited_at": now},
    )
    return {"ok": True, "text": new_text, "edited_at": now}


@app.delete("/api/messages/{message_id}")
async def delete_message(message_id: int, user=Depends(get_current_user)):
    conn = get_conn()
    unpinned = False
    media_url = ""
    try:
        msg = conn.execute("SELECT * FROM messages WHERE id=?", (message_id,)).fetchone()
        if not msg:
            raise HTTPException(status_code=404, detail="Сообщение не найдено")
        mem = _require_chat_member(conn, msg["chat_id"], user["id"])
        if msg["sender_id"] != user["id"] and mem["role"] not in {"owner", "admin"}:
            raise HTTPException(status_code=403, detail="Нет прав на удаление сообщения")
        media_url = msg["media_url"] or ""
        chat_row = conn.execute("SELECT pinned_msg_id FROM chats WHERE id=?", (msg["chat_id"],)).fetchone()
        unpinned = bool(chat_row and chat_row["pinned_msg_id"] == message_id)
        conn.execute("UPDATE messages SET is_deleted=1, text='', media_url='' WHERE id=?", (message_id,))
        conn.execute("UPDATE chats SET pinned_msg_id=NULL WHERE id=? AND pinned_msg_id=?", (msg["chat_id"], message_id))
        member_ids = _chat_member_ids(conn, msg["chat_id"])
        conn.commit()
    finally:
        conn.close()
    _remove_local_upload(media_url)
    await hub.send_to_users(
        member_ids,
        {"type": "message:deleted", "chat_id": msg["chat_id"], "message_id": message_id},
    )
    if unpinned:
        await hub.send_to_users(
            member_ids,
            {"type": "chat:pinned_msg", "chat_id": msg["chat_id"], "pinned_message": None},
        )
    return {"ok": True}


class ForwardReq(BaseModel):
    target_chat_id: int


@app.post("/api/messages/{message_id}/forward")
async def forward_message(message_id: int, req: ForwardReq, user=Depends(get_current_user)):
    _assert_db_id(message_id, detail="Сообщение не найдено")
    _assert_db_id(req.target_chat_id, detail="Чат не найден")
    with db_conn() as conn:
        orig = conn.execute("SELECT * FROM messages WHERE id=? AND is_deleted=0", (message_id,)).fetchone()
        if not orig:
            raise HTTPException(status_code=404, detail="Сообщение не найдено")
        _require_chat_member(conn, orig["chat_id"], user["id"])
        target_mem = _require_chat_member(conn, req.target_chat_id, user["id"])
        target_chat = conn.execute("SELECT * FROM chats WHERE id=?", (req.target_chat_id,)).fetchone()
        if not target_chat or (target_chat["type"] == "channel" and target_mem["role"] not in {"owner", "admin"}):
            raise HTTPException(status_code=403, detail="Нельзя пересылать в этот чат")
        if target_chat["type"] == "dm":
            for peer_id in _chat_member_ids(conn, req.target_chat_id):
                if peer_id != user["id"] and _is_blocked(conn, user["id"], peer_id):
                    raise HTTPException(status_code=403, detail="Собеседник заблокирован")
        if orig["kind"] == "secret_image":
            raise HTTPException(status_code=400, detail="Секретные 1× фото нельзя пересылать")

        fwd_story_id = orig["story_id"]
        if fwd_story_id:
            srow = conn.execute("SELECT close_friends_only FROM stories WHERE id=?", (fwd_story_id,)).fetchone()
            if not srow or bool(srow["close_friends_only"]):
                fwd_story_id = None

        orig_sender = conn.execute("SELECT display_name FROM users WHERE id=?", (orig["sender_id"],)).fetchone()
        fwd_name = orig["forwarded_from"] or (orig_sender["display_name"] if orig_sender else "Пользователь")
        now = int(time.time())
        cur = conn.cursor()
        cur.execute(
            """
            INSERT INTO messages(chat_id, sender_id, kind, text, media_url, shared_post_id, story_id, duration_sec, forwarded_from, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?)
            """,
            (
                req.target_chat_id,
                user["id"],
                orig["kind"],
                orig["text"],
                orig["media_url"],
                orig["shared_post_id"],
                fwd_story_id,
                orig["duration_sec"],
                fwd_name,
                now,
            ),
        )
        new_id = cur.lastrowid
        cur.execute("UPDATE chats SET updated_at=? WHERE id=?", (now, req.target_chat_id))
        cur.execute("UPDATE chat_members SET last_read_msg_id=? WHERE chat_id=? AND user_id=?", (new_id, req.target_chat_id, user["id"]))
        conn.commit()
        new_row = conn.execute("SELECT * FROM messages WHERE id=?", (new_id,)).fetchone()
        member_ids = _chat_member_ids(conn, req.target_chat_id)
        msg_data = _enrich_message(conn, new_row, user["id"])
    await hub.send_to_users(member_ids, {"type": "message:new", "chat_id": req.target_chat_id, "message": msg_data})
    return {"message": msg_data}


@app.post("/api/chats/{chat_id}/read")
async def mark_chat_read(chat_id: int, user=Depends(get_current_user)):
    conn = get_conn()
    try:
        _require_chat_member(conn, chat_id, user["id"])
        last = conn.execute("SELECT MAX(id) as max_id FROM messages WHERE chat_id=?", (chat_id,)).fetchone()
        max_id = last["max_id"] or 0
        conn.execute("UPDATE chat_members SET last_read_msg_id=? WHERE chat_id=? AND user_id=?", (max_id, chat_id, user["id"]))
        member_ids = _chat_member_ids(conn, chat_id)
        conn.commit()
    finally:
        conn.close()
    if bool(_row_get(user, "privacy_read_receipts", 1)):
        await hub.send_to_users(member_ids, {"type": "chat:read", "chat_id": chat_id, "user_id": user["id"], "last_read_msg_id": max_id})
    return {"ok": True, "last_read_msg_id": max_id}


class ReactReq(BaseModel):
    emoji: str


@app.post("/api/messages/{message_id}/react")
async def toggle_reaction(message_id: int, req: ReactReq, user=Depends(get_current_user)):
    _assert_db_id(message_id, detail="Сообщение не найдено")
    emoji = req.emoji.strip()[:16]
    if not emoji:
        raise HTTPException(status_code=400, detail="Пустая реакция")
    with db_conn() as conn:
        msg = conn.execute("SELECT chat_id FROM messages WHERE id=? AND is_deleted=0", (message_id,)).fetchone()
        if not msg:
            raise HTTPException(status_code=404, detail="Сообщение не найдено")
        _require_chat_member(conn, msg["chat_id"], user["id"])
        ch_type_row = conn.execute("SELECT type FROM chats WHERE id=?", (msg["chat_id"],)).fetchone()
        if ch_type_row and ch_type_row["type"] == "dm":
            for pid in _chat_member_ids(conn, msg["chat_id"]):
                if pid != user["id"] and _is_blocked(conn, user["id"], pid):
                    raise HTTPException(status_code=403, detail="Собеседник заблокирован")
        exists = conn.execute(
            "SELECT 1 FROM message_reactions WHERE message_id=? AND user_id=? AND emoji=?",
            (message_id, user["id"], emoji),
        ).fetchone()
        if exists:
            conn.execute(
                "DELETE FROM message_reactions WHERE message_id=? AND user_id=? AND emoji=?",
                (message_id, user["id"], emoji),
            )
        else:
            conn.execute(
                "INSERT OR IGNORE INTO message_reactions(message_id, user_id, emoji, created_at) VALUES (?,?,?,?)",
                (message_id, user["id"], emoji, int(time.time())),
            )
        conn.commit()
        rx_rows = conn.execute("SELECT emoji, user_id FROM message_reactions WHERE message_id=?", (message_id,)).fetchall()
        member_ids = _chat_member_ids(conn, msg["chat_id"])

    rx_map: Dict[str, List[int]] = {}
    for r in rx_rows:
        rx_map.setdefault(r["emoji"], []).append(r["user_id"])
    raw_rx = [{"emoji": em, "user_ids": uids} for em, uids in rx_map.items()]
    await hub.send_to_users(member_ids, {"type": "message:reaction", "chat_id": msg["chat_id"], "message_id": message_id, "reactions": raw_rx})
    return {"ok": True}


@app.post("/api/messages/{message_id}/burn")
async def burn_secret_message(message_id: int, user=Depends(get_current_user)):
    _assert_db_id(message_id, detail="Секретное фото не найдено")
    with db_conn() as conn:
        msg = conn.execute("SELECT * FROM messages WHERE id=? AND is_deleted=0", (message_id,)).fetchone()
        if not msg or msg["kind"] != "secret_image":
            raise HTTPException(status_code=404, detail="Секретное фото не найдено")
        _require_chat_member(conn, msg["chat_id"], user["id"])
        member_ids = _chat_member_ids(conn, msg["chat_id"])
        is_saved_chat = len(member_ids) == 1
        if not is_saved_chat and msg["sender_id"] == user["id"]:
            raise HTTPException(status_code=403, detail="Одноразовое фото может открыть только получатель")

        if msg["is_burned"]:
            return {"media_url": "", "burned": True}

        raw_url = msg["media_url"] or ""
        cur = conn.cursor()
        cur.execute(
            "UPDATE messages SET is_burned=1, media_url='' WHERE id=? AND is_burned=0 AND kind='secret_image' AND is_deleted=0",
            (message_id,),
        )
        conn.commit()
        if cur.rowcount != 1:
            return {"media_url": "", "burned": True}

    returned_url = raw_url
    if raw_url.startswith("secret://"):
        fname = raw_url.replace("secret://", "", 1)
        secret_path = (SECRET_MEDIA_DIR / fname).resolve()
        if secret_path.parent == SECRET_MEDIA_DIR.resolve() and secret_path.exists():
            mime = mimetypes.guess_type(secret_path.name)[0] or "image/jpeg"
            raw_bytes = await asyncio.to_thread(secret_path.read_bytes)
            b64 = base64.b64encode(raw_bytes).decode("ascii")
            returned_url = f"data:{mime};base64,{b64}"
            try:
                secret_path.unlink(missing_ok=True)
            except Exception:
                pass
        else:
            returned_url = ""

    await hub.send_to_users(member_ids, {"type": "message:burned", "chat_id": msg["chat_id"], "message": None, "message_id": message_id})
    return {"media_url": returned_url, "burned": True}


# -------------------- WebSocket Endpoint (Realtime + WebRTC Calls + Watch Together) --------------------
def _parse_safe_int(value) -> Optional[int]:
    if isinstance(value, bool) or value is None:
        return None
    try:
        iv = int(value)
    except (TypeError, ValueError):
        return None
    if iv < 1 or iv > MAX_SQLITE_ID:
        return None
    return iv


def _is_ws_origin_allowed(ws: WebSocket) -> bool:
    origin = (ws.headers.get("origin") or "").strip().rstrip("/")
    if not origin:
        return True
    if origin in _cors_origins:
        return True
    try:
        parsed_origin = urlparse(origin)
        ws_host = (ws.headers.get("host") or "").strip().lower()
        return bool(parsed_origin.netloc and parsed_origin.netloc.lower() == ws_host)
    except Exception:
        return False


@app.websocket("/ws")
async def websocket_endpoint(
    ws: WebSocket,
    ticket: str = Query(default=""),
    token: str = Query(default=""),
):
    if not _is_ws_origin_allowed(ws):
        await ws.accept()
        await ws.close(code=4003)
        return

    is_ticket = bool(ticket)
    payload = verify_action_token(ticket, "ws_ticket") if is_ticket else verify_token(token)
    if not payload:
        await ws.accept()
        await ws.close(code=4001)
        return
    uid = payload["uid"]
    sid = payload.get("sid")
    with db_conn() as conn_check:
        if is_ticket:
            try:
                _consume_action_jti(conn_check, payload)
            except HTTPException:
                await ws.accept()
                await ws.close(code=4001)
                return
        urow = conn_check.execute("SELECT username, token_version, created_at FROM users WHERE id=?", (uid,)).fetchone()
        session_ok = True
        if sid:
            srow = conn_check.execute(
                "SELECT revoked FROM user_sessions WHERE id=? AND user_id=?",
                (sid, uid),
            ).fetchone()
            session_ok = bool(srow and int(srow["revoked"] or 0) == 0)
    if (
        not urow
        or not session_ok
        or (payload.get("u") is not None and payload.get("u") != urow["username"])
        or int(payload.get("tv", 0)) != int(_row_get(urow, "token_version", 0) or 0)
        or ("iat" in payload and int(payload["iat"]) < int(urow["created_at"]))
    ):
        await ws.accept()
        await ws.close(code=4001)
        return

    await hub.connect(uid, ws, session_id=sid)
    try:
        while True:
            raw = await ws.receive_text()
            if len(raw) > 262144:
                continue
            try:
                data = json.loads(raw)
            except Exception:
                continue
            if not isinstance(data, dict):
                continue
            ev_type = data.get("type")

            if ev_type == "typing":
                cid = _parse_safe_int(data.get("chat_id"))
                is_typing = bool(data.get("is_typing"))
                if cid:
                    def _typing_lookup():
                        with db_conn() as conn:
                            if conn.execute("SELECT 1 FROM chat_members WHERE chat_id=? AND user_id=?", (cid, uid)).fetchone():
                                u = conn.execute("SELECT display_name, privacy_typing FROM users WHERE id=?", (uid,)).fetchone()
                                if u and int(_row_get(u, "privacy_typing", 1)) == 0:
                                    return None, ""
                                mids = [m for m in _chat_member_ids(conn, cid) if m != uid and not _is_blocked(conn, uid, m)]
                                return mids, (u["display_name"] if u else "")
                            return None, ""
                    mids, dname = await asyncio.to_thread(_typing_lookup)
                    if mids is not None:
                        await hub.send_to_users(mids, {
                            "type": "typing",
                            "chat_id": cid,
                            "user_id": uid,
                            "display_name": dname,
                            "is_typing": is_typing,
                        })

            elif ev_type in {"call:pcm", "call:vframe", "call:vack", "call:vstate", "call:reoffer", "call:reanswer", "call:ice"}:
                tid_int = _parse_safe_int(data.get("target_user_id"))
                if not tid_int or tid_int == uid:
                    continue
                pair_key = frozenset((uid, tid_int))
                call_info = hub.active_calls.get(pair_key)
                if not call_info:
                    continue
                if ev_type != "call:ice" and call_info.get("status") != "active":
                    continue

                if ev_type == "call:pcm":
                    pcm = data.get("d")
                    if isinstance(pcm, str) and len(pcm) <= 32000:
                        sr = data.get("sr", 24000)
                        safe_sr = int(sr) if isinstance(sr, (int, float)) and math.isfinite(float(sr)) else 24000
                        await hub.send_to_users([tid_int], {
                            "type": "call:pcm",
                            "from_user_id": uid,
                            "d": pcm,
                            "sr": safe_sr,
                        })
                elif ev_type == "call:vframe":
                    frame_data = data.get("d")
                    if isinstance(frame_data, str) and len(frame_data) <= 120000 and frame_data.startswith(("data:image/webp;base64,", "data:image/jpeg;base64,", "data:image/png;base64,")):
                        await hub.send_to_users([tid_int], {
                            "type": "call:vframe",
                            "from_user_id": uid,
                            "d": frame_data,
                        })
                elif ev_type == "call:vack":
                    await hub.send_to_users([tid_int], {"type": "call:vack", "from_user_id": uid})
                elif ev_type == "call:vstate":
                    await hub.send_to_users([tid_int], {
                        "type": "call:vstate",
                        "from_user_id": uid,
                        "video_on": bool(data.get("video_on", False)),
                    })
                elif ev_type in {"call:reoffer", "call:reanswer"}:
                    out = {"type": ev_type, "from_user_id": uid}
                    if "offer" in data:
                        out["offer"] = data["offer"]
                    if "answer" in data:
                        out["answer"] = data["answer"]
                    await hub.send_to_users([tid_int], out)
                elif ev_type == "call:ice":
                    if data.get("candidate") and len(raw) <= 8192:
                        await hub.send_to_users([tid_int], {
                            "type": "call:ice",
                            "from_user_id": uid,
                            "candidate": data["candidate"],
                        })

            elif ev_type in {"call:offer", "call:answer", "call:reject", "call:end"}:
                tid_int = _parse_safe_int(data.get("target_user_id"))
                if not tid_int or tid_int == uid:
                    continue
                pair_key = frozenset((uid, tid_int))

                def _call_lookup():
                    with db_conn() as conn:
                        u = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
                        target_u = conn.execute("SELECT * FROM users WHERE id=?", (tid_int,)).fetchone()
                        blocked_flag = _is_blocked(conn, uid, tid_int)
                        allowed_flag = True if ev_type != "call:offer" else _check_privacy_rule(conn, target_u, uid, "privacy_calls")
                        brief = _user_brief(u, tid_int, conn) if u else None
                        return blocked_flag, allowed_flag, brief

                blocked, allowed_call, from_brief = await asyncio.to_thread(_call_lookup)
                if blocked or not allowed_call:
                    if ev_type == "call:offer":
                        await hub.send_to_users([uid], {"type": "call:reject", "from_user_id": tid_int, "reason": "blocked" if blocked else "privacy"})
                    hub.active_calls.pop(pair_key, None)
                    continue

                if ev_type == "call:offer":
                    hub.active_calls[pair_key] = {"caller": uid, "callee": tid_int, "status": "ringing", "updated_at": time.time()}
                elif ev_type == "call:answer":
                    call_info = hub.active_calls.get(pair_key)
                    if not call_info or call_info.get("callee") != uid:
                        continue
                    call_info["status"] = "active"
                    call_info["updated_at"] = time.time()
                    await hub.send_to_users([uid], {"type": "call:answered_elsewhere", "from_user_id": tid_int}, exclude_ws=ws)
                elif ev_type in {"call:reject", "call:end"}:
                    if pair_key not in hub.active_calls:
                        continue
                    hub.active_calls.pop(pair_key, None)
                    if ev_type == "call:reject":
                        await hub.send_to_users([uid], {"type": "call:answered_elsewhere", "from_user_id": tid_int}, exclude_ws=ws)

                out = {
                    "type": ev_type,
                    "from_user_id": uid,
                    "from_user": from_brief,
                }
                if "video" in data:
                    out["video"] = bool(data["video"])
                if "offer" in data:
                    out["offer"] = data["offer"]
                if "answer" in data:
                    out["answer"] = data["answer"]
                if "reason" in data and isinstance(data["reason"], str):
                    out["reason"] = data["reason"][:32]
                await hub.send_to_users([tid_int], out)

            elif ev_type in {"watch:start", "watch:sync", "watch:react", "watch:end"}:
                cid = _parse_safe_int(data.get("chat_id"))
                if cid:
                    def _watch_lookup():
                        with db_conn() as conn:
                            mem = conn.execute("SELECT role FROM chat_members WHERE chat_id=? AND user_id=?", (cid, uid)).fetchone()
                            ch = conn.execute("SELECT type FROM chats WHERE id=?", (cid,)).fetchone()
                            if mem and ch and not (ch["type"] == "channel" and mem["role"] not in {"owner", "admin"}):
                                mids = [m for m in _chat_member_ids(conn, cid) if m != uid and not _is_blocked(conn, uid, m)]
                                u = conn.execute("SELECT display_name FROM users WHERE id=?", (uid,)).fetchone()
                                return mids, (u["display_name"] if u else "")
                            return None, ""
                    mids, dname = await asyncio.to_thread(_watch_lookup)
                    if mids is not None:
                        out = {
                            "type": ev_type,
                            "chat_id": cid,
                            "from_user_id": uid,
                            "from_name": dname,
                        }
                        if isinstance(data.get("index"), int) and not isinstance(data.get("index"), bool):
                            out["index"] = data["index"]
                        if isinstance(data.get("post_id"), int) and not isinstance(data.get("post_id"), bool):
                            out["post_id"] = data["post_id"]
                        if isinstance(data.get("paused"), bool):
                            out["paused"] = data["paused"]
                        tval = data.get("time")
                        if isinstance(tval, (int, float)) and not isinstance(tval, bool) and math.isfinite(float(tval)):
                            out["time"] = max(0.0, float(tval))
                        if isinstance(data.get("emoji"), str):
                            out["emoji"] = data["emoji"][:12]
                        await hub.send_to_users(mids, out)

            elif ev_type == "ping":
                await hub._safe_send_raw(uid, ws, '{"type":"pong"}')
    except WebSocketDisconnect:
        await hub.disconnect(uid, ws)
    except Exception:
        await hub.disconnect(uid, ws)


# -------------------- WebRTC TURN / ICE & Web Push API --------------------
@app.get("/api/rtc/ice-servers")
def get_rtc_ice_servers(user=Depends(get_current_user)):
    ice_servers: List[dict] = [
        {"urls": "stun:stun.l.google.com:19302"},
        {"urls": "stun:stun1.l.google.com:19302"},
        {"urls": "stun:stun.cloudflare.com:3478"},
    ]
    custom_turn = False
    raw_json = (os.environ.get("QUKI_ICE_SERVERS_JSON") or "").strip()
    if raw_json:
        try:
            parsed = json.loads(raw_json)
            if isinstance(parsed, list) and parsed:
                ice_servers.extend(parsed)
                custom_turn = True
        except Exception:
            pass
    if not custom_turn:
        raw_urls = (os.environ.get("QUKI_TURN_URLS") or "").strip()
        if raw_urls:
            urls = [u.strip() for u in raw_urls.split(",") if u.strip()]
            secret = (os.environ.get("QUKI_TURN_SECRET") or "").strip()
            uname = (os.environ.get("QUKI_TURN_USERNAME") or "").strip()
            cred = (os.environ.get("QUKI_TURN_CREDENTIAL") or "").strip()
            if urls and secret:
                ts_user = f"{int(time.time()) + 3600}:{user['id']}"
                hmac_cred = base64.b64encode(
                    hmac.new(secret.encode("utf-8"), ts_user.encode("utf-8"), hashlib.sha1).digest()
                ).decode("ascii")
                ice_servers.append({"urls": urls, "username": ts_user, "credential": hmac_cred})
                custom_turn = True
            elif urls and uname and cred:
                ice_servers.append({"urls": urls, "username": uname, "credential": cred})
                custom_turn = True
    if not custom_turn:
        ice_servers.extend([
            {"urls": "turn:openrelay.metered.ca:80", "username": "openrelayproject", "credential": "openrelayproject"},
            {"urls": "turn:openrelay.metered.ca:443", "username": "openrelayproject", "credential": "openrelayproject"},
            {"urls": "turn:openrelay.metered.ca:443?transport=tcp", "username": "openrelayproject", "credential": "openrelayproject"},
            {"urls": "turns:openrelay.metered.ca:443", "username": "openrelayproject", "credential": "openrelayproject"},
        ])
    return {"iceServers": ice_servers, "custom_turn": custom_turn}


@app.get("/api/push/vapid-public-key")
def get_vapid_public_key():
    pub, priv, _ = _vapid_config()
    return {"enabled": bool(pub and priv and webpush is not None), "public_key": pub}


class PushSubReq(BaseModel):
    endpoint: str
    p256dh: str
    auth: str


@app.post("/api/push/subscribe")
def push_subscribe(req: PushSubReq, request: Request, user=Depends(get_current_user)):
    ep = (req.endpoint or "").strip()
    p256 = (req.p256dh or "").strip()
    auth_key = (req.auth or "").strip()
    if not ep.startswith("https://") or not p256 or not auth_key:
        raise HTTPException(status_code=400, detail="Некорректная push-подписка")
    ua = (request.headers.get("user-agent") or "")[:240]
    now = int(time.time())
    with db_conn() as conn:
        conn.execute(
            """
            INSERT INTO push_subscriptions(user_id, endpoint, p256dh, auth, user_agent, created_at)
            VALUES (?,?,?,?,?,?)
            ON CONFLICT(endpoint) DO UPDATE SET
                user_id=excluded.user_id,
                p256dh=excluded.p256dh,
                auth=excluded.auth,
                user_agent=excluded.user_agent
            """,
            (user["id"], ep[:1000], p256[:256], auth_key[:256], ua, now),
        )
        conn.commit()
    return {"ok": True}


class PushUnsubReq(BaseModel):
    endpoint: str


@app.delete("/api/push/subscribe")
def push_unsubscribe(req: PushUnsubReq, user=Depends(get_current_user)):
    ep = (req.endpoint or "").strip()
    if ep:
        with db_conn() as conn:
            conn.execute("DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=?", (user["id"], ep))
            conn.commit()
    return {"ok": True}


# -------------------- Authenticated Uploads, Static & SPA Routes --------------------
@app.get("/uploads/{subdir}/{filename:path}")
def serve_upload(subdir: str, filename: str, request: Request):
    if subdir not in {"avatars", "posts", "stories", "chat", "seed"}:
        raise HTTPException(status_code=404, detail="Not found")
    base = (UPLOADS_DIR / subdir).resolve()
    target = (base / filename).resolve()
    if not target.is_relative_to(base) or not target.is_file():
        raise HTTPException(status_code=404, detail="Not found")
    if subdir in {"avatars", "posts", "seed"}:
        return FileResponse(target, headers={"Cache-Control": "public, max-age=86400"})

    # Private media (chat / stories) requires authentication + ACL check
    auth_hdr = request.headers.get("authorization", "")
    token = auth_hdr.split(" ", 1)[1].strip() if auth_hdr.startswith("Bearer ") else (request.cookies.get("quki_media_auth") or "")
    user = _authenticate_token(token)
    if not user:
        raise HTTPException(status_code=401, detail="Требуется авторизация")
    uid = user["id"]
    url_path = f"/uploads/{subdir}/{filename}"
    with db_conn() as conn:
        if subdir == "chat":
            chat_rows = conn.execute(
                "SELECT DISTINCT chat_id FROM messages WHERE media_url=? AND is_deleted=0",
                (url_path,),
            ).fetchall()
            if not chat_rows:
                raise HTTPException(status_code=404, detail="Not found")
            allowed = any(
                conn.execute(
                    "SELECT 1 FROM chat_members WHERE chat_id=? AND user_id=?",
                    (r["chat_id"], uid),
                ).fetchone()
                is not None
                for r in chat_rows
            )
            if not allowed:
                raise HTTPException(status_code=403, detail="Нет доступа")
        else:
            srow = conn.execute("SELECT * FROM stories WHERE media_url=? ORDER BY id DESC LIMIT 1", (url_path,)).fetchone()
            if not srow:
                raise HTTPException(status_code=404, detail="Not found")
            allowed = srow["user_id"] == uid
            if not allowed:
                in_reply_chat = conn.execute(
                    """
                    SELECT 1 FROM messages m
                    JOIN chat_members cm ON cm.chat_id = m.chat_id
                    WHERE m.story_id=? AND m.is_deleted=0 AND cm.user_id=?
                    LIMIT 1
                    """,
                    (srow["id"], uid),
                ).fetchone() is not None
                if in_reply_chat:
                    allowed = True
            if not allowed:
                owner = conn.execute("SELECT * FROM users WHERE id=?", (srow["user_id"],)).fetchone()
                if (
                    owner
                    and not _is_blocked(conn, uid, srow["user_id"])
                    and _check_privacy_rule(conn, owner, uid, "privacy_stories")
                    and (not srow["close_friends_only"] or _is_close_friend(conn, srow["user_id"], uid))
                ):
                    allowed = True
            if not allowed:
                raise HTTPException(status_code=403, detail="Нет доступа")
    return FileResponse(target, headers={"Cache-Control": "private, max-age=3600"})


if (DIST_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(DIST_DIR / "assets")), name="assets")
elif ASSETS_DIR.exists():
    app.mount("/assets", StaticFiles(directory=str(ASSETS_DIR)), name="assets")


@app.get("/sw.js")
def service_worker():
    p = DIST_DIR / "sw.js"
    if not p.exists():
        p = ROOT_DIR / "client" / "public" / "sw.js"
    if not p.exists():
        raise HTTPException(status_code=404, detail="Not found")
    return FileResponse(
        p,
        media_type="application/javascript",
        headers={"Service-Worker-Allowed": "/", "Cache-Control": "no-cache"},
    )


@app.get("/manifest.json")
def manifest():
    p = DIST_DIR / "manifest.json"
    if not p.exists():
        raise HTTPException(status_code=503, detail="Frontend not built. Run: cd client && npm run build")
    return FileResponse(p)


def _render_index_with_og(request: Request, full_path: str):
    index_path = DIST_DIR / "index.html"
    if not index_path.exists():
        return PlainTextResponse("Frontend not built. Run: cd client && npm run build", status_code=503)
    clean = (full_path or "").strip("/")
    og_meta = None
    origin = str(request.base_url).rstrip("/")

    post_m = re.match(r"^(?:post|p)/(\d+)$", clean)
    user_m = re.match(r"^u/([^/]+)$", clean)
    if post_m:
        pid = int(post_m.group(1))
        if 1 <= pid <= MAX_SQLITE_ID:
            with db_conn() as conn:
                prow = conn.execute(
                    "SELECT p.id, p.caption, p.media_url, p.media_type, u.username, u.display_name FROM posts p JOIN users u ON u.id=p.user_id WHERE p.id=?",
                    (pid,),
                ).fetchone()
                if prow:
                    img = prow["media_url"] if prow["media_type"] == "image" else "/assets/icon-512.png"
                    abs_img = img if img.startswith("http") else f"{origin}{img}"
                    og_meta = {
                        "type": "article",
                        "title": f"{prow['display_name']} (@{prow['username']}) в Quki",
                        "description": (prow["caption"] or "Публикация в Quki Messenger")[:180],
                        "image": abs_img,
                        "url": f"{origin}/post/{pid}",
                    }
    elif user_m:
        uname = user_m.group(1).strip().lower()
        with db_conn() as conn:
            urow = conn.execute(
                "SELECT username, display_name, bio, avatar_url FROM users WHERE lower(username)=?",
                (uname,),
            ).fetchone()
            if urow:
                av = urow["avatar_url"] or "/assets/icon-512.png"
                abs_av = av if av.startswith("http") else f"{origin}{av}"
                og_meta = {
                    "type": "profile",
                    "title": f"{urow['display_name']} (@{urow['username']}) · Quki",
                    "description": (urow["bio"] or "Профиль в Quki Messenger")[:180],
                    "image": abs_av,
                    "url": f"{origin}/u/{urow['username']}",
                }

    if not og_meta:
        return FileResponse(index_path)

    page = index_path.read_text(encoding="utf-8")
    t_esc = html.escape(og_meta["title"], quote=True)
    d_esc = html.escape(og_meta["description"], quote=True)
    i_esc = html.escape(og_meta["image"], quote=True)
    u_esc = html.escape(og_meta["url"], quote=True)
    ty_esc = html.escape(og_meta["type"], quote=True)
    og_tags = (
        f'<meta property="og:site_name" content="Quki" />\n'
        f'    <meta property="og:type" content="{ty_esc}" />\n'
        f'    <meta property="og:title" content="{t_esc}" />\n'
        f'    <meta property="og:description" content="{d_esc}" />\n'
        f'    <meta property="og:image" content="{i_esc}" />\n'
        f'    <meta property="og:url" content="{u_esc}" />\n'
        f'    <meta name="twitter:card" content="summary_large_image" />\n'
        f'    <meta name="twitter:title" content="{t_esc}" />\n'
        f'    <meta name="twitter:description" content="{d_esc}" />\n'
        f'    <meta name="twitter:image" content="{i_esc}" />'
    )
    page = re.sub(r"<title>.*?</title>", f"<title>{t_esc}</title>", page, count=1, flags=re.S)
    page = re.sub(r'\s*<meta\s+(?:property="og:[^"]*"|name="twitter:[^"]*")[^>]*/>', "", page)
    page = page.replace("</head>", f"    {og_tags}\n  </head>", 1)
    return HTMLResponse(content=page)


@app.get("/")
def index():
    p = DIST_DIR / "index.html"
    if not p.exists():
        return PlainTextResponse("Frontend not built. Run: cd client && npm run build", status_code=503)
    return FileResponse(p)


@app.get("/{full_path:path}")
def spa_fallback(request: Request, full_path: str):
    if full_path in {"api", "ws"} or full_path.startswith(("api/", "ws/", "uploads/", "assets/")):
        raise HTTPException(status_code=404, detail="Not found")
    return _render_index_with_og(request, full_path)
