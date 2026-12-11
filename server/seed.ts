import type { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './security.ts';

export const HERO_IMAGE_URL =
  '/src/assets/images/nova_hero_editorial_1796642039088.jpg';

export function seedDatabase(db: DatabaseSync): void {
  const existingCategoryCount = (
    db.prepare('SELECT COUNT(*) AS count FROM categories').get() as {
      count: number;
    }
  ).count;

  if (existingCategoryCount > 0) {
    ensureEnvAdmin(db);
    return;
  }

  db.exec('BEGIN IMMEDIATE;');
  try {
    // 1. Categories
    const insertCategory = db.prepare(
      `INSERT INTO categories (name, slug, description, display_order, is_active)
       VALUES (?, ?, ?, ?, 1)`,
    );
    const catClothingId = Number(
      insertCategory.run(
        'Clothing',
        'clothing',
        'Architectural outerwear, double-faced wool tailoring, and merino knitwear.',
        1,
      ).lastInsertRowid,
    );
    const catShoesId = Number(
      insertCategory.run(
        'Shoes',
        'shoes',
        'Italian calfskin boots and minimalist sculptural footwear.',
        2,
      ).lastInsertRowid,
    );
    const catBagsId = Number(
      insertCategory.run(
        'Bags',
        'bags',
        'Structured box-calf totes and everyday architectural leather carryalls.',
        3,
      ).lastInsertRowid,
    );
    const catAccessoriesId = Number(
      insertCategory.run(
        'Accessories',
        'accessories',
        'Cashmere wraps, brushed-steel belts, and fine leather small goods.',
        4,
      ).lastInsertRowid,
    );

    // 2. Collections
    const insertCollection = db.prepare(
      `INSERT INTO collections (name, slug, season, description, hero_image, is_featured, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
    );
    const colAutumnId = Number(
      insertCollection.run(
        'Autumn / Winter 2026',
        'autumn-winter-2026',
        'AW26',
        'Clean silhouettes sculpted in double-faced cashmere, virgin wool, and full-grain leather.',
        HERO_IMAGE_URL,
        1,
      ).lastInsertRowid,
    );
    const colTailoringId = Number(
      insertCollection.run(
        'Architectural Tailoring',
        'architectural-tailoring',
        'Atelier Series',
        'Precision-cut suiting and wide-leg trousers engineered for effortless drape.',
        '/src/assets/images/nova_trousers_charcoal_1796642039786.jpg',
        1,
      ).lastInsertRowid,
    );
    const colMonolithId = Number(
      insertCollection.run(
        'Monolith Essentials',
        'monolith-essentials',
        'Permanent',
        'Timeless wardrobe foundations crafted in restrained monochrome palettes.',
        '/src/assets/images/nova_bag_structured_1796642039776.jpg',
        0,
      ).lastInsertRowid,
    );

    // 3. Products, Images & Variants
    const insertProduct = db.prepare(
      `INSERT INTO products
       (name, slug, category_id, collection_id, description, material_care, base_price_cents, sale_price_cents, is_featured, is_new_arrival, is_active, is_sample_data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`,
    );
    const insertImage = db.prepare(
      `INSERT INTO product_images (product_id, image_url, alt_text, color_name, sort_order, is_primary)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const insertVariant = db.prepare(
      `INSERT INTO product_variants
       (product_id, sku, size, color_name, color_hex, price_override_cents, stock_quantity, low_stock_threshold, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    );

    // Product 1: Double-Faced Cashmere Overcoat
    const p1 = Number(
      insertProduct.run(
        'Atelier Double-Faced Overcoat',
        'atelier-double-faced-overcoat',
        catClothingId,
        colAutumnId,
        'Hand-finished in double-faced virgin wool and Mongolian cashmere with a sharp peak lapel, concealed horn buttons, and removable waist tie for fluid layering.',
        '90% Virgin Wool, 10% Cashmere. Specialist dry clean only. Made in Milan.',
        89000,
        null,
        1,
        1,
      ).lastInsertRowid,
    );
    insertImage.run(
      p1,
      '/src/assets/images/nova_coat_camel_1796642038520.jpg',
      'Atelier Double-Faced Overcoat in Warm Camel',
      'Camel',
      0,
      1,
    );
    insertImage.run(
      p1,
      HERO_IMAGE_URL,
      'Atelier Double-Faced Overcoat in Obsidian Black editorial view',
      'Obsidian',
      1,
      0,
    );
    for (const [size, qty] of [
      ['XS', 5],
      ['S', 8],
      ['M', 11],
      ['L', 6],
    ] as const) {
      insertVariant.run(p1, `NVA-COAT-CAM-${size}`, size, 'Camel', '#C49A6C', null, qty, 4);
      insertVariant.run(
        p1,
        `NVA-COAT-OBS-${size}`,
        size,
        'Obsidian',
        '#141414',
        null,
        Math.max(2, qty - 2),
        4,
      );
    }

    // Product 2: Heavyweight Merino Ribbed Turtleneck
    const p2 = Number(
      insertProduct.run(
        'Merino Ribbed Sculpt Knit',
        'merino-ribbed-sculpt-knit',
        catClothingId,
        colAutumnId,
        'Knitted from extra-fine 7-gauge Australian merino wool with an architectural drop shoulder, generous roll neck, and wide rib cuffs.',
        '100% Extra-Fine Merino Wool. Hand wash cold, dry flat on towel.',
        34000,
        28500,
        1,
        1,
      ).lastInsertRowid,
    );
    insertImage.run(
      p2,
      '/src/assets/images/nova_knit_ivory_1796642038553.jpg',
      'Merino Ribbed Sculpt Knit in Chalk Ivory',
      'Ivory',
      0,
      1,
    );
    for (const [size, qty] of [
      ['XS', 9],
      ['S', 14],
      ['M', 12],
      ['L', 7],
    ] as const) {
      insertVariant.run(p2, `NVA-KNIT-IVR-${size}`, size, 'Ivory', '#F2EFE9', null, qty, 5);
      insertVariant.run(p2, `NVA-KNIT-CHR-${size}`, size, 'Charcoal', '#38383C', null, qty - 3, 5);
    }

    // Product 3: Wide-Leg Pleated Wool Trousers
    const p3 = Number(
      insertProduct.run(
        'Tailored Pleated Wool Trousers',
        'tailored-pleated-wool-trousers',
        catClothingId,
        colTailoringId,
        'High-waisted double-pleated wide-leg trousers cut from crisp Italian flannel with an elongated drape and concealed hook-and-bar closure.',
        '100% Super 120s Virgin Wool, Cupro half-lining. Dry clean only.',
        39500,
        null,
        1,
        1,
      ).lastInsertRowid,
    );
    insertImage.run(
      p3,
      '/src/assets/images/nova_trousers_charcoal_1796642039786.jpg',
      'Tailored Pleated Wool Trousers in Slate Charcoal',
      'Charcoal',
      0,
      1,
    );
    for (const [size, qty] of [
      ['34', 6],
      ['36', 10],
      ['38', 13],
      ['40', 8],
    ] as const) {
      insertVariant.run(p3, `NVA-TRSR-CHR-${size}`, size, 'Charcoal', '#3B3D42', null, qty, 4);
      insertVariant.run(p3, `NVA-TRSR-IVR-${size}`, size, 'Ivory', '#F3F1EB', null, qty - 2, 4);
    }

    // Product 4: Architectural Calfskin Chelsea Boots
    const p4 = Number(
      insertProduct.run(
        'Monolith Calfskin Chelsea Boots',
        'monolith-calfskin-chelsea-boots',
        catShoesId,
        colMonolithId,
        'Constructed from supple full-grain Tuscan calfskin with Blake-stitched stacked leather soles, tonal elastic gussets, and reinforced pull tabs.',
        '100% Full-Grain Calfskin upper and lining. Vibram-reinforced leather outsole.',
        56000,
        49000,
        1,
        0,
      ).lastInsertRowid,
    );
    insertImage.run(
      p4,
      '/src/assets/images/nova_boots_black_1796642039318.jpg',
      'Monolith Calfskin Chelsea Boots in Matte Black',
      'Black',
      0,
      1,
    );
    for (const [size, qty] of [
      ['37', 4],
      ['38', 7],
      ['39', 9],
      ['40', 8],
      ['41', 5],
      ['42', 3],
    ] as const) {
      insertVariant.run(p4, `NVA-BOOT-BLK-${size}`, size, 'Black', '#111111', null, qty, 3);
      insertVariant.run(p4, `NVA-BOOT-ESP-${size}`, size, 'Espresso', '#3B2820', null, Math.max(1, qty - 2), 3);
    }

    // Product 5: Structured Box-Calf Atelier Tote
    const p5 = Number(
      insertProduct.run(
        'Atelier Box-Calf Tote',
        'atelier-box-calf-tote',
        catBagsId,
        colMonolithId,
        'Architectural top-handle tote handcrafted in smooth French box-calfskin leather with a custom brushed palladium turn-lock and suede-lined compartments.',
        '100% French Box-Calfskin, Suede lining, Brushed Palladium hardware.',
        78000,
        null,
        1,
        1,
      ).lastInsertRowid,
    );
    insertImage.run(
      p5,
      '/src/assets/images/nova_bag_structured_1796642039776.jpg',
      'Atelier Box-Calf Tote in Noir Black',
      'Noir',
      0,
      1,
    );
    insertVariant.run(p5, 'NVA-BAG-NOI-OS', 'One Size', 'Noir', '#111111', null, 9, 3);
    insertVariant.run(p5, 'NVA-BAG-TAU-OS', 'One Size', 'Taupe', '#9B8E82', null, 4, 3);

    // Product 6: Crisp Cotton Poplin Studio Shirt
    const p6 = Number(
      insertProduct.run(
        'Studio Poplin Tailored Shirt',
        'studio-poplin-tailored-shirt',
        catClothingId,
        colTailoringId,
        'Sharp waist-shaped shirt woven from high-twist organic Egyptian cotton poplin featuring mother-of-pearl buttons and structured French cuffs.',
        '100% Organic Cotton Poplin. Machine wash cold gentle cycle, press damp.',
        24500,
        19500,
        0,
        1,
      ).lastInsertRowid,
    );
    insertImage.run(
      p6,
      '/src/assets/images/nova_trousers_charcoal_1796642039786.jpg',
      'Studio Poplin Tailored Shirt in Optic White',
      'Optic White',
      0,
      1,
    );
    for (const [size, qty] of [
      ['XS', 10],
      ['S', 14],
      ['M', 15],
      ['L', 9],
    ] as const) {
      insertVariant.run(p6, `NVA-SHRT-WHT-${size}`, size, 'Optic White', '#FAFAFA', null, qty, 5);
      insertVariant.run(p6, `NVA-SHRT-BLK-${size}`, size, 'Black', '#161616', null, qty - 4, 5);
    }

    // Product 7: Architectural Wool Gallery Coat (Obsidian)
    const p7 = Number(
      insertProduct.run(
        'Gallery Longline Wool Coat',
        'gallery-longline-wool-coat',
        catClothingId,
        colAutumnId,
        'Clean single-breasted overcoat in brushed felted wool with structured shoulders, welt pockets, and full Bemberg cupro lining.',
        '100% Virgin Wool, 100% Cupro lining. Dry clean only.',
        94000,
        79000,
        1,
        0,
      ).lastInsertRowid,
    );
    insertImage.run(
      p7,
      HERO_IMAGE_URL,
      'Gallery Longline Wool Coat in Obsidian Black',
      'Obsidian',
      0,
      1,
    );
    for (const [size, qty] of [
      ['XS', 3],
      ['S', 6],
      ['M', 7],
      ['L', 4],
    ] as const) {
      insertVariant.run(p7, `NVA-GCT-OBS-${size}`, size, 'Obsidian', '#121212', null, qty, 3);
    }

    // Product 8: Minimalist Brushed-Calfskin Belt & Cardholder Set
    const p8 = Number(
      insertProduct.run(
        'Monolith Leather Belt & Card Case',
        'monolith-leather-belt-card-case',
        catAccessoriesId,
        colMonolithId,
        'Matched calfskin belt with solid brushed stainless buckle paired with a slim five-slot architectural card holder.',
        '100% Full-Grain Calfskin, 316L Brushed Stainless Steel.',
        19000,
        null,
        0,
        1,
      ).lastInsertRowid,
    );
    insertImage.run(
      p8,
      '/src/assets/images/nova_bag_structured_1796642039776.jpg',
      'Monolith Leather Accessories in Noir Black',
      'Black',
      0,
      1,
    );
    insertVariant.run(p8, 'NVA-ACC-BLK-S', 'S (80cm)', 'Black', '#111111', null, 12, 4);
    insertVariant.run(p8, 'NVA-ACC-BLK-M', 'M (90cm)', 'Black', '#111111', null, 15, 4);
    insertVariant.run(p8, 'NVA-ACC-BLK-L', 'L (100cm)', 'Black', '#111111', null, 8, 4);

    // 4. Coupons
    const insertCoupon = db.prepare(
      `INSERT INTO coupons (code, description, discount_type, discount_value, min_order_cents, max_uses, used_count, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
    );
    insertCoupon.run('NOVA15', '15% off Autumn / Winter orders over $200', 'percent', 15, 20000, 500, 1);
    insertCoupon.run('ATELIER50', '$50 off tailoring orders over $350', 'fixed', 5000, 35000, 200, 0);
    insertCoupon.run('WELCOME10', '10% welcome privilege on first order', 'percent', 10, 0, null, 1);

    // 5. Sample Customer Account (clearly flagged as sample data)
    const sampleCustomerId = Number(
      db
        .prepare(
          `INSERT INTO users (email, password_hash, full_name, phone, role, is_active, email_verified, email_verified_at, is_sample_data)
           VALUES (?, ?, ?, ?, 'customer', 1, 1, datetime('now'), 1)`,
        )
        .run(
          'claire.dubois@example.com',
          hashPassword('NovaDemo2026!'),
          'Claire Dubois',
          '+1 (212) 555-0148',
        ).lastInsertRowid,
    );

    db.prepare(
      `INSERT INTO addresses (user_id, label, recipient_name, line1, line2, city, state, postal_code, country, phone, is_default)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    ).run(
      sampleCustomerId,
      'Residence',
      'Claire Dubois',
      '412 Mercer Street',
      'Apt 5B',
      'New York',
      'NY',
      '10013',
      'United States',
      '+1 (212) 555-0148',
    );

    // Wishlist for sample customer
    const wishlistId = Number(
      db.prepare('INSERT INTO wishlists (user_id) VALUES (?)').run(sampleCustomerId)
        .lastInsertRowid,
    );
    db.prepare('INSERT INTO wishlist_items (wishlist_id, product_id) VALUES (?, ?)').run(
      wishlistId,
      p1,
    );
    db.prepare('INSERT INTO wishlist_items (wishlist_id, product_id) VALUES (?, ?)').run(
      wishlistId,
      p5,
    );

    // Approved product reviews
    const insertReview = db.prepare(
      `INSERT INTO reviews (product_id, user_id, rating, title, body, status, is_verified_purchase)
       VALUES (?, ?, ?, ?, ?, 'approved', 1)`,
    );
    insertReview.run(
      p1,
      sampleCustomerId,
      5,
      'Impeccable drape and weight',
      'The double-faced wool holds an architectural silhouette without feeling heavy. True to size across the shoulders.',
    );
    insertReview.run(
      p4,
      sampleCustomerId,
      5,
      'Supple calfskin right out of the box',
      'Minimal creasing after two weeks of city walking and the stacked sole feels remarkably balanced.',
    );
    insertReview.run(
      p2,
      sampleCustomerId,
      4,
      'Substantial merino rib',
      'Soft against the skin and warm enough under a tailored coat without bulk.',
    );

    // 6. Historical Sample Orders (flagged is_sample_data = 1 so Admin distinguishes sample vs real)
    const sampleShippingAddr = JSON.stringify({
      recipientName: 'Claire Dubois',
      line1: '412 Mercer Street, Apt 5B',
      city: 'New York',
      state: 'NY',
      postalCode: '10013',
      country: 'United States',
      phone: '+1 (212) 555-0148',
    });

    const insertOrder = db.prepare(
      `INSERT INTO orders
       (order_number, user_id, customer_email, customer_name, shipping_address_json, shipping_method, shipping_cents, subtotal_cents, discount_cents, tax_cents, total_cents, coupon_code, status, payment_status, is_sample_data, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    );

    const sampleOrder1Id = Number(
      insertOrder.run(
        'NV-2026-1001',
        sampleCustomerId,
        'claire.dubois@example.com',
        'Claire Dubois',
        sampleShippingAddr,
        'standard',
        0,
        89000,
        13350,
        6052,
        81702,
        'NOVA15',
        'delivered',
        'paid',
        '2026-11-18 14:22:00',
      ).lastInsertRowid,
    );
    db.prepare(
      `INSERT INTO order_items
       (order_id, product_id, variant_id, product_name_snapshot, sku_snapshot, size_snapshot, color_snapshot, unit_price_cents, quantity, line_total_cents)
       VALUES (?, ?, (SELECT id FROM product_variants WHERE sku = 'NVA-COAT-CAM-S'), ?, ?, ?, ?, ?, ?, ?)`,
    ).run(sampleOrder1Id, p1, 'Atelier Double-Faced Overcoat', 'NVA-COAT-CAM-S', 'S', 'Camel', 89000, 1, 89000);
    db.prepare(
      `INSERT INTO payments (order_id, provider, mode, transaction_ref, outcome, amount_cents, currency, status_message, created_at)
       VALUES (?, 'nova-test-gateway', 'TEST_MODE', 'NOVA-TEST-SEED-1001', 'approved', 81702, 'USD', 'Sample seeded historical payment record.', '2026-11-18 14:22:05')`,
    ).run(sampleOrder1Id);

    const sampleOrder2Id = Number(
      insertOrder.run(
        'NV-2026-1002',
        sampleCustomerId,
        'claire.dubois@example.com',
        'Claire Dubois',
        sampleShippingAddr,
        'express',
        3500,
        49000,
        0,
        3920,
        56420,
        null,
        'shipped',
        'paid',
        '2026-12-01 09:40:00',
      ).lastInsertRowid,
    );
    db.prepare(
      `INSERT INTO order_items
       (order_id, product_id, variant_id, product_name_snapshot, sku_snapshot, size_snapshot, color_snapshot, unit_price_cents, quantity, line_total_cents)
       VALUES (?, ?, (SELECT id FROM product_variants WHERE sku = 'NVA-BOOT-BLK-38'), ?, ?, ?, ?, ?, ?, ?)`,
    ).run(sampleOrder2Id, p4, 'Monolith Calfskin Chelsea Boots', 'NVA-BOOT-BLK-38', '38', 'Black', 49000, 1, 49000);
    db.prepare(
      `INSERT INTO payments (order_id, provider, mode, transaction_ref, outcome, amount_cents, currency, status_message, created_at)
       VALUES (?, 'nova-test-gateway', 'TEST_MODE', 'NOVA-TEST-SEED-1002', 'approved', 56420, 'USD', 'Sample seeded historical payment record.', '2026-12-01 09:40:03')`,
    ).run(sampleOrder2Id);

    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  }

  ensureEnvAdmin(db);
}

/**
 * If NOVA_ADMIN_EMAIL and NOVA_ADMIN_PASSCODE are provided via server environment
 * variables, ensures that administrator account exists and matches the configured passcode.
 */
export function ensureEnvAdmin(db: DatabaseSync): void {
  const adminEmail = (process.env.NOVA_ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPasscode = (process.env.NOVA_ADMIN_PASSCODE || '').trim();
  if (!adminEmail || !adminPasscode) {
    return;
  }

  const existing = db
    .prepare('SELECT id, role FROM users WHERE email = ?')
    .get(adminEmail) as { id: number; role: string } | undefined;

  const hashed = hashPassword(adminPasscode);
  if (existing) {
    db.prepare(
      `UPDATE users SET password_hash = ?, role = 'admin', is_active = 1, email_verified = 1, email_verified_at = COALESCE(email_verified_at, datetime('now')), updated_at = datetime('now') WHERE id = ?`,
    ).run(hashed, existing.id);
  } else {
    db.prepare(
      `INSERT INTO users (email, password_hash, full_name, phone, role, is_active, email_verified, email_verified_at, is_sample_data)
       VALUES (?, ?, 'NOVA Administrator', '', 'admin', 1, 1, datetime('now'), 0)`,
    ).run(adminEmail, hashed);
  }
}
