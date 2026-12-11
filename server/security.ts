import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';

export type UserRole = 'customer' | 'staff' | 'admin';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  phone: string;
  role: UserRole;
  isActive: boolean;
  emailVerified: boolean;
}

export interface AuthedRequest extends Request {
  authUser?: AuthUser | null;
  csrfToken?: string | null;
  sessionTokenHash?: string | null;
}

export const SESSION_COOKIE_NAME = 'nova_session';
export const GUEST_CART_COOKIE_NAME = 'nova_guest_cart';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, originalHex] = parts;
  try {
    const candidate = crypto.scryptSync(password, salt, 64);
    const original = Buffer.from(originalHex, 'hex');
    if (candidate.length !== original.length) {
      return false;
    }
    return crypto.timingSafeEqual(candidate, original);
  } catch {
    return false;
  }
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function generateUrlToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function constantTimeEquals(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function isSecureContext(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return proto.includes('https');
}

export function appendSetCookie(
  res: Response,
  name: string,
  value: string,
  req: Request,
  maxAgeSeconds: number,
): void {
  const secure = isSecureContext(req);
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure', 'Partitioned');
  }
  const existing = res.getHeader('Set-Cookie');
  const next = parts.join('; ');
  if (!existing) {
    res.setHeader('Set-Cookie', [next]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, next]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), next]);
  }
}

export function clearCookie(res: Response, name: string, req: Request): void {
  appendSetCookie(res, name, '', req, 0);
}

const LOGIN_WINDOW_SECONDS = 300;
const LOGIN_MAX_ATTEMPTS = 5;

export function checkRateLimit(
  db: DatabaseSync,
  bucketKey: string,
  maxAttempts = LOGIN_MAX_ATTEMPTS,
  windowSeconds = LOGIN_WINDOW_SECONDS,
): { allowed: boolean; retryAfterSeconds: number } {
  const nowMs = Date.now();
  const row = db
    .prepare(
      `SELECT attempt_count, window_started_at, locked_until
       FROM auth_rate_limits WHERE bucket_key = ?`,
    )
    .get(bucketKey) as
    | {
        attempt_count: number;
        window_started_at: string;
        locked_until: string | null;
      }
    | undefined;

  if (!row) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (row.locked_until) {
    const lockedUntilMs = new Date(row.locked_until).getTime();
    if (lockedUntilMs > nowMs) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000)),
      };
    }
  }

  const windowStartMs = new Date(row.window_started_at).getTime();
  if (nowMs - windowStartMs >= windowSeconds * 1000) {
    db.prepare(
      `UPDATE auth_rate_limits
       SET attempt_count = 0, window_started_at = ?, locked_until = NULL, updated_at = datetime('now')
       WHERE bucket_key = ?`,
    ).run(new Date(nowMs).toISOString(), bucketKey);
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (row.attempt_count >= maxAttempts) {
    const lockedMs = windowStartMs + windowSeconds * 1000;
    db.prepare(
      `UPDATE auth_rate_limits
       SET locked_until = ?, updated_at = datetime('now')
       WHERE bucket_key = ?`,
    ).run(new Date(lockedMs).toISOString(), bucketKey);
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((lockedMs - nowMs) / 1000)),
    };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordRateLimitHit(
  db: DatabaseSync,
  bucketKey: string,
  maxAttempts = LOGIN_MAX_ATTEMPTS,
  windowSeconds = LOGIN_WINDOW_SECONDS,
): void {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const row = db
    .prepare(
      `SELECT attempt_count, window_started_at
       FROM auth_rate_limits WHERE bucket_key = ?`,
    )
    .get(bucketKey) as { attempt_count: number; window_started_at: string } | undefined;

  if (!row) {
    const locked =
      1 >= maxAttempts ? new Date(nowMs + windowSeconds * 1000).toISOString() : null;
    db.prepare(
      `INSERT INTO auth_rate_limits (bucket_key, attempt_count, window_started_at, locked_until)
       VALUES (?, 1, ?, ?)`,
    ).run(bucketKey, nowIso, locked);
    return;
  }

  const windowStartMs = new Date(row.window_started_at).getTime();
  if (nowMs - windowStartMs >= windowSeconds * 1000) {
    const locked =
      1 >= maxAttempts ? new Date(nowMs + windowSeconds * 1000).toISOString() : null;
    db.prepare(
      `UPDATE auth_rate_limits
       SET attempt_count = 1, window_started_at = ?, locked_until = ?, updated_at = datetime('now')
       WHERE bucket_key = ?`,
    ).run(nowIso, locked, bucketKey);
    return;
  }

  const nextCount = row.attempt_count + 1;
  const locked =
    nextCount >= maxAttempts
      ? new Date(nowMs + windowSeconds * 1000).toISOString()
      : null;
  db.prepare(
    `UPDATE auth_rate_limits
     SET attempt_count = ?, locked_until = COALESCE(?, locked_until), updated_at = datetime('now')
     WHERE bucket_key = ?`,
  ).run(nextCount, locked, bucketKey);
}

export function clearRateLimit(db: DatabaseSync, bucketKey: string): void {
  db.prepare('DELETE FROM auth_rate_limits WHERE bucket_key = ?').run(bucketKey);
}

export function checkLoginRateLimit(
  db: DatabaseSync,
  key: string,
): { allowed: boolean; retryAfterSeconds: number } {
  return checkRateLimit(db, `login:${key}`, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_SECONDS);
}

export function recordFailedLogin(db: DatabaseSync, key: string): void {
  recordRateLimitHit(db, `login:${key}`, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_SECONDS);
}

export function clearLoginFailures(db: DatabaseSync, key: string): void {
  clearRateLimit(db, `login:${key}`);
}

const ALLOWED_RASTER_MIME_EXTENSIONS: Record<string, string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
};

const MAX_UPLOAD_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

export function hasMatchingRasterMagicBytes(
  buffer: Buffer,
  mimeType: string,
): boolean {
  if (mimeType === 'image/jpeg') {
    return (
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff
    );
  }
  if (mimeType === 'image/png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export function validateAndEncodeImageUpload(
  filename: string,
  mimeType: string,
  dataBase64: string,
): { ok: true; imageUrl: string; mimeType: string; sizeBytes: number } | { ok: false; error: string } {
  const cleanName = filename.trim().toLowerCase();
  const cleanMime = mimeType.trim().toLowerCase();
  if (!cleanName || cleanName.includes('..') || cleanName.includes('/') || cleanName.includes('\\')) {
    return { ok: false, error: 'Invalid image filename.' };
  }
  const allowedExts = ALLOWED_RASTER_MIME_EXTENSIONS[cleanMime];
  if (!allowedExts || !allowedExts.some((ext) => cleanName.endsWith(ext))) {
    return {
      ok: false,
      error: 'Only JPEG, PNG, and WebP images are permitted.',
    };
  }

  let rawBase64 = dataBase64.trim();
  const prefixMatch = rawBase64.match(/^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (prefixMatch) {
    rawBase64 = prefixMatch[1];
  }
  rawBase64 = rawBase64.replace(/\s+/g, '');
  if (!rawBase64 || !/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
    return { ok: false, error: 'Malformed base64 image payload.' };
  }

  const buffer = Buffer.from(rawBase64, 'base64');
  if (buffer.length <= 0 || buffer.length > MAX_UPLOAD_IMAGE_BYTES) {
    return {
      ok: false,
      error: 'Uploaded image must be between 1 byte and 2 MB.',
    };
  }
  if (!hasMatchingRasterMagicBytes(buffer, cleanMime)) {
    return {
      ok: false,
      error: 'File signature does not match declared JPEG, PNG, or WebP format.',
    };
  }

  return {
    ok: true,
    imageUrl: `data:${cleanMime};base64,${buffer.toString('base64')}`,
    mimeType: cleanMime,
    sizeBytes: buffer.length,
  };
}

export function isValidImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/src/assets/')) {
    return !trimmed.includes('..') && /\.(?:jpg|jpeg|png|webp)$/i.test(trimmed);
  }
  const dataMatch = trimmed.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (dataMatch) {
    const mime = dataMatch[1].toLowerCase();
    const buf = Buffer.from(dataMatch[2], 'base64');
    return (
      buf.length > 0 &&
      buf.length <= MAX_UPLOAD_IMAGE_BYTES &&
      hasMatchingRasterMagicBytes(buf, mime)
    );
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return Boolean(parsed.hostname);
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function attachAuthSession(db: DatabaseSync) {
  return (req: AuthedRequest, _res: Response, next: NextFunction) => {
    req.authUser = null;
    req.csrfToken = null;
    req.sessionTokenHash = null;

    const cookies = parseCookies(req.headers.cookie);
    const bearerHeader = req.headers.authorization;
    const rawBearer =
      bearerHeader && bearerHeader.startsWith('Bearer ')
        ? bearerHeader.slice(7).trim()
        : '';
    const rawToken = rawBearer || cookies[SESSION_COOKIE_NAME] || '';

    if (!rawToken) {
      return next();
    }

    const tokenHash = hashToken(rawToken);
    const row = db
      .prepare(
        `SELECT s.user_id, s.csrf_token, s.expires_at, u.email, u.full_name, u.phone, u.role, u.is_active, u.email_verified
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash) as
      | {
          user_id: number;
          csrf_token: string;
          expires_at: string;
          email: string;
          full_name: string;
          phone: string;
          role: UserRole;
          is_active: number;
          email_verified: number;
        }
      | undefined;

    if (!row) {
      return next();
    }

    if (new Date(row.expires_at).getTime() <= Date.now() || row.is_active !== 1) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return next();
    }

    req.authUser = {
      id: row.user_id,
      email: row.email,
      fullName: row.full_name,
      phone: row.phone,
      role: row.role,
      isActive: row.is_active === 1,
      emailVerified: row.email_verified === 1,
    };
    req.csrfToken = row.csrf_token;
    req.sessionTokenHash = tokenHash;
    return next();
  };
}

export function requireCsrfForCookieSessions(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }
  const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));
  if (req.authUser && !hasBearer) {
    const headerToken = String(req.headers['x-csrf-token'] || '');
    if (!headerToken || !req.csrfToken || headerToken !== req.csrfToken) {
      return res.status(403).json({
        error: 'Invalid or missing CSRF token. Please refresh and try again.',
      });
    }
  } else {
    // Even for unauthenticated or guest mutations, require same-origin or X-Requested-With / X-CSRF-Token
    const requestedWith = req.headers['x-requested-with'];
    const csrfHeader = req.headers['x-csrf-token'];
    const origin = req.headers.origin;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    if (!requestedWith && !csrfHeader && origin && host) {
      try {
        const originHost = new URL(String(origin)).host;
        if (originHost !== String(host)) {
          return res.status(403).json({ error: 'Cross-origin request blocked.' });
        }
      } catch {
        return res.status(403).json({ error: 'Invalid request origin.' });
      }
    }
  }
  return next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  return next();
}

export function requireStaffOrAdmin(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
) {
  if (!req.authUser) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (req.authUser.role !== 'staff' && req.authUser.role !== 'admin') {
    return res
      .status(403)
      .json({ error: 'Staff or Administrator privileges required.' });
  }
  return next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (req.authUser.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator privileges required.' });
  }
  return next();
}

export function logAdminActivity(
  db: DatabaseSync,
  actor: AuthUser,
  action: string,
  entityType: string,
  entityId: string | number,
  details: Record<string, unknown>,
  ipAddress: string,
): void {
  db.prepare(
    `INSERT INTO admin_activity_logs
     (actor_user_id, actor_email, action, entity_type, entity_id, details_json, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    actor.id,
    actor.email,
    action,
    entityType,
    String(entityId),
    JSON.stringify(details),
    ipAddress,
  );
}
