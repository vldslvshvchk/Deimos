import type { NextFunction, Request, Response } from 'express';
import { getAdminUser, getDb, getSettings } from '../db/index.js';
import { randomToken } from '../crypto.js';
import { env } from '../env.js';

export const SESSION_COOKIE = 'deimos_session';

export function getSessionTtlMs(): number {
  const minutes = getSettings().sessionTimeoutMinutes;
  return Math.max(5, Math.min(minutes, 43200)) * 60 * 1000;
}

export interface SessionInfo {
  token: string;
  adminId: number;
  totpVerified: boolean;
  expiresAt: string;
}

const loginAttempts = new Map<string, { count: number; resetAt: number }>();

export function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= 8) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
  } else {
    entry.count += 1;
  }
}

export function clearFailedLogins(ip: string): void {
  loginAttempts.delete(ip);
}

export function createSession(
  adminId: number,
  totpVerified: boolean,
  req: Request,
): SessionInfo {
  const token = randomToken(32);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + getSessionTtlMs()).toISOString();
  getDb()
    .prepare(
      `INSERT INTO sessions (token, admin_id, totp_verified, created_at, expires_at, ip, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      token,
      adminId,
      totpVerified ? 1 : 0,
      now.toISOString(),
      expiresAt,
      req.ip || '',
      String(req.headers['user-agent'] || '').slice(0, 300),
    );
  return { token, adminId, totpVerified, expiresAt };
}

export function getSession(token: string | undefined): SessionInfo | null {
  if (!token) return null;
  const row = getDb()
    .prepare('SELECT token, admin_id, totp_verified, expires_at FROM sessions WHERE token = ?')
    .get(token) as
    | { token: string; admin_id: number; totp_verified: number; expires_at: string }
    | undefined;
  if (!row) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    deleteSession(token);
    return null;
  }
  return {
    token: row.token,
    adminId: row.admin_id,
    totpVerified: row.totp_verified === 1,
    expiresAt: row.expires_at,
  };
}

export function markSessionTotpVerified(token: string): void {
  getDb().prepare('UPDATE sessions SET totp_verified = 1 WHERE token = ?').run(token);
}

export function deleteSession(token: string): void {
  getDb().prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function deleteAllSessions(exceptToken?: string): void {
  if (exceptToken) {
    getDb().prepare('DELETE FROM sessions WHERE token != ?').run(exceptToken);
  } else {
    getDb().prepare('DELETE FROM sessions').run();
  }
}

export function purgeExpiredSessions(): void {
  const now = new Date().toISOString();
  getDb().prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  getDb().prepare('DELETE FROM install_tokens WHERE expires_at <= ?').run(now);
}

export function shouldUseSecureCookie(req: Request): boolean {
  if (env.cookieSecure === 'true') return true;
  if (env.cookieSecure === 'false') return false;
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

export function capExistingSessionsExpiry(): void {
  const maxExpiresAt = new Date(Date.now() + getSessionTtlMs()).toISOString();
  getDb()
    .prepare('UPDATE sessions SET expires_at = ? WHERE expires_at > ?')
    .run(maxExpiresAt, maxExpiresAt);
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: shouldUseSecureCookie(req),
    maxAge: getSessionTtlMs(),
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const admin = getAdminUser();
  if (!admin) {
    res.status(409).json({ error: 'Setup required' });
    return;
  }
  const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
  const session = getSession(token);
  if (!session) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (admin.totpEnabled && !session.totpVerified) {
    res.status(403).json({ error: '2FA verification required' });
    return;
  }
  (req as Request & { session?: SessionInfo }).session = session;
  next();
}
