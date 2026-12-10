import type { Bot, BotSession, ChoiceRequest, SessionHandoff, Item, ItemPort, ListQuery, MutationResult, Page, Ref, Status, StatusRequest } from '../../core/src/index.ts';
import { validateWaitingNote } from '../../core/src/index.ts';
import { includeLaunchedSessions, mergeHandoffs, projectHandoffChats, readChatCatalog, readJournalHandoffs, readJournalLaunches, type SessionLaunch } from './chat-handoffs.ts';
import { array, cursorPattern, id, readBotSessions, readItem, record, text } from './response.ts';

export type OwnerMethod = 'bots.roster' | 'bots.chatTree' | 'bots.chats' | 'agentSession.history' | 'bots.items.owner.list' | 'bots.items.owner.show' | 'bots.items.owner.comment' | 'bots.items.owner.status';
export type OwnerRequest = (method: OwnerMethod, params: object) => Promise<unknown>;

export class OrcaRequestRejected extends Error {}

const ownerTargets: Status[] = ['planned', 'in_progress', 'waiting', 'closed'];
const wireStatuses: Partial<Record<Status, string>> = {
  planned: 'planned',
  in_progress: 'working',
  waiting: 'waiting',
  closed: 'done'
};

export class RemoteOrcaAdapter implements ItemPort {
  readonly canReply: boolean;
  private readonly canChangeStatus: boolean;
  private readonly canWait: boolean;
  private readonly journalAttempts = new Map<string, number>();
  private readonly journalHandoffs = new Map<string, {
    activity?: string; links: SessionHandoff[]; launches: SessionLaunch[]; cursor?: unknown
  }>();

  constructor(private readonly invoke: OwnerRequest, capabilities: readonly string[], {readOnly = false, repliesOnly = false} = {}) {
    this.canReply = !readOnly && [
      'bots.items.v1', 'bots.item-comment-question-id.v1', 'bots.item-comment-request-id.v1'
    ].every(capability => capabilities.includes(capability));
    this.canChangeStatus = !readOnly && !repliesOnly && capabilities.includes('bots.items.v1');
    this.canWait = capabilities.includes('bots.item-waiting.v1');
  }

  private mapItem(value: unknown, botId: string): Item {
    const item = readItem(value, botId, this.canReply);
    const allowedTransitions = this.canChangeStatus && item.status !== 'closed'
      ? ownerTargets.filter(target => target !== item.status && (target !== 'waiting' || this.canWait))
      : [];
    return {
      ...item,
      allowedTransitions,
      capabilities: { ...item.capabilities, changeItemStatus: allowedTransitions.length > 0 }
    };
  }

  async listBots(): Promise<Bot[]> {
    const result = record(await this.invoke('bots.roster', { withoutChats: false }));
    const bots = array(result.bots).map(value => {
      const bot = record(value);
      const sessions = readBotSessions(bot.chats ?? bot.sessions);
      return { id: id(bot.id), name: text(bot.name), ...(sessions ? { sessions } : {}) };
    });
    if (!bots.length) return bots;
    const nativeChats = await readChatCatalog(bots, async bot => {
      try {
        return readBotSessions(record(await this.invoke('bots.chatTree', { botId: bot.id })).chats);
      } catch {
        return readBotSessions(record(await this.invoke('bots.chats', { botId: bot.id, all: true })).chats);
      }
    });
    const launchesOf = (id: string) => this.journalHandoffs.get(id)?.launches ?? [];
    const current = includeLaunchedSessions(nativeChats, launchesOf);
    const probe = (sessions: BotSession[][]) => sessions.flat().flatMap(session => session.liveSessionId
      ? [session, { ...session, id: session.liveSessionId }] : [session]);
    const now = Date.now();
    const lastAttempt = (session: BotSession) => this.journalAttempts.get(session.id) ?? 0;
    const candidates = probe(current.catalog).filter(session => {
      const prior = this.journalHandoffs.get(session.id);
      const retryDue = now - lastAttempt(session) >= 15_000;
      if (!prior) return retryDue;
      return prior.activity !== session.updatedAt || prior.cursor || (session.agent && retryDue);
    }).sort((a, b) => lastAttempt(a) - lastAttempt(b) || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
    // A long conversation continues paging on future board polls.
    await Promise.allSettled(candidates.slice(0, 8).map(session => {
      this.journalAttempts.set(session.id, now);
      return this.refreshChatHandoffs(session);
    }));
    const latest = includeLaunchedSessions(nativeChats, launchesOf);
    const knownChats = new Set(probe(latest.catalog).map(chat => chat.id));
    for (const sessionId of this.journalAttempts.keys()) {
      if (knownChats.has(sessionId)) continue;
      this.journalHandoffs.delete(sessionId);
      this.journalAttempts.delete(sessionId);
    }
    return projectHandoffChats(bots, latest.catalog, session => mergeHandoffs(
      this.journalHandoffs.get(session.id)?.links ?? [],
      (session.liveSessionId && this.journalHandoffs.get(session.liveSessionId)?.links) || [],
      latest.links.get(session.id) ?? []
    ));
  }

  private async refreshChatHandoffs(session: BotSession): Promise<void> {
    const prior = this.journalHandoffs.get(session.id);
    let cursor = prior?.activity === session.updatedAt ? prior?.cursor : undefined;
    let links = prior?.links ?? [];
    const launches = [...(prior?.launches ?? [])];
    for (let page = 0; page < 3; page++) {
      const result = record(await this.invoke('agentSession.history', {
        sessionId: session.id, direction: cursor ? 'before' : 'tail', limit: 80,
        ...(cursor ? { cursor } : {})
      }));
      const history = record(result.page);
      if (history.sessionId !== session.id) return;
      links = mergeHandoffs(links, readJournalHandoffs(history.items, result.ok === true && history.hasOlder === false));
      launches.push(...readJournalLaunches(session.id, history.items));
      const next = history.hasOlder === true ? record(history.window).nextCursor : undefined;
      if (!next || JSON.stringify(next) === JSON.stringify(cursor)) {
        cursor = undefined;
        break;
      }
      cursor = next;
    }
    const distinct = new Map(launches.map(launch => [JSON.stringify([launch.sessionId, launch.handoff]), launch]));
    this.journalHandoffs.set(session.id, { activity: session.updatedAt, links, launches: [...distinct.values()], cursor });
  }

  async listItems({ botId, cursor, status }: ListQuery): Promise<Page> {
    if (cursor && !cursorPattern.test(cursor)) throw new Error('Orca 페이지 커서가 잘못되었습니다.');
    const result = record(await this.invoke('bots.items.owner.list', {
      botId: id(botId), closedLimit: 50, summary: true,
      ...(cursor ? { closedCursor: cursor, closedOnly: true } : {})
    }));
    const nextCursor = result.nextClosedCursor == null ? null : text(result.nextClosedCursor);
    if (nextCursor && !cursorPattern.test(nextCursor)) throw new Error('지원하지 않는 Orca 페이지 커서입니다.');
    return {
      items: array(result.items)
        .map(value => this.mapItem(value, botId))
        .filter(item => !status || item.status === status),
      nextCursor,
      limited: false
    };
  }

  async getItem(ref: Ref): Promise<Item> {
    const itemUid = id(ref.itemUid);
    const result = record(await this.invoke('bots.items.owner.show', { item: itemUid, newest: true }));
    const item = this.mapItem(result.item, id(ref.botId));
    if (item.itemUid !== itemUid) throw new Error('Orca 응답의 Item 식별자가 일치하지 않습니다.');
    return item;
  }

  async submitChoice(request: ChoiceRequest): Promise<MutationResult> {
    if (!this.canReply) throw new Error('이 Orca 서버는 안전한 선택형 응답을 지원하지 않습니다.');
    const item = await this.getItem(request);
    if (item.version !== request.expectedVersion) throw new Error('Item 버전이 바뀌었습니다. 새로고침해 주세요.');
    const { question } = item;
    if (item.status !== 'needs_you' || question?.kind !== 'single') {
      throw new Error('열린 단일 선택 질문에서만 응답할 수 있습니다.');
    }
    if (question.id !== request.questionId) throw new Error('질문이 바뀌었습니다. 새로고침해 주세요.');
    const choice = question.choices.find(entry => entry.id === request.choiceId);
    if (!choice) throw new Error('질문의 선택지가 바뀌었습니다. 새로고침해 주세요.');
    const requestId = id(request.requestId);
    try {
      const result = record(await this.invoke('bots.items.owner.comment', {
        item: item.itemUid, text: choice.label, questionId: question.id, requestId
      }));
      return { kind: typeof result.eventId === 'string' && result.eventId ? 'confirmed' : 'unknown', requestId };
    } catch (error) {
      if (error instanceof OrcaRequestRejected) throw error;
      return { kind: 'unknown', requestId };
    }
  }

  async changeItemStatus(request: StatusRequest): Promise<MutationResult> {
    const item = await this.getItem(request);
    if (item.version !== request.expectedVersion) throw new Error('Item 버전이 바뀌었습니다. 새로고침해 주세요.');
    const status = wireStatuses[request.nextStatus];
    if (!status || !item.allowedTransitions.includes(request.nextStatus)) {
      throw new Error('이 Item을 선택한 상태로 변경할 수 없습니다.');
    }
    const note = request.nextStatus === 'waiting' ? validateWaitingNote(request.note) : undefined;
    const requestId = id(request.requestId);
    try {
      const result = record(await this.invoke('bots.items.owner.status', {
        items: [item.itemUid], status, ...(note ? { note } : {})
      }));
      const row = array(result.items).map(record).find(entry => entry.uid === item.itemUid);
      const confirmed = typeof row?.eventId === 'string' && row.eventId.length > 0;
      return { kind: confirmed ? 'confirmed' : 'unknown', requestId };
    } catch (error) {
      if (error instanceof OrcaRequestRejected) throw error;
      return { kind: 'unknown', requestId };
    }
  }
}
