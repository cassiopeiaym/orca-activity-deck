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
