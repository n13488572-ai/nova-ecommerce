import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  type ShippingMethod,
  calculateCartTotals,
  validateCouponEligibility,
  validateVariantStock,
} from '../domain.ts';
import {
  type AuthedRequest,
  GUEST_CART_COOKIE_NAME,
  appendSetCookie,
  generateOpaqueToken,
  parseCookies,
  requireAuth,
} from '../security.ts';

export function resolveCartId(
  db: DatabaseSync,
  req: AuthedRequest,
  res: Parameters<typeof appendSetCookie>[0],
  createIfMissing: boolean,
): number | null {
  if (req.authUser) {
    const existing = db
      .prepare('SELECT id FROM carts WHERE user_id = ?')
      .get(req.authUser.id) as { id: number } | undefined;
    if (existing) return existing.id;
    if (!createIfMissing) return null;
    return Number(
      db.prepare('INSERT INTO carts (user_id) VALUES (?)').run(req.authUser.id)
        .lastInsertRowid,
    );
  }

  const cookies = parseCookies(req.headers.cookie);
  let guestToken = cookies[GUEST_CART_COOKIE_NAME];
  if (guestToken) {
    const existing = db
      .prepare('SELECT id FROM carts WHERE guest_token = ?')
      .get(guestToken) as { id: number } | undefined;
    if (existing) return existing.id;
  }

  if (!createIfMissing) return null;

  guestToken = generateOpaqueToken();
  appendSetCookie(res, GUEST_CART_COOKIE_NAME, guestToken, req, 30 * 24 * 3600);
  return Number(
    db.prepare('INSERT INTO carts (guest_token) VALUES (?)').run(guestToken)
      .lastInsertRowid,
  );
}

export function loadCartPayload(
  db: DatabaseSync,
  cartId: number | null,
  couponCode?: string,
  shippingMethod: ShippingMethod = 'standard',
) {
  if (!cartId) {
    return {
      items: [],
      itemCount: 0,
      totals: calculateCartTotals([], null, shippingMethod),
      coupon: null,
    };
  }

  const rows = db
    .prepare(
      `SELECT ci.id AS item_id, ci.quantity,
              pv.id AS variant_id, pv.sku, pv.size, pv.color_name, pv.color_hex, pv.stock_quantity,
              pv.price_override_cents,
              p.id AS product_id, p.name AS product_name, p.slug AS product_slug,
              p.base_price_cents, p.sale_price_cents,
              (SELECT image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) AS image_url
       FROM cart_items ci
       JOIN product_variants pv ON pv.id = ci.variant_id
       JOIN products p ON p.id = pv.product_id
       WHERE ci.cart_id = ? AND p.is_active = 1 AND pv.is_active = 1
       ORDER BY ci.id ASC`,
    )
    .all(cartId) as Array<{
    item_id: number;
    quantity: number;
    variant_id: number;
    sku: string;
    size: string;
    color_name: string;
    color_hex: string;
    stock_quantity: number;
    price_override_cents: number | null;
    product_id: number;
    product_name: string;
    product_slug: string;
    base_price_cents: number;
    sale_price_cents: number | null;
    image_url: string | null;
  }>;

  const items = rows.map((row) => {
    const effectivePrice =
      row.price_override_cents ?? row.sale_price_cents ?? row.base_price_cents;
    return {
      itemId: row.item_id,
      variantId: row.variant_id,
      productId: row.product_id,
      productName: row.product_name,
      productSlug: row.product_slug,
      sku: row.sku,
      size: row.size,
      colorName: row.color_name,
      colorHex: row.color_hex,
      unitPriceCents: effectivePrice,
      basePriceCents: row.base_price_cents,
      quantity: row.quantity,
      stockQuantity: row.stock_quantity,
      lineTotalCents: effectivePrice * row.quantity,
      imageUrl: row.image_url,
    };
  });

  const subtotalOnly = items.reduce((sum, i) => sum + i.lineTotalCents, 0);
  let validCoupon = null;
  let couponError: string | null = null;

  if (couponCode && couponCode.trim()) {
    const rawCoupon = db
      .prepare(
        `SELECT id, code, discount_type, discount_value, min_order_cents, max_uses, used_count, is_active, expires_at
         FROM coupons WHERE UPPER(code) = UPPER(?)`,
      )
      .get(couponCode.trim()) as
      | {
          id: number;
          code: string;
          discount_type: 'percent' | 'fixed';
          discount_value: number;
          min_order_cents: number;
          max_uses: number | null;
          used_count: number;
          is_active: number;
          expires_at: string | null;
        }
      | undefined;

    const mapped = rawCoupon
      ? {
          id: rawCoupon.id,
          code: rawCoupon.code,
          discountType: rawCoupon.discount_type,
          discountValue: rawCoupon.discount_value,
          minOrderCents: rawCoupon.min_order_cents,
          maxUses: rawCoupon.max_uses,
          usedCount: rawCoupon.used_count,
          isActive: rawCoupon.is_active === 1,
          expiresAt: rawCoupon.expires_at,
        }
      : null;

    const eligibility = validateCouponEligibility(mapped, subtotalOnly);
    if (eligibility.valid && mapped) {
      validCoupon = mapped;
    } else {
      couponError = eligibility.reason || 'Invalid coupon code.';
    }
  }

  const totals = calculateCartTotals(
    items.map((i) => ({
      variantId: i.variantId,
      unitPriceCents: i.unitPriceCents,
      quantity: i.quantity,
      stockQuantity: i.stockQuantity,
    })),
    validCoupon,
    shippingMethod,
  );

  return {
    items,
    itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
    totals,
    coupon: validCoupon,
    couponError,
  };
}

export function createCartRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get('/cart', (req: AuthedRequest, res) => {
    const cartId = resolveCartId(db, req, res, false);
    const coupon = req.query.coupon ? String(req.query.coupon) : undefined;
    const shipping =
      req.query.shipping === 'express' ? 'express' : ('standard' as ShippingMethod);
    res.json(loadCartPayload(db, cartId, coupon, shipping));
  });

  router.post('/cart/items', (req: AuthedRequest, res) => {
    const variantId = Number(req.body?.variantId);
    const quantity = Number(req.body?.quantity ?? 1);

    const variant = db
      .prepare(
        `SELECT pv.id, pv.stock_quantity, pv.is_active, p.is_active AS product_active
         FROM product_variants pv
         JOIN products p ON p.id = pv.product_id
         WHERE pv.id = ?`,
      )
      .get(variantId) as
      | {
          id: number;
          stock_quantity: number;
          is_active: number;
          product_active: number;
        }
      | undefined;

    if (!variant || variant.is_active !== 1 || variant.product_active !== 1) {
      return res.status(404).json({ error: 'Selected product variant is unavailable.' });
    }

    const cartId = resolveCartId(db, req, res, true)!;
    const existing = db
      .prepare('SELECT id, quantity FROM cart_items WHERE cart_id = ? AND variant_id = ?')
      .get(cartId, variantId) as { id: number; quantity: number } | undefined;

    const nextQty = (existing ? existing.quantity : 0) + quantity;
    const stockCheck = validateVariantStock(nextQty, variant.stock_quantity);
    if (!stockCheck.valid) {
      return res.status(400).json({ error: stockCheck.reason });
    }

    if (existing) {
      db.prepare(
        `UPDATE cart_items SET quantity = ?, updated_at = datetime('now') WHERE id = ?`,
      ).run(nextQty, existing.id);
    } else {
      db.prepare(
        `INSERT INTO cart_items (cart_id, variant_id, quantity) VALUES (?, ?, ?)`,
      ).run(cartId, variantId, nextQty);
    }

    db.prepare(`UPDATE carts SET updated_at = datetime('now') WHERE id = ?`).run(cartId);
    res.status(201).json(loadCartPayload(db, cartId));
  });

  router.patch('/cart/items/:itemId', (req: AuthedRequest, res) => {
    const itemId = Number(req.params.itemId);
    const quantity = Number(req.body?.quantity);
    const cartId = resolveCartId(db, req, res, false);
    if (!cartId) {
      return res.status(404).json({ error: 'Cart not found.' });
    }

    const item = db
      .prepare(
        `SELECT ci.id, pv.stock_quantity
         FROM cart_items ci
         JOIN product_variants pv ON pv.id = ci.variant_id
         WHERE ci.id = ? AND ci.cart_id = ?`,
      )
      .get(itemId, cartId) as { id: number; stock_quantity: number } | undefined;

    if (!item) {
      return res.status(404).json({ error: 'Cart item not found.' });
    }

    if (quantity === 0) {
      db.prepare('DELETE FROM cart_items WHERE id = ?').run(item.id);
      return res.json(loadCartPayload(db, cartId));
    }

    const stockCheck = validateVariantStock(quantity, item.stock_quantity);
    if (!stockCheck.valid) {
      return res.status(400).json({ error: stockCheck.reason });
    }

    db.prepare(
      `UPDATE cart_items SET quantity = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run(quantity, item.id);
    res.json(loadCartPayload(db, cartId));
  });

  router.delete('/cart/items/:itemId', (req: AuthedRequest, res) => {
    const itemId = Number(req.params.itemId);
    const cartId = resolveCartId(db, req, res, false);
    if (!cartId) {
      return res.status(404).json({ error: 'Cart not found.' });
    }

    db.prepare('DELETE FROM cart_items WHERE id = ? AND cart_id = ?').run(itemId, cartId);
    res.json(loadCartPayload(db, cartId));
  });

  router.post('/coupons/validate', (req: AuthedRequest, res) => {
    const code = String(req.body?.code || '').trim();
    const shipping =
      req.body?.shippingMethod === 'express'
        ? 'express'
        : ('standard' as ShippingMethod);
    const cartId = resolveCartId(db, req, res, false);
    const payload = loadCartPayload(db, cartId, code, shipping);
    if (payload.couponError) {
      return res.status(400).json({ error: payload.couponError, ...payload });
    }
    return res.json(payload);
  });

  // Wishlist routes
  router.get('/wishlist', requireAuth, (req: AuthedRequest, res) => {
    let wishlist = db
      .prepare('SELECT id FROM wishlists WHERE user_id = ?')
      .get(req.authUser!.id) as { id: number } | undefined;
    if (!wishlist) {
      const id = Number(
        db.prepare('INSERT INTO wishlists (user_id) VALUES (?)').run(req.authUser!.id)
          .lastInsertRowid,
      );
      wishlist = { id };
    }

    const items = db
      .prepare(
        `SELECT wi.id AS wishlist_item_id, p.id AS product_id, p.name, p.slug,
                p.base_price_cents, p.sale_price_cents, p.is_new_arrival,
                c.name AS category_name,
                (SELECT image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) AS primary_image,
                (SELECT COALESCE(SUM(pv.stock_quantity), 0) FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = 1) AS total_stock
         FROM wishlist_items wi
         JOIN products p ON p.id = wi.product_id
         JOIN categories c ON c.id = p.category_id
         WHERE wi.wishlist_id = ? AND p.is_active = 1
         ORDER BY wi.created_at DESC`,
      )
      .all(wishlist.id);

    res.json({ items });
  });

  router.post('/wishlist/:productId', requireAuth, (req: AuthedRequest, res) => {
    const productId = Number(req.params.productId);
    const product = db
      .prepare('SELECT id FROM products WHERE id = ? AND is_active = 1')
      .get(productId) as { id: number } | undefined;
    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    let wishlist = db
      .prepare('SELECT id FROM wishlists WHERE user_id = ?')
      .get(req.authUser!.id) as { id: number } | undefined;
    if (!wishlist) {
      const id = Number(
        db.prepare('INSERT INTO wishlists (user_id) VALUES (?)').run(req.authUser!.id)
          .lastInsertRowid,
      );
      wishlist = { id };
    }

    db.prepare(
      `INSERT OR IGNORE INTO wishlist_items (wishlist_id, product_id) VALUES (?, ?)`,
    ).run(wishlist.id, productId);

    res.status(201).json({ ok: true });
  });

  router.delete('/wishlist/:productId', requireAuth, (req: AuthedRequest, res) => {
    const productId = Number(req.params.productId);
    const wishlist = db
      .prepare('SELECT id FROM wishlists WHERE user_id = ?')
      .get(req.authUser!.id) as { id: number } | undefined;
    if (wishlist) {
      db.prepare(
        'DELETE FROM wishlist_items WHERE wishlist_id = ? AND product_id = ?',
      ).run(wishlist.id, productId);
    }
    res.json({ ok: true });
  });

  return router;
}
