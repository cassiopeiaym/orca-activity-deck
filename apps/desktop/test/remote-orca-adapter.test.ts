import assert from 'node:assert/strict';
import test from 'node:test';
import { connectWithPairingCode, RemoteOrcaAdapter } from '../../../packages/orca-adapter/src/index.ts';
import { applyEndpointOverride, diagnoseBareAddress } from '../../../packages/orca-adapter/src/paired.ts';

const botId = 'fixture-bot';
const itemUid = 'fixture-item';
const requestId = 'fixture-request';
const capabilities = [
  'bots.items.v1', 'bots.item-comment-question-id.v1', 'bots.item-comment-request-id.v1'
];
const item = {
  uid: itemUid, owner: { botId }, number: 5, title: 'Synthetic choice',
  description: '', status: 'needs_you', updatedAt: 1_800_000_000_000, version: 2,
  question: {
    eventId: 'e5', text: 'Synthetic question?',
    decisions: [{ question: 'Synthetic question?', replies: [{ label: 'Keep' }, { label: 'Review' }] }]
  }
};
const request = { botId, itemUid, expectedVersion: 2, questionId: 'e5', choiceId: 'choice-0-0', requestId };

test('a confirmed owner choice uses the current question, reply and original request ID', async () => {
  const calls: unknown[] = [];
  const adapter = new RemoteOrcaAdapter(async (method, params) => {
    calls.push([method, params]);
    if (method === 'bots.items.owner.show') return { item };
    return { eventId: 'e6' };
  }, capabilities);
  assert.deepEqual(await adapter.submitChoice(request), { kind: 'confirmed', requestId });
  assert.deepEqual(calls, [
    ['bots.items.owner.show', { item: itemUid, newest: true }],
    ['bots.items.owner.comment', { item: itemUid, text: 'Keep', requestId, questionId: 'e5' }]
  ]);
});

test('remote owner writes refuse stale versions, wrong choices, multiple questions and unsupported hosts', async () => {
  let calls = 0;
  let current = item;
  const invoke = async () => { calls++; return { item: current }; };
  const adapter = new RemoteOrcaAdapter(invoke, capabilities);
  await assert.rejects(() => adapter.submitChoice({ ...request, expectedVersion: 1 }), /버전/);
  await assert.rejects(() => adapter.submitChoice({ ...request, choiceId: 'absent' }), /선택지/);
  current = { ...item, question: { ...item.question, decisions: [...item.question.decisions, ...item.question.decisions] } };
  await assert.rejects(() => adapter.submitChoice(request), /단일 선택/);
  await assert.rejects(() => new RemoteOrcaAdapter(invoke, []).submitChoice(request), /지원하지/);
  assert.equal(calls, 3);
});

test('a missing owner reply event stays unknown', async () => {
  const adapter = new RemoteOrcaAdapter(async method => (
    method === 'bots.items.owner.show' ? { item } : { eventId: null }
  ), capabilities);
  const detail = await adapter.getItem({ botId, itemUid });
  assert.equal(detail.capabilities.submitChoice, true);
  assert.deepEqual(await adapter.submitChoice(request), { kind: 'unknown', requestId });
});

test('a lost connection during submission is reported as unknown without sending twice', async () => {
  let submissions = 0;
  const adapter = new RemoteOrcaAdapter(async method => {
    if (method === 'bots.items.owner.show') return { item };
    submissions++;
    throw new Error('Connection closed before acknowledgement');
  }, capabilities);
  assert.deepEqual(await adapter.submitChoice(request), { kind: 'unknown', requestId });
  assert.equal(submissions, 1);
});

test('invalid pairing input is rejected before connecting and bare IPs explain how to issue a runtime link', async () => {
  await assert.rejects(() => connectWithPairingCode('https://example.com/'), /orca-ide pair --address example\.com:6768/);
  await assert.rejects(() => connectWithPairingCode('100.64.1.20:6768'), /orca-ide pair --address 100\.64\.1\.20:6768/);
  await assert.rejects(() => connectWithPairingCode('not-valid'), /런타임 페어링 링크/);
  assert.equal(diagnoseBareAddress('100.64.1.20'), '100.64.1.20:6768');
  assert.equal(applyEndpointOverride('ws://127.0.0.1:6768/', '100.64.1.20:6768'), 'ws://100.64.1.20:6768/');
  assert.equal(applyEndpointOverride('ws://127.0.0.1:6768/', 'oracle.tail1234.ts.net:6768'), 'ws://oracle.tail1234.ts.net:6768/');
  assert.throws(() => applyEndpointOverride('ws://127.0.0.1:6768/', '100.64.1.20:6768/extra'), /덮어쓰기/);
});

test('remote working status maps to the existing In progress filter', async () => {
  const adapter = new RemoteOrcaAdapter(async () => ({
    items: [{ ...item, status: 'working', question: null }]
  }), capabilities);
  const page = await adapter.listItems({ botId, status: 'in_progress' });
  assert.equal(page.items[0]?.status, 'in_progress');
});

const statusRequest = { botId, itemUid, nextStatus: 'waiting' as const, expectedVersion: 2, requestId };
const waitingCapability = 'bots.item-waiting.v1';
const activeItem = { ...item, status: 'working', question: null };

test('remote status menu identifies allowed transitions and passes the required Waiting note', async () => {
  const calls: unknown[] = [];
  const adapter = new RemoteOrcaAdapter(async (method, params) => {
    calls.push([method, params]);
    return method === 'bots.items.owner.show' ? { item: activeItem } : { items: [{ uid: itemUid, eventId: 'e6' }] };
  }, [...capabilities, waitingCapability]);
  const detail = await adapter.getItem({ botId, itemUid });
  assert.equal(detail.capabilities.changeItemStatus, true);
  assert.deepEqual(detail.allowedTransitions, ['planned', 'waiting', 'closed']);
  assert.deepEqual(
    await adapter.changeItemStatus({ ...statusRequest, note: '  Preview CI  ' }),
    { kind: 'confirmed', requestId }
  );
  assert.deepEqual(calls.slice(1), [
    ['bots.items.owner.show', { item: itemUid, newest: true }],
    ['bots.items.owner.status', { items: [itemUid], status: 'waiting', note: 'Preview CI' }]
  ]);
});

test('remote status rejects a missing or multiline note, a stale item and unavailable transitions', async () => {
  let writes = 0;
  const invoke = async (method: string) => {
    if (method === 'bots.items.owner.show') return { item: activeItem };
    writes++;
    return { items: [] };
  };
  const adapter = new RemoteOrcaAdapter(invoke, [...capabilities, waitingCapability]);
  await assert.rejects(() => adapter.changeItemStatus(statusRequest), /사유/);
  await assert.rejects(() => adapter.changeItemStatus({ ...statusRequest, note: 'A\nB' }), /한 줄/);
  await assert.rejects(() => adapter.changeItemStatus({ ...statusRequest, expectedVersion: 1, note: 'CI' }), /버전/);
  await assert.rejects(() => new RemoteOrcaAdapter(invoke, capabilities).changeItemStatus({ ...statusRequest, note: 'CI' }), /변경할 수/);
  assert.equal(writes, 0);
});

test('remote completion maps to done and missing event or disconnect stays unknown', async () => {
  const attempts: unknown[] = [];
  const adapter = new RemoteOrcaAdapter(async (method, params) => {
    if (method === 'bots.items.owner.show') return { item: activeItem };
    attempts.push(params);
    if (attempts.length === 2) throw new Error('disconnected');
    return { items: [{ uid: 'other-item', eventId: 'e6' }] };
  }, capabilities);
  const closing = { ...statusRequest, nextStatus: 'closed' as const };
  assert.deepEqual(await adapter.changeItemStatus(closing), { kind: 'unknown', requestId });
  assert.deepEqual(await adapter.changeItemStatus(closing), { kind: 'unknown', requestId });
  assert.deepEqual(attempts, [
    { items: [itemUid], status: 'done' }, { items: [itemUid], status: 'done' }
  ]);
});
