export interface PairingOffer {
  endpoint: string;
  scope: 'runtime' | 'mobile';
  deviceToken: string;
  publicKeyB64: string;
}

interface RuntimeConnection {
  endpoint: string;
  hostPublicKeyB64: string;
  credential: { kind: 'token'; deviceToken: string };
}

type RuntimeResponse = { ok: true; result: unknown } | { ok: false; error: { code: string } };

export function parsePairingCode(code: string): PairingOffer | null;
export function pairedRuntimeConnectionFromOffer(offer: PairingOffer): RuntimeConnection;
export function exchangeRemotePairingTicket(options: {
  pairingCode: string;
  offer: PairingOffer;
  hostCapabilities: readonly string[];
  timeoutMs?: number;
}): Promise<string>;
export function sendRemoteRuntimeRequestOnSocket(
  connection: RuntimeConnection, method: string, params: object | undefined, timeout: number
): Promise<RuntimeResponse>;
