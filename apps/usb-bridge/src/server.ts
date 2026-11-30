import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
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

export type BridgeMode = 'demo' | 'live' | 'remote';

export type UsbBridgeOptions = {
  host?: string;
  port: number;
  mode: BridgeMode;
  adapter?: ItemPort;
  pairingCode?: string;
  allowLiveWrites?: boolean;
  allowLiveReplies?: boolean;
  bridgeToken?: string;
  pairWithCode?: (code: string) => Promise<PairedOrca>;
};

export type RunningUsbBridge = {
  server: Server;
  host: string;
  port: number;
  url: string;
  mode: BridgeMode;
  writesEnabled: boolean;
  address: string | null;
  close(): Promise<void>;
};

const MAX_BODY_BYTES = 32_768;

class BridgeError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
  }
}

function restrictWrites(item: Item, replies: boolean, status: boolean): Item {
  return {
    ...item,
    allowedTransitions: status ? item.allowedTransitions : [],
    capabilities: {
      ...item.capabilities,
      submitChoice: replies && item.capabilities.submitChoice,
      changeItemStatus: status && item.capabilities.changeItemStatus
    }
  };
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(body));
}

function isLoopbackHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) return true;
  return /^(?:127\.0\.0\.1|localhost)(?::[0-9]{1,5})?$/i.test(hostHeader.trim());
}

function matchesToken(actual: string | undefined, expected: string): boolean {
  if (typeof actual !== 'string') return false;
  const presented = Buffer.from(actual);
  const required = Buffer.from(expected);
  return presented.length === required.length && timingSafeEqual(presented, required);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const contentType = req.headers['content-type'] ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    throw new BridgeError(415, 'JSON 요청 본문이 필요합니다.');
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new BridgeError(413, '요청 본문이 허용 크기를 초과했습니다.');
    }
    chunks.push(buf);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new BridgeError(400, 'JSON 형식을 해석할 수 없습니다.');
  }
}

export async function startUsbBridge(options: UsbBridgeOptions): Promise<RunningUsbBridge> {
  const host = options.host ?? '127.0.0.1';
  if (host !== '127.0.0.1') {
    throw new Error('USB bridge must bind strictly to 127.0.0.1 (loopback only).');
  }
  if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
    throw new Error('USB bridge port must be a valid TCP port.');
  }
  if (options.mode === 'remote' && options.allowLiveReplies &&
      !/^[\x21-\x7e]{16,256}$/.test(options.bridgeToken ?? '')) {
    throw new Error('Owner replies require a USB bridge token of 16–256 printable ASCII characters.');
  }

  let adapter: ItemPort;
  let remoteAddress: string | null = null;
  if (options.adapter) {
    adapter = options.adapter;
    if (options.mode === 'remote') remoteAddress = 'configured-remote';
  } else if (options.mode === 'demo') {
    adapter = new DemoAdapter();
  } else if (options.mode === 'live') {
    adapter = new OrcaReadAdapter();
  } else {
    if (!options.pairingCode?.trim()) {
      throw new Error('remote 모드 USB 브리지에는 Orca 런타임 페어링 링크(ORCA_BRIDGE_PAIRING_CODE 또는 ORCA_BRIDGE_PAIRING_FILE)가 필요합니다.');
    }
    const pairFn = options.pairWithCode ?? (code => connectWithPairingCode(code));
    const paired = await pairFn(options.pairingCode.trim());
    adapter = paired.adapter;
    remoteAddress = paired.address;
  }

  const writesEnabled =
    options.mode === 'demo' || (options.mode === 'remote' && options.allowLiveWrites === true);
  const repliesEnabled = writesEnabled || (options.mode === 'remote' && options.allowLiveReplies === true);

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!isLoopbackHostHeader(req.headers.host)) {
      throw new BridgeError(403, '루프백 Host 헤더만 허용됩니다.');
    }
    if (options.bridgeToken) {
      const header = req.headers['x-orca-bridge-token'];
      const actual = Array.isArray(header) ? header[0] : header;
      if (!matchesToken(actual, options.bridgeToken)) {
        throw new BridgeError(401, 'USB 브리지 인증 토큰이 일치하지 않습니다.');
      }
    }

    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    if (method === 'GET' && pathname === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        mode: options.mode,
        writesEnabled,
        repliesEnabled,
        connected: true,
        address: remoteAddress ?? (options.mode === 'demo' ? 'USB · DEMO' : 'USB · 로컬 Orca')
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/bots') {
      sendJson(res, 200, { bots: await adapter.listBots() });
      return;
    }

    if (method === 'GET' && pathname === '/api/items') {
      const rawQuery: Record<string, unknown> = { botId: url.searchParams.get('botId') };
      const status = url.searchParams.get('status');
      const cursor = url.searchParams.get('cursor');
      if (status !== null && status !== '') rawQuery.status = status;
      if (cursor !== null && cursor !== '') rawQuery.cursor = cursor;
      let query;
      try {
        query = validateList(rawQuery);
      } catch (error) {
        throw new BridgeError(400, error instanceof Error ? error.message : '조회 조건이 올바르지 않습니다.');
      }
      const page = await adapter.listItems(query);
      sendJson(res, 200, {
        ...page,
        items: page.items.map(item => restrictWrites(item, repliesEnabled, writesEnabled))
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/item') {
      let ref;
      try {
        ref = validateRef({
          botId: url.searchParams.get('botId'),
          itemUid: url.searchParams.get('itemUid')
        });
      } catch (error) {
        throw new BridgeError(400, error instanceof Error ? error.message : 'Item 식별자가 올바르지 않습니다.');
      }
      const item = await adapter.getItem(ref);
      sendJson(res, 200, { item: restrictWrites(item, repliesEnabled, writesEnabled) });
      return;
    }

    if (method === 'POST' && pathname === '/api/choice') {
      if (!repliesEnabled) {
        throw new BridgeError(403, '현재 USB 브리지는 읽기 전용 모드입니다.');
      }
      const body = await readJsonBody(req);
      let request;
      try {
        request = validateChoice(body);
      } catch (error) {
        throw new BridgeError(400, error instanceof Error ? error.message : '응답 요청이 올바르지 않습니다.');
      }
      sendJson(res, 200, await adapter.submitChoice(request));
      return;
    }

    if (method === 'POST' && pathname === '/api/status') {
      if (!writesEnabled) {
        throw new BridgeError(403, '현재 USB 브리지는 읽기 전용 모드입니다.');
      }
      const body = await readJsonBody(req);
      let request;
      try {
        request = validateStatus(body);
      } catch (error) {
        throw new BridgeError(400, error instanceof Error ? error.message : '상태 변경 요청이 올바르지 않습니다.');
      }
      sendJson(res, 200, await adapter.changeItemStatus(request));
      return;
    }

    throw new BridgeError(404, '지원하지 않는 USB 브리지 경로입니다.');
  }

  const server = createServer((req, res) => {
    // ADB forwarders can lose their socket while the phone still sees an established connection.
    res.setHeader('Connection', 'close');
    void handleRequest(req, res).catch(error => {
      if (res.writableEnded) return;
      if (error instanceof BridgeError) {
        sendJson(res, error.statusCode, { error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'USB 브리지 요청을 처리하지 못했습니다.';
      sendJson(res, 400, { error: message });
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to resolve USB bridge address.');
  }

  return {
    server,
    host: addr.address,
    port: addr.port,
    url: `http://127.0.0.1:${addr.port}`,
    mode: options.mode,
    writesEnabled,
    address: remoteAddress,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close(error => (error ? reject(error) : resolve()));
      })
  };
}
