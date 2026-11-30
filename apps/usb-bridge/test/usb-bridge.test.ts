import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import test from 'node:test';
import { DemoAdapter } from '../../../packages/core/src/index.ts';
import type { RemoteOrcaAdapter } from '../../../packages/orca-adapter/src/index.ts';
import { startUsbBridge } from '../src/server.ts';

type HttpRes = { status: number; json: () => Record<string, unknown> };

function sendHttp(
  url: string,
  options: { method?: string; headers?: Record<string, string>; body?: string } = {}
): Promise<HttpRes> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(url, { method: options.method ?? 'GET', headers: options.headers }, res => {
      const chunks: Buffer[] = [];
      res.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode ?? 0, json: () => JSON.parse(text) as Record<string, unknown> });
      });
    });
    req.on('error', reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

test('USB bridge refuses non-loopback bindings', async () => {
  await assert.rejects(() => startUsbBridge({ host: '0.0.0.0', port: 0, mode: 'demo' }), /127\.0\.0\.1/);
  await assert.rejects(() => startUsbBridge({ host: '100.64.1.20', port: 0, mode: 'demo' }), /127\.0\.0\.1/);
});

test('token-protected remote bridge exposes choice replies without granting status writes', async () => {
  const demo = new DemoAdapter();
  const config = { mode: 'remote' as const, port: 0, adapter: demo, allowLiveReplies: true };
  await assert.rejects(async () => {
    const insecure = await startUsbBridge(config);
    await insecure.close();
  }, /token/i);
  const token = 'fixture-usb-owner-token';
  const bridge = await startUsbBridge({ ...config, bridgeToken: token });
  const headers = { 'X-Orca-Bridge-Token': token, 'Content-Type': 'application/json' };
  const query = '/api/item?botId=bot-a&itemUid=a-42';
  try {
    const detail = await sendHttp(bridge.url + query, { headers });
    assert.equal(detail.status, 200);
    const item = detail.json().item as Awaited<ReturnType<DemoAdapter['getItem']>>;
    assert.equal(item.capabilities.submitChoice, true);
    assert.equal(item.capabilities.changeItemStatus, false);
    assert.deepEqual(item.allowedTransitions, []);
    assert.equal((await sendHttp(bridge.url + '/api/status', { method: 'POST', headers, body: '{}' })).status, 403);
    const request = { botId: 'bot-a', itemUid: 'a-42', questionId: 'q-a', choiceId: 'now', expectedVersion: 1, requestId: 'usb-owner-reply' };
    assert.equal((await sendHttp(bridge.url + '/api/choice', { method: 'POST', body: JSON.stringify(request) })).status, 401);
    const reply = await sendHttp(bridge.url + '/api/choice', { method: 'POST', headers, body: JSON.stringify(request) });
    assert.deepEqual(reply.json(), { kind: 'confirmed', requestId: 'usb-owner-reply' });
    const latest = await demo.getItem(request);
    assert.equal(latest.status, 'in_progress');
    assert.equal(latest.version, 2);
  } finally {
    await bridge.close();
  }
});

test('USB bridge serves demo reads, choice reply, status transition, and rejects DNS rebinding', async () => {
  const bridge = await startUsbBridge({ port: 0, mode: 'demo' });
  try {
    const health = await sendHttp(`${bridge.url}/api/health`);
    assert.equal(health.status, 200);
    assert.equal(health.json().mode, 'demo');
    assert.equal(health.json().writesEnabled, true);

    const badHost = await sendHttp(`${bridge.url}/api/health`, { headers: { Host: 'evil.example' } });
    assert.equal(badHost.status, 403);

    const bots = await sendHttp(`${bridge.url}/api/bots`);
    assert.equal(bots.status, 200);
    assert.equal((bots.json().bots as unknown[]).length, 2);

    const reply = await sendHttp(`${bridge.url}/api/choice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botId: 'bot-a', itemUid: 'a-42', questionId: 'q-a', choiceId: 'now', expectedVersion: 1, requestId: 'usb-req-1'
      })
    });
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.json(), { kind: 'confirmed', requestId: 'usb-req-1' });

    const reread = await sendHttp(`${bridge.url}/api/item?botId=bot-a&itemUid=a-42`);
    assert.equal((reread.json().item as { status: string }).status, 'in_progress');
  } finally {
    await bridge.close();
  }
});

test('USB bridge in remote mode stays read-only by default and enforces optional bridge token', async () => {
  const demo = new DemoAdapter();
  const bridge = await startUsbBridge({
    port: 0,
    mode: 'remote',
    pairingCode: 'orca://pair?code=fixture',
    allowLiveWrites: false,
    bridgeToken: 'secret-usb-token',
    pairWithCode: async () => ({
      address: '100.64.1.20:6768',
      savedCode: 'orca://pair?code=fixture',
      adapter: demo as unknown as RemoteOrcaAdapter
    })
  });
  try {
    const noToken = await sendHttp(`${bridge.url}/api/health`);
    assert.equal(noToken.status, 401);

    const headers = { 'X-Orca-Bridge-Token': 'secret-usb-token' };
    const health = await sendHttp(`${bridge.url}/api/health`, { headers });
    assert.equal(health.status, 200);
    assert.equal(health.json().writesEnabled, false);
    assert.equal(health.json().address, '100.64.1.20:6768');

    const item = await sendHttp(`${bridge.url}/api/item?botId=bot-a&itemUid=a-42`, { headers });
    const capabilities = (item.json().item as { capabilities: { submitChoice: boolean; changeItemStatus: boolean } }).capabilities;
    assert.equal(capabilities.submitChoice, false);
    assert.equal(capabilities.changeItemStatus, false);

    const write = await sendHttp(`${bridge.url}/api/choice`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botId: 'bot-a', itemUid: 'a-42', questionId: 'q-a', choiceId: 'now', expectedVersion: 1, requestId: 'usb-req-2'
      })
    });
    assert.equal(write.status, 403);
  } finally {
    await bridge.close();
  }
});
