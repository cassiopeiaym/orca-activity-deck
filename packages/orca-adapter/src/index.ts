import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  Bot, Item, ItemPort, ListQuery, Page, Ref, SessionHandoff, Status
} from '../../core/src/index.ts';

import { includeLaunchedSessions, mergeHandoffs, projectHandoffChats, readChatCatalog, readLocalHandoffs, type SessionLaunch } from './chat-handoffs.ts';
import { array, cursorPattern, id, readBotSessions, readItem, record, text } from './response.ts';
export { RemoteOrcaAdapter, OrcaRequestRejected } from './remote.ts';
export { connectWithPairingCode, type PairedOrca } from './paired.ts';

const run = promisify(execFile);
const statusFlags: Record<Status, string> = {
  planned: 'planned',
  in_progress: 'in-progress',
  waiting: 'waiting',
  needs_you: 'needs-you',
  closed: 'done,canceled'
};
type OrcaRunner = (args: string[]) => Promise<unknown>;

async function runLocalOrca(args: string[]): Promise<unknown> {
  const executable = process.platform === 'linux' ? 'orca-ide' : 'orca';
  // Do not inherit a Bot identity or a paired-server override into owner-local reads.
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('ORCA_')) delete env[key];
  }
  try {
    const { stdout } = await run(executable, [...args, '--environment', 'local', '--json'], {
      env, timeout: 10_000, maxBuffer: 4 * 1024 * 1024
    });
    return JSON.parse(stdout) as unknown;
  } catch {
    throw new Error(`${executable}에서 로컬 Orca를 읽지 못했습니다. CLI와 Orca 실행 상태를 확인해 주세요.`);
  }
}

export class OrcaReadAdapter implements ItemPort {
  private localHandoffs = new Map<string, SessionHandoff[]>();

  constructor(private readonly invoke: OrcaRunner = runLocalOrca) {}

  private async result(args: string[]): Promise<Record<string, unknown>> {
    const envelope = record(await this.invoke(args));
    if (envelope.ok !== true) throw new Error('로컬 Orca가 조회 요청을 완료하지 못했습니다.');
    return record(envelope.result);
  }

  async listBots(): Promise<Bot[]> {
    const result = await this.result(['bot', 'list']);
    const bots = array(result.bots).map(value => {
      const bot = record(value);
      return { id: id(bot.id), name: text(bot.name) };
    });
    if (!bots.length) return bots;
    const [chats, recent] = await Promise.all([
      readChatCatalog(bots, async bot => readBotSessions((await this.result(['bot', 'chats', '--bot', bot.id, '--all'])).chats)),
      this.result(['orchestration', 'inbox', '--limit', '100'])
        .then(result => readLocalHandoffs(result.messages)).catch(() => new Map<string, SessionHandoff[]>())
    ]);
    const targets = new Set([...this.localHandoffs.keys(), ...recent.keys()]);
    const byTarget = new Map<string, SessionHandoff[]>();
    const bySource = new Map<string, SessionLaunch[]>();
    for (const sessionId of targets) {
      const links = mergeHandoffs(this.localHandoffs.get(sessionId) ?? [], recent.get(sessionId) ?? []);
      byTarget.set(sessionId, links);
      for (const handoff of links) {
        const children = bySource.get(handoff.sourceSessionId) ?? [];
        children.push({ sessionId, title: '', handoff });
        bySource.set(handoff.sourceSessionId, children);
      }
    }
    const { catalog, links } = includeLaunchedSessions(chats, sessionId => bySource.get(sessionId) ?? []);
    const handoffs = new Map<string, SessionHandoff[]>();
    for (const session of catalog.flat()) {
      const combined = mergeHandoffs(links.get(session.id) ?? [], byTarget.get(session.id) ?? [],
        (session.liveSessionId && byTarget.get(session.liveSessionId)) || []);
      if (combined.length) handoffs.set(session.id, combined);
    }
    this.localHandoffs = handoffs;
    return projectHandoffChats(bots, catalog, session => handoffs.get(session.id) ?? []);
  }

  async listItems(query: ListQuery): Promise<Page> {
    const botId = id(query.botId);
    const args = ['bot', 'item', 'list', '--bot', botId, '--all', '--limit', '50'];
    if (query.status) args.push('--status', statusFlags[query.status]);
    if (query.cursor !== undefined) {
      if (!cursorPattern.test(query.cursor)) throw new Error('Orca 페이지 커서가 잘못되었습니다.');
      args.push('--cursor', query.cursor);
    }
    const result = await this.result(args);
    const nextCursor = result.nextCursor == null ? null : text(result.nextCursor);
    if (nextCursor !== null && !cursorPattern.test(nextCursor)) {
      throw new Error('Orca가 지원하지 않는 형식의 페이지 커서를 반환했습니다.');
    }
    return { items: array(result.items).map(value => readItem(value, botId)), nextCursor, limited: false };
  }

  async getItem(ref: Ref): Promise<Item> {
    const itemUid = id(ref.itemUid);
    const result = await this.result(['bot', 'item', 'show', itemUid]);
    const item = readItem(result.item, id(ref.botId));
    if (item.itemUid !== itemUid) throw new Error('Orca 응답의 Item 식별자가 일치하지 않습니다.');
    return item;
  }

  async submitChoice(): Promise<never> {
    throw new Error('실제 선택형 응답은 원본 Orca에서 처리해 주세요.');
  }

  async changeItemStatus(): Promise<never> {
    throw new Error('실제 상태 변경은 원본 Orca에서 처리해 주세요.');
  }
}
