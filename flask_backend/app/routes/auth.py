import os
import re
from datetime import datetime, timedelta, timezone
from flask import Blueprint, current_app, g, jsonify, make_response, request
from ..extensions import db
from ..models import (
    Address,
    Cart,
    CartItem,
    EmailVerificationToken,
    PasswordResetToken,
    ProductVariant,
    SessionToken,
    User,
    Wishlist,
)
from ..security import (
    GUEST_CART_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    check_login_rate_limit,
    check_rate_limit,
    clear_login_failures,
    constant_time_equals,
    generate_opaque_token,
    generate_url_token,
    hash_password,
    hash_token,
    login_required,
    record_failed_login,
    record_rate_limit_hit,
    verify_password,
)
from ..services.email import send_password_reset_email, send_verification_email

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")

_EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _validate_password_complexity(password: str) -> str | None:
    if len(password) < 8:
        return "Password must be at least 8 characters long."
    if len(password) > 128:
        return "Password must be 128 characters or fewer."
    if not re.search(r"[a-z]", password) or not re.search(r"[A-Z]", password) or not re.search(r"\d", password):
        return "Password must include uppercase, lowercase, and at least one number."
    return None


def _resolve_base_url() -> str:
    configured = str(current_app.config.get("APP_BASE_URL", "")).strip().rstrip("/")
    if configured:
        return configured
    return request.host_url.rstrip("/")


def _revoke_current_session() -> None:
    token_hash = g.get("session_token_hash")
    if token_hash:
        SessionToken.query.filter_by(token_hash=token_hash).delete()
        db.session.flush()


def _create_session(user: User, remember_me: bool = False) -> tuple[str, str, int]:
    _revoke_current_session()
    raw_token = generate_opaque_token()
    csrf_token = generate_opaque_token()

    if remember_me:
        ttl_days = max(1, int(current_app.config.get("REMEMBER_ME_TTL_DAYS", 30)))
        ttl_seconds = ttl_days * 86400
    else:
        ttl_hours = max(1, int(current_app.config.get("SESSION_TTL_HOURS", 24)))
        ttl_seconds = ttl_hours * 3600

    expires_at = datetime.now(timezone.utc) + timedelta(seconds=ttl_seconds)

    db.session.add(
        SessionToken(
            token_hash=hash_token(raw_token),
            user_id=user.id,
            csrf_token=csrf_token,
            remember_me=1 if remember_me else 0,
            expires_at=expires_at,
        )
    )
    db.session.commit()
    return raw_token, csrf_token, ttl_seconds


def _cookie_security_kwargs() -> dict:
    samesite = current_app.config.get("SESSION_COOKIE_SAMESITE", "Lax")
    secure = bool(current_app.config.get("SESSION_COOKIE_SECURE", False)) or request.is_secure
    if samesite == "None":
        secure = True
    return {
        "httponly": True,
        "samesite": samesite,
        "secure": secure,
        "path": "/",
    }


def _set_session_cookie(resp, raw_token: str, max_age_seconds: int) -> None:
    resp.set_cookie(
        SESSION_COOKIE_NAME,
        raw_token,
        max_age=max_age_seconds,
        **_cookie_security_kwargs(),
    )


def _merge_guest_cart(user_id: int, resp) -> None:
    guest_token = request.cookies.get(GUEST_CART_COOKIE_NAME)
    if not guest_token:
        return
    guest_cart = Cart.query.filter_by(guest_token=guest_token).first()
    if not guest_cart:
        return

    user_cart = Cart.query.filter_by(user_id=user_id).first()
    if not user_cart:
        guest_cart.user_id = user_id
        guest_cart.guest_token = None
        db.session.commit()
        resp.delete_cookie(
            GUEST_CART_COOKIE_NAME,
            path="/",
            samesite=current_app.config.get("SESSION_COOKIE_SAMESITE", "Lax"),
            secure=bool(current_app.config.get("SESSION_COOKIE_SECURE", False)) or request.is_secure,
        )
        return

    for item in CartItem.query.filter_by(cart_id=guest_cart.id).all():
        variant = db.session.get(ProductVariant, item.variant_id)
        max_stock = max(1, variant.stock_quantity) if variant else item.quantity
        existing = CartItem.query.filter_by(cart_id=user_cart.id, variant_id=item.variant_id).first()
        if existing:
            existing.quantity = min(max_stock, 20, existing.quantity + item.quantity)
        else:
            db.session.add(
                CartItem(
                    cart_id=user_cart.id,
                    variant_id=item.variant_id,
                    quantity=min(max_stock, 20, item.quantity),
                )
            )
    db.session.delete(guest_cart)
    db.session.commit()
    resp.delete_cookie(
        GUEST_CART_COOKIE_NAME,
        path="/",
        samesite=current_app.config.get("SESSION_COOKIE_SAMESITE", "Lax"),
        secure=bool(current_app.config.get("SESSION_COOKIE_SECURE", False)) or request.is_secure,
    )


def _issue_email_verification(user: User) -> tuple[str, object]:
    now = datetime.now(timezone.utc)
    EmailVerificationToken.query.filter_by(user_id=user.id, used_at=None).update({"used_at": now})

    raw_token = generate_url_token()
    ttl_hours = max(1, int(current_app.config.get("EMAIL_VERIFICATION_TTL_HOURS", 24)))
    db.session.add(
        EmailVerificationToken(
            user_id=user.id,
            token_hash=hash_token(raw_token),
            expires_at=now + timedelta(hours=ttl_hours),
        )
    )
    db.session.commit()
    verify_url = f"{_resolve_base_url()}/verify-email?token={raw_token}"
    mail_result = send_verification_email(user.email, user.full_name, verify_url)
    return raw_token, mail_result


def _serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "fullName": user.full_name,
        "phone": user.phone,
        "role": user.role,
        "isActive": user.is_active == 1,
        "emailVerified": user.email_verified == 1,
    }


@auth_bp.get("/admin-bootstrap-status")
def admin_bootstrap_status():
    admin_count = User.query.filter_by(role="admin", is_active=1).count()
    env_configured = bool(
        os.environ.get("NOVA_ADMIN_EMAIL", "").strip()
        and os.environ.get("NOVA_ADMIN_PASSCODE", "").strip()
    )
    return jsonify({"adminExists": admin_count > 0 or env_configured})


@auth_bp.post("/admin-bootstrap")
def admin_bootstrap():
    admin_count = User.query.filter_by(role="admin", is_active=1).count()
    env_configured = bool(
        os.environ.get("NOVA_ADMIN_EMAIL", "").strip()
        and os.environ.get("NOVA_ADMIN_PASSCODE", "").strip()
    )
    if admin_count > 0 or env_configured:
        return jsonify({"error": "Administrator account is already configured."}), 409

    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    full_name = str(data.get("fullName", "")).strip()
    password = str(data.get("password", ""))
    if not _EMAIL_RE.match(email) or len(full_name) < 2 or len(full_name) > 120:
        return jsonify({"error": "Valid email and full name required."}), 400
    pwd_error = _validate_password_complexity(password)
    if pwd_error:
        return jsonify({"error": pwd_error}), 400
    if User.query.filter_by(email=email).first():
        return jsonify({"error": "Email already exists."}), 409

    admin = User(
        email=email,
        password_hash=hash_password(password),
        full_name=full_name,
        role="admin",
        is_active=1,
        email_verified=1,
        email_verified_at=datetime.now(timezone.utc),
    )
    db.session.add(admin)
    db.session.commit()
    raw_token, csrf_token, ttl_seconds = _create_session(admin, remember_me=False)
    resp = make_response(jsonify({"user": _serialize_user(admin), "csrfToken": csrf_token}), 201)
    _set_session_cookie(resp, raw_token, ttl_seconds)
    return resp


@auth_bp.get("/me")
def me():
    user = g.get("auth_user")
    if not user:
        return jsonify({"user": None, "csrfToken": None})
    return jsonify({"user": _serialize_user(user), "csrfToken": g.get("csrf_token")})


@auth_bp.post("/register")
def register():
    rate_key = f"register:{request.remote_addr or 'local'}"
    allowed, retry_after = check_rate_limit(rate_key, max_attempts=10, window_seconds=900)
    if not allowed:
        resp = make_response(
            jsonify({"error": f"Too many registration attempts. Please try again in {retry_after} seconds."}),
            429,
        )
        resp.headers["Retry-After"] = str(retry_after)
        return resp

    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    confirm_password = str(data.get("confirmPassword", ""))
    full_name = str(data.get("fullName", "")).strip()
    phone = str(data.get("phone", "")).strip()
    accept_terms = bool(data.get("acceptTerms"))

    if not email or len(email) > 255 or not _EMAIL_RE.match(email):
        return jsonify({"error": "Please enter a valid email address."}), 400
    if len(full_name) < 2 or len(full_name) > 120:
        return jsonify({"error": "Full name must be between 2 and 120 characters."}), 400
    pwd_error = _validate_password_complexity(password)
    if pwd_error:
        return jsonify({"error": pwd_error}), 400
    if password != confirm_password:
        return jsonify({"error": "Passwords do not match."}), 400
    if not accept_terms:
        return jsonify({"error": "Please accept the Terms of Service and Privacy Policy."}), 400

    record_rate_limit_hit(rate_key, max_attempts=10, window_seconds=900)

    if User.query.filter_by(email=email).first():
        return jsonify({"error": "An account with this email address already exists."}), 409

    user = User(
        email=email,
        password_hash=hash_password(password),
        full_name=full_name,
        phone=phone,
        role="customer",
        is_active=1,
        email_verified=0,
    )
    db.session.add(user)
    db.session.flush()
    db.session.add(Wishlist(user_id=user.id))
    db.session.commit()

    raw_verif_token, mail_result = _issue_email_verification(user)
    raw_token, csrf_token, ttl_seconds = _create_session(user, remember_me=False)

    payload: dict = {
        "user": _serialize_user(user),
        "csrfToken": csrf_token,
        "verificationEmailSent": mail_result.delivered,
    }
    if mail_result.preview_url:
        payload["devVerificationUrl"] = mail_result.preview_url
        payload["devVerificationToken"] = raw_verif_token

    resp = make_response(jsonify(payload), 201)
    _merge_guest_cart(user.id, resp)
    _set_session_cookie(resp, raw_token, ttl_seconds)
    return resp


@auth_bp.post("/login")
def login():
    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    remember_me = bool(data.get("rememberMe", False))
    rate_key = f"{request.remote_addr or 'local'}:{email}"

    allowed, retry_after = check_login_rate_limit(rate_key)
    if not allowed:
        resp = make_response(
            jsonify({"error": f"Too many login attempts. Please wait {retry_after} seconds and try again."}),
            429,
        )
        resp.headers["Retry-After"] = str(retry_after)
        return resp

    if not email or not _EMAIL_RE.match(email) or not password:
        return jsonify({"error": "Valid email and password are required."}), 400

    env_admin_email = os.environ.get("NOVA_ADMIN_EMAIL", "").strip().lower()
    env_admin_passcode = os.environ.get("NOVA_ADMIN_PASSCODE", "").strip()
    user = User.query.filter_by(email=email, is_active=1).first()
    valid = False
    if user:
        if env_admin_email and env_admin_passcode and email == env_admin_email:
            valid = constant_time_equals(password, env_admin_passcode) or verify_password(
                password, user.password_hash
            )
        else:
            valid = verify_password(password, user.password_hash)

    if not user or not valid:
        record_failed_login(rate_key)
        return jsonify({"error": "Invalid email or password."}), 401

    clear_login_failures(rate_key)
    raw_token, csrf_token, ttl_seconds = _create_session(user, remember_me=remember_me)
    resp = make_response(jsonify({"user": _serialize_user(user), "csrfToken": csrf_token}))
    _merge_guest_cart(user.id, resp)
    _set_session_cookie(resp, raw_token, ttl_seconds)
    return resp


@auth_bp.post("/logout")
def logout():
    token_hash = g.get("session_token_hash")
    if token_hash:
        SessionToken.query.filter_by(token_hash=token_hash).delete()
        db.session.commit()
    resp = make_response(jsonify({"ok": True}))
    resp.delete_cookie(
        SESSION_COOKIE_NAME,
        path="/",
        samesite=current_app.config.get("SESSION_COOKIE_SAMESITE", "Lax"),
        secure=bool(current_app.config.get("SESSION_COOKIE_SECURE", False)) or request.is_secure,
    )
    return resp


@auth_bp.post("/logout-all")
@login_required
def logout_all():
    current_hash = g.get("session_token_hash")
    query = SessionToken.query.filter_by(user_id=g.auth_user.id)
    if current_hash:
        query = query.filter(SessionToken.token_hash != current_hash)
    revoked = query.delete()
    db.session.commit()
    return jsonify({"ok": True, "revokedCount": revoked})


@auth_bp.post("/change-password")
@login_required
def change_password():
    data = request.get_json(silent=True) or {}
    current_password = str(data.get("currentPassword", ""))
    new_password = str(data.get("newPassword", ""))
    confirm_new = str(data.get("confirmNewPassword") or data.get("confirmPassword") or "")

    if not current_password:
        return jsonify({"error": "Current password is required."}), 400

    pwd_error = _validate_password_complexity(new_password)
    if pwd_error:
        return jsonify({"error": pwd_error}), 400
    if new_password != confirm_new:
        return jsonify({"error": "New passwords do not match."}), 400
    if new_password == current_password:
        return jsonify({"error": "New password must differ from your current password."}), 400

    user = g.auth_user
    env_admin_email = os.environ.get("NOVA_ADMIN_EMAIL", "").strip().lower()
    env_admin_passcode = os.environ.get("NOVA_ADMIN_PASSCODE", "").strip()
    is_valid_current = verify_password(current_password, user.password_hash)
    if not is_valid_current and env_admin_email and env_admin_passcode and user.email == env_admin_email:
        is_valid_current = constant_time_equals(current_password, env_admin_passcode)

    if not is_valid_current:
        return jsonify({"error": "Current password is incorrect."}), 401

    user.password_hash = hash_password(new_password)
    # Invalidate all existing sessions across devices, then issue a fresh regenerated session
    SessionToken.query.filter_by(user_id=user.id).delete()
    db.session.commit()

    raw_token, csrf_token, ttl_seconds = _create_session(user, remember_me=False)
    resp = make_response(
        jsonify(
            {
                "ok": True,
                "csrfToken": csrf_token,
                "message": "Password updated and other active sessions signed out.",
            }
        )
    )
    _set_session_cookie(resp, raw_token, ttl_seconds)
    return resp


@auth_bp.post("/forgot-password")
def forgot_password():
    rate_key = f"forgot:{request.remote_addr or 'local'}"
    allowed, retry_after = check_rate_limit(rate_key, max_attempts=5, window_seconds=600)
    if not allowed:
        resp = make_response(
            jsonify({"error": f"Too many password reset requests. Please try again in {retry_after} seconds."}),
            429,
        )
        resp.headers["Retry-After"] = str(retry_after)
        return resp

    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    if not email or not _EMAIL_RE.match(email):
        return jsonify({"error": "Please enter a valid email address."}), 400

    record_rate_limit_hit(rate_key, max_attempts=5, window_seconds=600)

    user = User.query.filter_by(email=email, is_active=1).first()
    dev_token = None
    dev_url = None
    if user:
        now = datetime.now(timezone.utc)
        # Invalidate any previously issued unused reset tokens for this user
        PasswordResetToken.query.filter_by(user_id=user.id, used_at=None).update({"used_at": now})

        raw = generate_url_token()
        ttl_minutes = max(5, int(current_app.config.get("RESET_TOKEN_TTL_MINUTES", 20)))
        db.session.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=hash_token(raw),
                expires_at=now + timedelta(minutes=ttl_minutes),
            )
        )
        db.session.commit()

        reset_url = f"{_resolve_base_url()}/reset-password?token={raw}"
        mail_result = send_password_reset_email(user.email, user.full_name, reset_url)
        if mail_result.preview_url:
            dev_token = raw
            dev_url = mail_result.preview_url

    payload: dict = {
        "message": "If an active account matches that email address, password reset instructions have been sent.",
    }
    if dev_token and dev_url:
        payload["devResetToken"] = dev_token
        payload["devResetUrl"] = dev_url
    return jsonify(payload)


@auth_bp.get("/reset-password/validate")
def validate_reset_token():
    token = str(request.args.get("token", "")).strip()
    if not token:
        return jsonify({"valid": False, "reason": "Missing reset token."})
    row = PasswordResetToken.query.filter_by(token_hash=hash_token(token)).first()
    if not row or row.used_at is not None:
        return jsonify({"valid": False, "reason": "This reset link is invalid or has already been used."})
    exp = _as_utc(row.expires_at)
    if not exp or exp <= datetime.now(timezone.utc):
        return jsonify({"valid": False, "reason": "This reset link has expired. Please request a new one."})
    return jsonify({"valid": True})


@auth_bp.post("/reset-password")
def reset_password():
    data = request.get_json(silent=True) or {}
    token = str(data.get("token", "")).strip()
    new_password = str(data.get("newPassword", ""))
    confirm_password = str(data.get("confirmPassword", ""))

    if not token:
        return jsonify({"error": "Reset token is required."}), 400
    pwd_error = _validate_password_complexity(new_password)
    if pwd_error:
        return jsonify({"error": pwd_error}), 400
    if new_password != confirm_password:
        return jsonify({"error": "Passwords do not match."}), 400

    row = PasswordResetToken.query.filter_by(token_hash=hash_token(token)).first()
    if not row or row.used_at is not None:
        return jsonify({"error": "Reset link is invalid or has already been used."}), 400

    exp = _as_utc(row.expires_at)
    if not exp or exp <= datetime.now(timezone.utc):
        return jsonify({"error": "Reset link has expired."}), 400

    user = db.session.get(User, row.user_id)
    if not user or user.is_active != 1:
        return jsonify({"error": "Account not found or inactive."}), 404

    now = datetime.now(timezone.utc)
    user.password_hash = hash_password(new_password)
    row.used_at = now
    SessionToken.query.filter_by(user_id=user.id).delete()
    db.session.commit()

    resp = make_response(jsonify({"message": "Password updated successfully. Please sign in with your new password."}))
    resp.delete_cookie(
        SESSION_COOKIE_NAME,
        path="/",
        samesite=current_app.config.get("SESSION_COOKIE_SAMESITE", "Lax"),
        secure=bool(current_app.config.get("SESSION_COOKIE_SECURE", False)) or request.is_secure,
    )
    return resp


@auth_bp.post("/verify-email")
def verify_email():
    data = request.get_json(silent=True) or {}
    token = str(data.get("token", "")).strip()
    if not token:
        return jsonify({"error": "Verification token is required."}), 400

    row = EmailVerificationToken.query.filter_by(token_hash=hash_token(token)).first()
    if not row or row.used_at is not None:
        return jsonify({"error": "Verification link is invalid or has already been used."}), 400

    exp = _as_utc(row.expires_at)
    if not exp or exp <= datetime.now(timezone.utc):
        return jsonify({"error": "Verification link has expired. Please request a new verification email."}), 400

    user = db.session.get(User, row.user_id)
    if not user:
        return jsonify({"error": "Account not found."}), 404

    now = datetime.now(timezone.utc)
    row.used_at = now
    user.email_verified = 1
    user.email_verified_at = now
    db.session.commit()

    payload: dict = {"message": "Email address verified successfully."}
    if g.get("auth_user") and g.auth_user.id == user.id:
        payload["user"] = _serialize_user(user)
    return jsonify(payload)


@auth_bp.post("/resend-verification")
@login_required
def resend_verification():
    user = g.auth_user
    if user.email_verified == 1:
        return jsonify({"message": "Your email address is already verified.", "alreadyVerified": True})

    rate_key = f"resend-verif:{user.id}"
    allowed, retry_after = check_rate_limit(rate_key, max_attempts=3, window_seconds=900)
    if not allowed:
        resp = make_response(
            jsonify({"error": f"Please wait {retry_after} seconds before requesting another verification email."}),
            429,
        )
        resp.headers["Retry-After"] = str(retry_after)
        return resp

    record_rate_limit_hit(rate_key, max_attempts=3, window_seconds=900)
    raw_token, mail_result = _issue_email_verification(user)
    payload: dict = {"message": "Verification email sent."}
    if mail_result.preview_url:
        payload["devVerificationUrl"] = mail_result.preview_url
        payload["devVerificationToken"] = raw_token
    return jsonify(payload)


@auth_bp.patch("/profile")
@login_required
def update_profile():
    data = request.get_json(silent=True) or {}
    full_name = str(data.get("fullName", "")).strip()
    phone = str(data.get("phone", "")).strip()
    if len(full_name) < 2 or len(full_name) > 120:
        return jsonify({"error": "Full name must be between 2 and 120 characters."}), 400
    g.auth_user.full_name = full_name
    g.auth_user.phone = phone
    db.session.commit()
    return jsonify({"user": _serialize_user(g.auth_user)})


@auth_bp.get("/addresses")
@login_required
def list_addresses():
    rows = Address.query.filter_by(user_id=g.auth_user.id).order_by(Address.is_default.desc(), Address.id.desc()).all()
    return jsonify(
        {
            "addresses": [
                {
                    "id": a.id,
                    "label": a.label,
                    "recipient_name": a.recipient_name,
                    "line1": a.line1,
                    "line2": a.line2,
                    "city": a.city,
                    "state": a.state,
                    "postal_code": a.postal_code,
                    "country": a.country,
                    "phone": a.phone,
                    "is_default": a.is_default,
                }
                for a in rows
            ]
        }
    )


@auth_bp.post("/addresses")
@login_required
def create_address():
    data = request.get_json(silent=True) or {}
    recipient = str(data.get("recipientName", "")).strip()
    line1 = str(data.get("line1", "")).strip()
    city = str(data.get("city", "")).strip()
    postal = str(data.get("postalCode", "")).strip()
    country = str(data.get("country", "United States")).strip()
    if not recipient or not line1 or not city or not postal:
        return jsonify({"error": "Recipient, street, city, and postal code are required."}), 400
    is_default = 1 if data.get("isDefault") else 0
    if is_default:
        Address.query.filter_by(user_id=g.auth_user.id).update({"is_default": 0})
    addr = Address(
        user_id=g.auth_user.id,
        label=str(data.get("label", "Address")).strip() or "Address",
        recipient_name=recipient,
        line1=line1,
        line2=str(data.get("line2", "")).strip(),
        city=city,
        state=str(data.get("state", "")).strip(),
        postal_code=postal,
        country=country,
        phone=str(data.get("phone", "")).strip(),
        is_default=is_default,
    )
    db.session.add(addr)
    db.session.commit()
    return jsonify(
        {
            "address": {
                "id": addr.id,
                "label": addr.label,
                "recipient_name": addr.recipient_name,
                "line1": addr.line1,
                "line2": addr.line2,
                "city": addr.city,
                "state": addr.state,
                "postal_code": addr.postal_code,
                "country": addr.country,
                "phone": addr.phone,
                "is_default": addr.is_default,
            }
        }
    ), 201


@auth_bp.patch("/addresses/<int:address_id>/default")
@login_required
def set_default_address(address_id: int):
    addr = Address.query.filter_by(id=address_id, user_id=g.auth_user.id).first()
    if not addr:
        return jsonify({"error": "Address not found."}), 404
    Address.query.filter_by(user_id=g.auth_user.id).update({"is_default": 0})
    addr.is_default = 1
    db.session.commit()
    return jsonify({"ok": True})


@auth_bp.delete("/addresses/<int:address_id>")
@login_required
def delete_address(address_id: int):
    deleted = Address.query.filter_by(id=address_id, user_id=g.auth_user.id).delete()
    if not deleted:
        return jsonify({"error": "Address not found."}), 404
    db.session.commit()
    return jsonify({"ok": True})
