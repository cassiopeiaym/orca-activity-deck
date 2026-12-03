import { itemKey, type Bot, type BotSession, type DispatchState, type HandoffLink, type Item, type Status } from '../../../packages/core/src/index.ts';

export type FlowItem = Pick<Item, 'botId' | 'itemUid' | 'displayNumber' | 'status' | 'updatedAt' |
  'sessionId' | 'sessionTitle' | 'handoffFrom' | 'handoffTo' | 'dispatches'>;

export type FlowBranch<T extends FlowItem = FlowItem> = {
  key: string;
  relation: 'handoff' | 'conversation' | 'dispatch';
  botId?: string;
  sessionId?: string;
  title?: string;
  host?: string;
  item?: T;
  status?: T['status'] | DispatchState | 'idle';
  summary?: string;
  reference?: boolean;
  inferred?: boolean;
  sourceItem?: T;
  children: FlowBranch<T>[];
};

export function orderFlowItems<T extends FlowItem>(items: readonly T[]): T[] {
  return [...items].sort((a, b) =>
    Number(b.status === 'in_progress') - Number(a.status === 'in_progress') ||
    b.updatedAt.localeCompare(a.updatedAt) ||
    itemKey(a).localeCompare(itemKey(b))
  );
}

export function selectFlowItem<T extends FlowItem>(items: readonly T[], current?: string): T | undefined {
  return items.find(item => itemKey(item) === current) ?? orderFlowItems(items)[0];
}

const chatStatus: Record<NonNullable<BotSession['state']>, Status | 'idle'> = {
  active: 'in_progress', idle: 'idle', waiting: 'waiting', closed: 'closed'
};

type Conversation = { botId: string; session: BotSession; inferred?: boolean };
const numberedItemKey = (botId: string, number: number): string => JSON.stringify([botId, number]);
const conversationKey = (botId: string | undefined, sessionId: string): string => JSON.stringify([botId, sessionId]);

const possibleHandoffWindowMs = 10 * 60_000;

export function buildFlowGraph<T extends FlowItem>(
  root: T, items: readonly T[], bots: readonly Bot[] = [],
  { showPossible = false, allowPossible = true } = {}
) {
  const byItem = new Map(items.map(item => [itemKey(item), item]));
  byItem.set(itemKey(root), root);
  const explicit = new Map<string, T[]>();
  const sessionOwners = new Map<string, Set<string>>();
  const activeByBot = new Map<string, T[]>();
  const recordedDestinations = new Set<string>();
  function rememberOwner(sessionId: string | undefined, botId: string): void {
    if (!sessionId) return;
    const owners = sessionOwners.get(sessionId) ?? new Set<string>();
    owners.add(botId);
    sessionOwners.set(sessionId, owners);
  }
  for (const [, target] of [...byItem].sort(([a], [b]) => a.localeCompare(b))) {
    rememberOwner(target.sessionId, target.botId);
    if (target.status === 'in_progress') {
      const active = activeByBot.get(target.botId) ?? [];
      active.push(target);
      activeByBot.set(target.botId, active);
    }
    const from = target.handoffFrom;
    for (const link of target.handoffTo ?? []) {
      const sessionId = link.sessionId ?? (link.itemUid
        ? byItem.get(itemKey({ botId: link.botId, itemUid: link.itemUid }))?.sessionId : undefined);
      if (sessionId) recordedDestinations.add(conversationKey(link.botId, sessionId));
    }
    if (!from?.itemUid) continue;
    if (target.sessionId) recordedDestinations.add(conversationKey(target.botId, target.sessionId));
    const key = itemKey({ botId: from.botId, itemUid: from.itemUid });
    const siblings = explicit.get(key);
    if (siblings) siblings.push(target);
    else explicit.set(key, [target]);
  }
  for (const bot of bots) {
    for (const session of bot.sessions ?? []) rememberOwner(session.id, bot.id);
  }

  const delegated = new Map<string, Conversation[]>();
  for (const bot of bots) {
    for (const session of bot.sessions ?? []) {
      for (const link of session.handoffs ?? []) {
        const owners = sessionOwners.get(link.sourceSessionId);
        const sourceBot = link.sourceBotId ?? (owners?.size === 1 ? [...owners][0] : undefined);
        if (!sourceBot || sourceBot === bot.id || (owners && (owners.size !== 1 || !owners.has(sourceBot)))) continue;
        let key: string;
        const inferred = link.openedAt !== undefined;
        if (link.openedAt !== undefined) {
          if (!allowPossible || recordedDestinations.has(conversationKey(bot.id, session.id)) ||
              session.handoffs?.some(exact => exact.openedAt === undefined)) continue;
          const active = activeByBot.get(sourceBot);
          if (active?.length !== 1 || active[0]!.sessionId !== link.sourceSessionId) continue;
          const source = active[0]!;
          const elapsed = link.openedAt - Date.parse(source.updatedAt);
          if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > possibleHandoffWindowMs) continue;
          key = itemKey(source);
        } else {
          key = link.itemUid !== undefined
            ? itemKey({ botId: sourceBot, itemUid: link.itemUid })
            : numberedItemKey(sourceBot, link.itemNumber);
        }
        const children = delegated.get(key) ?? [];
        children.push({ botId: bot.id, session, inferred });
        delegated.set(key, children);
      }
    }
  }

  const expandedItems = new Set([itemKey(root)]);
  let hasPossible = false;

  function childrenOf(source: T): FlowBranch<T>[] {
    const sourceKey = itemKey(source);
    const targets = new Map<string, { link: HandoffLink; item?: T; hasTargetChat?: boolean }>();
    for (const link of source.handoffTo ?? []) {
      const targetKey = link.itemUid ? itemKey({ botId: link.botId, itemUid: link.itemUid }) : undefined;
      if (targetKey === sourceKey) continue;
      const key = targetKey ?? JSON.stringify([link.botId, link.sessionId ?? '', link.sessionTitle ?? '']);
      targets.set(key, { link, item: targetKey ? byItem.get(targetKey) : undefined, hasTargetChat: true });
    }
    for (const item of explicit.get(sourceKey) ?? []) {
      const key = itemKey(item);
      if (key !== sourceKey && !targets.has(key)) targets.set(key, { link: item.handoffFrom!, item });
    }

    const branches: FlowBranch<T>[] = [];
    for (const [targetKey, { link, item, hasTargetChat }] of targets) {
      const reference = !!item && expandedItems.has(targetKey);
      if (item) expandedItems.add(targetKey);
      // A reverse link carries the source Bot and chat. The target Item identifies its own chat.
      branches.push({
        key: JSON.stringify([sourceKey, 'handoff', targetKey]),
        relation: 'handoff',
        botId: item?.botId ?? link.botId,
        sessionId: item?.sessionId ?? (hasTargetChat ? link.sessionId : undefined),
        title: item?.sessionTitle ?? (hasTargetChat ? link.sessionTitle : undefined),
        status: item?.status,
        summary: link.summary,
        item, reference,
        children: item && !reference ? childrenOf(item) : []
      });
    }

    const shownChats = new Set(branches.flatMap(branch => branch.sessionId
      ? [conversationKey(branch.botId, branch.sessionId)] : []));
    const conversations = [...(delegated.get(sourceKey) ?? []),
      ...(delegated.get(numberedItemKey(source.botId, source.displayNumber)) ?? [])];
    for (const { botId, session, inferred } of conversations.sort((a, b) => Number(!!a.inferred) - Number(!!b.inferred))) {
      const key = conversationKey(botId, session.id);
      if (shownChats.has(key)) continue;
      if (inferred) {
        hasPossible = true;
        if (!showPossible) continue;
      }
      shownChats.add(key);
      branches.push({
        key: JSON.stringify([sourceKey, 'conversation', key]),
        relation: 'conversation',
        botId,
        sessionId: session.id,
        title: session.title,
        sourceItem: source,
        inferred,
        status: session.state ? chatStatus[session.state] : 'unknown',
        children: []
      });
    }

    for (const dispatch of source.dispatches ?? []) {
      branches.push({
        key: JSON.stringify([sourceKey, 'dispatch', dispatch.id]),
        relation: 'dispatch',
        title: dispatch.title,
        status: dispatch.state,
        host: dispatch.host,
        summary: dispatch.report,
        children: []
      });
    }
    return branches;
  }

  const children = childrenOf(root);
  return { children, hasPossible };
}
