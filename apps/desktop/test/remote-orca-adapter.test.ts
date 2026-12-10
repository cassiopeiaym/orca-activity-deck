import assert from 'node:assert/strict';
import test from 'node:test';
import { readJournalHandoffs, readLocalHandoffs } from '../../../packages/orca-adapter/src/chat-handoffs.ts';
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

test('loads real Bot chats and verifies cross-Bot routing from a journal handoff after a later turn', async () => {
  const seen: unknown[] = [];
  const address = 'orca_session_id:planner-live';
  const header = `──── From: ${address.toUpperCase()} (${address}) (handoff) ────\nSubject: `;
  const subject = 'Audit the next rollout batch';
  const note = 'Source Item: #42\nPrivate context.';
  const prompt = `${header}${subject}\n${note}`;
  const sender = { bot: true, party: { address, orcaSessionId: 'planner-live' } };
  const adapter = new RemoteOrcaAdapter(async (method, params) => {
    seen.push([method, params]);
    const args = params as Record<string, unknown>;
    switch (String(method)) {
      case 'bots.roster':
        return { bots: [{ id: 'planner', name: 'Planner', chats: { count: 1, home: true } },
          { id: 'ops', name: 'Operations', chats: { count: 1, home: false } }] };
      case 'bots.chatTree':
        return { chats: args.botId === 'planner'
          ? [{ chatId: 'planner-chat', liveSessionId: 'planner-live', title: 'Release', origin: 'home', live: 'idle', closed: false }]
          : [{ chatId: 'ops-chat', title: 'Planner: Audit the next rollout batch', origin: 'side',
              live: 'replying', lastActiveAt: 1_800_000_000_000, closed: false }] };
      case 'agentSession.history':
        if (args.sessionId !== 'ops-chat') return { ok: true, page: { sessionId: args.sessionId, items: [], hasOlder: false } };
        return { ok: true, page: {
          sessionId: 'ops-chat',
          items: args.direction === 'tail' ? [{ body: { kind: 'message', role: 'assistant', blocks: [] } }] :
            [{ body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: prompt }],
              from: { kind: 'agent', senders: [sender], orchestration: { message: 'mail-notice',
                messages: [{ from: address, content: {
                  subject: [header.length, header.length + subject.length],
                  body: [header.length + subject.length + 1, prompt.length]
                } }] } }
            } }],
          hasOlder: args.direction === 'tail',
          window: { nextCursor: { epoch: 'e1', sequence: 2 } }
        } };
      default:
        throw Error('Unexpected Orca RPC');
    }
  }, ['bots.items.v1']);

  const bots = await adapter.listBots();
  assert.deepEqual(bots[1]?.sessions?.[0]?.handoffs, [{ sourceSessionId: 'planner-chat', itemNumber: 42, sourceBotId: 'planner' }]);
  assert.equal(bots[1]?.sessions?.[0]?.state, 'active');
  assert.doesNotMatch(JSON.stringify(bots), /Private context/);
  await adapter.listBots();
  const history = seen.filter(call => (call as unknown[])[0] === 'agentSession.history') as [string, { sessionId: string }][];
  assert.equal(history.filter(([, args]) => args.sessionId === 'planner-chat').length, 1);
  assert.equal(history.filter(([, args]) => args.sessionId === 'planner-live').length, 1);
  assert.equal(history.filter(([, args]) => args.sessionId === 'ops-chat').length, 2);
});

test('only a host-authored opening handoff provides timing evidence', () => {
  const address = 'orca_session_id:source-chat';
  const header = `──── From: ${address.toUpperCase()} (${address}) (handoff) ────\nSubject: `;
  const subject = 'Verify the rollout';
  const observedAt = 1_800_000_000_000;
  const text = header + subject;
  const entry = { observedAt, body: {
    kind: 'message', role: 'user', blocks: [{ type: 'text', text }],
    from: { kind: 'agent', senders: [{ bot: true, party: { address, orcaSessionId: 'source-chat' } }],
      orchestration: { message: 'mail-notice', messages: [{ from: address,
        content: { subject: [header.length, text.length] } }] } }
  } };
  const sessionLink = { sourceSessionId: 'source-chat', viaSession: true };
  assert.deepEqual(readJournalHandoffs([entry], true), [{ ...sessionLink, openedAt: observedAt }]);
  assert.deepEqual(readJournalHandoffs([entry], false), [sessionLink]);
  assert.deepEqual(readJournalHandoffs([{ body: { kind: 'message', role: 'user' } }, entry], true), [sessionLink]);
  assert.deepEqual(readJournalHandoffs([{ observedAt, body: { ...entry.body, from: undefined } }], true), []);
});

test('an explicit origin UID outranks an Item number and ambiguous numbers leave a session link', () => {
  const row = {
    type: 'handoff', from_handle: 'orca_session_id:source-chat', to_handle: 'orca_session_id:target-chat',
    subject: 'Source Item: #42'
  };
  const uid = 'ad6ca3d2-4f76-4daf-97da-702bd0db4222';
  const parsed = readLocalHandoffs([{ ...row, body: `Source Item UID: ${uid}` }]);
  assert.deepEqual(parsed.get('target-chat'), [{ sourceSessionId: 'source-chat', itemUid: uid }]);
  assert.deepEqual(readLocalHandoffs([{ ...row, body: 'Source Item: #43' }]).get('target-chat'),
    [{ sourceSessionId: 'source-chat', viaSession: true }]);
});

test('discovers sessions launched by a single Bot and follows their launch records', async () => {
  const historyCalls: string[] = [];
  const start = (id: string, name: string) => ({ body: {
    kind: 'agent-handoff', agent: { name, party: { address: `orca_session_id:${id}`, orcaSessionId: id } }
  } });
  const adapter = new RemoteOrcaAdapter(async (method, raw) => {
    if (method === 'bots.roster') {
      return { bots: [{ id: 'planning', name: 'Planner', chats: { count: 1, home: true } }] };
    }
    if (method === 'bots.chatTree') {
      return { chats: [{ chatId: 'seed', title: 'Home', origin: 'home', lastActiveAt: 1800000000000 }] };
    }
    if (method === 'agentSession.history') {
      const sessionId = (raw as { sessionId: string }).sessionId;
      historyCalls.push(sessionId);
      const items = sessionId === 'seed' ? [start('worker', 'Canary checker')] :
        sessionId === 'worker' ? [start('nested', 'Log reviewer')] : [];
      return { ok: true, page: { sessionId, items, hasOlder: false } };
    }
    throw Error('Unexpected request');
  }, []);
  let bots = await adapter.listBots();
  for (let attempt = 0; attempt < 2; attempt++) bots = await adapter.listBots();
  assert.deepEqual(historyCalls, ['seed', 'worker', 'nested']);
  assert.deepEqual(bots[0]?.sessions?.map(session => [session.id, session.handoffs?.[0]?.sourceSessionId]),
    [['worker', 'seed'], ['nested', 'worker']]);
  assert.ok(bots[0]?.sessions?.every(session => session.agent));
});


test('finds an older session launch by continuing journal pagination on the next poll', async () => {
  const directions: string[] = [];
  const adapter = new RemoteOrcaAdapter(async (method, params) => {
    if (method === 'bots.roster') return { bots: [{ id: 'planner', name: 'Planner' }] };
    if (method === 'bots.chatTree') return { chats: [{ chatId: 'root', title: 'Planning', lastActiveAt: 1_800_000_000_000 }] };
    if (method !== 'agentSession.history') throw Error('Unexpected Orca RPC');
    const args = params as { sessionId: string; direction: string; cursor?: { seq: number } };
    const page = (args.cursor?.seq ?? 0) + 1;
    directions.push(args.direction);
    return { ok: true, page: {
      sessionId: args.sessionId, hasOlder: page < 4, window: { nextCursor: { seq: page } },
      items: page === 4 ? [{ body: {
        kind: 'agent-start', worker: { name: 'Checks', party: { orcaSessionId: 'checks' } }, dispatchId: 'd-1'
      } }] : []
    } };
  }, []);
  assert.equal((await adapter.listBots())[0]?.sessions, undefined);
  assert.deepEqual(directions, ['tail', 'before', 'before']);
  assert.deepEqual((await adapter.listBots())[0]?.sessions?.[0]?.handoffs, [
    { sourceSessionId: 'root', sourceBotId: 'planner', viaSession: true, dispatchId: 'd-1' }
  ]);
  assert.deepEqual(directions, ['tail', 'before', 'before', 'before']);
});
