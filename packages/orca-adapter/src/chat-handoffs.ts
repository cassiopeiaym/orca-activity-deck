import type { Bot, BotSession, SessionHandoff } from '../../core/src/index.ts';
import { optionalId, readBotSessions } from './response.ts';

const addressPrefix = 'orca_session_id:';
const itemUidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function sessionAddress(value: unknown): string | undefined {
  return typeof value === 'string' && value.startsWith(addressPrefix)
    ? optionalId(value.slice(addressPrefix.length)) : undefined;
}

function handoffOf(sourceSessionId: string, subject: string, body: string, openedAt?: number): SessionHandoff | undefined {
  // The title is the sender's subject. Only a declaration of the source Item identifies an Item.
  const text = subject.slice(0, 400) + '\n' + body.slice(0, 1600);
  const origin = /(?:^|[\n\[])[ \t]*(?:(?:source|origin(?:ating)?|parent)\s+item|from item)(?:\s+(?:id|uid))?\s*[:=]?\s*(?:bot-item:)?#?\s*["']?([a-f\d-]+)\b/gim;
  const references = [...new Set([...text.matchAll(origin)].map(match => match[1]!))];
  if (references.length === 0 && openedAt !== undefined) return { sourceSessionId, openedAt };
  const uids = [...new Set(references.filter(reference => itemUidPattern.test(reference)).map(reference => reference.toLowerCase()))];
  if (uids.length === 1) return { sourceSessionId, itemUid: uids[0]! };
  if (uids.length === 0 && references.length === 1 && /^\d+$/.test(references[0]!)) {
    const itemNumber = Number(references[0]);
    if (Number.isSafeInteger(itemNumber) && itemNumber > 0) return { sourceSessionId, itemNumber };
  }
  return undefined;
}

export function readLocalHandoffs(value: unknown): Map<string, SessionHandoff[]> {
  const byTarget = new Map<string, SessionHandoff[]>();
  for (const raw of list(value)) {
    const row = object(raw);
    if (row.type !== 'handoff') continue;
    const source = sessionAddress(row.from_handle);
    const target = sessionAddress(row.to_handle);
    if (!source || !target || source === target) continue;
    const handoff = handoffOf(source, typeof row.subject === 'string' ? row.subject : '', typeof row.body === 'string' ? row.body : '');
    if (!handoff) continue;
    const previous = byTarget.get(target) ?? [];
    previous.push(handoff);
    byTarget.set(target, previous);
  }
  return byTarget;
}

function fieldRange(text: string, raw: unknown): [number, number] | undefined {
  if (!Array.isArray(raw) || raw.length !== 2) return undefined;
  const [start, end] = raw;
  if (typeof start !== 'number' || typeof end !== 'number' || !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) || start < 0 || end < start || end > text.length) return undefined;
  return [start, end];
}

export function readJournalHandoffs(items: unknown, firstPage = false): SessionHandoff[] {
  let atStart = firstPage;
  const handoffs: SessionHandoff[] = [];
  for (const raw of list(items)) {
    const row = object(raw);
    const body = object(row.body);
    const firstInput = atStart && body.kind === 'message' && body.role === 'user';
    if (firstInput) atStart = false;
    const openedAt = firstInput && typeof row.observedAt === 'number' && Number.isSafeInteger(row.observedAt) &&
      row.observedAt > 0 ? row.observedAt : undefined;
    const from = object(body.from);
    const mail = object(from.orchestration);
    const messages = list(mail.messages);
    if (body.kind !== 'message' || from.kind !== 'agent' || mail.message !== 'mail-notice') continue;
    const text = list(body.blocks).flatMap(rawBlock => {
      const block = object(rawBlock);
      return block.type === 'text' && typeof block.text === 'string' ? [block.text] : [];
    }).join('\n');
    const senders = new Map(list(from.senders).flatMap(rawSender => {
      const sender = object(rawSender);
      const party = object(sender.party);
      const address = sessionAddress(party.address);
      const session = optionalId(party.orcaSessionId);
      return address && session && sender.bot === true ? [[party.address, session] as const] : [];
    }));
    for (const rawMessage of messages) {
      const message = object(rawMessage);
      const source = senders.get(message.from);
      const content = object(message.content);
      const subject = fieldRange(text, content.subject);
      if (!source || !subject) continue;
      // Match Orca's generated mail header at the subject offset. A normal chat message cannot
      // supply the host-written sender and offsets, even if its text looks like an Orca banner.
      const prefix = text.slice(Math.max(0, subject[0] - 600), subject[0]);
      if (!/(?:^|\n)──── From: [^\r\n]* \(handoff\) ────\r?\nSubject: $/.test(prefix)) continue;
      const description = fieldRange(text, content.body);
      const opening = messages.length === 1 ? openedAt : undefined;
      const handoff = handoffOf(source, text.slice(...subject), description ? text.slice(...description) : '', opening);
      if (handoff) handoffs.push(handoff);
    }
  }
  return handoffs;
}

export function mergeHandoffs(...groups: (readonly SessionHandoff[])[]): SessionHandoff[] {
  const unique = new Map<string, SessionHandoff>();
  for (const handoff of groups.flat()) {
    unique.set(JSON.stringify([handoff.sourceSessionId, handoff.itemUid, handoff.itemNumber, handoff.openedAt]), handoff);
  }
  const exactSources = new Set([...unique.values()].filter(link => link.openedAt === undefined).map(link => link.sourceSessionId));
  return [...unique.values()].filter(link => link.openedAt === undefined || !exactSources.has(link.sourceSessionId));
}

export type ReadChat = { session: BotSession; side: boolean };

export function readChats(value: unknown): ReadChat[] {
  return list(value).flatMap(raw => {
    const [session] = readBotSessions([raw]) ?? [];
    if (!session) return [];
    const chat = object(raw);
    return [{ session, side: chat.origin === 'side' || chat.home === false }];
  });
}

export async function readChatCatalog(
  bots: Bot[],
  load: (bot: Bot) => Promise<ReadChat[]>
): Promise<ReadChat[][]> {
  return Promise.all(bots.map(async bot => {
    if (bot.sessions) return bot.sessions.map(session => ({ session, side: false }));
    try {
      return await load(bot);
    } catch {
      // A host that can't read its conversations still supports the Item board.
      return [];
    }
  }));
}

/** Keep unrelated conversations and raw mail out of the Widget's Bot responses. */
export function projectHandoffChats(
  bots: Bot[], catalog: ReadChat[][], linksOf: (session: BotSession) => SessionHandoff[]
): Bot[] {
  const owners = new Map<string, Set<string>>();
  catalog.forEach((chats, index) => {
    for (const { session } of chats) {
      const botsForChat = owners.get(session.id) ?? new Set<string>();
      botsForChat.add(bots[index]!.id);
      owners.set(session.id, botsForChat);
    }
  });
  return bots.map((bot, index) => {
    if (bot.sessions) return bot;
    const sessions = (catalog[index] ?? []).flatMap(({ session }) => {
      const handoffs = linksOf(session).flatMap(link => {
        const source = owners.get(link.sourceSessionId);
        if (source && source.size !== 1) return [];
        const sourceBotId = source ? [...source][0] : undefined;
        if (sourceBotId === bot.id) return [];
        return [sourceBotId ? { ...link, sourceBotId } : link];
      });
      return handoffs.length ? [{ ...session, handoffs }] : [];
    });
    return sessions.length ? { ...bot, sessions } : bot;
  });
}
