from flask import Blueprint, g, jsonify, request
from sqlalchemy import func
from ..extensions import db
from ..models import Category, Collection, Order, OrderItem, Product, ProductImage, ProductVariant, Review, User
from ..security import login_required

catalog_bp = Blueprint("catalog", __name__, url_prefix="/api")


@catalog_bp.get("/categories")
def list_categories():
    cats = Category.query.filter_by(is_active=1).order_by(Category.display_order.asc()).all()
    result = []
    for c in cats:
        count = Product.query.filter_by(category_id=c.id, is_active=1).count()
        result.append(
            {
                "id": c.id,
                "name": c.name,
                "slug": c.slug,
                "description": c.description,
                "display_order": c.display_order,
                "product_count": count,
            }
        )
    return jsonify({"categories": result})


@catalog_bp.get("/collections")
def list_collections():
    cols = Collection.query.filter_by(is_active=1).order_by(Collection.is_featured.desc()).all()
    result = []
    for col in cols:
        count = Product.query.filter_by(collection_id=col.id, is_active=1).count()
        result.append(
            {
                "id": col.id,
                "name": col.name,
                "slug": col.slug,
                "season": col.season,
                "description": col.description,
                "hero_image": col.hero_image,
                "is_featured": col.is_featured,
                "product_count": count,
            }
        )
    return jsonify({"collections": result})


@catalog_bp.get("/products")
def list_products():
    q = request.args.get("q", "").strip().lower()
    category_slug = request.args.get("category", "").strip().lower()
    collection_slug = request.args.get("collection", "").strip().lower()
    featured = request.args.get("featured") in ("1", "true")
    new_arrival = request.args.get("new") in ("1", "true")
    on_sale = request.args.get("sale") in ("1", "true")
    size_filter = request.args.get("size", "").strip()
    color_filter = request.args.get("color", "").strip().lower()
    sort = request.args.get("sort", "featured")
    page = max(1, int(request.args.get("page", 1)))
    page_size = min(24, max(1, int(request.args.get("pageSize", 9))))

    query = Product.query.filter_by(is_active=1)
    if q:
        cat_match_ids = [
            c.id for c in Category.query.filter(Category.name.ilike(f"%{q}%")).all()
        ]
        query = query.filter(
            Product.name.ilike(f"%{q}%")
            | Product.description.ilike(f"%{q}%")
            | Product.category_id.in_(cat_match_ids)
        )
    if category_slug and category_slug != "all":
        cat = Category.query.filter_by(slug=category_slug).first()
        if cat:
            query = query.filter_by(category_id=cat.id)
        else:
            return jsonify({"products": [], "pagination": {"page": page, "pageSize": page_size, "totalItems": 0, "totalPages": 1}})
    if collection_slug and collection_slug != "all":
        col = Collection.query.filter_by(slug=collection_slug).first()
        if col:
            query = query.filter_by(collection_id=col.id)
    if featured:
        query = query.filter_by(is_featured=1)
    if new_arrival:
        query = query.filter_by(is_new_arrival=1)
    if on_sale:
        query = query.filter(Product.sale_price_cents.isnot(None), Product.sale_price_cents < Product.base_price_cents)
    if size_filter:
        query = query.filter(
            Product.variants.any(
                (ProductVariant.is_active == 1) & (ProductVariant.size == size_filter) & (ProductVariant.stock_quantity > 0)
            )
        )
    if color_filter:
        query = query.filter(
            Product.variants.any(
                (ProductVariant.is_active == 1) & (func.lower(ProductVariant.color_name) == color_filter)
            )
        )

    if sort == "newest":
        query = query.order_by(Product.is_new_arrival.desc(), Product.id.desc())
    elif sort == "price_asc":
        query = query.order_by(func.coalesce(Product.sale_price_cents, Product.base_price_cents).asc())
    elif sort == "price_desc":
        query = query.order_by(func.coalesce(Product.sale_price_cents, Product.base_price_cents).desc())
    else:
        query = query.order_by(Product.is_featured.desc(), Product.id.desc())

    total_items = query.count()
    items = query.offset((page - 1) * page_size).limit(page_size).all()

    serialized = []
    for p in items:
        cat = db.session.get(Category, p.category_id)
        col = db.session.get(Collection, p.collection_id) if p.collection_id else None
        primary_img = ProductImage.query.filter_by(product_id=p.id).order_by(ProductImage.is_primary.desc(), ProductImage.sort_order.asc()).first()
        variants = ProductVariant.query.filter_by(product_id=p.id, is_active=1).order_by(ProductVariant.id.asc()).all()
        serialized.append(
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
                "category_id": p.category_id,
                "category_name": cat.name if cat else "",
                "category_slug": cat.slug if cat else "",
                "collection_id": p.collection_id,
                "collection_name": col.name if col else None,
                "collection_slug": col.slug if col else None,
                "primary_image": primary_img.image_url if primary_img else None,
                "total_stock": sum(v.stock_quantity for v in variants),
                "variants": [
                    {
                        "id": v.id,
                        "sku": v.sku,
                        "size": v.size,
                        "color_name": v.color_name,
                        "color_hex": v.color_hex,
                        "price_override_cents": v.price_override_cents,
                        "stock_quantity": v.stock_quantity,
                    }
                    for v in variants
                ],
            }
        )

    return jsonify(
        {
            "products": serialized,
            "pagination": {
                "page": page,
                "pageSize": page_size,
                "totalItems": total_items,
                "totalPages": max(1, (total_items + page_size - 1) // page_size),
            },
        }
    )


@catalog_bp.get("/products/<slug>")
def product_detail(slug: str):
    product = Product.query.filter_by(slug=slug, is_active=1).first()
    if not product:
        return jsonify({"error": "Product not found."}), 404
    cat = db.session.get(Category, product.category_id)
    col = db.session.get(Collection, product.collection_id) if product.collection_id else None
    images = ProductImage.query.filter_by(product_id=product.id).order_by(ProductImage.is_primary.desc(), ProductImage.sort_order.asc()).all()
    variants = ProductVariant.query.filter_by(product_id=product.id, is_active=1).order_by(ProductVariant.id.asc()).all()
    reviews = (
        db.session.query(Review, User.full_name)
        .join(User, User.id == Review.user_id)
        .filter(Review.product_id == product.id, Review.status == "approved")
        .order_by(Review.created_at.desc())
        .all()
    )

    related_query = (
        Product.query.filter(
            Product.is_active == 1,
            Product.id != product.id,
            (Product.category_id == product.category_id)
            | (Product.collection_id == product.collection_id),
        )
        .order_by(Product.is_featured.desc(), Product.id.desc())
        .limit(3)
        .all()
    )
    related_serialized = []
    for rp in related_query:
        rcat = db.session.get(Category, rp.category_id)
        rcol = db.session.get(Collection, rp.collection_id) if rp.collection_id else None
        rimg = ProductImage.query.filter_by(product_id=rp.id).order_by(ProductImage.is_primary.desc(), ProductImage.sort_order.asc()).first()
        rvars = ProductVariant.query.filter_by(product_id=rp.id, is_active=1).order_by(ProductVariant.id.asc()).all()
        related_serialized.append(
            {
                "id": rp.id,
                "name": rp.name,
                "slug": rp.slug,
                "description": rp.description,
                "material_care": rp.material_care,
                "base_price_cents": rp.base_price_cents,
                "sale_price_cents": rp.sale_price_cents,
                "is_featured": rp.is_featured,
                "is_new_arrival": rp.is_new_arrival,
                "category_id": rp.category_id,
                "category_name": rcat.name if rcat else "",
                "category_slug": rcat.slug if rcat else "",
                "collection_id": rp.collection_id,
                "collection_name": rcol.name if rcol else None,
                "collection_slug": rcol.slug if rcol else None,
                "primary_image": rimg.image_url if rimg else None,
                "total_stock": sum(v.stock_quantity for v in rvars),
                "variants": [
                    {
                        "id": v.id,
                        "sku": v.sku,
                        "size": v.size,
                        "color_name": v.color_name,
                        "color_hex": v.color_hex,
                        "price_override_cents": v.price_override_cents,
                        "stock_quantity": v.stock_quantity,
                    }
                    for v in rvars
                ],
            }
        )

    return jsonify(
        {
            "product": {
                "id": product.id,
                "name": product.name,
                "slug": product.slug,
                "description": product.description,
                "material_care": product.material_care,
                "base_price_cents": product.base_price_cents,
                "sale_price_cents": product.sale_price_cents,
                "is_featured": product.is_featured,
                "is_new_arrival": product.is_new_arrival,
                "category_id": product.category_id,
                "category_name": cat.name if cat else "",
                "category_slug": cat.slug if cat else "",
                "collection_id": product.collection_id,
                "collection_name": col.name if col else None,
                "collection_slug": col.slug if col else None,
            },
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
                for i in images
            ],
            "variants": [
                {
                    "id": v.id,
                    "sku": v.sku,
                    "size": v.size,
                    "color_name": v.color_name,
                    "color_hex": v.color_hex,
                    "price_override_cents": v.price_override_cents,
                    "stock_quantity": v.stock_quantity,
                    "low_stock_threshold": v.low_stock_threshold,
                }
                for v in variants
            ],
            "reviews": [
                {
                    "id": r.id,
                    "rating": r.rating,
                    "title": r.title,
                    "body": r.body,
                    "is_verified_purchase": r.is_verified_purchase,
                    "created_at": r.created_at.isoformat() if r.created_at else "",
                    "author_name": name,
                }
                for r, name in reviews
            ],
            "related": related_serialized,
        }
    )


@catalog_bp.post("/products/<slug>/reviews")
@login_required
def create_review(slug: str):
    product = Product.query.filter_by(slug=slug, is_active=1).first()
    if not product:
        return jsonify({"error": "Product not found."}), 404
    data = request.get_json(silent=True) or {}
    rating = int(data.get("rating", 0))
    title = str(data.get("title", "")).strip()
    body = str(data.get("body", "")).strip()
    if rating < 1 or rating > 5 or len(title) < 3 or len(body) < 10:
        return jsonify({"error": "Valid rating (1-5), title, and commentary required."}), 400

    verified = (
        db.session.query(Order.id)
        .join(OrderItem, OrderItem.order_id == Order.id)
        .filter(Order.user_id == g.auth_user.id, OrderItem.product_id == product.id, Order.status != "cancelled")
        .first()
        is not None
    )
    rev = Review(
        product_id=product.id,
        user_id=g.auth_user.id,
        rating=rating,
        title=title,
        body=body,
        status="approved",
        is_verified_purchase=1 if verified else 0,
    )
    db.session.add(rev)
    db.session.commit()
    return jsonify({
        "review": {
            "id": rev.id,
            "rating": rev.rating,
            "title": rev.title,
            "body": rev.body,
            "is_verified_purchase": rev.is_verified_purchase,
            "created_at": rev.created_at.isoformat(),
            "author_name": g.auth_user.full_name,
        }
    }), 201
