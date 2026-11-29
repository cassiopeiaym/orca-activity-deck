import { validateWaitingNote } from '../../../packages/core/src/index.ts';
import type { ChoiceRequest, ListQuery, Ref, StatusRequest } from '../../../packages/core/src/index.ts';
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) throw Error('Invalid request');
  return value as Record<string, unknown>;
};
const shape = (value: unknown, required: string[], optional: string[] = []): Record<string, unknown> => {
  const obj = record(value);
  if (required.some(k => !(k in obj)) || Object.keys(obj).some(k => !required.includes(k) && !optional.includes(k))) throw Error('Invalid request shape');
  return obj;
};
const id = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value)) throw Error('Invalid identifier');
  return value;
};
const status = (value: unknown) => {
  if (value !== 'planned' && value !== 'in_progress' && value !== 'waiting' && value !== 'needs_you' && value !== 'closed') throw Error('Invalid status');
  return value;
};
const version = (value: unknown): number => {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw Error('Invalid version');
  return value as number;
};
export function validateRef(value: unknown): Ref {
  const obj = shape(value, ['botId', 'itemUid']);
  return { botId: id(obj.botId), itemUid: id(obj.itemUid) };
}
function cursor(value: unknown): string {
  if (typeof value !== 'string' || !/^(?:[0-9]{1,20})(?::[0-9]{1,20})?$/.test(value)) throw Error('Invalid cursor');
  return value;
}
export function validateList(value: unknown): ListQuery {
  const obj = shape(value, ['botId'], ['status', 'cursor']);
  return { botId: id(obj.botId), ...(obj.status === undefined ? {} : { status: status(obj.status) }), ...(obj.cursor === undefined ? {} : { cursor: cursor(obj.cursor) }) };
}
export function validateChoice(value: unknown): ChoiceRequest {
  const obj = shape(value, ['botId', 'itemUid', 'questionId', 'choiceId', 'expectedVersion', 'requestId']);
  return { botId: id(obj.botId), itemUid: id(obj.itemUid), questionId: id(obj.questionId), choiceId: id(obj.choiceId), expectedVersion: version(obj.expectedVersion), requestId: id(obj.requestId) };
}
export function validateStatus(value: unknown): StatusRequest {
  const obj = shape(value, ['botId', 'itemUid', 'nextStatus', 'expectedVersion', 'requestId'], ['note']);
  const nextStatus = status(obj.nextStatus);
  if (obj.note !== undefined && nextStatus !== 'waiting') throw Error('대기 상태에만 사유를 보낼 수 있습니다.');
  const note = nextStatus === 'waiting' ? validateWaitingNote(obj.note) : undefined;
  return {
    botId: id(obj.botId), itemUid: id(obj.itemUid), nextStatus,
    expectedVersion: version(obj.expectedVersion), requestId: id(obj.requestId),
    ...(note ? { note } : {})
  };
}
