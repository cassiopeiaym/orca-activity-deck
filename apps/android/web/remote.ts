import { RemoteOrcaAdapter, OrcaRequestRejected } from '../../../packages/orca-adapter/src/remote.ts';
import { array, record, text } from '../../../packages/orca-adapter/src/response.ts';
import {
  createPairedE2EEClientHandshake, parsePairingCode, RuntimeRpcEnvelopeSchema,
  WEB_PAIRED_E2EE_PRIMITIVES, type PairingOffer
} from './vendor/orca-runtime-web.mjs';

export type SocketEvent = {kind: 'opened'} | {kind: 'text'; value: string} | {kind: 'failed'};
export type Dial = (endpoint: string, receive: (event: SocketEvent) => void) => {
  send(frame: string): void;
  close(): void;
};

export function diagnoseBareAddress(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed || trimmed.toLowerCase().startsWith('orca://')) return null;
  if (/^(?:https?|wss?):\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname) return parsed.port ? parsed.host : `${parsed.hostname}:6768`;
    } catch {
      return null;
    }
  }
  const bareHostPort = /^(?:\[[0-9a-fA-F:]+\]|[0-9]{1,3}(?:\.[0-9]{1,3}){3}|[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)(?::([0-9]{1,5}))?$/;
  const match = bareHostPort.exec(trimmed);
  if (!match) return null;
  return match[1] ? trimmed : `${trimmed}:6768`;
}

export function applyEndpointOverride(endpointUrl: string, overrideHostPort?: string): string {
  const override = overrideHostPort?.trim();
  if (!override) return endpointUrl;
  const original = new URL(endpointUrl);
  const candidate = /^(?:wss?):\/\//i.test(override) ? override : `${original.protocol}//${override}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('서버 주소 덮어쓰기 형식이 올바르지 않습니다. 예: 100.64.1.20:6768');
  }
  const portNum = parsed.port ? Number(parsed.port) : (parsed.protocol === 'wss:' ? 443 : 80);
  if (!['ws:', 'wss:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password ||
      parsed.search || parsed.hash || (parsed.pathname !== '/' && parsed.pathname !== '') ||
      !Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
    throw new Error('서버 주소 덮어쓰기에는 IP:포트 또는 Tailscale 호스트:포트만 입력할 수 있습니다.');
  }
  return `${parsed.protocol}//${parsed.host}/`;
}

export function privateEndpoint(value: string): URL {
  const endpoint = new URL(value);
  const host = endpoint.hostname.toLowerCase();
  const isTailscaleIpv6 = host.startsWith('[') && host.endsWith(']') &&
    host.slice(1, -1).startsWith('fd7a:115c:a1e0:') && /^[0-9a-f:]{16,39}$/.test(host.slice(1, -1));
  const labels = host.split('.');
  const isTailscaleMagicDns = host.endsWith('.ts.net') && host.length <= 253 && labels.length >= 3 &&
    labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
  const octets = labels.length === 4 && labels.every(part => /^[0-9]{1,3}$/.test(part))
    ? labels.map(Number)
    : [];
  const [first, second] = octets;
  const privateIPv4 = octets.length === 4 && octets.every(octet => octet <= 255) && (first === 10 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168));
  if (!(privateIPv4 || isTailscaleMagicDns || isTailscaleIpv6) ||
      (endpoint.protocol !== 'ws:' && endpoint.protocol !== 'wss:') ||
      endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
      endpoint.pathname !== '/') {
    throw new Error('Tailscale(100.x.x.x, *.ts.net) 또는 사설망 IPv4 주소가 있는 Orca 링크가 필요합니다.');
  }
  return endpoint;
}

function callRuntime(dial: Dial, offer: PairingOffer, method: string, params?: object): Promise<unknown> {
  const id = crypto.randomUUID();
  const targetHost = new URL(offer.endpoint).host;
  const handshake = createPairedE2EEClientHandshake({
    primitives: WEB_PAIRED_E2EE_PRIMITIVES, hostPublicKeyB64: offer.publicKeyB64,
    framing: 'v2', transport: 'direct', v2TokenCapabilities: true
  });
  return new Promise((resolve, reject) => {
    let phase: 'open' | 'ready' | 'auth' | 'reply' | 'closed' = 'open';
    let socket: ReturnType<Dial> | undefined;
    const failed = () => finish(new Error(`Orca 연결을 확인해 주세요 (대상: ${targetHost}). Tailscale 연결과 서버 포트를 확인하세요.`));
    const timeout = setTimeout(failed, 10_000);

    function finish(error: Error | null, result?: unknown) {
      if (phase === 'closed') return;
      phase = 'closed';
      clearTimeout(timeout);
      try { socket?.close(); } catch { /* The native peer may have closed already. */ }
      if (error) reject(error);
      else resolve(result);
    }

    async function receive(event: SocketEvent) {
      if (phase === 'closed') return;
      if (event.kind === 'failed') return failed();
      if (event.kind === 'opened' && phase === 'open') {
        phase = 'ready';
        socket?.send(handshake.helloText());
        return;
      }
      if (event.kind !== 'text' || event.value.length > 8_388_608) return failed();
      if (phase === 'ready') {
        if (handshake.acceptReadyText(event.value) !== 'accepted') return failed();
        phase = 'auth';
        const auth = await handshake.sealAuth({kind: 'token', deviceToken: offer.deviceToken},
          {clientCapabilities: ['bots.item-waiting.v1']});
        if (phase === 'auth') socket?.send(auth);
        return;
      }
      const plaintext = handshake.channel.openText(event.value);
      if (plaintext === null) return failed();
      if (phase === 'auth') {
        if (handshake.classifyAuthReply(plaintext).kind !== 'authenticated') {
          return finish(new OrcaRequestRejected('Orca가 기기 인증을 거부했습니다.'));
        }
        phase = 'reply';
        socket?.send(handshake.channel.sealText(JSON.stringify({id, method, params, deviceToken: offer.deviceToken})));
        return;
      }
      const envelope = RuntimeRpcEnvelopeSchema.safeParse(JSON.parse(plaintext));
      if (!envelope.success || phase !== 'reply') return failed();
      if ('_keepalive' in envelope.data) return;
      if (envelope.data.id !== id) return failed();
      if (envelope.data.ok) return finish(null, envelope.data.result);
      return finish(new OrcaRequestRejected('Orca가 요청을 거부했습니다.'));
    }

    try {
      socket = dial(offer.endpoint, message => { void receive(message).catch(failed); });
    } catch {
      failed();
    }
  });
}

export async function pairAndroid(code: string, dial: Dial, restoring = false, endpointOverride?: string) {
  let payload = code.trim();
  // Decode the link in the WebView before handing the encoded offer to the runtime parser.
  if (/^orca:\/\/pair\/?(?=[?#]|$)/i.test(payload)) {
    const link = new URL(payload);
    payload = link.searchParams.get('code') || link.hash.slice(1);
  }
  const offer = parsePairingCode(payload);
  if (offer?.scope !== 'runtime') {
    const bare = diagnoseBareAddress(code);
    if (bare) {
      throw new Error(
        `IP 주소(${bare})만으로는 연결할 수 없습니다(Orca E2EE 공개키·일회용 티켓 필요). 서버에서 'orca-ide pair --address ${bare}' 또는 Orca Settings → Remote Orca Servers로 발급한 런타임 페어링 링크를 입력해 주세요.`
      );
    }
    throw new Error('Orca 런타임 페어링 링크를 입력해 주세요.');
  }
  const resolved = applyEndpointOverride(offer.endpoint, endpointOverride);
  const endpoint = privateEndpoint(resolved);
  const getCapabilities = async (credential: PairingOffer) =>
    array(record(await callRuntime(dial, credential, 'status.get')).capabilities).map(text);
  const access = {...offer, endpoint: endpoint.href};
  const capabilities = await getCapabilities(access);
  if (!capabilities.includes('bots.items.v1') ||
      (!restoring && !capabilities.includes('pairing.ticket-exchange.v1'))) {
    throw new Error('이 Orca 서버는 기기 등록과 Bot Items 조회를 지원하지 않습니다.');
  }

  let credential = access;
  let confirmedCapabilities = capabilities;
  let savedCode = code;
  if (!restoring) {
    const deviceToken = Array.from(crypto.getRandomValues(new Uint8Array(24)),
      byte => byte.toString(16).padStart(2, '0')).join('');
    await callRuntime(dial, access, 'pairing.exchangeTicket', {deviceToken});
    credential = {...access, deviceToken};
    confirmedCapabilities = await getCapabilities(credential);
    const bytes = new TextEncoder().encode(JSON.stringify(credential));
    savedCode = btoa(String.fromCharCode(...bytes));
  }
  const adapter = new RemoteOrcaAdapter((method, params) =>
    callRuntime(dial, credential, method, params), confirmedCapabilities, {repliesOnly: true});
  return {address: endpoint.host, adapter, savedCode};
}
