import assert from 'node:assert/strict';
import { createHash, hkdfSync, randomBytes } from 'node:crypto';
import test from 'node:test';
import nacl from 'tweetnacl';
import { pairAndroid, privateEndpoint, type Dial, type SocketEvent } from '../web/remote.ts';
import { UsbBridgeAdapter, validateUsbPort } from '../web/usb.ts';
import { parsePairingCode } from '../web/vendor/orca-runtime-web.mjs';

(globalThis as { window?: unknown }).window ??= globalThis;

const SALT_LABEL = new TextEncoder().encode('orca-mobile-e2ee/v2/salt\0');
const INFO_LABEL = new TextEncoder().encode('orca-mobile-e2ee/v2/session\0');
const TRANSCRIPT_DOMAIN = 'orca-mobile-e2ee/v2/transcript';

function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}
function uint32(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, false);
  return bytes;
}
function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
function encodeNumberList(values: number[]): Uint8Array {
  return concat([uint32(values.length), ...values.map(uint32)]);
}
function encodeStringList(values: string[]): Uint8Array {
  return concat([
    uint32(values.length),
    ...values.map(value => {
      const bytes = utf8(value);
      return concat([uint32(bytes.length), bytes]);
    })
  ]);
}
function sha256(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(createHash('sha256').update(bytes).digest());
}
function writeUint64(target: Uint8Array, offset: number, value: bigint): void {
  let remaining = value;
  for (let index = 7; index >= 0; index--) {
    target[offset + index] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
}
function makeNonce(sessionId: Uint8Array, direction: 0 | 1, counter: bigint): Uint8Array {
  const nonce = new Uint8Array(24);
  nonce.set(sessionId.subarray(0, 12), 0);
  nonce[12] = 2;
  nonce[13] = direction;
  nonce[14] = 0;
  nonce[15] = 0;
  writeUint64(nonce, 16, counter);
  return nonce;
}
function makeHeader(sessionId: Uint8Array, direction: 0 | 1, counter: bigint): Uint8Array {
  const header = new Uint8Array(42);
  header.set(sessionId, 0);
  header[32] = direction;
  header[33] = 0;
  writeUint64(header, 34, counter);
  return header;
}
function openFrame(frameB64: string, key: Uint8Array, sessionId: Uint8Array, counter: bigint): string {
  const frame = Uint8Array.from(Buffer.from(frameB64, 'base64'));
  const nonce = makeNonce(sessionId, 0, counter);
  assert.deepEqual(frame.subarray(0, 24), nonce);
  const plain = nacl.secretbox.open(frame.subarray(24), nonce, key);
  assert.ok(plain, 'Failed to open client E2EE v2 frame');
  assert.deepEqual(plain.subarray(0, 42), makeHeader(sessionId, 0, counter));
  return new TextDecoder().decode(plain.subarray(42));
}
function sealFrame(plaintext: string, key: Uint8Array, sessionId: Uint8Array, counter: bigint): string {
  const nonce = makeNonce(sessionId, 1, counter);
  const body = concat([makeHeader(sessionId, 1, counter), utf8(plaintext)]);
  const box = nacl.secretbox(body, nonce, key);
  return Buffer.from(concat([nonce, box])).toString('base64');
}

function createMockRuntimeDial(options: {
  initialTicket: string;
  capabilities: string[];
  onRpc: (method: string, params: unknown, token: string) => unknown;
}) {
  const hostKeyPair = nacl.box.keyPair();
  const hostPublicKeyB64 = Buffer.from(hostKeyPair.publicKey).toString('base64');
  const validTokens = new Set<string>([options.initialTicket]);
  const calls: Array<{ method: string; params: unknown; token: string }> = [];

  const dial: Dial = (_endpoint, receive: (event: SocketEvent) => void) => {
    let stage: 'hello' | 'auth' | 'rpc' = 'hello';
    let inCounter = 0n;
    let outCounter = 0n;
    let mobileToDesktopKey: Uint8Array;
    let desktopToMobileKey: Uint8Array;
    let sessionId: Uint8Array;
    let transcriptHashB64 = '';
    let authedToken = '';

    queueMicrotask(() => receive({ kind: 'opened' }));

    return {
      send(frame: string) {
        if (stage === 'hello') {
          const hello = JSON.parse(frame);
          const desktopNonce = new Uint8Array(randomBytes(32));
          const desktopNonceB64 = Buffer.from(desktopNonce).toString('base64');
          const clientPublicKey = Uint8Array.from(Buffer.from(hello.clientPublicKeyB64, 'base64'));
          const clientNonce = Uint8Array.from(Buffer.from(hello.clientNonceB64, 'base64'));
          const ready = {
            type: 'e2ee_ready',
            v: 2,
            desktopPublicKeyB64: hostPublicKeyB64,
            clientNonceB64: hello.clientNonceB64,
            desktopNonceB64,
            selection: { framing: 2, payloadKinds: ['text', 'binary'] },
            context: hello.context
          };
          const fields: Array<[string, Uint8Array]> = [
            ['domain', utf8(TRANSCRIPT_DOMAIN)],
            ['mobile-to-desktop.type', utf8(hello.type)],
            ['mobile-to-desktop.version', uint32(hello.v)],
            ['mobile-to-desktop.client-public-key', clientPublicKey],
            ['mobile-to-desktop.client-nonce', clientNonce],
            ['mobile-to-desktop.capabilities.framing', encodeNumberList(hello.capabilities.framing)],
            ['mobile-to-desktop.capabilities.payload-kinds', encodeStringList(hello.capabilities.payloadKinds)],
            ['mobile-to-desktop.context.protocol', utf8(hello.context.protocol)],
            ['mobile-to-desktop.context.initiator', utf8(hello.context.initiator)],
            ['mobile-to-desktop.context.responder', utf8(hello.context.responder)],
            ['mobile-to-desktop.context.transport', utf8(hello.context.transport)],
            ['mobile-to-desktop.context.relay-host-id', utf8(hello.context.relayHostId ?? '')],
            ['desktop-to-mobile.type', utf8(ready.type)],
            ['desktop-to-mobile.version', uint32(ready.v)],
            ['desktop-to-mobile.desktop-public-key', hostKeyPair.publicKey],
            ['desktop-to-mobile.client-nonce-echo', clientNonce],
            ['desktop-to-mobile.desktop-nonce', desktopNonce],
            ['desktop-to-mobile.selection.framing', uint32(ready.selection.framing)],
            ['desktop-to-mobile.selection.payload-kinds', encodeStringList(ready.selection.payloadKinds)],
            ['desktop-to-mobile.context.protocol', utf8(ready.context.protocol)],
            ['desktop-to-mobile.context.initiator', utf8(ready.context.initiator)],
            ['desktop-to-mobile.context.responder', utf8(ready.context.responder)],
            ['desktop-to-mobile.context.transport', utf8(ready.context.transport)],
            ['desktop-to-mobile.context.relay-host-id', utf8(ready.context.relayHostId ?? '')]
          ];
          const transcript = concat(
            fields.map(([name, val]) => concat([uint32(utf8(name).length), utf8(name), uint32(val.length), val]))
          );
          const transcriptHash = sha256(transcript);
          transcriptHashB64 = Buffer.from(transcriptHash).toString('base64');
          const salt = sha256(concat([SALT_LABEL, clientNonce, desktopNonce]));
          const info = concat([INFO_LABEL, transcriptHash]);
          const shared = nacl.box.before(clientPublicKey, hostKeyPair.secretKey);
          const expanded = new Uint8Array(hkdfSync('sha256', shared, salt, info, 96));
          mobileToDesktopKey = expanded.slice(0, 32);
          desktopToMobileKey = expanded.slice(32, 64);
          sessionId = expanded.slice(64, 96);
          stage = 'auth';
          queueMicrotask(() => receive({ kind: 'text', value: JSON.stringify(ready) }));
          return;
        }
        if (stage === 'auth') {
          const auth = JSON.parse(openFrame(frame, mobileToDesktopKey, sessionId, inCounter++));
          if (!validTokens.has(auth.deviceToken)) {
            const reply = sealFrame(JSON.stringify({ type: 'e2ee_auth_error', code: 'unauthorized' }), desktopToMobileKey, sessionId, outCounter++);
            queueMicrotask(() => receive({ kind: 'text', value: reply }));
            return;
          }
          authedToken = auth.deviceToken;
          stage = 'rpc';
          const reply = sealFrame(
            JSON.stringify({ type: 'e2ee_authenticated', v: 2, transcriptHashB64 }),
            desktopToMobileKey, sessionId, outCounter++
          );
          queueMicrotask(() => receive({ kind: 'text', value: reply }));
          return;
        }
        const req = JSON.parse(openFrame(frame, mobileToDesktopKey, sessionId, inCounter++));
        calls.push({ method: req.method, params: req.params, token: authedToken });
        let result: unknown;
        if (req.method === 'status.get') {
          result = { capabilities: options.capabilities };
        } else if (req.method === 'pairing.exchangeTicket') {
          validTokens.add(req.params.deviceToken);
          validTokens.delete(options.initialTicket);
          result = { ok: true };
        } else {
          result = options.onRpc(req.method, req.params, authedToken);
        }
        const reply = sealFrame(
          JSON.stringify({ id: req.id, ok: true, result, _meta: { runtimeId: 'fixture-runtime' } }),
          desktopToMobileKey, sessionId, outCounter++
        );
        queueMicrotask(() => receive({ kind: 'text', value: reply }));
      },
      close() {}
    };
  };

  return { dial, hostPublicKeyB64, validTokens, calls };
}

function makePairingLink(offer: Record<string, unknown>): string {
  const b64url = Buffer.from(JSON.stringify(offer), 'utf8').toString('base64url');
  return `orca://pair?code=${b64url}`;
}

test('privateEndpoint accepts Tailscale IPv4, MagicDNS, Tailscale IPv6, and RFC1918 and rejects public addresses', () => {
  assert.equal(privateEndpoint('ws://100.64.1.20:6768/').host, '100.64.1.20:6768');
  assert.equal(privateEndpoint('wss://10.0.0.5:6768').host, '10.0.0.5:6768');
  assert.equal(privateEndpoint('ws://172.16.4.2:6768/').host, '172.16.4.2:6768');
  assert.equal(privateEndpoint('ws://192.168.1.9:6768/').host, '192.168.1.9:6768');
  assert.equal(privateEndpoint('ws://oracle.tail1234.ts.net:6768/').host, 'oracle.tail1234.ts.net:6768');
  assert.equal(privateEndpoint('ws://[fd7a:115c:a1e0::1]:6768/').host, '[fd7a:115c:a1e0::1]:6768');

  for (const bad of [
    'ws://203.0.113.1:6768/',
    'ws://127.0.0.1:6768/',
    'ws://100.128.0.1:6768/',
    'ws://172.32.0.1:6768/',
    'ws://10.0.0.256:6768/',
    'ws://example.com:6768/',
    'ws://ts.net:6768/',
    'ws://[2001:db8::1]:6768/',
    'https://100.64.1.20:6768/',
    'ws://100.64.1.20:6768/extra',
    'ws://100.64.1.20:6768/?q=1',
    'ws://user:pass@100.64.1.20:6768/'
  ]) {
    assert.throws(() => privateEndpoint(bad), /Tailscale|Invalid URL/);
  }
});

test('pairAndroid rejects bare IPs with guidance and allows Tailscale override over loopback links', async () => {
  let dialedEndpoint = '';
  const dial: Dial = () => { throw new Error('should not dial'); };
  await assert.rejects(() => pairAndroid('100.64.1.20:6768', dial), /orca-ide pair --address 100\.64\.1\.20:6768/);

  const runtime = createMockRuntimeDial({
    initialTicket: 'ticket-override',
    capabilities: ['bots.items.v1', 'pairing.ticket-exchange.v1'],
    onRpc: () => ({})
  });
  const loopbackLink = makePairingLink({
    v: 2,
    endpoint: 'ws://127.0.0.1:6768/',
    publicKeyB64: runtime.hostPublicKeyB64,
    deviceToken: 'ticket-override',
    scope: 'runtime'
  });
  const recordingDial: Dial = (ep, recv) => {
    dialedEndpoint = ep;
    return runtime.dial(ep, recv);
  };
  const paired = await pairAndroid(loopbackLink, recordingDial, false, 'oracle.tail1234.ts.net:6768');
  assert.equal(dialedEndpoint, 'ws://oracle.tail1234.ts.net:6768/');
  assert.equal(paired.address, 'oracle.tail1234.ts.net:6768');
});

test('UsbBridgeAdapter validates loopback port and relays health and reads', async () => {
  assert.equal(validateUsbPort('18765'), 18765);
  assert.throws(() => validateUsbPort('80'), /1024~65535/);
  const adapter = new UsbBridgeAdapter(async req => {
    if (req.url.endsWith('/api/health')) {
      return { status: 200, body: JSON.stringify({ ok: true, mode: 'demo', writesEnabled: true, address: 'USB · DEMO' }) };
    }
    if (req.url.endsWith('/api/bots')) {
      return { status: 200, body: JSON.stringify({ bots: [{ id: 'bot-a', name: 'Demo Bot' }] }) };
    }
    return { status: 404, body: JSON.stringify({ error: 'Not found' }) };
  }, 18765);
  assert.equal((await adapter.checkHealth()).address, 'USB · DEMO');
  assert.deepEqual(await adapter.listBots(), [{ id: 'bot-a', name: 'Demo Bot' }]);
});

test('USB sync retries one interrupted read with the same token and never retries a write', async () => {
  let reads = 0;
  let writes = 0;
  const adapter = new UsbBridgeAdapter(async req => {
    assert.equal(req.token, 'fixture-token');
    if (req.method === 'POST') {
      writes++;
      throw new Error('USB reply lost');
    }
    if (++reads === 1) throw new Error('stale USB connection');
    return { status: 200, body: '{"bots":[]}' };
  }, 18765, 'fixture-token');
  assert.deepEqual(await adapter.listBots(), []);
  assert.equal(reads, 2);
  const result = await adapter.submitChoice({
    botId: 'fixture-bot', itemUid: 'fixture-item', questionId: 'fixture-question',
    choiceId: 'fixture-choice', expectedVersion: 1, requestId: 'fixture-request'
  });
  assert.deepEqual(result, { kind: 'unknown', requestId: 'fixture-request' });
  assert.equal(writes, 1);
});

test('pairAndroid rejects non-runtime or invalid links before dialing', async () => {
  let dialed = false;
  const dial: Dial = () => {
    dialed = true;
    throw new Error('should not dial');
  };
  await assert.rejects(() => pairAndroid('not-a-link', dial), /런타임 페어링 링크/);
  const mobileOnly = makePairingLink({
    v: 2,
    endpoint: 'ws://100.64.1.20:6768/',
    publicKeyB64: Buffer.from(nacl.box.keyPair().publicKey).toString('base64'),
    deviceToken: 'ticket-1',
    scope: 'mobile'
  });
  await assert.rejects(() => pairAndroid(mobileOnly, dial), /런타임 페어링 링크/);
  assert.equal(dialed, false);
});

test('Android pairing restores its credential and submits a supported owner choice', async () => {
  const fixtureItem = {
    uid: 'item-6',
    owner: { botId: 'bot-test' },
    number: 6,
    title: 'Synthetic Android remote item',
    description: 'Waiting for CI check',
    status: 'waiting',
    wait: { text: 'CI verification' },
    updatedAt: 1_800_000_000_000,
    version: 3,
    question: null
  };
  const choiceItem = {
    ...fixtureItem, uid: 'item-choice', status: 'needs_you', wait: undefined,
    question: { eventId: 'q1', text: 'Proceed?', decisions: [{ question: 'Proceed?', replies: [{label: 'Yes'}] }] }
  };
  const replies: unknown[] = [];
  const runtime = createMockRuntimeDial({
    initialTicket: 'one-time-ticket',
    capabilities: [
      'bots.items.v1',
      'bots.item-waiting.v1',
      'bots.item-comment-question-id.v1',
      'bots.item-comment-request-id.v1',
      'pairing.ticket-exchange.v1'
    ],
    onRpc: (method, params) => {
      if (method === 'bots.roster') return { bots: [{ id: 'bot-test', name: 'Agent Web Dev Test' }] };
      if (method === 'bots.items.owner.list') return { items: [fixtureItem], nextClosedCursor: null };
      if (method === 'bots.items.owner.show') {
        const target = params && typeof params === 'object' && 'item' in params ? params.item : undefined;
        return { item: target === choiceItem.uid ? choiceItem : fixtureItem };
      }
      if (method === 'bots.items.owner.comment') {
        replies.push(params);
        return { eventId: 'reply-1' };
      }
      throw new Error(`Unexpected RPC method: ${method}`);
    }
  });

  const link = makePairingLink({
    v: 2,
    endpoint: 'ws://100.64.1.20:6768/',
    publicKeyB64: runtime.hostPublicKeyB64,
    deviceToken: 'one-time-ticket',
    scope: 'runtime'
  });

  const initial = await pairAndroid(link.replace('orca://pair?', 'ORCA://PAIR?'), runtime.dial);
  assert.equal(initial.address, '100.64.1.20:6768');
  assert.deepEqual(
    runtime.calls.map(c => c.method),
    ['status.get', 'pairing.exchangeTicket', 'status.get']
  );

  const parsedSaved = parsePairingCode(initial.savedCode);
  assert.ok(parsedSaved);
  assert.equal(parsedSaved.scope, 'runtime');
  assert.notEqual(parsedSaved.deviceToken, 'one-time-ticket');
  assert.equal(parsedSaved.deviceToken.length, 48);

  // Simulate app restart with savedCode loaded from AndroidKeyStore.
  runtime.calls.length = 0;
  const restored = await pairAndroid(initial.savedCode, runtime.dial, true);
  assert.equal(restored.address, '100.64.1.20:6768');
  assert.deepEqual(runtime.calls.map(c => c.method), ['status.get']);

  const bots = await restored.adapter.listBots();
  assert.deepEqual(bots, [{ id: 'bot-test', name: 'Agent Web Dev Test' }]);
  const page = await restored.adapter.listItems({ botId: 'bot-test' });
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0]?.status, 'waiting');
  assert.equal(page.items[0]?.capabilities.submitChoice, false);
  assert.equal(page.items[0]?.capabilities.changeItemStatus, false);

  const detail = await restored.adapter.getItem({ botId: 'bot-test', itemUid: 'item-6' });
  assert.equal(detail.waitingNote, 'CI verification');
  await assert.rejects(
    () => restored.adapter.submitChoice({
      botId: 'bot-test', itemUid: 'item-6', questionId: 'q1', choiceId: 'c1', expectedVersion: 3, requestId: 'req-1'
    }),
    /단일 선택/
  );
  const choiceRef = { botId: 'bot-test', itemUid: 'item-choice' };
  const choice = await restored.adapter.getItem(choiceRef);
  assert.equal(choice.capabilities.submitChoice, true);
  assert.equal(choice.capabilities.changeItemStatus, false);
  assert.deepEqual(await restored.adapter.submitChoice({
    ...choiceRef, questionId: 'q1', choiceId: 'choice-0-0', expectedVersion: 3, requestId: 'req-2'
  }), { kind: 'confirmed', requestId: 'req-2' });
  assert.deepEqual(replies, [{ item: 'item-choice', text: 'Yes', questionId: 'q1', requestId: 'req-2' }]);

  // Revoking the saved device token causes restore to reject so the pairing form stays available.
  runtime.validTokens.clear();
  await assert.rejects(() => pairAndroid(initial.savedCode, runtime.dial, true), /인증/);
});
