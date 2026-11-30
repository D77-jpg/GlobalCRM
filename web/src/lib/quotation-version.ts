import { ApiClientError, toErrorMessage } from './api';
import { translate } from '@/i18n';
export function quotationWriteHeaders(id: string, version: number | undefined): Record<string,string> {
  if (!/^[a-f\d]{24}$/i.test(id) || !Number.isSafeInteger(version) || Number(version) < 1) throw new Error(translate('quote.versionMissing'));
  return { 'If-Match': `"quotation:${id.toLowerCase()}:${version}"` };
}
export function quotationWriteMessage(error: unknown, fallback = ''): string {
  return error instanceof ApiClientError && error.status === 412 ? translate('quote.versionChanged') : toErrorMessage(error, fallback);
}
