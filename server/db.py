import json
import os
import re
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from .auth import hash_password

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("QUKI_DATA_DIR", str(ROOT_DIR / "data")))
DB_PATH = DATA_DIR / "quki.db"

_IDENT_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")

DATA_DIR.mkdir(parents=True, exist_ok=True)


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), timeout=5.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute("PRAGMA busy_timeout=5000;")
    conn.create_function(
        "u_lower",
        1,
        lambda s: s.casefold() if isinstance(s, str) else "",
        deterministic=True,
    )
    return conn


@contextmanager
def db_conn():
    conn = get_conn()
    try:
        yield conn
    except BaseException:
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        conn.close()


def _ensure_column(cur: sqlite3.Cursor, table: str, col: str, ddl: str):
    if not _IDENT_RE.match(table) or not _IDENT_RE.match(col):
        raise ValueError(f"Invalid SQL identifier: {table}.{col}")
    cols = {r["name"] for r in cur.execute(f"PRAGMA table_info({table})").fetchall()}
    if col not in cols:
        cur.execute(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")


def init_db():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with db_conn() as conn:
        _init_db_inner(conn)


def _init_db_inner(conn: sqlite3.Connection):
    conn.execute("PRAGMA journal_mode=WAL;")
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            display_name TEXT NOT NULL,
            first_name TEXT DEFAULT '',
            last_name TEXT DEFAULT '',
            phone TEXT DEFAULT '',
            email TEXT DEFAULT '',
            phone_verified INTEGER DEFAULT 0,
            email_verified INTEGER DEFAULT 0,
            is_dev INTEGER DEFAULT 0,
            password_hash TEXT NOT NULL,
            bio TEXT DEFAULT '',
            avatar_url TEXT DEFAULT '',
            is_verified INTEGER DEFAULT 0,
            theme_accent TEXT DEFAULT 'blue',
            last_seen INTEGER DEFAULT 0,
            created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS verification_codes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            target TEXT NOT NULL,
            channel TEXT NOT NULL,
            purpose TEXT NOT NULL,
            code_hash TEXT NOT NULL,
            attempts INTEGER DEFAULT 0,
            expires_at INTEGER NOT NULL,
            used INTEGER DEFAULT 0,
            created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS follows (
            follower_id INTEGER NOT NULL,
            following_id INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            PRIMARY KEY (follower_id, following_id),
            FOREIGN KEY (follower_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (following_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS close_friends (
            user_id INTEGER NOT NULL,
            friend_id INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            PRIMARY KEY (user_id, friend_id),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (friend_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS notes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL UNIQUE,
            text TEXT NOT NULL,
            mood_emoji TEXT DEFAULT '☕',
            close_friends_only INTEGER DEFAULT 0,
            created_at INTEGER NOT NULL,
            expires_at INTEGER NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS stories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            media_url TEXT NOT NULL,
            media_type TEXT DEFAULT 'image',
            caption TEXT DEFAULT '',
            close_friends_only INTEGER DEFAULT 0,
            created_at INTEGER NOT NULL,
            expires_at INTEGER NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS story_views (
            story_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            viewed_at INTEGER NOT NULL,
            PRIMARY KEY (story_id, user_id),
            FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS posts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            media_url TEXT NOT NULL,
            media_type TEXT DEFAULT 'image',
            media_items TEXT DEFAULT '[]',
            caption TEXT DEFAULT '',
            location TEXT DEFAULT '',
            channel_id INTEGER,
            created_at INTEGER NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS post_likes (
            post_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            PRIMARY KEY (post_id, user_id),
            FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS post_bookmarks (
            post_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            PRIMARY KEY (post_id, user_id),
            FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS post_comments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            post_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            text TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS chats (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            type TEXT NOT NULL DEFAULT 'dm',
            title TEXT DEFAULT '',
            description TEXT DEFAULT '',
            avatar_url TEXT DEFAULT '',
            theme TEXT DEFAULT 'obsidian',
            pinned_msg_id INTEGER,
            linked_user_id INTEGER,
            created_by INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS chat_members (
            chat_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            role TEXT DEFAULT 'member',
            last_read_msg_id INTEGER DEFAULT 0,
            pinned INTEGER DEFAULT 0,
            joined_at INTEGER NOT NULL,
            PRIMARY KEY (chat_id, user_id),
            FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            chat_id INTEGER NOT NULL,
            sender_id INTEGER NOT NULL,
            kind TEXT NOT NULL DEFAULT 'text',
            text TEXT DEFAULT '',
            media_url TEXT DEFAULT '',
            reply_to_id INTEGER,
            shared_post_id INTEGER,
            story_id INTEGER,
            is_burned INTEGER DEFAULT 0,
            duration_sec INTEGER DEFAULT 0,
            edited_at INTEGER DEFAULT 0,
            is_deleted INTEGER DEFAULT 0,
            forwarded_from TEXT DEFAULT '',
            created_at INTEGER NOT NULL,
            FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
            FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS message_reactions (
            message_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            emoji TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            PRIMARY KEY (message_id, user_id, emoji),
            FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS blocked_users (
            user_id INTEGER NOT NULL,
            blocked_id INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            PRIMARY KEY (user_id, blocked_id),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            actor_id INTEGER NOT NULL,
            kind TEXT NOT NULL,
            entity_id INTEGER DEFAULT 0,
            text TEXT DEFAULT '',
            is_read INTEGER DEFAULT 0,
            created_at INTEGER NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS app_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS used_action_tokens (
            jti TEXT PRIMARY KEY,
            expires_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_sessions (
            id TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            device_name TEXT DEFAULT '',
            ip_address TEXT DEFAULT '',
            user_agent TEXT DEFAULT '',
            created_at INTEGER NOT NULL,
            last_active_at INTEGER NOT NULL,
            revoked INTEGER DEFAULT 0,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS reports (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            reporter_id INTEGER NOT NULL,
            target_type TEXT NOT NULL,
            target_id INTEGER NOT NULL,
            reason TEXT NOT NULL,
            details TEXT DEFAULT '',
            created_at INTEGER NOT NULL,
            FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS push_subscriptions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            endpoint TEXT NOT NULL UNIQUE,
            p256dh TEXT NOT NULL,
            auth TEXT NOT NULL,
            user_agent TEXT DEFAULT '',
            created_at INTEGER NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id);
        CREATE INDEX IF NOT EXISTS idx_reports_target ON reports(target_type, target_id);
        CREATE INDEX IF NOT EXISTS idx_reports_reporter ON reports(reporter_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, revoked, last_active_at DESC);
        CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, id);
        CREATE INDEX IF NOT EXISTS idx_chat_members_user ON chat_members(user_id);
        CREATE INDEX IF NOT EXISTS idx_follows_following ON follows(following_id);
        CREATE INDEX IF NOT EXISTS idx_post_comments_post ON post_comments(post_id);
        CREATE INDEX IF NOT EXISTS idx_post_bookmarks_user ON post_bookmarks(user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_posts_user ON posts(user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_chats_linked ON chats(linked_user_id);
        CREATE INDEX IF NOT EXISTS idx_notes_exp ON notes(expires_at);
        CREATE INDEX IF NOT EXISTS idx_stories_exp ON stories(expires_at);
        CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, id DESC);
        CREATE INDEX IF NOT EXISTS idx_vc_target ON verification_codes(target, channel, purpose, id DESC);
        """
    )

    # Safe incremental migrations for existing databases
    _ensure_column(cur, "users", "privacy_last_seen", "TEXT DEFAULT 'everyone'")
    _ensure_column(cur, "users", "privacy_read_receipts", "INTEGER DEFAULT 1")
    _ensure_column(cur, "users", "privacy_messages", "TEXT DEFAULT 'everyone'")
    _ensure_column(cur, "users", "privacy_calls", "TEXT DEFAULT 'everyone'")
    _ensure_column(cur, "users", "privacy_groups", "TEXT DEFAULT 'everyone'")
    _ensure_column(cur, "users", "privacy_stories", "TEXT DEFAULT 'everyone'")
    _ensure_column(cur, "users", "privacy_typing", "INTEGER DEFAULT 1")
    _ensure_column(cur, "users", "first_name", "TEXT DEFAULT ''")
    _ensure_column(cur, "users", "last_name", "TEXT DEFAULT ''")
    _ensure_column(cur, "users", "phone", "TEXT DEFAULT ''")
    _ensure_column(cur, "users", "email", "TEXT DEFAULT ''")
    _ensure_column(cur, "users", "phone_verified", "INTEGER DEFAULT 0")
    _ensure_column(cur, "users", "email_verified", "INTEGER DEFAULT 0")
    _ensure_column(cur, "users", "is_dev", "INTEGER DEFAULT 0")
    _ensure_column(cur, "users", "token_version", "INTEGER DEFAULT 0")
    cur.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone) WHERE phone != ''")
    cur.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email != ''")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_users_lower_username ON users(lower(username))")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_users_lower_email ON users(lower(email))")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_stories_user ON stories(user_id)")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_blocked_blocked ON blocked_users(blocked_id)")
    cur.execute("CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(user_id, is_read)")
    _ensure_column(cur, "chat_members", "muted", "INTEGER DEFAULT 0")
    _ensure_column(cur, "notes", "close_friends_only", "INTEGER DEFAULT 0")
    _ensure_column(cur, "stories", "close_friends_only", "INTEGER DEFAULT 0")
    _ensure_column(cur, "posts", "media_items", "TEXT DEFAULT '[]'")
    _ensure_column(cur, "posts", "channel_id", "INTEGER")
    _ensure_column(cur, "chats", "pinned_msg_id", "INTEGER")
    _ensure_column(cur, "chats", "linked_user_id", "INTEGER")
    _ensure_column(cur, "chats", "dm_pair_key", "TEXT DEFAULT ''")
    _ensure_column(cur, "messages", "edited_at", "INTEGER DEFAULT 0")
    _ensure_column(cur, "messages", "is_deleted", "INTEGER DEFAULT 0")
    _ensure_column(cur, "messages", "forwarded_from", "TEXT DEFAULT ''")

    # Backfill canonical dm_pair_key for existing DM/Saved chats safely
    dm_rows = cur.execute("SELECT id FROM chats WHERE type='dm' AND (dm_pair_key IS NULL OR dm_pair_key='')").fetchall()
    for drow in dm_rows:
        mids = sorted(
            r["user_id"]
            for r in cur.execute("SELECT user_id FROM chat_members WHERE chat_id=?", (drow["id"],)).fetchall()
        )
        if len(mids) == 1:
            pkey = f"saved:{mids[0]}"
        elif len(mids) == 2:
            pkey = f"dm:{mids[0]}:{mids[1]}"
        else:
            continue
        exists_key = cur.execute("SELECT id FROM chats WHERE dm_pair_key=? LIMIT 1", (pkey,)).fetchone()
        if not exists_key:
            cur.execute("UPDATE chats SET dm_pair_key=? WHERE id=?", (pkey, drow["id"]))
    cur.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_chats_dm_pair ON chats(dm_pair_key) WHERE dm_pair_key != ''")

    # Run one-time v3 seed upgrade only once (never overwrite user changes on restarts!)
    migrated_v3 = cur.execute("SELECT 1 FROM app_meta WHERE key='seed_v3_migrated'").fetchone()
    if not migrated_v3:
        alex_row = cur.execute("SELECT id FROM users WHERE username='alex_quki'").fetchone()
        mira_row = cur.execute("SELECT id FROM users WHERE username='mira_wave'").fetchone()
        if alex_row:
            cur.execute(
                "UPDATE chats SET linked_user_id=? WHERE type='channel' AND created_by=? AND linked_user_id IS NULL",
                (alex_row["id"], alex_row["id"]),
            )
            if mira_row:
                cur.execute(
                    "INSERT OR IGNORE INTO close_friends(user_id, friend_id, created_at) VALUES (?,?,?)",
                    (alex_row["id"], mira_row["id"], int(time.time())),
                )
                cur.execute(
                    "INSERT OR IGNORE INTO close_friends(user_id, friend_id, created_at) VALUES (?,?,?)",
                    (mira_row["id"], alex_row["id"], int(time.time())),
                )
            first_post = cur.execute("SELECT id, media_url, media_items FROM posts ORDER BY id ASC LIMIT 1").fetchone()
            if first_post and (not first_post["media_items"] or first_post["media_items"] == "[]"):
                items = json.dumps([
                    {"url": first_post["media_url"], "type": "image"},
                    {"url": "/uploads/seed/post_brutalist.jpg", "type": "image"},
                ])
                cur.execute("UPDATE posts SET media_items=? WHERE id=?", (items, first_post["id"]))
        cur.execute("INSERT OR IGNORE INTO app_meta(key, value) VALUES ('seed_v3_migrated', '1')")

    conn.commit()

    is_render = bool(os.environ.get("RENDER") or os.environ.get("QUKI_ENV") == "prod")
    seed_demo = os.environ.get("QUKI_SEED_DEMO", "0" if is_render else "1") == "1"
    dev_accounts = os.environ.get("QUKI_DEV_ACCOUNTS", "0" if is_render else "1") == "1"

    count = cur.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    if count == 0 and seed_demo:
        _seed_demo_data(conn)
    if dev_accounts:
        _ensure_dev_account(conn)
        _ensure_test_account(conn)


def _ensure_dev_account(conn: sqlite3.Connection):
    """Idempotently ensure the developer account (email: 123456, password: 654321) exists."""
    cur = conn.cursor()
    existing = cur.execute(
        "SELECT id FROM users WHERE is_dev=1 OR email='123456' LIMIT 1"
    ).fetchone()
    if existing:
        cur.execute(
            "UPDATE users SET is_dev=1, email='123456', email_verified=1, phone_verified=1 WHERE id=?",
            (existing["id"],),
        )
        conn.commit()
        return

    now = int(time.time())
    cur.execute(
        """
        INSERT INTO users(
            username, display_name, first_name, last_name,
            phone, email, phone_verified, email_verified, is_dev,
            password_hash, bio, avatar_url, is_verified, theme_accent, last_seen, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        """,
        (
            "qukidev",
            "Developer",
            "Developer",
            "Quki",
            "",
            "123456",
            1,
            1,
            1,
            hash_password("654321"),
            "Аккаунт разработчика Quki",
            "/assets/quki-logo.png",
            1,
            "blue",
            now,
            now,
        ),
    )
    dev_id = cur.lastrowid
    for crow in cur.execute("SELECT id FROM chats WHERE type='channel' AND title='Quki Updates'").fetchall():
        cur.execute(
            "INSERT OR IGNORE INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?,?,'member',?)",
            (crow["id"], dev_id, now),
        )
    conn.commit()


def _ensure_test_account(conn: sqlite3.Connection):
    """Idempotently ensure the permanent test account (login: me, password: 1) exists."""
    cur = conn.cursor()
    existing = cur.execute(
        "SELECT id FROM users WHERE lower(username)='me' LIMIT 1"
    ).fetchone()
    if existing:
        return

    now = int(time.time())
    cur.execute(
        """
        INSERT INTO users(
            username, display_name, first_name, last_name,
            phone, email, phone_verified, email_verified, is_dev,
            password_hash, bio, avatar_url, is_verified, theme_accent, last_seen, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        """,
        (
            "me",
            "Me",
            "Me",
            "",
            "",
            "me@quki.local",
            1,
            1,
            0,
            hash_password("1"),
            "Тестовый аккаунт Quki",
            "/assets/quki-logo.png",
            0,
            "blue",
            now,
            now,
        ),
    )
    test_id = cur.lastrowid
    for crow in cur.execute("SELECT id FROM chats WHERE type='channel' AND title='Quki Updates'").fetchall():
        cur.execute(
            "INSERT OR IGNORE INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?,?,'member',?)",
            (crow["id"], test_id, now),
        )
    conn.commit()


def _seed_demo_data(conn: sqlite3.Connection):
    now = int(time.time())
    cur = conn.cursor()
    demo_pw = hash_password("quki1234")

    users_seed = [
        ("alex_quki", "Алекс", demo_pw, "Продукт, минимализм и быстрые чаты.", "/uploads/seed/av_alex.jpg", 1, "blue", now - 25),
        ("mira_wave", "Мира", demo_pw, "Архитектура, 35mm плёнка и тихие города.", "/uploads/seed/av_mira.jpg", 1, "blue", now - 60),
        ("timur_dev", "Тимур", demo_pw, "Инженер. Кофе, код и горы по выходным.", "/uploads/seed/av_timur.jpg", 0, "blue", now - 180),
        ("sofia_art", "София", demo_pw, "Фотограф · свет и геометрия", "/uploads/seed/av_sofia.jpg", 1, "blue", now - 420),
    ]
    user_ids = {}
    for u, dn, pw, bio, av, ver, acc, ls in users_seed:
        cur.execute(
            "INSERT INTO users(username, display_name, password_hash, bio, avatar_url, is_verified, theme_accent, last_seen, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
            (u, dn, pw, bio, av, ver, acc, ls, now - 86400 * 5),
        )
        user_ids[u] = cur.lastrowid

    alex, mira, timur, sofia = user_ids["alex_quki"], user_ids["mira_wave"], user_ids["timur_dev"], user_ids["sofia_art"]

    follows = [
        (alex, mira), (alex, timur), (alex, sofia),
        (mira, alex), (mira, timur), (mira, sofia),
        (timur, alex), (timur, mira),
        (sofia, alex), (sofia, mira),
    ]
    for f1, f2 in follows:
        cur.execute("INSERT OR IGNORE INTO follows(follower_id, following_id, created_at) VALUES (?,?,?)", (f1, f2, now - 7200))

    # Close friends mutual between Alex & Mira
    cur.execute("INSERT OR IGNORE INTO close_friends(user_id, friend_id, created_at) VALUES (?,?,?)", (alex, mira, now - 5000))
    cur.execute("INSERT OR IGNORE INTO close_friends(user_id, friend_id, created_at) VALUES (?,?,?)", (mira, alex, now - 5000))

    notes = [
        (alex, "Работаем над Quki v2", "💻", 0),
        (mira, "Дождь и плёнка", "🎧", 0),
        (timur, "За эспрессо через 15 мин", "☕", 0),
        (sofia, "Снимаю в центре", "📍", 0),
    ]
    for uid, txt, emo, cf in notes:
        cur.execute(
            "INSERT INTO notes(user_id, text, mood_emoji, close_friends_only, created_at, expires_at) VALUES (?,?,?,?,?,?)",
            (uid, txt, emo, cf, now - 1800, now + 86400),
        )

    stories_seed = [
        (mira, "/uploads/seed/story_mira.jpg", "Ночной переулок после дождя", 1, now - 3600),
        (timur, "/uploads/seed/story_timur.jpg", "Синий час у озера", 0, now - 2400),
        (sofia, "/uploads/seed/story_sofia.jpg", "Свет и бетон в 17:40", 0, now - 1500),
        (alex, "/uploads/seed/story_alex.jpg", "Утренний эспрессо перед релизом", 0, now - 900),
    ]
    story_ids = []
    for uid, url, cap, cf, ct in stories_seed:
        cur.execute(
            "INSERT INTO stories(user_id, media_url, media_type, caption, close_friends_only, created_at, expires_at) VALUES (?,?,?,?,?,?,?)",
            (uid, url, "image", cap, cf, ct, now + 86400),
        )
        story_ids.append(cur.lastrowid)

    # Posts (first post is a 2-photo carousel!)
    carousel_json = json.dumps([
        {"url": "/uploads/seed/post_tokyo.jpg", "type": "image"},
        {"url": "/uploads/seed/post_brutalist.jpg", "type": "image"},
    ])
    posts_seed = [
        (mira, "/uploads/seed/post_tokyo.jpg", carousel_json, "Тихий дождь в переулках Сибуи. Свайпни — второй кадр про свет и геометрию.", "Токио", now - 14000),
        (sofia, "/uploads/seed/post_brutalist.jpg", "[]", "Чистая геометрия, бетон и последний луч солнца перед закатом.", "Берлин", now - 10200),
        (timur, "/uploads/seed/post_lake.jpg", "[]", "Никакого шума, только туман и холодная вода на рассвете.", "Северное озеро", now - 6800),
        (alex, "/uploads/seed/post_espresso.jpg", "[]", "Короткая пауза на двойной эспрессо. Спокойный интерфейс — спокойная голова.", "Алматы", now - 2400),
    ]
    post_ids = []
    for uid, url, items, cap, loc, ct in posts_seed:
        cur.execute(
            "INSERT INTO posts(user_id, media_url, media_type, media_items, caption, location, created_at) VALUES (?,?,?,?,?,?,?)",
            (uid, url, "image", items, cap, loc, ct),
        )
        post_ids.append(cur.lastrowid)

    for pid in post_ids:
        cur.execute("INSERT OR IGNORE INTO post_likes(post_id, user_id, created_at) VALUES (?,?,?)", (pid, alex, now - 1000))
        cur.execute("INSERT OR IGNORE INTO post_likes(post_id, user_id, created_at) VALUES (?,?,?)", (pid, mira, now - 900))
    cur.execute("INSERT OR IGNORE INTO post_likes(post_id, user_id, created_at) VALUES (?,?,?)", (post_ids[0], sofia, now - 800))
    cur.execute("INSERT OR IGNORE INTO post_likes(post_id, user_id, created_at) VALUES (?,?,?)", (post_ids[0], timur, now - 700))
    cur.execute("INSERT OR IGNORE INTO post_bookmarks(post_id, user_id, created_at) VALUES (?,?,?)", (post_ids[0], alex, now - 500))

    comments_seed = [
        (post_ids[0], alex, "Очень чистый кадр, цвета супер"),
        (post_ids[0], sofia, "Плёнка здесь прямо в точку"),
        (post_ids[1], mira, "Обожаю такой свет на бетоне"),
        (post_ids[2], alex, "Вот это тишина"),
    ]
    for pid, uid, txt in comments_seed:
        cur.execute("INSERT INTO post_comments(post_id, user_id, text, created_at) VALUES (?,?,?,?)", (pid, uid, txt, now - 600))

    # 1) DM Alex <-> Mira
    cur.execute("INSERT INTO chats(type, title, theme, created_by, created_at, updated_at) VALUES ('dm', '', 'obsidian', ?, ?, ?)", (alex, now - 7200, now - 120))
    c_dm_mira = cur.lastrowid
    cur.execute("INSERT INTO chat_members(chat_id, user_id, role, pinned, joined_at) VALUES (?, ?, 'member', 1, ?)", (c_dm_mira, alex, now - 7200))
    cur.execute("INSERT INTO chat_members(chat_id, user_id, role, pinned, joined_at) VALUES (?, ?, 'member', 1, ?)", (c_dm_mira, mira, now - 7200))

    cur.execute("INSERT INTO messages(chat_id, sender_id, kind, text, created_at) VALUES (?,?, 'text', ?, ?)",
                (c_dm_mira, mira, "Привет! Выложила вчерашний кадр из Токио в ленту", now - 3600))
    cur.execute("INSERT INTO messages(chat_id, sender_id, kind, text, shared_post_id, created_at) VALUES (?,?, 'shared_post', ?, ?, ?)",
                (c_dm_mira, mira, "Посмотри, как вписалось", post_ids[0], now - 3550))
    m2 = cur.lastrowid
    cur.execute("INSERT INTO messages(chat_id, sender_id, kind, text, reply_to_id, created_at) VALUES (?,?, 'text', ?, ?, ?)",
                (c_dm_mira, alex, "Очень круто получилось, минимум лишнего", m2, now - 3400))
    m3 = cur.lastrowid
    cur.execute("INSERT INTO messages(chat_id, sender_id, kind, text, story_id, created_at) VALUES (?,?, 'story_reply', ?, ?, ?)",
                (c_dm_mira, alex, "На какую камеру снимала?", story_ids[0], now - 2800))
    m4 = cur.lastrowid
    cur.execute("INSERT INTO messages(chat_id, sender_id, kind, text, created_at) VALUES (?,?, 'text', ?, ?)",
                (c_dm_mira, mira, "На 35mm. Кстати, нажми на иконку ТВ сверху — посмотрим Qukis вместе!", now - 120))
    m5 = cur.lastrowid

    cur.execute("INSERT INTO message_reactions(message_id, user_id, emoji, created_at) VALUES (?,?,?,?)", (m2, alex, "❤️", now - 3500))
    cur.execute("INSERT INTO message_reactions(message_id, user_id, emoji, created_at) VALUES (?,?,?,?)", (m3, mira, "👍", now - 3300))
    cur.execute("UPDATE chat_members SET last_read_msg_id=? WHERE chat_id=? AND user_id=?", (m4, c_dm_mira, alex))
    cur.execute("UPDATE chat_members SET last_read_msg_id=? WHERE chat_id=? AND user_id=?", (m5, c_dm_mira, mira))

    # 2) DM Alex <-> Timur
    cur.execute("INSERT INTO chats(type, title, theme, created_by, created_at, updated_at) VALUES ('dm', '', 'obsidian', ?, ?, ?)", (timur, now - 5400, now - 400))
    c_dm_timur = cur.lastrowid
    cur.execute("INSERT INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)", (c_dm_timur, alex, now - 5400))
    cur.execute("INSERT INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)", (c_dm_timur, timur, now - 5400))

    cur.execute("INSERT INTO messages(chat_id, sender_id, kind, text, created_at) VALUES (?,?, 'text', ?, ?)",
                (c_dm_timur, timur, "Скинул исходник на 1 просмотр, глянь пока не сгорело", now - 500))
    cur.execute("INSERT INTO messages(chat_id, sender_id, kind, text, media_url, is_burned, created_at) VALUES (?,?, 'secret_image', ?, ?, 0, ?)",
                (c_dm_timur, timur, "", "/uploads/seed/secret_drop.jpg", now - 400))
    cur.execute("UPDATE chat_members SET last_read_msg_id=? WHERE chat_id=? AND user_id=?", (cur.lastrowid, c_dm_timur, timur))

    # 3) Group: Quki Team
    cur.execute(
        "INSERT INTO chats(type, title, description, avatar_url, theme, created_by, created_at, updated_at) VALUES ('group', ?, ?, ?, 'obsidian', ?, ?, ?)",
        ("Quki Team", "Обсуждение дизайна и архитектуры Quki", "/assets/quki-logo.png", alex, now - 10000, now - 700),
    )
    c_group = cur.lastrowid
    for uid, role in [(alex, "owner"), (mira, "admin"), (timur, "member"), (sofia, "member")]:
        cur.execute("INSERT INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?,?,?,?)", (c_group, uid, role, now - 10000))

    cur.execute("INSERT INTO messages(chat_id, sender_id, kind, text, created_at) VALUES (?,?, 'text', ?, ?)",
                (c_group, alex, "Пересобрали Quki с Qukis, видео-кружочками, звонками и Watch Together!", now - 4500))
    gm1 = cur.lastrowid
    cur.execute("UPDATE chats SET pinned_msg_id=? WHERE id=?", (gm1, c_group))
    cur.execute("INSERT INTO messages(chat_id, sender_id, kind, text, created_at) VALUES (?,?, 'text', ?, ?)",
                (c_group, sofia, "Вот теперь реально ощущается как Telegram + Instagram", now - 2100))
    cur.execute("INSERT INTO messages(chat_id, sender_id, kind, text, created_at) VALUES (?,?, 'text', ?, ?)",
                (c_group, timur, "А ещё теперь можно закреплять, редактировать и пересылать сообщения", now - 700))
    cur.execute("INSERT INTO message_reactions(message_id, user_id, emoji, created_at) VALUES (?,?,?,?)", (gm1, mira, "🔥", now - 4000))

    # 4) Channel: Quki Updates (linked to Alex's profile!)
    cur.execute(
        "INSERT INTO chats(type, title, description, avatar_url, theme, linked_user_id, created_by, created_at, updated_at) VALUES ('channel', ?, ?, ?, 'obsidian', ?, ?, ?, ?)",
        ("Quki Updates", "Обновления, релизы и визуальные дропы Quki", "/assets/quki-logo.png", alex, alex, now - 12000, now - 1800),
    )
    c_chan = cur.lastrowid
    for uid, role in [(alex, "owner"), (mira, "member"), (timur, "member"), (sofia, "member")]:
        cur.execute("INSERT INTO chat_members(chat_id, user_id, role, joined_at) VALUES (?,?,?,?)", (c_chan, uid, role, now - 12000))

    cur.execute("INSERT INTO messages(chat_id, sender_id, kind, text, media_url, created_at) VALUES (?,?, 'image', ?, ?, ?)",
                (c_chan, alex, "Quki v3 — строгий минимализм + полный набор фич.\n• Видео-кружочки, WebRTC-звонки и Watch Together Qukis\n• Карусели, Close Friends и синхронизация канала с профилем", "/uploads/seed/post_brutalist.jpg", now - 1800))

    conn.commit()
