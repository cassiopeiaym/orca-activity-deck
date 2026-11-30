import { Controller, type ViewState } from './controller.ts';
import { buildFlowGraph, type FlowEdge, type FlowStep } from './flow-graph.ts';
import { itemKey, waitingNoteLimit } from '../../../packages/core/src/index.ts';
import type { Bot, HandoffLink, ItemPort, Item, Ref, Status } from '../../../packages/core/src/index.ts';
import type { RemoteStatus } from './remote-session.ts';
import {
  applyStaticTranslations,
  defaultLocale,
  formatLocaleTime,
  getLocale,
  localeStorageKey,
  parseLocale,
  persistLocale,
  readStoredLocale,
  setLocale,
  statusText,
  t,
  type Locale
} from './i18n.ts';

declare global {
  interface Window {
    orcaDemo: ItemPort;
    orcaLanguage?: { load(): Promise<Locale | undefined>; save(locale: Locale): Promise<void> };
    orcaFullscreen?: {
      get(): Promise<boolean>;
      set(active: boolean): Promise<boolean | void>;
      onChange?(callback: (active: boolean) => void): void;
    };
    orcaConnection: {
      mode: 'demo' | 'remote' | 'live' | 'usb';
      toggleMode(): Promise<void>;
      status(): Promise<RemoteStatus>;
      pair?(code: string, endpointOverride?: string): Promise<RemoteStatus>;
      connectUsb?(port: string, token: string): Promise<RemoteStatus>;
      disconnect?(): Promise<void>;
      readOnly?: boolean;
    };
  }
}

const VIEW_STORAGE_KEY = 'orca.widget.view';
const connection = window.orcaConnection;
const { mode } = connection;
const requiresConnection = mode === 'remote' || mode === 'usb';
const waitsForOwner = mode === 'remote' && !connection.pair;
let connected = !requiresConnection;
let checkViewerConnection: (() => Promise<void>) | undefined;
let checkUsbConnection: ((refresh?: boolean) => Promise<void>) | undefined;
let usbInterrupted = false;
let activeConnection: RemoteStatus | null = null;
const controller = new Controller(window.orcaDemo);

const el = (id: string): HTMLElement => {
  const element = document.getElementById(id);
  if (!element) throw Error(`Missing ${id}`);
  return element;
};

if (navigator.userAgent.includes('Electron/') && /Macintosh|Mac OS X/i.test(navigator.userAgent)) {
  document.body.classList.add('platform-mac');
}

const botFilter = el('bot-filter') as HTMLSelectElement;
const statusFilter = el('status-filter') as HTMLSelectElement;
const itemsEl = el('items');
const detailEl = el('detail');
const detailPanel = el('detail-panel') as HTMLDialogElement;
const detailCloseBtn = el('detail-close') as HTMLButtonElement;
const modeSwitch = el('mode-switch') as HTMLButtonElement;
const usbModeSwitch = document.getElementById('usb-mode-switch') as HTMLButtonElement | null;
const disconnectButton = el('disconnect-button') as HTMLButtonElement;
let disconnecting = false;
const settingsPanel = el('settings-panel');
const settingsOpenBtn = el('settings-open') as HTMLButtonElement;
const settingsCloseBtn = el('settings-close') as HTMLButtonElement;
const commandMenu = el('command-menu') as HTMLDetailsElement;
const menuToggle = el('command-menu-toggle');
const fullscreenButton = el('fullscreen-toggle') as HTMLButtonElement;
const nativeFullscreen = window.orcaFullscreen;
let fullscreenActive = false;
const onboardingBanner = el('onboarding-banner');
const onboardingDemoBtn = el('onboarding-demo-btn') as HTMLButtonElement;
const workspaceShell = el('workspace-shell');
const deckViewEl = el('deck-view');
const flowViewEl = el('flow-view');
const flowCountEl = el('flow-count');
const flowStageEl = el('flow-stage');
const flowDiagramEl = el('flow-diagram');
const flowSvgEl = document.querySelector<SVGSVGElement>('#flow-svg')!;
const flowStepsEl = el('flow-steps');
const flowEmptyEl = el('flow-empty');
const flowUnlinkedSection = el('flow-unlinked');
const flowUnlinkedEl = el('flow-unlinked-items');
const viewDeckBtn = el('view-deck-btn') as HTMLButtonElement;
const viewFlowBtn = el('view-flow-btn') as HTMLButtonElement;
const handoffsOnlyBtn = el('flow-handoffs-only') as HTMLButtonElement;

let lastFocusedPadKey: string | null = null;
let replySelection: { item: string; questionId: string; choiceId: string; label: string } | undefined;
let activeView: 'deck' | 'flow' = readStoredView();
let handoffsOnly = false;

let activeFlowEdges: FlowEdge[] = [];

const statusRank: Record<Status, number> = {
  needs_you: 0,
  in_progress: 1,
  waiting: 2,
  planned: 3,
  closed: 4
};

function readStoredView(): 'deck' | 'flow' {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(VIEW_STORAGE_KEY) : null;
    if (saved === 'flow' || saved === 'deck') return saved;
  } catch {
    // Ignore storage access errors.
  }
  return 'deck';
}

const node = (tag: string, className?: string, value?: string): HTMLElement => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
};

const shortTime = (value: string) => {
  const date = new Date(value);
  return `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
};

let renderedDetail: { detail: Item | null; detailLoading: boolean; detailError: string; pending: boolean; usbInterrupted: boolean; locale: Locale } | undefined;

function syncModeChrome(): void {
  const badge = el('demo-badge');
  const stateLabel = el('settings-connection-state');
  const desc = el('mode-description');
  const hint = el('mode-hint');
  detailCloseBtn.textContent = t('action.close');
  const backBtn = document.getElementById('back-to-items');
  if (backBtn) backBtn.textContent = t('action.close');

  if (mode === 'demo') {
    document.title = `Orca Activity Deck — ${t('badge.demo')}`;
    badge.textContent = t('badge.demo');
    stateLabel.textContent = t('state.demo');
    desc.textContent = t('desc.demo');
    hint.textContent = t('hint.demo');
    modeSwitch.textContent = t('action.openRemote');
  } else if (mode === 'live') {
    document.title = `Orca Activity Deck — ${t('state.live')}`;
    badge.textContent = t('badge.live');
    badge.dataset.state = 'connected';
    stateLabel.textContent = t('state.live');
    desc.textContent = t('desc.live');
    hint.textContent = t('hint.live');
    modeSwitch.textContent = t('action.openRemote');
  } else {
    document.title = `Orca Activity Deck — ${t(mode === 'usb' ? 'state.usbWaiting' : 'state.remoteWaiting')}`;
    modeSwitch.textContent = t('action.openDemo');
    const usb = mode === 'usb';
    if (usbInterrupted) {
      badge.textContent = t('badge.usbReconnecting');
      badge.dataset.state = 'waiting';
      stateLabel.textContent = t('state.usbReconnecting');
      desc.textContent = t('desc.usbReconnecting');
    } else if (activeConnection?.address) {
      badge.textContent = t(usb ? 'badge.usbConnected' : 'badge.remoteConnected');
      badge.dataset.state = 'connected';
      stateLabel.textContent = t(usb ? 'state.usbConnected' : 'state.remoteConnected', { address: activeConnection.address });
      desc.textContent = activeConnection.address;
    } else {
      badge.textContent = t(usb ? 'badge.usbWaiting' : 'badge.remoteWaiting');
      badge.dataset.state = 'waiting';
      stateLabel.textContent = t(usb ? 'state.usbWaiting' : 'state.remoteWaiting');
      desc.textContent = t(usb ? 'desc.usbWaiting' : waitsForOwner ? 'desc.viewerWaiting' : 'desc.remoteWaiting');
    }
    hint.textContent = t(usb ? 'hint.usb' : waitsForOwner ? 'hint.viewer'
      : usbModeSwitch ? (connection.readOnly ? 'hint.androidRemote' : 'hint.androidReplies')
      : connection.readOnly ? 'hint.webReadOnly'
      : window.location.protocol === 'file:' ? 'hint.remote' : 'hint.webOwner');
    if (activeConnection && !activeConnection.remembered && !usbInterrupted) hint.textContent += t('hint.ephemeral');
  }
  if (usbModeSwitch) usbModeSwitch.textContent = t(mode === 'usb' ? 'action.openRemote' : 'action.usbBridge');

  if (settingsPanel.dataset.presentation === 'onboarding') {
    el('settings-eyebrow').textContent = waitsForOwner ? 'ORCA WEB' : t('onboarding.eyebrow');
    el('settings-title').textContent = t(mode === 'usb' ? 'onboarding.usbTitle' : waitsForOwner ? 'onboarding.viewerTitle' : 'onboarding.title');
  } else {
    el('settings-eyebrow').textContent = t('settings.eyebrow');
    el('settings-title').textContent = t('settings.title');
  }
}

function applyLanguage(locale: Locale): void {
  setLocale(locale);
  applyStaticTranslations(document, locale);
  document.querySelectorAll<HTMLButtonElement>('[data-set-lang]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.setLang === locale));
  });
  handoffsOnlyBtn.textContent = t(handoffsOnly ? 'action.allFlows' : 'action.handoffsOnly');
  showFullscreen(fullscreenActive);
  syncModeChrome();
  renderedDetail = undefined;
  render(controller.state);
}

function setActiveView(view: 'deck' | 'flow'): void {
  activeView = view;
  document.body.dataset.view = view;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(VIEW_STORAGE_KEY, view);
  } catch {
    // Ignore storage failures.
  }
  const isFlow = view === 'flow';
  deckViewEl.hidden = isFlow;
  flowViewEl.hidden = !isFlow;
  handoffsOnlyBtn.hidden = !isFlow;
  viewDeckBtn.setAttribute('aria-selected', String(!isFlow));
  viewFlowBtn.setAttribute('aria-selected', String(isFlow));
  if (isFlow) renderFlow(controller.state);
}

viewDeckBtn.addEventListener('click', () => setActiveView('deck'));
viewFlowBtn.addEventListener('click', () => setActiveView('flow'));
handoffsOnlyBtn.addEventListener('click', () => {
  handoffsOnly = !handoffsOnly;
  handoffsOnlyBtn.setAttribute('aria-pressed', String(handoffsOnly));
  handoffsOnlyBtn.textContent = handoffsOnly ? t('action.allFlows') : t('action.handoffsOnly');
  renderFlow(controller.state);
});

function selectSettingsTab(tabName: 'connection' | 'display' | 'diagnostics'): void {
  document.querySelectorAll<HTMLButtonElement>('.settings-tab').forEach(btn => {
    const active = btn.dataset.tab === tabName;
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll<HTMLElement>('.settings-tab-panel').forEach(panel => {
    panel.hidden = panel.id !== `tab-${tabName}`;
  });
}

function showOnboardingView(): void {
  settingsPanel.dataset.presentation = 'onboarding';
  settingsPanel.hidden = false;
  onboardingBanner.hidden = mode === 'usb' || waitsForOwner;
  onboardingDemoBtn.hidden = mode === 'usb' || waitsForOwner;
  settingsCloseBtn.hidden = true;
  workspaceShell.hidden = true;
  syncModeChrome();
  selectSettingsTab('connection');
}

function showBoardView(): void {
  settingsPanel.dataset.presentation = 'modal';
  settingsPanel.hidden = true;
  onboardingBanner.hidden = true;
  onboardingDemoBtn.hidden = true;
  settingsCloseBtn.hidden = false;
  workspaceShell.hidden = false;
  el('settings-eyebrow').textContent = t('settings.eyebrow');
  el('settings-title').textContent = t('settings.title');

}

function openSettingsModal(tab: 'connection' | 'display' | 'diagnostics' = 'connection'): void {
  if (!connected && requiresConnection) {
    showOnboardingView();
    selectSettingsTab(tab);
    return;
  }
  settingsPanel.dataset.presentation = 'modal';
  settingsPanel.hidden = false;
  settingsCloseBtn.hidden = false;
  selectSettingsTab(tab);
}

function closeSettingsModal(): void {
  settingsPanel.hidden = true;
  menuToggle.focus();
}

function closeDetailModal(restoreFocus: boolean): void {
  detailPanel.close();
  replySelection = undefined;
  delete detailPanel.dataset.status;
  controller.clearSelection();
  if (restoreFocus && lastFocusedPadKey) {
    const key = CSS.escape(lastFocusedPadKey);
    const pad = activeView === 'flow'
      ? flowElements.get(lastFocusedPadKey)
      : itemsEl.querySelector<HTMLButtonElement>(`[data-item-key="${key}"]`);
    (pad ?? statusFilter).focus({ preventScroll: true });
  }
  lastFocusedPadKey = null;
}

function openDetailModal(status?: Status): void {
  if (status) detailPanel.dataset.status = status;
  else delete detailPanel.dataset.status;
  detailPanel.showModal();
}

detailCloseBtn.addEventListener('click', () => closeDetailModal(true));
detailPanel.addEventListener('cancel', event => {
  event.preventDefault();
  closeDetailModal(true);
});
detailPanel.addEventListener('click', event => {
  if (event.target === detailPanel) closeDetailModal(true);
});

settingsOpenBtn.addEventListener('click', () => {
  openSettingsModal('connection');
  el('tab-btn-connection').focus();
});
settingsCloseBtn.addEventListener('click', () => {
  if (connected || !requiresConnection) closeSettingsModal();
});
settingsPanel.addEventListener('click', event => {
  if (event.target === settingsPanel && (connected || !requiresConnection)) {
    closeSettingsModal();
  }
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || detailPanel.open) return;
  if (commandMenu.open) {
    commandMenu.open = false;
    menuToggle.focus();
    return;
  }
  if (!settingsPanel.hidden && (connected || !requiresConnection)) {
    closeSettingsModal();
  }
});
commandMenu.addEventListener('click', event => {
  const button = event.target instanceof Element ? event.target.closest('button') : null;
  if (!button) return;
  commandMenu.open = false;
  if (button !== settingsOpenBtn) menuToggle.focus();
});
document.addEventListener('click', event => {
  if (event.target instanceof Node && !commandMenu.contains(event.target)) commandMenu.open = false;
});

function showFullscreen(active: boolean): void {
  fullscreenActive = active;
  document.body.classList.toggle('window-fullscreen', active);
  fullscreenButton.setAttribute('aria-pressed', String(active));
  fullscreenButton.textContent = t(active ? 'action.exitFullscreen' : 'action.enterFullscreen');
}

if (nativeFullscreen) {
  fullscreenButton.hidden = false;
  nativeFullscreen.onChange?.(showFullscreen);
  void nativeFullscreen.get().then(showFullscreen).catch(console.error);
} else if (document.fullscreenEnabled) {
  fullscreenButton.hidden = false;
  document.addEventListener('fullscreenchange', () => showFullscreen(!!document.fullscreenElement));
}
fullscreenButton.addEventListener('click', async () => {
  fullscreenButton.disabled = true;
  try {
    if (nativeFullscreen) {
      const active = await nativeFullscreen.set(!fullscreenActive);
      if (typeof active === 'boolean') showFullscreen(active);
    } else if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    }
  } catch {
    el('error').textContent = t('action.fullscreenUnavailable');
  } finally {
    fullscreenButton.disabled = false;
  }
});
document.querySelectorAll<HTMLButtonElement>('.settings-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab as 'connection' | 'display' | 'diagnostics';
    if (tab) selectSettingsTab(tab);
  });
});
onboardingDemoBtn.addEventListener('click', () => modeSwitch.click());

let languageChosen = false;
document.querySelectorAll<HTMLButtonElement>('[data-set-lang]').forEach(btn => {
  btn.addEventListener('click', () => {
    const next = parseLocale(btn.dataset.setLang);
    if (!next) return;
    languageChosen = true;
    applyLanguage(next);
    persistLocale(next);
    void window.orcaLanguage?.save(next).catch(console.error);
  });
});

document.querySelectorAll<HTMLButtonElement>('[data-set-pad-size]').forEach(btn => {
  btn.addEventListener('click', () => {
    const size = btn.dataset.setPadSize ?? 'normal';
    document.body.dataset.padSize = size;
    document.querySelectorAll<HTMLButtonElement>('[data-set-pad-size]').forEach(other => {
      other.setAttribute('aria-pressed', String(other === btn));
    });
  });
});
document.querySelectorAll<HTMLButtonElement>('[data-set-glow]').forEach(btn => {
  btn.addEventListener('click', () => {
    const glow = btn.dataset.setGlow ?? 'neon';
    document.body.dataset.glow = glow;
    document.querySelectorAll<HTMLButtonElement>('[data-set-glow]').forEach(other => {
      other.setAttribute('aria-pressed', String(other === btn));
    });
  });
});

function sortDeckItems(items: Item[]): Item[] {
  return [...items].sort((a, b) => {
    const rankDiff = statusRank[a.status] - statusRank[b.status];
    if (rankDiff !== 0) return rankDiff;
    if (a.status === 'needs_you' && b.status === 'needs_you') {
      return (a.question?.createdAt ?? a.updatedAt).localeCompare(b.question?.createdAt ?? b.updatedAt);
    }
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

function resolveBotName(botId: string, bots: Bot[]): string {
  return bots.find(b => b.id === botId)?.name ?? botId;
}

function buildFlowTraceCard(item: Item, state: ViewState): HTMLElement | null {
  const hasTrace = !!(item.sessionTitle || item.handoffFrom || (item.handoffTo && item.handoffTo.length));
  if (!hasTrace) return null;

  const card = node('div', 'detail-trace-card');
  card.append(node('h4', '', t('detail.sessionHeading')));

  if (item.sessionTitle) {
    const row = node('div', 'trace-row');
    row.append(node('span', 'trace-label', t('detail.sessionLabel')), node('strong', 'trace-session-title', item.sessionTitle));
    card.append(row);
  }

  const addLinkRow = (label: string, direction: 'in' | 'out', link: HandoffLink) => {
    const row = node('div', 'trace-row');
    row.append(node('span', 'trace-label', label));
    const targetName = resolveBotName(link.botId, state.bots);
    const linkedItem = link.itemUid
      ? state.items.find(candidate => candidate.botId === link.botId && candidate.itemUid === link.itemUid)
      : undefined;
    const chipText = [
      direction === 'out' ? `→ ${targetName}` : `← ${targetName}`,
      linkedItem ? `#${linkedItem.displayNumber} ${linkedItem.title}` : link.sessionTitle ?? '',
      link.summary ? `· ${link.summary}` : ''
    ].filter(Boolean).join(' ');

    if (linkedItem) {
      const jump = node('button', 'trace-chip', chipText) as HTMLButtonElement;
      jump.type = 'button';
      jump.dataset.direction = direction;
      jump.addEventListener('click', () => {
        lastFocusedPadKey = itemKey(linkedItem);
        openDetailModal(linkedItem.status);
        void controller.select(linkedItem.botId, linkedItem.itemUid).catch(error => {
          el('notice').textContent = String(error);
        });
      });
      row.append(jump);
    } else {
      const badge = node('span', 'trace-chip static', chipText);
      badge.dataset.direction = direction;
      row.append(badge);
    }
    card.append(row);
  };

  if (item.handoffFrom) addLinkRow(t('detail.handoffFrom'), 'in', item.handoffFrom);
  for (const target of item.handoffTo ?? []) addLinkRow(t('detail.handoffTo'), 'out', target);
  return card;
}

function statusForm(item: Item, locked: boolean): HTMLFormElement {
  const form = document.createElement('form');
  form.id = 'item-status-form';
  const title = node('h4', '', item.demo ? t('detail.demoStatusHeading') : t('detail.statusHeading'));
  const statusLabelEl = document.createElement('label');
  statusLabelEl.htmlFor = 'status-transition';
  statusLabelEl.textContent = t('detail.nextStatus');
  const target = document.createElement('select');
  target.id = 'status-transition';
  target.required = true;
  target.disabled = locked;
  target.add(new Option(t('detail.selectStatus'), ''));
  for (const transition of item.allowedTransitions) {
    target.add(new Option(transition === 'closed' ? t('status.doneAction') : statusText(transition), transition));
  }
  const noteLabel = document.createElement('label');
  noteLabel.htmlFor = 'status-note';
  noteLabel.textContent = t('detail.waitingNoteLabel');
  const note = document.createElement('input');
  note.id = 'status-note';
  note.type = 'text';
  note.maxLength = waitingNoteLimit;
  note.disabled = locked;
  const button = document.createElement('button');
  button.className = 'secondary';
  button.type = 'submit';
  button.textContent = t('action.applyStatus');

  function updateFields() {
    const waiting = target.value === 'waiting';
    noteLabel.hidden = note.hidden = !waiting;
    note.required = waiting;
    button.disabled = locked || !target.value;
  }
  target.addEventListener('change', updateFields);
  updateFields();
  form.append(title, statusLabelEl, target, noteLabel, note, button);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const transition = item.allowedTransitions.find(value => value === target.value);
    if (!locked && transition) {
      void controller.changeStatus(transition, note.value).catch(error => { el('notice').textContent = String(error); });
    }
  });
  return form;
}

function readDetail(ref: Ref): void {
  void controller.select(ref.botId, ref.itemUid).catch(() => {});
}

function renderReply(item: Item, locked: boolean, pending: boolean): HTMLElement {
  const question = item.question!;
  const canSubmit = question.kind === 'single' && item.status === 'needs_you' && item.capabilities.submitChoice;
  const key = itemKey(item);
  const group = node('fieldset', 'reply-question');
  const options = node('div', 'reply-options');
  group.append(node('legend', '', question.prompt), options);
  const form = node('form', 'reply-form') as HTMLFormElement;
  const submit = node('button', 'primary reply-submit', pending ? t('action.sending') : t('action.sendReply')) as HTMLButtonElement;
  submit.type = 'submit';
  for (const choice of question.choices) {
    const card = node(canSubmit ? 'label' : 'div', canSubmit ? 'choice' : 'choice choice-display');
    const copy = node('span', 'choice-copy');
    copy.append(node('strong', '', choice.label));
    if (choice.description) copy.append(node('small', '', choice.description));
    if (canSubmit) {
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'choice';
      radio.value = choice.id;
      radio.required = true;
      radio.disabled = locked || pending;
      radio.checked = replySelection?.item === key && replySelection.questionId === question.id &&
        replySelection.choiceId === choice.id && replySelection.label === choice.label;
      radio.addEventListener('change', () => {
        replySelection = { item: key, questionId: question.id, choiceId: choice.id, label: choice.label };
        submit.disabled = locked || pending;
      });
      card.append(radio);
    }
    card.append(copy);
    options.append(card);
  }
  if (!canSubmit) {
    const hint = question.kind !== 'single' ? 'detail.unsupportedPrompt'
      : mode === 'usb' ? 'detail.usbReadOnlyPrompt'
      : mode === 'live' ? 'detail.localReadOnlyPrompt'
      : connection.readOnly ? 'detail.connectionReadOnlyPrompt' : 'detail.readOnlyPrompt';
    group.append(node('p', 'hint', t(hint)));
    if (hint === 'detail.localReadOnlyPrompt') {
      const connect = node('button', 'secondary', t('action.openRemote')) as HTMLButtonElement;
      connect.type = 'button';
      connect.addEventListener('click', () => modeSwitch.click());
      group.append(connect);
    }
    return group;
  }
  submit.disabled = locked || pending || !options.querySelector('input:checked');
  form.append(group, submit);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const selected = form.querySelector<HTMLInputElement>('input[name="choice"]:checked');
    if (!submit.disabled && selected) {
      void controller.answer(selected.value).catch(error => { el('notice').textContent = String(error); });
    }
  });
  return form;
}

function renderDetail(state: ViewState): void {
  const { detail, detailRef, detailLoading, detailError, pending } = state;
  const locale = getLocale();
  if (detail) {
    detailPanel.dataset.status = detail.status;
  } else if (!detailLoading) {
    delete detailPanel.dataset.status;
  }
  if (
    renderedDetail &&
    renderedDetail.detail === detail &&
    renderedDetail.detailLoading === detailLoading &&
    renderedDetail.detailError === detailError &&
    renderedDetail.pending === pending &&
    renderedDetail.usbInterrupted === usbInterrupted &&
    renderedDetail.locale === locale
  ) return;
  renderedDetail = { detail, detailLoading, detailError, pending, usbInterrupted, locale };
  detailEl.replaceChildren();
  if (detailLoading) { detailEl.append(node('p', 'hint', t('detail.loading'))); return; }
  if (detailError && detailRef) {
    const message = node('p', 'hint', t('detail.unavailable'));
    message.setAttribute('role', 'alert');
    const retry = node('button', 'secondary', t('detail.retry')) as HTMLButtonElement;
    retry.type = 'button';
    retry.disabled = usbInterrupted;
    retry.addEventListener('click', () => readDetail(detailRef));
    detailEl.append(message, node('p', 'hint', detailError), retry);
  }
  const item = detail;
  if (!item) {
    if (detailError) return;
    const empty = node('div', 'empty-detail');
    empty.append(node('div', 'empty-pad-icon'), node('p', 'hint', t('detail.empty')));
    detailEl.append(empty);
    return;
  }
  const locked = controller.isLocked(item) || usbInterrupted || !!detailError;
  const statusPill = node('p', 'status', statusText(item.status));
  statusPill.dataset.status = item.status;
  detailEl.append(
    node('p', 'eyebrow', `${item.botId} · #${item.displayNumber} · ${item.demo ? 'DEMO' : 'ORCA'}`),
    node('h3', '', item.title),
    statusPill
  );
  if (item.question) detailEl.append(renderReply(item, locked, pending));
  detailEl.append(
    node('p', '', item.description),
    node('p', 'hint', t('detail.meta', { uid: item.itemUid, version: item.version, time: formatLocaleTime(item.updatedAt) }))
  );
  const traceCard = buildFlowTraceCard(item, state);
  if (traceCard) detailEl.append(traceCard);
  if (item.waitingNote) detailEl.append(node('p', 'waiting-note', t('detail.waitingReason', { note: item.waitingNote })));
  if (usbInterrupted) detailEl.append(node('p', 'hint', t('desc.usbReconnecting')));
  else if (locked && !pending) detailEl.append(node('p', 'hint', t('detail.locked')));
  if (item.capabilities.changeItemStatus && item.allowedTransitions.length &&
      (item.status !== 'needs_you' || !item.question)) {
    detailEl.append(statusForm(item, locked));
  }
  if (item.demo && item.status === 'closed') detailEl.append(node('p', 'hint', t('detail.closedDemo')));
}

function updateKpiStrip({ scopedItems, refreshedAt, partial }: ViewState): void {
  const counts: Record<Status, number> = { needs_you: 0, in_progress: 0, waiting: 0, planned: 0, closed: 0 };
  for (const item of scopedItems) counts[item.status]++;
  el('kpi-scope').textContent = t(partial ? 'kpi.partialScope' : 'kpi.scope');
  const formatCount = (count: number) => refreshedAt ? String(count) : '—';
  el('kpi-total').textContent = formatCount(scopedItems.length);
  el('kpi-needs').textContent = formatCount(counts.needs_you);
  el('kpi-progress').textContent = formatCount(counts.in_progress);
  el('kpi-waiting').textContent = formatCount(counts.waiting);
  el('kpi-planned').textContent = formatCount(counts.planned);
  el('kpi-closed').textContent = formatCount(counts.closed);
  document.querySelectorAll<HTMLButtonElement>('[data-quick-status]').forEach(chip => {
    chip.setAttribute('aria-pressed', String((chip.dataset.quickStatus ?? '') === statusFilter.value));
  });
}

const svgNamespace = 'http://www.w3.org/2000/svg';
const flowElements = new Map<string, HTMLElement>();

function highlightFlowStep(activeKey: string | null): void {
  const related = new Set([activeKey]);
  for (const edge of activeFlowEdges) {
    if (edge.from === activeKey || edge.to === activeKey) {
      related.add(edge.from);
      related.add(edge.to);
    }
  }
  for (const [key, element] of flowElements) {
    element.classList.toggle('is-dimmed', !!activeKey && !related.has(key));
  }
  for (const [index, element] of [...flowSvgEl.querySelectorAll('.flow-edge')].entries()) {
    const edge = activeFlowEdges[index];
    element.classList.toggle('is-dimmed', !!activeKey && edge?.from !== activeKey && edge?.to !== activeKey);
  }
}

function drawFlowConnectors(): void {
  flowSvgEl.replaceChildren();
  if (flowStageEl.hidden || flowViewEl.hidden || !activeFlowEdges.length) return;
  const bounds = flowDiagramEl.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  flowSvgEl.setAttribute('viewBox', `0 0 ${bounds.width} ${bounds.height}`);

  const defs = document.createElementNS(svgNamespace, 'defs');
  const marker = document.createElementNS(svgNamespace, 'marker');
  marker.setAttribute('id', 'flow-arrow');
  marker.setAttribute('viewBox', '0 0 8 8');
  marker.setAttribute('markerWidth', '7');
  marker.setAttribute('markerHeight', '7');
  marker.setAttribute('refX', '8');
  marker.setAttribute('refY', '4');
  marker.setAttribute('orient', 'auto');
  const arrow = document.createElementNS(svgNamespace, 'path');
  arrow.setAttribute('d', 'M 0 0 L 8 4 L 0 8 Z');
  marker.append(arrow);
  defs.append(marker);
  flowSvgEl.append(defs);

  const levels = [...flowDiagramEl.querySelectorAll('.flow-level')].map(level => level.getBoundingClientRect());
  for (const [index, edge] of activeFlowEdges.entries()) {
    const from = flowElements.get(edge.from)!;
    const to = flowElements.get(edge.to)!;
    const fromRect = from.getBoundingClientRect();
    const toRect = to.getBoundingClientRect();
    const fromLevel = Number(from.dataset.level);
    const toLevel = Number(to.dataset.level);
    const x1 = fromRect.left - bounds.left + fromRect.width / 2;
    const y1 = fromRect.bottom - bounds.top;
    const x2 = toRect.left - bounds.left + toRect.width / 2;
    const y2 = toRect.top - bounds.top;
    const exitY = levels[fromLevel]!.bottom - bounds.top + 13;
    const entryY = levels[toLevel]!.top - bounds.top - 13;
    let route: string;
    if (toLevel === fromLevel + 1 && x1 === x2) {
      route = `M ${x1} ${y1} V ${y2}`;
    } else if (toLevel === fromLevel + 1) {
      const midY = (exitY + entryY) / 2 + (index % 3 - 1) * 5;
      route = `M ${x1} ${y1} V ${midY} H ${x2} V ${y2}`;
    } else {
      // Bypass intermediate nodes and leave room for backward arrows.
      const offset = 7 + (index % 3) * 4;
      const sideX = toLevel > fromLevel ? bounds.width - offset : offset;
      route = `M ${x1} ${y1} V ${exitY} H ${sideX} V ${entryY} H ${x2} V ${y2}`;
    }
    const path = document.createElementNS(svgNamespace, 'path');
    path.setAttribute('class', 'flow-edge');
    path.setAttribute('d', route);
    path.setAttribute('marker-end', 'url(#flow-arrow)');
    path.dataset.from = edge.from;
    path.dataset.to = edge.to;
    if (edge.summary) {
      const title = document.createElementNS(svgNamespace, 'title');
      title.textContent = edge.summary;
      path.append(title);
    }
    flowSvgEl.append(path);
  }

  const focusedStep = (document.activeElement as HTMLElement | null)?.dataset.flowKey;
  if (focusedStep) highlightFlowStep(focusedStep);
}

function renderFlowStep(step: FlowStep<Item>, state: ViewState): HTMLElement {
  const botName = resolveBotName(step.botId, state.bots);
  if (step.kind === 'endpoint') {
    const label = step.direction === 'source' ? t('flow.fromBot', { bot: botName }) : t('flow.toBot', { bot: botName });
    const endpoint = node('div', 'flow-endpoint');
    endpoint.append(node('strong', '', label), node('span', '', t(step.outsideScope ? 'flow.outsideScope' : 'flow.unknownItem')));
    return endpoint;
  }

  const { item, key } = step;
  const button = document.createElement('button');
  button.className = 'flow-node';
  button.type = 'button';
  button.dataset.flowKey = key;
  button.dataset.status = item.status;
  button.setAttribute('aria-haspopup', 'dialog');
  const meta = node('span', 'flow-node-meta');
  const owner = node('span', 'flow-node-bot', botName);
  owner.title = botName;
  meta.append(owner, node('span', 'pad-number', `#${item.displayNumber}`));
  const status = node('span', 'flow-node-status', statusText(item.status));
  button.append(meta, node('strong', 'flow-node-title', item.title), status);
  const session = item.sessionTitle ?? state.bots.find(bot => bot.id === item.botId)?.sessions?.find(entry => entry.id === item.sessionId)?.title;
  if (session) {
    const sessionLabel = node('span', 'flow-node-session', session);
    sessionLabel.title = session;
    button.append(sessionLabel);
  }
  button.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') highlightFlowStep(key);
  });
  button.addEventListener('pointerleave', () => {
    highlightFlowStep(button === document.activeElement ? key : null);
  });
  button.addEventListener('focus', () => highlightFlowStep(key));
  button.addEventListener('blur', () => highlightFlowStep(null));
  button.addEventListener('click', () => {
    lastFocusedPadKey = key;
    openDetailModal(item.status);
    readDetail(item);
  });
  return button;
}

function renderFlow(state: ViewState): void {
  if (activeView !== 'flow') return;
  const { levels, unlinked, edges } = buildFlowGraph(state.items);
  const focusedStep = (document.activeElement as HTMLElement | null)?.dataset.flowKey;
  activeFlowEdges = edges;
  flowElements.clear();
  flowSvgEl.replaceChildren();
  flowStepsEl.replaceChildren();
  flowUnlinkedEl.replaceChildren();
  flowStageEl.hidden = !levels.length;
  flowUnlinkedSection.hidden = handoffsOnly || !unlinked.length;
  flowEmptyEl.hidden = state.loading || !!levels.length;
  flowEmptyEl.textContent = state.items.length ? t('flow.noHandoffs') : t('flow.noItems');
  flowCountEl.textContent = levels.length ? t('flow.handoffCount', { count: edges.length }) : '';

  for (const [index, steps] of levels.entries()) {
    const level = node('div', 'flow-level');
    for (const step of steps) {
      const element = renderFlowStep(step, state);
      element.dataset.level = String(index);
      flowElements.set(step.key, element);
      level.append(element);
    }
    flowStepsEl.append(level);
  }
  if (!flowUnlinkedSection.hidden) {
    for (const step of unlinked) {
      const element = renderFlowStep(step, state);
      flowElements.set(step.key, element);
      flowUnlinkedEl.append(element);
    }
  }
  if (focusedStep) flowElements.get(focusedStep)?.focus({ preventScroll: true });
  if (levels.length) requestAnimationFrame(drawFlowConnectors);
}

function render(state: ViewState): void {
  modeSwitch.disabled = state.pending || disconnecting;
  if (usbModeSwitch) usbModeSwitch.disabled = modeSwitch.disabled;
  disconnectButton.disabled = modeSwitch.disabled;
  const currentBot = botFilter.value;
  botFilter.replaceChildren(new Option(t('filter.allBots'), ''));
  for (const bot of state.bots) botFilter.add(new Option(bot.name, bot.id));
  botFilter.value = currentBot;

  updateKpiStrip(state);
  el('loading').textContent = state.loading ? (mode === 'demo' ? t('list.loadingDemo') : t('list.loadingLive')) : '';
  el('error').textContent = state.error;
  el('notice').textContent = state.notice;
  el('updated').textContent = state.refreshedAt
    ? `${t('list.lastSync', { time: shortTime(state.refreshedAt) })}${state.partial ? t('list.partial') : ''}`
    : '';
  el('count').textContent = state.refreshedAt
    ? t('list.count', { count: state.items.length })
    : t('list.countUnknown');

  renderDeck(state);
  renderFlow(state);
  renderDetail(state);
}

let deckPointer: number | undefined;
itemsEl.addEventListener('pointerdown', event => {
  if (event.target instanceof Element && event.target.closest('.item-row')) deckPointer ??= event.pointerId;
});
function finishDeckPointer(event: PointerEvent): void {
  if (event.pointerId !== deckPointer) return;
  // Wait until the click for this gesture has been dispatched before replacing cards.
  requestAnimationFrame(() => {
    if (event.pointerId !== deckPointer) return;
    deckPointer = undefined;
    renderDeck(controller.state);
  });
}
window.addEventListener('pointerup', finishDeckPointer);
window.addEventListener('pointercancel', finishDeckPointer);
window.addEventListener('blur', () => {
  if (deckPointer === undefined) return;
  deckPointer = undefined;
  renderDeck(controller.state);
});

function renderDeck(state: ViewState): void {
  if (deckPointer !== undefined) return;
  itemsEl.replaceChildren();
  if (!state.items.length && !state.loading) {
    itemsEl.append(node('p', 'hint', state.error ? t('list.noPrev') : t('list.empty')));
    return;
  }

  const botMap = new Map(state.bots.map(bot => [bot.id, bot.name]));
  const grouped = new Map<string, Item[]>();
  for (const item of state.items) {
    const bucket = grouped.get(item.botId);
    if (bucket) bucket.push(item);
    else grouped.set(item.botId, [item]);
  }

  const decks = [...grouped.entries()]
    .map(([botId, list]) => {
      const sorted = sortDeckItems(list);
      const needsCount = sorted.filter(x => x.status === 'needs_you').length;
      const latestAt = sorted.reduce((acc, item) => (item.updatedAt > acc ? item.updatedAt : acc), '');
      return { botId, botName: botMap.get(botId) ?? botId, items: sorted, needsCount, latestAt };
    })
    .sort((a, b) => {
      if (a.needsCount !== b.needsCount) return b.needsCount - a.needsCount;
      return b.latestAt.localeCompare(a.latestAt);
    });

  for (const deck of decks) {
    const section = node('section', 'bot-deck');
    section.dataset.botId = deck.botId;
    section.dataset.hasNeeds = String(deck.needsCount > 0);

    const head = node('div', 'bot-deck-head');
    const titleWrap = node('div', 'bot-deck-title');
    titleWrap.append(node('span', 'bot-led'), node('h3', '', deck.botName), node('span', 'bot-id-tag', deck.botId));

    const counters = node('div', 'bot-deck-counters');
    const byStatus: Partial<Record<Status, number>> = {};
    for (const item of deck.items) byStatus[item.status] = (byStatus[item.status] ?? 0) + 1;
    for (const status of ['needs_you', 'in_progress', 'waiting', 'planned', 'closed'] as Status[]) {
      const c = byStatus[status];
      if (!c) continue;
      const badge = node('span', 'deck-badge', `${statusText(status)} ${c}`);
      badge.dataset.status = status;
      counters.append(badge);
    }
    head.append(titleWrap, counters);

    const pads = node('div', 'bot-pads');
    for (const item of deck.items) {
      const button = node('button', 'item-row pad') as HTMLButtonElement;
      button.type = 'button';
      button.dataset.itemKey = itemKey(item);
      button.dataset.status = item.status;
      button.setAttribute('aria-label', `${deck.botName} #${item.displayNumber} ${item.title}`);
      button.setAttribute('aria-pressed', String(state.detail?.botId === item.botId && state.detail?.itemUid === item.itemUid));

      const top = node('div', 'pad-top');
      const statusPill = node('span', 'pad-status-pill');
      statusPill.append(node('span', 'pad-led'), node('span', '', statusText(item.status)));
      top.append(node('span', 'pad-number', `#${item.displayNumber}`), statusPill);

      const footer = node('div', 'pad-footer');
      footer.append(node('span', 'item-meta', shortTime(item.updatedAt)));
      if (item.status === 'needs_you' && item.question) {
        footer.append(node('span', 'pad-cue', t('pad.replyNeeded')));
      } else if (item.waitingNote) {
        footer.append(node('span', 'pad-cue', t('pad.hasReason')));
      }

      button.append(top, node('span', 'item-title', item.title), footer);
      button.addEventListener('click', () => {
        lastFocusedPadKey = itemKey(item);
        openDetailModal(item.status);
        readDetail(item);
      });
      pads.append(button);
    }

    section.append(head, pads);
    itemsEl.append(section);
  }

}

if (typeof ResizeObserver !== 'undefined') {
  const observer = new ResizeObserver(() => {
    if (activeView === 'flow' && !flowViewEl.hidden) drawFlowConnectors();
  });
  observer.observe(flowDiagramEl);
}

if (requiresConnection) {
  const usb = mode === 'usb';
  const form = el(usb ? 'usb-connect' : 'remote-connect') as HTMLFormElement;
  const input = el(usb ? 'usb-port' : 'pair-code') as HTMLInputElement;
  const companion = el(usb ? 'usb-token' : 'pair-override') as HTMLInputElement;
  const submit = el(usb ? 'usb-submit' : 'pair-submit') as HTMLButtonElement;
  const feedback = el(usb ? 'usb-feedback' : 'pair-feedback');
  const refresh = el('refresh') as HTMLButtonElement;
  let checking = false;
  let usbConnecting = false;

  function resetBoard(): void {
    closeDetailModal(false);
    botFilter.value = '';
    statusFilter.value = '';
    controller.resetConnection();
  }

  function showDisconnected(): void {
    if (connected) resetBoard();
    connected = false;
    usbInterrupted = false;
    activeConnection = null;
    form.hidden = waitsForOwner;
    disconnectButton.hidden = true;
    refresh.disabled = !waitsForOwner;
    showOnboardingView();
  }

  function showConnection(server: RemoteStatus): void {
    if (!server.address || server.address === activeConnection?.address) return;
    const wasConnected = connected;
    if (wasConnected) resetBoard();
    connected = true;
    usbInterrupted = false;
    activeConnection = server;
    form.hidden = true;
    disconnectButton.hidden = !connection.disconnect;
    refresh.disabled = false;
    syncModeChrome();
    if (!wasConnected) showBoardView();
    void controller.refresh();
  }

  async function checkConnection(refreshCurrent = false): Promise<void> {
    if (checking || disconnecting || usbConnecting) return;
    checking = true;
    try {
      const server = await connection.status();
      if (disconnecting || usbConnecting) return;
      if (!server.address) {
        if (connected && usb && !usbInterrupted) {
          usbInterrupted = true;
          syncModeChrome();
          render(controller.state);
        } else if (connected && !usb) {
          showDisconnected();
        }
      } else if (server.address === activeConnection?.address) {
        const recovered = usbInterrupted;
        if (recovered) {
          usbInterrupted = false;
          syncModeChrome();
          render(controller.state);
        }
        if (recovered || refreshCurrent || waitsForOwner) {
          void controller.refresh();
          const detailRef = controller.state.detailRef;
          if (usb && detailRef && !controller.state.pending) {
            readDetail(detailRef);
          }
        }
      } else {
        showConnection(server);
      }
    } catch {
      // Preserve the last connection view if the status request temporarily fails.
    } finally {
      checking = false;
    }
  }

  showDisconnected();
  if (waitsForOwner) checkViewerConnection = checkConnection;
  if (usb) {
    checkUsbConnection = checkConnection;
    setInterval(() => { if (!document.hidden) void checkConnection(); }, 5_000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void checkConnection(true);
    });
  }

  const disconnect = connection.disconnect;
  if (disconnect) {
    disconnectButton.addEventListener('click', async () => {
      if (disconnecting || controller.state.pending) return;
      disconnecting = true;
      render(controller.state);
      try {
        await disconnect();
        showDisconnected();
        feedback.textContent = t(usb ? 'connect.usbDisconnected' : 'connect.disconnected');
      } catch (error) {
        el('error').textContent = error instanceof Error ? error.message : t('connect.disconnectFailed');
      } finally {
        disconnecting = false;
        render(controller.state);
      }
    });
  }

  const startConnection = usb ? connection.connectUsb : connection.pair;
  if (startConnection) {
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled) return;
      const value = input.value;
      const extra = companion.value.trim();
      if (!usb) input.value = '';
      submit.disabled = true;
      usbConnecting = usb;
      feedback.textContent = t('connect.connecting');
      try {
        showConnection(await startConnection(value, extra));
        companion.value = '';
        feedback.textContent = '';
      } catch (error) {
        feedback.textContent = error instanceof Error ? error.message : t(usb ? 'connect.usbFailed' : 'connect.pairFailed');
      } finally {
        usbConnecting = false;
        submit.disabled = false;
      }
    });
  }

  if (usb) submit.disabled = true;
  void checkConnection().finally(() => {
    if (usb) submit.disabled = false;
  });
}

modeSwitch.addEventListener('click', () => {
  modeSwitch.disabled = true;
  void window.orcaConnection.toggleMode().catch(error => {
    modeSwitch.disabled = false;
    el('error').textContent = String(error);
  });
});

controller.onChange = () => render(controller.state);
function filterChanged(): void {
  const botId = botFilter.value || undefined;
  const status = (statusFilter.value || undefined) as Status | undefined;
  closeDetailModal(false);
  if (controller.filter.botId === botId) {
    controller.setStatusFilter(status);
  } else {
    controller.filter = { botId, status };
    if (connected) void controller.refresh();
  }
}
botFilter.addEventListener('change', filterChanged);
statusFilter.addEventListener('change', filterChanged);
document.querySelectorAll<HTMLButtonElement>('[data-quick-status]').forEach(chip => {
  chip.addEventListener('click', () => {
    statusFilter.value = chip.dataset.quickStatus ?? '';
    filterChanged();
  });
});
el('refresh').addEventListener('click', () => {
  if (checkUsbConnection) {
    void checkUsbConnection(true);
    return;
  }
  if (checkViewerConnection) {
    void checkViewerConnection();
    return;
  }
  if (!connected) return;
  void controller.refresh();
  if (controller.state.detailRef) readDetail(controller.state.detailRef);
});

async function initialize(): Promise<void> {
  const nativeLanguage = window.orcaLanguage;
  const nativeLocale = await nativeLanguage?.load().catch(error => {
    console.error(error);
    return undefined;
  });
  const browserLocale = readStoredLocale();
  if (!languageChosen) {
    applyLanguage(nativeLocale ?? browserLocale ?? defaultLocale);
    if (!nativeLocale && browserLocale) void nativeLanguage?.save(browserLocale).catch(console.error);
  }
  setActiveView(activeView);
  if (connected) void controller.refresh();
}
void initialize();
if (!window.orcaLanguage) {
  window.addEventListener('storage', event => {
    if (event.key === localeStorageKey || event.key === null) applyLanguage(readStoredLocale() ?? defaultLocale);
  });
}
setInterval(() => {
  if (document.hidden) return;
  if (checkUsbConnection) void checkUsbConnection(true);
  else if (checkViewerConnection) void checkViewerConnection();
  else if (connected) void controller.refresh();
}, 30_000);
