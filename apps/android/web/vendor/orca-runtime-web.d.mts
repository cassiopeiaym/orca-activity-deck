export type PairingOffer = { endpoint: string; publicKeyB64: string; deviceToken: string; scope?: string };
export function parsePairingCode(code: string): PairingOffer | null;
export const WEB_PAIRED_E2EE_PRIMITIVES: unknown;
export function createPairedE2EEClientHandshake(options: {
  primitives: unknown; hostPublicKeyB64: string; framing: 'v2'; transport: 'direct'; v2TokenCapabilities: boolean;
}): {
  helloText(): string;
  acceptReadyText(text: string): string;
  sealAuth(token: {kind: 'token'; deviceToken: string}, options: {clientCapabilities: string[]}): Promise<string>;
  classifyAuthReply(text: string): {kind: string};
  channel: {sealText(text: string): string; openText(text: string): string | null};
};
export const RuntimeRpcEnvelopeSchema: {
  safeParse(input: unknown): {success: false} | {success: true; data: {_keepalive: true} |
    {id: string; ok: true; result: unknown} | {id: string; ok: false; error: {code: string}}};
};
