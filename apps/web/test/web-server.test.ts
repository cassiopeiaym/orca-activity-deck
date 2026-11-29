import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DemoAdapter } from '../../../packages/core/src/index.ts';
import { RemoteOrcaAdapter } from '../../../packages/orca-adapter/src/index.ts';
import { hashPassword, verifyPassword } from '../src/auth.ts';
import { startWebServer } from '../src/server.ts';

function createTempTlsPair(): { cert: Buffer; key: Buffer; cleanup: () => void } {
  const dir = mkdtempSync(path.join(tmpdir(), 'orca-web-tls-'));
  const keyPath = path.join(dir, 'server.key');
  const certPath = path.join(dir, 'server.crt');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-days', '1', '-nodes',
    '-keyout', keyPath, '-out', certPath,
    '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1'
  ], { stdio: 'ignore' });
  const cert = readFileSync(certPath);
  const key = readFileSync(keyPath);
  return {
    cert,
    key,
    cleanup: () => rmSync(dir, { recursive: true, force: true })
  };
}

type ResponseData = {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
  json: () => Record<string, unknown>;
};

function sendHttps(
  url: string,
  ca: Buffer,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {}
): Promise<ResponseData> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method: options.method ?? 'GET',
        ca,
        rejectUnauthorized: true,
        headers: options.headers
      },
      res => {
        const chunks: Buffer[] = [];
        res.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            text,
            json: () => JSON.parse(text) as Record<string, unknown>
          });
        });
      }
    );
    req.on('error', reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

function cookiePair(headers: Record<string, string | string[] | undefined>): string {
  const setCookie = headers['set-cookie'];
  const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  assert.ok(first, 'Expected Set-Cookie header');
  return first.split(';')[0] ?? '';
}

test('hashPassword and verifyPassword validate scrypt credentials safely', () => {
  const hash = hashPassword('correct-horse-battery');
  assert.match(hash, /^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
  assert.equal(verifyPassword('correct-horse-battery', hash), true);
  assert.equal(verifyPassword('wrong-password', hash), false);
  assert.equal(verifyPassword('correct-horse-battery', 'plaintext$salt$hash'), false);
  assert.throws(() => hashPassword('short'), /8 and 256/);
});

test('HTTPS web server enforces auth, CSRF, rate limits, RBAC, and demo write readback', async () => {
  const tls = createTempTlsPair();
  const publicDir = path.resolve(process.cwd(), 'apps/web/dist/public');
  const ownerHash = hashPassword('owner-secret-123');
  const viewerHash = hashPassword('viewer-secret-123');
  const running = await startWebServer({
    host: '127.0.0.1',
    port: 0,
    mode: 'demo',
    tlsCert: tls.cert,
    tlsKey: tls.key,
    publicDir,
    users: [
      { username: 'owner', passwordHash: ownerHash, role: 'owner' },
      { username: 'viewer', passwordHash: viewerHash, role: 'viewer' }
    ],
    rateLimitMaxAttempts: 3,
    rateLimitWindowMs: 60_000
  });

  try {
    // 1. Static HTML & CSP headers (verified with trusted CA certificate).
    const indexRes = await sendHttps(`${running.url}/`, tls.cert);
    assert.equal(indexRes.status, 200);
    assert.match(String(indexRes.headers['content-security-policy']), /connect-src 'self'/);
    assert.match(String(indexRes.headers['content-security-policy']), /frame-ancestors 'none'/);
    assert.equal(indexRes.headers['x-content-type-options'], 'nosniff');
    assert.ok(indexRes.text.includes('id="web-auth-panel"'));
    assert.ok(indexRes.text.includes('id="web-guide-note"'));
    assert.ok(!indexRes.text.includes('id="web-guide-note" hidden'));
    assert.ok(indexRes.text.includes('id="desktop-guide-note" hidden'));

    // 2. Unauthenticated API access is rejected.
    const unauthStatus = await sendHttps(`${running.url}/api/auth/status`, tls.cert);
    assert.equal(unauthStatus.status, 200);
    assert.equal(unauthStatus.json().authenticated, false);
    const unauthBots = await sendHttps(`${running.url}/api/bots`, tls.cert);
    assert.equal(unauthBots.status, 401);

    // 3. Invalid login triggers rate limiting after 3 attempts.
    for (let i = 0; i < 3; i++) {
      const bad = await sendHttps(`${running.url}/api/auth/login`, tls.cert, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'owner', password: 'wrong-password' })
      });
      assert.equal(bad.status, 401);
    }
    const limited = await sendHttps(`${running.url}/api/auth/login`, tls.cert, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'owner-secret-123' })
    });
    assert.equal(limited.status, 429);
  } finally {
    await running.close();
    tls.cleanup();
  }

  // Fresh instance for full owner + viewer flow.
  const tls2 = createTempTlsPair();
  const running2 = await startWebServer({
    host: '127.0.0.1',
    port: 0,
    mode: 'demo',
    tlsCert: tls2.cert,
    tlsKey: tls2.key,
    publicDir,
    users: [
      { username: 'owner', passwordHash: ownerHash, role: 'owner' },
      { username: 'viewer', passwordHash: viewerHash, role: 'viewer' }
    ]
  });

  try {
    // 4. Viewer can read with write capabilities stripped, but cannot write.
    const viewerLogin = await sendHttps(`${running2.url}/api/auth/login`, tls2.cert, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'viewer', password: 'viewer-secret-123' })
    });
    assert.equal(viewerLogin.status, 200);
    const viewerCookie = cookiePair(viewerLogin.headers);
    const viewerCsrf = String(viewerLogin.json().csrfToken);
    assert.equal(viewerLogin.json().writesEnabled, false);

    const viewerItem = await sendHttps(`${running2.url}/api/item?botId=bot-a&itemUid=a-42`, tls2.cert, {
      headers: { Cookie: viewerCookie }
    });
    assert.equal(viewerItem.status, 200);
    const itemForViewer = viewerItem.json().item as {
      capabilities: { submitChoice: boolean; changeItemStatus: boolean };
      allowedTransitions: string[];
    };
    assert.equal(itemForViewer.capabilities.submitChoice, false);
    assert.equal(itemForViewer.capabilities.changeItemStatus, false);
    assert.deepEqual(itemForViewer.allowedTransitions, []);

    const viewerWrite = await sendHttps(`${running2.url}/api/choice`, tls2.cert, {
      method: 'POST',
      headers: {
        Cookie: viewerCookie,
        'Content-Type': 'application/json',
        'X-Orca-CSRF': viewerCsrf
      },
      body: JSON.stringify({
        botId: 'bot-a', itemUid: 'a-42', questionId: 'q-a', choiceId: 'now', expectedVersion: 1, requestId: 'req-v1'
      })
    });
    assert.equal(viewerWrite.status, 403);

    // 5. Owner login verifies cookie flags, CSRF enforcement, reply, status change, readback, and logout.
    const ownerLogin = await sendHttps(`${running2.url}/api/auth/login`, tls2.cert, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'owner-secret-123' })
    });
    assert.equal(ownerLogin.status, 200);
    const setCookieHeader = String(ownerLogin.headers['set-cookie']);
    assert.match(setCookieHeader, /HttpOnly/i);
    assert.match(setCookieHeader, /Secure/i);
    assert.match(setCookieHeader, /SameSite=Strict/i);
    const ownerCookie = cookiePair(ownerLogin.headers);
    const ownerCsrf = String(ownerLogin.json().csrfToken);

    // Missing CSRF rejected.
    const noCsrf = await sendHttps(`${running2.url}/api/choice`, tls2.cert, {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botId: 'bot-a', itemUid: 'a-42', questionId: 'q-a', choiceId: 'now', expectedVersion: 1, requestId: 'req-1'
      })
    });
    assert.equal(noCsrf.status, 403);

    // Cross-origin Origin header rejected even with CSRF.
    const badOrigin = await sendHttps(`${running2.url}/api/choice`, tls2.cert, {
      method: 'POST',
      headers: {
        Cookie: ownerCookie,
        'Content-Type': 'application/json',
        'X-Orca-CSRF': ownerCsrf,
        Origin: 'https://evil.example'
      },
      body: JSON.stringify({
        botId: 'bot-a', itemUid: 'a-42', questionId: 'q-a', choiceId: 'now', expectedVersion: 1, requestId: 'req-1'
      })
    });
    assert.equal(badOrigin.status, 403);

    // Valid choice submission and server readback.
    const replyRes = await sendHttps(`${running2.url}/api/choice`, tls2.cert, {
      method: 'POST',
      headers: {
        Cookie: ownerCookie,
        'Content-Type': 'application/json',
        'X-Orca-CSRF': ownerCsrf
      },
      body: JSON.stringify({
        botId: 'bot-a', itemUid: 'a-42', questionId: 'q-a', choiceId: 'now', expectedVersion: 1, requestId: 'req-1'
      })
    });
    assert.equal(replyRes.status, 200);
    assert.deepEqual(replyRes.json(), { kind: 'confirmed', requestId: 'req-1' });

    const afterReply = await sendHttps(`${running2.url}/api/item?botId=bot-a&itemUid=a-42`, tls2.cert, {
      headers: { Cookie: ownerCookie }
    });
    const updatedItem = afterReply.json().item as { status: string; version: number };
    assert.equal(updatedItem.status, 'in_progress');
    assert.equal(updatedItem.version, 2);

    // Valid status transition to closed and readback.
    const statusRes = await sendHttps(`${running2.url}/api/status`, tls2.cert, {
      method: 'POST',
      headers: {
        Cookie: ownerCookie,
        'Content-Type': 'application/json',
        'X-Orca-CSRF': ownerCsrf
      },
      body: JSON.stringify({
        botId: 'bot-a', itemUid: 'a-42', nextStatus: 'closed', expectedVersion: 2, requestId: 'req-2'
      })
    });
    assert.equal(statusRes.status, 200);
    assert.deepEqual(statusRes.json(), { kind: 'confirmed', requestId: 'req-2' });

    // Oversized body & non-JSON Content-Type rejected.
    const wrongType = await sendHttps(`${running2.url}/api/status`, tls2.cert, {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'text/plain', 'X-Orca-CSRF': ownerCsrf },
      body: '{}'
    });
    assert.equal(wrongType.status, 415);

    const oversized = await sendHttps(`${running2.url}/api/status`, tls2.cert, {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json', 'X-Orca-CSRF': ownerCsrf },
      body: JSON.stringify({ padding: 'x'.repeat(40_000) })
    });
    assert.equal(oversized.status, 413);

    // Logout immediately revokes session.
    const logoutRes = await sendHttps(`${running2.url}/api/auth/logout`, tls2.cert, {
      method: 'POST',
      headers: { Cookie: ownerCookie, 'Content-Type': 'application/json', 'X-Orca-CSRF': ownerCsrf },
      body: '{}'
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await sendHttps(`${running2.url}/api/bots`, tls2.cert, {
      headers: { Cookie: ownerCookie }
    });
    assert.equal(afterLogout.status, 401);
  } finally {
    await running2.close();
    tls2.cleanup();
  }
});

test('remote mode pairs with override, persists pairingFile across restarts, disconnects, and guards live writes', async () => {
  const tls = createTempTlsPair();
  const stateDir = mkdtempSync(path.join(tmpdir(), 'orca-web-state-'));
  const pairingFile = path.join(stateDir, 'orca-pairing.code');
  const ownerHash = hashPassword('owner-secret-456');
  const demo = new DemoAdapter();
  const pairCalls: Array<{ code: string; saved?: boolean; override?: string }> = [];
  const pairWithCode = async (code: string, saved?: boolean, override?: string) => {
    pairCalls.push({ code, saved, override });
    return {
      address: override ?? '100.64.1.20:6768',
      savedCode: 'orca://pair?code=exchanged-saved',
      adapter: demo as unknown as RemoteOrcaAdapter
    };
  };

  const running = await startWebServer({
    host: '127.0.0.1',
    port: 0,
    mode: 'remote',
    tlsCert: tls.cert,
    tlsKey: tls.key,
    pairingFile,
    allowLiveWrites: false,
    users: [{ username: 'owner', passwordHash: ownerHash, role: 'owner' }],
    pairWithCode
  });

  try {
    const login = await sendHttps(`${running.url}/api/auth/login`, tls.cert, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'owner-secret-456' })
    });
    const cookie = cookiePair(login.headers);
    const csrf = String(login.json().csrfToken);
    assert.equal(login.json().writesEnabled, false);

    const beforePair = await sendHttps(`${running.url}/api/bots`, tls.cert, { headers: { Cookie: cookie } });
    assert.equal(beforePair.status, 503);

    const paired = await sendHttps(`${running.url}/api/connection/pair`, tls.cert, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-Orca-CSRF': csrf },
      body: JSON.stringify({ code: 'orca://pair?code=fixture', endpointOverride: '100.64.1.99:6768' })
    });
    assert.equal(paired.status, 200);
    assert.equal(paired.json().address, '100.64.1.99:6768');
    assert.equal(paired.json().remembered, true);
    assert.equal(pairCalls[0]?.override, '100.64.1.99:6768');

    const bots = await sendHttps(`${running.url}/api/bots`, tls.cert, { headers: { Cookie: cookie } });
    assert.equal(bots.status, 200);
    assert.equal((bots.json().bots as unknown[]).length, 2);

    const blockedWrite = await sendHttps(`${running.url}/api/choice`, tls.cert, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-Orca-CSRF': csrf },
      body: JSON.stringify({
        botId: 'bot-a', itemUid: 'a-42', questionId: 'q-a', choiceId: 'now', expectedVersion: 1, requestId: 'req-live'
      })
    });
    assert.equal(blockedWrite.status, 403);
  } finally {
    await running.close();
  }

  // Restart with the same pairingFile: should auto-restore with saved=true, then disconnect cleanly.
  const running2 = await startWebServer({
    host: '127.0.0.1',
    port: 0,
    mode: 'remote',
    tlsCert: tls.cert,
    tlsKey: tls.key,
    pairingFile,
    allowLiveWrites: false,
    users: [{ username: 'owner', passwordHash: ownerHash, role: 'owner' }],
    pairWithCode
  });
  try {
    assert.equal(pairCalls[1]?.code, 'orca://pair?code=exchanged-saved');
    assert.equal(pairCalls[1]?.saved, true);
    const login2 = await sendHttps(`${running2.url}/api/auth/login`, tls.cert, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'owner-secret-456' })
    });
    const cookie2 = cookiePair(login2.headers);
    const csrf2 = String(login2.json().csrfToken);

    const disc = await sendHttps(`${running2.url}/api/connection/disconnect`, tls.cert, {
      method: 'POST',
      headers: { Cookie: cookie2, 'Content-Type': 'application/json', 'X-Orca-CSRF': csrf2 },
      body: '{}'
    });
    assert.equal(disc.status, 200);

    const afterDisc = await sendHttps(`${running2.url}/api/bots`, tls.cert, { headers: { Cookie: cookie2 } });
    assert.equal(afterDisc.status, 503);
  } finally {
    await running2.close();
    tls.cleanup();
    rmSync(stateDir, { recursive: true, force: true });
  }
});
