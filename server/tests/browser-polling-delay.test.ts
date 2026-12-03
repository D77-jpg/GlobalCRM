import test from 'node:test';
import assert from 'node:assert/strict';
import { pollingDelay, retryAfterMilliseconds } from '../../web/src/lib/polling-delay';

test('Retry-After seconds and HTTP dates preserve the server cooldown', () => {
  assert.equal(retryAfterMilliseconds('61'), 61000);
  assert.equal(retryAfterMilliseconds(0.5), 500);
  const now = Date.parse('2026-01-01T00:00:00Z');
  assert.equal(retryAfterMilliseconds('Thu, 01 Jan 2026 00:02:00 GMT', now), 120000);
  assert.equal(pollingDelay({ status: 429, retryAfterMs: 120000 }, 3000), 120000);
});

test('missing or malformed cooldown cannot cause a tight retry loop', () => {
  for (const value of [undefined, {}, 'not a date', 'Infinity']) assert.equal(retryAfterMilliseconds(value), 0);
  assert.equal(pollingDelay({ status: 429 }, 3000), 60000);
  assert.equal(pollingDelay({ status: 429, retryAfterMs: -1 }, 3000), 60000);
  assert.equal(pollingDelay({ status: 429, retryAfterMs: 1000 }, 3000), 3000);
});

test('ordinary polling timing is unchanged and no request or write is executed', () => {
  for (const error of [null, undefined, new Error('offline'), { status: 500 }, { status: 401 }]) assert.equal(pollingDelay(error, 10000), 10000);
  assert.equal(retryAfterMilliseconds('99999999999999'), 2147483647, 'avoid setTimeout overflow');
});
