import os
from datetime import datetime, timedelta, timezone
from flask import Blueprint, current_app, g, jsonify, make_response, request
from ..extensions import db
from ..models import Address, Cart, CartItem, PasswordResetToken, ProductVariant, SessionToken, User, Wishlist
from ..security import (
    GUEST_CART_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    check_login_rate_limit,
    clear_login_failures,
    generate_opaque_token,
    hash_password,
    hash_token,
    login_required,
    record_failed_login,
    verify_password,
)

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")


def _create_session(user: User) -> tuple[str, str]:
    raw_token = generate_opaque_token()
    csrf_token = generate_opaque_token()
    ttl_hours = int(current_app.config.get("SESSION_TTL_HOURS", 72))
    expires_at = datetime.now(timezone.utc) + timedelta(hours=ttl_hours)

    db.session.add(
        SessionToken(
            token_hash=hash_token(raw_token),
            user_id=user.id,
            csrf_token=csrf_token,
            expires_at=expires_at,
        )
    )
    db.session.commit()
    return raw_token, csrf_token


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


def _set_session_cookie(resp, raw_token: str) -> None:
    ttl_seconds = int(current_app.config.get("SESSION_TTL_HOURS", 72)) * 3600
    resp.set_cookie(
        SESSION_COOKIE_NAME,
        raw_token,
        max_age=ttl_seconds,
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
        resp.delete_cookie(GUEST_CART_COOKIE_NAME, path="/", samesite=current_app.config.get("SESSION_COOKIE_SAMESITE", "Lax"), secure=bool(current_app.config.get("SESSION_COOKIE_SECURE", False)) or request.is_secure)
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


def _serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "fullName": user.full_name,
        "phone": user.phone,
        "role": user.role,
        "isActive": user.is_active == 1,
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
    if "@" not in email or len(full_name) < 2 or len(password) < 8:
        return jsonify({"error": "Valid email, name, and 8+ character password required."}), 400
    if User.query.filter_by(email=email).first():
        return jsonify({"error": "Email already exists."}), 409

    admin = User(
        email=email,
        password_hash=hash_password(password),
        full_name=full_name,
        role="admin",
        is_active=1,
    )
    db.session.add(admin)
    db.session.commit()
    raw_token, csrf_token = _create_session(admin)
    resp = make_response(jsonify({"user": _serialize_user(admin), "csrfToken": csrf_token}), 201)
    _set_session_cookie(resp, raw_token)
    return resp


@auth_bp.get("/me")
def me():
    user = g.get("auth_user")
    if not user:
        return jsonify({"user": None, "csrfToken": None})
    return jsonify({"user": _serialize_user(user), "csrfToken": g.get("csrf_token")})


@auth_bp.post("/register")
def register():
    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    full_name = str(data.get("fullName", "")).strip()
    phone = str(data.get("phone", "")).strip()

    if "@" not in email or len(full_name) < 2 or len(password) < 8:
        return jsonify({"error": "Valid email, full name, and password (8+ chars) required."}), 400
    if User.query.filter_by(email=email).first():
        return jsonify({"error": "An account with this email already exists."}), 409

    user = User(
        email=email,
        password_hash=hash_password(password),
        full_name=full_name,
        phone=phone,
        role="customer",
        is_active=1,
    )
    db.session.add(user)
    db.session.flush()
    db.session.add(Wishlist(user_id=user.id))
    db.session.commit()

    raw_token, csrf_token = _create_session(user)
    resp = make_response(jsonify({"user": _serialize_user(user), "csrfToken": csrf_token}), 201)
    _merge_guest_cart(user.id, resp)
    _set_session_cookie(resp, raw_token)
    return resp


@auth_bp.post("/login")
def login():
    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    rate_key = f"{request.remote_addr or 'local'}:{email}"

    allowed, retry_after = check_login_rate_limit(rate_key)
    if not allowed:
        return jsonify({"error": f"Too many attempts. Retry in {retry_after}s."}), 429

    env_admin_email = os.environ.get("NOVA_ADMIN_EMAIL", "").strip().lower()
    env_admin_passcode = os.environ.get("NOVA_ADMIN_PASSCODE", "").strip()
    user = User.query.filter_by(email=email, is_active=1).first()
    valid = False
    if user:
        if env_admin_email and env_admin_passcode and email == env_admin_email:
            valid = password == env_admin_passcode or verify_password(password, user.password_hash)
        else:
            valid = verify_password(password, user.password_hash)
    if not user or not valid:
        record_failed_login(rate_key)
        return jsonify({"error": "Invalid email or password."}), 401

    clear_login_failures(rate_key)
    raw_token, csrf_token = _create_session(user)
    resp = make_response(jsonify({"user": _serialize_user(user), "csrfToken": csrf_token}))
    _merge_guest_cart(user.id, resp)
    _set_session_cookie(resp, raw_token)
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


@auth_bp.post("/forgot-password")
def forgot_password():
    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    user = User.query.filter_by(email=email, is_active=1).first()
    dev_token = None
    if user:
        raw = generate_opaque_token()[:24]
        db.session.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=hash_token(raw),
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=30),
            )
        )
        db.session.commit()
        if current_app.config.get("DEBUG") or current_app.config.get("TESTING"):
            dev_token = raw
    payload = {"message": "If an active account matches that email, a reset token was issued."}
    if dev_token:
        payload["devResetToken"] = dev_token
    return jsonify(payload)


@auth_bp.post("/reset-password")
def reset_password():
    data = request.get_json(silent=True) or {}
    token = str(data.get("token", "")).strip()
    new_password = str(data.get("newPassword", ""))
    if not token or len(new_password) < 8:
        return jsonify({"error": "Valid token and 8+ character password required."}), 400

    row = PasswordResetToken.query.filter_by(token_hash=hash_token(token)).first()
    if not row or row.used_at is not None:
        return jsonify({"error": "Reset token is invalid or expired."}), 400

    exp = row.expires_at if row.expires_at.tzinfo else row.expires_at.replace(tzinfo=timezone.utc)
    if exp <= datetime.now(timezone.utc):
        return jsonify({"error": "Reset token has expired."}), 400

    user = db.session.get(User, row.user_id)
    if not user:
        return jsonify({"error": "Account not found."}), 404

    user.password_hash = hash_password(new_password)
    row.used_at = datetime.now(timezone.utc)
    SessionToken.query.filter_by(user_id=user.id).delete()
    db.session.commit()
    return jsonify({"message": "Password updated successfully."})


@auth_bp.patch("/profile")
@login_required
def update_profile():
    data = request.get_json(silent=True) or {}
    full_name = str(data.get("fullName", "")).strip()
    phone = str(data.get("phone", "")).strip()
    if len(full_name) < 2:
        return jsonify({"error": "Full name must be at least 2 characters."}), 400
    g.auth_user.full_name = full_name
    g.auth_user.phone = phone
    db.session.commit()
    return jsonify({"user": _serialize_user(g.auth_user)})


@auth_bp.get("/addresses")
@login_required
def list_addresses():
    rows = Address.query.filter_by(user_id=g.auth_user.id).order_by(Address.is_default.desc()).all()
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
        label=str(data.get("label", "Address")).strip(),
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


@auth_bp.delete("/addresses/<int:address_id>")
@login_required
def delete_address(address_id: int):
    deleted = Address.query.filter_by(id=address_id, user_id=g.auth_user.id).delete()
    if not deleted:
        return jsonify({"error": "Address not found."}), 404
    db.session.commit()
    return jsonify({"ok": True})
