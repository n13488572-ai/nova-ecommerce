from flask import Blueprint, g, jsonify, request
from sqlalchemy import func
from ..extensions import db
from ..models import (
    AdminActivityLog,
    Category,
    Collection,
    Coupon,
    InventoryMovement,
    Order,
    OrderItem,
    Product,
    ProductImage,
    ProductVariant,
    Review,
    User,
)
from ..security import (
    admin_required,
    hash_password,
    is_valid_image_url,
    log_admin_activity,
    staff_or_admin_required,
    validate_and_encode_image_upload,
)
from ..services.pricing import can_transition_order_status, sanitize_slug
from .orders import _serialize_order

admin_bp = Blueprint("admin", __name__, url_prefix="/api/admin")


@admin_bp.get("/overview")
@staff_or_admin_required
def overview():
    live_orders = Order.query.filter_by(is_sample_data=0).count()
    live_rev = (
        db.session.query(func.coalesce(func.sum(Order.total_cents), 0))
        .filter(Order.is_sample_data == 0, Order.status != "cancelled", Order.payment_status == "paid")
        .scalar()
    )
    sample_orders = Order.query.filter_by(is_sample_data=1).count()
    sample_rev = (
        db.session.query(func.coalesce(func.sum(Order.total_cents), 0))
        .filter(Order.is_sample_data == 1, Order.status != "cancelled", Order.payment_status == "paid")
        .scalar()
    )
    total_units = (
        db.session.query(func.coalesce(func.sum(ProductVariant.stock_quantity), 0))
        .filter(ProductVariant.is_active == 1)
        .scalar()
    )
    low_stock_rows = (
        db.session.query(ProductVariant, Product.name)
        .join(Product, Product.id == ProductVariant.product_id)
        .filter(
            ProductVariant.is_active == 1,
            Product.is_active == 1,
            ProductVariant.stock_quantity <= ProductVariant.low_stock_threshold,
        )
        .order_by(ProductVariant.stock_quantity.asc())
        .all()
    )
    recent_orders = Order.query.order_by(Order.created_at.desc(), Order.id.desc()).limit(8).all()

    return jsonify(
        {
            "liveStats": {
                "order_count": live_orders,
                "revenue_cents": int(live_rev or 0),
                "avg_order_cents": int(live_rev // live_orders) if live_orders else 0,
            },
            "sampleStats": {"order_count": sample_orders, "revenue_cents": int(sample_rev or 0)},
            "counts": {
                "active_products": Product.query.filter_by(is_active=1).count(),
                "active_variants": ProductVariant.query.filter_by(is_active=1).count(),
                "total_units": int(total_units or 0),
                "low_stock_variants": len(low_stock_rows),
                "customer_count": User.query.filter_by(role="customer", is_active=1).count(),
                "open_orders": Order.query.filter(Order.status.in_(["pending", "processing"])).count(),
            },
            "lowStock": [
                {
                    "id": v.id,
                    "sku": v.sku,
                    "size": v.size,
                    "color_name": v.color_name,
                    "stock_quantity": v.stock_quantity,
                    "low_stock_threshold": v.low_stock_threshold,
                    "product_name": prod_name,
                }
                for v, prod_name in low_stock_rows
            ],
            "recentOrders": [_serialize_order(o) for o in recent_orders],
        }
    )


@admin_bp.get("/orders")
@staff_or_admin_required
def list_orders():
    status = request.args.get("status", "").strip()
    query = Order.query
    if status and status != "all":
        query = query.filter_by(status=status)
    rows = query.order_by(Order.created_at.desc(), Order.id.desc()).all()
    return jsonify({"orders": [_serialize_order(o, include_items=True) for o in rows]})


@admin_bp.patch("/orders/<int:order_id>/status")
@staff_or_admin_required
def update_order_status(order_id: int):
    order = db.session.get(Order, order_id)
    if not order:
        return jsonify({"error": "Order not found."}), 404
    next_status = str((request.get_json(silent=True) or {}).get("status", "")).strip()
    allowed, reason = can_transition_order_status(order.status, next_status, True)
    if not allowed:
        return jsonify({"error": reason}), 400

    prev = order.status
    if next_status == "cancelled" and prev != "cancelled":
        for item in OrderItem.query.filter_by(order_id=order.id).all():
            if item.variant_id:
                v = db.session.get(ProductVariant, item.variant_id)
                if v:
                    v.stock_quantity += item.quantity
                    db.session.add(
                        InventoryMovement(
                            variant_id=v.id,
                            delta=item.quantity,
                            reason="admin_order_cancelled",
                            reference_type="order",
                            reference_id=order.order_number,
                            actor_user_id=g.auth_user.id,
                        )
                    )
        if order.payment_status == "paid":
            order.payment_status = "refunded"

    order.status = next_status
    log_admin_activity(g.auth_user, "update_order_status", "order", order.order_number, {"from": prev, "to": next_status}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"order": _serialize_order(order)})


@admin_bp.get("/products")
@staff_or_admin_required
def list_products():
    rows = Product.query.order_by(Product.id.desc()).all()
    payload = []
    for p in rows:
        cat = db.session.get(Category, p.category_id)
        col = db.session.get(Collection, p.collection_id) if p.collection_id else None
        variants = ProductVariant.query.filter_by(product_id=p.id).order_by(ProductVariant.id.asc()).all()
        imgs = (
            ProductImage.query.filter_by(product_id=p.id)
            .order_by(ProductImage.is_primary.desc(), ProductImage.sort_order.asc(), ProductImage.id.asc())
            .all()
        )
        primary_img = imgs[0] if imgs else None
        payload.append(
            {
                "id": p.id,
                "name": p.name,
                "slug": p.slug,
                "description": p.description,
                "material_care": p.material_care,
                "base_price_cents": p.base_price_cents,
                "sale_price_cents": p.sale_price_cents,
                "is_featured": p.is_featured,
                "is_new_arrival": p.is_new_arrival,
                "is_active": p.is_active,
                "category_id": p.category_id,
                "category_name": cat.name if cat else "",
                "category_slug": cat.slug if cat else "",
                "collection_id": p.collection_id,
                "collection_name": col.name if col else None,
                "collection_slug": col.slug if col else None,
                "primary_image": primary_img.image_url if primary_img else None,
                "images": [
                    {
                        "id": i.id,
                        "product_id": i.product_id,
                        "image_url": i.image_url,
                        "alt_text": i.alt_text,
                        "color_name": i.color_name,
                        "sort_order": i.sort_order,
                        "is_primary": i.is_primary,
                    }
                    for i in imgs
                ],
                "variants": [
                    {
                        "id": v.id,
                        "product_id": v.product_id,
                        "sku": v.sku,
                        "size": v.size,
                        "color_name": v.color_name,
                        "color_hex": v.color_hex,
                        "price_override_cents": v.price_override_cents,
                        "stock_quantity": v.stock_quantity,
                        "low_stock_threshold": v.low_stock_threshold,
                        "is_active": v.is_active,
                    }
                    for v in variants
                ],
            }
        )
    return jsonify({"products": payload})


@admin_bp.post("/products")
@staff_or_admin_required
def create_product():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    slug = sanitize_slug(str(data.get("slug") or name))
    category_id = int(data.get("categoryId", 0))
    description = str(data.get("description", "")).strip()
    base_price = int(data.get("basePriceCents", 0))
    sale_price = int(data["salePriceCents"]) if data.get("salePriceCents") else None
    image_url = str(data.get("imageUrl", "")).strip()

    if not name or not slug or category_id <= 0 or base_price < 100 or not description:
        return jsonify({"error": "Valid product details required."}), 400
    if image_url and not is_valid_image_url(image_url):
        return jsonify({"error": "Invalid image URL."}), 400
    if Product.query.filter_by(slug=slug).first():
        return jsonify({"error": "Slug already exists."}), 409

    product = Product(
        name=name,
        slug=slug,
        category_id=category_id,
        description=description,
        base_price_cents=base_price,
        sale_price_cents=sale_price,
        is_featured=1 if data.get("isFeatured") else 0,
        is_new_arrival=1 if data.get("isNewArrival") else 0,
        is_active=1,
        is_sample_data=0,
    )
    db.session.add(product)
    db.session.flush()
    if image_url:
        db.session.add(ProductImage(product_id=product.id, image_url=image_url, alt_text=name, is_primary=1))

    initial_sku = str(data.get("initialSku") or f"NVA-{product.id}-STD").strip().upper()
    initial_size = str(data.get("initialSize") or "M").strip()
    initial_color = str(data.get("initialColor") or "Black").strip()
    initial_stock = max(0, int(data.get("initialStock", 0)))
    if not ProductVariant.query.filter_by(sku=initial_sku).first():
        db.session.add(
            ProductVariant(
                product_id=product.id,
                sku=initial_sku,
                size=initial_size,
                color_name=initial_color,
                color_hex="#111111",
                stock_quantity=initial_stock,
            )
        )

    log_admin_activity(g.auth_user, "create_product", "product", product.id, {"name": name}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"product": {"id": product.id, "slug": product.slug}}), 201


@admin_bp.patch("/products/<int:product_id>")
@staff_or_admin_required
def update_product(product_id: int):
    product = db.session.get(Product, product_id)
    if not product:
        return jsonify({"error": "Product not found."}), 404
    data = request.get_json(silent=True) or {}
    if "basePriceCents" in data and data["basePriceCents"] is not None:
        product.base_price_cents = max(100, int(data["basePriceCents"]))
    if "salePriceCents" in data:
        product.sale_price_cents = int(data["salePriceCents"]) if data["salePriceCents"] else None
    if "isFeatured" in data:
        product.is_featured = 1 if data["isFeatured"] else 0
    if "isActive" in data:
        product.is_active = 1 if data["isActive"] else 0
    log_admin_activity(g.auth_user, "update_product", "product", product.id, {"slug": product.slug}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"product": {"id": product.id, "slug": product.slug}})


@admin_bp.delete("/products/<int:product_id>")
@staff_or_admin_required
def delete_product(product_id: int):
    product = db.session.get(Product, product_id)
    if not product:
        return jsonify({"error": "Product not found."}), 404
    product.is_active = 0
    log_admin_activity(g.auth_user, "archive_product", "product", product.id, {"name": product.name}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"ok": True})


@admin_bp.post("/uploads/image")
@staff_or_admin_required
def upload_product_image():
    if "file" in request.files:
        uploaded = request.files["file"]
        filename = str(uploaded.filename or "").strip()
        mime_type = str(uploaded.mimetype or "").strip()
        raw_or_b64: bytes | str = uploaded.read()
    else:
        data = request.get_json(silent=True) or {}
        filename = str(data.get("filename", "")).strip()
        mime_type = str(data.get("mimeType", "")).strip()
        raw_or_b64 = str(data.get("dataBase64", "")).strip()

    ok, result = validate_and_encode_image_upload(filename, mime_type, raw_or_b64)
    if not ok:
        return jsonify({"error": result}), 400

    log_admin_activity(
        g.auth_user,
        "upload_product_image",
        "upload",
        filename,
        {"mimeType": result["mimeType"], "sizeBytes": result["sizeBytes"]},
        request.remote_addr or "",
    )
    db.session.commit()
    return jsonify(result), 201


@admin_bp.post("/products/<int:product_id>/images")
@staff_or_admin_required
def add_product_image(product_id: int):
    product = db.session.get(Product, product_id)
    if not product:
        return jsonify({"error": "Product not found."}), 404

    data = request.get_json(silent=True) or {}
    image_url = str(data.get("imageUrl", "")).strip()
    alt_text = str(data.get("altText", "")).strip()
    color_name = str(data.get("colorName", "")).strip() or None
    is_primary = 1 if data.get("isPrimary") else 0

    if not is_valid_image_url(image_url):
        return jsonify({"error": "Image URL must be an https:// URL, a /src/assets/ asset path, or a validated raster upload."}), 400

    existing_count = ProductImage.query.filter_by(product_id=product.id).count()
    effective_primary = 1 if existing_count == 0 else is_primary
    if effective_primary:
        ProductImage.query.filter_by(product_id=product.id).update({"is_primary": 0})

    img = ProductImage(
        product_id=product.id,
        image_url=image_url,
        alt_text=alt_text,
        color_name=color_name,
        sort_order=existing_count,
        is_primary=effective_primary,
    )
    db.session.add(img)
    db.session.flush()
    log_admin_activity(
        g.auth_user,
        "add_product_image",
        "product",
        product.id,
        {"imageId": img.id, "isDataUri": image_url.startswith("data:")},
        request.remote_addr or "",
    )
    db.session.commit()
    return jsonify(
        {
            "image": {
                "id": img.id,
                "product_id": img.product_id,
                "image_url": img.image_url,
                "alt_text": img.alt_text,
                "color_name": img.color_name,
                "sort_order": img.sort_order,
                "is_primary": img.is_primary,
            }
        }
    ), 201


@admin_bp.patch("/images/<int:image_id>/primary")
@staff_or_admin_required
def set_primary_product_image(image_id: int):
    img = db.session.get(ProductImage, image_id)
    if not img:
        return jsonify({"error": "Image not found."}), 404
    ProductImage.query.filter_by(product_id=img.product_id).update({"is_primary": 0})
    img.is_primary = 1
    db.session.commit()
    return jsonify(
        {
            "image": {
                "id": img.id,
                "product_id": img.product_id,
                "image_url": img.image_url,
                "alt_text": img.alt_text,
                "color_name": img.color_name,
                "sort_order": img.sort_order,
                "is_primary": img.is_primary,
            }
        }
    )


@admin_bp.delete("/images/<int:image_id>")
@staff_or_admin_required
def delete_product_image(image_id: int):
    img = db.session.get(ProductImage, image_id)
    if not img:
        return jsonify({"error": "Image not found."}), 404
    prod_id = img.product_id
    was_primary = img.is_primary == 1
    db.session.delete(img)
    db.session.flush()
    if was_primary:
        next_img = ProductImage.query.filter_by(product_id=prod_id).order_by(ProductImage.sort_order.asc(), ProductImage.id.asc()).first()
        if next_img:
            next_img.is_primary = 1
    db.session.commit()
    return jsonify({"ok": True})


@admin_bp.post("/products/<int:product_id>/variants")
@staff_or_admin_required
def add_variant(product_id: int):
    product = db.session.get(Product, product_id)
    if not product:
        return jsonify({"error": "Product not found."}), 404
    data = request.get_json(silent=True) or {}
    sku = str(data.get("sku", "")).strip().upper()
    size = str(data.get("size", "")).strip()
    color_name = str(data.get("colorName", "")).strip()
    color_hex = str(data.get("colorHex", "#111111")).strip() or "#111111"
    stock_qty = max(0, int(data.get("stockQuantity", 0)))
    if not sku or not size or not color_name:
        return jsonify({"error": "SKU, size, and color are required."}), 400
    if ProductVariant.query.filter_by(sku=sku).first():
        return jsonify({"error": "SKU already exists."}), 409
    variant = ProductVariant(
        product_id=product.id,
        sku=sku,
        size=size,
        color_name=color_name,
        color_hex=color_hex,
        stock_quantity=stock_qty,
    )
    db.session.add(variant)
    db.session.flush()
    log_admin_activity(g.auth_user, "create_variant", "variant", variant.id, {"sku": sku}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"variant": {"id": variant.id, "sku": variant.sku}}), 201


@admin_bp.patch("/variants/<int:variant_id>")
@staff_or_admin_required
def update_variant(variant_id: int):
    variant = db.session.get(ProductVariant, variant_id)
    if not variant:
        return jsonify({"error": "Variant not found."}), 404
    data = request.get_json(silent=True) or {}
    next_stock = max(0, int(data.get("stockQuantity", variant.stock_quantity)))
    reason = str(data.get("reason", "manual_adjustment")).strip()
    delta = next_stock - variant.stock_quantity
    variant.stock_quantity = next_stock
    if delta != 0:
        db.session.add(
            InventoryMovement(
                variant_id=variant.id,
                delta=delta,
                reason=reason,
                reference_type="admin_adjustment",
                reference_id=variant.sku,
                actor_user_id=g.auth_user.id,
            )
        )
    log_admin_activity(g.auth_user, "update_variant_inventory", "variant", variant.id, {"sku": variant.sku, "stock": next_stock}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"variant": {"id": variant.id, "stock_quantity": variant.stock_quantity}})


@admin_bp.post("/categories")
@staff_or_admin_required
def create_category():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    slug = sanitize_slug(str(data.get("slug") or name))
    if not name or not slug:
        return jsonify({"error": "Category name required."}), 400
    if Category.query.filter_by(slug=slug).first():
        return jsonify({"error": "Category already exists."}), 409
    cat = Category(name=name, slug=slug, description=str(data.get("description", "")).strip())
    db.session.add(cat)
    db.session.flush()
    log_admin_activity(g.auth_user, "create_category", "category", cat.id, {"name": name}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"category": {"id": cat.id, "name": cat.name, "slug": cat.slug}}), 201


@admin_bp.delete("/categories/<int:category_id>")
@staff_or_admin_required
def delete_category(category_id: int):
    cat = db.session.get(Category, category_id)
    if not cat:
        return jsonify({"error": "Category not found."}), 404
    if Product.query.filter_by(category_id=category_id).count() > 0:
        return jsonify({"error": "Cannot delete a category that still has assigned products."}), 409
    db.session.delete(cat)
    log_admin_activity(g.auth_user, "delete_category", "category", category_id, {}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"ok": True})


@admin_bp.post("/collections")
@staff_or_admin_required
def create_collection():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    slug = sanitize_slug(str(data.get("slug") or name))
    season = str(data.get("season", "")).strip()
    if not name or not slug:
        return jsonify({"error": "Collection name required."}), 400
    if Collection.query.filter_by(slug=slug).first():
        return jsonify({"error": "Collection already exists."}), 409
    col = Collection(name=name, slug=slug, season=season, description=str(data.get("description", "")).strip())
    db.session.add(col)
    db.session.flush()
    log_admin_activity(g.auth_user, "create_collection", "collection", col.id, {"name": name}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"collection": {"id": col.id, "name": col.name, "slug": col.slug}}), 201


@admin_bp.delete("/collections/<int:collection_id>")
@staff_or_admin_required
def delete_collection(collection_id: int):
    col = db.session.get(Collection, collection_id)
    if not col:
        return jsonify({"error": "Collection not found."}), 404
    db.session.delete(col)
    log_admin_activity(g.auth_user, "delete_collection", "collection", collection_id, {}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"ok": True})


@admin_bp.get("/coupons")
@staff_or_admin_required
def list_coupons():
    rows = Coupon.query.order_by(Coupon.id.desc()).all()
    return jsonify(
        {
            "coupons": [
                {
                    "id": c.id,
                    "code": c.code,
                    "description": c.description,
                    "discount_type": c.discount_type,
                    "discount_value": c.discount_value,
                    "min_order_cents": c.min_order_cents,
                    "used_count": c.used_count,
                    "is_active": c.is_active,
                }
                for c in rows
            ]
        }
    )


@admin_bp.post("/coupons")
@staff_or_admin_required
def create_coupon():
    data = request.get_json(silent=True) or {}
    code = str(data.get("code", "")).strip().upper()
    discount_type = "fixed" if data.get("discountType") == "fixed" else "percent"
    discount_value = int(data.get("discountValue", 0))
    if not code or discount_value <= 0:
        return jsonify({"error": "Valid coupon code and value required."}), 400
    if Coupon.query.filter(func.upper(Coupon.code) == code).first():
        return jsonify({"error": "Coupon code already exists."}), 409
    coupon = Coupon(
        code=code,
        discount_type=discount_type,
        discount_value=discount_value,
        min_order_cents=max(0, int(data.get("minOrderCents", 0))),
        is_active=1,
    )
    db.session.add(coupon)
    log_admin_activity(g.auth_user, "create_coupon", "coupon", code, {"value": discount_value}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"coupon": {"id": coupon.id, "code": coupon.code}}), 201


@admin_bp.patch("/coupons/<int:coupon_id>")
@staff_or_admin_required
def update_coupon(coupon_id: int):
    coupon = db.session.get(Coupon, coupon_id)
    if not coupon:
        return jsonify({"error": "Coupon not found."}), 404
    data = request.get_json(silent=True) or {}
    if "isActive" in data:
        coupon.is_active = 1 if data["isActive"] else 0
    log_admin_activity(g.auth_user, "update_coupon", "coupon", coupon.code, {"is_active": coupon.is_active}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"coupon": {"id": coupon.id, "is_active": coupon.is_active}})


@admin_bp.delete("/coupons/<int:coupon_id>")
@staff_or_admin_required
def delete_coupon(coupon_id: int):
    coupon = db.session.get(Coupon, coupon_id)
    if not coupon:
        return jsonify({"error": "Coupon not found."}), 404
    db.session.delete(coupon)
    log_admin_activity(g.auth_user, "delete_coupon", "coupon", coupon_id, {}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"ok": True})


@admin_bp.get("/customers")
@staff_or_admin_required
def list_customers():
    users = User.query.order_by(User.id.desc()).all()
    payload = []
    for u in users:
        orders = Order.query.filter(Order.user_id == u.id, Order.status != "cancelled").all()
        payload.append(
            {
                "id": u.id,
                "email": u.email,
                "full_name": u.full_name,
                "phone": u.phone,
                "role": u.role,
                "is_active": u.is_active,
                "email_verified": u.email_verified,
                "is_sample_data": u.is_sample_data,
                "created_at": u.created_at.isoformat() if u.created_at else "",
                "order_count": len(orders),
                "lifetime_spend_cents": sum(o.total_cents for o in orders),
            }
        )
    return jsonify({"users": payload})


@admin_bp.post("/staff")
@admin_required
def create_staff():
    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    full_name = str(data.get("fullName", "")).strip()
    password = str(data.get("password", ""))
    role = "admin" if data.get("role") == "admin" else "staff"
    if "@" not in email or len(full_name) < 2 or len(password) < 8:
        return jsonify({"error": "Valid email, name, and 8+ character password required."}), 400
    if User.query.filter_by(email=email).first():
        return jsonify({"error": "Email already exists."}), 409
    user = User(
        email=email,
        password_hash=hash_password(password),
        full_name=full_name,
        role=role,
        is_active=1,
        email_verified=1,
    )
    db.session.add(user)
    db.session.flush()
    log_admin_activity(g.auth_user, "create_staff_account", "user", user.id, {"email": email, "role": role}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"user": {"id": user.id, "email": user.email, "full_name": user.full_name, "role": user.role, "is_active": user.is_active}}), 201


@admin_bp.patch("/users/<int:user_id>/role")
@admin_required
def update_user_role(user_id: int):
    target = db.session.get(User, user_id)
    if not target:
        return jsonify({"error": "User not found."}), 404
    data = request.get_json(silent=True) or {}
    role = str(data.get("role", "")).strip()
    is_active = (1 if data["isActive"] else 0) if "isActive" in data else 1
    if role not in ("customer", "staff", "admin"):
        return jsonify({"error": "Invalid role."}), 400
    if target.id == g.auth_user.id and (role != "admin" or is_active == 0):
        return jsonify({"error": "Administrators cannot demote or deactivate their own active account."}), 400
    target.role = role
    target.is_active = is_active
    log_admin_activity(g.auth_user, "update_user_role", "user", target.id, {"role": role, "isActive": is_active}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"user": {"id": target.id, "email": target.email, "full_name": target.full_name, "role": target.role, "is_active": target.is_active}})


@admin_bp.get("/reviews")
@staff_or_admin_required
def list_reviews():
    rows = (
        db.session.query(Review, Product.name, User.full_name, User.email)
        .join(Product, Product.id == Review.product_id)
        .join(User, User.id == Review.user_id)
        .order_by(Review.created_at.desc())
        .all()
    )
    return jsonify(
        {
            "reviews": [
                {
                    "id": r.id,
                    "product_id": r.product_id,
                    "product_name": prod_name,
                    "rating": r.rating,
                    "title": r.title,
                    "body": r.body,
                    "status": r.status,
                    "is_verified_purchase": r.is_verified_purchase,
                    "author_name": author_name,
                    "author_email": author_email,
                    "created_at": r.created_at.isoformat() if r.created_at else "",
                }
                for r, prod_name, author_name, author_email in rows
            ]
        }
    )


@admin_bp.patch("/reviews/<int:review_id>")
@staff_or_admin_required
def moderate_review(review_id: int):
    rev = db.session.get(Review, review_id)
    if not rev:
        return jsonify({"error": "Review not found."}), 404
    status = str((request.get_json(silent=True) or {}).get("status", ""))
    if status not in ("pending", "approved", "hidden"):
        return jsonify({"error": "Invalid review status."}), 400
    rev.status = status
    log_admin_activity(g.auth_user, "moderate_review", "review", rev.id, {"status": status}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"review": {"id": rev.id, "status": rev.status}})


@admin_bp.delete("/reviews/<int:review_id>")
@staff_or_admin_required
def delete_review(review_id: int):
    rev = db.session.get(Review, review_id)
    if not rev:
        return jsonify({"error": "Review not found."}), 404
    db.session.delete(rev)
    log_admin_activity(g.auth_user, "delete_review", "review", review_id, {}, request.remote_addr or "")
    db.session.commit()
    return jsonify({"ok": True})


@admin_bp.get("/reports/sales")
@staff_or_admin_required
def sales_report():
    categories = Category.query.order_by(Category.display_order.asc()).all()
    by_category = []
    for c in categories:
        rows = (
            db.session.query(OrderItem.line_total_cents, OrderItem.quantity, Order.is_sample_data)
            .join(Order, Order.id == OrderItem.order_id)
            .join(Product, Product.id == OrderItem.product_id)
            .filter(Product.category_id == c.id, Order.status != "cancelled")
            .all()
        )
        by_category.append(
            {
                "category_name": c.name,
                "live_revenue_cents": sum(r[0] for r in rows if r[2] == 0),
                "sample_revenue_cents": sum(r[0] for r in rows if r[2] == 1),
                "units_sold": sum(r[1] for r in rows),
            }
        )
    status_rows = (
        db.session.query(Order.status, Order.is_sample_data, func.count(Order.id), func.coalesce(func.sum(Order.total_cents), 0))
        .group_by(Order.status, Order.is_sample_data)
        .all()
    )
    by_status = [
        {"status": st, "is_sample_data": sample, "count": cnt, "total_cents": int(tot or 0)}
        for st, sample, cnt, tot in status_rows
    ]
    return jsonify({"byCategory": by_category, "byStatus": by_status})


@admin_bp.get("/reports/inventory")
@staff_or_admin_required
def inventory_report():
    rows = (
        db.session.query(InventoryMovement, ProductVariant.sku, ProductVariant.size, ProductVariant.color_name, Product.name, User.email)
        .join(ProductVariant, ProductVariant.id == InventoryMovement.variant_id)
        .join(Product, Product.id == ProductVariant.product_id)
        .outerjoin(User, User.id == InventoryMovement.actor_user_id)
        .order_by(InventoryMovement.created_at.desc(), InventoryMovement.id.desc())
        .limit(100)
        .all()
    )
    val_rows = (
        db.session.query(Product.name, ProductVariant.sku, ProductVariant.size, ProductVariant.color_name, ProductVariant.stock_quantity, ProductVariant.price_override_cents, Product.sale_price_cents, Product.base_price_cents)
        .join(Product, Product.id == ProductVariant.product_id)
        .filter(ProductVariant.is_active == 1)
        .order_by(ProductVariant.stock_quantity.asc())
        .all()
    )
    stock_valuation = []
    for pname, sku, size, color_name, stock_qty, price_override, sale_price, base_price in val_rows:
        unit_price = price_override or sale_price or base_price
        stock_valuation.append(
            {
                "product_name": pname,
                "sku": sku,
                "size": size,
                "color_name": color_name,
                "stock_quantity": stock_qty,
                "unit_price_cents": unit_price,
                "stock_value_cents": stock_qty * unit_price,
            }
        )
    return jsonify(
        {
            "movements": [
                {
                    "id": m.id,
                    "sku": sku,
                    "size": size,
                    "color_name": color_name,
                    "product_name": prod_name,
                    "delta": m.delta,
                    "reason": m.reason,
                    "reference_id": m.reference_id,
                    "actor_email": actor_email,
                    "created_at": m.created_at.isoformat() if m.created_at else "",
                }
                for m, sku, size, color_name, prod_name, actor_email in rows
            ],
            "stockValuation": stock_valuation,
        }
    )


@admin_bp.get("/audit-logs")
@admin_required
def list_audit_logs():
    logs = AdminActivityLog.query.order_by(AdminActivityLog.created_at.desc(), AdminActivityLog.id.desc()).limit(100).all()
    return jsonify(
        {
            "logs": [
                {
                    "id": l.id,
                    "actor_email": l.actor_email,
                    "action": l.action,
                    "entity_type": l.entity_type,
                    "entity_id": l.entity_id,
                    "details_json": l.details_json,
                    "ip_address": l.ip_address,
                    "created_at": l.created_at.isoformat() if l.created_at else "",
                }
                for l in logs
            ]
        }
    )
