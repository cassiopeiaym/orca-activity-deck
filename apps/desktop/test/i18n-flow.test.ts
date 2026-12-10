import assert from 'node:assert/strict';
import test from 'node:test';
import { DemoAdapter } from '../../../packages/core/src/index.ts';
import { RemoteOrcaAdapter } from '../../../packages/orca-adapter/src/index.ts';
import { readBotSessions, readItem } from '../../../packages/orca-adapter/src/response.ts';
import { getLocale, setLocale, statusText, t } from '../src/i18n.ts';

test('a profile without a saved language starts in English', () => {
  assert.equal(getLocale(), 'en');
  assert.equal(t('action.settings'), 'Settings');
});

test('i18n switches between Korean and English and interpolates variables', () => {
  const original = getLocale();
  try {
    setLocale('ko');
    assert.equal(getLocale(), 'ko');
    assert.equal(statusText('in_progress'), '진행 중');
    assert.equal(t('list.count', { count: 6 }), '표시 6개');
    assert.equal(t('state.remoteConnected', { address: '100.64.1.20:6768' }), '원격 연결됨 · 100.64.1.20:6768');

    setLocale('en');
    assert.equal(getLocale(), 'en');
    assert.equal(statusText('in_progress'), 'In progress');
    assert.equal(statusText('needs_you'), 'Needs you');
    assert.equal(t('list.count', { count: 6 }), 'Showing 6 items');
    assert.equal(t('action.settings'), 'Settings');
    assert.equal(t('flow.incoming', { source: 'Ops Bot' }), 'Source conversation · Ops Bot');
  } finally {
    setLocale(original);
  }
});

test('Orca adapter parses optional bot sessions and item handoff links defensively', async () => {
  assert.equal(readBotSessions({ count: 2, home: true }), undefined);
  const sessions = readBotSessions([
    { id: 'chat-1', title: 'Release Planning', status: 'working', updatedAt: 1_800_000_000_000 },
    { id: 'bad id with spaces', title: 'Ignored' },
    { id: 'chat-2', name: 'Ops Escalation', state: 'waiting' },
    { id: 'chat-3', title: 'Archived Home Chat', lastActivityAt: 1_800_000_000_000, closed: true }
  ]);
  assert.equal(sessions?.length, 3);
  assert.equal(sessions?.[0]?.title, 'Release Planning');
  assert.equal(sessions?.[0]?.state, 'active');
  assert.equal(sessions?.[1]?.state, 'waiting');
  assert.equal(sessions?.[2]?.state, 'closed');

  const itemFromMadeBy = readItem({
    uid: 'item-11',
    owner: { botId: 'bot-ops' },
    number: 11,
    title: 'Investigate canary',
    description: 'Created by another bot',
    status: 'working',
    updatedAt: 1_800_000_000_000,
    version: 1,
    chat: { id: 'chat-ops', kind: 'home', title: 'Ops Home Chat' },
    madeBy: { botId: 'bot-plan', summary: 'Delegated from planner' }
  }, 'bot-ops');
  assert.equal(itemFromMadeBy.sessionId, 'chat-ops');
  assert.equal(itemFromMadeBy.sessionTitle, 'Ops Home Chat');
  assert.equal(itemFromMadeBy.handoffFrom?.botId, 'bot-plan');

  const item = readItem({
    uid: 'item-10',
    owner: { botId: 'bot-plan' },
    number: 10,
    title: 'Prepare deployment',
    description: 'Synthetic test item',
    status: 'working',
    updatedAt: 1_800_000_000_000,
    version: 3,
    chat: { id: 'chat-1', title: 'Release Planning' },
    handoffFrom: { botId: 'bot-triage', itemUid: 'item-2', summary: 'Triaged bug' },
    handoffTo: [{ botId: 'bot-ops', itemUid: 'item-20', summary: 'Run canary' }]
  }, 'bot-plan');

  assert.equal(item.sessionId, 'chat-1');
  assert.equal(item.sessionTitle, 'Release Planning');
  assert.equal(item.handoffFrom?.botId, 'bot-triage');
  assert.equal(item.handoffTo?.[0]?.botId, 'bot-ops');
  assert.equal(item.handoffTo?.[0]?.summary, 'Run canary');

  const calls: unknown[] = [];
  const adapter = new RemoteOrcaAdapter(async (method, params) => {
    calls.push([method, params]);
    return {
      bots: [
        { id: 'bot-plan', name: 'Planning Bot', chats: [{ id: 'chat-1', title: 'Release Planning', status: 'active' }] },
        { id: 'bot-ops', name: 'Ops Bot' }
      ]
    };
  }, ['bots.items.v1']);

  const bots = await adapter.listBots();
  assert.deepEqual(calls, [
    ['bots.roster', { withoutChats: false }], ['bots.chatTree', { botId: 'bot-ops' }],
    ['agentSession.history', { sessionId: 'chat-1', direction: 'tail', limit: 80 }]
  ]);
  assert.equal(bots[0]?.sessions?.[0]?.title, 'Release Planning');
  assert.equal(bots[1]?.sessions, undefined);
});

test('DemoAdapter preserves 6 synthetic items while exposing sessions and bot handoffs', async () => {
  const demo = new DemoAdapter();
  const bots = await demo.listBots();
  assert.equal(bots.length, 2);
  assert.ok((bots[0]?.sessions?.length ?? 0) >= 1);

  const pageA = await demo.listItems({ botId: 'bot-a' });
  const pageA2 = pageA.nextCursor ? await demo.listItems({ botId: 'bot-a', cursor: pageA.nextCursor }) : { items: [] };
  const allA = [...pageA.items, ...pageA2.items];
  assert.equal(allA.length, 3);
  assert.ok(allA.some(item => item.sessionTitle && (item.handoffTo?.length ?? 0) > 0));
});
