import type { Bot, BotSession, ChoiceRequest, SessionHandoff, Item, ItemPort, ListQuery, MutationResult, Page, Ref, Status, StatusRequest } from '../../core/src/index.ts';
import { validateWaitingNote } from '../../core/src/index.ts';
import { mergeHandoffs, projectHandoffChats, readChatCatalog, readChats, readJournalHandoffs } from './chat-handoffs.ts';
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
  private readonly journalHandoffs = new Map<string, { activity?: string; links: SessionHandoff[] }>();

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
    if (bots.length < 2) return bots;
    const chats = await readChatCatalog(bots, async bot => {
      try {
        return readChats(record(await this.invoke('bots.chatTree', { botId: bot.id })).chats);
      } catch {
        return readChats(record(await this.invoke('bots.chats', { botId: bot.id, all: true })).chats);
      }
    });
    const candidates = chats.flat().filter(({ session, side }) =>
      side && (!this.journalHandoffs.has(session.id) ||
        this.journalHandoffs.get(session.id)?.activity !== session.updatedAt)
    ).sort((a, b) => (b.session.updatedAt ?? '').localeCompare(a.session.updatedAt ?? ''));
    // Inspect recent side chats first and reuse their provenance while the roster is unchanged.
    await Promise.allSettled(candidates.slice(0, 8).map(({ session }) => this.refreshChatHandoffs(session)));
    const knownChats = new Set(chats.flat().map(chat => chat.session.id));
    for (const sessionId of this.journalHandoffs.keys()) {
      if (!knownChats.has(sessionId)) this.journalHandoffs.delete(sessionId);
    }
    return projectHandoffChats(bots, chats, session => this.journalHandoffs.get(session.id)?.links ?? []);
  }

  private async refreshChatHandoffs(session: BotSession): Promise<void> {
    const prior = this.journalHandoffs.get(session.id);
    let links = prior?.links ?? [];
    let cursor: unknown;
    for (let page = 0; page < (prior ? 1 : 3); page++) {
      const result = record(await this.invoke('agentSession.history', {
        sessionId: session.id, direction: cursor ? 'before' : 'tail', limit: 80,
        ...(cursor ? { cursor } : {})
      }));
      const history = record(result.page);
      if (history.sessionId !== session.id) return;
      links = mergeHandoffs(links, readJournalHandoffs(history.items, result.ok === true && history.hasOlder === false));
      if (history.hasOlder !== true) break;
      cursor = record(history.window).nextCursor;
      if (!cursor) break;
    }
    this.journalHandoffs.set(session.id, { activity: session.updatedAt, links });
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
