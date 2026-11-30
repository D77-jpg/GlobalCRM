import { ApiClientError, toErrorMessage } from './api';
import { translate } from '@/i18n';

export function rfqWriteHeaders(id: string, updatedAt: string | undefined): Record<string, string> {
  const stamp = Date.parse(updatedAt ?? '');
  if (!/^[a-f\d]{24}$/i.test(id) || !Number.isSafeInteger(stamp) || stamp < 1) throw new Error(translate('rfq.versionMissing'));
  return { 'If-Match': `"rfq:${id.toLowerCase()}:${stamp}"` };
}
export function rfqWriteMessage(error: unknown, fallback = ''): string {
  return error instanceof ApiClientError && error.status === 412 ? translate('rfq.versionChanged') : toErrorMessage(error, fallback);
}
