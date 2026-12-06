import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthSession, UserRole } from '../src/types/chamber';

export type AppRole = UserRole | 'viewer';

const ROLE_RANK: Record<AppRole, number> = {
  viewer: 1,
  operator: 2,
  administrator: 3,
};

let cachedSecret: string | null = null;
function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (!cachedSecret) {
    if (process.env.VERCEL === '1' || process.env.DATABASE_URL) {
      const seed = process.env.DATABASE_URL || process.env.VERCEL_URL || 'uh-vercel-showcase-session';
      cachedSecret = crypto.createHash('sha256').update(`uh-session:${seed}`).digest('hex');
    } else {
      cachedSecret = crypto.randomBytes(32).toString('hex');
    }
  }
  return cachedSecret;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function issueAuthSession(
  username: string,
  displayName: string,
  role: AppRole,
  ttlHours = 12
): AuthSession {
  const expiresAt = new Date(Date.now() + ttlHours * 3600_000).toISOString();
  const payload = base64UrlEncode(
    JSON.stringify({ username, displayName, role, expiresAt, nonce: crypto.randomUUID() })
  );
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', getSessionSecret()).update(payload).digest()
  );
  return {
    token: `${payload}.${sig}`,
    username,
    displayName,
    role,
    expiresAt,
  };
}

export function verifySessionToken(token: string | undefined): Omit<AuthSession, 'token'> | null {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.', 2);
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', getSessionSecret()).update(payload).digest()
  );
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(payload)) as Omit<AuthSession, 'token'>;
    if (!parsed.username || !parsed.role || !parsed.expiresAt) return null;
    if (Date.parse(parsed.expiresAt) <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function authenticateCredentials(
  username: string,
  password: string
): Omit<AuthSession, 'token'> | null {
  const adminUser = process.env.DEMO_ADMIN_USER || 'admin';
  const adminPass = process.env.DEMO_ADMIN_PASS || 'admin123';
  const opUser = process.env.DEMO_OPERATOR_USER || 'operator';
  const opPass = process.env.DEMO_OPERATOR_PASS || 'operator123';

  if (username === adminUser && password === adminPass) {
    return {
      username: adminUser,
      displayName: 'Lead Automation Engineer',
      role: 'administrator',
      expiresAt: '',
    };
  }
  if (username === opUser && password === opPass) {
    return {
      username: opUser,
      displayName: 'Cultivation Operator',
      role: 'operator',
      expiresAt: '',
    };
  }
  if (username === 'viewer' && password === 'viewer123') {
    return {
      username: 'viewer',
      displayName: 'Read-Only Observer',
      role: 'viewer',
      expiresAt: '',
    };
  }
  return null;
}

export interface AuthedRequest extends Request {
  auth?: Omit<AuthSession, 'token'>;
}

export function extractAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
  const session = verifySessionToken(token);
  if (session) {
    req.auth = session;
  }
  next();
}

export function requireRole(minRole: AppRole) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({
        error: 'Authentication required. Sign in as Operator or Administrator.',
      });
      return;
    }
    if (ROLE_RANK[req.auth.role] < ROLE_RANK[minRole]) {
      res.status(403).json({
        error: `Insufficient role permissions (${req.auth.role}). Requires ${minRole} or higher.`,
      });
      return;
    }
    next();
  };
}

export function verifyRaspberryPiSecret(req: Request): boolean {
  const configured = process.env.PI_SHARED_SECRET?.trim();
  if (!configured) return true;
  const provided = req.headers['x-pi-secret'];
  if (typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(configured);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip || req.socket.remoteAddress || 'local';
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(key) ?? []).filter((t) => t > cutoff);
    if (recent.length >= maxRequests) {
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait briefly before retrying.',
      });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
}
