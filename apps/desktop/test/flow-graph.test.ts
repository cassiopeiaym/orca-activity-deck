import assert from 'node:assert/strict';
import test from 'node:test';
import { itemKey } from '../../../packages/core/src/index.ts';
import { buildFlowGraph, type FlowItem } from '../src/flow-graph.ts';

const ref = (botId: string, itemUid: string) => ({ botId, itemUid });
const start = ref('ops', '1');
const check = ref('plan', '1');
const monitor = ref('security', '2');
const done = ref('ops', '3');
const separate = ref('ops', '4');

test('orders Items by handoff across Bots and keeps forks and joins in the graph', () => {
  const items: FlowItem[] = [
    { ...done, handoffFrom: { ...check, summary: 'Approved' } },
    { ...separate },
    { ...monitor, handoffTo: [done] },
    { ...check, handoffFrom: start, handoffTo: [done] },
    { ...start, handoffTo: [check, monitor] }
  ];
  const graph = buildFlowGraph(items);
  assert.deepEqual(graph.levels.map(level => level.map(step => step.key)), [
    [itemKey(start)], [itemKey(monitor), itemKey(check)], [itemKey(done)]
  ]);
  assert.deepEqual(graph.unlinked.map(step => step.key), [itemKey(separate)]);
  assert.equal(graph.edges.length, 4);
  assert.equal(graph.edges.find(edge => edge.from === itemKey(check) && edge.to === itemKey(done))?.summary, 'Approved');
});

test('keeps a known Bot endpoint when Orca does not identify the other Item', () => {
  const graph = buildFlowGraph([
    { ...check, handoffFrom: { botId: 'triage' }, handoffTo: [done] },
    { ...separate, handoffTo: [separate] },
  ]);
  assert.deepEqual(graph.levels.map(level => level.map(step => [step.kind, step.botId])), [
    [['endpoint', 'triage']],
    [['item', 'plan']],
    [['endpoint', 'ops']],
  ]);
  assert.equal(graph.levels[0]?.[0]?.kind === 'endpoint' && graph.levels[0][0].outsideScope, false);
  assert.equal(graph.levels[2]?.[0]?.kind === 'endpoint' && graph.levels[2][0].outsideScope, true);
  assert.deepEqual(graph.edges.map(edge => [edge.from, edge.to]), [
    [graph.levels[0]?.[0]?.key, itemKey(check)],
    [itemKey(check), graph.levels[2]?.[0]?.key],
  ]);
  assert.deepEqual(graph.unlinked.map(step => step.key), [itemKey(separate)]);
});

test('preserves directed return arrows in a cycle and lays out the downstream Item', () => {
  const graph = buildFlowGraph([
    { ...start, handoffTo: [check] },
    { ...check, handoffTo: [start, done] },
    { ...done }
  ]);
  assert.deepEqual(graph.levels.map(level => level.map(step => step.key)), [
    [itemKey(start)], [itemKey(check)], [itemKey(done)]
  ]);
  assert.ok(graph.edges.some(edge => edge.from === itemKey(check) && edge.to === itemKey(start)));
});

test('aligns unrelated chains to avoid crossing their arrows', () => {
  const next = ref('ops', 'next');
  const graph = buildFlowGraph([
    { ...start, handoffTo: [done] },
    { ...check, handoffTo: [next] },
    { ...next },
    { ...done }
  ]);
  assert.deepEqual(graph.levels.map(level => level.map(step => step.key)), [
    [itemKey(start), itemKey(check)], [itemKey(done), itemKey(next)]
  ]);
});
