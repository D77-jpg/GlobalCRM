/** Local capacity refusals never reached the model and are not customer failures. */
export const CIRCUIT_REJECT_CODES = new Set(['OPENAI_CIRCUIT_OPEN', 'OPENAI_CAPACITY']);
export function isCircuitRejectError(error?: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code && CIRCUIT_REJECT_CODES.has(String(error.code))) return true;
  return /熔断|OPENAI_CIRCUIT_OPEN|OPENAI_CAPACITY|并发队列已满/i.test(String(error.message ?? ''));
}
