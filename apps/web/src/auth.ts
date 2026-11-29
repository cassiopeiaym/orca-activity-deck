import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';

export type UserRole = 'owner' | 'viewer';
export type UserRecord = { username: string; passwordHash: string; role: UserRole };
export type SessionRecord = {
  id: string;
  username: string;
  role: UserRole;
  csrfToken: string;
  expiresAt: number;
};

const USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{1,63}$/;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 } as const;
const KEY_LENGTH = 64;
const MAX_PASSWORD_LENGTH = 256;
const MAX_USERS_FILE_BYTES = 65_536;

export function hashPassword(password: string): string {
  if (typeof password !== 'string' || password.length < 8 || password.length > MAX_PASSWORD_LENGTH) {
    throw new Error('Password must be between 8 and 256 characters.');
  }
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, KEY_LENGTH, SCRYPT_PARAMS).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (typeof password !== 'string' || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{128}$/.test(expectedHex)) return false;
  const actual = scryptSync(password, salt, KEY_LENGTH, SCRYPT_PARAMS);
  const expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function validateUsername(value: unknown): string {
  if (typeof value !== 'string' || !USERNAME_PATTERN.test(value)) {
    throw new Error('Invalid username.');
  }
  return value;
}

export function parseUsersFile(filePath: string): UserRecord[] {
  const raw = readFileSync(filePath);
  if (raw.length > MAX_USERS_FILE_BYTES) {
    throw new Error('Users file exceeds maximum allowed size.');
  }
  const parsed: unknown = JSON.parse(raw.toString('utf8'));
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Users file must contain a non-empty JSON array.');
  }
  const seen = new Set<string>();
  return parsed.map(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('Invalid user entry.');
    }
    const obj = entry as Record<string, unknown>;
    const username = validateUsername(obj.username);
    if (seen.has(username)) throw new Error(`Duplicate username: ${username}`);
    seen.add(username);
    const passwordHash = typeof obj.passwordHash === 'string' ? obj.passwordHash : '';
    if (!/^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(passwordHash)) {
      throw new Error(`Invalid scrypt passwordHash for user ${username}`);
    }
    const role = obj.role === 'owner' || obj.role === 'viewer' ? obj.role : null;
    if (!role) throw new Error(`Invalid role for user ${username}`);
    return { username, passwordHash, role };
  });
}

export function loadUsersFromEnv(env: NodeJS.ProcessEnv = process.env): UserRecord[] {
  if (env.ORCA_WEB_USERS_FILE) {
    return parseUsersFile(env.ORCA_WEB_USERS_FILE);
  }
  const username = env.ORCA_WEB_USERNAME ? validateUsername(env.ORCA_WEB_USERNAME) : 'owner';
  const password = env.ORCA_WEB_PASSWORD;
  if (!password) {
    throw new Error('Set ORCA_WEB_USERS_FILE or ORCA_WEB_PASSWORD before starting the web server.');
  }
  return [{ username, passwordHash: hashPassword(password), role: 'owner' }];
}

export class SessionStore {
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly ttlMs: number;

  constructor(ttlMs = 8 * 60 * 60 * 1000) {
    this.ttlMs = ttlMs;
  }

  create(user: Pick<UserRecord, 'username' | 'role'>, now = Date.now()): SessionRecord {
    this.prune(now);
    const session: SessionRecord = {
      id: randomBytes(32).toString('hex'),
      username: user.username,
      role: user.role,
      csrfToken: randomBytes(32).toString('hex'),
      expiresAt: now + this.ttlMs
    };
    this.sessions.set(session.id, session);
    return session;
  }

  get(id: string | undefined, now = Date.now()): SessionRecord | null {
    if (!id || !/^[a-f0-9]{64}$/.test(id)) return null;
    const session = this.sessions.get(id);
    if (!session) return null;
    if (session.expiresAt <= now) {
      this.sessions.delete(id);
      return null;
    }
    return session;
  }

  revoke(id: string | undefined): void {
    if (id) this.sessions.delete(id);
  }

  matchesCsrf(session: SessionRecord, token: string | undefined): boolean {
    if (typeof token !== 'string' || token.length !== session.csrfToken.length) return false;
    return timingSafeEqual(Buffer.from(token, 'utf8'), Buffer.from(session.csrfToken, 'utf8'));
  }

  private prune(now: number): void {
    for (const [id, session] of this.sessions) {
      if (session.expiresAt <= now) this.sessions.delete(id);
    }
  }
}

export class LoginRateLimiter {
  private readonly failures = new Map<string, number[]>();
  private readonly maxAttempts: number;
  private readonly windowMs: number;

  constructor(maxAttempts = 5, windowMs = 5 * 60 * 1000) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
  }

  isLimited(key: string, now = Date.now()): boolean {
    const recent = (this.failures.get(key) ?? []).filter(ts => now - ts < this.windowMs);
    if (recent.length === 0) {
      this.failures.delete(key);
      return false;
    }
    this.failures.set(key, recent);
    return recent.length >= this.maxAttempts;
  }

  recordFailure(key: string, now = Date.now()): void {
    const recent = (this.failures.get(key) ?? []).filter(ts => now - ts < this.windowMs);
    recent.push(now);
    this.failures.set(key, recent);
  }

  reset(key: string): void {
    this.failures.delete(key);
  }
}
