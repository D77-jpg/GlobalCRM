import { ApiError } from './ApiError';
export interface QuotationPrecondition { id: string; version: number }
export const quotationEtag = (id: unknown, version: number): string => `"quotation:${String(id).toLowerCase()}:${version}"`;
export function parseQuotationMatch(header: string | undefined): QuotationPrecondition | undefined {
  if (header === undefined) return undefined;
  const match = /^"quotation:([a-f\d]{24}):([1-9]\d*)"$/i.exec(header.trim());
  if (!match || !Number.isSafeInteger(Number(match[2]))) throw ApiError.badRequest('报价版本条件格式不正确，请刷新报价后重试');
  return { id: match[1].toLowerCase(), version: Number(match[2]) };
}
export function quotationVersionConflict(): ApiError {
  return new ApiError(412, '这份报价已被其他操作更新。你的输入仍保留，请先复制未保存内容，再刷新核对最新报价。', 'CONFLICT');
}
export function assertQuotationMatch(doc: { _id: unknown; version?: number | null }, condition?: QuotationPrecondition): void {
  if (condition && (String(doc._id).toLowerCase() !== condition.id || Number(doc.version ?? 1) !== condition.version)) throw quotationVersionConflict();
}
