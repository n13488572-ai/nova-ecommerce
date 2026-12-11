import { Router, type Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { sendPasswordResetEmail, sendVerificationEmail } from '../email.ts';
import {
  type AuthedRequest,
  GUEST_CART_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  appendSetCookie,
  checkLoginRateLimit,
  checkRateLimit,
  clearCookie,
  clearLoginFailures,
  constantTimeEquals,
  generateOpaqueToken,
  generateUrlToken,
  hashPassword,
  hashToken,
  parseCookies,
  recordFailedLogin,
  recordRateLimitHit,
  requireAuth,
  verifyPassword,
} from '../security.ts';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validatePasswordComplexity(password: string): string | null {
  if (password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include uppercase, lowercase, and at least one number.';
  }
  return null;
}

function resolveBaseUrl(req: AuthedRequest): string {
  const configured = (process.env.APP_BASE_URL || process.env.APP_URL || '')
    .trim()
    .replace(/\/+$/, '');
  if (configured) return configured;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
    .split(',')[0]
    .trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000');
  return `${proto}://${host}`;
}

function revokeCurrentSession(db: DatabaseSync, req: AuthedRequest): void {
  if (req.sessionTokenHash) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.sessionTokenHash);
  }
}

function createSession(
  db: DatabaseSync,
  userId: number,
  req: AuthedRequest,
  res: Response,
  rememberMe = false,
): { rawToken: string; csrfToken: string } {
  revokeCurrentSession(db, req);
  const rawToken = generateOpaqueToken();
  const tokenHash = hashToken(rawToken);
  const csrfToken = generateOpaqueToken();

  const ttlSeconds = rememberMe
    ? Math.max(1, Number(process.env.REMEMBER_ME_TTL_DAYS || 30)) * 86400
    : Math.max(1, Number(process.env.SESSION_TTL_HOURS || 24)) * 3600;
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, csrf_token, remember_me, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(tokenHash, userId, csrfToken, rememberMe ? 1 : 0, expiresAt);

  appendSetCookie(res, SESSION_COOKIE_NAME, rawToken, req, ttlSeconds);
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

  const userCart = db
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

function issueEmailVerification(
  db: DatabaseSync,
  user: { id: number; email: string; fullName: string },
  req: AuthedRequest,
) {
  db.prepare(
    `UPDATE email_verification_tokens SET used_at = datetime('now')
     WHERE user_id = ? AND used_at IS NULL`,
  ).run(user.id);

  const rawToken = generateUrlToken();
  const ttlHours = Math.max(1, Number(process.env.EMAIL_VERIFICATION_TTL_HOURS || 24));
  const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();
  db.prepare(
    `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
     VALUES (?, ?, ?)`,
  ).run(user.id, hashToken(rawToken), expiresAt);

  const verifyUrl = `${resolveBaseUrl(req)}/verify-email?token=${encodeURIComponent(rawToken)}`;
  const mailResult = sendVerificationEmail(user.email, user.fullName, verifyUrl);
  return { rawToken, mailResult };
}

export function createAuthRouter(db: DatabaseSync): Router {
  const router = Router();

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

    if (!EMAIL_REGEX.test(email) || fullName.length < 2 || fullName.length > 120) {
      return res.status(400).json({
        error: 'Valid email and full name are required.',
      });
    }
    const pwdError = validatePasswordComplexity(password);
    if (pwdError) {
      return res.status(400).json({ error: pwdError });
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
          `INSERT INTO users (email, password_hash, full_name, phone, role, is_active, email_verified, email_verified_at, is_sample_data)
           VALUES (?, ?, ?, '', 'admin', 1, 1, datetime('now'), 0)`,
        )
        .run(email, hashPassword(password), fullName).lastInsertRowid,
    );

    const { csrfToken } = createSession(db, userId, req, res, false);
    res.status(201).json({
      user: {
        id: userId,
        email,
        fullName,
        phone: '',
        role: 'admin',
        isActive: true,
        emailVerified: true,
      },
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
    const rateKey = `register:${req.ip || 'local'}`;
    const limit = checkRateLimit(db, rateKey, 10, 900);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      return res.status(429).json({
        error: `Too many registration attempts. Please try again in ${limit.retryAfterSeconds} seconds.`,
      });
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const confirmPassword = String(req.body?.confirmPassword || '');
    const fullName = String(req.body?.fullName || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const acceptTerms = Boolean(req.body?.acceptTerms);

    if (!email || email.length > 255 || !EMAIL_REGEX.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (fullName.length < 2 || fullName.length > 120) {
      return res.status(400).json({ error: 'Full name must be between 2 and 120 characters.' });
    }
    const pwdError = validatePasswordComplexity(password);
    if (pwdError) {
      return res.status(400).json({ error: pwdError });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }
    if (!acceptTerms) {
      return res.status(400).json({
        error: 'Please accept the Terms of Service and Privacy Policy.',
      });
    }

    recordRateLimitHit(db, rateKey, 10, 900);

    const existing = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(email) as { id: number } | undefined;
    if (existing) {
      return res.status(409).json({
        error: 'An account with this email address already exists.',
      });
    }

    const userId = Number(
      db
        .prepare(
          `INSERT INTO users (email, password_hash, full_name, phone, role, is_active, email_verified, is_sample_data)
           VALUES (?, ?, ?, ?, 'customer', 1, 0, 0)`,
        )
        .run(email, hashPassword(password), fullName, phone).lastInsertRowid,
    );

    db.prepare('INSERT INTO wishlists (user_id) VALUES (?)').run(userId);
    const { rawToken: rawVerifToken, mailResult } = issueEmailVerification(
      db,
      { id: userId, email, fullName },
      req,
    );
    mergeGuestCartIntoUser(db, userId, req, res);
    const { csrfToken } = createSession(db, userId, req, res, false);

    return res.status(201).json({
      user: {
        id: userId,
        email,
        fullName,
        phone,
        role: 'customer',
        isActive: true,
        emailVerified: false,
      },
      csrfToken,
      verificationEmailSent: mailResult.delivered,
      ...(mailResult.previewUrl
        ? {
            devVerificationUrl: mailResult.previewUrl,
            devVerificationToken: rawVerifToken,
          }
        : {}),
    });
  });

  router.post('/login', (req: AuthedRequest, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const rememberMe = Boolean(req.body?.rememberMe);
    const rateKey = `${req.ip || 'local'}:${email}`;

    const limit = checkLoginRateLimit(db, rateKey);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      return res.status(429).json({
        error: `Too many login attempts. Please wait ${limit.retryAfterSeconds} seconds and try again.`,
      });
    }

    if (!email || !EMAIL_REGEX.test(email) || !password) {
      return res.status(400).json({ error: 'Valid email and password are required.' });
    }

    const envAdminEmail = (process.env.NOVA_ADMIN_EMAIL || '').trim().toLowerCase();
    const envAdminPasscode = (process.env.NOVA_ADMIN_PASSCODE || '').trim();

    const user = db
      .prepare(
        `SELECT id, email, password_hash, full_name, phone, role, is_active, email_verified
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
          email_verified: number;
        }
      | undefined;

    let valid = false;
    if (user && user.is_active === 1) {
      if (envAdminEmail && envAdminPasscode && email === envAdminEmail) {
        valid =
          constantTimeEquals(password, envAdminPasscode) ||
          verifyPassword(password, user.password_hash);
      } else {
        valid = verifyPassword(password, user.password_hash);
      }
    }

    if (!valid || !user) {
      recordFailedLogin(db, rateKey);
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    clearLoginFailures(db, rateKey);
    mergeGuestCartIntoUser(db, user.id, req, res);
    const { csrfToken } = createSession(db, user.id, req, res, rememberMe);

    return res.json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        phone: user.phone,
        role: user.role,
        isActive: user.is_active === 1,
        emailVerified: user.email_verified === 1,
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

  router.post('/logout-all', requireAuth, (req: AuthedRequest, res) => {
    const result = req.sessionTokenHash
      ? db
          .prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?')
          .run(req.authUser!.id, req.sessionTokenHash)
      : db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.authUser!.id);
    res.json({ ok: true, revokedCount: Number(result.changes) });
  });

  router.post('/change-password', requireAuth, (req: AuthedRequest, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    const confirmNewPassword = String(
      req.body?.confirmNewPassword || req.body?.confirmPassword || '',
    );

    if (!currentPassword) {
      return res.status(400).json({ error: 'Current password is required.' });
    }
    const pwdError = validatePasswordComplexity(newPassword);
    if (pwdError) {
      return res.status(400).json({ error: pwdError });
    }
    if (newPassword !== confirmNewPassword) {
      return res.status(400).json({ error: 'New passwords do not match.' });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({
        error: 'New password must differ from your current password.',
      });
    }

    const row = db
      .prepare('SELECT email, password_hash FROM users WHERE id = ?')
      .get(req.authUser!.id) as { email: string; password_hash: string } | undefined;
    if (!row) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    const envAdminEmail = (process.env.NOVA_ADMIN_EMAIL || '').trim().toLowerCase();
    const envAdminPasscode = (process.env.NOVA_ADMIN_PASSCODE || '').trim();
    let validCurrent = verifyPassword(currentPassword, row.password_hash);
    if (!validCurrent && envAdminEmail && envAdminPasscode && row.email === envAdminEmail) {
      validCurrent = constantTimeEquals(currentPassword, envAdminPasscode);
    }

    if (!validCurrent) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    db.prepare(
      `UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run(hashPassword(newPassword), req.authUser!.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.authUser!.id);

    const { csrfToken } = createSession(db, req.authUser!.id, req, res, false);
    return res.json({
      ok: true,
      csrfToken,
      message: 'Password updated and other active sessions signed out.',
    });
  });

  router.post('/forgot-password', (req: AuthedRequest, res) => {
    const rateKey = `forgot:${req.ip || 'local'}`;
    const limit = checkRateLimit(db, rateKey, 5, 600);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      return res.status(429).json({
        error: `Too many password reset requests. Please wait ${limit.retryAfterSeconds} seconds and try again.`,
      });
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email || !EMAIL_REGEX.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    recordRateLimitHit(db, rateKey, 5, 600);

    const user = db
      .prepare('SELECT id, email, full_name FROM users WHERE email = ? AND is_active = 1')
      .get(email) as { id: number; email: string; full_name: string } | undefined;

    let previewResetToken: string | null = null;
    let previewResetUrl: string | null = null;
    if (user) {
      db.prepare(
        `UPDATE password_reset_tokens SET used_at = datetime('now')
         WHERE user_id = ? AND used_at IS NULL`,
      ).run(user.id);

      const rawToken = generateUrlToken();
      const tokenHash = hashToken(rawToken);
      const ttlMinutes = Math.max(5, Number(process.env.RESET_TOKEN_TTL_MINUTES || 20));
      const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();
      db.prepare(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES (?, ?, ?)`,
      ).run(user.id, tokenHash, expiresAt);

      const resetUrl = `${resolveBaseUrl(req)}/reset-password?token=${encodeURIComponent(rawToken)}`;
      const mailResult = sendPasswordResetEmail(user.email, user.full_name, resetUrl);
      if (mailResult.previewUrl) {
        previewResetToken = rawToken;
        previewResetUrl = mailResult.previewUrl;
      }
    }

    res.json({
      message:
        'If an active account matches that email address, password reset instructions have been sent.',
      ...(previewResetToken && previewResetUrl
        ? { devResetToken: previewResetToken, devResetUrl: previewResetUrl }
        : {}),
    });
  });

  router.get('/reset-password/validate', (req, res) => {
    const token = String(req.query?.token || '').trim();
    if (!token) {
      return res.json({ valid: false, reason: 'Missing reset token.' });
    }
    const row = db
      .prepare(
        `SELECT expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?`,
      )
      .get(hashToken(token)) as { expires_at: string; used_at: string | null } | undefined;

    if (!row || row.used_at !== null) {
      return res.json({
        valid: false,
        reason: 'This reset link is invalid or has already been used.',
      });
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      return res.json({
        valid: false,
        reason: 'This reset link has expired. Please request a new one.',
      });
    }
    return res.json({ valid: true });
  });

  router.post('/reset-password', (req: AuthedRequest, res) => {
    const token = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    const confirmPassword = String(req.body?.confirmPassword || '');

    if (!token) {
      return res.status(400).json({ error: 'Reset token is required.' });
    }
    const pwdError = validatePasswordComplexity(newPassword);
    if (pwdError) {
      return res.status(400).json({ error: pwdError });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    const tokenHash = hashToken(token);
    const resetRow = db
      .prepare(
        `SELECT prt.id, prt.user_id, prt.expires_at, prt.used_at, u.is_active
         FROM password_reset_tokens prt
         JOIN users u ON u.id = prt.user_id
         WHERE prt.token_hash = ?`,
      )
      .get(tokenHash) as
      | {
          id: number;
          user_id: number;
          expires_at: string;
          used_at: string | null;
          is_active: number;
        }
      | undefined;

    if (!resetRow || resetRow.used_at !== null) {
      return res.status(400).json({
        error: 'Reset link is invalid or has already been used.',
      });
    }
    if (new Date(resetRow.expires_at).getTime() <= Date.now()) {
      return res.status(400).json({ error: 'Reset link has expired.' });
    }
    if (resetRow.is_active !== 1) {
      return res.status(404).json({ error: 'Account not found or inactive.' });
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

    clearCookie(res, SESSION_COOKIE_NAME, req);
    res.json({
      message: 'Password updated successfully. Please sign in with your new password.',
    });
  });

  router.post('/verify-email', (req: AuthedRequest, res) => {
    const token = String(req.body?.token || '').trim();
    if (!token) {
      return res.status(400).json({ error: 'Verification token is required.' });
    }

    const tokenHash = hashToken(token);
    const row = db
      .prepare(
        `SELECT id, user_id, expires_at, used_at
         FROM email_verification_tokens WHERE token_hash = ?`,
      )
      .get(tokenHash) as
      | { id: number; user_id: number; expires_at: string; used_at: string | null }
      | undefined;

    if (!row || row.used_at !== null) {
      return res.status(400).json({
        error: 'Verification link is invalid or has already been used.',
      });
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      return res.status(400).json({
        error: 'Verification link has expired. Please request a new verification email.',
      });
    }

    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare(
        `UPDATE email_verification_tokens SET used_at = datetime('now') WHERE id = ?`,
      ).run(row.id);
      db.prepare(
        `UPDATE users SET email_verified = 1, email_verified_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
      ).run(row.user_id);
      db.exec('COMMIT;');
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    }

    let updatedUser = undefined;
    if (req.authUser && req.authUser.id === row.user_id) {
      updatedUser = { ...req.authUser, emailVerified: true };
    }

    res.json({
      message: 'Email address verified successfully.',
      ...(updatedUser ? { user: updatedUser } : {}),
    });
  });

  router.post('/resend-verification', requireAuth, (req: AuthedRequest, res) => {
    if (req.authUser!.emailVerified) {
      return res.json({
        message: 'Your email address is already verified.',
        alreadyVerified: true,
      });
    }

    const rateKey = `resend-verif:${req.authUser!.id}`;
    const limit = checkRateLimit(db, rateKey, 3, 900);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      return res.status(429).json({
        error: `Please wait ${limit.retryAfterSeconds} seconds before requesting another verification email.`,
      });
    }

    recordRateLimitHit(db, rateKey, 3, 900);
    const { rawToken, mailResult } = issueEmailVerification(
      db,
      {
        id: req.authUser!.id,
        email: req.authUser!.email,
        fullName: req.authUser!.fullName,
      },
      req,
    );

    return res.json({
      message: 'Verification email sent.',
      ...(mailResult.previewUrl
        ? {
            devVerificationUrl: mailResult.previewUrl,
            devVerificationToken: rawToken,
          }
        : {}),
    });
  });

  router.patch('/profile', requireAuth, (req: AuthedRequest, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const phone = String(req.body?.phone || '').trim();
    if (fullName.length < 2 || fullName.length > 120) {
      return res.status(400).json({ error: 'Full name must be between 2 and 120 characters.' });
    }

    db.prepare(
      `UPDATE users SET full_name = ?, phone = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run(fullName, phone, req.authUser!.id);

    res.json({
      user: { ...req.authUser!, fullName, phone },
    });
  });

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
    const label = String(req.body?.label || 'Address').trim().slice(0, 40) || 'Address';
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

  router.patch('/addresses/:id/default', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT id FROM addresses WHERE id = ? AND user_id = ?')
      .get(id, req.authUser!.id);
    if (!existing) {
      return res.status(404).json({ error: 'Address not found.' });
    }
    db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(req.authUser!.id);
    db.prepare('UPDATE addresses SET is_default = 1 WHERE id = ? AND user_id = ?').run(
      id,
      req.authUser!.id,
    );
    res.json({ ok: true });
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
