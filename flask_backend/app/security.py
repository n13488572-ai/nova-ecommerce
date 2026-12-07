import base64
import binascii
import hashlib
import json
import re
import secrets
import time
from datetime import datetime, timezone
from functools import wraps
from urllib.parse import urlparse
from flask import current_app, g, jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash
from .extensions import db
from .models import AdminActivityLog, SessionToken, User

SESSION_COOKIE_NAME = "nova_session"
GUEST_CART_COOKIE_NAME = "nova_guest_cart"

_login_failures: dict[str, list[float]] = {}
LOGIN_WINDOW_SECONDS = 300
LOGIN_MAX_ATTEMPTS = 5


def hash_password(password: str) -> str:
    return generate_password_hash(password, method="scrypt")


def verify_password(password: str, stored_hash: str) -> bool:
    return check_password_hash(stored_hash, password)


def generate_opaque_token() -> str:
    return secrets.token_hex(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def check_login_rate_limit(key: str) -> tuple[bool, int]:
    now = time.time()
    recent = [ts for ts in _login_failures.get(key, []) if now - ts < LOGIN_WINDOW_SECONDS]
    _login_failures[key] = recent
    if len(recent) >= LOGIN_MAX_ATTEMPTS:
        retry_after = max(1, int(LOGIN_WINDOW_SECONDS - (now - recent[0])))
        return False, retry_after
    return True, 0


def record_failed_login(key: str) -> None:
    now = time.time()
    recent = [ts for ts in _login_failures.get(key, []) if now - ts < LOGIN_WINDOW_SECONDS]
    recent.append(now)
    _login_failures[key] = recent


def clear_login_failures(key: str) -> None:
    _login_failures.pop(key, None)


_ALLOWED_RASTER_MIME_EXTS = {
    "image/jpeg": (".jpg", ".jpeg"),
    "image/png": (".png",),
    "image/webp": (".webp",),
}
MAX_UPLOAD_IMAGE_BYTES = 2 * 1024 * 1024
_DATA_URI_RE = re.compile(r"^data:(image/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$", re.IGNORECASE)
_ASSET_EXT_RE = re.compile(r"\.(?:jpg|jpeg|png|webp)$", re.IGNORECASE)


def has_matching_raster_magic_bytes(raw: bytes, mime_type: str) -> bool:
    if mime_type == "image/jpeg":
        return len(raw) >= 3 and raw[:3] == b"\xff\xd8\xff"
    if mime_type == "image/png":
        return len(raw) >= 8 and raw[:8] == b"\x89PNG\r\n\x1a\n"
    if mime_type == "image/webp":
        return len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"
    return False


def validate_and_encode_image_upload(filename: str, mime_type: str, raw_or_b64: bytes | str) -> tuple[bool, dict | str]:
    clean_name = filename.strip().lower()
    clean_mime = mime_type.strip().lower()
    if not clean_name or ".." in clean_name or "/" in clean_name or "\\" in clean_name:
        return False, "Invalid image filename."
    allowed_exts = _ALLOWED_RASTER_MIME_EXTS.get(clean_mime)
    if not allowed_exts or not any(clean_name.endswith(ext) for ext in allowed_exts):
        return False, "Only JPEG, PNG, and WebP images are permitted."

    if isinstance(raw_or_b64, bytes):
        raw_bytes = raw_or_b64
    else:
        payload = raw_or_b64.strip()
        m = _DATA_URI_RE.match(re.sub(r"\s+", "", payload))
        if m:
            payload = m.group(2)
        else:
            payload = re.sub(r"\s+", "", payload)
        if not payload:
            return False, "Malformed base64 image payload."
        try:
            raw_bytes = base64.b64decode(payload, validate=True)
        except (binascii.Error, ValueError):
            return False, "Malformed base64 image payload."

    if len(raw_bytes) <= 0 or len(raw_bytes) > MAX_UPLOAD_IMAGE_BYTES:
        return False, "Uploaded image must be between 1 byte and 2 MB."
    if not has_matching_raster_magic_bytes(raw_bytes, clean_mime):
        return False, "File signature does not match declared JPEG, PNG, or WebP format."

    encoded = base64.b64encode(raw_bytes).decode("ascii")
    return True, {
        "imageUrl": f"data:{clean_mime};base64,{encoded}",
        "mimeType": clean_mime,
        "sizeBytes": len(raw_bytes),
    }


def is_valid_image_url(url: str) -> bool:
    trimmed = url.strip()
    if not trimmed:
        return False
    if trimmed.startswith("/src/assets/"):
        return ".." not in trimmed and bool(_ASSET_EXT_RE.search(trimmed))
    m = _DATA_URI_RE.match(trimmed)
    if m:
        mime = m.group(1).lower()
        try:
            raw = base64.b64decode(m.group(2), validate=True)
        except (binascii.Error, ValueError):
            return False
        return 0 < len(raw) <= MAX_UPLOAD_IMAGE_BYTES and has_matching_raster_magic_bytes(raw, mime)
    parsed = urlparse(trimmed)
    if parsed.scheme == "https" and bool(parsed.netloc):
        return True
    if parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1"):
        return True
    return False


def load_session_into_g() -> None:
    g.auth_user = None
    g.csrf_token = None
    g.session_token_hash = None

    auth_header = request.headers.get("Authorization", "")
    raw_token = (
        auth_header[7:].strip()
        if auth_header.startswith("Bearer ")
        else request.cookies.get(SESSION_COOKIE_NAME, "")
    )
    if not raw_token:
        return

    token_hash = hash_token(raw_token)
    session_row = SessionToken.query.filter_by(token_hash=token_hash).first()
    if not session_row:
        return

    expires_at = session_row.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    user = db.session.get(User, session_row.user_id)
    if expires_at <= datetime.now(timezone.utc) or not user or user.is_active != 1:
        db.session.delete(session_row)
        db.session.commit()
        return

    g.auth_user = user
    g.csrf_token = session_row.csrf_token
    g.session_token_hash = token_hash


def verify_csrf_for_mutations():
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return None
    if not request.path.startswith("/api"):
        return None

    has_bearer = request.headers.get("Authorization", "").startswith("Bearer ")
    if g.get("auth_user") and not has_bearer:
        csrf_header = request.headers.get("X-CSRF-Token", "")
        if not csrf_header or csrf_header != g.get("csrf_token"):
            return jsonify({"error": "Invalid or missing CSRF token."}), 403
        return None

    # For unauthenticated or guest cookie mutations, enforce same-origin / allowed origin when Origin is sent
    requested_with = request.headers.get("X-Requested-With")
    csrf_header = request.headers.get("X-CSRF-Token")
    origin = request.headers.get("Origin")
    if not requested_with and not csrf_header and origin:
        allowed_origins = set(current_app.config.get("CORS_ALLOWED_ORIGINS") or [])
        parsed = urlparse(origin)
        host = request.host
        if origin not in allowed_origins and parsed.netloc != host:
            return jsonify({"error": "Cross-origin request blocked."}), 403
    return None


def apply_cors_headers(resp):
    origin = request.headers.get("Origin")
    allowed_origins = current_app.config.get("CORS_ALLOWED_ORIGINS") or []
    if origin and origin in allowed_origins:
        resp.headers["Access-Control-Allow-Origin"] = origin
        resp.headers["Access-Control-Allow-Credentials"] = "true"
        resp.headers["Access-Control-Allow-Headers"] = (
            "Content-Type, Authorization, X-CSRF-Token, X-Requested-With"
        )
        resp.headers["Access-Control-Allow-Methods"] = "GET, POST, PATCH, PUT, DELETE, OPTIONS"
        resp.headers.add("Vary", "Origin")
    return resp


def login_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not g.get("auth_user"):
            return jsonify({"error": "Authentication required."}), 401
        return fn(*args, **kwargs)
    return wrapper


def staff_or_admin_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user = g.get("auth_user")
        if not user:
            return jsonify({"error": "Authentication required."}), 401
        if user.role not in ("staff", "admin"):
            return jsonify({"error": "Staff or Administrator privileges required."}), 403
        return fn(*args, **kwargs)
    return wrapper


def admin_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user = g.get("auth_user")
        if not user:
            return jsonify({"error": "Authentication required."}), 401
        if user.role != "admin":
            return jsonify({"error": "Administrator privileges required."}), 403
        return fn(*args, **kwargs)
    return wrapper


def log_admin_activity(
    actor: User,
    action: str,
    entity_type: str,
    entity_id: str | int,
    details: dict,
    ip_address: str = "",
) -> None:
    entry = AdminActivityLog(
        actor_user_id=actor.id,
        actor_email=actor.email,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        details_json=json.dumps(details),
        ip_address=ip_address,
    )
    db.session.add(entry)
