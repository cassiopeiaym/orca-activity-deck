import { itemKey, type Bot, type Item } from '../../../packages/core/src/index.ts';
import type { ViewState } from './controller.ts';
import { buildFlowGraph, orderFlowItems, selectFlowItem, type FlowBranch } from './flow-graph.ts';
import { getLocale, statusText, t } from './i18n.ts';

type CardStatus = NonNullable<FlowBranch['status']>;
type Card = {
  key: string;
  title: string;
  owner: string;
  status: CardStatus;
  item?: Item;
  summary?: string;
  context?: string;
  incoming?: string;
  inferred?: boolean;
  notes?: string[];
};
const svgNamespace = 'http://www.w3.org/2000/svg';
function statusLabel(status: CardStatus): string {
  switch (status) {
    case 'completed': case 'failed': case 'stopped': case 'unknown': case 'missing': case 'idle':
      return t(`flow.state.${status}`);
    case 'working':
      return statusText('in_progress');
    default:
      return statusText(status);
  }
}

function node(tag: string, className: string, text?: string): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function botName(bots: Map<string, Bot>, botId: string): string {
  return bots.get(botId)?.name ?? botId;
}

function chatTitle(bots: Map<string, Bot>, botId: string, sessionId?: string, title?: string): string {
  return title ?? bots.get(botId)?.sessions?.find(session => session.id === sessionId)?.title ?? t('flow.unknownChat');
}

function itemTitle(item: Item): string {
  return `#${item.displayNumber} ${item.title}`;
}

export function createFlowView(
  view: HTMLElement,
  openItem: (item: Item, trigger: HTMLElement) => void
): (state: ViewState) => void {
  const picker = view.querySelector<HTMLSelectElement>('#flow-item')!;
  const possible = view.querySelector<HTMLElement>('#flow-possible')!;
  const showPossible = view.querySelector<HTMLInputElement>('#flow-show-possible')!;
  const stage = view.querySelector<HTMLElement>('#flow-stage')!;
  const svg = view.querySelector<SVGSVGElement>('#flow-svg')!;
  const steps = view.querySelector<HTMLElement>('#flow-steps')!;
  const empty = view.querySelector<HTMLElement>('#flow-empty')!;
  const inspector = view.querySelector<HTMLElement>('#flow-inspector')!;
  const buttons = new Map<string, HTMLButtonElement>();
  const cards = new Map<string, Card>();
  const connections: { from: HTMLElement; to: HTMLElement[]; type: 'start' | 'delegated' | 'nested' }[] = [];
  let selectedItem: string | undefined;
  let selectedCard = 'start';
  let currentState: ViewState;
  let pickerSignature = '';
  let inspectorSignature = '';
  let graphSignature = '';
  let frame = 0;

  function selectCard(key: string): void {
    selectedCard = key;
    const card = cards.get(key);
    if (!card) return;
    for (const [cardKey, button] of buttons) button.setAttribute('aria-pressed', String(cardKey === key));
    const signature = JSON.stringify([getLocale(), card]);
    if (inspectorSignature === signature) return;
    inspectorSignature = signature;
    const title = node('h3', '', `${card.owner} · ${card.title}`);
    title.id = 'flow-inspector-title';
    const context = node('div', 'flow-inspector-copy');
    if (card.context) context.append(node('p', 'flow-context', card.context));
    context.append(title);
    if (card.incoming) context.append(node('p', 'flow-context', card.incoming));
    context.append(node('p', 'flow-summary', card.summary ?? t('flow.noSummary')));
    inspector.replaceChildren(context);
    if (card.item) {
      const action = node('button', 'btn-ghost flow-open-item', t('flow.openItem')) as HTMLButtonElement;
      action.type = 'button';
      action.setAttribute('aria-haspopup', 'dialog');
      const item = card.item;
      action.addEventListener('click', () => openItem(item, action));
      inspector.append(action);
    }
  }

  function renderCard(card: Card): HTMLButtonElement {
    cards.set(card.key, card);
    const button = node('button', 'flow-node') as HTMLButtonElement;
    button.type = 'button';
    button.dataset.flowKey = card.key;
    button.dataset.status = card.status;
    if (card.inferred) button.dataset.inferred = 'true';
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-controls', 'flow-inspector');
    const header = node('span', 'flow-node-header');
    header.append(node('span', 'flow-node-owner', card.owner), node('span', 'flow-node-status', statusLabel(card.status)));
    button.append(header, node('strong', 'flow-node-title', card.title));
    if (card.notes?.length) button.append(node('span', 'flow-node-context', card.notes.join(' · ')));
    button.addEventListener('click', () => selectCard(card.key));
    buttons.set(card.key, button);
    return button;
  }

  function renderBranches(bots: Map<string, Bot>, branches: FlowBranch<Item>[], from: HTMLElement, depth: number): HTMLElement {
    const group = node('ul', depth ? 'flow-branches flow-nested' : 'flow-branches');
    const targets = [];
    for (const branch of branches) {
      const title = branch.title ?? (branch.botId && !branch.agent
        ? chatTitle(bots, branch.botId, branch.sessionId)
        : t('flow.worker'));
      const context = branch.item ? itemTitle(branch.item) : undefined;
      const notes = [];
      if (depth) notes.push(t('flow.redelegated'));
      if (branch.relation === 'conversation') {
        notes.push(t(branch.inferred ? 'flow.possibleHandoff'
          : branch.sessionScoped ? 'flow.sessionHandoff' : 'flow.chatHandoff'));
      }
      if (branch.reference) notes.push(t('flow.reference'));
      if (context) notes.push(context);
      const button = renderCard({
        key: branch.key, title,
        owner: branch.botId && !branch.agent ? botName(bots, branch.botId) : branch.host ?? t('flow.worker'),
        status: branch.status ?? 'unknown',
        item: branch.item, context, notes, inferred: branch.inferred,
        incoming: branch.sourceItem ? t(branch.inferred ? 'flow.possibleFromItem' : 'flow.fromItem', {
          bot: botName(bots, branch.sourceItem.botId), item: itemTitle(branch.sourceItem)
        }) : undefined,
        summary: branch.summary ?? branch.item?.waitingNote
      });
      targets.push(button);
      const row = node('li', 'flow-branch');
      row.append(button);
      if (branch.children.length) row.append(renderBranches(bots, branch.children, button, depth + 1));
      group.append(row);
    }
    connections.push({ from, to: targets, type: depth ? 'nested' : 'delegated' });
    return group;
  }

  function render(state: ViewState): void {
    currentState = state;
    if (view.hidden) return;
    const bots = new Map(state.bots.map(bot => [bot.id, bot]));
    const chosen = selectFlowItem(state.items, selectedItem);
    const chosenKey = chosen ? itemKey(chosen) : undefined;
    if (selectedItem !== chosenKey) selectedCard = 'start';
    selectedItem = chosenKey;

    const options = orderFlowItems(state.items).map(item => [
      itemKey(item), `${itemTitle(item)} · ${botName(bots, item.botId)} · ${statusText(item.status)}`
    ]);
    const optionsKey = JSON.stringify(options);
    if (pickerSignature !== optionsKey) {
      pickerSignature = optionsKey;
      picker.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
    }
    picker.disabled = !chosen;
    if (chosenKey !== undefined && picker.value !== chosenKey) picker.value = chosenKey;
    empty.hidden = !!chosen || (state.loading && !state.refreshedAt && !state.error);
    empty.textContent = t('flow.noItems');
    stage.hidden = inspector.hidden = !chosen;
    possible.hidden = true;
    if (!chosen) {
      if (graphSignature) {
        steps.replaceChildren();
        svg.replaceChildren();
        inspector.replaceChildren();
        inspectorSignature = '';
        cards.clear();
        buttons.clear();
        connections.length = 0;
      }
      graphSignature = '';
      return;
    }

    const graph = buildFlowGraph(chosen, state.boardItems, state.bots, {
      showPossible: showPossible.checked,
      allowPossible: !!state.refreshedAt && !state.partial && !state.error
    });
    possible.hidden = !graph.hasPossible;
    const signature = JSON.stringify([getLocale(), chosen, graph, state.bots]);
    if (graphSignature === signature) return;
    graphSignature = signature;
    const focus = document.activeElement;
    const focusedCard = focus instanceof HTMLButtonElement && view.contains(focus) ? focus.dataset.flowKey : undefined;
    const inspectorWasFocused = inspector.contains(focus);
    buttons.clear();
    cards.clear();
    connections.length = 0;

    const owner = botName(bots, chosen.botId);
    const context = itemTitle(chosen);
    const from = chosen.handoffFrom;
    const incoming = from && (from.sessionId || from.sessionTitle)
      ? t('flow.incoming', { source: `${botName(bots, from.botId)} · ${chatTitle(bots, from.botId, from.sessionId, from.sessionTitle)}` })
      : undefined;
    const itemCard = renderCard({
      key: 'item', title: context, owner, status: chosen.status, item: chosen,
      summary: chosen.waitingNote || chosen.description || undefined
    });
    const start = renderCard({
      key: 'start', title: chatTitle(bots, chosen.botId, chosen.sessionId, chosen.sessionTitle), owner,
      status: chosen.status, context, item: chosen, incoming,
      summary: chosen.waitingNote || chosen.description || from?.summary
    });
    const itemGroup = node('div', 'flow-column');
    const startGroup = node('div', 'flow-column');
    const delegates = node('div', 'flow-column flow-delegates');
    itemGroup.append(node('h3', 'flow-column-title', t('flow.item')), itemCard);
    startGroup.append(node('h3', 'flow-column-title', t('flow.start')), start);
    delegates.append(node('h3', 'flow-column-title', t('flow.delegated')));
    delegates.append(graph.children.length ? renderBranches(bots, graph.children, start, 0)
      : node('p', 'flow-no-delegation', t('flow.noDelegation')));
    connections.unshift({ from: itemCard, to: [start], type: 'start' });
    steps.replaceChildren(itemGroup, startGroup, delegates);
    selectCard(cards.has(selectedCard) ? selectedCard : 'start');
    if (focusedCard) (buttons.get(focusedCard) ?? picker).focus({ preventScroll: true });
    if (inspectorWasFocused) (inspector.querySelector('button') ?? buttons.get(selectedCard))?.focus({ preventScroll: true });
    scheduleConnectors();
  }

  function scheduleConnectors(): void {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      drawConnectors();
    });
  }

  function drawConnectors(): void {
    if (stage.hidden || view.hidden) return;
    const bounds = stage.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    svg.setAttribute('viewBox', `0 0 ${bounds.width} ${bounds.height}`);
    const narrow = getComputedStyle(steps).getPropertyValue('--flow-narrow').trim() === '1';
    const fragment = document.createDocumentFragment();
    function path(d: string, status?: string, arrow?: string): void {
      const line = document.createElementNS(svgNamespace, 'path');
      line.setAttribute('d', d);
      line.setAttribute('class', arrow ? 'flow-edge flow-arrow' : 'flow-edge');
      if (status) line.dataset.status = status;
      if (arrow) line.setAttribute('data-direction', arrow);
      fragment.append(line);
    }
    function rect(element: HTMLElement) {
      const box = element.getBoundingClientRect();
      const x = box.left - bounds.left;
      const y = box.top - bounds.top;
      return { x, y, right: x + box.width, bottom: y + box.height, cx: x + box.width / 2, cy: y + box.height / 2 };
    }
    function arrow(x: number, y: number, direction: 'right' | 'down', status?: string): void {
      const d = direction === 'right' ? `M${x},${y}l-7,-3.5v7z` : `M${x},${y}l-3.5,-7h7z`;
      path(d, status, direction);
    }
    for (const { from, to, type } of connections) {
      const source = rect(from);
      const targets = to.map(element => ({ ...rect(element), status: element.dataset.status }));
      const first = targets[0]!;
      if (type === 'start') {
        if (narrow) {
          path(`M${source.cx},${source.bottom}V${first.y}`, first.status);
          arrow(first.cx, first.y, 'down', first.status);
        } else {
          const mid = (source.right + first.x) / 2;
          path(`M${source.right},${source.cy}H${mid}V${first.cy}H${first.x}`, first.status);
          arrow(first.x, first.cy, 'right', first.status);
        }
        continue;
      }
      if (type === 'nested' && targets.length === 1) {
        const x = first.x + 20;
        path(`M${x},${source.bottom}V${first.y}`, first.status);
        arrow(x, first.y, 'down', first.status);
        continue;
      }
      const rail = type === 'nested' || narrow ? first.x - 9 : (source.right + first.x) / 2;
      const startY = type === 'nested' || narrow ? source.bottom + 9 : source.cy;
      const branchYs = targets.map(target => target.cy);
      path(`M${rail},${Math.min(startY, ...branchYs)}V${Math.max(startY, ...branchYs)}`);
      if (type === 'nested' || narrow) {
        const startX = type === 'nested' ? rail : source.cx;
        path(`M${startX},${source.bottom}V${startY}H${rail}`);
      } else {
        path(`M${source.right},${startY}H${rail}`);
      }
      for (const target of targets) {
        path(`M${rail},${target.cy}H${target.x}`, target.status);
        arrow(target.x, target.cy, 'right', target.status);
      }
    }
    svg.replaceChildren(fragment);
  }

  showPossible.addEventListener('change', () => render(currentState));
  picker.addEventListener('change', () => {
    selectedItem = picker.value;
    selectedCard = 'start';
    render(currentState);
  });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(scheduleConnectors).observe(stage);
  return render;
}
