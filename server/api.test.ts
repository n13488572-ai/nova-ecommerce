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

  public get(name: string): string | undefined {
    return this.cookies.get(name);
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
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
        fullName: 'Julian Vance',
      }),
    });
    assert.equal(regRes.status, 201);
    customerJar.capture(regRes);
    const regData = (await regRes.json()) as {
      user: { role: string; emailVerified: boolean };
      csrfToken: string;
    };
    assert.equal(regData.user.role, 'customer');
    assert.equal(regData.user.emailVerified, false);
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

test('NOVA Auth Overhaul: registration rules, verification, rate limit, session regeneration, reset password, change password, and RBAC', async () => {
  const srv = await startTestServer();
  try {
    // 1. Registration rejects weak password, mismatched confirm, missing terms
    const weakReg = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({
        email: 'weak@example.com',
        password: 'weak',
        confirmPassword: 'weak',
        acceptTerms: true,
        fullName: 'Weak User',
      }),
    });
    assert.equal(weakReg.status, 400);

    const noTermsReg = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({
        email: 'noterms@example.com',
        password: 'ValidPassword123',
        confirmPassword: 'ValidPassword123',
        acceptTerms: false,
        fullName: 'No Terms',
      }),
    });
    assert.equal(noTermsReg.status, 400);

    // 2. Valid registration -> 201 + email verification token issued
    const jar1 = new CookieJar();
    const validReg = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({
        email: 'elena.rostova@example.com',
        password: 'ValidPassword123',
        confirmPassword: 'ValidPassword123',
        acceptTerms: true,
        fullName: 'Elena Rostova',
      }),
    });
    assert.equal(validReg.status, 201);
    jar1.capture(validReg);
    const validRegBody = (await validReg.json()) as {
      csrfToken: string;
      devVerificationUrl?: string;
      user: { emailVerified: boolean };
    };
    assert.equal(validRegBody.user.emailVerified, false);
    assert.ok(validRegBody.devVerificationUrl?.includes('/verify-email?token='));
    const verifToken = new URLSearchParams(
      validRegBody.devVerificationUrl!.split('?')[1],
    ).get('token')!;

    // Duplicate email -> 409 Conflict
    const dupReg = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({
        email: 'ELENA.ROSTOVA@example.com',
        password: 'ValidPassword123',
        confirmPassword: 'ValidPassword123',
        acceptTerms: true,
        fullName: 'Elena Duplicate',
      }),
    });
    assert.equal(dupReg.status, 409);

    // Verify email once -> 200; reuse same token -> 400
    const verifyOk = await fetch(`${srv.baseUrl}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({ token: verifToken }),
    });
    assert.equal(verifyOk.status, 200);

    const verifyReuse = await fetch(`${srv.baseUrl}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({ token: verifToken }),
    });
    assert.equal(verifyReuse.status, 400);

    const meAfterVerify = await fetch(`${srv.baseUrl}/api/auth/me`, {
      headers: { Cookie: jar1.header() },
    });
    assert.equal(((await meAfterVerify.json()) as { user: { emailVerified: boolean } }).user.emailVerified, true);

    // 3. Session regeneration on re-login & rememberMe expiry
    const oldSessionHeader = jar1.header();
    const relogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'fetch',
        Cookie: oldSessionHeader,
        'X-CSRF-Token': validRegBody.csrfToken,
      },
      body: JSON.stringify({
        email: 'elena.rostova@example.com',
        password: 'ValidPassword123',
        rememberMe: true,
      }),
    });
    assert.equal(relogin.status, 200);
    const jar2 = new CookieJar();
    jar2.capture(relogin);
    const reloginData = (await relogin.json()) as { csrfToken: string };
    assert.ok(reloginData.csrfToken);
    assert.notEqual(jar1.get('nova_session'), jar2.get('nova_session'));

    // Old session token must be invalidated
    const oldMe = await fetch(`${srv.baseUrl}/api/auth/me`, {
      headers: { Cookie: oldSessionHeader },
    });
    assert.equal(((await oldMe.json()) as { user: unknown }).user, null);

    // Verify remember_me = 1 in sessions table
    const sessRow = srv.db
      .prepare('SELECT remember_me FROM sessions ORDER BY id DESC LIMIT 1')
      .get() as { remember_me: number };
    assert.equal(sessRow.remember_me, 1);

    // 4. Forgot password invalidates prior unused token + validates + single-use reset + clears all sessions
    const forgot1 = await fetch(`${srv.baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({ email: 'elena.rostova@example.com' }),
    });
    assert.equal(forgot1.status, 200);
    const token1 = new URLSearchParams(
      ((await forgot1.json()) as { devResetUrl: string }).devResetUrl.split('?')[1],
    ).get('token')!;

    const forgot2 = await fetch(`${srv.baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({ email: 'elena.rostova@example.com' }),
    });
    assert.equal(forgot2.status, 200);
    const token2 = new URLSearchParams(
      ((await forgot2.json()) as { devResetUrl: string }).devResetUrl.split('?')[1],
    ).get('token')!;

    // First token must now be invalid
    const checkOldReset = await fetch(
      `${srv.baseUrl}/api/auth/reset-password/validate?token=${encodeURIComponent(token1)}`,
    );
    assert.equal(checkOldReset.status, 200);
    assert.equal(
      ((await checkOldReset.json()) as { valid: boolean }).valid,
      false,
    );

    const checkNewReset = await fetch(
      `${srv.baseUrl}/api/auth/reset-password/validate?token=${encodeURIComponent(token2)}`,
    );
    assert.equal(checkNewReset.status, 200);
    assert.equal(
      ((await checkNewReset.json()) as { valid: boolean }).valid,
      true,
    );

    // Execute reset with confirmPassword
    const resetRes = await fetch(`${srv.baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({
        token: token2,
        newPassword: 'ResetPassword456',
        confirmPassword: 'ResetPassword456',
      }),
    });
    assert.equal(resetRes.status, 200);

    // Reuse reset token fails
    const resetReuse = await fetch(`${srv.baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({
        token: token2,
        newPassword: 'AnotherPassword789',
        confirmPassword: 'AnotherPassword789',
      }),
    });
    assert.equal(resetReuse.status, 400);

    // Previous session jar2 must be invalidated after password reset
    const meAfterReset = await fetch(`${srv.baseUrl}/api/auth/me`, {
      headers: { Cookie: jar2.header() },
    });
    assert.equal(((await meAfterReset.json()) as { user: unknown }).user, null);

    // 5. Login with new password, change password, logout-all
    const jar3 = new CookieJar();
    const loginNew = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({
        email: 'elena.rostova@example.com',
        password: 'ResetPassword456',
      }),
    });
    assert.equal(loginNew.status, 200);
    jar3.capture(loginNew);
    const loginNewBody = (await loginNew.json()) as { csrfToken: string };

    const changePw = await fetch(`${srv.baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: jar3.header(),
        'X-CSRF-Token': loginNewBody.csrfToken,
      },
      body: JSON.stringify({
        currentPassword: 'ResetPassword456',
        newPassword: 'FinalPassword789',
        confirmPassword: 'FinalPassword789',
      }),
    });
    assert.equal(changePw.status, 200);
    const jar4 = new CookieJar();
    jar4.capture(changePw);
    const changePwBody = (await changePw.json()) as { csrfToken: string };

    const logoutAll = await fetch(`${srv.baseUrl}/api/auth/logout-all`, {
      method: 'POST',
      headers: {
        Cookie: jar4.header(),
        'X-CSRF-Token': changePwBody.csrfToken,
      },
    });
    assert.equal(logoutAll.status, 200);

    // 6. Rate limiting on failed logins -> 429 + Retry-After
    for (let i = 0; i < 5; i += 1) {
      const badLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
        body: JSON.stringify({
          email: 'rate.target@example.com',
          password: 'WrongPassword123',
        }),
      });
      assert.equal(badLogin.status, 401);
    }
    const throttled = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({
        email: 'rate.target@example.com',
        password: 'WrongPassword123',
      }),
    });
    assert.equal(throttled.status, 429);
    assert.ok(throttled.headers.get('Retry-After'));

    // 7. RBAC: Admin vs Staff permissions
    const adminJar = new CookieJar();
    const boot = await fetch(`${srv.baseUrl}/api/auth/admin-bootstrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({
        email: 'chief@nova-atelier.com',
        fullName: 'Chief Admin',
        password: 'AdminPassword123!',
      }),
    });
    assert.equal(boot.status, 201);
    adminJar.capture(boot);
    const adminCsrf = ((await boot.json()) as { csrfToken: string }).csrfToken;

    const createStaff = await fetch(`${srv.baseUrl}/api/admin/staff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminJar.header(),
        'X-CSRF-Token': adminCsrf,
      },
      body: JSON.stringify({
        email: 'staff@nova-atelier.com',
        fullName: 'Atelier Staff',
        password: 'StaffPassword123!',
        role: 'staff',
      }),
    });
    assert.equal(createStaff.status, 201);

    const staffJar = new CookieJar();
    const staffLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({
        email: 'staff@nova-atelier.com',
        password: 'StaffPassword123!',
      }),
    });
    assert.equal(staffLogin.status, 200);
    staffJar.capture(staffLogin);
    const staffCsrf = ((await staffLogin.json()) as { csrfToken: string }).csrfToken;

    // Staff allowed on overview
    assert.equal(
      (await fetch(`${srv.baseUrl}/api/admin/overview`, { headers: { Cookie: staffJar.header() } })).status,
      200,
    );
    // Staff blocked on audit-logs & staff provisioning (admin-only)
    assert.equal(
      (await fetch(`${srv.baseUrl}/api/admin/audit-logs`, { headers: { Cookie: staffJar.header() } })).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${srv.baseUrl}/api/admin/staff`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: staffJar.header(),
            'X-CSRF-Token': staffCsrf,
          },
          body: JSON.stringify({
            email: 'unauth-staff@example.com',
            fullName: 'Blocked',
            password: 'StaffPassword123!',
            role: 'staff',
          }),
        })
      ).status,
      403,
    );
  } finally {
    await srv.close();
  }
});
