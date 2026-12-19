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
    digits = re.sub(r"\D", "", s)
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
    return digits.isdigit() and 10 <= len(digits) <= 15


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


def send_otp(channel: str, target: str, code: str, purpose: str) -> Tuple[str, bool]:
    """Send OTP via configured provider. Returns (mode, delivered_externally)."""
    if channel == "email":
        try:
            if _send_smtp_email(target, code, purpose):
                return "smtp", True
        except Exception as exc:
            print(f"[Quki OTP] SMTP error for {target}: {exc}", flush=True)
    elif channel == "phone":
        try:
            if _send_sms_webhook(target, code, purpose):
                return "sms", True
        except Exception as exc:
            print(f"[Quki OTP] SMS webhook error for {target}: {exc}", flush=True)

    # Fallback dev mode when external providers aren't configured
    print(f"[Quki OTP DEV] purpose={purpose} channel={channel} target={target} code={code}", flush=True)
    return "dev", False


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
