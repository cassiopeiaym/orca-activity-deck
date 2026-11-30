import { DemoAdapter, type ItemPort } from '../../../packages/core/src/index.ts';
import { pairAndroid, type Dial, type SocketEvent } from './remote.ts';
import { UsbBridgeAdapter, validateUsbPort, type UsbFetch, type UsbFetchResult } from './usb.ts';

type Bridge = {
  postMessage(message: string): void;
  onmessage: ((event: MessageEvent<string>) => void) | null;
};
const bridge = (window as typeof window & {OrcaAndroidTransport?: Bridge}).OrcaAndroidTransport;
type NativeEvent =
  | SocketEvent
  | {kind: 'pairing'; value?: string}
  | {kind: 'usbSettings'; value?: string}
  | {kind: 'fullscreen'; value?: string}
  | {kind: 'usbResult'; value?: string};
const receivers = new Map<string, (event: NativeEvent) => void>();
if (bridge) {
  bridge.onmessage = ({data}) => {
    const event = JSON.parse(data) as NativeEvent & {id: string};
    receivers.get(event.id)?.(event);
  };
}
const dial: Dial = (endpoint, receive) => {
  if (!bridge) throw new Error('Android System WebView를 업데이트해 주세요.');
  const id = crypto.randomUUID();
  receivers.set(id, event => {
    if (event.kind === 'opened' || event.kind === 'text' || event.kind === 'failed') receive(event);
  });
  bridge.postMessage(JSON.stringify({kind: 'open', id, endpoint}));
  return {
    send: value => bridge.postMessage(JSON.stringify({kind: 'send', id, value})),
    close: () => {
      receivers.delete(id);
      bridge.postMessage(JSON.stringify({kind: 'close', id}));
    }
  };
};

const usbFetch: UsbFetch = request => {
  if (!bridge) return Promise.reject(new Error('Android System WebView를 업데이트해 주세요.'));
  return new Promise<UsbFetchResult>((resolve, reject) => {
    const id = crypto.randomUUID();
    const timeout = setTimeout(() => finish(new Error('USB 브리지 응답 시간이 초과되었습니다.')), 18_000);
    function finish(error: Error | null, result?: UsbFetchResult) {
      clearTimeout(timeout);
      receivers.delete(id);
      if (error) reject(error);
      else if (result) resolve(result);
    }
    receivers.set(id, event => {
      if (event.kind === 'usbResult' && event.value) {
        try {
          finish(null, JSON.parse(event.value) as UsbFetchResult);
        } catch {
          finish(new Error('USB 브리지 응답을 해석할 수 없습니다.'));
        }
      } else {
        finish(new Error('USB 브리지에 연결할 수 없습니다.'));
      }
    });
    try {
      bridge.postMessage(JSON.stringify({kind: 'usbFetch', id, ...request}));
    } catch {
      finish(new Error('USB 브리지 요청을 보낼 수 없습니다.'));
    }
  });
};

const queryMode = new URLSearchParams(location.search).get('mode');
const usbMode = !!bridge && queryMode === 'usb';
const remoteMode = !!bridge && queryMode === 'remote';
let active: ItemPort | undefined = (remoteMode || usbMode) ? undefined : new DemoAdapter();
let address: string | null = null;
let remembered = false;
let restoration: Promise<void> | undefined;
let usbRestoration: Promise<void> | undefined;
let usbTarget: UsbBridgeAdapter | undefined;
let usbGeneration = 0;

function nativeSetting(
  kind: 'loadPairing' | 'savePairing' | 'clearPairing' | 'loadUsbSettings' | 'saveUsbSettings' | 'getFullscreen' | 'setFullscreen',
  value?: string
): Promise<string | null> {
  const replyKind = kind.endsWith('Fullscreen') ? 'fullscreen' : kind.endsWith('UsbSettings') ? 'usbSettings' : 'pairing';
  if (!bridge) return Promise.resolve(null);
  return new Promise(resolve => {
    const id = crypto.randomUUID();
    const timeout = setTimeout(() => finish(null), 5_000);
    function finish(result: string | null) {
      clearTimeout(timeout);
      receivers.delete(id);
      resolve(result);
    }
    receivers.set(id, event => finish(event.kind === replyKind ? event.value ?? null : null));
    try { bridge.postMessage(JSON.stringify({kind, id, value})); }
    catch { finish(null); }
  });
}

if (bridge) {
  window.orcaFullscreen = {
    get: async () => (await nativeSetting('getFullscreen')) === 'true',
    set: async active => {
      const result = await nativeSetting('setFullscreen', String(active));
      if (result === null) throw new Error('Fullscreen request failed.');
      return result === 'true';
    }
  };
}

async function restorePairing() {
  const code = await nativeSetting('loadPairing');
  if (!code) return;
  try {
    const paired = await pairAndroid(code, dial, true);
    active = paired.adapter;
    window.orcaConnection.readOnly = !paired.adapter.canReply;
    address = paired.address;
    remembered = true;
  } catch {
    // A temporary network or credential failure leaves the connection form available.
  }
}

async function restoreUsbSettings(): Promise<void> {
  const generation = usbGeneration;
  const saved = await nativeSetting('loadUsbSettings');
  if (generation !== usbGeneration || saved === 'paused') return;
  remembered = true;
  try {
    const config = saved && JSON.parse(saved);
    if (config && typeof config.port === 'number' &&
        (config.token === undefined || typeof config.token === 'string' && config.token.length <= 256)) {
      usbTarget = new UsbBridgeAdapter(usbFetch, config.port, config.token);
      return;
    }
  } catch {
    // Replace an invalid local configuration with the standard port.
  }
  usbTarget = new UsbBridgeAdapter(usbFetch, 18765);
}

async function usbStatus() {
  await (usbRestoration ??= restoreUsbSettings());
  const target = usbTarget;
  const generation = usbGeneration;
  if (target) {
    let health;
    try {
      health = await target.checkHealth();
    } catch {
      // Keep the selected bridge so the next health check can reconnect.
    }
    if (usbGeneration === generation && usbTarget === target) {
      active = health ? target : undefined;
      address = health ? `${health.address} (USB :${target.port})` : null;
    }
  }
  return {address, remembered};
}

async function connectUsb(portInput: string | number, tokenInput?: string) {
  await (usbRestoration ??= restoreUsbSettings());
  const port = validateUsbPort(portInput);
  const token = tokenInput?.trim() || undefined;
  const candidate = new UsbBridgeAdapter(usbFetch, port, token);
  const generation = ++usbGeneration;
  const health = await candidate.checkHealth();
  if (usbGeneration !== generation) throw new Error('USB connection was superseded.');
  usbTarget = candidate;
  active = candidate;
  address = `${health.address} (USB :${port})`;
  remembered = await nativeSetting('saveUsbSettings', JSON.stringify({port, token})) === 'saved';
  return {address, remembered};
}

function adapter(): ItemPort {
  if (!active) throw new Error(usbMode ? '먼저 USB 브리지를 연결해 주세요.' : '먼저 Orca 서버를 연결해 주세요.');
  return active;
}
window.orcaDemo = {
  listBots: () => adapter().listBots(),
  listItems: query => adapter().listItems(query),
  getItem: ref => adapter().getItem(ref),
  submitChoice: request => adapter().submitChoice(request),
  changeItemStatus: request => adapter().changeItemStatus(request)
};
window.orcaConnection = {
  mode: usbMode ? 'usb' : remoteMode ? 'remote' : 'demo',
  readOnly: remoteMode,
  toggleMode: async () => {
    if (!bridge) return;
    const nextPage = new URL(location.href);
    nextPage.search = (remoteMode || usbMode) ? '' : '?mode=remote';
    location.replace(nextPage.href);
  },
  status: async () => {
    if (remoteMode) await (restoration ??= restorePairing());
    if (usbMode) return usbStatus();
    return {address, remembered};
  },
  ...(usbMode ? { connectUsb } : {}),
  ...(remoteMode ? {
    pair: async (code: string, endpointOverride?: string) => {
      await (restoration ??= restorePairing());
      if (address) return {address, remembered};
      const paired = await pairAndroid(code, dial, false, endpointOverride);
      active = paired.adapter;
      window.orcaConnection.readOnly = !paired.adapter.canReply;
      address = paired.address;
      remembered = await nativeSetting('savePairing', paired.savedCode) === 'saved';
      return {address, remembered};
    }
  } : {}),
  disconnect: async () => {
    active = undefined;
    address = null;
    remembered = false;
    if (usbMode) {
      ++usbGeneration;
      usbTarget = undefined;
      usbRestoration = Promise.resolve();
      await nativeSetting('saveUsbSettings', 'paused');
    }
    if (remoteMode) {
      window.orcaConnection.readOnly = true;
      await nativeSetting('clearPairing');
      restoration = Promise.resolve();
    }
  }
};

void import('../../desktop/src/renderer.ts').then(() => {
  const switchMode = document.getElementById('mode-switch');
  const usbSwitch = document.getElementById('usb-mode-switch');
  if (bridge) {
    if (switchMode) switchMode.hidden = false;
    if (usbSwitch) {
      usbSwitch.addEventListener('click', () => {
        const nextPage = new URL(location.href);
        nextPage.search = usbMode ? '?mode=remote' : '?mode=usb';
        location.replace(nextPage.href);
      });
      usbSwitch.hidden = false;
    }
  }

});
