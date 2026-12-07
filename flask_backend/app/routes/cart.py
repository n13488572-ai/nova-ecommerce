from flask import Blueprint, current_app, g, jsonify, make_response, request
from ..extensions import db
from ..models import Cart, CartItem, Coupon, Product, ProductImage, ProductVariant, Wishlist, WishlistItem
from ..security import GUEST_CART_COOKIE_NAME, generate_opaque_token, login_required
from ..services.pricing import calculate_cart_totals, validate_coupon_eligibility, validate_variant_stock

cart_bp = Blueprint("cart", __name__, url_prefix="/api")


def resolve_cart(create_if_missing: bool) -> tuple[Cart | None, str | None]:
    user = g.get("auth_user")
    if user:
        cart = Cart.query.filter_by(user_id=user.id).first()
        if not cart and create_if_missing:
            cart = Cart(user_id=user.id)
            db.session.add(cart)
            db.session.commit()
        return cart, None

    guest_token = request.cookies.get(GUEST_CART_COOKIE_NAME)
    if guest_token:
        cart = Cart.query.filter_by(guest_token=guest_token).first()
        if cart:
            return cart, None

    if not create_if_missing:
        return None, None

    new_token = generate_opaque_token()
    cart = Cart(guest_token=new_token)
    db.session.add(cart)
    db.session.commit()
    return cart, new_token


def build_cart_payload(cart: Cart | None, coupon_code: str = "", shipping_method: str = "standard") -> dict:
    if not cart:
        return {
            "items": [],
            "itemCount": 0,
            "totals": calculate_cart_totals([], None, shipping_method),
            "coupon": None,
        }

    cart_items = CartItem.query.filter_by(cart_id=cart.id).all()
    items = []
    for ci in cart_items:
        variant = db.session.get(ProductVariant, ci.variant_id)
        if not variant or variant.is_active != 1:
            continue
        product = db.session.get(Product, variant.product_id)
        if not product or product.is_active != 1:
            continue
        unit_price = variant.price_override_cents or product.sale_price_cents or product.base_price_cents
        img = ProductImage.query.filter_by(product_id=product.id).order_by(ProductImage.is_primary.desc()).first()
        items.append(
            {
                "itemId": ci.id,
                "variantId": variant.id,
                "productId": product.id,
                "productName": product.name,
                "productSlug": product.slug,
                "sku": variant.sku,
                "size": variant.size,
                "colorName": variant.color_name,
                "colorHex": variant.color_hex,
                "unitPriceCents": unit_price,
                "unit_price_cents": unit_price,
                "basePriceCents": product.base_price_cents,
                "quantity": ci.quantity,
                "stockQuantity": variant.stock_quantity,
                "lineTotalCents": unit_price * ci.quantity,
                "imageUrl": img.image_url if img else None,
            }
        )

    subtotal_only = sum(i["lineTotalCents"] for i in items)
    valid_coupon = None
    coupon_error = None
    if coupon_code.strip():
        coupon = Coupon.query.filter(db.func.upper(Coupon.code) == coupon_code.strip().upper()).first()
        ok, reason = validate_coupon_eligibility(coupon, subtotal_only)
        if ok:
            valid_coupon = coupon
        else:
            coupon_error = reason

    totals = calculate_cart_totals(items, valid_coupon, shipping_method)
    return {
        "items": items,
        "itemCount": sum(i["quantity"] for i in items),
        "totals": totals,
        "coupon": (
            {
                "id": valid_coupon.id,
                "code": valid_coupon.code,
                "description": valid_coupon.description,
                "discountType": valid_coupon.discount_type,
                "discountValue": valid_coupon.discount_value,
                "minOrderCents": valid_coupon.min_order_cents,
            }
            if valid_coupon
            else None
        ),
        "couponError": coupon_error,
    }


def _attach_guest_cookie(resp, token: str | None) -> None:
    if not token:
        return
    samesite = current_app.config.get("SESSION_COOKIE_SAMESITE", "Lax")
    secure = bool(current_app.config.get("SESSION_COOKIE_SECURE", False)) or request.is_secure
    if samesite == "None":
        secure = True
    resp.set_cookie(
        GUEST_CART_COOKIE_NAME,
        token,
        max_age=30 * 24 * 3600,
        httponly=True,
        samesite=samesite,
        secure=secure,
        path="/",
    )


@cart_bp.get("/cart")
def get_cart():
    cart, _ = resolve_cart(False)
    coupon = request.args.get("coupon", "")
    shipping = "express" if request.args.get("shipping") == "express" else "standard"
    return jsonify(build_cart_payload(cart, coupon, shipping))


@cart_bp.post("/cart/items")
def add_cart_item():
    data = request.get_json(silent=True) or {}
    variant_id = int(data.get("variantId", 0))
    quantity = int(data.get("quantity", 1))

    variant = db.session.get(ProductVariant, variant_id)
    if not variant or variant.is_active != 1:
        return jsonify({"error": "Variant unavailable."}), 404
    product = db.session.get(Product, variant.product_id)
    if not product or product.is_active != 1:
        return jsonify({"error": "Product unavailable."}), 404

    cart, new_guest_token = resolve_cart(True)
    existing = CartItem.query.filter_by(cart_id=cart.id, variant_id=variant.id).first()
    next_qty = (existing.quantity if existing else 0) + quantity
    ok, reason = validate_variant_stock(next_qty, variant.stock_quantity)
    if not ok:
        return jsonify({"error": reason}), 400

    if existing:
        existing.quantity = next_qty
    else:
        db.session.add(CartItem(cart_id=cart.id, variant_id=variant.id, quantity=next_qty))
    db.session.commit()

    resp = make_response(jsonify(build_cart_payload(cart)), 201)
    _attach_guest_cookie(resp, new_guest_token)
    return resp


@cart_bp.patch("/cart/items/<int:item_id>")
def update_cart_item(item_id: int):
    cart, _ = resolve_cart(False)
    if not cart:
        return jsonify({"error": "Cart not found."}), 404
    item = CartItem.query.filter_by(id=item_id, cart_id=cart.id).first()
    if not item:
        return jsonify({"error": "Cart item not found."}), 404

    quantity = int((request.get_json(silent=True) or {}).get("quantity", 0))
    if quantity == 0:
        db.session.delete(item)
        db.session.commit()
        return jsonify(build_cart_payload(cart))

    variant = db.session.get(ProductVariant, item.variant_id)
    ok, reason = validate_variant_stock(quantity, variant.stock_quantity if variant else 0)
    if not ok:
        return jsonify({"error": reason}), 400

    item.quantity = quantity
    db.session.commit()
    return jsonify(build_cart_payload(cart))


@cart_bp.delete("/cart/items/<int:item_id>")
def delete_cart_item(item_id: int):
    cart, _ = resolve_cart(False)
    if not cart:
        return jsonify({"error": "Cart not found."}), 404
    CartItem.query.filter_by(id=item_id, cart_id=cart.id).delete()
    db.session.commit()
    return jsonify(build_cart_payload(cart))


@cart_bp.post("/coupons/validate")
def validate_coupon():
    data = request.get_json(silent=True) or {}
    cart, _ = resolve_cart(False)
    payload = build_cart_payload(
        cart,
        str(data.get("code", "")),
        "express" if data.get("shippingMethod") == "express" else "standard",
    )
    if payload.get("couponError"):
        return jsonify({"error": payload["couponError"], **payload}), 400
    return jsonify(payload)


@cart_bp.get("/wishlist")
@login_required
def get_wishlist():
    wl = Wishlist.query.filter_by(user_id=g.auth_user.id).first()
    if not wl:
        wl = Wishlist(user_id=g.auth_user.id)
        db.session.add(wl)
        db.session.commit()
    items = []
    for wi in WishlistItem.query.filter_by(wishlist_id=wl.id).order_by(WishlistItem.created_at.desc()).all():
        p = db.session.get(Product, wi.product_id)
        if p and p.is_active == 1:
            img = ProductImage.query.filter_by(product_id=p.id).order_by(ProductImage.is_primary.desc(), ProductImage.sort_order.asc()).first()
            total_stock = sum(v.stock_quantity for v in ProductVariant.query.filter_by(product_id=p.id, is_active=1).all())
            from ..models import Category
            cat = db.session.get(Category, p.category_id)
            items.append({
                "wishlist_item_id": wi.id,
                "product_id": p.id,
                "name": p.name,
                "slug": p.slug,
                "base_price_cents": p.base_price_cents,
                "sale_price_cents": p.sale_price_cents,
                "is_new_arrival": p.is_new_arrival,
                "category_name": cat.name if cat else "",
                "primary_image": img.image_url if img else None,
                "total_stock": total_stock,
            })
    return jsonify({"items": items})


@cart_bp.post("/wishlist/<int:product_id>")
@login_required
def add_wishlist(product_id: int):
    p = Product.query.filter_by(id=product_id, is_active=1).first()
    if not p:
        return jsonify({"error": "Product not found."}), 404
    wl = Wishlist.query.filter_by(user_id=g.auth_user.id).first()
    if not wl:
        wl = Wishlist(user_id=g.auth_user.id)
        db.session.add(wl)
        db.session.flush()
    if not WishlistItem.query.filter_by(wishlist_id=wl.id, product_id=product_id).first():
        db.session.add(WishlistItem(wishlist_id=wl.id, product_id=product_id))
    db.session.commit()
    return jsonify({"ok": True}), 201


@cart_bp.delete("/wishlist/<int:product_id>")
@login_required
def remove_wishlist(product_id: int):
    wl = Wishlist.query.filter_by(user_id=g.auth_user.id).first()
    if wl:
        WishlistItem.query.filter_by(wishlist_id=wl.id, product_id=product_id).delete()
        db.session.commit()
    return jsonify({"ok": True})
