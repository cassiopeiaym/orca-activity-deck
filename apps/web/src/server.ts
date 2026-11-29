import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer, type Server } from 'node:https';
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DemoAdapter, type Item, type ItemPort } from '../../../packages/core/src/index.ts';
import {
  connectWithPairingCode,
  OrcaReadAdapter,
  type PairedOrca
} from '../../../packages/orca-adapter/src/index.ts';
import {
  validateChoice,
  validateList,
  validateRef,
  validateStatus
} from '../../desktop/src/validation.ts';
import {
  LoginRateLimiter,
  SessionStore,
  verifyPassword,
  type SessionRecord,
  type UserRecord
} from './auth.ts';

export type WebMode = 'demo' | 'remote' | 'live';

export type WebServerOptions = {
  host: string;
  port: number;
  mode: WebMode;
  tlsCert: Buffer | string;
  tlsKey: Buffer | string;
  users: readonly UserRecord[];
  publicDir?: string;
  adapter?: ItemPort;
  allowLiveWrites?: boolean;
  pairingFile?: string;
  pairWithCode?: (code: string, saved?: boolean, endpointOverride?: string) => Promise<PairedOrca>;
  sessionTtlMs?: number;
  rateLimitMaxAttempts?: number;
  rateLimitWindowMs?: number;
};

export type RunningWebServer = {
  server: Server;
  host: string;
  port: number;
  url: string;
  close(): Promise<void>;
};

const COOKIE_NAME = 'orca_widget_session';
const MAX_BODY_BYTES = 32_768;
const STATIC_FILES: Record<string, { file: string; contentType: string }> = {
  '/': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/style.css': { file: 'style.css', contentType: 'text/css; charset=utf-8' },
  '/client.js': { file: 'client.js', contentType: 'text/javascript; charset=utf-8' }
};

class HttpError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
  }
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

function setSecurityHeaders(res: ServerResponse, isHtml: boolean, isApi: boolean): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  if (isHtml) {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    );
  }
  if (isApi) {
    res.setHeader('Cache-Control', 'no-store');
  }
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  setSecurityHeaders(res, false, true);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(payload);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const contentType = req.headers['content-type'] ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'JSON 요청 본문이 필요합니다.');
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new HttpError(413, '요청 본문이 허용 크기를 초과했습니다.');
    }
    chunks.push(buf);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'JSON 형식을 해석할 수 없습니다.');
  }
}

function sameOriginCheck(req: IncomingMessage): void {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin) return;
  if (!host) throw new HttpError(403, '요청 출처를 확인할 수 없습니다.');
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    throw new HttpError(403, '허용되지 않은 요청 출처입니다.');
  }
  if (parsed.protocol !== 'https:' || parsed.host !== host) {
    throw new HttpError(403, '허용되지 않은 요청 출처입니다.');
  }
}

function stripWriteCapabilities(item: Item): Item {
  return {
    ...item,
    allowedTransitions: [],
    capabilities: {
      ...item.capabilities,
      submitChoice: false,
      changeItemStatus: false
    }
  };
}

function formatHostForUrl(host: string): string {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
}

export async function startWebServer(options: WebServerOptions): Promise<RunningWebServer> {
  const sessions = new SessionStore(options.sessionTtlMs);
  const rateLimiter = new LoginRateLimiter(options.rateLimitMaxAttempts, options.rateLimitWindowMs);
  const usersByName = new Map(options.users.map(user => [user.username, user]));
  const publicDir = options.publicDir ?? path.join(__dirname, 'public');
  const pairFn =
    options.pairWithCode ??
    ((code: string, saved = false, endpointOverride?: string) =>
      connectWithPairingCode(code, saved, endpointOverride));

  let activeAdapter: ItemPort | undefined =
    options.adapter ??
    (options.mode === 'demo'
      ? new DemoAdapter()
      : options.mode === 'live'
        ? new OrcaReadAdapter()
        : undefined);
  let remoteAddress: string | null = options.mode === 'remote' && options.adapter ? 'configured-remote' : null;
  let pairingRemembered = false;
  let pairingInFlight = false;

  if (options.mode === 'remote' && !activeAdapter && options.pairingFile && existsSync(options.pairingFile)) {
    try {
      const saved = readFileSync(options.pairingFile, 'utf8').trim();
      if (saved && saved.length <= 16_384) {
        const restored = await pairFn(saved, true);
        activeAdapter = restored.adapter;
        remoteAddress = restored.address;
        pairingRemembered = true;
      }
    } catch {
      // Leave pairing form available if saved server credential cannot reconnect.
    }
  }

  function savePairingFile(savedCode: string): boolean {
    if (!options.pairingFile) return false;
    let pending: string | undefined;
    try {
      pending = `${options.pairingFile}.${randomUUID()}`;
      writeFileSync(pending, `${savedCode}\n`, { mode: 0o600, flag: 'wx' });
      renameSync(pending, options.pairingFile);
      return true;
    } catch {
      if (pending) {
        try { unlinkSync(pending); } catch { /* Not written. */ }
      }
      return false;
    }
  }

  const writesAllowedByServer = (): boolean =>
    options.mode === 'demo' || (options.mode === 'remote' && options.allowLiveWrites === true);

  const canUserWrite = (session: SessionRecord): boolean =>
    session.role === 'owner' && writesAllowedByServer();

  const requireSession = (req: IncomingMessage): SessionRecord => {
    const cookies = parseCookies(req.headers.cookie);
    const session = sessions.get(cookies[COOKIE_NAME]);
    if (!session) throw new HttpError(401, '로그인이 필요합니다.');
    return session;
  };

  const requireCsrf = (req: IncomingMessage, session: SessionRecord): void => {
    sameOriginCheck(req);
    const header = req.headers['x-orca-csrf'];
    const token = Array.isArray(header) ? header[0] : header;
    if (!sessions.matchesCsrf(session, token)) {
      throw new HttpError(403, '보안 토큰이 유효하지 않습니다. 페이지를 새로고침해 주세요.');
    }
  };

  const requireAdapter = (): ItemPort => {
    if (!activeAdapter) {
      throw new HttpError(503, '서버가 아직 Orca 런타임에 연결되지 않았습니다.');
    }
    return activeAdapter;
  };

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', `https://${req.headers.host ?? 'localhost'}`);
    const pathname = url.pathname;

    if (!pathname.startsWith('/api/')) {
      if (method !== 'GET' && method !== 'HEAD') {
        throw new HttpError(405, '허용되지 않은 메서드입니다.');
      }
      const asset = STATIC_FILES[pathname];
      if (!asset) {
        throw new HttpError(404, '페이지를 찾을 수 없습니다.');
      }
      let content: Buffer;
      try {
        content = readFileSync(path.join(publicDir, asset.file));
      } catch {
        throw new HttpError(404, '정적 리소스를 찾을 수 없습니다. 먼저 웹 빌드를 실행해 주세요.');
      }
      setSecurityHeaders(res, asset.file === 'index.html', false);
      res.statusCode = 200;
      res.setHeader('Content-Type', asset.contentType);
      res.end(method === 'HEAD' ? undefined : content);
      return;
    }

    if (method === 'GET' && pathname === '/api/auth/status') {
      const cookies = parseCookies(req.headers.cookie);
      const session = sessions.get(cookies[COOKIE_NAME]);
      if (!session) {
        sendJson(res, 200, {
          authenticated: false,
          mode: options.mode,
          address: remoteAddress,
          writesEnabled: false
        });
        return;
      }
      sendJson(res, 200, {
        authenticated: true,
        username: session.username,
        role: session.role,
        mode: options.mode,
        address: remoteAddress,
        writesEnabled: canUserWrite(session),
        csrfToken: session.csrfToken
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      sameOriginCheck(req);
      const clientKey = req.socket.remoteAddress ?? 'unknown';
      if (rateLimiter.isLimited(clientKey)) {
        throw new HttpError(429, '로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.');
      }
      const body = await readJsonBody(req);
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new HttpError(400, '아이디와 비밀번호를 입력해 주세요.');
      }
      const obj = body as Record<string, unknown>;
      const username = typeof obj.username === 'string' ? obj.username.trim() : '';
      const password = typeof obj.password === 'string' ? obj.password : '';
      const user = usersByName.get(username);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        rateLimiter.recordFailure(clientKey);
        throw new HttpError(401, '아이디 또는 비밀번호가 올바르지 않습니다.');
      }
      rateLimiter.reset(clientKey);
      const session = sessions.create(user);
      const maxAge = Math.floor((session.expiresAt - Date.now()) / 1000);
      res.setHeader(
        'Set-Cookie',
        `${COOKIE_NAME}=${session.id}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`
      );
      sendJson(res, 200, {
        authenticated: true,
        username: session.username,
        role: session.role,
        mode: options.mode,
        address: remoteAddress,
        writesEnabled: canUserWrite(session),
        csrfToken: session.csrfToken
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      const session = requireSession(req);
      requireCsrf(req, session);
      sessions.revoke(session.id);
      res.setHeader(
        'Set-Cookie',
        `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`
      );
      sendJson(res, 200, { ok: true });
      return;
    }

    if (method === 'POST' && pathname === '/api/connection/pair') {
      const session = requireSession(req);
      requireCsrf(req, session);
      if (options.mode !== 'remote') {
        throw new HttpError(400, '원격 Orca 모드에서만 서버를 연결할 수 있습니다.');
      }
      if (session.role !== 'owner') {
        throw new HttpError(403, '소유자 계정만 Orca 서버를 연결할 수 있습니다.');
      }
      if (pairingInFlight || activeAdapter) {
        throw new HttpError(409, '이미 Orca 서버에 연결되어 있거나 연결 중입니다.');
      }
      const body = await readJsonBody(req);
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new HttpError(400, 'Orca 런타임 페어링 링크를 입력해 주세요.');
      }
      const obj = body as Record<string, unknown>;
      const code = obj.code;
      if (typeof code !== 'string' || !code.trim() || code.length > 16_384) {
        throw new HttpError(400, 'Orca 런타임 페어링 링크를 입력해 주세요.');
      }
      const overrideRaw = obj.endpointOverride;
      let endpointOverride: string | undefined;
      if (overrideRaw !== undefined && overrideRaw !== null && overrideRaw !== '') {
        if (typeof overrideRaw !== 'string' || overrideRaw.length > 256) {
          throw new HttpError(400, '서버 주소 덮어쓰기 형식이 올바르지 않습니다.');
        }
        endpointOverride = overrideRaw.trim() || undefined;
      }
      pairingInFlight = true;
      try {
        const paired = await pairFn(code.trim(), false, endpointOverride);
        activeAdapter = paired.adapter;
        remoteAddress = paired.address;
        pairingRemembered = savePairingFile(paired.savedCode);
        sendJson(res, 200, {
          address: remoteAddress,
          remembered: pairingRemembered,
          writesEnabled: canUserWrite(session)
        });
      } finally {
        pairingInFlight = false;
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/connection/disconnect') {
      const session = requireSession(req);
      requireCsrf(req, session);
      if (options.mode !== 'remote') {
        throw new HttpError(400, '원격 Orca 모드에서만 연결을 해제할 수 있습니다.');
      }
      if (session.role !== 'owner') {
        throw new HttpError(403, '소유자 계정만 Orca 연결을 해제할 수 있습니다.');
      }
      activeAdapter = undefined;
      remoteAddress = null;
      pairingRemembered = false;
      if (options.pairingFile) {
        try { unlinkSync(options.pairingFile); } catch { /* Pairing file may not exist. */ }
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    if (method === 'GET' && pathname === '/api/bots') {
      requireSession(req);
      const bots = await requireAdapter().listBots();
      sendJson(res, 200, { bots });
      return;
    }

    if (method === 'GET' && pathname === '/api/items') {
      const session = requireSession(req);
      const rawQuery: Record<string, unknown> = { botId: url.searchParams.get('botId') };
      const status = url.searchParams.get('status');
      const cursor = url.searchParams.get('cursor');
      if (status !== null && status !== '') rawQuery.status = status;
      if (cursor !== null && cursor !== '') rawQuery.cursor = cursor;
      let query;
      try {
        query = validateList(rawQuery);
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : '조회 조건이 올바르지 않습니다.');
      }
      const page = await requireAdapter().listItems(query);
      const writable = canUserWrite(session);
      sendJson(res, 200, {
        ...page,
        items: writable ? page.items : page.items.map(stripWriteCapabilities)
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/item') {
      const session = requireSession(req);
      let ref;
      try {
        ref = validateRef({
          botId: url.searchParams.get('botId'),
          itemUid: url.searchParams.get('itemUid')
        });
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Item 식별자가 올바르지 않습니다.');
      }
      const item = await requireAdapter().getItem(ref);
      sendJson(res, 200, { item: canUserWrite(session) ? item : stripWriteCapabilities(item) });
      return;
    }

    if (method === 'POST' && pathname === '/api/choice') {
      const session = requireSession(req);
      requireCsrf(req, session);
      if (!canUserWrite(session)) {
        throw new HttpError(403, '현재 계정 또는 서버 설정에서는 응답을 보낼 수 없습니다.');
      }
      const body = await readJsonBody(req);
      let request;
      try {
        request = validateChoice(body);
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : '응답 요청이 올바르지 않습니다.');
      }
      const result = await requireAdapter().submitChoice(request);
      sendJson(res, 200, result);
      return;
    }

    if (method === 'POST' && pathname === '/api/status') {
      const session = requireSession(req);
      requireCsrf(req, session);
      if (!canUserWrite(session)) {
        throw new HttpError(403, '현재 계정 또는 서버 설정에서는 상태를 변경할 수 없습니다.');
      }
      const body = await readJsonBody(req);
      let request;
      try {
        request = validateStatus(body);
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : '상태 변경 요청이 올바르지 않습니다.');
      }
      const result = await requireAdapter().changeItemStatus(request);
      sendJson(res, 200, result);
      return;
    }

    throw new HttpError(404, '지원하지 않는 API 경로입니다.');
  }

  const server = createServer(
    {
      cert: options.tlsCert,
      key: options.tlsKey,
      minVersion: 'TLSv1.2'
    },
    (req, res) => {
      void handleRequest(req, res).catch(error => {
        if (res.writableEnded) return;
        if (error instanceof HttpError) {
          sendJson(res, error.statusCode, { error: error.message });
          return;
        }
        const message = error instanceof Error ? error.message : '요청을 처리하지 못했습니다.';
        sendJson(res, 400, { error: message });
      });
    }
  );

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to resolve listening address.');
  }

  return {
    server,
    host: addr.address,
    port: addr.port,
    url: `https://${formatHostForUrl(addr.address)}:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close(error => (error ? reject(error) : resolve()));
      })
  };
}
