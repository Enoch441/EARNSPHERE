import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db } from './db.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  if (!stored || !stored.includes(':')) return false;
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export interface SessionPayload {
  uid: string;
  role: 'member' | 'business' | 'admin' | 'owner';
  exp: number;
}

export const SESSION_COOKIE_NAME = 'es_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days sliding session

function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function createPersistentSession(
  uid: string,
  role: SessionPayload['role'],
  ttlSeconds = SESSION_TTL_SECONDS
): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();

  db.prepare(`
    INSERT INTO user_sessions (id, token_hash, user_id, role, expires_at, revoked, created_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?, 0, ?, ?)
  `).run(generateId('ses'), tokenHash, uid, role, expiresAt, now.toISOString(), now.toISOString());

  return rawToken;
}

export function revokeSessionToken(rawToken: string | null | undefined): void {
  if (!rawToken) return;
  const tokenHash = hashSessionToken(rawToken);
  db.prepare(`UPDATE user_sessions SET revoked = 1 WHERE token_hash = ?`).run(tokenHash);
}

export function signSessionToken(uid: string, role: SessionPayload['role'], ttlSeconds = SESSION_TTL_SECONDS): string {
  return createPersistentSession(uid, role, ttlSeconds);
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token) return null;

  // 1. Check DB-backed persistent session first (survives server restarts cleanly)
  if (!token.includes('.')) {
    const tokenHash = hashSessionToken(token);
    const row = db
      .prepare(
        `
        SELECT id, user_id, role, expires_at, revoked
        FROM user_sessions
        WHERE token_hash = ?
      `
      )
      .get(tokenHash) as
      | { id: string; user_id: string; role: SessionPayload['role']; expires_at: string; revoked: number }
      | undefined;

    if (!row || row.revoked) return null;
    const expMs = new Date(row.expires_at).getTime();
    if (!Number.isFinite(expMs) || expMs < Date.now()) return null;

    // Sliding renewal if less than 20 days remaining
    const twentyDaysMs = 20 * 24 * 60 * 60 * 1000;
    if (expMs - Date.now() < twentyDaysMs) {
      const nextExp = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
      db.prepare(`UPDATE user_sessions SET expires_at = ?, last_seen_at = ? WHERE id = ?`).run(
        nextExp,
        new Date().toISOString(),
        row.id
      );
    }

    return {
      uid: row.user_id,
      role: row.role,
      exp: Math.floor(expMs / 1000),
    };
  }

  // 2. Fallback HMAC verification
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.uid || !parsed.role || !parsed.exp) return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseSessionCookie(req: Request): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = pair.slice(0, eqIdx).trim();
    if (key === SESSION_COOKIE_NAME) {
      const val = pair.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return null;
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || proto === 'https';
}

export function setSessionCookie(req: Request, res: Response, rawToken: string, maxAgeSeconds = SESSION_TTL_SECONDS): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function passesCsrfCheck(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;

  // Custom header from SPA fetch passes CORS preflight / CSRF protection
  if (req.headers['x-requested-with']) return true;

  // Otherwise enforce Origin host === X-Forwarded-Host / Host
  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!origin || !host) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export function generateReference(prefix: string): string {
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  const ts = Date.now().toString(36).toUpperCase();
  return `${prefix}-${ts}-${rand}`;
}

export function sanitizeText(value: unknown, maxLen = 2000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

export function isSafeHttpUrl(url: string): boolean {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface AuthedRequest extends Request {
  authUser?: {
    id: string;
    email: string;
    role: 'member' | 'business' | 'admin' | 'owner';
    adminPermissions: string[];
    emailVerified: boolean;
    status: string;
  };
}

export function resolveRequestAuthUser(req: Request): {
  authUser: AuthedRequest['authUser'] | null;
  error?: { status: number; message: string };
} {
  const header = req.headers.authorization;
  let token: string | null = null;
  let usedCookie = false;

  if (header && header.startsWith('Bearer ')) {
    token = header.slice('Bearer '.length).trim();
  } else {
    token = parseSessionCookie(req);
    usedCookie = Boolean(token);
  }

  if (!token) {
    return { authUser: null, error: { status: 401, message: 'Authentication required' } };
  }

  if (usedCookie && !passesCsrfCheck(req)) {
    return { authUser: null, error: { status: 403, message: 'Cross-site request validation failed' } };
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    return { authUser: null, error: { status: 401, message: 'Session expired or invalid' } };
  }

  const user = db.prepare(`
    SELECT u.id, u.email, u.email_verified, u.status, r.role, r.admin_permissions_json
    FROM users u
    JOIN user_roles r ON r.user_id = u.id
    WHERE u.id = ?
  `).get(payload.uid) as Record<string, any> | undefined;

  if (!user) {
    return { authUser: null, error: { status: 401, message: 'Account not found' } };
  }
  if (user.status === 'suspended') {
    return { authUser: null, error: { status: 403, message: 'Account is currently suspended. Contact support.' } };
  }

  return {
    authUser: {
      id: String(user.id),
      email: String(user.email),
      role: user.role as 'member' | 'business' | 'admin' | 'owner',
      adminPermissions: JSON.parse(String(user.admin_permissions_json || '[]')),
      emailVerified: Boolean(user.email_verified),
      status: String(user.status),
    },
  };
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const resolved = resolveRequestAuthUser(req);
  if (!resolved.authUser) {
    res.status(resolved.error?.status || 401).json({ error: resolved.error?.message || 'Authentication required' });
    return;
  }
  req.authUser = resolved.authUser;
  next();
}

export function requireRoles(...allowed: Array<'member' | 'business' | 'admin' | 'owner'>) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!allowed.includes(req.authUser.role)) {
      res.status(403).json({ error: 'Insufficient permissions for this action' });
      return;
    }
    next();
  };
}

const rateBuckets = new Map<string, number[]>();

export function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${req.ip || 'unknown'}:${req.path}`;
    const now = Date.now();
    const history = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (history.length >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    history.push(now);
    rateBuckets.set(key, history);
    next();
  };
}

export function logAudit(
  actorUserId: string,
  actorRole: string,
  action: string,
  targetType: string,
  targetId: string,
  details: Record<string, unknown>,
  ipAddress = ''
): void {
  db.prepare(`
    INSERT INTO admin_audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    generateId('aud'),
    actorUserId,
    actorRole,
    action,
    targetType,
    targetId,
    JSON.stringify(details),
    ipAddress,
    new Date().toISOString()
  );
}
