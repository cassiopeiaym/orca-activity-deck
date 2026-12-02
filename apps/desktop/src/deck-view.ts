import { itemKey, type Item, type Status } from '../../../packages/core/src/index.ts';
import type { ViewState } from './controller.ts';
import { statusText, t } from './i18n.ts';

const badgeStatuses = ['needs_you', 'in_progress', 'waiting', 'planned', 'closed'] as const;
const statusRank: Record<Status, number> = { needs_you: 0, in_progress: 1, waiting: 2, planned: 3, closed: 4 };

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

function placeChildren(parent: HTMLElement, children: HTMLElement[]): void {
  const desired = new Set<Element>(children);
  for (const child of Array.from(parent.children)) {
    if (!desired.has(child)) child.remove();
  }

  let before = parent.firstElementChild;
  for (const child of children) {
    if (child === before) {
      before = before.nextElementSibling;
    } else if (child.parentElement !== parent) {
      parent.insertBefore(child, before);
    } else if (typeof parent.moveBefore === 'function') {
      parent.moveBefore(child, before);
    } else {
      // Restore the visible animation phase when older engines detach a reordered node.
      const times = child.getAnimations({ subtree: true }).map(animation => animation.currentTime);
      parent.insertBefore(child, before);
      child.getAnimations({ subtree: true }).forEach((animation, index) => {
        const time = times[index];
        if (time != null) animation.currentTime = time;
      });
    }
  }
}

function compareItems(a: Item, b: Item): number {
  const rank = statusRank[a.status] - statusRank[b.status];
  if (rank) return rank;
  return a.status === 'needs_you'
    ? (a.question?.createdAt ?? a.updatedAt).localeCompare(b.question?.createdAt ?? b.updatedAt)
    : b.updatedAt.localeCompare(a.updatedAt);
}

function createCard(item: Item, onOpen: (item: Item) => void) {
  const button = element('button', 'item-row pad');
  button.type = 'button';
  button.dataset.itemKey = itemKey(item);

  const top = element('div', 'pad-top');
  const number = element('span', 'pad-number');
  const pill = element('span', 'pad-status-pill');
  const status = element('span');
  pill.append(element('span', 'pad-led'), status);
  top.append(number, pill);

  const title = element('span', 'item-title');
  const footer = element('div', 'pad-footer');
  const time = element('span', 'item-meta');
  const cue = element('span', 'pad-cue');
  footer.append(time, cue);
  button.append(top, title, footer);

  const card = { item, button, number, status, title, time, cue };
  button.addEventListener('click', () => onOpen(card.item));
  return card;
}

function createDeck(botId: string) {
  const section = element('section', 'bot-deck');
  section.dataset.botId = botId;
  const head = element('div', 'bot-deck-head');
  const title = element('div', 'bot-deck-title');
  const name = element('h3');
  const id = element('span', 'bot-id-tag');
  id.textContent = botId;
  title.append(element('span', 'bot-led'), name, id);
  const counters = element('div', 'bot-deck-counters');
  const badges = badgeStatuses.map(status => {
    const badge = element('span', 'deck-badge');
    badge.dataset.status = status;
    counters.append(badge);
    return { status, badge };
  });
  head.append(title, counters);
  const pads = element('div', 'bot-pads');
  section.append(head, pads);
  return { section, name, badges, pads, cards: new Map<string, ReturnType<typeof createCard>>() };
}

export function createDeckRenderer(
  root: HTMLElement, formatTime: (value: string) => string, onOpen: (item: Item) => void
) {
  const views = new Map<string, ReturnType<typeof createDeck>>();
  const empty = element('p', 'hint');

  return (state: Pick<ViewState, 'bots' | 'items' | 'detail'>, emptyMessage?: string) => {
    const names = new Map(state.bots.map(bot => [bot.id, bot.name]));
    const groups = new Map<string, Item[]>();
    for (const item of state.items) {
      const group = groups.get(item.botId);
      if (group) group.push(item);
      else groups.set(item.botId, [item]);
    }

    const decks = [...groups].map(([botId, items]) => ({
      botId,
      items: items.sort(compareItems),
      needs: items.filter(item => item.status === 'needs_you').length,
      latest: items.reduce((date, item) => item.updatedAt > date ? item.updatedAt : date, '')
    })).sort((a, b) => b.needs - a.needs || b.latest.localeCompare(a.latest));

    const sections: HTMLElement[] = [];
    for (const { botId, items, needs } of decks) {
      const view = views.get(botId) ?? createDeck(botId);
      views.set(botId, view);
      sections.push(view.section);
      const botName = names.get(botId) ?? botId;
      setText(view.name, botName);
      const hasNeeds = String(needs > 0);
      if (view.section.dataset.hasNeeds !== hasNeeds) view.section.dataset.hasNeeds = hasNeeds;

      const counts: Partial<Record<Status, number>> = {};
      const cards = new Map<string, ReturnType<typeof createCard>>();
      for (const item of items) {
        counts[item.status] = (counts[item.status] ?? 0) + 1;
        const key = itemKey(item);
        const card = view.cards.get(key) ?? createCard(item, onOpen);
        cards.set(key, card);
        card.item = item;
        if (card.button.dataset.status !== item.status) card.button.dataset.status = item.status;
        const pressed = String(state.detail?.botId === item.botId && state.detail?.itemUid === item.itemUid);
        const label = `${botName} #${item.displayNumber} ${item.title}`;
        if (card.button.getAttribute('aria-pressed') !== pressed) card.button.setAttribute('aria-pressed', pressed);
        if (card.button.getAttribute('aria-label') !== label) card.button.setAttribute('aria-label', label);

        setText(card.number, `#${item.displayNumber}`);
        setText(card.status, statusText(item.status));
        setText(card.title, item.title);
        setText(card.time, formatTime(item.updatedAt));
        const cue = item.status === 'needs_you' && item.question ? t('pad.replyNeeded')
          : item.waitingNote ? t('pad.hasReason') : '';
        setText(card.cue, cue);
        if (card.cue.hidden === Boolean(cue)) card.cue.hidden = !cue;
      }
      view.cards = cards;
      for (const { status, badge } of view.badges) {
        const count = counts[status];
        if (badge.hidden === Boolean(count)) badge.hidden = !count;
        if (count) setText(badge, `${statusText(status)} ${count}`);
      }
      placeChildren(view.pads, [...cards.values()].map(card => card.button));
    }

    for (const key of views.keys()) {
      if (!groups.has(key)) views.delete(key);
    }
    if (!sections.length && emptyMessage) {
      setText(empty, emptyMessage);
      sections.push(empty);
    }
    placeChildren(root, sections);
  };
}
