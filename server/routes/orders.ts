import crypto from 'node:crypto';
import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { withTransaction } from '../db.ts';
import {
  type OrderStatus,
  type PaymentOutcome,
  type ShippingMethod,
  calculateCartTotals,
  canTransitionOrderStatus,
  validateCouponEligibility,
  validateVariantStock,
} from '../domain.ts';
import { paymentService } from '../payment.ts';
import { type AuthedRequest, requireAuth } from '../security.ts';
import { resolveCartId } from './cart.ts';

class CheckoutError extends Error {
  public readonly statusCode: number;
  public readonly payload?: Record<string, unknown>;

  constructor(
    message: string,
    statusCode: number,
    payload?: Record<string, unknown>,
  ) {
    super(message);
    this.statusCode = statusCode;
    this.payload = payload;
  }
}

export function createOrdersRouter(db: DatabaseSync): Router {
  const router = Router();

  router.post('/checkout', (req: AuthedRequest, res) => {
    const customerEmail = String(
      req.body?.customerEmail || req.authUser?.email || '',
    )
      .trim()
      .toLowerCase();
    const customerName = String(
      req.body?.customerName || req.authUser?.fullName || '',
    ).trim();
    const shippingMethod: ShippingMethod =
      req.body?.shippingMethod === 'express' ? 'express' : 'standard';
    const couponCode = String(req.body?.couponCode || '').trim();
    const simulatedOutcome: PaymentOutcome =
      req.body?.simulatedOutcome === 'declined'
        ? 'declined'
        : req.body?.simulatedOutcome === 'pending'
          ? 'pending'
          : 'approved';

    const addr = req.body?.shippingAddress || {};
    const shippingAddress = {
      recipientName: String(addr.recipientName || customerName).trim(),
      line1: String(addr.line1 || '').trim(),
      line2: String(addr.line2 || '').trim(),
      city: String(addr.city || '').trim(),
      state: String(addr.state || '').trim(),
      postalCode: String(addr.postalCode || '').trim(),
      country: String(addr.country || 'United States').trim(),
      phone: String(addr.phone || '').trim(),
    };

    if (!customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      return res.status(400).json({ error: 'Valid contact email is required.' });
    }
    if (customerName.length < 2) {
      return res.status(400).json({ error: 'Customer full name is required.' });
    }
    if (
      !shippingAddress.recipientName ||
      !shippingAddress.line1 ||
      !shippingAddress.city ||
      !shippingAddress.postalCode ||
      !shippingAddress.country
    ) {
      return res.status(400).json({
        error:
          'Complete shipping address (recipient, street, city, postal code, country) is required.',
      });
    }

    const cartId = resolveCartId(db, req, res, false);
    if (!cartId) {
      return res.status(400).json({ error: 'Your shopping bag is empty.' });
    }

    try {
      const result = withTransaction(db, () => {
        const cartRows = db
          .prepare(
            `SELECT ci.id AS item_id, ci.quantity,
                    pv.id AS variant_id, pv.sku, pv.size, pv.color_name, pv.stock_quantity,
                    pv.price_override_cents, pv.is_active AS variant_active,
                    p.id AS product_id, p.name AS product_name, p.base_price_cents,
                    p.sale_price_cents, p.is_active AS product_active
             FROM cart_items ci
             JOIN product_variants pv ON pv.id = ci.variant_id
             JOIN products p ON p.id = pv.product_id
             WHERE ci.cart_id = ?`,
          )
          .all(cartId) as Array<{
          item_id: number;
          quantity: number;
          variant_id: number;
          sku: string;
          size: string;
          color_name: string;
          stock_quantity: number;
          price_override_cents: number | null;
          variant_active: number;
          product_id: number;
          product_name: string;
          base_price_cents: number;
          sale_price_cents: number | null;
          product_active: number;
        }>;

        if (cartRows.length === 0) {
          throw new CheckoutError('Your shopping bag is empty.', 400);
        }

        const pricedItems = cartRows.map((row) => {
          if (row.variant_active !== 1 || row.product_active !== 1) {
            throw new CheckoutError(
              `"${row.product_name}" (${row.size} / ${row.color_name}) is no longer available.`,
              409,
            );
          }
          const stockCheck = validateVariantStock(row.quantity, row.stock_quantity);
          if (!stockCheck.valid) {
            throw new CheckoutError(
              `${row.product_name} (${row.size} / ${row.color_name}): ${stockCheck.reason}`,
              409,
            );
          }
          const unitPriceCents =
            row.price_override_cents ?? row.sale_price_cents ?? row.base_price_cents;
          return {
            ...row,
            unitPriceCents,
          };
        });

        const subtotalOnly = pricedItems.reduce(
          (sum, i) => sum + i.unitPriceCents * i.quantity,
          0,
        );

        let appliedCoupon = null;
        if (couponCode) {
          const rawCoupon = db
            .prepare(
              `SELECT id, code, discount_type, discount_value, min_order_cents, max_uses, used_count, is_active, expires_at
               FROM coupons WHERE UPPER(code) = UPPER(?)`,
            )
            .get(couponCode) as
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

          const check = validateCouponEligibility(mapped, subtotalOnly);
          if (!check.valid || !mapped) {
            throw new CheckoutError(
              check.reason || 'Coupon code could not be applied.',
              400,
            );
          }
          appliedCoupon = mapped;
        }

        const totals = calculateCartTotals(
          pricedItems.map((i) => ({
            variantId: i.variant_id,
            unitPriceCents: i.unitPriceCents,
            quantity: i.quantity,
            stockQuantity: i.stock_quantity,
          })),
          appliedCoupon,
          shippingMethod,
        );

        const orderNumber = `NV-${new Date().getFullYear()}-${crypto
          .randomInt(100000, 999999)}`;

        const paymentResult = paymentService.processPayment({
          orderNumber,
          amountCents: totals.totalCents,
          currency: 'USD',
          simulatedOutcome,
        });

        if (paymentResult.outcome === 'declined') {
          throw new CheckoutError(paymentResult.statusMessage, 402, {
            payment: paymentResult,
          });
        }

        const orderId = Number(
          db
            .prepare(
              `INSERT INTO orders
               (order_number, user_id, customer_email, customer_name, shipping_address_json, shipping_method, shipping_cents, subtotal_cents, discount_cents, tax_cents, total_cents, coupon_code, status, payment_status, is_sample_data)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
            )
            .run(
              orderNumber,
              req.authUser?.id ?? null,
              customerEmail,
              customerName,
              JSON.stringify(shippingAddress),
              shippingMethod,
              totals.shippingCents,
              totals.subtotalCents,
              totals.discountCents,
              totals.taxCents,
              totals.totalCents,
              appliedCoupon ? appliedCoupon.code : null,
              paymentResult.orderStatus,
              paymentResult.paymentStatus,
            ).lastInsertRowid,
        );

        const insertItem = db.prepare(
          `INSERT INTO order_items
           (order_id, product_id, variant_id, product_name_snapshot, sku_snapshot, size_snapshot, color_snapshot, unit_price_cents, quantity, line_total_cents)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        const deductStock = db.prepare(
          `UPDATE product_variants
           SET stock_quantity = stock_quantity - ?, updated_at = datetime('now')
           WHERE id = ? AND stock_quantity >= ?`,
        );
        const logMovement = db.prepare(
          `INSERT INTO inventory_movements (variant_id, delta, reason, reference_type, reference_id, actor_user_id)
           VALUES (?, ?, 'order_placed', 'order', ?, ?)`,
        );

        for (const item of pricedItems) {
          const updated = deductStock.run(
            item.quantity,
            item.variant_id,
            item.quantity,
          );
          if (updated.changes === 0) {
            throw new CheckoutError(
              `Insufficient stock for ${item.product_name} (${item.sku}).`,
              409,
            );
          }

          insertItem.run(
            orderId,
            item.product_id,
            item.variant_id,
            item.product_name,
            item.sku,
            item.size,
            item.color_name,
            item.unitPriceCents,
            item.quantity,
            item.unitPriceCents * item.quantity,
          );

          logMovement.run(
            item.variant_id,
            -item.quantity,
            orderNumber,
            req.authUser?.id ?? null,
          );
        }

        db.prepare(
          `INSERT INTO payments
           (order_id, provider, mode, transaction_ref, outcome, amount_cents, currency, status_message)
           VALUES (?, ?, ?, ?, ?, ?, 'USD', ?)`,
        ).run(
          orderId,
          paymentResult.provider,
          paymentResult.mode,
          paymentResult.transactionRef,
          paymentResult.outcome,
          totals.totalCents,
          paymentResult.statusMessage,
        );

        if (appliedCoupon) {
          db.prepare(
            `UPDATE coupons SET used_count = used_count + 1 WHERE id = ?`,
          ).run(appliedCoupon.id);
        }

        db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(cartId);

        const order = db
          .prepare('SELECT * FROM orders WHERE id = ?')
          .get(orderId);
        const items = db
          .prepare('SELECT * FROM order_items WHERE order_id = ?')
          .all(orderId);
        const payment = db
          .prepare('SELECT * FROM payments WHERE order_id = ?')
          .get(orderId);

        return { order, items, payment };
      });

      return res.status(201).json(result);
    } catch (error) {
      if (error instanceof CheckoutError) {
        return res
          .status(error.statusCode)
          .json({ error: error.message, ...(error.payload ?? {}) });
      }
      throw error;
    }
  });

  router.get('/orders', requireAuth, (req: AuthedRequest, res) => {
    const orders = db
      .prepare(
        `SELECT id, order_number, customer_email, customer_name, shipping_method,
                shipping_cents, subtotal_cents, discount_cents, tax_cents, total_cents,
                coupon_code, status, payment_status, is_sample_data, created_at
         FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC`,
      )
      .all(req.authUser!.id) as Array<Record<string, unknown>>;

    const itemStmt = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
    const paymentStmt = db.prepare(
      'SELECT transaction_ref, mode, outcome, status_message, created_at FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1',
    );

    const enriched = orders.map((order) => ({
      ...order,
      items: itemStmt.all(Number(order.id)),
      payment: paymentStmt.get(Number(order.id)) ?? null,
    }));

    res.json({ orders: enriched });
  });

  router.get('/orders/:orderNumber', (req: AuthedRequest, res) => {
    const orderNumber = String(req.params.orderNumber || '').trim();
    const guestEmail = String(req.query.email || '').trim().toLowerCase();

    const order = db
      .prepare('SELECT * FROM orders WHERE order_number = ?')
      .get(orderNumber) as Record<string, unknown> | undefined;

    if (!order) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    const isOwner =
      req.authUser && Number(order.user_id) === req.authUser.id;
    const isStaff =
      req.authUser &&
      (req.authUser.role === 'staff' || req.authUser.role === 'admin');
    const matchesGuestEmail =
      guestEmail && String(order.customer_email).toLowerCase() === guestEmail;

    if (!isOwner && !isStaff && !matchesGuestEmail) {
      return res
        .status(403)
        .json({ error: 'You do not have permission to view this order.' });
    }

    const items = db
      .prepare('SELECT * FROM order_items WHERE order_id = ?')
      .all(Number(order.id));
    const payment = db
      .prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1')
      .get(Number(order.id));

    res.json({ order, items, payment });
  });

  router.post('/orders/:orderNumber/cancel', requireAuth, (req: AuthedRequest, res) => {
    const orderNumber = String(req.params.orderNumber || '').trim();
    const order = db
      .prepare('SELECT * FROM orders WHERE order_number = ?')
      .get(orderNumber) as
      | {
          id: number;
          user_id: number | null;
          status: OrderStatus;
          payment_status: string;
        }
      | undefined;

    if (!order) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    const isStaffOrAdmin =
      req.authUser!.role === 'staff' || req.authUser!.role === 'admin';
    if (!isStaffOrAdmin && order.user_id !== req.authUser!.id) {
      return res
        .status(403)
        .json({ error: 'You do not have permission to cancel this order.' });
    }

    const transition = canTransitionOrderStatus(
      order.status,
      'cancelled',
      isStaffOrAdmin,
    );
    if (!transition.allowed) {
      return res.status(400).json({ error: transition.reason });
    }

    withTransaction(db, () => {
      const items = db
        .prepare('SELECT variant_id, quantity FROM order_items WHERE order_id = ?')
        .all(order.id) as Array<{ variant_id: number | null; quantity: number }>;

      const restock = db.prepare(
        `UPDATE product_variants SET stock_quantity = stock_quantity + ?, updated_at = datetime('now') WHERE id = ?`,
      );
      const logMovement = db.prepare(
        `INSERT INTO inventory_movements (variant_id, delta, reason, reference_type, reference_id, actor_user_id)
         VALUES (?, ?, 'order_cancelled', 'order', ?, ?)`,
      );

      for (const item of items) {
        if (item.variant_id) {
          restock.run(item.quantity, item.variant_id);
          logMovement.run(
            item.variant_id,
            item.quantity,
            orderNumber,
            req.authUser!.id,
          );
        }
      }

      const nextPaymentStatus =
        order.payment_status === 'paid' ? 'refunded' : order.payment_status;
      db.prepare(
        `UPDATE orders SET status = 'cancelled', payment_status = ?, updated_at = datetime('now') WHERE id = ?`,
      ).run(nextPaymentStatus, order.id);
    });

    const updated = db
      .prepare('SELECT * FROM orders WHERE id = ?')
      .get(order.id);
    res.json({ order: updated });
  });

  return router;
}
