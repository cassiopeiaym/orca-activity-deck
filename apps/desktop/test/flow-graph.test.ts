import assert from 'node:assert/strict';
import test from 'node:test';
import { itemKey, type Bot, type Item } from '../../../packages/core/src/index.ts';
import { buildFlowGraph, orderFlowItems, selectFlowItem, type FlowItem } from '../src/flow-graph.ts';

function item(botId: string, itemUid: string, fields: Partial<FlowItem> = {}): FlowItem {
  return { botId, itemUid, displayNumber: 1, status: 'planned', updatedAt: '2026-11-10T10:00:00Z', ...fields };
}

const active = item('planner', 'active', { status: 'in_progress', updatedAt: '2026-11-11T10:00:00Z' });
const older = item('ops', 'older', { status: 'in_progress' });
const latest = item('ops', 'latest', { status: 'closed', updatedAt: '2026-11-12T10:00:00Z' });

test('defaults to the newest working Item and falls back to the latest of any status', () => {
  const items = [older, latest, active];
  assert.deepEqual(orderFlowItems(items), [active, older, latest]);
  assert.equal(selectFlowItem(items), active);
  assert.equal(selectFlowItem([latest, { ...active, status: 'needs_you' }]), latest);
  assert.equal(selectFlowItem(items, itemKey(latest)), latest);
  assert.equal(selectFlowItem(items, itemKey(item('gone', 'gone'))), active);
  assert.equal(selectFlowItem([]), undefined);
});

test('uses exact Item handoffs, nests re-delegation and retains terminal return edges', () => {
  const start = item('planner', 'start', { sessionId: 'source-chat' });
  const check = item('ops', 'check', { handoffFrom: { ...start, summary: 'Check canary' } });
  const release = item('release', 'go', { handoffFrom: check, handoffTo: [start] });
  const unrelated = item('ops', 'unrelated');
  const graph = buildFlowGraph(start, [unrelated, release, check, start]);

  assert.deepEqual(graph.children.map(node => node.item), [check]);
  assert.equal(graph.children[0]?.summary, 'Check canary');
  assert.equal(graph.children[0]?.children[0]?.item, release);
  assert.equal(graph.children[0]?.children[0]?.children[0]?.item, start);
  assert.equal(graph.children[0]?.children[0]?.children[0]?.reference, true);
  assert.equal(graph.children[0]?.children[0]?.children[0]?.children.length, 0);
});

test('keeps explicit endpoints and does not assign another Item on creator chat alone', () => {
  const start = item('planner', 'start', { sessionId: 'chat-1', sessionTitle: 'Release' });
  const check = item('ops', 'check', { handoffFrom: { botId: 'planner', sessionId: 'chat-1' } });
  const sameTitle = item('wrong-bot', 'unrelated', { handoffFrom: { botId: 'planner', sessionId: 'chat-2', sessionTitle: 'Release' } });
  const sameChatId = item('wrong-bot', 'unrelated-2', { handoffFrom: { botId: 'other', sessionId: 'chat-1' } });
  const blocked = item('ops', 'out-of-scope');
  const withHandoff = { ...start, handoffTo: [blocked] };

  const graph = buildFlowGraph(withHandoff, [withHandoff, check, sameTitle, sameChatId]);
  assert.deepEqual(graph.children.map(node => [node.relation, node.item?.itemUid, node.botId]), [
    ['handoff', undefined, 'ops']
  ]);
});

test('keeps worker completion independent of the owning Item status', () => {
  const start = { ...active, dispatches: [
    { id: 'd-one', state: 'completed', title: 'Run checks', host: 'linux', report: 'All checks passed' },
    { id: 'd-two', state: 'missing' }
  ] } satisfies Pick<Item, 'dispatches'> & FlowItem;
  const graph = buildFlowGraph(start, [start]);
  assert.deepEqual(graph.children.map(node => [node.relation, node.status, node.summary]), [
    ['dispatch', 'completed', 'All checks passed'],
    ['dispatch', 'missing', undefined]
  ]);
});

test('shows a delegated Bot conversation without a target Item from an exact, Bot-scoped source Item', () => {
  const source = item('planner', 'source', { sessionId: 'item-chat', displayNumber: 42 });
  const sibling = item('planner', 'sibling', { sessionId: 'planner-chat', displayNumber: 41 });
  const unrelated = item('unrelated', 'separate', { sessionId: 'unrelated-chat', displayNumber: 42 });
  const bots: Bot[] = [
    { id: 'planner', name: 'Planner', sessions: [{ id: 'planner-chat', title: 'Planning' }] },
    { id: 'ops', name: 'Operations', sessions: [
      { id: 'ops-chat', title: 'Planner: Canary audit', state: 'active', handoffs: [
        { sourceSessionId: 'planner-chat', itemNumber: 42 }
      ] }
    ] },
    { id: 'review', name: 'Review', sessions: [
      { id: 'review-chat', title: 'Operations: Check the outcome', state: 'idle', handoffs: [
        { sourceSessionId: 'ops-chat', itemNumber: 77 }
      ] }
    ] }
  ];

  const graph = buildFlowGraph(source, [source, sibling, unrelated], bots);
  assert.equal(graph.children[0]?.relation, 'conversation');
  assert.equal(graph.children[0]?.item, undefined);
  assert.equal(graph.children[0]?.title, 'Planner: Canary audit');
  assert.equal(graph.children[0]?.botId, 'ops');
  assert.equal(graph.children[0]?.status, 'in_progress');
  assert.equal(graph.children[0]?.children[0]?.sessionId, 'review-chat');
  assert.equal(graph.children[0]?.children[0]?.sessionScoped, true);
  const childItem = item('ops', 'checks', {
    sessionId: 'ops-chat', displayNumber: 77, handoffFrom: source
  });
  const childGraph = buildFlowGraph(source, [source, childItem], bots);
  assert.equal(childGraph.children[0]?.children[0]?.sessionId, 'review-chat');
  assert.equal(childGraph.children[0]?.children[0]?.status, 'idle');
  assert.equal(buildFlowGraph(sibling, [source, sibling], bots).children.length, 0);
  assert.equal(buildFlowGraph(unrelated, [unrelated], bots).children.length, 0);
});

test('uses the linked Item card once when the same Bot conversation is also recorded in mail', () => {
  const source = item('planner', 'source', { sessionId: 'planner-chat', displayNumber: 42 });
  const target = item('ops', 'target', { sessionId: 'ops-chat', handoffFrom: source });
  const bots = [{ id: 'ops', name: 'Operations', sessions: [
    { id: 'ops-chat', title: 'Planner: Audit rollout', handoffs: [{ sourceSessionId: 'planner-chat', itemNumber: 42 }] },
    { id: 'unsafe', title: 'Planner: Looks related', handoffs: [] }
  ] }];

  const withoutItem = buildFlowGraph(source, [source], bots);
  assert.equal(withoutItem.children.length, 1);
  assert.equal(withoutItem.children[0]?.relation, 'conversation');
  const withItem = buildFlowGraph(source, [source, target], bots);
  assert.equal(withItem.children.length, 1);
  assert.equal(withItem.children[0]?.item, target);
});

test('time only suggests a verified opening handoff while its sending Bot has one active Item', () => {
  const current = item('planner', 'only', { status: 'in_progress', sessionId: 'source-chat' });
  const another = item('planner', 'second', {
    status: 'in_progress', sessionId: 'another-chat', updatedAt: '2026-11-01T10:00:00Z'
  });
  const bots: Bot[] = [{ id: 'child', name: 'Child', sessions: [
    { id: 'child-chat', title: 'Planner: check release', handoffs: [
      { sourceSessionId: 'source-chat', openedAt: Date.parse('2026-11-10T10:04:00Z') }
    ] },
    { id: 'late-chat', title: 'Planner: later work', handoffs: [
      { sourceSessionId: 'source-chat', openedAt: Date.parse('2026-11-10T10:15:00Z') }
    ] }
  ] }];
  assert.deepEqual(buildFlowGraph(current, [current], bots), { children: [], hasPossible: true });
  const possible = buildFlowGraph(current, [current], bots, { showPossible: true });
  assert.deepEqual(possible.children.map(node => [node.sessionId, node.inferred]), [['child-chat', true]]);
  assert.equal(possible.children[0]?.sourceItem, current);
  assert.deepEqual(buildFlowGraph(current, [current], bots, { showPossible: true, allowPossible: false }),
    { children: [], hasPossible: false });
  const earlier = item('planner', 'earlier', { status: 'closed', sessionId: 'source-chat',
    handoffTo: [{ botId: 'child', sessionId: 'child-chat' }] });
  assert.deepEqual(buildFlowGraph(current, [current, earlier], bots, { showPossible: true }),
    { children: [], hasPossible: false });
  assert.deepEqual(buildFlowGraph(current, [current, another], bots, { showPossible: true }), { children: [], hasPossible: false });
  assert.deepEqual(buildFlowGraph({ ...current, status: 'closed' }, [], bots, { showPossible: true }), { children: [], hasPossible: false });
});

test('follows a recorded session chain from an Item through sessions with no Items', () => {
  const root = item('planner', 'root', { sessionId: 'origin' });
  const bots: Bot[] = [
    { id: 'planner', name: 'Planner', sessions: [{
      id: 'same-bot', title: 'Prepare rollout',
      handoffs: [{ sourceSessionId: 'origin', viaSession: true }]
    }] },
    { id: 'ops', name: 'Operations', sessions: [{
      id: 'ops', title: 'Run the canary',
      handoffs: [{ sourceSessionId: 'same-bot', viaSession: true }]
    }, {
      id: 'unrelated', title: 'Separate work',
      handoffs: [{ sourceSessionId: 'other', viaSession: true }]
    }] }
  ];
  const graph = buildFlowGraph(root, [root], bots);
  const first = graph.children[0];
  assert.equal(graph.children.length, 1);
  assert.equal(first?.sessionId, 'same-bot');
  assert.equal(first?.sourceItem, undefined);
  assert.equal(first?.sessionScoped, true);
  assert.deepEqual(first?.children.map(child => child.sessionId), ['ops']);
});

test('retains the precise source Item and terminates session return links', () => {
  const root = item('planner', 'focused', { displayNumber: 42, sessionId: 'shared' });
  const other = item('planner', 'other', { displayNumber: 43, sessionId: 'shared' });
  const bots: Bot[] = [
    { id: 'planner', name: 'Planner', sessions: [{
      id: 'shared', title: 'Shared starting chat',
      handoffs: [{ sourceSessionId: 'ops', viaSession: true }]
    }] },
    { id: 'ops', name: 'Operations', sessions: [{
      id: 'ops', title: 'Audit the canary',
      handoffs: [{ sourceSessionId: 'shared', itemNumber: 42 }]
    }] }
  ];
  const exact = buildFlowGraph(root, [root, other], bots).children[0];
  assert.equal(exact?.sourceItem, root);
  assert.equal(exact?.children[0]?.sessionId, 'shared');
  assert.equal(exact?.children[0]?.reference, true);
  assert.deepEqual(exact?.children[0]?.children, []);
  assert.deepEqual(buildFlowGraph(other, [root, other], bots).children, []);
});


test('a worker launch with a known Dispatch is shown once and only on its linked Item', () => {
  const root = item('planner', 'release', {
    sessionId: 'shared',
    dispatches: [{ id: 'dispatch-1', state: 'completed', title: 'Check the canary', report: 'All checks passed' }]
  });
  const sibling = item('planner', 'unrelated', { sessionId: 'shared' });
  const bots: Bot[] = [{ id: 'planner', name: 'Planner', sessions: [
    { id: 'worker', title: 'Canary checker', agent: true, handoffs: [
      { sourceSessionId: 'shared', viaSession: true, dispatchId: 'dispatch-1' }
    ] }
  ] }];
  const graph = buildFlowGraph(root, [root, sibling], bots);
  assert.deepEqual(graph.children.map(node => [node.sessionId, node.status, node.summary]), [
    ['worker', 'completed', 'All checks passed']
  ]);
  assert.equal(graph.children[0]?.sourceItem, root);
  assert.equal(buildFlowGraph(sibling, [root, sibling], bots).children.length, 0);
});
