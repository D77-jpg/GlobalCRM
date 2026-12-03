import { ApiError } from './ApiError';

export interface RfqPrecondition { id: string; updatedAt: number }
export const rfqEtag = (id: unknown, updatedAt: Date): string => `"rfq:${String(id).toLowerCase()}:${Number(updatedAt)}"`;
export function parseRfqMatch(header: string | undefined): RfqPrecondition | undefined {
  if (header === undefined) return undefined;
  const match = /^"rfq:([a-f\d]{24}):([1-9]\d*)"$/i.exec(header.trim());
  const stamp = Number(match?.[2]);
  if (!match || !Number.isSafeInteger(stamp) || !Number.isFinite(Number(new Date(stamp)))) {
    throw ApiError.badRequest('核价单版本条件格式不正确，请刷新后重试');
  }
  return { id: match[1].toLowerCase(), updatedAt: stamp };
}
export function rfqVersionConflict(): ApiError {
  return new ApiError(412, '这张核价单已被其他操作更新。你的输入仍保留，请先复制未保存内容，再刷新核对最新核价单。', 'CONFLICT');
}
export function assertRfqMatch(doc: { _id: unknown; updatedAt: Date }, condition?: RfqPrecondition): void {
  if (condition && (String(doc._id).toLowerCase() !== condition.id || Number(doc.updatedAt) !== condition.updatedAt)) throw rfqVersionConflict();
}
// Mongo timestamps have millisecond precision; each successful write must advance even in one millisecond.
export const nextRfqTimestamp = (previous: Date): Date => new Date(Math.max(Date.now(), (Number(previous) || 0) + 1));
