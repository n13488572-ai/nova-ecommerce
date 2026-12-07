import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { type AuthedRequest, requireAuth } from '../security.ts';

export function createCatalogRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get('/categories', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT c.id, c.name, c.slug, c.description, c.display_order,
                COUNT(p.id) AS product_count
         FROM categories c
         LEFT JOIN products p ON p.category_id = c.id AND p.is_active = 1
         WHERE c.is_active = 1
         GROUP BY c.id
         ORDER BY c.display_order ASC, c.name ASC`,
      )
      .all();
    res.json({ categories: rows });
  });

  router.get('/collections', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT col.id, col.name, col.slug, col.season, col.description, col.hero_image, col.is_featured,
                COUNT(p.id) AS product_count
         FROM collections col
         LEFT JOIN products p ON p.collection_id = col.id AND p.is_active = 1
         WHERE col.is_active = 1
         GROUP BY col.id
         ORDER BY col.is_featured DESC, col.id ASC`,
      )
      .all();
    res.json({ collections: rows });
  });

  router.get('/products', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim().toLowerCase();
    const collection = String(req.query.collection || '').trim().toLowerCase();
    const featured = req.query.featured === '1' || req.query.featured === 'true';
    const newArrival = req.query.new === '1' || req.query.new === 'true';
    const onSale = req.query.sale === '1' || req.query.sale === 'true';
    const size = String(req.query.size || '').trim();
    const color = String(req.query.color || '').trim().toLowerCase();
    const sort = String(req.query.sort || 'featured').trim();
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(24, Math.max(1, Number(req.query.pageSize || 9)));

    const where: string[] = ['p.is_active = 1'];
    const params: (string | number)[] = [];

    if (q) {
      where.push(
        '(LOWER(p.name) LIKE ? OR LOWER(p.description) LIKE ? OR LOWER(c.name) LIKE ?)',
      );
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (category && category !== 'all') {
      where.push('LOWER(c.slug) = ?');
      params.push(category);
    }
    if (collection && collection !== 'all') {
      where.push('LOWER(col.slug) = ?');
      params.push(collection);
    }
    if (featured) {
      where.push('p.is_featured = 1');
    }
    if (newArrival) {
      where.push('p.is_new_arrival = 1');
    }
    if (onSale) {
      where.push('p.sale_price_cents IS NOT NULL AND p.sale_price_cents < p.base_price_cents');
    }
    if (size) {
      where.push(
        `EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = 1 AND pv.size = ? AND pv.stock_quantity > 0)`,
      );
      params.push(size);
    }
    if (color) {
      where.push(
        `EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = 1 AND LOWER(pv.color_name) = ?)`,
      );
      params.push(color);
    }

    const whereSql = where.join(' AND ');

    let orderSql = 'p.is_featured DESC, p.id DESC';
    if (sort === 'newest') {
      orderSql = 'p.is_new_arrival DESC, p.created_at DESC, p.id DESC';
    } else if (sort === 'price_asc') {
      orderSql = 'COALESCE(p.sale_price_cents, p.base_price_cents) ASC';
    } else if (sort === 'price_desc') {
      orderSql = 'COALESCE(p.sale_price_cents, p.base_price_cents) DESC';
    }

    const totalRow = db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM products p
         JOIN categories c ON c.id = p.category_id
         LEFT JOIN collections col ON col.id = p.collection_id
         WHERE ${whereSql}`,
      )
      .get(...params) as { count: number };

    const offset = (page - 1) * pageSize;
    const products = db
      .prepare(
        `SELECT p.id, p.name, p.slug, p.description, p.material_care,
                p.base_price_cents, p.sale_price_cents, p.is_featured, p.is_new_arrival,
                c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
                col.id AS collection_id, col.name AS collection_name, col.slug AS collection_slug,
                (SELECT image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) AS primary_image,
                (SELECT COALESCE(SUM(pv.stock_quantity), 0) FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = 1) AS total_stock
         FROM products p
         JOIN categories c ON c.id = p.category_id
         LEFT JOIN collections col ON col.id = p.collection_id
         WHERE ${whereSql}
         ORDER BY ${orderSql}
         LIMIT ? OFFSET ?`,
      )
      .all(...params, pageSize, offset) as Array<Record<string, unknown>>;

    // Attach color swatches & sizes for catalogue cards
    const getVariantsStmt = db.prepare(
      `SELECT id, sku, size, color_name, color_hex, price_override_cents, stock_quantity
       FROM product_variants
       WHERE product_id = ? AND is_active = 1
       ORDER BY id ASC`,
    );

    const enriched = products.map((product) => ({
      ...product,
      variants: getVariantsStmt.all(Number(product.id)),
    }));

    res.json({
      products: enriched,
      pagination: {
        page,
        pageSize,
        totalItems: totalRow.count,
        totalPages: Math.max(1, Math.ceil(totalRow.count / pageSize)),
      },
    });
  });

  router.get('/products/:slug', (req, res) => {
    const slug = String(req.params.slug || '').trim();
    const product = db
      .prepare(
        `SELECT p.id, p.name, p.slug, p.description, p.material_care,
                p.base_price_cents, p.sale_price_cents, p.is_featured, p.is_new_arrival,
                c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
                col.id AS collection_id, col.name AS collection_name, col.slug AS collection_slug
         FROM products p
         JOIN categories c ON c.id = p.category_id
         LEFT JOIN collections col ON col.id = p.collection_id
         WHERE p.slug = ? AND p.is_active = 1`,
      )
      .get(slug) as Record<string, unknown> | undefined;

    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    const productId = Number(product.id);
    const images = db
      .prepare(
        `SELECT id, image_url, alt_text, color_name, sort_order, is_primary
         FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, sort_order ASC`,
      )
      .all(productId);

    const variants = db
      .prepare(
        `SELECT id, sku, size, color_name, color_hex, price_override_cents, stock_quantity, low_stock_threshold
         FROM product_variants WHERE product_id = ? AND is_active = 1 ORDER BY id ASC`,
      )
      .all(productId);

    const reviews = db
      .prepare(
        `SELECT r.id, r.rating, r.title, r.body, r.is_verified_purchase, r.created_at,
                u.full_name AS author_name
         FROM reviews r
         JOIN users u ON u.id = r.user_id
         WHERE r.product_id = ? AND r.status = 'approved'
         ORDER BY r.created_at DESC`,
      )
      .all(productId);

    const relatedRows = db
      .prepare(
        `SELECT p.id, p.name, p.slug, p.base_price_cents, p.sale_price_cents, p.is_new_arrival,
                c.name AS category_name, c.slug AS category_slug,
                (SELECT image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) AS primary_image,
                (SELECT COALESCE(SUM(pv.stock_quantity), 0) FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = 1) AS total_stock
         FROM products p
         JOIN categories c ON c.id = p.category_id
         WHERE p.is_active = 1 AND p.id != ? AND (p.category_id = ? OR p.collection_id = ?)
         ORDER BY p.is_featured DESC, p.id DESC
         LIMIT 3`,
      )
      .all(productId, Number(product.category_id), Number(product.collection_id || 0)) as Array<
      Record<string, unknown>
    >;

    const relatedVariantsStmt = db.prepare(
      `SELECT id, sku, size, color_name, color_hex, price_override_cents, stock_quantity
       FROM product_variants
       WHERE product_id = ? AND is_active = 1
       ORDER BY id ASC`,
    );

    const related = relatedRows.map((item) => ({
      ...item,
      variants: relatedVariantsStmt.all(Number(item.id)),
    }));

    res.json({ product, images, variants, reviews, related });
  });

  // Customer product review submission
  router.post('/products/:slug/reviews', requireAuth, (req: AuthedRequest, res) => {
    const slug = String(req.params.slug || '').trim();
    const product = db
      .prepare('SELECT id FROM products WHERE slug = ? AND is_active = 1')
      .get(slug) as { id: number } | undefined;

    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    const rating = Number(req.body?.rating);
    const title = String(req.body?.title || '').trim();
    const body = String(req.body?.body || '').trim();

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Rating must be between 1 and 5.' });
    }
    if (title.length < 3 || title.length > 100 || body.length < 10 || body.length > 1000) {
      return res.status(400).json({
        error: 'Please enter a review title (3-100 chars) and detailed commentary (10-1000 chars).',
      });
    }

    const verifiedPurchase = db
      .prepare(
        `SELECT 1 FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         WHERE o.user_id = ? AND oi.product_id = ? AND o.status != 'cancelled'
         LIMIT 1`,
      )
      .get(req.authUser!.id, product.id);

    const id = Number(
      db
        .prepare(
          `INSERT INTO reviews (product_id, user_id, rating, title, body, status, is_verified_purchase)
           VALUES (?, ?, ?, ?, ?, 'approved', ?)`,
        )
        .run(
          product.id,
          req.authUser!.id,
          rating,
          title,
          body,
          verifiedPurchase ? 1 : 0,
        ).lastInsertRowid,
    );

    const created = db
      .prepare(
        `SELECT r.id, r.rating, r.title, r.body, r.is_verified_purchase, r.created_at,
                u.full_name AS author_name
         FROM reviews r
         JOIN users u ON u.id = r.user_id
         WHERE r.id = ?`,
      )
      .get(id);

    res.status(201).json({ review: created });
  });

  return router;
}
