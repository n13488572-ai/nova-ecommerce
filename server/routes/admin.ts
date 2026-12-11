import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { withTransaction } from '../db.ts';
import {
  type OrderStatus,
  canTransitionOrderStatus,
  sanitizeSlug,
} from '../domain.ts';
import {
  type AuthedRequest,
  hashPassword,
  isValidImageUrl,
  logAdminActivity,
  requireAdmin,
  requireStaffOrAdmin,
  validateAndEncodeImageUpload,
} from '../security.ts';

export function createAdminRouter(db: DatabaseSync): Router {
  const router = Router();
  router.use(requireStaffOrAdmin);

  // Dashboard Overview — real DB metrics distinguishing live vs sample seed activity
  router.get('/overview', (_req, res) => {
    const liveStats = db
      .prepare(
        `SELECT COUNT(*) AS order_count,
                COALESCE(SUM(CASE WHEN status != 'cancelled' AND payment_status = 'paid' THEN total_cents ELSE 0 END), 0) AS revenue_cents,
                COALESCE(AVG(CASE WHEN status != 'cancelled' THEN total_cents END), 0) AS avg_order_cents
         FROM orders WHERE is_sample_data = 0`,
      )
      .get() as {
      order_count: number;
      revenue_cents: number;
      avg_order_cents: number;
    };

    const sampleStats = db
      .prepare(
        `SELECT COUNT(*) AS order_count,
                COALESCE(SUM(CASE WHEN status != 'cancelled' AND payment_status = 'paid' THEN total_cents ELSE 0 END), 0) AS revenue_cents
         FROM orders WHERE is_sample_data = 1`,
      )
      .get() as { order_count: number; revenue_cents: number };

    const counts = db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM products WHERE is_active = 1) AS active_products,
           (SELECT COUNT(*) FROM product_variants WHERE is_active = 1) AS active_variants,
           (SELECT COALESCE(SUM(stock_quantity), 0) FROM product_variants WHERE is_active = 1) AS total_units,
           (SELECT COUNT(*) FROM product_variants WHERE is_active = 1 AND stock_quantity <= low_stock_threshold) AS low_stock_variants,
           (SELECT COUNT(*) FROM users WHERE role = 'customer' AND is_active = 1) AS customer_count,
           (SELECT COUNT(*) FROM orders WHERE status IN ('pending', 'processing')) AS open_orders`,
      )
      .get();

    const lowStock = db
      .prepare(
        `SELECT pv.id, pv.sku, pv.size, pv.color_name, pv.stock_quantity, pv.low_stock_threshold,
                p.name AS product_name
         FROM product_variants pv
         JOIN products p ON p.id = pv.product_id
         WHERE pv.is_active = 1 AND pv.stock_quantity <= pv.low_stock_threshold
         ORDER BY pv.stock_quantity ASC
         LIMIT 10`,
      )
      .all();

    const recentOrders = db
      .prepare(
        `SELECT id, order_number, customer_name, customer_email, total_cents, status, payment_status, is_sample_data, created_at
         FROM orders ORDER BY created_at DESC, id DESC LIMIT 8`,
      )
      .all();

    res.json({
      liveStats,
      sampleStats,
      counts,
      lowStock,
      recentOrders,
    });
  });

  // Orders Management
  router.get('/orders', (req, res) => {
    const status = String(req.query.status || '').trim();
    const where = status && status !== 'all' ? 'WHERE o.status = ?' : '';
    const params = status && status !== 'all' ? [status] : [];

    const orders = db
      .prepare(
        `SELECT o.*,
                (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS item_count
         FROM orders o ${where} ORDER BY o.created_at DESC, o.id DESC`,
      )
      .all(...params) as Array<Record<string, unknown>>;

    const itemStmt = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
    const enriched = orders.map((order) => ({
      ...order,
      items: itemStmt.all(Number(order.id)),
    }));

    res.json({ orders: enriched });
  });

  router.patch('/orders/:id/status', (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const nextStatus = String(req.body?.status || '').trim() as OrderStatus;
    const validStatuses: OrderStatus[] = [
      'pending',
      'processing',
      'shipped',
      'delivered',
      'cancelled',
    ];
    if (!validStatuses.includes(nextStatus)) {
      return res.status(400).json({ error: 'Invalid order status.' });
    }

    const order = db
      .prepare('SELECT * FROM orders WHERE id = ?')
      .get(id) as
      | {
          id: number;
          order_number: string;
          status: OrderStatus;
          payment_status: string;
        }
      | undefined;

    if (!order) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    const check = canTransitionOrderStatus(order.status, nextStatus, true);
    if (!check.allowed) {
      return res.status(400).json({ error: check.reason });
    }

    withTransaction(db, () => {
      if (nextStatus === 'cancelled' && order.status !== 'cancelled') {
        const items = db
          .prepare('SELECT variant_id, quantity FROM order_items WHERE order_id = ?')
          .all(order.id) as Array<{ variant_id: number | null; quantity: number }>;
        for (const item of items) {
          if (item.variant_id) {
            db.prepare(
              `UPDATE product_variants SET stock_quantity = stock_quantity + ?, updated_at = datetime('now') WHERE id = ?`,
            ).run(item.quantity, item.variant_id);
            db.prepare(
              `INSERT INTO inventory_movements (variant_id, delta, reason, reference_type, reference_id, actor_user_id)
               VALUES (?, ?, 'admin_order_cancelled', 'order', ?, ?)`,
            ).run(item.variant_id, item.quantity, order.order_number, req.authUser!.id);
          }
        }
      }

      const nextPaymentStatus =
        nextStatus === 'cancelled' && order.payment_status === 'paid'
          ? 'refunded'
          : order.payment_status;

      db.prepare(
        `UPDATE orders SET status = ?, payment_status = ?, updated_at = datetime('now') WHERE id = ?`,
      ).run(nextStatus, nextPaymentStatus, order.id);

      logAdminActivity(
        db,
        req.authUser!,
        'update_order_status',
        'order',
        order.order_number,
        { previousStatus: order.status, nextStatus },
        req.ip || '',
      );
    });

    const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    res.json({ order: updated });
  });

  // Products, Images & Variants
  router.get('/products', (_req, res) => {
    const products = db
      .prepare(
        `SELECT p.*, c.name AS category_name, c.slug AS category_slug,
                col.name AS collection_name, col.slug AS collection_slug
         FROM products p
         JOIN categories c ON c.id = p.category_id
         LEFT JOIN collections col ON col.id = p.collection_id
         ORDER BY p.id DESC`,
      )
      .all() as Array<Record<string, unknown>>;

    const imgStmt = db.prepare(
      'SELECT * FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, sort_order ASC, id ASC',
    );
    const varStmt = db.prepare(
      'SELECT * FROM product_variants WHERE product_id = ? ORDER BY id ASC',
    );

    const enriched = products.map((p) => {
      const images = imgStmt.all(Number(p.id)) as Array<{ image_url: string }>;
      return {
        ...p,
        primary_image: images[0]?.image_url ?? null,
        images,
        variants: varStmt.all(Number(p.id)),
      };
    });
    res.json({ products: enriched });
  });

  router.post('/products', (req: AuthedRequest, res) => {
    const name = String(req.body?.name || '').trim();
    const slug = sanitizeSlug(String(req.body?.slug || name));
    const categoryId = Number(req.body?.categoryId);
    const collectionId = req.body?.collectionId ? Number(req.body.collectionId) : null;
    const description = String(req.body?.description || '').trim();
    const materialCare = String(req.body?.materialCare || '').trim();
    const basePriceCents = Number(req.body?.basePriceCents);
    const salePriceCents =
      req.body?.salePriceCents !== null &&
      req.body?.salePriceCents !== undefined &&
      req.body?.salePriceCents !== ''
        ? Number(req.body.salePriceCents)
        : null;
    const isFeatured = req.body?.isFeatured ? 1 : 0;
    const isNewArrival = req.body?.isNewArrival ? 1 : 0;
    const imageUrl = String(req.body?.imageUrl || '').trim();

    if (!name || !slug || !categoryId || !description || !Number.isInteger(basePriceCents) || basePriceCents < 100) {
      return res.status(400).json({
        error: 'Product name, category, description, and valid price (in cents) are required.',
      });
    }
    if (salePriceCents !== null && (salePriceCents < 0 || salePriceCents >= basePriceCents)) {
      return res.status(400).json({
        error: 'Sale price must be lower than the base price.',
      });
    }
    if (imageUrl && !isValidImageUrl(imageUrl)) {
      return res.status(400).json({ error: 'Invalid product image URL.' });
    }

    const duplicate = db
      .prepare('SELECT id FROM products WHERE slug = ?')
      .get(slug) as { id: number } | undefined;
    if (duplicate) {
      return res.status(409).json({ error: 'A product with this slug already exists.' });
    }

    const productId = withTransaction(db, () => {
      const id = Number(
        db
          .prepare(
            `INSERT INTO products
             (name, slug, category_id, collection_id, description, material_care, base_price_cents, sale_price_cents, is_featured, is_new_arrival, is_active, is_sample_data)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`,
          )
          .run(
            name,
            slug,
            categoryId,
            collectionId,
            description,
            materialCare,
            basePriceCents,
            salePriceCents,
            isFeatured,
            isNewArrival,
          ).lastInsertRowid,
      );

      if (imageUrl) {
        db.prepare(
          `INSERT INTO product_images (product_id, image_url, alt_text, sort_order, is_primary)
           VALUES (?, ?, ?, 0, 1)`,
        ).run(id, imageUrl, name);
      }

      // Optional initial variant
      if (req.body?.initialSku) {
        const sku = String(req.body.initialSku).trim().toUpperCase();
        const size = String(req.body.initialSize || 'M').trim();
        const colorName = String(req.body.initialColor || 'Black').trim();
        const colorHex = String(req.body.initialColorHex || '#111111').trim();
        const stockQty = Math.max(0, Number(req.body.initialStock ?? 10));

        const variantId = Number(
          db
            .prepare(
              `INSERT INTO product_variants
               (product_id, sku, size, color_name, color_hex, stock_quantity, low_stock_threshold, is_active)
               VALUES (?, ?, ?, ?, ?, ?, 4, 1)`,
            )
            .run(id, sku, size, colorName, colorHex, stockQty).lastInsertRowid,
        );

        db.prepare(
          `INSERT INTO inventory_movements (variant_id, delta, reason, reference_type, reference_id, actor_user_id)
           VALUES (?, ?, 'initial_stock', 'product', ?, ?)`,
        ).run(variantId, stockQty, String(id), req.authUser!.id);
      }

      logAdminActivity(
        db,
        req.authUser!,
        'create_product',
        'product',
        id,
        { name, slug },
        req.ip || '',
      );
      return id;
    });

    const created = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
    res.status(201).json({ product: created });
  });

  router.patch('/products/:id', (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    const name = String(req.body?.name ?? existing.name).trim();
    const description = String(req.body?.description ?? existing.description).trim();
    const materialCare = String(req.body?.materialCare ?? existing.material_care).trim();
    const categoryId = Number(req.body?.categoryId ?? existing.category_id);
    const collectionId =
      req.body?.collectionId !== undefined
        ? req.body.collectionId
          ? Number(req.body.collectionId)
          : null
        : (existing.collection_id as number | null);
    const basePriceCents = Number(req.body?.basePriceCents ?? existing.base_price_cents);
    const salePriceCents =
      req.body?.salePriceCents !== undefined
        ? req.body.salePriceCents === null || req.body.salePriceCents === ''
          ? null
          : Number(req.body.salePriceCents)
        : (existing.sale_price_cents as number | null);
    const isFeatured =
      req.body?.isFeatured !== undefined
        ? req.body.isFeatured
          ? 1
          : 0
        : Number(existing.is_featured);
    const isNewArrival =
      req.body?.isNewArrival !== undefined
        ? req.body.isNewArrival
          ? 1
          : 0
        : Number(existing.is_new_arrival);
    const isActive =
      req.body?.isActive !== undefined
        ? req.body.isActive
          ? 1
          : 0
        : Number(existing.is_active);

    if (!name || basePriceCents < 100) {
      return res.status(400).json({ error: 'Invalid product fields.' });
    }

    db.prepare(
      `UPDATE products
       SET name = ?, description = ?, material_care = ?, category_id = ?, collection_id = ?,
           base_price_cents = ?, sale_price_cents = ?, is_featured = ?, is_new_arrival = ?,
           is_active = ?, updated_at = datetime('now')
       WHERE id = ?`,
    ).run(
      name,
      description,
      materialCare,
      categoryId,
      collectionId,
      basePriceCents,
      salePriceCents,
      isFeatured,
      isNewArrival,
      isActive,
      id,
    );

    logAdminActivity(
      db,
      req.authUser!,
      'update_product',
      'product',
      id,
      { name, basePriceCents, salePriceCents, isActive },
      req.ip || '',
    );

    res.json({ product: db.prepare('SELECT * FROM products WHERE id = ?').get(id) });
  });

  router.delete('/products/:id', (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const result = db.prepare('DELETE FROM products WHERE id = ?').run(id);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    logAdminActivity(
      db,
      req.authUser!,
      'delete_product',
      'product',
      id,
      {},
      req.ip || '',
    );
    res.json({ ok: true });
  });

  // Validated Raster Image Upload (persisted safely in DB as verified data URI so imagery survives restarts)
  router.post('/uploads/image', (req: AuthedRequest, res) => {
    const filename = String(req.body?.filename || '').trim();
    const mimeType = String(req.body?.mimeType || '').trim();
    const dataBase64 = String(req.body?.dataBase64 || '').trim();

    const check = validateAndEncodeImageUpload(filename, mimeType, dataBase64);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }

    logAdminActivity(
      db,
      req.authUser!,
      'upload_product_image',
      'upload',
      filename,
      { mimeType: check.mimeType, sizeBytes: check.sizeBytes },
      req.ip || '',
    );

    return res.status(201).json({
      imageUrl: check.imageUrl,
      mimeType: check.mimeType,
      sizeBytes: check.sizeBytes,
    });
  });

  // Product Images
  router.post('/products/:id/images', (req: AuthedRequest, res) => {
    const productId = Number(req.params.id);
    const product = db
      .prepare('SELECT id FROM products WHERE id = ?')
      .get(productId) as { id: number } | undefined;
    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    const imageUrl = String(req.body?.imageUrl || '').trim();
    const altText = String(req.body?.altText || '').trim();
    const colorName = req.body?.colorName ? String(req.body.colorName).trim() : null;
    const isPrimary = req.body?.isPrimary ? 1 : 0;

    if (!isValidImageUrl(imageUrl)) {
      return res.status(400).json({
        error:
          'Image URL must be an https:// URL, a /src/assets/ asset path, or a validated raster upload.',
      });
    }

    const existingCount = (
      db
        .prepare('SELECT COUNT(*) AS count FROM product_images WHERE product_id = ?')
        .get(productId) as { count: number }
    ).count;
    const effectivePrimary = existingCount === 0 ? 1 : isPrimary;

    if (effectivePrimary) {
      db.prepare('UPDATE product_images SET is_primary = 0 WHERE product_id = ?').run(
        productId,
      );
    }

    const id = Number(
      db
        .prepare(
          `INSERT INTO product_images (product_id, image_url, alt_text, color_name, sort_order, is_primary)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(productId, imageUrl, altText, colorName, existingCount, effectivePrimary).lastInsertRowid,
    );

    logAdminActivity(
      db,
      req.authUser!,
      'add_product_image',
      'product',
      productId,
      { imageId: id, isDataUri: imageUrl.startsWith('data:') },
      req.ip || '',
    );
    res.status(201).json({
      image: db.prepare('SELECT * FROM product_images WHERE id = ?').get(id),
    });
  });

  router.patch('/images/:imageId/primary', (req: AuthedRequest, res) => {
    const imageId = Number(req.params.imageId);
    const existing = db
      .prepare('SELECT id, product_id FROM product_images WHERE id = ?')
      .get(imageId) as { id: number; product_id: number } | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'Image not found.' });
    }
    withTransaction(db, () => {
      db.prepare('UPDATE product_images SET is_primary = 0 WHERE product_id = ?').run(
        existing.product_id,
      );
      db.prepare('UPDATE product_images SET is_primary = 1 WHERE id = ?').run(imageId);
    });
    res.json({
      image: db.prepare('SELECT * FROM product_images WHERE id = ?').get(imageId),
    });
  });

  router.delete('/images/:imageId', (req: AuthedRequest, res) => {
    const imageId = Number(req.params.imageId);
    const existing = db
      .prepare('SELECT id, product_id, is_primary FROM product_images WHERE id = ?')
      .get(imageId) as { id: number; product_id: number; is_primary: number } | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'Image not found.' });
    }
    db.prepare('DELETE FROM product_images WHERE id = ?').run(imageId);
    if (existing.is_primary === 1) {
      const nextImg = db
        .prepare('SELECT id FROM product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC LIMIT 1')
        .get(existing.product_id) as { id: number } | undefined;
      if (nextImg) {
        db.prepare('UPDATE product_images SET is_primary = 1 WHERE id = ?').run(nextImg.id);
      }
    }
    res.json({ ok: true });
  });

  // Variants & Inventory Management
  router.post('/products/:id/variants', (req: AuthedRequest, res) => {
    const productId = Number(req.params.id);
    const sku = String(req.body?.sku || '').trim().toUpperCase();
    const size = String(req.body?.size || '').trim();
    const colorName = String(req.body?.colorName || '').trim();
    const colorHex = String(req.body?.colorHex || '#111111').trim();
    const stockQuantity = Math.max(0, Number(req.body?.stockQuantity ?? 0));
    const lowStockThreshold = Math.max(1, Number(req.body?.lowStockThreshold ?? 4));

    if (!sku || !size || !colorName) {
      return res.status(400).json({ error: 'SKU, size, and color name are required.' });
    }

    const existingSku = db
      .prepare('SELECT id FROM product_variants WHERE sku = ?')
      .get(sku) as { id: number } | undefined;
    if (existingSku) {
      return res.status(409).json({ error: 'SKU already exists.' });
    }

    const variantId = withTransaction(db, () => {
      const id = Number(
        db
          .prepare(
            `INSERT INTO product_variants
             (product_id, sku, size, color_name, color_hex, stock_quantity, low_stock_threshold, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
          )
          .run(productId, sku, size, colorName, colorHex, stockQuantity, lowStockThreshold)
          .lastInsertRowid,
      );

      if (stockQuantity > 0) {
        db.prepare(
          `INSERT INTO inventory_movements (variant_id, delta, reason, reference_type, reference_id, actor_user_id)
           VALUES (?, ?, 'variant_created', 'variant', ?, ?)`,
        ).run(id, stockQuantity, sku, req.authUser!.id);
      }

      logAdminActivity(
        db,
        req.authUser!,
        'create_variant',
        'variant',
        id,
        { productId, sku, size, colorName, stockQuantity },
        req.ip || '',
      );
      return id;
    });

    res.status(201).json({
      variant: db.prepare('SELECT * FROM product_variants WHERE id = ?').get(variantId),
    });
  });

  router.patch('/variants/:id', (req: AuthedRequest, res) => {
    const variantId = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM product_variants WHERE id = ?')
      .get(variantId) as
      | {
          id: number;
          sku: string;
          stock_quantity: number;
          low_stock_threshold: number;
          is_active: number;
        }
      | undefined;
    if (!existing) {
      return res.status(404).json({ error: 'Variant not found.' });
    }

    const nextStock =
      req.body?.stockQuantity !== undefined
        ? Math.max(0, Math.floor(Number(req.body.stockQuantity)))
        : existing.stock_quantity;
    const reason = String(req.body?.reason || 'manual_adjustment').trim();
    const isActive =
      req.body?.isActive !== undefined
        ? req.body.isActive
          ? 1
          : 0
        : existing.is_active;
    const lowStockThreshold =
      req.body?.lowStockThreshold !== undefined
        ? Math.max(0, Number(req.body.lowStockThreshold))
        : existing.low_stock_threshold;

    withTransaction(db, () => {
      db.prepare(
        `UPDATE product_variants
         SET stock_quantity = ?, low_stock_threshold = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ?`,
      ).run(nextStock, lowStockThreshold, isActive, variantId);

      const delta = nextStock - existing.stock_quantity;
      if (delta !== 0) {
        db.prepare(
          `INSERT INTO inventory_movements (variant_id, delta, reason, reference_type, reference_id, actor_user_id)
           VALUES (?, ?, ?, 'admin_adjustment', ?, ?)`,
        ).run(variantId, delta, reason, existing.sku, req.authUser!.id);
      }

      logAdminActivity(
        db,
        req.authUser!,
        'update_variant_inventory',
        'variant',
        variantId,
        { sku: existing.sku, previousStock: existing.stock_quantity, nextStock, reason },
        req.ip || '',
      );
    });

    res.json({
      variant: db.prepare('SELECT * FROM product_variants WHERE id = ?').get(variantId),
    });
  });

  // Categories & Collections
  router.post('/categories', (req: AuthedRequest, res) => {
    const name = String(req.body?.name || '').trim();
    const slug = sanitizeSlug(String(req.body?.slug || name));
    const description = String(req.body?.description || '').trim();
    if (!name || !slug) {
      return res.status(400).json({ error: 'Category name is required.' });
    }
    const id = Number(
      db
        .prepare(
          `INSERT INTO categories (name, slug, description, display_order, is_active) VALUES (?, ?, ?, 10, 1)`,
        )
        .run(name, slug, description).lastInsertRowid,
    );
    logAdminActivity(db, req.authUser!, 'create_category', 'category', id, { name }, req.ip || '');
    res.status(201).json({ category: db.prepare('SELECT * FROM categories WHERE id = ?').get(id) });
  });

  router.delete('/categories/:id', (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const used = db
      .prepare('SELECT COUNT(*) AS count FROM products WHERE category_id = ?')
      .get(id) as { count: number };
    if (used.count > 0) {
      return res.status(409).json({
        error: 'Cannot delete a category that still has assigned products.',
      });
    }
    db.prepare('DELETE FROM categories WHERE id = ?').run(id);
    logAdminActivity(db, req.authUser!, 'delete_category', 'category', id, {}, req.ip || '');
    res.json({ ok: true });
  });

  router.post('/collections', (req: AuthedRequest, res) => {
    const name = String(req.body?.name || '').trim();
    const slug = sanitizeSlug(String(req.body?.slug || name));
    const season = String(req.body?.season || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!name || !slug) {
      return res.status(400).json({ error: 'Collection name is required.' });
    }
    const id = Number(
      db
        .prepare(
          `INSERT INTO collections (name, slug, season, description, is_featured, is_active) VALUES (?, ?, ?, ?, 1, 1)`,
        )
        .run(name, slug, season, description).lastInsertRowid,
    );
    logAdminActivity(db, req.authUser!, 'create_collection', 'collection', id, { name }, req.ip || '');
    res.status(201).json({ collection: db.prepare('SELECT * FROM collections WHERE id = ?').get(id) });
  });

  router.delete('/collections/:id', (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM collections WHERE id = ?').run(id);
    logAdminActivity(db, req.authUser!, 'delete_collection', 'collection', id, {}, req.ip || '');
    res.json({ ok: true });
  });

  // Coupons Management
  router.get('/coupons', (_req, res) => {
    res.json({
      coupons: db.prepare('SELECT * FROM coupons ORDER BY id DESC').all(),
    });
  });

  router.post('/coupons', (req: AuthedRequest, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const description = String(req.body?.description || '').trim();
    const discountType = req.body?.discountType === 'fixed' ? 'fixed' : 'percent';
    const discountValue = Number(req.body?.discountValue);
    const minOrderCents = Math.max(0, Number(req.body?.minOrderCents ?? 0));
    const maxUses =
      req.body?.maxUses !== undefined && req.body?.maxUses !== '' && req.body?.maxUses !== null
        ? Number(req.body.maxUses)
        : null;

    if (!code || !Number.isInteger(discountValue) || discountValue <= 0) {
      return res.status(400).json({ error: 'Valid coupon code and discount value required.' });
    }
    if (discountType === 'percent' && discountValue > 90) {
      return res.status(400).json({ error: 'Percentage discount cannot exceed 90%.' });
    }

    const existing = db
      .prepare('SELECT id FROM coupons WHERE UPPER(code) = ?')
      .get(code) as { id: number } | undefined;
    if (existing) {
      return res.status(409).json({ error: 'Coupon code already exists.' });
    }

    const id = Number(
      db
        .prepare(
          `INSERT INTO coupons (code, description, discount_type, discount_value, min_order_cents, max_uses, is_active)
           VALUES (?, ?, ?, ?, ?, ?, 1)`,
        )
        .run(code, description, discountType, discountValue, minOrderCents, maxUses)
        .lastInsertRowid,
    );

    logAdminActivity(db, req.authUser!, 'create_coupon', 'coupon', code, { discountType, discountValue }, req.ip || '');
    res.status(201).json({ coupon: db.prepare('SELECT * FROM coupons WHERE id = ?').get(id) });
  });

  router.patch('/coupons/:id', (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const isActive = req.body?.isActive ? 1 : 0;
    db.prepare('UPDATE coupons SET is_active = ? WHERE id = ?').run(isActive, id);
    logAdminActivity(db, req.authUser!, 'toggle_coupon', 'coupon', id, { isActive }, req.ip || '');
    res.json({ coupon: db.prepare('SELECT * FROM coupons WHERE id = ?').get(id) });
  });

  router.delete('/coupons/:id', (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM coupons WHERE id = ?').run(id);
    logAdminActivity(db, req.authUser!, 'delete_coupon', 'coupon', id, {}, req.ip || '');
    res.json({ ok: true });
  });

  // Reviews Moderation
  router.get('/reviews', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT r.*, p.name AS product_name, u.full_name AS author_name, u.email AS author_email
         FROM reviews r
         JOIN products p ON p.id = r.product_id
         JOIN users u ON u.id = r.user_id
         ORDER BY r.created_at DESC`,
      )
      .all();
    res.json({ reviews: rows });
  });

  router.patch('/reviews/:id', (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const status = String(req.body?.status || '').trim();
    if (!['pending', 'approved', 'hidden'].includes(status)) {
      return res.status(400).json({ error: 'Invalid review status.' });
    }
    db.prepare('UPDATE reviews SET status = ? WHERE id = ?').run(status, id);
    logAdminActivity(db, req.authUser!, 'moderate_review', 'review', id, { status }, req.ip || '');
    res.json({ review: db.prepare('SELECT * FROM reviews WHERE id = ?').get(id) });
  });

  router.delete('/reviews/:id', (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM reviews WHERE id = ?').run(id);
    logAdminActivity(db, req.authUser!, 'delete_review', 'review', id, {}, req.ip || '');
    res.json({ ok: true });
  });

  // Customers & Staff Management
  router.get('/customers', (_req, res) => {
    const users = db
      .prepare(
        `SELECT u.id, u.email, u.full_name, u.phone, u.role, u.is_active, u.email_verified, u.is_sample_data, u.created_at,
                COUNT(o.id) AS order_count,
                COALESCE(SUM(CASE WHEN o.status != 'cancelled' THEN o.total_cents ELSE 0 END), 0) AS lifetime_spend_cents
         FROM users u
         LEFT JOIN orders o ON o.user_id = u.id
         GROUP BY u.id
         ORDER BY u.created_at DESC`,
      )
      .all();
    res.json({ users });
  });

  // Admin-only: Create staff/admin account or update user role
  router.post('/staff', requireAdmin, (req: AuthedRequest, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const fullName = String(req.body?.fullName || '').trim();
    const password = String(req.body?.password || '');
    const role = req.body?.role === 'admin' ? 'admin' : 'staff';

    if (!email || !email.includes('@') || fullName.length < 2 || password.length < 8) {
      return res.status(400).json({
        error: 'Valid email, full name, and password (at least 8 chars) required.',
      });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return res.status(409).json({ error: 'Account with this email already exists.' });
    }

    const id = Number(
      db
        .prepare(
          `INSERT INTO users (email, password_hash, full_name, phone, role, is_active, email_verified, email_verified_at, is_sample_data)
           VALUES (?, ?, ?, '', ?, 1, 1, datetime('now'), 0)`,
        )
        .run(email, hashPassword(password), fullName, role).lastInsertRowid,
    );

    logAdminActivity(db, req.authUser!, 'create_staff_account', 'user', id, { email, role }, req.ip || '');
    res.status(201).json({
      user: db
        .prepare('SELECT id, email, full_name, role, is_active, created_at FROM users WHERE id = ?')
        .get(id),
    });
  });

  router.patch('/users/:id/role', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const role = String(req.body?.role || '').trim();
    const isActive =
      req.body?.isActive !== undefined ? (req.body.isActive ? 1 : 0) : 1;

    if (!['customer', 'staff', 'admin'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role.' });
    }
    if (id === req.authUser!.id && (role !== 'admin' || isActive === 0)) {
      return res.status(400).json({
        error: 'Administrators cannot demote or deactivate their own active account.',
      });
    }

    db.prepare(
      `UPDATE users SET role = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run(role, isActive, id);

    logAdminActivity(db, req.authUser!, 'update_user_role', 'user', id, { role, isActive }, req.ip || '');
    res.json({
      user: db
        .prepare('SELECT id, email, full_name, role, is_active, created_at FROM users WHERE id = ?')
        .get(id),
    });
  });

  // Reports & Activity Logs
  router.get('/reports/sales', (_req, res) => {
    const byCategory = db
      .prepare(
        `SELECT c.name AS category_name,
                SUM(CASE WHEN o.is_sample_data = 0 AND o.status != 'cancelled' THEN oi.line_total_cents ELSE 0 END) AS live_revenue_cents,
                SUM(CASE WHEN o.is_sample_data = 1 AND o.status != 'cancelled' THEN oi.line_total_cents ELSE 0 END) AS sample_revenue_cents,
                SUM(CASE WHEN o.status != 'cancelled' THEN oi.quantity ELSE 0 END) AS units_sold
         FROM categories c
         LEFT JOIN products p ON p.category_id = c.id
         LEFT JOIN order_items oi ON oi.product_id = p.id
         LEFT JOIN orders o ON o.id = oi.order_id
         GROUP BY c.id
         ORDER BY (live_revenue_cents + sample_revenue_cents) DESC`,
      )
      .all();

    const byStatus = db
      .prepare(
        `SELECT status, is_sample_data, COUNT(*) AS count, COALESCE(SUM(total_cents), 0) AS total_cents
         FROM orders GROUP BY status, is_sample_data`,
      )
      .all();

    res.json({ byCategory, byStatus });
  });

  router.get('/reports/inventory', (_req, res) => {
    const movements = db
      .prepare(
        `SELECT im.*, pv.sku, pv.size, pv.color_name, p.name AS product_name,
                u.email AS actor_email
         FROM inventory_movements im
         JOIN product_variants pv ON pv.id = im.variant_id
         JOIN products p ON p.id = pv.product_id
         LEFT JOIN users u ON u.id = im.actor_user_id
         ORDER BY im.created_at DESC, im.id DESC
         LIMIT 50`,
      )
      .all();

    const stockValuation = db
      .prepare(
        `SELECT p.name AS product_name, pv.sku, pv.size, pv.color_name, pv.stock_quantity,
                COALESCE(pv.price_override_cents, p.sale_price_cents, p.base_price_cents) AS unit_price_cents,
                pv.stock_quantity * COALESCE(pv.price_override_cents, p.sale_price_cents, p.base_price_cents) AS stock_value_cents
         FROM product_variants pv
         JOIN products p ON p.id = pv.product_id
         WHERE pv.is_active = 1
         ORDER BY pv.stock_quantity ASC`,
      )
      .all();

    res.json({ movements, stockValuation });
  });

  router.get('/audit-logs', requireAdmin, (_req, res) => {
    const logs = db
      .prepare(
        `SELECT id, actor_email, action, entity_type, entity_id, details_json, ip_address, created_at
         FROM admin_activity_logs
         ORDER BY created_at DESC, id DESC
         LIMIT 100`,
      )
      .all();
    res.json({ logs });
  });

  return router;
}
