export type Status = 'planned' | 'in_progress' | 'waiting' | 'needs_you' | 'closed';
export type SessionHandoff = { sourceSessionId: string; sourceBotId?: string } & (
  { itemUid: string; itemNumber?: never; openedAt?: never; viaSession?: never } |
  { itemUid?: never; itemNumber: number; openedAt?: never; viaSession?: never } |
  { itemUid?: never; itemNumber?: never; openedAt: number; viaSession?: never } |
  { itemUid?: never; itemNumber?: never; viaSession: true; openedAt?: number; dispatchId?: string }
);
export type BotSession = {
  id: string;
  title: string;
  state?: 'active' | 'idle' | 'waiting' | 'closed';
  updatedAt?: string;
  handoffs?: SessionHandoff[];
  liveSessionId?: string;
  agent?: boolean;
};
export type Bot = { id: string; name: string; sessions?: BotSession[] };
export type Choice = { id: string; label: string; description: string };
export type Question = { id: string; kind: 'single' | 'read_only'; prompt: string; createdAt: string; choices: Choice[] };
export type Capabilities = { readItems: boolean; submitChoice: boolean; changeItemStatus: boolean; openInOrca: boolean };
export type HandoffLink = { botId: string; itemUid?: string; sessionId?: string; sessionTitle?: string; summary?: string };
export type DispatchState = 'working' | 'completed' | 'failed' | 'stopped' | 'unknown' | 'missing';
export type ItemDispatch = { id: string; title?: string; state: DispatchState; host?: string; report?: string };
export type Item = {
  botId: string;
  itemUid: string;
  displayNumber: number;
  title: string;
  description: string;
  status: Status;
  updatedAt: string;
  version: number;
  question: Question | null;
  waitingNote?: string;
  sessionId?: string;
  sessionTitle?: string;
  handoffFrom?: HandoffLink;
  handoffTo?: HandoffLink[];
  dispatches?: ItemDispatch[];
  allowedTransitions: Status[];
  capabilities: Capabilities;
  demo: boolean;
};
export type ListQuery = { botId: string; status?: Status; cursor?: string };
export type Page = { items: Item[]; nextCursor: string | null; limited: boolean };
export type Ref = { botId: string; itemUid: string };
export type ChoiceRequest = Ref & { questionId: string; choiceId: string; expectedVersion: number; requestId: string };
export type StatusRequest = Ref & { nextStatus: Status; note?: string; expectedVersion: number; requestId: string };
export type MutationResult = { kind: 'confirmed' | 'unknown'; requestId: string };
export interface ItemPort {
  listBots(): Promise<Bot[]>;
  listItems(query: ListQuery): Promise<Page>;
  getItem(query: Ref): Promise<Item>;
  submitChoice(request: ChoiceRequest): Promise<MutationResult>;
  changeItemStatus(request: StatusRequest): Promise<MutationResult>;
}
export const waitingNoteLimit = 200;
export function validateWaitingNote(value: unknown): string {
  const note = typeof value === 'string' ? value.trim() : '';
  if (!note) throw new Error('대기 사유를 입력해 주세요.');
  if (/\r|\n/.test(note) || note.length > waitingNoteLimit) {
    throw new Error(`대기 사유는 한 줄로 ${waitingNoteLimit}자까지 입력할 수 있습니다.`);
  }
  return note;
}
export const itemKey = (ref: Ref): string => JSON.stringify([ref.botId, ref.itemUid]);
export function orderedItems(items: Item[]): Item[] {
  return [...items].sort((a, b) => {
    if (a.status === 'needs_you' && b.status !== 'needs_you') return -1;
    if (b.status === 'needs_you' && a.status !== 'needs_you') return 1;
    return a.status === 'needs_you' && b.status === 'needs_you'
      ? (a.question?.createdAt ?? a.updatedAt).localeCompare(b.question?.createdAt ?? b.updatedAt)
      : b.updatedAt.localeCompare(a.updatedAt);
  });
}
export async function collectItems(adapter: ItemPort, filter: { botId?: string; status?: Status }): Promise<Item[]> {
  const bots = filter.botId ? [{ id: filter.botId }] : await adapter.listBots();
  const items: Item[] = [];
  for (const bot of bots) {
    let cursor: string | undefined;
    const seen = new Set<string>();
    do {
      const page: Page = await adapter.listItems({ botId: bot.id, status: filter.status, cursor });
      items.push(...page.items);
      if (!page.nextCursor) break;
      if (seen.has(page.nextCursor)) throw new Error('Repeated page cursor');
      seen.add(page.nextCursor);
      cursor = page.nextCursor;
    } while (true);
  }
  return orderedItems(items);
}
const capabilities: Capabilities = { readItems: true, submitChoice: true, changeItemStatus: true, openInOrca: false };
const question = (id: string, createdAt: string): Question => ({ id, kind: 'single', prompt: '다음 작업의 우선순위를 선택하세요', createdAt, choices: [{ id: 'now', label: '지금 진행', description: '이 항목을 먼저 처리합니다.' }, { id: 'later', label: '나중에 진행', description: '다른 작업 후 처리합니다.' }] });
const make = (
  botId: string,
  itemUid: string,
  displayNumber: number,
  title: string,
  status: Status,
  updatedAt: string,
  q: Question | null,
  flow: Pick<Item, 'sessionId' | 'sessionTitle' | 'handoffFrom' | 'handoffTo' | 'dispatches'> = {}
): Item => ({
  botId,
  itemUid,
  displayNumber,
  title,
  description: `${title}에 관한 합성 Item 설명입니다. 실제 Bot 데이터가 아닙니다.`,
  status,
  updatedAt,
  version: 1,
  question: q,
  ...flow,
  allowedTransitions: status === 'needs_you' ? ['in_progress'] : status === 'in_progress' ? ['closed'] : [],
  capabilities: { ...capabilities },
  demo: true
});
export class DemoAdapter implements ItemPort {
  private bots: Bot[] = [
    {
      id: 'bot-a',
      name: '데모 · 기획 Bot',
      sessions: [
        { id: 'sess-plan-rel', title: 'v0.1.3 릴리스 기획 세션', state: 'active', updatedAt: '2026-11-25T10:00:00Z' },
        { id: 'sess-sec-audit', title: '정기 보안 점검 세션', state: 'closed', updatedAt: '2026-11-21T10:00:00Z' }
      ]
    },
    {
      id: 'bot-b',
      name: '데모 · 운영 Bot',
      sessions: [
        { id: 'sess-ops-live', title: '실시간 배포 & 장애 대응', state: 'active', updatedAt: '2026-11-28T10:00:00Z' }
      ]
    }
  ];
  private items = new Map<string, Item>([
    make('bot-a', 'a-42', 42, '릴리스 확인', 'needs_you', '2026-11-25T10:00:00Z', question('q-a', '2026-11-20T10:00:00Z'), {
      sessionId: 'sess-plan-rel',
      sessionTitle: 'v0.1.3 릴리스 기획 세션',
      handoffTo: [{ botId: 'bot-b', itemUid: 'b-5', sessionTitle: '실시간 배포 & 장애 대응', summary: '배포 체크리스트 전달' }]
    }),
    make('bot-a', 'a-21', 21, '계획 검토', 'needs_you', '2026-11-23T10:00:00Z', question('q-a2', '2026-11-22T10:00:00Z'), {
      sessionId: 'sess-plan-rel',
      sessionTitle: 'v0.1.3 릴리스 기획 세션',
      handoffTo: [{ botId: 'bot-b', itemUid: 'b-4', sessionTitle: '실시간 배포 & 장애 대응', summary: '운영 지표 모니터링 위임' }]
    }),
    make('bot-a', 'a-closed', 9, '완료된 점검', 'closed', '2026-11-21T10:00:00Z', null, {
      sessionId: 'sess-sec-audit',
      sessionTitle: '정기 보안 점검 세션',
      dispatches: [{ id: 'demo-verify', title: 'Verify alert thresholds', state: 'completed', report: 'The alerts fired within the expected window.' }]
    }),
    make('bot-b', 'b-42', 42, '장애 대응', 'needs_you', '2026-11-27T10:00:00Z', question('q-b', '2026-11-24T10:00:00Z'), {
      sessionId: 'sess-ops-live',
      sessionTitle: '실시간 배포 & 장애 대응',
      handoffTo: [{ botId: 'bot-a', itemUid: 'a-42', sessionTitle: 'v0.1.3 릴리스 기획 세션', summary: '릴리스 차단 이슈 보고' }]
    }),
    make('bot-b', 'b-4', 4, '모니터링', 'in_progress', '2026-11-28T10:00:00Z', null, {
      sessionId: 'sess-ops-live',
      sessionTitle: '실시간 배포 & 장애 대응',
      handoffFrom: { botId: 'bot-a', itemUid: 'a-21', sessionTitle: 'v0.1.3 릴리스 기획 세션', summary: '운영 지표 모니터링 위임' },
      handoffTo: [{ botId: 'bot-a', itemUid: 'a-closed', summary: 'Review the alert thresholds before opening the rollout.' }],
      dispatches: [
        { id: 'demo-sample', title: 'Watch the canary', state: 'working', host: 'Canary runner' },
        { id: 'demo-baseline', title: 'Compare error rates', state: 'completed', report: 'The canary and baseline are within the agreed error budget.' }
      ]
    }),
    make('bot-b', 'b-5', 5, '배포 확인', 'in_progress', '2026-11-26T10:00:00Z', null, {
      sessionId: 'sess-ops-live',
      sessionTitle: '실시간 배포 & 장애 대응',
      handoffFrom: { botId: 'bot-a', itemUid: 'a-42', sessionTitle: 'v0.1.3 릴리스 기획 세션', summary: '배포 체크리스트 전달' }
    })
  ].map(item => [itemKey(item), item]));
  private timeoutNext: boolean;
  constructor(options: { timeoutNext?: boolean } = {}) { this.timeoutNext = !!options.timeoutNext; }
  async listBots(): Promise<Bot[]> { return structuredClone(this.bots); }
  async listItems({ botId, status, cursor }: ListQuery): Promise<Page> {
    if (!this.bots.some(x => x.id === botId)) throw new Error('Unknown Bot');
    const matching = orderedItems([...this.items.values()].filter(x => x.botId === botId && (!status || x.status === status)));
    const offset = cursor === undefined ? 0 : Number(cursor);
    if (!Number.isSafeInteger(offset) || offset < 0 || (cursor !== undefined && String(offset) !== cursor)) throw new Error('Invalid cursor');
    return { items: structuredClone(matching.slice(offset, offset + 2)), nextCursor: offset + 2 < matching.length ? String(offset + 2) : null, limited: false };
  }
  async getItem(ref: Ref): Promise<Item> {
    const item = this.items.get(itemKey(ref));
    if (!item) throw new Error('Item not found');
    return structuredClone(item);
  }
  private current(ref: Ref, version: number): Item {
    const item = this.items.get(itemKey(ref));
    if (!item) throw new Error('Item not found');
    if (item.version !== version) throw new Error('Stale item version');
    return item;
  }
  private finish(item: Item, requestId: string): MutationResult {
    item.version++;
    item.updatedAt = new Date().toISOString();
    if (this.timeoutNext) { this.timeoutNext = false; return { kind: 'unknown', requestId }; }
    return { kind: 'confirmed', requestId };
  }
  async submitChoice(request: ChoiceRequest): Promise<MutationResult> {
    const item = this.current(request, request.expectedVersion);
    if (!item.question || item.question.id !== request.questionId || item.status !== 'needs_you') throw new Error('Stale question');
    if (!item.question.choices.some(x => x.id === request.choiceId)) throw new Error('Invalid choice');
    item.question = null;
    item.status = 'in_progress';
    item.allowedTransitions = ['closed'];
    return this.finish(item, request.requestId);
  }
  async changeItemStatus(request: StatusRequest): Promise<MutationResult> {
    const item = this.current(request, request.expectedVersion);
    if (!item.allowedTransitions.includes(request.nextStatus)) throw new Error('Transition not allowed');
    item.status = request.nextStatus;
    item.question = null;
    item.allowedTransitions = request.nextStatus === 'in_progress' ? ['closed'] : [];
    return this.finish(item, request.requestId);
  }
}
