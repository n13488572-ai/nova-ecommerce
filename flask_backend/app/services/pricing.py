import re
from datetime import datetime, timezone

FREE_STANDARD_SHIPPING_THRESHOLD_CENTS = 35000
STANDARD_SHIPPING_CENTS = 1800
EXPRESS_SHIPPING_CENTS = 3500
TAX_RATE = 0.08

ALLOWED_ORDER_TRANSITIONS = {
    "pending": {"processing", "shipped", "cancelled"},
    "processing": {"shipped", "delivered", "cancelled"},
    "shipped": {"delivered"},
    "delivered": set(),
    "cancelled": set(),
}


def sanitize_slug(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower().strip())
    return slug.strip("-")


def validate_variant_stock(requested_qty: int, available_qty: int) -> tuple[bool, str | None]:
    if not isinstance(requested_qty, int) or requested_qty < 1:
        return False, "Quantity must be a positive whole number."
    if requested_qty > 20:
        return False, "Maximum 20 units per variant per order."
    if available_qty <= 0:
        return False, "Selected variant is currently out of stock."
    if requested_qty > available_qty:
        return False, f"Only {available_qty} unit(s) available for the selected variant."
    return True, None


def validate_coupon_eligibility(coupon, subtotal_cents: int) -> tuple[bool, str | None]:
    if not coupon:
        return False, "Coupon code was not found."
    if coupon.is_active != 1:
        return False, "This promotion code is no longer active."
    if coupon.expires_at:
        exp = coupon.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp < datetime.now(timezone.utc):
            return False, "This promotion code has expired."
    if coupon.max_uses is not None and coupon.used_count >= coupon.max_uses:
        return False, "This promotion code has reached its usage limit."
    if subtotal_cents < coupon.min_order_cents:
        return False, f"Minimum order of ${coupon.min_order_cents / 100:.2f} required."
    return True, None


def calculate_discount_cents(coupon, subtotal_cents: int) -> int:
    if not coupon or subtotal_cents <= 0:
        return 0
    if coupon.discount_type == "percent":
        pct = min(100, max(0, coupon.discount_value))
        return min(subtotal_cents, round((subtotal_cents * pct) / 100))
    return min(subtotal_cents, max(0, coupon.discount_value))


def calculate_cart_totals(items: list[dict], coupon, shipping_method: str) -> dict:
    subtotal_cents = sum(item["unit_price_cents"] * item["quantity"] for item in items)
    discount_cents = calculate_discount_cents(coupon, subtotal_cents)
    discounted_subtotal = max(0, subtotal_cents - discount_cents)

    shipping_cents = 0
    free_shipping = False
    if subtotal_cents > 0:
        if shipping_method == "express":
            shipping_cents = EXPRESS_SHIPPING_CENTS
        elif discounted_subtotal >= FREE_STANDARD_SHIPPING_THRESHOLD_CENTS:
            shipping_cents = 0
            free_shipping = True
        else:
            shipping_cents = STANDARD_SHIPPING_CENTS

    tax_cents = round(discounted_subtotal * TAX_RATE)
    total_cents = discounted_subtotal + shipping_cents + tax_cents
    return {
        "subtotalCents": subtotal_cents,
        "discountCents": discount_cents,
        "shippingCents": shipping_cents,
        "taxCents": tax_cents,
        "totalCents": total_cents,
        "freeShippingApplied": free_shipping,
    }


def can_transition_order_status(current: str, target: str, is_staff_or_admin: bool) -> tuple[bool, str | None]:
    if current == target:
        return True, None
    if not is_staff_or_admin:
        if target == "cancelled" and current in ("pending", "processing"):
            return True, None
        return False, "Only orders in pending or processing status may be cancelled."
    if target not in ALLOWED_ORDER_TRANSITIONS.get(current, set()):
        return False, f"Cannot transition order from '{current}' to '{target}'."
    return True, None
