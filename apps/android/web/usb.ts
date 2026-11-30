import type {
  Bot,
  ChoiceRequest,
  Item,
  ItemPort,
  ListQuery,
  MutationResult,
  Page,
  Ref,
  StatusRequest
} from '../../../packages/core/src/index.ts';

export type UsbFetchResult = { status: number; body: string };
export type UsbFetch = (request: {
  url: string;
  method: 'GET' | 'POST';
  body?: string;
  token?: string;
}) => Promise<UsbFetchResult>;

export type UsbHealth = {
  ok: boolean;
  mode: 'demo' | 'live' | 'remote';
  writesEnabled: boolean;
  address: string;
};
class UsbTransportError extends Error {}

export function validateUsbPort(portInput: string | number): number {
  const port = typeof portInput === 'number' ? portInput : Number(String(portInput).trim());
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('USB 브리지 포트는 1024~65535 사이의 숫자여야 합니다.');
  }
  return port;
}

export class UsbBridgeAdapter implements ItemPort {
  private readonly baseUrl: string;

  constructor(
    private readonly usbFetch: UsbFetch,
    public readonly port: number,
    private readonly token?: string
  ) {
    validateUsbPort(port);
    this.baseUrl = `http://127.0.0.1:${port}`;
  }

  private async requestJson<T>(path: string, method: 'GET' | 'POST' = 'GET', body?: object): Promise<T> {
    let res: UsbFetchResult;
    try {
      const request = {
        url: `${this.baseUrl}${path}`,
        method,
        ...(body ? { body: JSON.stringify(body) } : {}),
        ...(this.token ? { token: this.token } : {})
      };
      res = await this.usbFetch(request).catch(error => {
        if (method === 'GET' && path !== '/api/health') return this.usbFetch(request);
        throw error;
      });
    } catch {
      throw new UsbTransportError(
        `USB 브리지(127.0.0.1:${this.port})에 연결할 수 없습니다. USB 케이블, 호스트의 'npm run bridge:usb' 및 'npm run bridge:adb -- ${this.port}' 실행 상태를 확인하세요.`
      );
    }
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(res.body) as Record<string, unknown>;
    } catch {
      throw new Error(`USB 브리지 응답 형식이 올바르지 않습니다 (${res.status}).`);
    }
    if (res.status < 200 || res.status >= 300) {
      const message = typeof parsed.error === 'string'
        ? parsed.error
        : `USB 브리지 요청에 실패했습니다 (${res.status}).`;
      throw new Error(message);
    }
    return parsed as T;
  }

  async checkHealth(): Promise<UsbHealth> {
    const health = await this.requestJson<UsbHealth>('/api/health');
    if (health?.ok !== true || typeof health.address !== 'string' || !health.address.trim()) {
      throw new Error('USB bridge health response is invalid.');
    }
    return health;
  }

  async listBots(): Promise<Bot[]> {
    return (await this.requestJson<{ bots: Bot[] }>('/api/bots')).bots;
  }

  async listItems(query: ListQuery): Promise<Page> {
    const params = new URLSearchParams({ botId: query.botId });
    if (query.status) params.set('status', query.status);
    if (query.cursor) params.set('cursor', query.cursor);
    return this.requestJson<Page>(`/api/items?${params.toString()}`);
  }

  async getItem(ref: Ref): Promise<Item> {
    const params = new URLSearchParams({ botId: ref.botId, itemUid: ref.itemUid });
    return (await this.requestJson<{ item: Item }>(`/api/item?${params.toString()}`)).item;
  }

  async submitChoice(request: ChoiceRequest): Promise<MutationResult> {
    return this.mutate('/api/choice', request);
  }

  async changeItemStatus(request: StatusRequest): Promise<MutationResult> {
    return this.mutate('/api/status', request);
  }

  private async mutate(path: string, request: ChoiceRequest | StatusRequest): Promise<MutationResult> {
    try {
      return await this.requestJson<MutationResult>(path, 'POST', request);
    } catch (error) {
      if (error instanceof UsbTransportError) return { kind: 'unknown', requestId: request.requestId };
      throw error;
    }
  }
}
