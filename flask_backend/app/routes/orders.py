import json
import secrets
from datetime import datetime, timezone
from flask import Blueprint, g, jsonify, request
from ..extensions import db
from ..models import CartItem, Coupon, InventoryMovement, Order, OrderItem, Payment, Product, ProductVariant
from ..security import login_required
from ..services.payment import payment_service
from ..services.pricing import (
    calculate_cart_totals,
    can_transition_order_status,
    validate_coupon_eligibility,
    validate_variant_stock,
)
from .cart import resolve_cart

orders_bp = Blueprint("orders", __name__, url_prefix="/api")


def _serialize_order_items(order_id: int) -> list[dict]:
    rows = OrderItem.query.filter_by(order_id=order_id).all()
    return [
        {
            "id": item.id,
            "product_id": item.product_id,
            "variant_id": item.variant_id,
            "product_name_snapshot": item.product_name_snapshot,
            "sku_snapshot": item.sku_snapshot,
            "size_snapshot": item.size_snapshot,
            "color_snapshot": item.color_snapshot,
            "unit_price_cents": item.unit_price_cents,
            "quantity": item.quantity,
            "line_total_cents": item.line_total_cents,
        }
        for item in rows
    ]


def _serialize_payment(p: Payment | None) -> dict | None:
    if not p:
        return None
    return {
        "transaction_ref": p.transaction_ref,
        "mode": p.mode,
        "outcome": p.outcome,
        "status_message": p.status_message,
        "created_at": p.created_at.isoformat() if p.created_at else "",
    }


def _serialize_order(o: Order, include_items: bool = False, include_payment: bool = False) -> dict:
    payload = {
        "id": o.id,
        "order_number": o.order_number,
        "customer_email": o.customer_email,
        "customer_name": o.customer_name,
        "shipping_address_json": o.shipping_address_json,
        "shipping_method": o.shipping_method,
        "shipping_cents": o.shipping_cents,
        "subtotal_cents": o.subtotal_cents,
        "discount_cents": o.discount_cents,
        "tax_cents": o.tax_cents,
        "total_cents": o.total_cents,
        "coupon_code": o.coupon_code,
        "status": o.status,
        "payment_status": o.payment_status,
        "is_sample_data": o.is_sample_data,
        "created_at": o.created_at.isoformat() if o.created_at else "",
    }
    if include_items:
        items = _serialize_order_items(o.id)
        payload["items"] = items
        payload["item_count"] = len(items)
    if include_payment:
        latest_payment = Payment.query.filter_by(order_id=o.id).order_by(Payment.id.desc()).first()
        payload["payment"] = _serialize_payment(latest_payment)
    return payload


@orders_bp.post("/checkout")
def checkout():
    data = request.get_json(silent=True) or {}
    user = g.get("auth_user")
    customer_email = str(data.get("customerEmail") or (user.email if user else "")).strip().lower()
    customer_name = str(data.get("customerName") or (user.full_name if user else "")).strip()
    shipping_method = "express" if data.get("shippingMethod") == "express" else "standard"
    coupon_code = str(data.get("couponCode") or "").strip()
    simulated_outcome = str(data.get("simulatedOutcome") or "approved")
    if simulated_outcome not in ("approved", "declined", "pending"):
        simulated_outcome = "approved"

    addr = data.get("shippingAddress") or {}
    if "@" not in customer_email or len(customer_name) < 2 or not addr.get("line1") or not addr.get("city") or not addr.get("postalCode"):
        return jsonify({"error": "Complete contact and shipping address details are required."}), 400

    cart, _ = resolve_cart(False)
    if not cart:
        return jsonify({"error": "Your shopping bag is empty."}), 400

    cart_items = CartItem.query.filter_by(cart_id=cart.id).all()
    if not cart_items:
        return jsonify({"error": "Your shopping bag is empty."}), 400

    priced_items = []
    for ci in cart_items:
        variant = db.session.get(ProductVariant, ci.variant_id)
        product = db.session.get(Product, variant.product_id) if variant else None
        if not variant or not product or variant.is_active != 1 or product.is_active != 1:
            return jsonify({"error": "An item in your bag is no longer available."}), 409
        ok, reason = validate_variant_stock(ci.quantity, variant.stock_quantity)
        if not ok:
            return jsonify({"error": f"{product.name}: {reason}"}), 409
        unit_price = variant.price_override_cents or product.sale_price_cents or product.base_price_cents
        priced_items.append({"ci": ci, "variant": variant, "product": product, "unit_price_cents": unit_price, "quantity": ci.quantity})

    subtotal_only = sum(i["unit_price_cents"] * i["quantity"] for i in priced_items)
    coupon = None
    if coupon_code:
        coupon = Coupon.query.filter(db.func.upper(Coupon.code) == coupon_code.upper()).first()
        ok, reason = validate_coupon_eligibility(coupon, subtotal_only)
        if not ok:
            return jsonify({"error": reason}), 400

    totals = calculate_cart_totals(priced_items, coupon, shipping_method)
    payment_result = payment_service.process_payment(totals["totalCents"], simulated_outcome)

    if payment_result.outcome == "declined":
        return jsonify(
            {
                "error": payment_result.status_message,
                "payment": {
                    "mode": payment_result.mode,
                    "outcome": payment_result.outcome,
                    "transaction_ref": payment_result.transaction_ref,
                    "status_message": payment_result.status_message,
                },
            }
        ), 402

    order_number = f"NV-{datetime.now(timezone.utc).year}-{secrets.randbelow(899999) + 100000}"
    order = Order(
        order_number=order_number,
        user_id=user.id if user else None,
        customer_email=customer_email,
        customer_name=customer_name,
        shipping_address_json=json.dumps(addr),
        shipping_method=shipping_method,
        shipping_cents=totals["shippingCents"],
        subtotal_cents=totals["subtotalCents"],
        discount_cents=totals["discountCents"],
        tax_cents=totals["taxCents"],
        total_cents=totals["totalCents"],
        coupon_code=coupon.code if coupon else None,
        status=payment_result.order_status,
        payment_status=payment_result.payment_status,
        is_sample_data=0,
    )
    db.session.add(order)
    db.session.flush()

    for entry in priced_items:
        variant = entry["variant"]
        product = entry["product"]
        qty = entry["quantity"]
        updated = (
            db.session.query(ProductVariant)
            .filter(ProductVariant.id == variant.id, ProductVariant.stock_quantity >= qty)
            .update({"stock_quantity": ProductVariant.stock_quantity - qty})
        )
        if updated == 0:
            db.session.rollback()
            return jsonify({"error": f"Insufficient stock for {product.name}."}), 409

        db.session.add(
            OrderItem(
                order_id=order.id,
                product_id=product.id,
                variant_id=variant.id,
                product_name_snapshot=product.name,
                sku_snapshot=variant.sku,
                size_snapshot=variant.size,
                color_snapshot=variant.color_name,
                unit_price_cents=entry["unit_price_cents"],
                quantity=qty,
                line_total_cents=entry["unit_price_cents"] * qty,
            )
        )
        db.session.add(
            InventoryMovement(
                variant_id=variant.id,
                delta=-qty,
                reason="order_placed",
                reference_type="order",
                reference_id=order_number,
                actor_user_id=user.id if user else None,
            )
        )

    payment_row = Payment(
        order_id=order.id,
        provider=payment_result.provider,
        mode=payment_result.mode,
        transaction_ref=payment_result.transaction_ref,
        outcome=payment_result.outcome,
        amount_cents=totals["totalCents"],
        currency="USD",
        status_message=payment_result.status_message,
    )
    db.session.add(payment_row)
    if coupon:
        coupon.used_count += 1
    CartItem.query.filter_by(cart_id=cart.id).delete()
    db.session.commit()

    return jsonify(
        {
            "order": _serialize_order(order),
            "items": _serialize_order_items(order.id),
            "payment": _serialize_payment(payment_row),
        }
    ), 201


@orders_bp.get("/orders")
@login_required
def list_orders():
    rows = Order.query.filter_by(user_id=g.auth_user.id).order_by(Order.created_at.desc(), Order.id.desc()).all()
    return jsonify({"orders": [_serialize_order(o, include_items=True, include_payment=True) for o in rows]})


@orders_bp.get("/orders/<order_number>")
def get_order(order_number: str):
    order = Order.query.filter_by(order_number=order_number).first()
    if not order:
        return jsonify({"error": "Order not found."}), 404
    user = g.get("auth_user")
    guest_email = request.args.get("email", "").strip().lower()
    is_owner = bool(user and order.user_id == user.id)
    is_staff = bool(user and user.role in ("staff", "admin"))
    matches_guest_email = bool(guest_email and order.customer_email.lower() == guest_email)
    if not is_owner and not is_staff and not matches_guest_email:
        return jsonify({"error": "Permission denied."}), 403
    latest_payment = Payment.query.filter_by(order_id=order.id).order_by(Payment.id.desc()).first()
    return jsonify(
        {
            "order": _serialize_order(order),
            "items": _serialize_order_items(order.id),
            "payment": _serialize_payment(latest_payment),
        }
    )


@orders_bp.post("/orders/<order_number>/cancel")
@login_required
def cancel_order(order_number: str):
    order = Order.query.filter_by(order_number=order_number).first()
    if not order:
        return jsonify({"error": "Order not found."}), 404
    is_staff = g.auth_user.role in ("staff", "admin")
    if not is_staff and order.user_id != g.auth_user.id:
        return jsonify({"error": "Permission denied."}), 403

    allowed, reason = can_transition_order_status(order.status, "cancelled", is_staff)
    if not allowed:
        return jsonify({"error": reason}), 400

    for item in OrderItem.query.filter_by(order_id=order.id).all():
        if item.variant_id:
            variant = db.session.get(ProductVariant, item.variant_id)
            if variant:
                variant.stock_quantity += item.quantity
                db.session.add(
                    InventoryMovement(
                        variant_id=variant.id,
                        delta=item.quantity,
                        reason="order_cancelled",
                        reference_type="order",
                        reference_id=order_number,
                        actor_user_id=g.auth_user.id,
                    )
                )

    order.status = "cancelled"
    if order.payment_status == "paid":
        order.payment_status = "refunded"
    db.session.commit()
    return jsonify({"order": _serialize_order(order)})
