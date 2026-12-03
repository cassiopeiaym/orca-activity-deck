import { itemKey, type DispatchState, type HandoffLink, type Item } from '../../../packages/core/src/index.ts';

export type FlowItem = Pick<Item, 'botId' | 'itemUid' | 'status' | 'updatedAt' |
  'sessionId' | 'sessionTitle' | 'handoffFrom' | 'handoffTo' | 'dispatches'>;

export type FlowBranch<T extends FlowItem = FlowItem> = {
  key: string;
  relation: 'handoff' | 'chat' | 'dispatch';
  botId?: string;
  sessionId?: string;
  title?: string;
  host?: string;
  item?: T;
  status?: T['status'] | DispatchState;
  summary?: string;
  reference?: boolean;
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

export function buildFlowGraph<T extends FlowItem>(root: T, items: readonly T[]) {
  const byItem = new Map(items.map(item => [itemKey(item), item]));
  byItem.set(itemKey(root), root);
  const explicit = new Map<string, T[]>();
  const byChat = new Map<string, T[]>();
  for (const [, target] of [...byItem].sort(([a], [b]) => a.localeCompare(b))) {
    const from = target.handoffFrom;
    if (!from) continue;
    // A creator chat can host multiple Items. An exact Item reference takes precedence.
    const index = from.itemUid ? explicit : byChat;
    const key = from.itemUid ? itemKey({ botId: from.botId, itemUid: from.itemUid })
      : from.sessionId ? JSON.stringify([from.botId, from.sessionId]) : undefined;
    if (!key) continue;
    const siblings = index.get(key);
    if (siblings) siblings.push(target);
    else index.set(key, [target]);
  }

  const expandedItems = new Set([itemKey(root)]);
  const expandedChats = new Set<string>();

  function childrenOf(source: T): FlowBranch<T>[] {
    const sourceKey = itemKey(source);
    const targets = new Map<string, { link: HandoffLink; item?: T; relation: 'handoff' | 'chat'; hasTargetChat?: boolean }>();
    for (const link of source.handoffTo ?? []) {
      const targetKey = link.itemUid ? itemKey({ botId: link.botId, itemUid: link.itemUid }) : undefined;
      if (targetKey === sourceKey) continue;
      const key = targetKey ?? JSON.stringify([link.botId, link.sessionId ?? '', link.sessionTitle ?? '']);
      targets.set(key, { link, item: targetKey ? byItem.get(targetKey) : undefined, relation: 'handoff', hasTargetChat: true });
    }
    for (const item of explicit.get(sourceKey) ?? []) {
      const key = itemKey(item);
      if (key !== sourceKey && !targets.has(key)) targets.set(key, { link: item.handoffFrom!, item, relation: 'handoff' });
    }

    const chatKey = source.sessionId ? JSON.stringify([source.botId, source.sessionId]) : undefined;
    if (chatKey && !expandedChats.has(chatKey)) {
      expandedChats.add(chatKey);
      for (const item of byChat.get(chatKey) ?? []) {
        const key = itemKey(item);
        if (key !== sourceKey && !targets.has(key)) targets.set(key, { link: { botId: item.botId }, item, relation: 'chat' });
      }
    }

    const branches: FlowBranch<T>[] = [];
    for (const [targetKey, { link, item, relation, hasTargetChat }] of targets) {
      const reference = !!item && expandedItems.has(targetKey);
      if (item) expandedItems.add(targetKey);
      // A reverse link carries the source Bot and chat. The target Item identifies its own chat.
      branches.push({
        key: JSON.stringify([sourceKey, relation, targetKey]),
        relation,
        botId: item?.botId ?? link.botId,
        sessionId: item?.sessionId ?? (hasTargetChat ? link.sessionId : undefined),
        title: item?.sessionTitle ?? (hasTargetChat ? link.sessionTitle : undefined),
        status: item?.status,
        summary: link.summary,
        item, reference,
        children: item && !reference ? childrenOf(item) : []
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

  return { children: childrenOf(root) };
}
