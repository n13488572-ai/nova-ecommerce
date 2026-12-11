import json
import os
from datetime import datetime, timezone
from .extensions import db
from .models import (
    Address,
    Category,
    Collection,
    Coupon,
    Order,
    OrderItem,
    Payment,
    Product,
    ProductImage,
    ProductVariant,
    Review,
    User,
    Wishlist,
    WishlistItem,
)
from .security import hash_password

HERO_IMAGE_URL = "/src/assets/images/nova_hero_editorial_1796642039088.jpg"


def ensure_env_admin() -> None:
    admin_email = os.environ.get("NOVA_ADMIN_EMAIL", "").strip().lower()
    admin_passcode = os.environ.get("NOVA_ADMIN_PASSCODE", "").strip()
    if not admin_email or not admin_passcode:
        return

    existing = User.query.filter_by(email=admin_email).first()
    hashed = hash_password(admin_passcode)
    if existing:
        existing.password_hash = hashed
        existing.role = "admin"
        existing.is_active = 1
        existing.email_verified = 1
        existing.email_verified_at = existing.email_verified_at or datetime.now(timezone.utc)
    else:
        db.session.add(
            User(
                email=admin_email,
                password_hash=hashed,
                full_name="NOVA Administrator",
                phone="",
                role="admin",
                is_active=1,
                email_verified=1,
                email_verified_at=datetime.now(timezone.utc),
                is_sample_data=0,
            )
        )
    db.session.commit()


def seed_flask_database() -> None:
    if Category.query.count() > 0:
        ensure_env_admin()
        return

    clothing = Category(
        name="Clothing",
        slug="clothing",
        description="Architectural outerwear, double-faced wool tailoring, and merino knitwear.",
        display_order=1,
    )
    shoes = Category(
        name="Shoes",
        slug="shoes",
        description="Italian calfskin boots and minimalist sculptural footwear.",
        display_order=2,
    )
    bags = Category(
        name="Bags",
        slug="bags",
        description="Structured box-calf totes and everyday architectural leather carryalls.",
        display_order=3,
    )
    accessories = Category(
        name="Accessories",
        slug="accessories",
        description="Cashmere wraps, brushed-steel belts, and fine leather small goods.",
        display_order=4,
    )
    db.session.add_all([clothing, shoes, bags, accessories])
    db.session.flush()

    aw26 = Collection(
        name="Autumn / Winter 2026",
        slug="autumn-winter-2026",
        season="AW26",
        description="Clean silhouettes sculpted in double-faced cashmere, virgin wool, and full-grain leather.",
        hero_image=HERO_IMAGE_URL,
        is_featured=1,
    )
    tailoring = Collection(
        name="Architectural Tailoring",
        slug="architectural-tailoring",
        season="Atelier Series",
        description="Precision-cut suiting and wide-leg trousers engineered for effortless drape.",
        hero_image="/src/assets/images/nova_trousers_charcoal_1796642039786.jpg",
        is_featured=1,
    )
    monolith = Collection(
        name="Monolith Essentials",
        slug="monolith-essentials",
        season="Permanent",
        description="Timeless wardrobe foundations crafted in restrained monochrome palettes.",
        hero_image="/src/assets/images/nova_bag_structured_1796642039776.jpg",
        is_featured=0,
    )
    db.session.add_all([aw26, tailoring, monolith])
    db.session.flush()

    p1 = Product(
        name="Atelier Double-Faced Overcoat",
        slug="atelier-double-faced-overcoat",
        category_id=clothing.id,
        collection_id=aw26.id,
        description="Hand-finished in double-faced virgin wool and Mongolian cashmere with a sharp peak lapel, concealed horn buttons, and removable waist tie for fluid layering.",
        material_care="90% Virgin Wool, 10% Cashmere. Specialist dry clean only. Made in Milan.",
        base_price_cents=89000,
        is_featured=1,
        is_new_arrival=1,
        is_sample_data=1,
    )
    p2 = Product(
        name="Merino Ribbed Sculpt Knit",
        slug="merino-ribbed-sculpt-knit",
        category_id=clothing.id,
        collection_id=aw26.id,
        description="Knitted from extra-fine 7-gauge Australian merino wool with an architectural drop shoulder, generous roll neck, and wide rib cuffs.",
        material_care="100% Extra-Fine Merino Wool. Hand wash cold, dry flat on towel.",
        base_price_cents=34000,
        sale_price_cents=28500,
        is_featured=1,
        is_new_arrival=1,
        is_sample_data=1,
    )
    p3 = Product(
        name="Tailored Pleated Wool Trousers",
        slug="tailored-pleated-wool-trousers",
        category_id=clothing.id,
        collection_id=tailoring.id,
        description="High-waisted double-pleated wide-leg trousers cut from crisp Italian flannel with an elongated drape and concealed hook-and-bar closure.",
        material_care="100% Super 120s Virgin Wool, Cupro half-lining. Dry clean only.",
        base_price_cents=39500,
        is_featured=1,
        is_new_arrival=1,
        is_sample_data=1,
    )
    p4 = Product(
        name="Monolith Calfskin Chelsea Boots",
        slug="monolith-calfskin-chelsea-boots",
        category_id=shoes.id,
        collection_id=monolith.id,
        description="Constructed from supple full-grain Tuscan calfskin with Blake-stitched stacked leather soles, tonal elastic gussets, and reinforced pull tabs.",
        material_care="100% Full-Grain Calfskin upper and lining. Vibram-reinforced leather outsole.",
        base_price_cents=56000,
        sale_price_cents=49000,
        is_featured=1,
        is_new_arrival=0,
        is_sample_data=1,
    )
    p5 = Product(
        name="Atelier Box-Calf Tote",
        slug="atelier-box-calf-tote",
        category_id=bags.id,
        collection_id=monolith.id,
        description="Architectural top-handle tote handcrafted in smooth French box-calfskin leather with a custom brushed palladium turn-lock and suede-lined compartments.",
        material_care="100% French Box-Calfskin, Suede lining, Brushed Palladium hardware.",
        base_price_cents=78000,
        is_featured=1,
        is_new_arrival=1,
        is_sample_data=1,
    )
    p6 = Product(
        name="Studio Poplin Tailored Shirt",
        slug="studio-poplin-tailored-shirt",
        category_id=clothing.id,
        collection_id=tailoring.id,
        description="Sharp waist-shaped shirt woven from high-twist organic Egyptian cotton poplin featuring mother-of-pearl buttons and structured French cuffs.",
        material_care="100% Organic Cotton Poplin. Machine wash cold gentle cycle, press damp.",
        base_price_cents=24500,
        sale_price_cents=19500,
        is_featured=0,
        is_new_arrival=1,
        is_sample_data=1,
    )
    p7 = Product(
        name="Gallery Longline Wool Coat",
        slug="gallery-longline-wool-coat",
        category_id=clothing.id,
        collection_id=aw26.id,
        description="Clean single-breasted overcoat in brushed felted wool with structured shoulders, welt pockets, and full Bemberg cupro lining.",
        material_care="100% Virgin Wool, 100% Cupro lining. Dry clean only.",
        base_price_cents=94000,
        sale_price_cents=79000,
        is_featured=1,
        is_new_arrival=0,
        is_sample_data=1,
    )
    p8 = Product(
        name="Monolith Leather Belt & Card Case",
        slug="monolith-leather-belt-card-case",
        category_id=accessories.id,
        collection_id=monolith.id,
        description="Matched calfskin belt with solid brushed stainless buckle paired with a slim five-slot architectural card holder.",
        material_care="100% Full-Grain Calfskin, 316L Brushed Stainless Steel.",
        base_price_cents=19000,
        is_featured=0,
        is_new_arrival=1,
        is_sample_data=1,
    )
    db.session.add_all([p1, p2, p3, p4, p5, p6, p7, p8])
    db.session.flush()

    db.session.add_all([
        ProductImage(product_id=p1.id, image_url="/src/assets/images/nova_coat_camel_1796642038520.jpg", alt_text="Atelier Double-Faced Overcoat in Warm Camel", color_name="Camel", sort_order=0, is_primary=1),
        ProductImage(product_id=p1.id, image_url=HERO_IMAGE_URL, alt_text="Atelier Double-Faced Overcoat in Obsidian Black editorial view", color_name="Obsidian", sort_order=1, is_primary=0),
        ProductImage(product_id=p2.id, image_url="/src/assets/images/nova_knit_ivory_1796642038553.jpg", alt_text="Merino Ribbed Sculpt Knit in Chalk Ivory", color_name="Ivory", sort_order=0, is_primary=1),
        ProductImage(product_id=p3.id, image_url="/src/assets/images/nova_trousers_charcoal_1796642039786.jpg", alt_text="Tailored Pleated Wool Trousers in Slate Charcoal", color_name="Charcoal", sort_order=0, is_primary=1),
        ProductImage(product_id=p4.id, image_url="/src/assets/images/nova_boots_black_1796642039318.jpg", alt_text="Monolith Calfskin Chelsea Boots in Matte Black", color_name="Black", sort_order=0, is_primary=1),
        ProductImage(product_id=p5.id, image_url="/src/assets/images/nova_bag_structured_1796642039776.jpg", alt_text="Atelier Box-Calf Tote in Noir Black", color_name="Noir", sort_order=0, is_primary=1),
        ProductImage(product_id=p6.id, image_url="/src/assets/images/nova_trousers_charcoal_1796642039786.jpg", alt_text="Studio Poplin Tailored Shirt in Optic White", color_name="Optic White", sort_order=0, is_primary=1),
        ProductImage(product_id=p7.id, image_url=HERO_IMAGE_URL, alt_text="Gallery Longline Wool Coat in Obsidian Black", color_name="Obsidian", sort_order=0, is_primary=1),
        ProductImage(product_id=p8.id, image_url="/src/assets/images/nova_bag_structured_1796642039776.jpg", alt_text="Monolith Leather Accessories in Noir Black", color_name="Black", sort_order=0, is_primary=1),
    ])

    variants = []
    for size, qty in [("XS", 5), ("S", 8), ("M", 11), ("L", 6)]:
        variants.append(ProductVariant(product_id=p1.id, sku=f"NVA-COAT-CAM-{size}", size=size, color_name="Camel", color_hex="#C49A6C", stock_quantity=qty, low_stock_threshold=4))
        variants.append(ProductVariant(product_id=p1.id, sku=f"NVA-COAT-OBS-{size}", size=size, color_name="Obsidian", color_hex="#141414", stock_quantity=max(2, qty - 2), low_stock_threshold=4))

    for size, qty in [("XS", 9), ("S", 14), ("M", 12), ("L", 7)]:
        variants.append(ProductVariant(product_id=p2.id, sku=f"NVA-KNIT-IVR-{size}", size=size, color_name="Ivory", color_hex="#F2EFE9", stock_quantity=qty, low_stock_threshold=5))
        variants.append(ProductVariant(product_id=p2.id, sku=f"NVA-KNIT-CHR-{size}", size=size, color_name="Charcoal", color_hex="#38383C", stock_quantity=qty - 3, low_stock_threshold=5))

    for size, qty in [("34", 6), ("36", 10), ("38", 13), ("40", 8)]:
        variants.append(ProductVariant(product_id=p3.id, sku=f"NVA-TRSR-CHR-{size}", size=size, color_name="Charcoal", color_hex="#3B3D42", stock_quantity=qty, low_stock_threshold=4))
        variants.append(ProductVariant(product_id=p3.id, sku=f"NVA-TRSR-IVR-{size}", size=size, color_name="Ivory", color_hex="#F3F1EB", stock_quantity=qty - 2, low_stock_threshold=4))

    for size, qty in [("37", 4), ("38", 7), ("39", 9), ("40", 8), ("41", 5), ("42", 3)]:
        variants.append(ProductVariant(product_id=p4.id, sku=f"NVA-BOOT-BLK-{size}", size=size, color_name="Black", color_hex="#111111", stock_quantity=qty, low_stock_threshold=3))
        variants.append(ProductVariant(product_id=p4.id, sku=f"NVA-BOOT-ESP-{size}", size=size, color_name="Espresso", color_hex="#3B2820", stock_quantity=max(1, qty - 2), low_stock_threshold=3))

    variants.extend([
        ProductVariant(product_id=p5.id, sku="NVA-BAG-NOI-OS", size="One Size", color_name="Noir", color_hex="#111111", stock_quantity=9, low_stock_threshold=3),
        ProductVariant(product_id=p5.id, sku="NVA-BAG-TAU-OS", size="One Size", color_name="Taupe", color_hex="#9B8E82", stock_quantity=4, low_stock_threshold=3),
    ])

    for size, qty in [("XS", 10), ("S", 14), ("M", 15), ("L", 9)]:
        variants.append(ProductVariant(product_id=p6.id, sku=f"NVA-SHRT-WHT-{size}", size=size, color_name="Optic White", color_hex="#FAFAFA", stock_quantity=qty, low_stock_threshold=5))
        variants.append(ProductVariant(product_id=p6.id, sku=f"NVA-SHRT-BLK-{size}", size=size, color_name="Black", color_hex="#161616", stock_quantity=qty - 4, low_stock_threshold=5))

    for size, qty in [("XS", 3), ("S", 6), ("M", 7), ("L", 4)]:
        variants.append(ProductVariant(product_id=p7.id, sku=f"NVA-GCT-OBS-{size}", size=size, color_name="Obsidian", color_hex="#121212", stock_quantity=qty, low_stock_threshold=3))

    variants.extend([
        ProductVariant(product_id=p8.id, sku="NVA-ACC-BLK-S", size="S (80cm)", color_name="Black", color_hex="#111111", stock_quantity=12, low_stock_threshold=4),
        ProductVariant(product_id=p8.id, sku="NVA-ACC-BLK-M", size="M (90cm)", color_name="Black", color_hex="#111111", stock_quantity=15, low_stock_threshold=4),
        ProductVariant(product_id=p8.id, sku="NVA-ACC-BLK-L", size="L (100cm)", color_name="Black", color_hex="#111111", stock_quantity=8, low_stock_threshold=4),
    ])
    db.session.add_all(variants)
    db.session.flush()

    db.session.add_all([
        Coupon(code="NOVA15", description="15% off Autumn / Winter orders over $200", discount_type="percent", discount_value=15, min_order_cents=20000, max_uses=500, used_count=1, is_active=1),
        Coupon(code="ATELIER50", description="$50 off tailoring orders over $350", discount_type="fixed", discount_value=5000, min_order_cents=35000, max_uses=200, used_count=0, is_active=1),
        Coupon(code="WELCOME10", description="10% welcome privilege on first order", discount_type="percent", discount_value=10, min_order_cents=0, max_uses=None, used_count=1, is_active=1),
    ])

    claire = User(
        email="claire.dubois@example.com",
        password_hash=hash_password("NovaDemo2026!"),
        full_name="Claire Dubois",
        phone="+1 (212) 555-0148",
        role="customer",
        email_verified=1,
        email_verified_at=datetime.now(timezone.utc),
        is_sample_data=1,
    )
    db.session.add(claire)
    db.session.flush()

    db.session.add(
        Address(
            user_id=claire.id,
            label="Residence",
            recipient_name="Claire Dubois",
            line1="412 Mercer Street",
            line2="Apt 5B",
            city="New York",
            state="NY",
            postal_code="10013",
            country="United States",
            phone="+1 (212) 555-0148",
            is_default=1,
        )
    )

    wl = Wishlist(user_id=claire.id)
    db.session.add(wl)
    db.session.flush()
    db.session.add_all([
        WishlistItem(wishlist_id=wl.id, product_id=p1.id),
        WishlistItem(wishlist_id=wl.id, product_id=p5.id),
    ])

    db.session.add_all([
        Review(product_id=p1.id, user_id=claire.id, rating=5, title="Impeccable drape and weight", body="The double-faced wool holds an architectural silhouette without feeling heavy. True to size across the shoulders.", status="approved", is_verified_purchase=1),
        Review(product_id=p4.id, user_id=claire.id, rating=5, title="Supple calfskin right out of the box", body="Minimal creasing after two weeks of city walking and the stacked sole feels remarkably balanced.", status="approved", is_verified_purchase=1),
        Review(product_id=p2.id, user_id=claire.id, rating=4, title="Substantial merino rib", body="Soft against the skin and warm enough under a tailored coat without bulk.", status="approved", is_verified_purchase=1),
    ])

    coat_s = ProductVariant.query.filter_by(sku="NVA-COAT-CAM-S").first()
    boots_38 = ProductVariant.query.filter_by(sku="NVA-BOOT-BLK-38").first()
    sample_addr = json.dumps({
        "recipientName": "Claire Dubois",
        "line1": "412 Mercer Street, Apt 5B",
        "city": "New York",
        "state": "NY",
        "postalCode": "10013",
        "country": "United States",
        "phone": "+1 (212) 555-0148",
    })

    o1 = Order(
        order_number="NV-2026-1001",
        user_id=claire.id,
        customer_email="claire.dubois@example.com",
        customer_name="Claire Dubois",
        shipping_address_json=sample_addr,
        shipping_method="standard",
        shipping_cents=0,
        subtotal_cents=89000,
        discount_cents=13350,
        tax_cents=6052,
        total_cents=81702,
        coupon_code="NOVA15",
        status="delivered",
        payment_status="paid",
        is_sample_data=1,
        created_at=datetime(2026, 11, 18, 14, 22, 0, tzinfo=timezone.utc),
    )
    o2 = Order(
        order_number="NV-2026-1002",
        user_id=claire.id,
        customer_email="claire.dubois@example.com",
        customer_name="Claire Dubois",
        shipping_address_json=sample_addr,
        shipping_method="express",
        shipping_cents=3500,
        subtotal_cents=49000,
        discount_cents=0,
        tax_cents=3920,
        total_cents=56420,
        coupon_code=None,
        status="shipped",
        payment_status="paid",
        is_sample_data=1,
        created_at=datetime(2026, 12, 1, 9, 40, 0, tzinfo=timezone.utc),
    )
    db.session.add_all([o1, o2])
    db.session.flush()

    db.session.add_all([
        OrderItem(order_id=o1.id, product_id=p1.id, variant_id=coat_s.id if coat_s else None, product_name_snapshot="Atelier Double-Faced Overcoat", sku_snapshot="NVA-COAT-CAM-S", size_snapshot="S", color_snapshot="Camel", unit_price_cents=89000, quantity=1, line_total_cents=89000),
        Payment(order_id=o1.id, provider="nova-test-gateway", mode="TEST_MODE", transaction_ref="NOVA-TEST-SEED-1001", outcome="approved", amount_cents=81702, currency="USD", status_message="Sample seeded historical payment record."),
        OrderItem(order_id=o2.id, product_id=p4.id, variant_id=boots_38.id if boots_38 else None, product_name_snapshot="Monolith Calfskin Chelsea Boots", sku_snapshot="NVA-BOOT-BLK-38", size_snapshot="38", color_snapshot="Black", unit_price_cents=49000, quantity=1, line_total_cents=49000),
        Payment(order_id=o2.id, provider="nova-test-gateway", mode="TEST_MODE", transaction_ref="NOVA-TEST-SEED-1002", outcome="approved", amount_cents=56420, currency="USD", status_message="Sample seeded historical payment record."),
    ])

    db.session.commit()
    ensure_env_admin()
