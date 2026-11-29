import {
  applyStaticTranslations,
  defaultLocale,
  getLocale,
  localeStorageKey,
  parseLocale,
  persistLocale,
  readStoredLocale,
  setLocale,
  t
} from '../../desktop/src/i18n.ts';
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
    const message = typeof payload.error === 'string' ? payload.error : t('web.requestError', { status: response.status });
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
  const userName = document.getElementById('web-user-name');
  const userRole = document.getElementById('web-user-role');
  const commandMenu = document.getElementById('command-menu');
  const viewSwitcher = document.querySelector<HTMLElement>('.view-switcher');
  const countPill = document.getElementById('count');

  if (authPanel) authPanel.hidden = true;
  if (mainEl) mainEl.hidden = false;
  if (commandMenu) commandMenu.hidden = false;
  if (viewSwitcher) viewSwitcher.hidden = false;
  if (countPill) countPill.hidden = false;
  if (userBar) userBar.hidden = false;
  if (userName) userName.textContent = status.username ?? '';
  if (userRole) userRole.dataset.i18n = status.role === 'owner' ? 'web.owner' : 'web.viewer';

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
    readOnly: !status.writesEnabled,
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

  void import('../../desktop/src/renderer.ts');
}

async function bootstrap(): Promise<void> {
  const authPanel = document.getElementById('web-auth-panel');
  const mainEl = document.querySelector('main');
  const commandMenu = document.getElementById('command-menu');
  const viewSwitcher = document.querySelector<HTMLElement>('.view-switcher');
  const countPill = document.getElementById('count');
  const badge = document.getElementById('demo-badge');
  const modeNote = document.getElementById('web-auth-mode');
  const loginForm = document.getElementById('web-login-form') as HTMLFormElement | null;
  const loginFeedback = document.getElementById('web-login-feedback');
  const logoutButton = document.getElementById('web-logout') as HTMLButtonElement | null;
  const languageButtons = document.querySelectorAll<HTMLButtonElement>('[data-web-lang]');
  let authMode: AuthStatus['mode'] | undefined;

  function translateSignIn(): void {
    applyStaticTranslations(document);
    if (badge) badge.textContent = t('badge.webAuth');
    if (modeNote) {
      modeNote.textContent = t(authMode === 'demo' ? 'web.modeDemo' : authMode === 'live' ? 'web.modeLive'
        : authMode === 'remote' ? 'web.modeRemote' : 'desc.webAuth');
    }
    languageButtons.forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.webLang === getLocale())));
  }

  function showSignIn(): void {
    translateSignIn();
    if (mainEl) mainEl.hidden = true;
    if (commandMenu) commandMenu.hidden = true;
    if (viewSwitcher) viewSwitcher.hidden = true;
    if (countPill) countPill.hidden = true;
    if (authPanel) authPanel.hidden = false;
  }

  languageButtons.forEach(btn => btn.addEventListener('click', () => {
    const locale = parseLocale(btn.dataset.webLang);
    if (!locale || appMounted) return;
    setLocale(locale);
    persistLocale(locale);
    translateSignIn();
  }));
  window.addEventListener('storage', event => {
    if (!appMounted && (event.key === localeStorageKey || event.key === null)) {
      setLocale(readStoredLocale() ?? defaultLocale);
      translateSignIn();
    }
  });
  translateSignIn();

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
    if (loginFeedback) loginFeedback.textContent = t('web.signingIn');
    try {
      const result = await apiJson<AuthStatus>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      if (loginFeedback) loginFeedback.textContent = '';
      mountApp(result);
    } catch (error) {
      if (loginFeedback) {
        loginFeedback.textContent = error instanceof Error ? error.message : t('web.loginError');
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
    authMode = status.mode;
    showSignIn();
  } catch (error) {
    if (loginFeedback) {
      loginFeedback.textContent = error instanceof Error ? error.message : t('web.statusError');
    }
    showSignIn();
  }
}

void bootstrap();
