import html
import json
import os
import re
import secrets
import smtplib
import ssl
import urllib.request
from email.message import EmailMessage
from pathlib import Path
from typing import Tuple

USERNAME_RE = re.compile(r"^[a-z][a-z0-9]{4,31}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$")
RESERVED_USERNAMES = {"qukidev", "admin", "administrator", "support", "system", "quki"}

_ENV_LOADED = False


def load_dotenv() -> None:
    """Load KEY=VALUE pairs from project-root .env into os.environ without extra deps."""
    global _ENV_LOADED
    if _ENV_LOADED:
        return
    _ENV_LOADED = True
    env_path = Path(__file__).resolve().parent.parent / ".env"
    if not env_path.exists():
        return
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            if line.startswith("export "):
                line = line[7:].strip()
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip()
            if not key or not re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", key):
                continue
            if len(val) >= 2 and val[0] == val[-1] and val[0] in {"'", '"'}:
                val = val[1:-1]
            os.environ.setdefault(key, val)
    except Exception:
        pass


load_dotenv()

_AVATAR_GRADIENTS = [
    ("#3390EC", "#6D28D9"),
    ("#0EA5E9", "#10B981"),
    ("#EC4899", "#8B5CF6"),
    ("#F59E0B", "#EF4444"),
    ("#14B8A6", "#3B82F6"),
    ("#6366F1", "#EC4899"),
]


def normalize_phone(raw: str) -> str:
    s = (raw or "").strip()
    digits = re.sub(r"[^0-9]", "", s)
    if not digits:
        return ""
    if s.startswith("+"):
        return f"+{digits}"
    if len(digits) == 11 and digits.startswith("8"):
        return f"+7{digits[1:]}"
    return f"+{digits}"


def is_valid_phone(phone: str) -> bool:
    if not phone.startswith("+"):
        return False
    digits = phone[1:]
    return bool(digits) and all("0" <= c <= "9" for c in digits) and 10 <= len(digits) <= 15


def normalize_email(raw: str) -> str:
    return (raw or "").strip().lower()


def is_valid_email(email: str) -> bool:
    return bool(email and len(email) <= 120 and EMAIL_RE.match(email))


def normalize_username(raw: str) -> str:
    return (raw or "").strip().lower().lstrip("@")


def username_error(username: str) -> str:
    if not username:
        return "Введите юзернейм"
    if len(username) < 5:
        return "Минимум 5 символов"
    if len(username) > 32:
        return "Максимум 32 символа"
    first = username[0]
    if not ("a" <= first <= "z"):
        return "Должен начинаться с английской буквы (a–z)"
    if not all(("a" <= c <= "z") or ("0" <= c <= "9") for c in username):
        return "Только английские буквы и цифры, без точек и символов"
    if username in RESERVED_USERNAMES:
        return "Этот юзернейм зарезервирован"
    if not USERNAME_RE.match(username):
        return "Только английские буквы и цифры (5–32 символа)"
    return ""


def mask_phone(phone: str) -> str:
    if len(phone) <= 6:
        return phone
    return f"{phone[:4]} ••• •• {phone[-2:]}"


def mask_email(email: str) -> str:
    if "@" not in email:
        return email
    local, domain = email.split("@", 1)
    if len(local) <= 2:
        masked = local[0] + "•"
    else:
        masked = local[:2] + "•" * min(4, len(local) - 2)
    return f"{masked}@{domain}"


def _purpose_label(purpose: str) -> str:
    if purpose == "register":
        return "подтверждения регистрации"
    if purpose == "login":
        return "входа в аккаунт"
    if purpose == "reset":
        return "сброса пароля"
    return "подтверждения"


def _send_smtp_email(to_email: str, code: str, purpose: str) -> bool:
    host = (os.environ.get("QUKI_SMTP_HOST") or "").strip()
    user = (os.environ.get("QUKI_SMTP_USER") or "").strip()
    password = os.environ.get("QUKI_SMTP_PASSWORD") or ""
    if host.lower().endswith("gmail.com"):
        password = password.replace(" ", "")
    if not (host and user and password):
        return False

    port = int(os.environ.get("QUKI_SMTP_PORT") or "587")
    from_addr = (os.environ.get("QUKI_SMTP_FROM") or user).strip()
    use_ssl = os.environ.get("QUKI_SMTP_SSL", "").strip().lower() in {"1", "true", "yes"} or port == 465

    msg = EmailMessage()
    msg["Subject"] = f"Код Quki: {code}"
    msg["From"] = from_addr
    msg["To"] = to_email
    label = _purpose_label(purpose)
    msg.set_content(
        f"Ваш код для {label} в Quki: {code}\n\n"
        f"Код действует 10 минут. Никому его не сообщайте."
    )

    context = ssl.create_default_context()
    if use_ssl:
        with smtplib.SMTP_SSL(host, port, context=context, timeout=10) as smtp:
            smtp.login(user, password)
            smtp.send_message(msg)
    else:
        with smtplib.SMTP(host, port, timeout=10) as smtp:
            smtp.ehlo()
            smtp.starttls(context=context)
            smtp.ehlo()
            smtp.login(user, password)
            smtp.send_message(msg)
    return True


def _send_sms_webhook(phone: str, code: str, purpose: str) -> bool:
    url = (os.environ.get("QUKI_SMS_WEBHOOK_URL") or "").strip()
    if not url:
        return False
    token = (os.environ.get("QUKI_SMS_WEBHOOK_TOKEN") or "").strip()
    label = _purpose_label(purpose)
    body = json.dumps(
        {
            "phone": phone,
            "code": code,
            "purpose": purpose,
            "text": f"Quki: ваш код для {label} — {code}",
        }
    ).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=10) as resp:
        return 200 <= resp.status < 300


def _send_resend_email(to_email: str, code: str, purpose: str) -> bool:
    api_key = (os.environ.get("QUKI_RESEND_API_KEY") or "").strip()
    if not api_key:
        return False
    from_addr = (
        os.environ.get("QUKI_EMAIL_FROM")
        or os.environ.get("QUKI_SMTP_FROM")
        or "Quki <onboarding@resend.dev>"
    ).strip()
    label = _purpose_label(purpose)
    body = json.dumps(
        {
            "from": from_addr,
            "to": [to_email],
            "subject": f"Код Quki: {code}",
            "text": (
                f"Ваш код для {label} в Quki: {code}\n\n"
                f"Код действует 10 минут. Никому его не сообщайте."
            ),
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        "https://api.resend.com/emails",
        data=body,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": "QukiMessenger/3.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        return 200 <= resp.status < 300


def _send_brevo_email(to_email: str, code: str, purpose: str) -> bool:
    api_key = (os.environ.get("QUKI_BREVO_API_KEY") or "").strip()
    if not api_key:
        return False
    raw_from = (os.environ.get("QUKI_EMAIL_FROM") or os.environ.get("QUKI_SMTP_FROM") or "").strip()
    if not raw_from:
        return False
    sender_name = "Quki"
    sender_email = raw_from
    m = re.match(r"^(.*)<([^>]+)>$", raw_from)
    if m:
        sender_name = m.group(1).strip().strip('"') or "Quki"
        sender_email = m.group(2).strip()
    label = _purpose_label(purpose)
    body = json.dumps(
        {
            "sender": {"name": sender_name, "email": sender_email},
            "to": [{"email": to_email}],
            "subject": f"Код Quki: {code}",
            "textContent": (
                f"Ваш код для {label} в Quki: {code}\n\n"
                f"Код действует 10 минут. Никому его не сообщайте."
            ),
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        "https://api.brevo.com/v3/smtp/email",
        data=body,
        headers={
            "api-key": api_key,
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "QukiMessenger/3.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        return 200 <= resp.status < 300


def is_dev_otp_enabled() -> bool:
    return os.environ.get("QUKI_DEV_OTP", "").strip().lower() in {"1", "true", "yes"}


def send_otp(channel: str, target: str, code: str, purpose: str) -> Tuple[str, bool]:
    """Send OTP via configured provider. Never leaks OTP in prod responses."""
    allow_dev = is_dev_otp_enabled()
    attempted_external = False

    if channel == "email":
        if (os.environ.get("QUKI_RESEND_API_KEY") or "").strip():
            attempted_external = True
            try:
                if _send_resend_email(target, code, purpose):
                    return "resend", True
            except Exception as exc:
                print(f"[Quki OTP] Resend error: {exc}", flush=True)
        elif (os.environ.get("QUKI_BREVO_API_KEY") or "").strip():
            attempted_external = True
            try:
                if _send_brevo_email(target, code, purpose):
                    return "brevo", True
            except Exception as exc:
                print(f"[Quki OTP] Brevo error: {exc}", flush=True)
        elif (
            (os.environ.get("QUKI_SMTP_HOST") or "").strip()
            and (os.environ.get("QUKI_SMTP_USER") or "").strip()
            and (os.environ.get("QUKI_SMTP_PASSWORD") or "")
        ):
            attempted_external = True
            try:
                if _send_smtp_email(target, code, purpose):
                    return "smtp", True
            except Exception as exc:
                print(f"[Quki OTP] SMTP error: {exc}", flush=True)
    elif channel == "phone":
        if (os.environ.get("QUKI_SMS_WEBHOOK_URL") or "").strip():
            attempted_external = True
            try:
                if _send_sms_webhook(target, code, purpose):
                    return "sms", True
            except Exception as exc:
                print(f"[Quki OTP] SMS webhook error: {exc}", flush=True)

    if allow_dev:
        print(f"[Quki OTP DEV] purpose={purpose} channel={channel} target={target} code={code}", flush=True)
        return "dev", False

    if attempted_external:
        return "error", False
    return "unconfigured", False


def generate_initials_avatar(first_name: str, last_name: str, username: str, uploads_dir: Path) -> str:
    initials = ((first_name[:1] if first_name else "") + (last_name[:1] if last_name else "")).upper()
    if not initials:
        initials = (username[:2] or "Q").upper()
    initials_safe = html.escape(initials)
    c1, c2 = _AVATAR_GRADIENTS[sum(ord(ch) for ch in (username or initials)) % len(_AVATAR_GRADIENTS)]
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">'
        "<defs>"
        f'<linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
        f'<stop offset="0%" stop-color="{c1}"/>'
        f'<stop offset="100%" stop-color="{c2}"/>'
        "</linearGradient>"
        "</defs>"
        '<rect width="256" height="256" rx="128" fill="url(#g)"/>'
        f'<text x="128" y="138" text-anchor="middle" dominant-baseline="middle" '
        f'fill="#FFFFFF" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="96" font-weight="600">{initials_safe}</text>'
        "</svg>"
    )
    av_dir = uploads_dir / "avatars"
    av_dir.mkdir(parents=True, exist_ok=True)
    fname = f"init_{secrets.token_hex(8)}.svg"
    (av_dir / fname).write_text(svg, encoding="utf-8")
    return f"/uploads/avatars/{fname}"
