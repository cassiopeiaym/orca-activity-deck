import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DemoAdapter, type ItemPort } from '../../../packages/core/src/index.ts';
import { Controller } from '../src/controller.ts';
import { validateList, validateChoice, validateStatus, validateRef } from '../src/validation.ts';

test('opening a card updates the same card and counts on the board', async () => {
  const adapter = new DemoAdapter();
  const controller = new Controller(adapter);
  await controller.refresh();
  controller.setStatusFilter('needs_you');
  const ref = { botId: 'bot-a', itemUid: 'a-42' };
  assert.ok(controller.state.items.some(item => item.itemUid === ref.itemUid));
  await adapter.submitChoice({ ...ref, choiceId: 'now', questionId: 'q-a', expectedVersion: 1, requestId: 'external' });
  const detail = await controller.select(ref.botId, ref.itemUid);
  assert.equal(detail.status, 'in_progress');
  assert.equal(controller.state.scopedItems.find(item => item.itemUid === ref.itemUid)?.status, 'in_progress');
  assert.ok(!controller.state.items.some(item => item.itemUid === ref.itemUid));
});

test('a delayed board read cannot undo a newer detail update', async () => {
  const adapter = new DemoAdapter();
  let release!: () => void;
  let captured!: () => void;
  const capturedPromise = new Promise<void>(resolve => { captured = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  const controller = new Controller({
    listBots: () => adapter.listBots(),
    listItems: async query => {
      const page = await adapter.listItems(query);
      if (query.botId === 'bot-a') { captured(); await gate; }
      return page;
    },
    getItem: ref => adapter.getItem(ref),
    submitChoice: req => adapter.submitChoice(req),
    changeItemStatus: req => adapter.changeItemStatus(req)
  });
  const board = controller.refresh();
  await capturedPromise;
  const ref = { botId: 'bot-a', itemUid: 'a-42' };
  await adapter.submitChoice({ ...ref, choiceId: 'now', questionId: 'q-a', expectedVersion: 1, requestId: 'external' });
  await controller.select(ref.botId, ref.itemUid);
  release();
  await board;
  assert.equal(controller.state.items.find(item => item.itemUid === ref.itemUid)?.status, 'in_progress');
});

test('board sync updates hidden bots and an already open card', async () => {
  const adapter = new DemoAdapter();
  let incomingQuestion = false;
  const newQuestion = (await adapter.getItem({ botId: 'bot-b', itemUid: 'b-42' })).question;
  const controller = new Controller({
    listBots: () => adapter.listBots(),
    listItems: async query => {
      const page = await adapter.listItems(query);
      if (!incomingQuestion || query.botId !== 'bot-b') return page;
      return { ...page, items: page.items.map(item => item.itemUid === 'b-4'
        ? { ...item, status: 'needs_you', version: item.version + 1, question: newQuestion } : item) };
    },
    getItem: ref => adapter.getItem(ref),
    submitChoice: req => adapter.submitChoice(req),
    changeItemStatus: req => adapter.changeItemStatus(req)
  });
  controller.filter = { botId: 'bot-a' };
  await controller.refresh();
  await controller.select('bot-a', 'a-42');
  const ref = { botId: 'bot-b', itemUid: 'b-42' };
  await adapter.submitChoice({ ...ref, choiceId: 'now', questionId: 'q-b', expectedVersion: 1, requestId: 'external-b' });
  await adapter.submitChoice({ botId: 'bot-a', itemUid: 'a-42', choiceId: 'now', questionId: 'q-a', expectedVersion: 1, requestId: 'external-a' });
  incomingQuestion = true;
  await controller.sync();
  assert.equal(controller.state.detail?.status, 'in_progress');
  controller.setFilter({ botId: ref.botId });
  assert.equal(controller.state.items.find(item => item.itemUid === ref.itemUid)?.status, 'in_progress');
  assert.equal(controller.state.items.find(item => item.itemUid === 'b-4')?.status, 'needs_you');
});

test('late filter response cannot replace newer filter results', async () => {
  const adapter = new DemoAdapter();
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  const client = { ...adapter, listBots: () => adapter.listBots(), listItems: async (query: Parameters<DemoAdapter['listItems']>[0]) => { if (!query.botId) await delayed; return adapter.listItems(query); }, getItem: (query: Parameters<DemoAdapter['getItem']>[0]) => adapter.getItem(query), submitChoice: (req: Parameters<DemoAdapter['submitChoice']>[0]) => adapter.submitChoice(req), changeItemStatus: (req: Parameters<DemoAdapter['changeItemStatus']>[0]) => adapter.changeItemStatus(req) };
  const controller = new Controller(client);
  const old = controller.refresh();
  controller.filter = { botId: 'bot-b' };
  await controller.refresh();
  release(); await old;
  assert.ok(controller.state.items.every(x => x.botId === 'bot-b'));
});

test('status filters keep the Bot scope counts and a reply refreshes the snapshot', async () => {
  class CountingDemoAdapter extends DemoAdapter {
    listCalls = 0;
    override listItems(query: Parameters<DemoAdapter['listItems']>[0]) {
      this.listCalls++;
      assert.equal(query.status, undefined);
      return super.listItems(query);
    }
  }

  const adapter = new CountingDemoAdapter();
  const controller = new Controller(adapter);
  await controller.refresh();
  const listCalls = adapter.listCalls;
  controller.setStatusFilter('in_progress');
  assert.equal(controller.state.scopedItems.length, 6);
  assert.equal(controller.state.items.length, 2);
  controller.setStatusFilter('waiting');
  assert.equal(controller.state.items.length, 0);
  assert.equal(adapter.listCalls, listCalls);

  controller.filter.botId = 'bot-b';
  await controller.refresh();
  assert.equal(controller.state.scopedItems.length, 3);
  assert.equal(controller.state.boardItems.length, 6);
  controller.setStatusFilter('needs_you');
  assert.equal(controller.state.items.length, 1);
  await controller.select('bot-b', 'b-42');
  await controller.answer('now');
  assert.equal(controller.state.scopedItems.length, 3);
  assert.ok(controller.state.scopedItems.every(item => item.status === 'in_progress'));
  assert.deepEqual(controller.state.items, []);
});

test('disconnect clears the board and ignores outstanding reads', async () => {
  const adapter = new DemoAdapter();
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  const controller = new Controller({
    listBots: async () => { await delayed; return adapter.listBots(); },
    listItems: query => adapter.listItems(query),
    getItem: async ref => { await delayed; return adapter.getItem(ref); },
    submitChoice: req => adapter.submitChoice(req),
    changeItemStatus: req => adapter.changeItemStatus(req)
  });
  const reading = Promise.all([controller.refresh(), controller.select('bot-a', 'a-42')]);
  controller.resetConnection();
  release();
  await reading;
  assert.deepEqual(controller.state.items, []);
  assert.equal(controller.state.detail, null);
  assert.equal(controller.state.loading, false);
});

test('duplicate submission is locked; stale detail is rejected', async () => {
  const adapter = new DemoAdapter();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let calls = 0;
  const client = { listBots: () => adapter.listBots(), listItems: (q: Parameters<DemoAdapter['listItems']>[0]) => adapter.listItems(q), getItem: (q: Parameters<DemoAdapter['getItem']>[0]) => adapter.getItem(q), submitChoice: async (r: Parameters<DemoAdapter['submitChoice']>[0]) => { calls++; await gate; return adapter.submitChoice(r); }, changeItemStatus: (r: Parameters<DemoAdapter['changeItemStatus']>[0]) => adapter.changeItemStatus(r) };
  const controller = new Controller(client);
  const item = await controller.select('bot-a', 'a-42');
  const first = controller.answer(item.question!.choices[0].id);
  await assert.rejects(controller.answer(item.question!.choices[0].id), /pending/i);
  release(); await first;
  assert.equal(calls, 1);
  await assert.rejects(controller.answer(item.question!.choices[0].id), /stale/i);
});

test('failed refresh retains prior items and reports error; timed-out write reconciles', async () => {
  const adapter = new DemoAdapter({ timeoutNext: true });
  const controller = new Controller(adapter);
  await controller.refresh();
  const before = controller.state.items.length;
  const item = await controller.select('bot-a', 'a-42');
  const result = await controller.answer(item.question!.choices[0].id);
  assert.equal(result.kind, 'unknown');
  assert.equal(controller.state.detail?.question, null);
  assert.match(controller.state.notice, /unknown|확인/i);
  controller.client = { ...adapter, listBots: () => adapter.listBots(), listItems: async () => { throw Error('offline'); }, getItem: q => adapter.getItem(q), submitChoice: r => adapter.submitChoice(r), changeItemStatus: r => adapter.changeItemStatus(r) };
  await controller.refresh();
  assert.equal(controller.state.items.length, before);
  assert.match(controller.state.error, /offline/);
  const retry = controller.refresh();
  assert.match(controller.state.error, /offline/);
  await retry;
});

test('unresolved submit result keeps the Item locked against a new request ID', async () => {
  const adapter = new DemoAdapter();
  let reads = 0;
  let writes = 0;
  const controller = new Controller({
    listBots: () => adapter.listBots(),
    listItems: q => adapter.listItems(q),
    getItem: async q => { if (++reads >= 3) throw Error('offline after send'); return adapter.getItem(q); },
    submitChoice: async r => { writes++; return { kind: 'unknown', requestId: r.requestId }; },
    changeItemStatus: r => adapter.changeItemStatus(r)
  });
  await controller.select('bot-a', 'a-42');
  assert.equal((await controller.answer('now')).kind, 'unknown');
  await assert.rejects(controller.answer('now'), /pending|unresolved/i);
  assert.equal(writes, 1);
});

test('older detail response cannot replace a newer selected item', async () => {
  const adapter = new DemoAdapter();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const client = { listBots: () => adapter.listBots(), listItems: (q: Parameters<DemoAdapter['listItems']>[0]) => adapter.listItems(q), getItem: async (q: Parameters<DemoAdapter['getItem']>[0]) => { if (q.itemUid === 'a-42') await gate; return adapter.getItem(q); }, submitChoice: (r: Parameters<DemoAdapter['submitChoice']>[0]) => adapter.submitChoice(r), changeItemStatus: (r: Parameters<DemoAdapter['changeItemStatus']>[0]) => adapter.changeItemStatus(r) };
  const controller = new Controller(client);
  const old = controller.select('bot-a', 'a-42');
  await controller.select('bot-b', 'b-42');
  release(); await old;
  assert.equal(controller.state.detail?.itemUid, 'b-42');
});

test('a failed detail lookup keeps the new card selected and can retry its exact Bot and Item', async () => {
  class FailingDetailAdapter extends DemoAdapter {
    failed = false;
    override getItem(ref: Parameters<DemoAdapter['getItem']>[0]) {
      if (ref.itemUid === 'b-42' && !this.failed) {
        this.failed = true;
        return Promise.reject(new Error('interrupted detail read'));
      }
      return super.getItem(ref);
    }
  }

  const controller = new Controller(new FailingDetailAdapter());
  await controller.select('bot-a', 'a-42');
  await assert.rejects(controller.select('bot-b', 'b-42'), /interrupted detail read/);
  assert.equal(controller.state.detail, null);
  assert.deepEqual(controller.state.detailRef, { botId: 'bot-b', itemUid: 'b-42' });
  const ref = controller.state.detailRef!;
  const detail = await controller.select(ref.botId, ref.itemUid);
  assert.equal(detail.botId, 'bot-b');
  assert.equal(controller.state.detail, detail);
  assert.equal(controller.state.detailError, '');
});

test('partial Bot failure keeps successful Bot data and marks count partial', async () => {
  const adapter = new DemoAdapter();
  const controller = new Controller({ listBots: () => adapter.listBots(), listItems: q => q.botId === 'bot-b' ? Promise.reject(Error('offline bot-b')) : adapter.listItems(q), getItem: q => adapter.getItem(q), submitChoice: r => adapter.submitChoice(r), changeItemStatus: r => adapter.changeItemStatus(r) });
  await controller.refresh();
  assert.ok(controller.state.items.length);
  assert.ok(controller.state.items.every(x => x.botId === 'bot-a'));
  assert.equal(controller.state.partial, true);
  assert.match(controller.state.error, /bot-b/);
});

test('late mutation reconciliation cannot replace newly selected detail', async () => {
  const adapter = new DemoAdapter();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const controller = new Controller({ listBots: () => adapter.listBots(), listItems: q => adapter.listItems(q), getItem: q => adapter.getItem(q), submitChoice: async r => { await gate; return adapter.submitChoice(r); }, changeItemStatus: r => adapter.changeItemStatus(r) });
  await controller.select('bot-a', 'a-42');
  const sent = controller.answer('now');
  await controller.select('bot-b', 'b-42');
  release(); await sent;
  assert.equal(controller.state.detail?.itemUid, 'b-42');
});

test('controller sends only valid shaped refs through IPC-compatible boundary', async () => {
  const adapter = new DemoAdapter();
  const controller = new Controller({ listBots: () => adapter.listBots(), listItems: q => adapter.listItems(validateList(q)), getItem: q => adapter.getItem(validateRef(q)), submitChoice: r => adapter.submitChoice(validateChoice(r)), changeItemStatus: r => adapter.changeItemStatus(validateStatus(r)) });
  const detail = await controller.select('bot-a', 'a-42');
  await controller.answer(detail.question!.choices[0].id);
  assert.equal(controller.state.detail?.status, 'in_progress');
});

test('IPC payload validation rejects malformed ids, extra properties and malicious statuses', () => {
  assert.throws(() => validateList({ botId: '../bad' }), /invalid/i);
  assert.throws(() => validateChoice({ botId: 'bot-a', itemUid: 'a-42', questionId: 'q', choiceId: 'x', expectedVersion: 1, requestId: 'r', command: 'rm' }), /invalid/i);
  assert.throws(() => validateStatus({ botId: 'bot-a', itemUid: 'a-42', nextStatus: 'arbitrary', expectedVersion: 1, requestId: 'r' }), /invalid/i);
});

test('a confirmed remote choice displays a server confirmation', async () => {
  const demo = new DemoAdapter();
  const adapter: ItemPort = {
    listBots: () => demo.listBots(),
    listItems: query => demo.listItems(query),
    getItem: async ref => ({ ...await demo.getItem(ref), demo: false }),
    submitChoice: req => demo.submitChoice(req),
    changeItemStatus: req => demo.changeItemStatus(req)
  };
  const controller = new Controller(adapter);
  await controller.select('bot-a', 'a-42');
  await controller.answer('now');
  assert.match(controller.state.notice, /Orca reply confirmed/);
});
