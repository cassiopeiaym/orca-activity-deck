import {
  parsePairingCode,
  pairedRuntimeConnectionFromOffer,
  exchangeRemotePairingTicket,
  sendRemoteRuntimeRequestOnSocket,
  type PairingOffer
} from '../vendor/orca-runtime.cjs';
import { OrcaRequestRejected, RemoteOrcaAdapter } from './remote.ts';
import { array, record, text } from './response.ts';

const timeoutMs = 8_000;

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
    throw new Error('서버 주소 덮어쓰기에는 IP:포트 또는 호스트:포트만 입력할 수 있습니다.');
  }
  return `${parsed.protocol}//${parsed.host}/`;
}

function readOffer(input: string, endpointOverride?: string): PairingOffer {
  const offer = parsePairingCode(input);
  if (offer?.scope !== 'runtime') {
    const bare = diagnoseBareAddress(input);
    if (bare) {
      throw new Error(
        `IP 주소(${bare})만으로는 연결할 수 없습니다(Orca E2EE 공개키·일회용 티켓 필요). 서버에서 'orca-ide pair --address ${bare}' 또는 Orca Settings → Remote Orca Servers로 발급한 런타임 페어링 링크를 입력해 주세요.`
      );
    }
    throw new Error('Orca 런타임 페어링 링크를 입력해 주세요.');
  }
  const resolvedEndpoint = applyEndpointOverride(offer.endpoint, endpointOverride);
  const endpoint = new URL(resolvedEndpoint);
  if (!['ws:', 'wss:'].includes(endpoint.protocol) || endpoint.username || endpoint.password ||
      endpoint.hash || endpoint.search) {
    throw new Error('Orca 페어링 링크에 지원하지 않는 주소가 포함되어 있습니다.');
  }
  return { ...offer, endpoint: endpoint.href };
}

function encodeRawOffer(offer: PairingOffer): string {
  return `orca://pair?code=${Buffer.from(JSON.stringify(offer), 'utf8').toString('base64url')}`;
}

async function callRuntime(offer: PairingOffer, method: string, params?: object): Promise<unknown> {
  let response;
  const targetHost = new URL(offer.endpoint).host;
  try {
    response = await sendRemoteRuntimeRequestOnSocket(
      pairedRuntimeConnectionFromOffer(offer), method, params, timeoutMs
    );
  } catch {
    throw new Error(`Orca 연결을 확인해 주세요 (대상: ${targetHost}). Tailscale 연결, 서버 실행 상태와 포트를 확인하세요.`);
  }
  if (!response.ok) {
    if (response.error.code === 'item_changed') {
      throw new OrcaRequestRejected('질문이 Orca에서 변경되었습니다. 새로고침해 주세요.');
    }
    if (response.error.code === 'unauthorized') {
      throw new OrcaRequestRejected('Orca 인증이 만료됐거나 취소되었습니다.');
    }
    throw new OrcaRequestRejected('Orca가 요청을 거부했습니다.');
  }
  return response.result;
}

export type PairedOrca = { address: string; savedCode: string; adapter: RemoteOrcaAdapter };

export async function connectWithPairingCode(
  input: string,
  saved = false,
  endpointOverride?: string
): Promise<PairedOrca> {
  let offer = readOffer(input, endpointOverride);
  let code = endpointOverride?.trim() ? encodeRawOffer(offer) : input;
  let capabilities = array(record(await callRuntime(offer, 'status.get')).capabilities).map(text);
  if (!saved) {
    code = await exchangeRemotePairingTicket({ pairingCode: code, offer, hostCapabilities: capabilities, timeoutMs });
    const paired = readOffer(code);
    if (paired.deviceToken === offer.deviceToken || paired.endpoint !== offer.endpoint ||
        paired.publicKeyB64 !== offer.publicKeyB64) {
      throw new Error('새 기기 인증을 완료하지 못했습니다. 새 Orca 페어링 링크를 사용해 주세요.');
    }
    offer = paired;
    capabilities = array(record(await callRuntime(offer, 'status.get')).capabilities).map(text);
  }
  if (!capabilities.includes('bots.items.v1')) throw new Error('이 Orca 서버는 Bot Items를 지원하지 않습니다.');
  return {
    address: new URL(offer.endpoint).host,
    savedCode: code,
    adapter: new RemoteOrcaAdapter((method, params) => callRuntime(offer, method, params), capabilities)
  };
}
