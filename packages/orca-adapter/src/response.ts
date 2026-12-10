import type { BotSession, Capabilities, HandoffLink, Item, ItemDispatch, Question, Status } from '../../core/src/index.ts';

const identifier = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
export const cursorPattern = /^\d{1,20}:\d{1,20}$/;
const states: Record<string, Status> = {
  planned: 'planned',
  in_progress: 'in_progress',
  working: 'in_progress',
  waiting: 'waiting',
  needs_you: 'needs_you',
  done: 'closed',
  canceled: 'closed'
};
const capabilities: Capabilities = {
  readItems: true, submitChoice: false, changeItemStatus: false, openInOrca: false
};

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Orca 응답 형식을 확인할 수 없습니다.');
  }
  return value as Record<string, unknown>;
}

export function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Orca 목록 형식을 확인할 수 없습니다.');
  return value;
}

export function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Orca 응답의 텍스트 필드가 잘못되었습니다.');
  return value;
}

function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error('Orca 응답의 숫자 필드가 잘못되었습니다.');
  }
  return value;
}

export function id(value: unknown): string {
  const result = text(value);
  if (!identifier.test(result)) throw new Error('Orca 식별자 형식이 잘못되었습니다.');
  return result;
}

function readQuestion(value: unknown, updatedAt: string): Question | null {
  if (value == null) return null;
  const question = record(value);
  const decisions = question.decisions == null ? [] : array(question.decisions);
  const eventId = id(question.eventId);
  if (decisions.length === 0) {
    return { id: eventId, kind: 'read_only', prompt: text(question.text), createdAt: updatedAt, choices: [] };
  }
  const prompts: string[] = [];
  const choices = [];
  for (const [decisionIndex, value] of decisions.entries()) {
    const decision = record(value);
    const prompt = text(decision.question);
    prompts.push(prompt);
    for (const [choiceIndex, value] of array(decision.replies).entries()) {
      const reply = record(value);
      choices.push({
        id: `choice-${decisionIndex}-${choiceIndex}`,
        label: text(reply.label),
        description: decisions.length > 1 ? prompt : (typeof reply.detail === 'string' ? reply.detail : '')
      });
    }
  }
  const single = decisions.length === 1 && record(decisions[0]).multi !== true && choices.length > 0;
  return {
    id: eventId, kind: single ? 'single' : 'read_only',
    prompt: prompts.join('\n'), createdAt: updatedAt, choices
  };
}

function optionalText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

export function optionalId(value: unknown): string | undefined {
  const valueText = optionalText(value);
  return valueText && identifier.test(valueText) ? valueText : undefined;
}

function readHandoffLink(value: unknown): HandoffLink | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const entry = value as Record<string, unknown>;
  const botId = optionalId(entry.botId ?? entry.targetBotId ?? entry.sourceBotId ?? entry.bot);
  if (!botId) return undefined;
  const itemUid = optionalId(entry.itemUid ?? entry.targetItemUid ?? entry.sourceItemUid ?? entry.item);
  const sessionId = optionalId(entry.sessionId ?? entry.chatId);
  const sessionTitle = optionalText(entry.sessionTitle ?? entry.chatTitle ?? entry.roomTitle);
  const summary = optionalText(entry.summary ?? entry.note ?? entry.reason ?? entry.brief);
  return {
    botId,
    ...(itemUid ? { itemUid } : {}),
    ...(sessionId ? { sessionId } : {}),
    ...(sessionTitle ? { sessionTitle } : {}),
    ...(summary ? { summary } : {})
  };
}

function readDispatches(value: unknown): ItemDispatch[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const dispatches = new Map<string, ItemDispatch>();
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const link = raw as Record<string, unknown>;
    if (link.kind !== 'dispatch') continue;
    const id = optionalText(link.latest) ?? optionalText(link.ref);
    if (!id || id.length > 256 || dispatches.has(id)) continue;
    const { state } = link;
    const recordedState = state === 'working' || state === 'completed' || state === 'failed' ||
      state === 'stopped' || state === 'missing' ? state : 'unknown';
    const title = optionalText(link.title);
    const host = optionalText(link.host);
    const report = link.report as Record<string, unknown> | undefined;
    const result = [optionalText(report?.subject), optionalText(report?.body)].filter(Boolean).join('\n') ||
      optionalText(link.reason);
    dispatches.set(id, {
      id, state: recordedState,
      ...(title ? { title } : {}),
      ...(host ? { host } : {}),
      ...(result ? { report: result.slice(0, 1200) } : {})
    });
  }
  return dispatches.size ? [...dispatches.values()] : undefined;
}

export function readBotSessions(value: unknown): BotSession[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const sessions: BotSession[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const entry = raw as Record<string, unknown>;
    const sessionId = optionalId(entry.id ?? entry.chatId ?? entry.sessionId);
    const title = optionalText(entry.title ?? entry.name ?? entry.topic);
    const liveSessionId = optionalId(entry.liveSessionId);
    if (!sessionId || !title) continue;
    const rawState = optionalText(entry.live ?? entry.state ?? entry.status);
    const state: BotSession['state'] =
      entry.closed === true && (entry.reason == null || entry.reason === 'ended') ? 'closed'
        : rawState === 'active' || rawState === 'working' || rawState === 'running' || rawState === 'replying' ? 'active'
          : rawState === 'waiting' || rawState === 'needs_you' || rawState === 'needs-you' ? 'waiting'
            : rawState === 'closed' || rawState === 'archived' || rawState === 'done' ? 'closed'
              : rawState === 'idle' ? 'idle' : undefined;
    const ts = entry.lastActiveAt ?? entry.lastActivityAt ?? entry.updatedAt;
    const updatedAt = typeof ts === 'number' && Number.isSafeInteger(ts) && ts >= 0 && ts <= 8.64e15
      ? new Date(ts).toISOString()
      : optionalText(ts);
    sessions.push({
      id: sessionId, title, ...(state ? { state } : {}), ...(updatedAt ? { updatedAt } : {}),
      ...(liveSessionId && liveSessionId !== sessionId ? { liveSessionId } : {})
    });
  }
  return sessions.length ? sessions : undefined;
}

export function readItem(value: unknown, botId: string, canReply = false): Item {
  const item = record(value);
  const itemBotId = id(record(item.owner).botId);
  if (itemBotId !== botId) throw new Error('Orca 응답에 다른 Bot의 Item이 포함되었습니다.');
  const status = states[text(item.status)];
  if (!Object.hasOwn(states, text(item.status))) throw new Error('지원하지 않는 Orca Item 상태입니다.');
  const updatedAt = new Date(number(item.lastActivityAt ?? item.updatedAt)).toISOString();
  const question = readQuestion(item.question, updatedAt);
  const waitingNote = item.wait == null ? undefined : record(item.wait).text;
  const sessionObj = (item.session ?? item.chat ?? item.room ?? item.origin) as Record<string, unknown> | undefined;
  const sessionId = optionalId(item.sessionId ?? item.chatId ?? (sessionObj && typeof sessionObj === 'object' ? sessionObj.id ?? sessionObj.chatId : undefined));
  const sessionTitle = optionalText(
    item.sessionTitle ??
    item.chatTitle ??
    item.roomTitle ??
    (sessionObj && typeof sessionObj === 'object' ? sessionObj.title ?? sessionObj.name ?? sessionObj.chatTitle : undefined)
  );
  const rawMadeBy = readHandoffLink(item.madeBy);
  const madeByFromOther = rawMadeBy && rawMadeBy.botId !== itemBotId ? rawMadeBy : undefined;
  const handoffFrom = readHandoffLink(item.handoffFrom ?? item.delegatedFrom ?? item.parent) ?? madeByFromOther;
  const dispatches = readDispatches(item.links);
  const rawTargets = item.handoffTo ?? item.delegatedTo ?? item.handoffs;
  const handoffTo = Array.isArray(rawTargets)
    ? rawTargets.map(readHandoffLink).filter((entry): entry is HandoffLink => !!entry)
    : undefined;
  return {
    botId: itemBotId,
    itemUid: id(item.uid),
    displayNumber: number(item.number),
    title: text(item.title),
    description: item.description == null ? '' : text(item.description),
    status,
    updatedAt,
    version: number(item.version),
    question,
    ...(typeof waitingNote === 'string' && status === 'waiting' ? { waitingNote } : {}),
    ...(sessionId ? { sessionId } : {}),
    ...(sessionTitle ? { sessionTitle } : {}),
    ...(handoffFrom ? { handoffFrom } : {}),
    ...(dispatches ? { dispatches } : {}),
    ...(handoffTo && handoffTo.length ? { handoffTo } : {}),
    allowedTransitions: [],
    capabilities: { ...capabilities, submitChoice: canReply && status === 'needs_you' && question?.kind === 'single' },
    demo: false
  };
}
