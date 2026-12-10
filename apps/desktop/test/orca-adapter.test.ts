import assert from 'node:assert/strict';
import test from 'node:test';
import { OrcaReadAdapter } from '../../../packages/orca-adapter/src/index.ts';
import { validateList } from '../src/validation.ts';

const botId = 'test-bot';
const itemUid = 'test-item';
const sample = {
  uid: itemUid,
  owner: { botId },
  number: 7,
  title: 'Synthetic question',
  description: null,
  status: 'needs_you',
  updatedAt: 1_800_000_000_000,
  version: 3,
  question: {
    eventId: 'e2',
    text: 'Pick a result.',
    decisions: [{ question: 'Which result?', replies: [{ label: 'Keep' }, { label: 'Review' }] }]
  }
};

test('Orca read adapter handles local bot IDs, source statuses, replies, and cursor', async () => {
  const commands: string[][] = [];
  const adapter = new OrcaReadAdapter(async args => {
    commands.push(args);
    return {
      ok: true,
      result: {
        bots: [{ id: botId, name: 'Synthetic Bot' }],
        items: [sample, { ...sample, uid: 'waiting-item', status: 'waiting', question: null }],
        nextCursor: '1800000000000:7',
        item: sample
      }
    };
  });
  assert.deepEqual(await adapter.listBots(), [{ id: botId, name: 'Synthetic Bot' }]);
  const page = await adapter.listItems(validateList({ botId, status: 'waiting', cursor: '1800000000000:9' }));
  assert.deepEqual(page.items.map(item => item.status), ['needs_you', 'waiting']);
  assert.equal(page.nextCursor, '1800000000000:7');
  const item = await adapter.getItem({ botId, itemUid });
  assert.deepEqual(item.question?.choices.map(choice => choice.label), ['Keep', 'Review']);
  assert.equal(item.demo, false);
  assert.equal(item.capabilities.submitChoice, false);
  await assert.rejects(() => adapter.submitChoice(), /원본 Orca/);
  assert.deepEqual(commands, [
    ['bot', 'list'],
    ['bot', 'chats', '--bot', botId, '--all'],
    ['orchestration', 'inbox', '--limit', '100'],
    ['bot', 'item', 'list', '--bot', botId, '--all', '--limit', '50', '--status', 'waiting', '--cursor', '1800000000000:9'],
    ['bot', 'item', 'show', itemUid]
  ]);
});

test('Orca read adapter rejects mismatched ownership and unsupported argument forms', async () => {
  const adapter = new OrcaReadAdapter(async () => ({ ok: true, result: { item: sample } }));
  await assert.rejects(() => adapter.getItem({ botId: 'other-bot', itemUid }), /다른 Bot/);
  await assert.rejects(() => adapter.getItem({ botId, itemUid: '--help' }), /식별자/);
  assert.throws(() => validateList({ botId, cursor: '1:2 --json' }), /cursor/);
});

test('reads Orca Dispatch lineage, reports and conversation provenance from Item list and detail', async () => {
  const request = {
    ...sample,
    chat: { id: 'chat-checks', title: 'Run checks' },
    madeBy: { botId: 'planner', name: 'Planner', chatId: 'source-chat' },
    links: [
      { kind: 'dispatch', ref: 'd-start', latest: 'd-follow-up', title: 'Inspect logs', state: 'completed', host: 'runner', report: { subject: 'Passed', body: 'No failures in the test logs.' } },
      { kind: 'dispatch', ref: 'd-follow-up', latest: null, state: 'completed' },
      { kind: 'dispatch', ref: 'd-failed', latest: null, state: 'failed', reason: 'Runner unavailable' },
      { kind: 'dispatch', ref: 'd-future', state: 'future-state' },
      { kind: 'pr', ref: 'owner/app#1' },
      null
    ]
  };
  const adapter = new OrcaReadAdapter(async () => ({ ok: true, result: { items: [request], item: request } }));
  const { items: [listed] } = await adapter.listItems({ botId });
  const detail = await adapter.getItem({ botId, itemUid });
  assert.deepEqual(listed?.handoffFrom, { botId: 'planner', sessionId: 'source-chat' });
  assert.deepEqual(listed?.dispatches, [
    { id: 'd-follow-up', title: 'Inspect logs', state: 'completed', host: 'runner', report: 'Passed\nNo failures in the test logs.' },
    { id: 'd-failed', state: 'failed', report: 'Runner unavailable' },
    { id: 'd-future', state: 'unknown' }
  ]);
  assert.deepEqual(detail.dispatches, listed?.dispatches);
});

test('the local read adapter finds cross-Bot handoffs in Orca mail without exposing its text', async () => {
  const adapter = new OrcaReadAdapter(async args => ({
    ok: true,
    result: args[0] === 'orchestration' ? { messages: [
      { type: 'handoff', from_handle: 'orca_session_id:planner-chat', to_handle: 'orca_session_id:ops-chat',
        subject: 'Deploy a canary', body: 'Source Item: #42\nPrivate rollout notes.' },
      { type: 'handoff', from_handle: 'orca_session_id:planner-chat', to_handle: 'orca_session_id:unlinked',
        subject: 'Review the rollout plan', body: 'Look at Item #42 on the target Bot.' },
      { type: 'status', from_handle: 'orca_session_id:planner-chat', to_handle: 'orca_session_id:ops-chat',
        subject: 'Item #41' }
    ] } : args[1] === 'list' ? { bots: [
      { id: 'planner', name: 'Planner' },
      { id: 'ops', name: 'Operations' }
    ] } : { chats: args.includes('planner')
      ? [{ id: 'planner-chat', title: 'Release planning', home: true }]
      : [{ id: 'ops-chat', title: 'Planner: Deploy a canary', home: false },
        { id: 'unlinked', title: 'Planner: Review the rollout plan', home: false }] }
  }));

  const bots = await adapter.listBots();
  assert.deepEqual(bots[1]?.sessions?.[0]?.handoffs, [{ sourceSessionId: 'planner-chat', itemNumber: 42, sourceBotId: 'planner' }]);
  assert.deepEqual(bots[1]?.sessions?.[1]?.handoffs, [{ sourceSessionId: 'planner-chat', viaSession: true, sourceBotId: 'planner' }]);
  assert.doesNotMatch(JSON.stringify(bots), /Private rollout notes/);
});


test('local Orca follows mail from one Bot into sessions outside its chat list', async () => {
  const adapter = new OrcaReadAdapter(async args => ({
    ok: true,
    result: args[0] === 'orchestration' ? { messages: [
      { type: 'handoff', from_handle: 'orca_session_id:home', to_handle: 'orca_session_id:child' },
      { type: 'handoff', from_handle: 'orca_session_id:child', to_handle: 'orca_session_id:nested' },
      { type: 'handoff', from_handle: 'orca_session_id:other', to_handle: 'orca_session_id:unrelated' }
    ] } : args[1] === 'list' ? { bots: [{ id: 'planner', name: 'Planner' }] }
      : { chats: [{ id: 'home', title: 'Planning', home: true }] }
  }));
  const [bot] = await adapter.listBots();
  assert.deepEqual(bot?.sessions?.map(session => [session.id, session.handoffs?.[0]?.sourceSessionId]), [
    ['child', 'home'], ['nested', 'child']
  ]);
});
