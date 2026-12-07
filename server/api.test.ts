import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { openDatabase } from './db.ts';
import { createAdminRouter } from './routes/admin.ts';
import { createAuthRouter } from './routes/auth.ts';
import { createCartRouter } from './routes/cart.ts';
import { createCatalogRouter } from './routes/catalog.ts';
import { createOrdersRouter } from './routes/orders.ts';
import { attachAuthSession, requireCsrfForCookieSessions } from './security.ts';
import { seedDatabase } from './seed.ts';

function buildTestApp() {
  const db = openDatabase(':memory:');
  seedDatabase(db);
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use(attachAuthSession(db));
  app.use('/api', requireCsrfForCookieSessions);
  app.use('/api/auth', createAuthRouter(db));
  app.use('/api', createCatalogRouter(db));
  app.use('/api', createCartRouter(db));
  app.use('/api', createOrdersRouter(db));
  app.use('/api/admin', createAdminRouter(db));
  return { app, db };
}

async function startTestServer() {
  const { app, db } = buildTestApp();
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    db,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          db.close();
          resolve();
        });
      }),
  };
}

class CookieJar {
  private cookies = new Map<string, string>();

  public capture(res: Response) {
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const first = raw.split(';')[0];
      const eq = first.indexOf('=');
      if (eq > 0) {
        const k = first.slice(0, eq).trim();
        const v = first.slice(eq + 1).trim();
        if (v === '') {
          this.cookies.delete(k);
        } else {
          this.cookies.set(k, v);
        }
      }
    }
  }

  public header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

test('NOVA API integration: auth, RBAC, catalog, cart, checkout, cancellation, and admin stock audit', async () => {
  const srv = await startTestServer();
  try {
    const customerJar = new CookieJar();
    const adminJar = new CookieJar();

    // 1. Unauthenticated admin access must return 401
    const unauthAdmin = await fetch(`${srv.baseUrl}/api/admin/overview`);
    assert.equal(unauthAdmin.status, 401);

    // 2. Register a customer
    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({
        email: 'julian.vance@example.com',
        password: 'StrongPassword123!',
        fullName: 'Julian Vance',
      }),
    });
    assert.equal(regRes.status, 201);
    customerJar.capture(regRes);
    const regData = (await regRes.json()) as {
      user: { role: string };
      csrfToken: string;
    };
    assert.equal(regData.user.role, 'customer');
    const customerCsrf = regData.csrfToken;

    // 3. Customer accessing admin endpoint must return 403 Forbidden
    const forbiddenAdmin = await fetch(`${srv.baseUrl}/api/admin/overview`, {
      headers: { Cookie: customerJar.header() },
    });
    assert.equal(forbiddenAdmin.status, 403);

    // 4. Mutation without CSRF header on cookie session must return 403
    const noCsrfRes = await fetch(`${srv.baseUrl}/api/cart/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: customerJar.header(),
      },
      body: JSON.stringify({ variantId: 1, quantity: 1 }),
    });
    assert.equal(noCsrfRes.status, 403);

    // 5. Browse products and add variant to cart
    const catalogRes = await fetch(`${srv.baseUrl}/api/products?category=clothing`);
    assert.equal(catalogRes.status, 200);
    const catalogData = (await catalogRes.json()) as {
      products: Array<{
        id: number;
        slug: string;
        variants: Array<{ id: number; stock_quantity: number }>;
      }>;
    };
    assert.ok(catalogData.products.length > 0);
    const targetSlug = catalogData.products[0].slug;
    const targetVariant = catalogData.products[0].variants[0];
    const initialStock = targetVariant.stock_quantity;

    // Verify invalid product slug cleanly returns 404
    const missingSlugRes = await fetch(`${srv.baseUrl}/api/products/invalid-slug-does-not-exist`);
    assert.equal(missingSlugRes.status, 404);

    // Verify product detail returns related items with accurate total_stock > 0
    const detailRes = await fetch(`${srv.baseUrl}/api/products/${targetSlug}`);
    assert.equal(detailRes.status, 200);
    const detailData = (await detailRes.json()) as {
      product: { id: number };
      related: Array<{ slug: string; total_stock: number; variants: unknown[] }>;
    };
    assert.ok(detailData.related.length > 0);
    for (const rel of detailData.related) {
      assert.ok(rel.total_stock > 0);
      assert.ok(Array.isArray(rel.variants) && rel.variants.length > 0);
    }

    // Adding excessive quantity must fail stock validation
    const overStockRes = await fetch(`${srv.baseUrl}/api/cart/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: customerJar.header(),
        'X-CSRF-Token': customerCsrf,
      },
      body: JSON.stringify({
        variantId: targetVariant.id,
        quantity: initialStock + 5,
      }),
    });
    assert.equal(overStockRes.status, 400);

    // Add 1 unit validly
    const addRes = await fetch(`${srv.baseUrl}/api/cart/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: customerJar.header(),
        'X-CSRF-Token': customerCsrf,
      },
      body: JSON.stringify({ variantId: targetVariant.id, quantity: 1 }),
    });
    assert.equal(addRes.status, 201);

    // 6. Declined payment simulation returns 402 and preserves stock + cart
    const declinedRes = await fetch(`${srv.baseUrl}/api/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: customerJar.header(),
        'X-CSRF-Token': customerCsrf,
      },
      body: JSON.stringify({
        customerEmail: 'julian.vance@example.com',
        customerName: 'Julian Vance',
        shippingAddress: {
          recipientName: 'Julian Vance',
          line1: '100 Greene St',
          city: 'New York',
          postalCode: '10012',
          country: 'United States',
        },
        shippingMethod: 'standard',
        simulatedOutcome: 'declined',
      }),
    });
    assert.equal(declinedRes.status, 402);
    const stockAfterDecline = (
      srv.db
        .prepare('SELECT stock_quantity FROM product_variants WHERE id = ?')
        .get(targetVariant.id) as { stock_quantity: number }
    ).stock_quantity;
    assert.equal(stockAfterDecline, initialStock);
    const declinedMovements = (
      srv.db
        .prepare('SELECT COUNT(*) AS count FROM inventory_movements WHERE variant_id = ?')
        .get(targetVariant.id) as { count: number }
    ).count;
    assert.equal(declinedMovements, 0);

    // 7. Approved payment simulation with coupon creates order, decrements stock, and logs negative InventoryMovement
    const checkoutRes = await fetch(`${srv.baseUrl}/api/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: customerJar.header(),
        'X-CSRF-Token': customerCsrf,
      },
      body: JSON.stringify({
        customerEmail: 'julian.vance@example.com',
        customerName: 'Julian Vance',
        shippingAddress: {
          recipientName: 'Julian Vance',
          line1: '100 Greene St',
          city: 'New York',
          postalCode: '10012',
          country: 'United States',
        },
        shippingMethod: 'standard',
        couponCode: 'NOVA15',
        simulatedOutcome: 'approved',
      }),
    });
    assert.equal(checkoutRes.status, 201);
    const checkoutData = (await checkoutRes.json()) as {
      order: { id: number; order_number: string; discount_cents: number; payment_status: string; status: string };
      payment: { mode: string; outcome: string };
    };
    assert.equal(checkoutData.order.payment_status, 'paid');
    assert.equal(checkoutData.order.status, 'processing');
    assert.ok(checkoutData.order.discount_cents > 0);
    assert.equal(checkoutData.payment.mode, 'TEST_MODE');

    // Verify stock was decremented in DB and negative InventoryMovement recorded
    const afterStock = (
      srv.db
        .prepare('SELECT stock_quantity FROM product_variants WHERE id = ?')
        .get(targetVariant.id) as { stock_quantity: number }
    ).stock_quantity;
    assert.equal(afterStock, initialStock - 1);
    const placedMov = srv.db
      .prepare('SELECT delta, reason FROM inventory_movements WHERE variant_id = ? AND reference_id = ?')
      .get(targetVariant.id, checkoutData.order.order_number) as { delta: number; reason: string };
    assert.equal(placedMov.delta, -1);
    assert.equal(placedMov.reason, 'order_placed');

    // 8. Cancel order and verify stock is restored + positive InventoryMovement recorded
    const cancelRes = await fetch(
      `${srv.baseUrl}/api/orders/${checkoutData.order.order_number}/cancel`,
      {
        method: 'POST',
        headers: {
          Cookie: customerJar.header(),
          'X-CSRF-Token': customerCsrf,
        },
      },
    );
    assert.equal(cancelRes.status, 200);
    const restoredStock = (
      srv.db
        .prepare('SELECT stock_quantity FROM product_variants WHERE id = ?')
        .get(targetVariant.id) as { stock_quantity: number }
    ).stock_quantity;
    assert.equal(restoredStock, initialStock);
    const cancelMov = srv.db
      .prepare(
        "SELECT delta, reason FROM inventory_movements WHERE variant_id = ? AND reason = 'order_cancelled'",
      )
      .get(targetVariant.id) as { delta: number; reason: string };
    assert.equal(cancelMov.delta, 1);

    // 8b. Pending checkout cancelled by Admin must also restore stock and record admin_order_cancelled
    await fetch(`${srv.baseUrl}/api/cart/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: customerJar.header(),
        'X-CSRF-Token': customerCsrf,
      },
      body: JSON.stringify({ variantId: targetVariant.id, quantity: 1 }),
    });
    const pendingRes = await fetch(`${srv.baseUrl}/api/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: customerJar.header(),
        'X-CSRF-Token': customerCsrf,
      },
      body: JSON.stringify({
        customerEmail: 'julian.vance@example.com',
        customerName: 'Julian Vance',
        shippingAddress: {
          recipientName: 'Julian Vance',
          line1: '100 Greene St',
          city: 'New York',
          postalCode: '10012',
          country: 'United States',
        },
        shippingMethod: 'standard',
        simulatedOutcome: 'pending',
      }),
    });
    assert.equal(pendingRes.status, 201);
    const pendingOrder = (await pendingRes.json()) as {
      order: { id: number; order_number: string };
    };

    // 9. Bootstrap admin once, verify second bootstrap is locked, and test admin stock adjustment
    const bootRes = await fetch(`${srv.baseUrl}/api/auth/admin-bootstrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({
        email: 'director@nova-atelier.com',
        fullName: 'Atelier Director',
        password: 'AdminPassword123!',
      }),
    });
    assert.equal(bootRes.status, 201);
    adminJar.capture(bootRes);
    const bootData = (await bootRes.json()) as { csrfToken: string };

    const secondBootRes = await fetch(`${srv.baseUrl}/api/auth/admin-bootstrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({
        email: 'attacker@example.com',
        fullName: 'Attacker',
        password: 'Password123!',
      }),
    });
    assert.equal(secondBootRes.status, 409);

    const overviewRes = await fetch(`${srv.baseUrl}/api/admin/overview`, {
      headers: { Cookie: adminJar.header() },
    });
    assert.equal(overviewRes.status, 200);
    const overview = (await overviewRes.json()) as {
      liveStats: { order_count: number };
      sampleStats: { order_count: number };
    };
    assert.equal(overview.liveStats.order_count, 2);
    assert.equal(overview.sampleStats.order_count, 2);

    // Admin cancels pending order -> restores stock and logs admin_order_cancelled
    const adminCancelRes = await fetch(
      `${srv.baseUrl}/api/admin/orders/${pendingOrder.order.id}/status`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminJar.header(),
          'X-CSRF-Token': bootData.csrfToken,
        },
        body: JSON.stringify({ status: 'cancelled' }),
      },
    );
    assert.equal(adminCancelRes.status, 200);
    const afterAdminCancelStock = (
      srv.db
        .prepare('SELECT stock_quantity FROM product_variants WHERE id = ?')
        .get(targetVariant.id) as { stock_quantity: number }
    ).stock_quantity;
    assert.equal(afterAdminCancelStock, initialStock);
    const adminCancelMov = srv.db
      .prepare(
        "SELECT delta FROM inventory_movements WHERE variant_id = ? AND reason = 'admin_order_cancelled' AND reference_id = ?",
      )
      .get(targetVariant.id, pendingOrder.order.order_number) as { delta: number };
    assert.equal(adminCancelMov.delta, 1);

    // 10. Product Image URL & Validated Raster Upload Persistence
    const badSvgUpload = await fetch(`${srv.baseUrl}/api/admin/uploads/image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': bootData.csrfToken,
      },
      body: JSON.stringify({
        filename: 'evil.svg',
        mimeType: 'image/svg+xml',
        dataBase64: Buffer.from('<svg></svg>').toString('base64'),
      }),
    });
    assert.equal(badSvgUpload.status, 400);

    const png1x1 = Buffer.from(
      '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63f8cfc000000301010018dd8d5b0000000049454e44ae426082',
      'hex',
    ).toString('base64');
    const goodUpload = await fetch(`${srv.baseUrl}/api/admin/uploads/image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': bootData.csrfToken,
      },
      body: JSON.stringify({
        filename: 'lookbook.png',
        mimeType: 'image/png',
        dataBase64: png1x1,
      }),
    });
    assert.equal(goodUpload.status, 201);
    const uploadJson = (await goodUpload.json()) as { imageUrl: string };
    assert.ok(uploadJson.imageUrl.startsWith('data:image/png;base64,'));

    const badUrlImg = await fetch(
      `${srv.baseUrl}/api/admin/products/${detailData.product.id}/images`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminJar.header(),
          'X-CSRF-Token': bootData.csrfToken,
        },
        body: JSON.stringify({ imageUrl: 'javascript:alert(1)' }),
      },
    );
    assert.equal(badUrlImg.status, 400);

    const httpsImgRes = await fetch(
      `${srv.baseUrl}/api/admin/products/${detailData.product.id}/images`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminJar.header(),
          'X-CSRF-Token': bootData.csrfToken,
        },
        body: JSON.stringify({
          imageUrl: 'https://cdn.nova-atelier.example/lookbook/coat-back.jpg',
          altText: 'Back detail',
          colorName: 'Camel',
          isPrimary: false,
        }),
      },
    );
    assert.equal(httpsImgRes.status, 201);
    const httpsImgData = (await httpsImgRes.json()) as { image: { id: number } };

    const promoteRes = await fetch(
      `${srv.baseUrl}/api/admin/images/${httpsImgData.image.id}/primary`,
      {
        method: 'PATCH',
        headers: {
          Cookie: adminJar.header(),
          'X-CSRF-Token': bootData.csrfToken,
        },
      },
    );
    assert.equal(promoteRes.status, 200);

    const delImgRes = await fetch(
      `${srv.baseUrl}/api/admin/images/${httpsImgData.image.id}`,
      {
        method: 'DELETE',
        headers: {
          Cookie: adminJar.header(),
          'X-CSRF-Token': bootData.csrfToken,
        },
      },
    );
    assert.equal(delImgRes.status, 200);

    const stockAdjRes = await fetch(
      `${srv.baseUrl}/api/admin/variants/${targetVariant.id}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminJar.header(),
          'X-CSRF-Token': bootData.csrfToken,
        },
        body: JSON.stringify({ stockQuantity: 25, reason: 'atelier_restock' }),
      },
    );
    assert.equal(stockAdjRes.status, 200);

    const auditRes = await fetch(`${srv.baseUrl}/api/admin/audit-logs`, {
      headers: { Cookie: adminJar.header() },
    });
    assert.equal(auditRes.status, 200);
    const auditData = (await auditRes.json()) as {
      logs: Array<{ action: string }>;
    };
    assert.ok(auditData.logs.some((l) => l.action === 'update_variant_inventory'));
  } finally {
    await srv.close();
  }
});
