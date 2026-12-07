import { Router, type Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  type AuthedRequest,
  GUEST_CART_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  appendSetCookie,
  checkLoginRateLimit,
  clearCookie,
  clearLoginFailures,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  parseCookies,
  recordFailedLogin,
  requireAuth,
  verifyPassword,
} from '../security.ts';

function createSession(
  db: DatabaseSync,
  userId: number,
  req: AuthedRequest,
  res: Response,
): { rawToken: string; csrfToken: string } {
  const rawToken = generateOpaqueToken();
  const tokenHash = hashToken(rawToken);
  const csrfToken = generateOpaqueToken();
  const ttlHours = Math.max(1, Number(process.env.SESSION_TTL_HOURS || 72));
  const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();

  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at)
     VALUES (?, ?, ?, ?)`,
  ).run(tokenHash, userId, csrfToken, expiresAt);

  appendSetCookie(res, SESSION_COOKIE_NAME, rawToken, req, ttlHours * 3600);
  return { rawToken, csrfToken };
}

function mergeGuestCartIntoUser(
  db: DatabaseSync,
  userId: number,
  req: AuthedRequest,
  res: Response,
): void {
  const cookies = parseCookies(req.headers.cookie);
  const guestToken = cookies[GUEST_CART_COOKIE_NAME];
  if (!guestToken) return;

  const guestCart = db
    .prepare('SELECT id FROM carts WHERE guest_token = ?')
    .get(guestToken) as { id: number } | undefined;

  if (!guestCart) return;

  let userCart = db
    .prepare('SELECT id FROM carts WHERE user_id = ?')
    .get(userId) as { id: number } | undefined;

  if (!userCart) {
    db.prepare(
      `UPDATE carts SET user_id = ?, guest_token = NULL, updated_at = datetime('now') WHERE id = ?`,
    ).run(userId, guestCart.id);
    clearCookie(res, GUEST_CART_COOKIE_NAME, req);
    return;
  }

  const guestItems = db
    .prepare('SELECT variant_id, quantity FROM cart_items WHERE cart_id = ?')
    .all(guestCart.id) as Array<{ variant_id: number; quantity: number }>;

  for (const item of guestItems) {
    const existing = db
      .prepare('SELECT id, quantity FROM cart_items WHERE cart_id = ? AND variant_id = ?')
      .get(userCart.id, item.variant_id) as
      | { id: number; quantity: number }
      | undefined;

    const variant = db
      .prepare('SELECT stock_quantity FROM product_variants WHERE id = ?')
      .get(item.variant_id) as { stock_quantity: number } | undefined;

    const maxStock = variant ? Math.max(1, variant.stock_quantity) : item.quantity;
    if (existing) {
      const mergedQty = Math.min(maxStock, 20, existing.quantity + item.quantity);
      db.prepare(
        `UPDATE cart_items SET quantity = ?, updated_at = datetime('now') WHERE id = ?`,
      ).run(mergedQty, existing.id);
    } else {
      const boundedQty = Math.min(maxStock, 20, item.quantity);
      db.prepare(
        `INSERT INTO cart_items (cart_id, variant_id, quantity) VALUES (?, ?, ?)`,
      ).run(userCart.id, item.variant_id, boundedQty);
    }
  }

  db.prepare('DELETE FROM carts WHERE id = ?').run(guestCart.id);
  clearCookie(res, GUEST_CART_COOKIE_NAME, req);
}

export function createAuthRouter(db: DatabaseSync): Router {
  const router = Router();

  // Check whether an admin account has already been claimed or configured
  router.get('/admin-bootstrap-status', (_req, res) => {
    const adminRow = db
      .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1")
      .get() as { count: number };
    const envConfigured = Boolean(
      (process.env.NOVA_ADMIN_EMAIL || '').trim() &&
        (process.env.NOVA_ADMIN_PASSCODE || '').trim(),
    );
    res.json({
      adminExists: adminRow.count > 0 || envConfigured,
    });
  });

  // One-time initial administrator claim route (locks permanently once an admin exists)
  router.post('/admin-bootstrap', (req: AuthedRequest, res) => {
    const existingAdmin = db
      .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1")
      .get() as { count: number };
    const envConfigured = Boolean(
      (process.env.NOVA_ADMIN_EMAIL || '').trim() &&
        (process.env.NOVA_ADMIN_PASSCODE || '').trim(),
    );

    if (existingAdmin.count > 0 || envConfigured) {
      return res.status(409).json({
        error: 'An administrator account is already configured for this store.',
      });
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    const fullName = String(req.body?.fullName || '').trim();
    const password = String(req.body?.password || '');

    if (!email || !email.includes('@') || fullName.length < 2 || password.length < 8) {
      return res.status(400).json({
        error: 'Valid email, full name, and password (at least 8 characters) are required.',
      });
    }

    const existingEmail = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(email) as { id: number } | undefined;
    if (existingEmail) {
      return res.status(409).json({
        error: 'An account with this email already exists.',
      });
    }

    const userId = Number(
      db
        .prepare(
          `INSERT INTO users (email, password_hash, full_name, phone, role, is_active, is_sample_data)
           VALUES (?, ?, ?, '', 'admin', 1, 0)`,
        )
        .run(email, hashPassword(password), fullName).lastInsertRowid,
    );

    const { csrfToken } = createSession(db, userId, req, res);
    res.status(201).json({
      user: { id: userId, email, fullName, phone: '', role: 'admin', isActive: true },
      csrfToken,
    });
  });

  router.get('/me', (req: AuthedRequest, res) => {
    if (!req.authUser) {
      return res.json({ user: null, csrfToken: null });
    }
    return res.json({
      user: req.authUser,
      csrfToken: req.csrfToken,
    });
  });

  router.post('/register', (req: AuthedRequest, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const fullName = String(req.body?.fullName || '').trim();
    const phone = String(req.body?.phone || '').trim();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (fullName.length < 2 || fullName.length > 80) {
      return res.status(400).json({ error: 'Full name must be between 2 and 80 characters.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }

    const existing = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(email) as { id: number } | undefined;
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const userId = Number(
      db
        .prepare(
          `INSERT INTO users (email, password_hash, full_name, phone, role, is_active, is_sample_data)
           VALUES (?, ?, ?, ?, 'customer', 1, 0)`,
        )
        .run(email, hashPassword(password), fullName, phone).lastInsertRowid,
    );

    db.prepare('INSERT INTO wishlists (user_id) VALUES (?)').run(userId);
    mergeGuestCartIntoUser(db, userId, req, res);
    const { csrfToken } = createSession(db, userId, req, res);

    return res.status(201).json({
      user: {
        id: userId,
        email,
        fullName,
        phone,
        role: 'customer',
        isActive: true,
      },
      csrfToken,
    });
  });

  router.post('/login', (req: AuthedRequest, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const rateKey = `${req.ip || 'local'}:${email}`;

    const limit = checkLoginRateLimit(rateKey);
    if (!limit.allowed) {
      return res.status(429).json({
        error: `Too many login attempts. Please wait ${limit.retryAfterSeconds} seconds and try again.`,
      });
    }

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    // Check configured environment admin passcode override if applicable
    const envAdminEmail = (process.env.NOVA_ADMIN_EMAIL || '').trim().toLowerCase();
    const envAdminPasscode = (process.env.NOVA_ADMIN_PASSCODE || '').trim();

    const user = db
      .prepare(
        `SELECT id, email, password_hash, full_name, phone, role, is_active
         FROM users WHERE email = ?`,
      )
      .get(email) as
      | {
          id: number;
          email: string;
          password_hash: string;
          full_name: string;
          phone: string;
          role: 'customer' | 'staff' | 'admin';
          is_active: number;
        }
      | undefined;

    let valid = false;
    if (user && user.is_active === 1) {
      if (envAdminEmail && envAdminPasscode && email === envAdminEmail) {
        valid = password === envAdminPasscode || verifyPassword(password, user.password_hash);
      } else {
        valid = verifyPassword(password, user.password_hash);
      }
    }

    if (!valid || !user) {
      recordFailedLogin(rateKey);
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    clearLoginFailures(rateKey);
    mergeGuestCartIntoUser(db, user.id, req, res);
    const { csrfToken } = createSession(db, user.id, req, res);

    return res.json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        phone: user.phone,
        role: user.role,
        isActive: user.is_active === 1,
      },
      csrfToken,
    });
  });

  router.post('/logout', (req: AuthedRequest, res) => {
    if (req.sessionTokenHash) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(
        req.sessionTokenHash,
      );
    }
    clearCookie(res, SESSION_COOKIE_NAME, req);
    res.json({ ok: true });
  });

  // Password recovery request (generates time-limited reset token cleanly without exposing internals)
  router.post('/forgot-password', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ error: 'Email address is required.' });
    }

    const user = db
      .prepare('SELECT id FROM users WHERE email = ? AND is_active = 1')
      .get(email) as { id: number } | undefined;

    let previewResetToken: string | null = null;
    if (user) {
      const rawToken = generateOpaqueToken().slice(0, 24);
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      db.prepare(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES (?, ?, ?)`,
      ).run(user.id, tokenHash, expiresAt);

      // In local development mode without SMTP, return a preview token flag ONLY in non-production
      if (process.env.NODE_ENV !== 'production') {
        previewResetToken = rawToken;
      }
    }

    res.json({
      message:
        'If an active account matches that email address, a password recovery token has been issued.',
      ...(previewResetToken ? { devResetToken: previewResetToken } : {}),
    });
  });

  router.post('/reset-password', (req, res) => {
    const token = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    if (!token || newPassword.length < 8) {
      return res.status(400).json({
        error: 'A valid reset token and a new password (at least 8 characters) are required.',
      });
    }

    const tokenHash = hashToken(token);
    const resetRow = db
      .prepare(
        `SELECT id, user_id, expires_at, used_at
         FROM password_reset_tokens WHERE token_hash = ?`,
      )
      .get(tokenHash) as
      | { id: number; user_id: number; expires_at: string; used_at: string | null }
      | undefined;

    if (
      !resetRow ||
      resetRow.used_at !== null ||
      new Date(resetRow.expires_at).getTime() <= Date.now()
    ) {
      return res.status(400).json({ error: 'Reset token is invalid or has expired.' });
    }

    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare(
        `UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`,
      ).run(hashPassword(newPassword), resetRow.user_id);
      db.prepare(
        `UPDATE password_reset_tokens SET used_at = datetime('now') WHERE id = ?`,
      ).run(resetRow.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(resetRow.user_id);
      db.exec('COMMIT;');
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    }

    res.json({ message: 'Password updated successfully. Please sign in.' });
  });

  // Profile management
  router.patch('/profile', requireAuth, (req: AuthedRequest, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const phone = String(req.body?.phone || '').trim();
    if (fullName.length < 2 || fullName.length > 80) {
      return res.status(400).json({ error: 'Full name must be between 2 and 80 characters.' });
    }

    db.prepare(
      `UPDATE users SET full_name = ?, phone = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run(fullName, phone, req.authUser!.id);

    res.json({
      user: { ...req.authUser!, fullName, phone },
    });
  });

  // Saved addresses CRUD
  router.get('/addresses', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT id, label, recipient_name, line1, line2, city, state, postal_code, country, phone, is_default
         FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC`,
      )
      .all(req.authUser!.id);
    res.json({ addresses: rows });
  });

  router.post('/addresses', requireAuth, (req: AuthedRequest, res) => {
    const label = String(req.body?.label || 'Address').trim().slice(0, 40);
    const recipientName = String(req.body?.recipientName || '').trim();
    const line1 = String(req.body?.line1 || '').trim();
    const line2 = String(req.body?.line2 || '').trim();
    const city = String(req.body?.city || '').trim();
    const state = String(req.body?.state || '').trim();
    const postalCode = String(req.body?.postalCode || '').trim();
    const country = String(req.body?.country || 'United States').trim();
    const phone = String(req.body?.phone || '').trim();
    const isDefault = Boolean(req.body?.isDefault);

    if (!recipientName || !line1 || !city || !postalCode || !country) {
      return res.status(400).json({
        error: 'Recipient name, street address, city, postal code, and country are required.',
      });
    }

    if (isDefault) {
      db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(
        req.authUser!.id,
      );
    }

    const id = Number(
      db
        .prepare(
          `INSERT INTO addresses (user_id, label, recipient_name, line1, line2, city, state, postal_code, country, phone, is_default)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          req.authUser!.id,
          label,
          recipientName,
          line1,
          line2,
          city,
          state,
          postalCode,
          country,
          phone,
          isDefault ? 1 : 0,
        ).lastInsertRowid,
    );

    const created = db
      .prepare(
        `SELECT id, label, recipient_name, line1, line2, city, state, postal_code, country, phone, is_default
         FROM addresses WHERE id = ?`,
      )
      .get(id);

    res.status(201).json({ address: created });
  });

  router.delete('/addresses/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const result = db
      .prepare('DELETE FROM addresses WHERE id = ? AND user_id = ?')
      .run(id, req.authUser!.id);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Address not found.' });
    }
    res.json({ ok: true });
  });

  return router;
}
