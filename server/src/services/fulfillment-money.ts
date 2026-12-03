import type { PaymentTemplate } from '../models/ProjectPaymentProfile';
import { ApiError } from '../utils/ApiError';

export const MAX_FULFILLMENT_MINOR = 100_000_000_000_000;
export const settlementRatePattern = /^\d{1,7}(?:\.\d{1,8})?$/;

function roundedDivision(numerator: bigint, denominator: bigint) {
  const value = (numerator + denominator / 2n) / denominator;
  if (value > BigInt(MAX_FULFILLMENT_MINOR)) throw ApiError.badRequest('换算后金额超出上限');
  return Number(value);
}

export function toFulfillmentMinor(amount: number) {
  const minor = Math.round((amount + Number.EPSILON) * 100);
  if (!Number.isSafeInteger(minor) || minor < 0 || minor > MAX_FULFILLMENT_MINOR) {
    throw ApiError.badRequest('单证金额超出上限');
  }
  return minor;
}

export function splitInvoiceAmount(
  grossMinor: number, creditMinor: number, template: Pick<PaymentTemplate, 'depositBps' | 'sampleCreditMode'>,
) {
  const payableMinor = grossMinor - creditMinor;
  const depositBasis = template.sampleCreditMode === 'before_split' ? payableMinor : grossMinor;
  const depositDueMinor = roundedDivision(BigInt(depositBasis) * BigInt(template.depositBps), 10_000n);
  if (payableMinor < 0 || depositDueMinor > payableMinor) {
    throw ApiError.conflict('样品费超过当前收款模板可抵扣的应收金额');
  }
  return { payableMinor, depositDueMinor, balanceDueMinor: payableMinor - depositDueMinor };
}

export function settlePayment(grossMinor: number, feeMinor: number, rate: string, sameCurrency: boolean) {
  if (feeMinor > grossMinor || !settlementRatePattern.test(rate)) throw ApiError.badRequest('水单金额或汇率无效');
  const [whole, fraction = ''] = rate.split('.');
  const numerator = BigInt(whole + fraction);
  const denominator = 10n ** BigInt(fraction.length);
  if (numerator <= 0 || (sameCurrency && numerator !== denominator)) throw ApiError.badRequest('同币种汇率应为 1，其他汇率须为正数');
  const netInvoiceMinor = roundedDivision(BigInt(grossMinor - feeMinor) * numerator, denominator);
  if (!netInvoiceMinor) throw ApiError.badRequest('换算后的实收金额须大于 0');
  return {
    netInvoiceMinor,
    feeInvoiceMinor: roundedDivision(BigInt(feeMinor) * numerator, denominator),
  };
}
