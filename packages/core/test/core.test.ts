import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DemoAdapter, itemKey, orderedItems, collectItems } from '../src/index.ts';

test('same display number is isolated by bot and UID; paged collection and ordering', async () => {
  const adapter = new DemoAdapter();
  const bots = await adapter.listBots();
  assert.equal(bots.length, 2);
  const all = await collectItems(adapter, {});
  assert.ok(all.length > 3);
  assert.equal(new Set(all.map(x => itemKey(x))).size, all.length);
  const collision = all.filter(x => x.displayNumber === 42);
  assert.equal(collision.length, 2);
  assert.notEqual(itemKey(collision[0]), itemKey(collision[1]));
  assert.ok((await adapter.listItems({ botId: bots[0].id })).nextCursor);
  const needs = orderedItems(all.filter(x => x.status === 'needs_you'));
  assert.ok(needs.every((x, i) => !i || needs[i - 1].question!.createdAt <= x.question!.createdAt));
  assert.ok(orderedItems(all)[0].status === 'needs_you');
});

test('filter by bot and status, no accidental number-based conflation', async () => {
  const adapter = new DemoAdapter();
  const items = await collectItems(adapter, { botId: 'bot-b', status: 'needs_you' });
  assert.ok(items.length);
  assert.ok(items.every(x => x.botId === 'bot-b' && x.status === 'needs_you'));
  const detail = await adapter.getItem({ botId: 'bot-b', itemUid: items[0].itemUid });
  assert.equal(detail.botId, 'bot-b');
  assert.match(detail.description, /합성 Item/);
});

test('choice checks version, question and choice and only sends one answer', async () => {
  const adapter = new DemoAdapter();
  const item = await adapter.getItem({ botId: 'bot-a', itemUid: 'a-42' });
  const req = { botId: item.botId, itemUid: item.itemUid, expectedVersion: item.version, questionId: item.question!.id, choiceId: item.question!.choices[0].id, requestId: 'test-1' };
  await assert.rejects(adapter.submitChoice({ ...req, expectedVersion: -1 }), /stale/i);
  await assert.rejects(adapter.submitChoice({ ...req, questionId: 'old' }), /stale/i);
  await assert.rejects(adapter.submitChoice({ ...req, choiceId: 'missing' }), /choice/i);
  const result = await adapter.submitChoice(req);
  assert.equal(result.kind, 'confirmed');
  assert.equal((await adapter.getItem(req)).status, 'in_progress');
  await assert.rejects(adapter.submitChoice({ ...req, requestId: 'test-2' }), /stale/i);
});

test('status transition validates version, allowed transition and closed item', async () => {
  const adapter = new DemoAdapter();
  const req = { botId: 'bot-a', itemUid: 'a-42', nextStatus: 'closed' as const, expectedVersion: 1, requestId: 'status-1' };
  await assert.rejects(adapter.changeItemStatus({ ...req, expectedVersion: 0 }), /stale/i);
  await assert.rejects(adapter.changeItemStatus(req), /transition/i);
  const item = await adapter.getItem(req);
  const changed = await adapter.changeItemStatus({ ...req, nextStatus: 'in_progress', expectedVersion: item.version });
  assert.equal(changed.kind, 'confirmed');
  await assert.rejects(adapter.changeItemStatus({ ...req, nextStatus: 'in_progress', expectedVersion: item.version, requestId: 'status-2' }), /stale/i);
  const closed = await adapter.getItem({ botId: 'bot-a', itemUid: 'a-closed' });
  assert.deepEqual(closed.allowedTransitions, []);
});

test('timed out mutation is unknown until re-read, never blindly retried', async () => {
  const adapter = new DemoAdapter({ timeoutNext: true });
  const item = await adapter.getItem({ botId: 'bot-a', itemUid: 'a-42' });
  const result = await adapter.submitChoice({ botId: item.botId, itemUid: item.itemUid, questionId: item.question!.id, choiceId: item.question!.choices[0].id, expectedVersion: item.version, requestId: 'timeout-1' });
  assert.equal(result.kind, 'unknown');
  const fresh = await adapter.getItem(item);
  assert.ok(fresh.version > item.version);
  assert.equal(fresh.question, null);
});
