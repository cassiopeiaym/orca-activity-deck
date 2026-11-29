import type {
  Bot,
  ChoiceRequest,
  Item,
  ListQuery,
  MutationResult,
  Page,
  Ref,
  StatusRequest
} from '../../../packages/core/src/index.ts';

type AuthStatus = {
  authenticated: boolean;
  username?: string;
  role?: 'owner' | 'viewer';
  mode: 'demo' | 'remote' | 'live';
  address: string | null;
  writesEnabled: boolean;
  csrfToken?: string;
};

let csrfToken = '';
let appMounted = false;

async function apiJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.method === 'POST') {
    headers.set('Content-Type', 'application/json');
    if (csrfToken) headers.set('X-Orca-CSRF', csrfToken);
  }
  const response = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    headers
  });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    if (response.status === 401 && appMounted) {
      location.reload();
    }
    const message = typeof payload.error === 'string' ? payload.error : `요청에 실패했습니다 (${response.status}).`;
    throw new Error(message);
  }
  return payload as T;
}

function mountApp(status: AuthStatus): void {
  if (appMounted) return;
  appMounted = true;
  csrfToken = status.csrfToken ?? '';

  const authPanel = document.getElementById('web-auth-panel');
  const mainEl = document.querySelector('main');
  const userBar = document.getElementById('web-user-bar');
  const userLabel = document.getElementById('web-user-label');
  const refreshButton = document.getElementById('refresh');
  const settingsButton = document.getElementById('settings-open');
  const viewSwitcher = document.querySelector<HTMLElement>('.view-switcher');
  const countPill = document.getElementById('count');

  if (authPanel) authPanel.hidden = true;
  if (mainEl) mainEl.hidden = false;
  if (refreshButton) refreshButton.hidden = false;
  if (settingsButton) settingsButton.hidden = false;
  if (viewSwitcher) viewSwitcher.hidden = false;
  if (countPill) countPill.hidden = false;
  if (userBar) userBar.hidden = false;
  if (userLabel) {
    const roleText = status.role === 'owner' ? '소유자' : '읽기 전용';
    userLabel.textContent = `${status.username ?? ''} · ${roleText}`;
  }

  window.orcaDemo = {
    listBots: async () => (await apiJson<{ bots: Bot[] }>('/api/bots')).bots,
    listItems: async (query: ListQuery) => {
      const params = new URLSearchParams({ botId: query.botId });
      if (query.status) params.set('status', query.status);
      if (query.cursor) params.set('cursor', query.cursor);
      return apiJson<Page>(`/api/items?${params.toString()}`);
    },
    getItem: async (ref: Ref) => {
      const params = new URLSearchParams({ botId: ref.botId, itemUid: ref.itemUid });
      return (await apiJson<{ item: Item }>(`/api/item?${params.toString()}`)).item;
    },
    submitChoice: (request: ChoiceRequest) =>
      apiJson<MutationResult>('/api/choice', { method: 'POST', body: JSON.stringify(request) }),
    changeItemStatus: (request: StatusRequest) =>
      apiJson<MutationResult>('/api/status', { method: 'POST', body: JSON.stringify(request) })
  };

  const canPair = status.mode === 'remote' && status.role === 'owner';
  window.orcaConnection = {
    mode: status.mode,
    toggleMode: async () => {},
    status: async () => {
      if (canPair) return { address: status.address, remembered: true };
      const latest = await apiJson<AuthStatus>('/api/auth/status');
      if (!latest.authenticated) location.reload();
      return { address: latest.authenticated ? latest.address : null, remembered: true };
    },
    ...(canPair ? {
      pair: (code: string, endpointOverride?: string) =>
        apiJson<{ address: string | null; remembered: boolean }>('/api/connection/pair', {
          method: 'POST',
          body: JSON.stringify({ code, ...(endpointOverride ? { endpointOverride } : {}) })
        }),
      disconnect: async () => {
        await apiJson('/api/connection/disconnect', { method: 'POST', body: '{}' });
      }
    } : {})
  };

  void import('../../desktop/src/renderer.ts').then(() => {
    const hint = document.getElementById('mode-hint');
    if (hint && canPair) {
      hint.textContent = status.writesEnabled
        ? 'Widget 서버의 Orca 소유자 연결을 통해 조회·응답·상태 변경을 수행합니다.'
        : '현재 브라우저 세션은 읽기 전용입니다. 조회만 가능합니다.';
    }
  });
}

async function bootstrap(): Promise<void> {
  const authPanel = document.getElementById('web-auth-panel');
  const mainEl = document.querySelector('main');
  const refreshButton = document.getElementById('refresh');
  const loginForm = document.getElementById('web-login-form') as HTMLFormElement | null;
  const loginFeedback = document.getElementById('web-login-feedback');
  const logoutButton = document.getElementById('web-logout') as HTMLButtonElement | null;

  logoutButton?.addEventListener('click', () => {
    logoutButton.disabled = true;
    void apiJson('/api/auth/logout', { method: 'POST', body: '{}' })
      .catch(() => {})
      .finally(() => location.reload());
  });

  loginForm?.addEventListener('submit', async event => {
    event.preventDefault();
    const userInput = document.getElementById('web-username') as HTMLInputElement | null;
    const passInput = document.getElementById('web-password') as HTMLInputElement | null;
    const submitBtn = document.getElementById('web-login-submit') as HTMLButtonElement | null;
    if (!userInput || !passInput || !submitBtn) return;

    const username = userInput.value.trim();
    const password = passInput.value;
    passInput.value = '';
    submitBtn.disabled = true;
    if (loginFeedback) loginFeedback.textContent = '로그인 중…';
    try {
      const result = await apiJson<AuthStatus>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      if (loginFeedback) loginFeedback.textContent = '';
      mountApp(result);
    } catch (error) {
      if (loginFeedback) {
        loginFeedback.textContent = error instanceof Error ? error.message : '로그인에 실패했습니다.';
      }
    } finally {
      submitBtn.disabled = false;
    }
  });

  try {
    const status = await apiJson<AuthStatus>('/api/auth/status');
    if (status.authenticated) {
      mountApp(status);
      return;
    }
    const modeNote = document.getElementById('web-auth-mode');
    if (modeNote) {
      modeNote.textContent =
        status.mode === 'demo'
          ? '현재 서버는 DEMO(합성 데이터) 모드로 실행 중입니다.'
          : status.mode === 'live'
            ? '현재 서버는 로컬 Orca 읽기 전용 모드로 실행 중입니다.'
            : '현재 서버는 원격 Orca 중계 모드로 실행 중입니다.';
    }
    const settingsButton = document.getElementById('settings-open');
    const viewSwitcher = document.querySelector<HTMLElement>('.view-switcher');
    const countPill = document.getElementById('count');
    const badge = document.getElementById('demo-badge');
    const subtitle = document.getElementById('mode-description');
    if (badge) badge.textContent = 'WEB · HTTPS 로그인 필요';
    if (subtitle) subtitle.textContent = 'Widget 서버 계정으로 로그인해 Orca Launchpad에 접속하세요.';
    if (mainEl) mainEl.hidden = true;
    if (refreshButton) refreshButton.hidden = true;
    if (settingsButton) settingsButton.hidden = true;
    if (viewSwitcher) viewSwitcher.hidden = true;
    if (countPill) countPill.hidden = true;
    if (authPanel) authPanel.hidden = false;
  } catch (error) {
    if (loginFeedback) {
      loginFeedback.textContent = error instanceof Error ? error.message : '서버 상태를 확인할 수 없습니다.';
    }
    const settingsButton = document.getElementById('settings-open');
    const viewSwitcher = document.querySelector<HTMLElement>('.view-switcher');
    const countPill = document.getElementById('count');
    const badge = document.getElementById('demo-badge');
    const subtitle = document.getElementById('mode-description');
    if (badge) badge.textContent = 'WEB · HTTPS 로그인 필요';
    if (subtitle) subtitle.textContent = 'Widget 서버 계정으로 로그인해 Orca Launchpad에 접속하세요.';
    if (mainEl) mainEl.hidden = true;
    if (refreshButton) refreshButton.hidden = true;
    if (settingsButton) settingsButton.hidden = true;
    if (viewSwitcher) viewSwitcher.hidden = true;
    if (countPill) countPill.hidden = true;
    if (authPanel) authPanel.hidden = false;
  }
}

void bootstrap();
