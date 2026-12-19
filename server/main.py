import asyncio
import base64
import json
import mimetypes
import os
import re
import secrets
import shutil
import time
from collections import defaultdict
from pathlib import Path
from typing import Dict, List, Optional, Set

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
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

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
from .db import DATA_DIR, ROOT_DIR, get_conn, init_db
from .otp import (
    generate_initials_avatar,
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
UPLOADS_DIR = Path(os.environ.get("QUKI_UPLOADS_DIR", str(BUNDLED_UPLOADS_DIR)))
SECRET_MEDIA_DIR = DATA_DIR / "secret_media"
WEB_DIR = ROOT_DIR / "web"
ASSETS_DIR = WEB_DIR / "assets"
DIST_DIR = ROOT_DIR / "client" / "dist"

UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
SECRET_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
ASSETS_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
ALLOWED_VIDEO_EXTS = {".mp4", ".webm", ".mov", ".m4v"}
ALLOWED_AUDIO_EXTS = {".webm", ".ogg", ".mp3", ".wav", ".m4a", ".mp4", ".aac"}
ALLOWED_ALL_EXTS = ALLOWED_IMAGE_EXTS | ALLOWED_VIDEO_EXTS | ALLOWED_AUDIO_EXTS

_cors_origins = [
    "http://127.0.0.1:8000",
    "http://localhost:8000",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
]
if os.environ.get("RENDER_EXTERNAL_URL"):
    _cors_origins.append(os.environ["RENDER_EXTERNAL_URL"].rstrip("/"))
if os.environ.get("CORS_ORIGINS"):
    _cors_origins.extend([o.strip().rstrip("/") for o in os.environ["CORS_ORIGINS"].split(",") if o.strip()])

app = FastAPI(title="Quki Messenger API", version="3.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def _upload_security_headers(request: Request, call_next):
    resp = await call_next(request)
    if request.url.path.startswith("/uploads/"):
        resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp


_AUTH_RATE_BUCKETS: Dict[str, List[float]] = defaultdict(list)


def _check_auth_rate(request: Request, limit: int = 20, window_sec: float = 60.0):
    ip = (request.client.host if request.client else "") or "unknown"
    route = ""
    try:
        route = getattr(request, "url", None).path if getattr(request, "url", None) else ""
    except Exception:
        route = ""
    key = f"{ip}:{route}" if route else ip
    now = time.monotonic()
    bucket = [t for t in _AUTH_RATE_BUCKETS[key] if now - t < window_sec]
    if len(bucket) >= limit:
        _AUTH_RATE_BUCKETS[key] = bucket
        raise HTTPException(status_code=429, detail="Слишком много попыток — подождите минуту")
    bucket.append(now)
    _AUTH_RATE_BUCKETS[key] = bucket


# -------------------- WebSocket Connection Hub --------------------
class ConnectionHub:
    def __init__(self):
        self.user_sockets: Dict[int, Set[WebSocket]] = {}

    async def connect(self, user_id: int, ws: WebSocket):
        await ws.accept()
        was_online = bool(self.user_sockets.get(user_id))
        self.user_sockets.setdefault(user_id, set()).add(ws)
        await self._safe_send_raw(
            user_id,
            ws,
            json.dumps({"type": "presence:init", "online_user_ids": list(self.user_sockets.keys())}, ensure_ascii=False),
        )
        if not was_online:
            await self.broadcast_all({"type": "presence:update", "user_id": user_id, "online": True})

    async def disconnect(self, user_id: int, ws: WebSocket):
        sockets = self.user_sockets.get(user_id)
        if sockets and ws in sockets:
            sockets.remove(ws)
        if sockets is not None and len(sockets) == 0:
            self.user_sockets.pop(user_id, None)
            now = int(time.time())
            conn = get_conn()
            try:
                conn.execute("UPDATE users SET last_seen=? WHERE id=?", (now, user_id))
                conn.commit()
            finally:
                conn.close()
            if not self.is_online(user_id):
                await self.broadcast_all({"type": "presence:update", "user_id": user_id, "online": False, "last_seen": now})

    def is_online(self, user_id: int) -> bool:
        return bool(self.user_sockets.get(user_id))

    async def _safe_send_raw(self, user_id: int, ws: WebSocket, raw_text: str):
        try:
            await asyncio.wait_for(ws.send_text(raw_text), timeout=2.0)
        except Exception:
            sockets = self.user_sockets.get(user_id)
            if sockets and ws in sockets:
                sockets.discard(ws)

    async def _safe_send(self, ws: WebSocket, data: dict):
        try:
            await asyncio.wait_for(ws.send_text(json.dumps(data, ensure_ascii=False)), timeout=2.0)
        except Exception:
            pass

    async def send_to_users(self, user_ids: List[int], data: dict):
        raw_text = json.dumps(data, ensure_ascii=False)
        tasks = []
        for uid in set(user_ids):
            for ws in list(self.user_sockets.get(uid, [])):
                tasks.append(self._safe_send_raw(uid, ws, raw_text))
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)

    async def broadcast_all(self, data: dict):
        await self.send_to_users(list(self.user_sockets.keys()), data)


hub = ConnectionHub()


@app.on_event("startup")
def on_startup():
    # If using a mounted persistent disk for uploads, copy bundled seed artwork on first boot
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


@app.get("/healthz")
def healthz():
    return {"status": "ok", "app": "quki"}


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

    if viewer_id is not None and viewer_id != uid:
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
        data["first_name"] = _row_get(row, "first_name", "") or ""
        data["last_name"] = _row_get(row, "last_name", "") or ""
        data["phone"] = _row_get(row, "phone", "") or ""
        data["email"] = _row_get(row, "email", "") or ""
        data["is_dev"] = bool(_row_get(row, "is_dev", 0))
    return data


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


def get_current_user(authorization: Optional[str] = Header(default=None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Требуется авторизация")
    token = authorization.split(" ", 1)[1].strip()
    payload = verify_token(token)
    if not payload:
        raise HTTPException(status_code=401, detail="Недействительный токен")
    conn = get_conn()
    user = conn.execute("SELECT * FROM users WHERE id=?", (payload["uid"],)).fetchone()
    conn.close()
    if not user:
        raise HTTPException(status_code=401, detail="Пользователь не найден")
    return dict(user)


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


def _remove_local_upload(url: str) -> None:
    if not url or not url.startswith("/uploads/") or url.startswith("/uploads/seed/"):
        return
    try:
        rel = url[len("/uploads/"):]
        target = (UPLOADS_DIR / rel).resolve()
        if str(target).startswith(str(UPLOADS_DIR.resolve())) and target.is_file():
            target.unlink(missing_ok=True)
    except Exception:
        pass


def _close_friend_ids(conn, owner_id: int) -> List[int]:
    return [r["friend_id"] for r in conn.execute("SELECT friend_id FROM close_friends WHERE user_id=?", (owner_id,)).fetchall()]


async def _save_upload(upload: UploadFile, subdir: str, private_secret: bool = False) -> tuple[str, str]:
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

    # Verify, strip EXIF/GPS, and optimize ALL raster image uploads in a worker thread
    if mtype == "image" and ext in {".jpg", ".jpeg", ".png", ".webp"}:
        try:
            content = await asyncio.to_thread(_process_uploaded_image, content, subdir)
            ext = ".jpg"
        except Exception:
            raise HTTPException(status_code=400, detail="Повреждённое или недопустимое изображение")

    safe_name = f"{int(time.time())}_{secrets.token_hex(6)}{ext}"
    if private_secret:
        SECRET_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
        dest = SECRET_MEDIA_DIR / safe_name
        dest.write_bytes(content)
        return f"secret://{safe_name}", mtype

    target_dir = UPLOADS_DIR / subdir
    target_dir.mkdir(parents=True, exist_ok=True)
    dest = target_dir / safe_name
    dest.write_bytes(content)
    return f"/uploads/{subdir}/{safe_name}", mtype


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
        "author": _user_brief(author) if author else None,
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
        srow = conn.execute(
            "SELECT s.id, s.media_url, s.media_type, s.caption, u.username, u.display_name, u.avatar_url FROM stories s JOIN users u ON u.id=s.user_id WHERE s.id=?",
            (row["story_id"],),
        ).fetchone()
        if srow:
            story_preview = dict(srow)

    other_read = conn.execute(
        "SELECT 1 FROM chat_members WHERE chat_id=? AND user_id!=? AND last_read_msg_id>=?",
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
        "sender": _user_brief(sender) if sender else None,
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
    conn.execute(
        "UPDATE verification_codes SET used=1 WHERE target=? AND channel=? AND purpose=? AND used=0",
        (target, channel, purpose),
    )
    code = generate_otp_code()
    code_hash = hash_otp(code, target, purpose)
    conn.execute(
        "INSERT INTO verification_codes(target, channel, purpose, code_hash, attempts, expires_at, used, created_at) VALUES (?,?,?,?,0,?,0,?)",
        (target, channel, purpose, code_hash, now + 600, now),
    )
    conn.commit()
    mode, delivered = send_otp(channel, target, code, purpose)
    res = {
        "sent": True,
        "channel": channel,
        "delivery_mode": mode,
        "masked_target": mask_phone(target) if channel == "phone" else mask_email(target),
        "expires_in": 600,
        "cooldown": 30,
        "dev_mode": not delivered,
    }
    if not delivered:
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


class DevLoginReq(BaseModel):
    email: str
    password: str


class ForgotSendReq(BaseModel):
    identifier: str


class ForgotVerifyReq(BaseModel):
    target: str
    channel: str
    code: str


class ForgotResetReq(BaseModel):
    reset_proof: str
    new_password: str


@app.get("/api/demo-accounts")
def get_demo_accounts():
    return {"accounts": []}


@app.get("/api/auth/check-username")
def check_username(username: str = Query(default="")):
    clean = normalize_username(username)
    err = username_error(clean)
    if err:
        return {"username": clean, "valid": False, "available": False, "reason": err}
    conn = get_conn()
    try:
        taken = conn.execute(
            "SELECT 1 FROM users WHERE lower(username)=?", (clean,)
        ).fetchone() is not None
    finally:
        conn.close()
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
    conn = get_conn()
    try:
        if conn.execute("SELECT 1 FROM users WHERE phone=?", (phone,)).fetchone():
            raise HTTPException(status_code=409, detail="Этот номер уже зарегистрирован")
    finally:
        conn.close()
    return {"ok": True, "phone": phone}


@app.post("/api/auth/register/check-email")
def register_check_email(req: EmailReq, request: Request):
    _check_auth_rate(request, limit=30)
    email = normalize_email(req.email)
    if not is_valid_email(email):
        raise HTTPException(status_code=400, detail="Введите корректную почту")
    conn = get_conn()
    try:
        if conn.execute("SELECT 1 FROM users WHERE lower(email)=?", (email,)).fetchone():
            raise HTTPException(status_code=409, detail="Эта почта уже зарегистрирована")
    finally:
        conn.close()
    return {"ok": True, "email": email}


@app.post("/api/auth/register/send-phone-code")
def register_send_phone_code(req: PhoneReq, request: Request):
    _check_auth_rate(request, limit=20)
    phone = normalize_phone(req.phone)
    if not is_valid_phone(phone):
        raise HTTPException(status_code=400, detail="Введите корректный номер телефона")
    conn = get_conn()
    try:
        if conn.execute("SELECT 1 FROM users WHERE phone=?", (phone,)).fetchone():
            raise HTTPException(status_code=409, detail="Этот номер уже зарегистрирован")
        return _issue_otp(conn, phone, "phone", "register")
    finally:
        conn.close()


@app.post("/api/auth/register/verify-phone-code")
def register_verify_phone_code(req: VerifyCodeReq, request: Request):
    _check_auth_rate(request, limit=25)
    phone = normalize_phone(req.target)
    if not is_valid_phone(phone):
        raise HTTPException(status_code=400, detail="Некорректный номер телефона")
    conn = get_conn()
    try:
        _check_otp(conn, phone, "phone", "register", req.code)
    finally:
        conn.close()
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
    conn = get_conn()
    try:
        if conn.execute("SELECT 1 FROM users WHERE lower(email)=?", (email,)).fetchone():
            raise HTTPException(status_code=409, detail="Эта почта уже зарегистрирована")
        return _issue_otp(conn, email, "email", "register")
    finally:
        conn.close()


@app.post("/api/auth/register/verify-email-code")
def register_verify_email_code(req: VerifyCodeReq, request: Request):
    _check_auth_rate(request, limit=25)
    email = normalize_email(req.target)
    if not is_valid_email(email):
        raise HTTPException(status_code=400, detail="Некорректная почта")
    conn = get_conn()
    try:
        _check_otp(conn, email, "email", "register", req.code)
    finally:
        conn.close()
    return {
        "verified": True,
        "email": email,
        "email_proof": create_action_token("reg_email", {"email": email}, 1800),
    }


@app.post("/api/auth/register")
async def register(
    request: Request,
    phone: str = Form(...),
    email: str = Form(...),
    phone_proof: str = Form(...),
    email_proof: str = Form(...),
    password: str = Form(...),
    first_name: str = Form(...),
    last_name: str = Form(default=""),
    username: str = Form(...),
    bio: str = Form(default=""),
    avatar: Optional[UploadFile] = File(default=None),
):
    _check_auth_rate(request, limit=20)
    norm_phone = normalize_phone(phone)
    norm_email = normalize_email(email)
    norm_username = normalize_username(username)

    phone_tok = verify_action_token(phone_proof, "reg_phone")
    if not phone_tok or phone_tok.get("phone") != norm_phone:
        raise HTTPException(status_code=400, detail="Подтвердите номер телефона заново")
    email_tok = verify_action_token(email_proof, "reg_email")
    if not email_tok or email_tok.get("email") != norm_email:
        raise HTTPException(status_code=400, detail="Подтвердите почту заново")

    if len(password) < 6 or len(password) > 128:
        raise HTTPException(status_code=400, detail="Пароль: от 6 до 128 символов")

    u_err = username_error(norm_username)
    if u_err:
        raise HTTPException(status_code=400, detail=u_err)

    fn = first_name.strip()[:40]
    ln = last_name.strip()[:40]
    if not fn:
        raise HTTPException(status_code=400, detail="Введите имя")
    display_name = f"{fn} {ln}".strip()[:50]
    clean_bio = bio.strip()[:240]

    avatar_url = ""
    if avatar and avatar.filename:
        avatar_url, _ = await _save_upload(avatar, "avatars")
    else:
        avatar_url = generate_initials_avatar(fn, ln, norm_username, UPLOADS_DIR)

    conn = get_conn()
    try:
        if conn.execute("SELECT 1 FROM users WHERE phone=?", (norm_phone,)).fetchone():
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
                phone, email, phone_verified, email_verified, is_dev,
                password_hash, bio, avatar_url, is_verified, theme_accent, last_seen, created_at
            ) VALUES (?,?,?,?,?,?,1,1,0,?,?,?,0,'blue',?,?)
            """,
            (
                norm_username,
                display_name,
                fn,
                ln,
                norm_phone,
                norm_email,
                hash_password(password),
                clean_bio,
                avatar_url,
                now,
                now,
            ),
        )
        uid = cur.lastrowid

        for crow in cur.execute("SELECT id FROM chats WHERE type='channel' AND title='Quki Updates'").fetchall():
            cur.execute("INSERT OR IGNORE INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?,?,'member',?)", (crow["id"], uid, now))

        conn.commit()
        user = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        token = create_token(uid, norm_username)
        return {"token": token, "user": _user_brief(user, uid)}
    finally:
        conn.close()


@app.post("/api/auth/login/start")
def login_start(req: LoginStartReq, request: Request):
    _check_auth_rate(request, limit=30)
    raw = (req.identifier or "").strip()
    if not raw:
        raise HTTPException(status_code=400, detail="Введите номер телефона")

    conn = get_conn()
    try:
        # Developer shortcut account (email: 123456)
        dev_user = conn.execute(
            "SELECT id, email FROM users WHERE is_dev=1 AND lower(email)=?",
            (raw.lower(),),
        ).fetchone()
        if dev_user:
            return {"mode": "dev", "email": dev_user["email"]}

        phone = normalize_phone(raw)
        if not is_valid_phone(phone):
            raise HTTPException(status_code=400, detail="Введите корректный номер телефона")
        user = conn.execute("SELECT id FROM users WHERE phone=?", (phone,)).fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="Аккаунт с таким номером не найден")
        return {"mode": "standard", "phone": phone}
    finally:
        conn.close()


@app.post("/api/auth/login/email")
def login_email_step(req: LoginEmailReq, request: Request):
    _check_auth_rate(request, limit=20)
    phone = normalize_phone(req.phone)
    email = normalize_email(req.email)
    channel = "phone" if req.channel == "phone" else "email"
    if not is_valid_phone(phone):
        raise HTTPException(status_code=400, detail="Некорректный номер телефона")
    if not is_valid_email(email):
        raise HTTPException(status_code=400, detail="Введите корректную почту")

    conn = get_conn()
    try:
        user = conn.execute(
            "SELECT * FROM users WHERE phone=? AND lower(email)=?",
            (phone, email),
        ).fetchone()
        if not user:
            raise HTTPException(status_code=401, detail="Номер телефона и почта не совпадают")
        target = user["phone"] if channel == "phone" else user["email"]
        return _issue_otp(conn, target, channel, "login")
    finally:
        conn.close()


@app.post("/api/auth/login/verify-code")
def login_verify_code(req: LoginVerifyReq, request: Request):
    _check_auth_rate(request, limit=25)
    phone = normalize_phone(req.phone)
    email = normalize_email(req.email)
    channel = "phone" if req.channel == "phone" else "email"
    conn = get_conn()
    try:
        user = conn.execute(
            "SELECT * FROM users WHERE phone=? AND lower(email)=?",
            (phone, email),
        ).fetchone()
        if not user:
            raise HTTPException(status_code=401, detail="Сессия входа недействительна")
        target = user["phone"] if channel == "phone" else user["email"]
        _check_otp(conn, target, channel, "login", req.code)
        return {
            "verified": True,
            "login_proof": create_action_token("login_2fa", {"uid": user["id"]}, 900),
        }
    finally:
        conn.close()


@app.post("/api/auth/login/complete")
def login_complete(req: LoginCompleteReq, request: Request):
    _check_auth_rate(request, limit=20)
    tok = verify_action_token(req.login_proof, "login_2fa")
    if not tok:
        raise HTTPException(status_code=400, detail="Время подтверждения истекло. Войдите заново")
    conn = get_conn()
    try:
        user = conn.execute("SELECT * FROM users WHERE id=?", (tok["uid"],)).fetchone()
    finally:
        conn.close()
    if not user or not verify_password(req.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Неверный пароль")
    token = create_token(user["id"], user["username"])
    return {"token": token, "user": _user_brief(user, user["id"])}


@app.post("/api/auth/login")
def login_dev_only(req: DevLoginReq, request: Request):
    """Direct password login is allowed ONLY for the developer account (is_dev=1)."""
    _check_auth_rate(request, limit=20)
    ident = (req.email or "").strip().lower()
    conn = get_conn()
    try:
        user = conn.execute(
            "SELECT * FROM users WHERE is_dev=1 AND lower(email)=?",
            (ident,),
        ).fetchone()
    finally:
        conn.close()
    if not user:
        dummy_verify_password(req.password)
        raise HTTPException(status_code=403, detail="Вход выполняется по номеру, почте и коду подтверждения")
    if not verify_password(req.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Неверный пароль")
    token = create_token(user["id"], user["username"])
    return {"token": token, "user": _user_brief(user, user["id"])}


@app.post("/api/auth/forgot/send-code")
def forgot_send_code(req: ForgotSendReq, request: Request):
    _check_auth_rate(request, limit=15)
    raw = (req.identifier or "").strip()
    if not raw:
        raise HTTPException(status_code=400, detail="Введите номер телефона или почту")
    if "@" in raw:
        channel = "email"
        target = normalize_email(raw)
        if not is_valid_email(target):
            raise HTTPException(status_code=400, detail="Введите корректную почту")
    else:
        channel = "phone"
        target = normalize_phone(raw)
        if not is_valid_phone(target):
            raise HTTPException(status_code=400, detail="Введите корректный номер телефона")

    conn = get_conn()
    try:
        if channel == "email":
            user = conn.execute("SELECT id FROM users WHERE lower(email)=? AND is_dev=0", (target,)).fetchone()
        else:
            user = conn.execute("SELECT id FROM users WHERE phone=? AND is_dev=0", (target,)).fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="Аккаунт с такими данными не найден")
        res = _issue_otp(conn, target, channel, "reset")
        res["target"] = target
        return res
    finally:
        conn.close()


@app.post("/api/auth/forgot/verify-code")
def forgot_verify_code(req: ForgotVerifyReq, request: Request):
    _check_auth_rate(request, limit=25)
    channel = "phone" if req.channel == "phone" else "email"
    target = normalize_phone(req.target) if channel == "phone" else normalize_email(req.target)
    conn = get_conn()
    try:
        if channel == "email":
            user = conn.execute("SELECT id FROM users WHERE lower(email)=? AND is_dev=0", (target,)).fetchone()
        else:
            user = conn.execute("SELECT id FROM users WHERE phone=? AND is_dev=0", (target,)).fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="Аккаунт не найден")
        _check_otp(conn, target, channel, "reset", req.code)
        return {
            "verified": True,
            "reset_proof": create_action_token("pwd_reset", {"uid": user["id"]}, 900),
        }
    finally:
        conn.close()


@app.post("/api/auth/forgot/reset")
def forgot_reset_password(req: ForgotResetReq, request: Request):
    _check_auth_rate(request, limit=15)
    if len(req.new_password) < 6 or len(req.new_password) > 128:
        raise HTTPException(status_code=400, detail="Пароль: от 6 до 128 символов")
    tok = verify_action_token(req.reset_proof, "pwd_reset")
    if not tok:
        raise HTTPException(status_code=400, detail="Время сброса пароля истекло. Начните заново")
    conn = get_conn()
    try:
        user = conn.execute("SELECT * FROM users WHERE id=?", (tok["uid"],)).fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="Пользователь не найден")
        conn.execute(
            "UPDATE users SET password_hash=? WHERE id=?",
            (hash_password(req.new_password), user["id"]),
        )
        conn.commit()
        token = create_token(user["id"], user["username"])
        return {"token": token, "user": _user_brief(user, user["id"])}
    finally:
        conn.close()


@app.get("/api/auth/me")
def get_me(user=Depends(get_current_user)):
    conn = get_conn()
    row = conn.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
    conn.close()
    return {"user": _user_brief(row, user["id"])}


# -------------------- Users, Profiles & Close Friends --------------------
@app.get("/api/users")
def list_users(q: str = Query(default=""), user=Depends(get_current_user)):
    conn = get_conn()
    like = f"%{q.strip().lower()}%"
    rows = conn.execute(
        "SELECT * FROM users WHERE lower(username) LIKE ? OR lower(display_name) LIKE ? ORDER BY is_verified DESC, id ASC LIMIT 50",
        (like, like),
    ).fetchall()
    res = []
    for r in rows:
        info = _user_brief(r)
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
    conn.close()
    return {"users": res}


@app.get("/api/close-friends")
def get_close_friends(user=Depends(get_current_user)):
    conn = get_conn()
    rows = conn.execute(
        "SELECT u.* FROM close_friends cf JOIN users u ON u.id=cf.friend_id WHERE cf.user_id=? ORDER BY cf.created_at DESC",
        (user["id"],),
    ).fetchall()
    conn.close()
    return {"close_friends": [_user_brief(r) for r in rows]}


@app.post("/api/close-friends/{friend_id}")
def toggle_close_friend(friend_id: int, user=Depends(get_current_user)):
    if friend_id == user["id"]:
        raise HTTPException(status_code=400, detail="Нельзя добавить себя")
    conn = get_conn()
    exists = conn.execute(
        "SELECT 1 FROM close_friends WHERE user_id=? AND friend_id=?",
        (user["id"], friend_id),
    ).fetchone()
    if exists:
        conn.execute("DELETE FROM close_friends WHERE user_id=? AND friend_id=?", (user["id"], friend_id))
        is_cf = False
    else:
        conn.execute(
            "INSERT INTO close_friends(user_id, friend_id, created_at) VALUES (?,?,?)",
            (user["id"], friend_id, int(time.time())),
        )
        is_cf = True
    conn.commit()
    conn.close()
    return {"is_close_friend": is_cf}


@app.get("/api/users/{username}")
def get_profile(username: str, user=Depends(get_current_user)):
    conn = get_conn()
    target = conn.execute("SELECT * FROM users WHERE lower(username)=?", (username.lower().lstrip("@"),)).fetchone()
    if not target:
        conn.close()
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

    posts_rows = conn.execute("SELECT * FROM posts WHERE user_id=? ORDER BY created_at DESC", (tid,)).fetchall()
    posts = [_enrich_post(conn, p, user["id"]) for p in posts_rows]

    saved = []
    if tid == user["id"]:
        saved_rows = conn.execute(
            "SELECT p.* FROM post_bookmarks b JOIN posts p ON p.id=b.post_id WHERE b.user_id=? ORDER BY b.created_at DESC",
            (tid,),
        ).fetchall()
        saved = [_enrich_post(conn, p, user["id"]) for p in saved_rows]

    # Channel-to-Profile Sync: linked channel + its latest broadcasts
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

    conn.close()
    return {"profile": profile, "posts": posts, "saved": saved, "linked_channel": linked_channel}


@app.get("/api/users/{username}/followers")
def list_followers(username: str, user=Depends(get_current_user)):
    conn = get_conn()
    try:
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
    finally:
        conn.close()


@app.get("/api/users/{username}/following")
def list_following(username: str, user=Depends(get_current_user)):
    conn = get_conn()
    try:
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
    finally:
        conn.close()


@app.patch("/api/users/me")
async def update_profile(
    username: Optional[str] = Form(default=None),
    display_name: Optional[str] = Form(default=None),
    bio: Optional[str] = Form(default=None),
    theme_accent: Optional[str] = Form(default=None),
    privacy_last_seen: Optional[str] = Form(default=None),
    privacy_read_receipts: Optional[str] = Form(default=None),
    avatar: Optional[UploadFile] = File(default=None),
    user=Depends(get_current_user),
):
    old_avatar = user["avatar_url"] or ""
    avatar_url = old_avatar
    if avatar and avatar.filename:
        avatar_url, _ = await _save_upload(avatar, "avatars")
    dn = (display_name.strip()[:50] if display_name is not None and display_name.strip() else user["display_name"])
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

    ls = (
        privacy_last_seen
        if privacy_last_seen in {"everyone", "close_friends", "nobody"}
        else (_row_get(user, "privacy_last_seen", "everyone") or "everyone")
    )
    rr = int(_row_get(user, "privacy_read_receipts", 1))
    if privacy_read_receipts is not None:
        rr = 1 if privacy_read_receipts.lower() in {"1", "true", "yes"} else 0

    conn = get_conn()
    try:
        if new_username.lower() != user["username"].lower():
            taken = conn.execute(
                "SELECT 1 FROM users WHERE lower(username)=? AND id!=?",
                (new_username.lower(), user["id"]),
            ).fetchone()
            if taken:
                raise HTTPException(status_code=409, detail="Этот @username уже занят")
        conn.execute(
            "UPDATE users SET username=?, display_name=?, bio=?, avatar_url=?, theme_accent=?, privacy_last_seen=?, privacy_read_receipts=? WHERE id=?",
            (new_username, dn, new_bio, avatar_url, accent, ls, rr, user["id"]),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
    finally:
        conn.close()
    if avatar_url != old_avatar:
        _remove_local_upload(old_avatar)
    return {"user": _user_brief(updated, user["id"])}


class ChangePasswordReq(BaseModel):
    current_password: str
    new_password: str


@app.post("/api/auth/change-password")
def change_password(req: ChangePasswordReq, user=Depends(get_current_user)):
    if len(req.new_password) < 4 or len(req.new_password) > 128:
        raise HTTPException(status_code=400, detail="Новый пароль должен быть от 4 до 128 символов")
    conn = get_conn()
    try:
        row = conn.execute("SELECT password_hash FROM users WHERE id=?", (user["id"],)).fetchone()
        if not row or not verify_password(req.current_password, row["password_hash"]):
            raise HTTPException(status_code=400, detail="Неверный текущий пароль")
        conn.execute("UPDATE users SET password_hash=? WHERE id=?", (hash_password(req.new_password), user["id"]))
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@app.get("/api/blocks")
def list_blocked_users(user=Depends(get_current_user)):
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT u.* FROM blocked_users b JOIN users u ON u.id=b.blocked_id WHERE b.user_id=? ORDER BY b.created_at DESC",
            (user["id"],),
        ).fetchall()
        return {"users": [_user_brief(r, user["id"], conn) for r in rows]}
    finally:
        conn.close()


@app.post("/api/blocks/{target_id}")
def block_user(target_id: int, user=Depends(get_current_user)):
    if target_id == user["id"]:
        raise HTTPException(status_code=400, detail="Нельзя заблокировать себя")
    conn = get_conn()
    try:
        if not conn.execute("SELECT id FROM users WHERE id=?", (target_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Пользователь не найден")
        conn.execute(
            "INSERT OR IGNORE INTO blocked_users(user_id, blocked_id, created_at) VALUES (?,?,?)",
            (user["id"], target_id, int(time.time())),
        )
        conn.commit()
        return {"blocked": True}
    finally:
        conn.close()


@app.delete("/api/blocks/{target_id}")
def unblock_user(target_id: int, user=Depends(get_current_user)):
    conn = get_conn()
    try:
        conn.execute("DELETE FROM blocked_users WHERE user_id=? AND blocked_id=?", (user["id"], target_id))
        conn.commit()
        return {"blocked": False}
    finally:
        conn.close()


@app.get("/api/notifications")
def list_notifications(user=Depends(get_current_user)):
    conn = get_conn()
    try:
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
    finally:
        conn.close()


@app.post("/api/notifications/read")
def mark_notifications_read(user=Depends(get_current_user)):
    conn = get_conn()
    try:
        conn.execute("UPDATE notifications SET is_read=1 WHERE user_id=?", (user["id"],))
        conn.commit()
        return {"ok": True}
    finally:
        conn.close()


@app.post("/api/users/{target_id}/follow")
async def toggle_follow(target_id: int, user=Depends(get_current_user)):
    if target_id == user["id"]:
        raise HTTPException(status_code=400, detail="Нельзя подписаться на себя")
    conn = get_conn()
    notif = None
    try:
        exists = conn.execute("SELECT 1 FROM follows WHERE follower_id=? AND following_id=?", (user["id"], target_id)).fetchone()
        if exists:
            conn.execute("DELETE FROM follows WHERE follower_id=? AND following_id=?", (user["id"], target_id))
            following = False
        else:
            conn.execute("INSERT INTO follows(follower_id, following_id, created_at) VALUES (?,?,?)", (user["id"], target_id, int(time.time())))
            following = True
            notif = _create_notification(conn, target_id, user["id"], "follow", user["id"], "подписался(-ась) на вас")
        conn.commit()
        count = conn.execute("SELECT COUNT(*) FROM follows WHERE following_id=?", (target_id,)).fetchone()[0]
    finally:
        conn.close()
    if notif:
        await hub.send_to_users([target_id], {"type": "notification:new", "notification": notif})
    return {"following": following, "followers_count": count}


# -------------------- Notes (24h bubbles + Close Friends) --------------------
class NoteReq(BaseModel):
    text: str
    mood_emoji: str = "☕"
    close_friends_only: bool = False


@app.get("/api/notes")
def get_notes(user=Depends(get_current_user)):
    now = int(time.time())
    conn = get_conn()
    rows = conn.execute(
        """
        SELECT n.*, u.username, u.display_name, u.avatar_url, u.is_verified, u.theme_accent, u.last_seen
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
        notes.append({
            "id": r["id"],
            "user_id": r["user_id"],
            "text": r["text"],
            "mood_emoji": r["mood_emoji"] or "☕",
            "close_friends_only": bool(r["close_friends_only"]),
            "created_at": r["created_at"],
            "user": {
                "id": r["user_id"],
                "username": r["username"],
                "display_name": r["display_name"],
                "avatar_url": r["avatar_url"],
                "online": hub.is_online(r["user_id"]),
            },
        })
    conn.close()
    return {"notes": notes}


@app.post("/api/notes")
async def upsert_note(req: NoteReq, user=Depends(get_current_user)):
    text = req.text.strip()[:70]
    if not text:
        raise HTTPException(status_code=400, detail="Заметка не может быть пустой")
    now = int(time.time())
    cf_only = 1 if req.close_friends_only else 0
    conn = get_conn()
    try:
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
            (user["id"], text, req.mood_emoji[:4] or "☕", cf_only, now, now + 86400),
        )
        conn.commit()
        cf_targets = [user["id"], *_close_friend_ids(conn, user["id"])] if cf_only else None
    finally:
        conn.close()
    if cf_targets is not None:
        await hub.send_to_users(cf_targets, {"type": "note:updated", "user_id": user["id"]})
    else:
        await hub.broadcast_all({"type": "note:updated", "user_id": user["id"]})
    return {"ok": True}


@app.delete("/api/notes")
async def delete_note(user=Depends(get_current_user)):
    conn = get_conn()
    conn.execute("DELETE FROM notes WHERE user_id=?", (user["id"],))
    conn.commit()
    conn.close()
    await hub.broadcast_all({"type": "note:updated", "user_id": user["id"]})
    return {"ok": True}


# -------------------- Stories (24h + Close Friends + Delete) --------------------
@app.get("/api/stories")
def get_stories(user=Depends(get_current_user)):
    now = int(time.time())
    conn = get_conn()
    rows = conn.execute(
        "SELECT * FROM stories WHERE expires_at > ? ORDER BY created_at ASC",
        (now,),
    ).fetchall()
    grouped: Dict[int, dict] = {}
    for s in rows:
        uid = s["user_id"]
        if s["close_friends_only"] and not _is_close_friend(conn, uid, user["id"]):
            continue
        if uid not in grouped:
            u = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            if not u:
                continue
            grouped[uid] = {"user": _user_brief(u), "stories": [], "has_unseen": False, "has_close_friends": False}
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
    conn.close()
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
    url, mtype = await _save_upload(file, "stories")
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
    await hub.send_to_users(member_ids, {"type": "message:new", "chat_id": chat_id, "message": msg_data})
    if notif:
        await hub.send_to_users([target_uid], {"type": "notification:new", "notification": notif})
    return {"chat_id": chat_id, "message": msg_data}


# -------------------- Posts (Feed, Following, Carousels, Channel Sync) --------------------
@app.get("/api/posts")
def list_posts(
    tab: str = Query(default="feed"),  # feed | following | saved
    before_id: Optional[int] = Query(default=None),
    limit: int = Query(default=40, ge=1, le=100),
    user=Depends(get_current_user),
):
    conn = get_conn()
    if tab == "saved":
        rows = conn.execute(
            "SELECT p.* FROM post_bookmarks b JOIN posts p ON p.id=b.post_id WHERE b.user_id=? ORDER BY b.created_at DESC LIMIT ?",
            (user["id"], limit),
        ).fetchall()
    elif tab == "following":
        if before_id:
            rows = conn.execute(
                """
                SELECT p.* FROM posts p
                WHERE (p.user_id = ? OR p.user_id IN (SELECT following_id FROM follows WHERE follower_id = ?))
                  AND p.id < ?
                ORDER BY p.id DESC LIMIT ?
                """,
                (user["id"], user["id"], before_id, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT p.* FROM posts p
                WHERE p.user_id = ? OR p.user_id IN (SELECT following_id FROM follows WHERE follower_id = ?)
                ORDER BY p.id DESC LIMIT ?
                """,
                (user["id"], user["id"], limit),
            ).fetchall()
    else:
        if before_id:
            rows = conn.execute("SELECT * FROM posts WHERE id < ? ORDER BY id DESC LIMIT ?", (before_id, limit)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM posts ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    posts = [_enrich_post(conn, r, user["id"]) for r in rows]
    conn.close()
    return {"posts": posts, "has_more": len(posts) == limit}


@app.post("/api/posts")
async def create_post(
    caption: str = Form(default=""),
    location: str = Form(default=""),
    crosspost_channel_id: Optional[int] = Form(default=None),
    file: Optional[UploadFile] = File(default=None),
    files: Optional[List[UploadFile]] = File(default=None),
    user=Depends(get_current_user),
):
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
        url, mtype = await _save_upload(up, "posts")
        media_items.append({"url": url, "type": mtype})

    first_url = media_items[0]["url"]
    first_type = media_items[0]["type"]
    cap_clean = caption.strip()[:2200]
    now = int(time.time())
    conn = get_conn()
    try:
        # Validate channel admin permission BEFORE writing channel_id onto the post
        valid_channel_id = None
        if crosspost_channel_id:
            mem = conn.execute(
                "SELECT role FROM chat_members WHERE chat_id=? AND user_id=?",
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

        # Optional Channel-to-Profile crosspost
        crossposted_msg = None
        crossposted_members: List[int] = []
        if valid_channel_id:
            cur.execute(
                "INSERT INTO messages(chat_id, sender_id, kind, text, media_url, created_at) VALUES (?,?,?,?,?,?)",
                (valid_channel_id, user["id"], first_type, cap_clean, first_url, now),
            )
            cmid = cur.lastrowid
            cur.execute("UPDATE chats SET updated_at=? WHERE id=?", (now, valid_channel_id))
            conn.commit()
            crow = conn.execute("SELECT * FROM messages WHERE id=?", (cmid,)).fetchone()
            crossposted_msg = _enrich_message(conn, crow, user["id"])
            crossposted_members = _chat_member_ids(conn, valid_channel_id)

        conn.commit()
        row = conn.execute("SELECT * FROM posts WHERE id=?", (pid,)).fetchone()
        post = _enrich_post(conn, row, user["id"])
    finally:
        conn.close()

    await hub.broadcast_all({"type": "post:new", "post": post})
    if crossposted_msg and valid_channel_id:
        await hub.send_to_users(
            crossposted_members,
            {"type": "message:new", "chat_id": valid_channel_id, "message": crossposted_msg},
        )
    return {"post": post}


@app.post("/api/posts/{post_id}/like")
async def toggle_like(post_id: int, user=Depends(get_current_user)):
    conn = get_conn()
    notif = None
    owner_id = 0
    try:
        post = conn.execute("SELECT user_id FROM posts WHERE id=?", (post_id,)).fetchone()
        if not post:
            raise HTTPException(status_code=404, detail="Публикация не найдена")
        owner_id = post["user_id"]
        exists = conn.execute("SELECT 1 FROM post_likes WHERE post_id=? AND user_id=?", (post_id, user["id"])).fetchone()
        if exists:
            conn.execute("DELETE FROM post_likes WHERE post_id=? AND user_id=?", (post_id, user["id"]))
            liked = False
        else:
            conn.execute("INSERT INTO post_likes(post_id, user_id, created_at) VALUES (?,?,?)", (post_id, user["id"], int(time.time())))
            liked = True
            notif = _create_notification(conn, owner_id, user["id"], "like", post_id, "оценил(а) вашу публикацию")
        conn.commit()
        count = conn.execute("SELECT COUNT(*) FROM post_likes WHERE post_id=?", (post_id,)).fetchone()[0]
    finally:
        conn.close()
    if notif and owner_id:
        await hub.send_to_users([owner_id], {"type": "notification:new", "notification": notif})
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
    conn = get_conn()
    exists = conn.execute("SELECT 1 FROM post_bookmarks WHERE post_id=? AND user_id=?", (post_id, user["id"])).fetchone()
    if exists:
        conn.execute("DELETE FROM post_bookmarks WHERE post_id=? AND user_id=?", (post_id, user["id"]))
        bookmarked = False
    else:
        conn.execute("INSERT INTO post_bookmarks(post_id, user_id, created_at) VALUES (?,?,?)", (post_id, user["id"], int(time.time())))
        bookmarked = True
    conn.commit()
    conn.close()
    return {"bookmarked": bookmarked}


@app.get("/api/posts/{post_id}/comments")
def list_comments(post_id: int, user=Depends(get_current_user)):
    conn = get_conn()
    rows = conn.execute(
        "SELECT c.*, u.username, u.display_name, u.avatar_url, u.is_verified FROM post_comments c JOIN users u ON u.id=c.user_id WHERE c.post_id=? ORDER BY c.created_at ASC",
        (post_id,),
    ).fetchall()
    conn.close()
    return {
        "comments": [
            {
                "id": r["id"],
                "text": r["text"],
                "created_at": r["created_at"],
                "author": {
                    "id": r["user_id"],
                    "username": r["username"],
                    "display_name": r["display_name"],
                    "avatar_url": r["avatar_url"],
                    "is_verified": bool(r["is_verified"]),
                },
            }
            for r in rows
        ]
    }


class CommentReq(BaseModel):
    text: str


@app.post("/api/posts/{post_id}/comments")
async def add_comment(post_id: int, req: CommentReq, user=Depends(get_current_user)):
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
        row = conn.execute(
            "SELECT c.id FROM chats c JOIN chat_members m ON m.chat_id=c.id WHERE c.type='dm' GROUP BY c.id HAVING COUNT(*)=1 AND MIN(m.user_id)=? LIMIT 1",
            (u1,),
        ).fetchone()
    else:
        row = conn.execute(
            """
            SELECT c.id FROM chats c
            JOIN chat_members m1 ON m1.chat_id=c.id AND m1.user_id=?
            JOIN chat_members m2 ON m2.chat_id=c.id AND m2.user_id=?
            WHERE c.type='dm' LIMIT 1
            """,
            (u1, u2),
        ).fetchone()
    if row:
        return row["id"]
    now = int(time.time())
    cur = conn.cursor()
    cur.execute("INSERT INTO chats(type, title, theme, created_by, created_at, updated_at) VALUES ('dm','','obsidian',?,?,?)", (u1, now, now))
    cid = cur.lastrowid
    cur.execute("INSERT INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?,?,'member',?)", (cid, u1, now))
    if u1 != u2:
        cur.execute("INSERT INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?,?,'member',?)", (cid, u2, now))
    conn.commit()
    return cid


@app.get("/api/chats")
def list_chats(user=Depends(get_current_user)):
    conn = get_conn()
    rows = conn.execute(
        """
        SELECT c.* FROM chats c
        JOIN chat_members cm ON cm.chat_id=c.id
        WHERE cm.user_id=?
        ORDER BY cm.pinned DESC, c.updated_at DESC
        """,
        (user["id"],),
    ).fetchall()
    chats = [_enrich_chat(conn, r, user["id"]) for r in rows]
    conn.close()
    return {"chats": chats}


class StartDmReq(BaseModel):
    user_id: int


@app.post("/api/chats/saved")
def get_saved_chat(user=Depends(get_current_user)):
    conn = get_conn()
    try:
        cid = _get_or_create_dm(conn, user["id"], user["id"])
        row = conn.execute("SELECT * FROM chats WHERE id=?", (cid,)).fetchone()
        chat = _enrich_chat(conn, row, user["id"])
        return {"chat": chat}
    finally:
        conn.close()


@app.post("/api/chats/dm")
def start_dm(req: StartDmReq, user=Depends(get_current_user)):
    conn = get_conn()
    if not conn.execute("SELECT id FROM users WHERE id=?", (req.user_id,)).fetchone():
        conn.close()
        raise HTTPException(status_code=404, detail="Пользователь не найден")
    cid = _get_or_create_dm(conn, user["id"], req.user_id)
    row = conn.execute("SELECT * FROM chats WHERE id=?", (cid,)).fetchone()
    chat = _enrich_chat(conn, row, user["id"])
    conn.close()
    return {"chat": chat}


class CreateGroupReq(BaseModel):
    type: str = "group"
    title: str
    description: str = ""
    member_ids: List[int] = []
    link_to_profile: bool = False


@app.post("/api/chats/group")
async def create_group(req: CreateGroupReq, user=Depends(get_current_user)):
    ctype = "channel" if req.type == "channel" else "group"
    title = req.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="Введите название")
    now = int(time.time())
    linked_uid = user["id"] if (ctype == "channel" and req.link_to_profile) else None
    conn = get_conn()
    cur = conn.cursor()
    cur.execute(
        "INSERT INTO chats(type, title, description, avatar_url, theme, linked_user_id, created_by, created_at, updated_at) VALUES (?,?,?,?, 'obsidian',?,?,?,?)",
        (ctype, title[:60], req.description.strip()[:200], "/assets/quki-logo.png", linked_uid, user["id"], now, now),
    )
    cid = cur.lastrowid
    cur.execute("INSERT INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?,?,'owner',?)", (cid, user["id"], now))
    all_members = [user["id"]]
    for mid in set(req.member_ids):
        if mid != user["id"]:
            cur.execute("INSERT OR IGNORE INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?,?,'member',?)", (cid, mid, now))
            all_members.append(mid)
    cur.execute(
        "INSERT INTO messages(chat_id, sender_id, kind, text, created_at) VALUES (?,?,'text',?,?)",
        (cid, user["id"], f"{'Канал' if ctype == 'channel' else 'Группа'} «{title}» создана", now),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM chats WHERE id=?", (cid,)).fetchone()
    chat = _enrich_chat(conn, row, user["id"])
    conn.close()
    await hub.send_to_users(all_members, {"type": "chat:created", "chat_id": cid})
    return {"chat": chat}


@app.post("/api/chats/{chat_id}/join")
def join_channel(chat_id: int, user=Depends(get_current_user)):
    conn = get_conn()
    ch = conn.execute("SELECT * FROM chats WHERE id=? AND type='channel'", (chat_id,)).fetchone()
    if not ch:
        conn.close()
        raise HTTPException(status_code=404, detail="Канал не найден")
    conn.execute(
        "INSERT OR IGNORE INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?,?,'member',?)",
        (chat_id, user["id"], int(time.time())),
    )
    conn.commit()
    chat = _enrich_chat(conn, ch, user["id"])
    conn.close()
    return {"chat": chat}


@app.post("/api/chats/{chat_id}/link-profile")
def toggle_link_channel_profile(chat_id: int, user=Depends(get_current_user)):
    conn = get_conn()
    try:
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
        return {"linked": new_uid is not None}
    finally:
        conn.close()


class ChatUpdateReq(BaseModel):
    theme: Optional[str] = None
    pinned: Optional[bool] = None
    muted: Optional[bool] = None


@app.patch("/api/chats/{chat_id}")
async def update_chat(chat_id: int, req: ChatUpdateReq, user=Depends(get_current_user)):
    conn = get_conn()
    theme_event = None
    try:
        ch = conn.execute("SELECT type FROM chats WHERE id=?", (chat_id,)).fetchone()
        if not ch:
            raise HTTPException(status_code=404, detail="Чат не найден")
        mem = _require_chat_member(conn, chat_id, user["id"])
        if req.theme in {"obsidian", "neon", "aurora", "sunset"}:
            if ch["type"] == "channel" and mem["role"] not in {"owner", "admin"}:
                raise HTTPException(status_code=403, detail="Тему канала могут менять только админы")
            conn.execute("UPDATE chats SET theme=? WHERE id=?", (req.theme, chat_id))
            member_ids = _chat_member_ids(conn, chat_id)
            conn.commit()
            theme_event = (member_ids, {"type": "chat:theme", "chat_id": chat_id, "theme": req.theme})
        if req.pinned is not None:
            conn.execute("UPDATE chat_members SET pinned=? WHERE chat_id=? AND user_id=?", (1 if req.pinned else 0, chat_id, user["id"]))
            conn.commit()
        if req.muted is not None:
            conn.execute("UPDATE chat_members SET muted=? WHERE chat_id=? AND user_id=?", (1 if req.muted else 0, chat_id, user["id"]))
            conn.commit()
    finally:
        conn.close()
    if theme_event:
        await hub.send_to_users(theme_event[0], theme_event[1])
    return {"ok": True}


class PinMsgReq(BaseModel):
    message_id: Optional[int] = None


@app.post("/api/chats/{chat_id}/pin-message")
async def pin_chat_message(chat_id: int, req: PinMsgReq, user=Depends(get_current_user)):
    conn = get_conn()
    try:
        ch = conn.execute("SELECT type FROM chats WHERE id=?", (chat_id,)).fetchone()
        if not ch:
            raise HTTPException(status_code=404, detail="Чат не найден")
        mem = _require_chat_member(conn, chat_id, user["id"])
        if ch["type"] == "channel" and mem["role"] not in {"owner", "admin"}:
            raise HTTPException(status_code=403, detail="Закреплять сообщения в канале могут только админы")
        pinned_msg = None
        if req.message_id is not None:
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
    finally:
        conn.close()
    await hub.send_to_users(member_ids, {"type": "chat:pinned_msg", "chat_id": chat_id, "pinned_message": pinned_msg})
    return {"pinned_message": pinned_msg}


@app.get("/api/chats/{chat_id}/messages")
def get_messages(
    chat_id: int,
    before_id: Optional[int] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    q: str = Query(default=""),
    user=Depends(get_current_user),
):
    conn = get_conn()
    _require_chat_member(conn, chat_id, user["id"])
    q_clean = q.strip().lower()
    if q_clean:
        rows = conn.execute(
            "SELECT * FROM messages WHERE chat_id=? AND is_deleted=0 AND lower(text) LIKE ? ORDER BY id DESC LIMIT ?",
            (chat_id, f"%{q_clean}%", limit),
        ).fetchall()
        has_more = False
    elif before_id:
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
    conn.close()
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
        media_url, mtype = await _save_upload(file, "chat", private_secret=is_secret)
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
        msg_data = _enrich_message(conn, msg_row, user["id"])
    finally:
        conn.close()

    await hub.send_to_users(member_ids, {"type": "message:new", "chat_id": chat_id, "message": msg_data})
    return {"message": msg_data}


class EditMsgReq(BaseModel):
    text: str


@app.patch("/api/messages/{message_id}")
async def edit_message(message_id: int, req: EditMsgReq, user=Depends(get_current_user)):
    new_text = req.text.strip()[:4000]
    if not new_text:
        raise HTTPException(status_code=400, detail="Текст не может быть пустым")
    conn = get_conn()
    try:
        msg = conn.execute("SELECT * FROM messages WHERE id=? AND is_deleted=0", (message_id,)).fetchone()
        if not msg:
            raise HTTPException(status_code=404, detail="Сообщение не найдено")
        _require_chat_member(conn, msg["chat_id"], user["id"])
        if msg["sender_id"] != user["id"]:
            raise HTTPException(status_code=403, detail="Можно редактировать только свои сообщения")
        if msg["kind"] not in {"text", "image", "video"}:
            raise HTTPException(status_code=400, detail="Этот тип сообщения нельзя редактировать")
        now = int(time.time())
        conn.execute("UPDATE messages SET text=?, edited_at=? WHERE id=?", (new_text, now, message_id))
        member_ids = _chat_member_ids(conn, msg["chat_id"])
        conn.commit()
    finally:
        conn.close()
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
    conn = get_conn()
    try:
        orig = conn.execute("SELECT * FROM messages WHERE id=? AND is_deleted=0", (message_id,)).fetchone()
        if not orig:
            raise HTTPException(status_code=404, detail="Сообщение не найдено")
        _require_chat_member(conn, orig["chat_id"], user["id"])
        target_mem = _require_chat_member(conn, req.target_chat_id, user["id"])
        target_chat = conn.execute("SELECT * FROM chats WHERE id=?", (req.target_chat_id,)).fetchone()
        if not target_chat or (target_chat["type"] == "channel" and target_mem["role"] not in {"owner", "admin"}):
            raise HTTPException(status_code=403, detail="Нельзя пересылать в этот чат")
        if orig["kind"] == "secret_image":
            raise HTTPException(status_code=400, detail="Секретные 1× фото нельзя пересылать")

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
                orig["story_id"],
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
    finally:
        conn.close()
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
    emoji = req.emoji.strip()[:8]
    if not emoji:
        raise HTTPException(status_code=400, detail="Пустая реакция")
    conn = get_conn()
    msg = conn.execute("SELECT chat_id FROM messages WHERE id=? AND is_deleted=0", (message_id,)).fetchone()
    if not msg:
        conn.close()
        raise HTTPException(status_code=404, detail="Сообщение не найдено")
    _require_chat_member(conn, msg["chat_id"], user["id"])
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
            "INSERT INTO message_reactions(message_id, user_id, emoji, created_at) VALUES (?,?,?,?)",
            (message_id, user["id"], emoji, int(time.time())),
        )
    conn.commit()
    rx_rows = conn.execute("SELECT emoji, user_id FROM message_reactions WHERE message_id=?", (message_id,)).fetchall()
    member_ids = _chat_member_ids(conn, msg["chat_id"])
    conn.close()

    rx_map: Dict[str, List[int]] = {}
    for r in rx_rows:
        rx_map.setdefault(r["emoji"], []).append(r["user_id"])
    raw_rx = [{"emoji": em, "user_ids": uids} for em, uids in rx_map.items()]
    await hub.send_to_users(member_ids, {"type": "message:reaction", "chat_id": msg["chat_id"], "message_id": message_id, "reactions": raw_rx})
    return {"ok": True}


@app.post("/api/messages/{message_id}/burn")
async def burn_secret_message(message_id: int, user=Depends(get_current_user)):
    conn = get_conn()
    try:
        msg = conn.execute("SELECT * FROM messages WHERE id=? AND is_deleted=0", (message_id,)).fetchone()
        if not msg or msg["kind"] != "secret_image":
            raise HTTPException(status_code=404, detail="Секретное фото не найдено")
        _require_chat_member(conn, msg["chat_id"], user["id"])

        if msg["is_burned"]:
            return {"media_url": "", "burned": True}

        raw_url = msg["media_url"] or ""
        # Atomically claim the single-view burn BEFORE reading or serving the secret file!
        cur = conn.cursor()
        cur.execute(
            "UPDATE messages SET is_burned=1, media_url='' WHERE id=? AND is_burned=0 AND kind='secret_image' AND is_deleted=0",
            (message_id,),
        )
        conn.commit()
        if cur.rowcount != 1:
            return {"media_url": "", "burned": True}
        member_ids = _chat_member_ids(conn, msg["chat_id"])
    finally:
        conn.close()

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
@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket, token: str = Query(default="")):
    payload = verify_token(token)
    if not payload:
        await ws.close(code=4001)
        return
    uid = payload["uid"]
    conn_check = get_conn()
    try:
        exists = conn_check.execute("SELECT 1 FROM users WHERE id=?", (uid,)).fetchone() is not None
    finally:
        conn_check.close()
    if not exists:
        await ws.close(code=4001)
        return

    await hub.connect(uid, ws)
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
                chat_id = data.get("chat_id")
                is_typing = bool(data.get("is_typing"))
                if chat_id:
                    try:
                        cid = int(chat_id)
                    except Exception:
                        continue
                    conn = get_conn()
                    try:
                        if conn.execute("SELECT 1 FROM chat_members WHERE chat_id=? AND user_id=?", (cid, uid)).fetchone():
                            mids = [m for m in _chat_member_ids(conn, cid) if m != uid]
                            u = conn.execute("SELECT display_name FROM users WHERE id=?", (uid,)).fetchone()
                        else:
                            mids = None
                            u = None
                    finally:
                        conn.close()
                    if mids is not None:
                        await hub.send_to_users(mids, {
                            "type": "typing",
                            "chat_id": cid,
                            "user_id": uid,
                            "display_name": u["display_name"] if u else "",
                            "is_typing": is_typing,
                        })

            elif ev_type == "call:pcm":
                target_uid = data.get("target_user_id")
                pcm = data.get("d")
                if target_uid and isinstance(pcm, str) and len(pcm) <= 32000:
                    await hub.send_to_users([int(target_uid)], {
                        "type": "call:pcm",
                        "from_user_id": uid,
                        "d": pcm,
                        "sr": data.get("sr", 24000),
                    })

            elif ev_type == "call:vframe":
                target_uid = data.get("target_user_id")
                frame_data = data.get("d")
                if target_uid and isinstance(frame_data, str) and len(frame_data) <= 120000:
                    await hub.send_to_users([int(target_uid)], {
                        "type": "call:vframe",
                        "from_user_id": uid,
                        "d": frame_data,
                    })

            elif ev_type == "call:vack":
                target_uid = data.get("target_user_id")
                if target_uid:
                    await hub.send_to_users([int(target_uid)], {
                        "type": "call:vack",
                        "from_user_id": uid,
                    })

            elif ev_type == "call:vstate":
                target_uid = data.get("target_user_id")
                if target_uid:
                    await hub.send_to_users([int(target_uid)], {
                        "type": "call:vstate",
                        "from_user_id": uid,
                        "video_on": bool(data.get("video_on", False)),
                    })

            elif ev_type in {"call:reoffer", "call:reanswer"}:
                target_uid = data.get("target_user_id")
                if target_uid:
                    out = {"type": ev_type, "from_user_id": uid}
                    if "offer" in data:
                        out["offer"] = data["offer"]
                    if "answer" in data:
                        out["answer"] = data["answer"]
                    await hub.send_to_users([int(target_uid)], out)

            elif ev_type == "call:ice":
                target_uid = data.get("target_user_id")
                if target_uid and data.get("candidate") and len(raw) <= 8192:
                    await hub.send_to_users([int(target_uid)], {
                        "type": "call:ice",
                        "from_user_id": uid,
                        "candidate": data["candidate"],
                    })

            elif ev_type in {"call:offer", "call:answer", "call:reject", "call:end"}:
                target_uid = data.get("target_user_id")
                if target_uid:
                    tid_int = int(target_uid)
                    conn = get_conn()
                    blocked = False
                    try:
                        u = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
                        if ev_type == "call:offer":
                            blocked = _is_blocked(conn, uid, tid_int)
                    finally:
                        conn.close()
                    if blocked:
                        await hub.send_to_users([uid], {"type": "call:reject", "from_user_id": tid_int, "reason": "blocked"})
                        continue
                    out = {
                        "type": ev_type,
                        "from_user_id": uid,
                        "from_user": _user_brief(u, tid_int) if u else None,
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
                chat_id = data.get("chat_id")
                if chat_id:
                    try:
                        cid = int(chat_id)
                    except Exception:
                        continue
                    conn = get_conn()
                    try:
                        mem = conn.execute("SELECT role FROM chat_members WHERE chat_id=? AND user_id=?", (cid, uid)).fetchone()
                        ch = conn.execute("SELECT type FROM chats WHERE id=?", (cid,)).fetchone()
                        if mem and ch and not (ch["type"] == "channel" and mem["role"] not in {"owner", "admin"}):
                            mids = [m for m in _chat_member_ids(conn, cid) if m != uid]
                            u = conn.execute("SELECT display_name FROM users WHERE id=?", (uid,)).fetchone()
                        else:
                            mids = None
                            u = None
                    finally:
                        conn.close()
                    if mids is not None:
                        out = {
                            "type": ev_type,
                            "chat_id": cid,
                            "from_user_id": uid,
                            "from_name": u["display_name"] if u else "",
                        }
                        if isinstance(data.get("index"), int):
                            out["index"] = data["index"]
                        if isinstance(data.get("post_id"), int):
                            out["post_id"] = data["post_id"]
                        if isinstance(data.get("paused"), bool):
                            out["paused"] = data["paused"]
                        if isinstance(data.get("time"), (int, float)):
                            out["time"] = float(data["time"])
                        if isinstance(data.get("emoji"), str):
                            out["emoji"] = data["emoji"][:12]
                        await hub.send_to_users(mids, out)

            elif ev_type == "ping":
                await hub._safe_send_raw(uid, ws, '{"type":"pong"}')
    except WebSocketDisconnect:
        await hub.disconnect(uid, ws)
    except Exception:
        await hub.disconnect(uid, ws)


# -------------------- Static & SPA Routes --------------------
app.mount("/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")
if (DIST_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(DIST_DIR / "assets")), name="assets")
else:
    app.mount("/assets", StaticFiles(directory=str(ASSETS_DIR)), name="assets")


@app.get("/manifest.json")
def manifest():
    p = DIST_DIR / "manifest.json"
    return FileResponse(p if p.exists() else WEB_DIR / "manifest.json")


@app.get("/")
def index():
    p = DIST_DIR / "index.html"
    return FileResponse(p if p.exists() else WEB_DIR / "index.html")


@app.get("/{full_path:path}")
def spa_fallback(full_path: str):
    if full_path.startswith(("api/", "ws", "uploads/", "assets/")):
        raise HTTPException(status_code=404, detail="Not found")
    p = DIST_DIR / "index.html"
    return FileResponse(p if p.exists() else WEB_DIR / "index.html")
