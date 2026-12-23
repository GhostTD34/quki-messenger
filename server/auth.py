import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from pathlib import Path
from typing import Optional

from .otp import load_dotenv

load_dotenv()

_ROOT_DIR = Path(__file__).resolve().parent.parent
_DATA_DIR = Path(os.environ.get("QUKI_DATA_DIR", str(_ROOT_DIR / "data")))


def _load_secret_key() -> bytes:
    env_secret = (os.environ.get("QUKI_SECRET") or "").strip()
    if len(env_secret) >= 16:
        return env_secret.encode("utf-8")
    _DATA_DIR.mkdir(parents=True, exist_ok=True)
    key_file = _DATA_DIR / ".quki_secret"
    if key_file.exists():
        raw = key_file.read_text(encoding="utf-8").strip()
        if len(raw) >= 32:
            return raw.encode("utf-8")
    generated = secrets.token_urlsafe(48)
    try:
        key_file.write_text(generated, encoding="utf-8")
        os.chmod(key_file, 0o600)
    except Exception:
        pass
    return generated.encode("utf-8")


SECRET_KEY = _load_secret_key()
TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30  # 30 days
_DUMMY_HASH = (
    "00112233445566778899aabbccddeeff:"
    "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff"
)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password[:128].encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
    return f"{salt.hex()}:{dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt_hex, hash_hex = stored.split(":", 1)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
        dk = hashlib.scrypt(password[:128].encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
        return hmac.compare_digest(dk, expected)
    except Exception:
        return False


def dummy_verify_password(password: str) -> None:
    """Run constant-cost scrypt when username does not exist to prevent timing enumeration."""
    verify_password(password, _DUMMY_HASH)


def create_token(
    user_id: int,
    username: str,
    token_version: int = 0,
    session_id: Optional[str] = None,
) -> str:
    now = int(time.time())
    payload = {
        "uid": user_id,
        "u": username,
        "tv": int(token_version or 0),
        "iat": now,
        "exp": now + TOKEN_TTL_SECONDS,
    }
    if session_id:
        payload["sid"] = session_id
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(SECRET_KEY, b64.encode("ascii"), hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).decode("ascii").rstrip("=")
    return f"{b64}.{sig_b64}"


def verify_token(token: Optional[str]) -> Optional[dict]:
    if not token or "." not in token:
        return None
    try:
        b64, sig_b64 = token.split(".", 1)
        expected_sig = hmac.new(SECRET_KEY, b64.encode("ascii"), hashlib.sha256).digest()
        expected_b64 = base64.urlsafe_b64encode(expected_sig).decode("ascii").rstrip("=")
        if not hmac.compare_digest(sig_b64, expected_b64):
            return None
        pad = "=" * (-len(b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(b64 + pad).decode("utf-8"))
        if payload.get("act") is not None:
            return None
        if "uid" not in payload or payload.get("exp", 0) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def create_action_token(action: str, claims: dict, ttl_seconds: int = 1800) -> str:
    payload = {
        **claims,
        "act": action,
        "jti": secrets.token_hex(12),
        "exp": int(time.time()) + ttl_seconds,
    }
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(SECRET_KEY, b64.encode("ascii"), hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).decode("ascii").rstrip("=")
    return f"{b64}.{sig_b64}"


def verify_action_token(token: Optional[str], expected_action: str) -> Optional[dict]:
    if not token or "." not in token:
        return None
    try:
        b64, sig_b64 = token.split(".", 1)
        expected_sig = hmac.new(SECRET_KEY, b64.encode("ascii"), hashlib.sha256).digest()
        expected_b64 = base64.urlsafe_b64encode(expected_sig).decode("ascii").rstrip("=")
        if not hmac.compare_digest(sig_b64, expected_b64):
            return None
        pad = "=" * (-len(b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(b64 + pad).decode("utf-8"))
        if payload.get("act") != expected_action:
            return None
        if payload.get("exp", 0) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def generate_otp_code() -> str:
    return f"{secrets.randbelow(900000) + 100000:06d}"


def hash_otp(code: str, target: str, purpose: str) -> str:
    msg = f"{purpose}:{target}:{code.strip()}".encode("utf-8")
    return hmac.new(SECRET_KEY, msg, hashlib.sha256).hexdigest()


def verify_otp(code: str, target: str, purpose: str, stored_hash: str) -> bool:
    expected = hash_otp(code, target, purpose)
    return hmac.compare_digest(expected, stored_hash or "")
