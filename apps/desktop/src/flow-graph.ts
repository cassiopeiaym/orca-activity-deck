import { itemKey, type HandoffLink, type Item } from '../../../packages/core/src/index.ts';

export type FlowItem = Pick<Item, 'botId' | 'itemUid' | 'handoffFrom' | 'handoffTo'>;

type ItemStep<T extends FlowItem> = { kind: 'item'; key: string; botId: string; item: T };
type Endpoint = {
  kind: 'endpoint';
  key: string;
  botId: string;
  direction: 'source' | 'target';
  outsideScope: boolean;
};
export type FlowStep<T extends FlowItem> = ItemStep<T> | Endpoint;
export type FlowEdge = { from: string; to: string; summary: string };

export function buildFlowGraph<T extends FlowItem>(items: readonly T[]): {
  levels: FlowStep<T>[][];
  unlinked: ItemStep<T>[];
  edges: FlowEdge[];
} {
  const nodes = new Map<string, FlowStep<T>>();
  const itemSteps: ItemStep<T>[] = items.map(item => ({ kind: 'item', key: itemKey(item), botId: item.botId, item }));
  for (const step of itemSteps) nodes.set(step.key, step);

  const edges = new Map<string, FlowEdge>();
  function addLink(step: ItemStep<T>, link: HandoffLink, direction: Endpoint['direction']): void {
    const linkedItem = link.itemUid ? itemKey({ botId: link.botId, itemUid: link.itemUid }) : undefined;
    if (linkedItem === step.key) return;

    const linkedKey = linkedItem && nodes.has(linkedItem)
      ? linkedItem
      : JSON.stringify(['endpoint', step.key, direction, link.botId, link.itemUid]);
    if (!nodes.has(linkedKey)) {
      nodes.set(linkedKey, { kind: 'endpoint', key: linkedKey, botId: link.botId, direction, outsideScope: !!linkedItem });
    }

    const [from, to] = direction === 'source' ? [linkedKey, step.key] : [step.key, linkedKey];
    const key = JSON.stringify([from, to]);
    const previous = edges.get(key);
    if (!previous) edges.set(key, { from, to, summary: link.summary ?? '' });
    else if (!previous.summary && link.summary) previous.summary = link.summary;
  }
  for (const step of itemSteps) {
    if (step.item.handoffFrom) addLink(step, step.item.handoffFrom, 'source');
    for (const link of step.item.handoffTo ?? []) addLink(step, link, 'target');
  }

  const incoming = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  const sources = new Map<string, string[]>();
  for (const edge of edges.values()) {
    if (!incoming.has(edge.from)) incoming.set(edge.from, 0);
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
    const targets = outgoing.get(edge.from) ?? [];
    targets.push(edge.to);
    outgoing.set(edge.from, targets);
    const predecessors = sources.get(edge.to) ?? [];
    predecessors.push(edge.from);
    sources.set(edge.to, predecessors);
  }

  const connectedKeys = [...nodes.keys()].filter(key => incoming.has(key));
  const queue = connectedKeys.filter(key => incoming.get(key) === 0);
  const depth = new Map<string, number>();
  let nextCycleNode = 0;
  for (let index = 0; incoming.size; index++) {
    // A cycle has no ready node. Place its first remaining step and retain every return arrow.
    while (index === queue.length && nextCycleNode < connectedKeys.length) {
      const candidate = connectedKeys[nextCycleNode++]!;
      if (incoming.has(candidate)) queue.push(candidate);
    }
    const key = queue[index]!;
    incoming.delete(key);
    const nextDepth = (depth.get(key) ?? 0) + 1;
    for (const target of outgoing.get(key) ?? []) {
      const count = incoming.get(target);
      if (count === undefined) continue;
      depth.set(target, Math.max(depth.get(target) ?? 0, nextDepth));
      incoming.set(target, count - 1);
      if (count === 1) queue.push(target);
    }
  }

  const levels: FlowStep<T>[][] = [];
  for (const key of connectedKeys) {
    const rank = depth.get(key) ?? 0;
    (levels[rank] ??= []).push(nodes.get(key)!);
  }
  // Align parallel chains with their predecessors before drawing arrows.
  const positions = new Map<string, number>();
  for (const [rank, level] of levels.entries()) {
    if (rank > 0 && level.length > 1) {
      const ranked = level.map((step, index) => {
        const earlier = (sources.get(step.key) ?? []).flatMap(key => {
          const position = positions.get(key);
          return position === undefined ? [] : [position];
        });
        const center = earlier.length
          ? earlier.reduce((sum, position) => sum + position, 0) / earlier.length
          : index - (level.length - 1) / 2;
        return { step, center };
      });
      ranked.sort((a, b) => a.center - b.center);
      levels[rank] = ranked.map(entry => entry.step);
    }
    const ordered = levels[rank]!;
    ordered.forEach((step, index) => positions.set(step.key, index - (ordered.length - 1) / 2));
  }
  const connected = new Set(connectedKeys);
  return { levels, unlinked: itemSteps.filter(step => !connected.has(step.key)), edges: [...edges.values()] };
}
