import { itemKey, type Bot, type BotSession, type DispatchState, type HandoffLink, type Item, type SessionHandoff, type Status } from '../../../packages/core/src/index.ts';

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
  sessionScoped?: boolean;
  agent?: boolean;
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

type Conversation = { botId: string; session: BotSession; link: SessionHandoff; inferred?: boolean };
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
  const itemByDispatch = new Map<string, string>();
  const recordedDestinations = new Set<string>();
  function rememberOwner(sessionId: string | undefined, botId: string): void {
    if (!sessionId) return;
    const owners = sessionOwners.get(sessionId) ?? new Set<string>();
    owners.add(botId);
    sessionOwners.set(sessionId, owners);
  }
  for (const [, target] of [...byItem].sort(([a], [b]) => a.localeCompare(b))) {
    rememberOwner(target.sessionId, target.botId);
    for (const dispatch of target.dispatches ?? []) itemByDispatch.set(dispatch.id, itemKey(target));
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
  const canonicalChats = new Map<string, string>();
  for (const bot of bots) {
    for (const session of bot.sessions ?? []) {
      rememberOwner(session.id, bot.id);
      if (session.liveSessionId) {
        rememberOwner(session.liveSessionId, bot.id);
        canonicalChats.set(conversationKey(bot.id, session.liveSessionId), session.id);
      }
    }
  }
  const canonicalKey = (botId: string, sessionId: string) =>
    conversationKey(botId, canonicalChats.get(conversationKey(botId, sessionId)) ?? sessionId);
  const exactKey = (botId: string, link: SessionHandoff) =>
    link.itemUid ? itemKey({ botId, itemUid: link.itemUid })
      : link.itemNumber !== undefined ? numberedItemKey(botId, link.itemNumber) : undefined;

  const delegated = new Map<string, Conversation[]>();
  const fromSessions = new Map<string, Conversation[]>();
  const add = (index: Map<string, Conversation[]>, key: string, value: Conversation) => {
    const children = index.get(key) ?? [];
    children.push(value);
    index.set(key, children);
  };
  for (const bot of bots) {
    for (const session of bot.sessions ?? []) {
      for (const link of session.handoffs ?? []) {
        const owners = sessionOwners.get(link.sourceSessionId);
        const sourceBot = link.sourceBotId ?? (owners?.size === 1 ? [...owners][0] : undefined);
        if (!sourceBot || (owners && (owners.size !== 1 || !owners.has(sourceBot)))) continue;
        const sourceChat = canonicalKey(sourceBot, link.sourceSessionId);
        if (sourceChat === canonicalKey(bot.id, session.id)) continue;
        const child = { botId: bot.id, session, link };
        const exact = exactKey(sourceBot, link);
        if (exact || link.viaSession) add(fromSessions, sourceChat, child);
        if (exact) {
          add(delegated, exact, child);
          continue;
        }
        if (link.openedAt === undefined || !allowPossible ||
            recordedDestinations.has(canonicalKey(bot.id, session.id)) ||
            session.handoffs?.some(entry => entry.itemUid !== undefined || entry.itemNumber !== undefined)) continue;
        const active = activeByBot.get(sourceBot);
        if (active?.length !== 1 || !active[0]!.sessionId ||
            canonicalKey(sourceBot, active[0]!.sessionId!) !== sourceChat) continue;
        const elapsed = link.openedAt - Date.parse(active[0]!.updatedAt);
        if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > possibleHandoffWindowMs) continue;
        add(delegated, itemKey(active[0]!), { ...child, inferred: true });
      }
    }
  }

  const expandedItems = new Set([itemKey(root)]);
  const expandedSessions = new Set<string>();
  let hasPossible = false;

  function sessionBranches(botId: string, sessionId: string, item?: T): FlowBranch<T>[] {
    const parentKey = canonicalKey(botId, sessionId);
    const branches = fromSessions.get(parentKey) ?? [];
    return conversationBranches(parentKey, branches, item);
  }

  function conversationBranches(
    parentKey: string, conversations: Conversation[], item?: T, shown = new Set<string>(), matched = new Set<string>()
  ): FlowBranch<T>[] {
    const branches: FlowBranch<T>[] = [];
    for (const { botId, session, link, inferred } of conversations) {
      const key = canonicalKey(botId, session.id);
      const linkedItem = item && exactKey(item.botId, link);
      // A shared starting chat can delegate several Items. Keep explicit links on their own Item.
      if (item && linkedItem && linkedItem !== itemKey(item) && linkedItem !== numberedItemKey(item.botId, item.displayNumber)) continue;
      const dispatchId = link.viaSession ? link.dispatchId : undefined;
      const dispatchOwner = dispatchId ? itemByDispatch.get(dispatchId) : undefined;
      if (item && dispatchOwner && dispatchOwner !== itemKey(item) && !linkedItem) continue;
      const dispatch = item && dispatchId ? item.dispatches?.find(entry => entry.id === dispatchId) : undefined;
      if (dispatch) matched.add(dispatch.id);
      if (shown.has(key)) continue;
      if (inferred) {
        hasPossible = true;
        if (!showPossible) continue;
      }
      shown.add(key);
      const reference = expandedSessions.has(key);
      expandedSessions.add(key);
      branches.push({
        key: JSON.stringify([parentKey, 'conversation', key]),
        relation: 'conversation',
        botId,
        sessionId: session.id,
        title: session.title || dispatch?.title,
        sourceItem: linkedItem || inferred || dispatch ? item : undefined,
        sessionScoped: !linkedItem && !inferred && !dispatch,
        agent: session.agent,
        inferred,
        reference,
        status: dispatch?.state ?? (session.state ? chatStatus[session.state] : 'unknown'),
        summary: dispatch?.report,
        children: reference ? [] : sessionBranches(botId, session.id)
      });
    }
    return branches;
  }

  function childrenOf(source: T): FlowBranch<T>[] {
    const sourceKey = itemKey(source);
    const sourceSession = source.sessionId ? canonicalKey(source.botId, source.sessionId) : undefined;
    if (sourceSession) expandedSessions.add(sourceSession);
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
      const targetChat = !item && hasTargetChat && link.sessionId ? canonicalKey(link.botId, link.sessionId) : undefined;
      const reference = item ? expandedItems.has(targetKey) : !!targetChat && expandedSessions.has(targetChat);
      if (item) expandedItems.add(targetKey);
      if (targetChat) expandedSessions.add(targetChat);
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
        children: item && !reference ? childrenOf(item)
          : targetChat && !reference ? sessionBranches(link.botId, link.sessionId!) : []
      });
    }

    const shownChats = new Set(branches.flatMap(branch => branch.sessionId && branch.botId
      ? [canonicalKey(branch.botId, branch.sessionId)] : []));
    const exactConversations = [...(delegated.get(sourceKey) ?? []),
      ...(delegated.get(numberedItemKey(source.botId, source.displayNumber)) ?? [])];
    const conversations = [...exactConversations.sort((a, b) => Number(!!a.inferred) - Number(!!b.inferred)),
      ...(sourceSession ? fromSessions.get(sourceSession) ?? [] : [])];
    const matchedDispatches = new Set<string>();
    branches.push(...conversationBranches(sourceKey, conversations, source, shownChats, matchedDispatches));

    for (const dispatch of source.dispatches ?? []) {
      if (matchedDispatches.has(dispatch.id)) continue;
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
