import assert from 'node:assert/strict';
import test from 'node:test';
import { itemKey, type Item } from '../../../packages/core/src/index.ts';
import { buildFlowGraph, orderFlowItems, selectFlowItem, type FlowItem } from '../src/flow-graph.ts';

function item(botId: string, itemUid: string, fields: Partial<FlowItem> = {}): FlowItem {
  return { botId, itemUid, status: 'planned', updatedAt: '2026-11-10T10:00:00Z', ...fields };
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

test('joins source chat provenance by Bot and chat with no Item-level inference', () => {
  const start = item('planner', 'start', { sessionId: 'chat-1', sessionTitle: 'Release' });
  const check = item('ops', 'check', { handoffFrom: { botId: 'planner', sessionId: 'chat-1' } });
  const sameTitle = item('wrong-bot', 'unrelated', { handoffFrom: { botId: 'planner', sessionId: 'chat-2', sessionTitle: 'Release' } });
  const sameChatId = item('wrong-bot', 'unrelated-2', { handoffFrom: { botId: 'other', sessionId: 'chat-1' } });
  const blocked = item('ops', 'out-of-scope');
  const withHandoff = { ...start, handoffTo: [blocked] };

  const graph = buildFlowGraph(withHandoff, [withHandoff, check, sameTitle, sameChatId]);
  assert.deepEqual(graph.children.map(node => [node.relation, node.item?.itemUid, node.botId]), [
    ['handoff', undefined, 'ops'],
    ['chat', 'check', 'ops']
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
