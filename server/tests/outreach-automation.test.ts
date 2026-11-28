import assert from 'node:assert/strict';
import test from 'node:test';
import {
  dayIn,
  humanizeTaskError,
  isAiUpstreamFailedEnrollmentReason,
  isWithinSendWindow,
  localClock,
  nextSendWindow,
} from '../src/services/outreach-automation.service';
import { agentFailure } from '../src/services/agent/agent-errors';
import { AgentProviderError } from '../src/services/agent/provider';

const window = { windowStart: '09:30', windowEnd: '17:30', timezone: 'Asia/Shanghai' };

test('automatic outreach only runs on local weekdays inside the send window', () => {
  // Monday 10:00 in Shanghai.
  assert.equal(isWithinSendWindow(window, new Date('2026-11-02T02:00:00.000Z')), true);
  // Monday 09:00, before the window.
  assert.equal(isWithinSendWindow(window, new Date('2026-11-02T01:00:00.000Z')), false);
  // Monday 17:45, after the window.
  assert.equal(isWithinSendWindow(window, new Date('2026-11-02T09:45:00.000Z')), false);
  // Sunday 10:00, weekend.
  assert.equal(isWithinSendWindow(window, new Date('2026-11-01T02:00:00.000Z')), false);
});

test('automatic outreach computes the local calendar day and clock', () => {
  const now = new Date('2026-11-02T02:00:00.000Z');
  assert.equal(dayIn('Asia/Shanghai', now), '2026-11-02');
  assert.deepEqual(localClock('Asia/Shanghai', now), { minutes: 600, weekday: 1 });
  assert.equal(dayIn('America/New_York', now), '2026-11-01');
});

test('night windows belong to the local weekday when the shift opens', () => {
  const shanghai = { windowStart: '22:30', windowEnd: '01:00', timezone: 'Asia/Shanghai', workdays: [5] };
  assert.equal(isWithinSendWindow(shanghai, new Date('2026-11-06T14:30:00Z')), true);
  assert.equal(isWithinSendWindow(shanghai, new Date('2026-11-06T16:45:00Z')), true);
  assert.equal(isWithinSendWindow(shanghai, new Date('2026-11-05T16:45:00Z')), false);
  assert.equal(isWithinSendWindow(shanghai, new Date('2026-11-06T17:01:00Z')), false);
  assert.equal(nextSendWindow(shanghai, new Date('2026-11-06T14:20:00Z')).toISOString(), '2026-11-06T14:30:00.000Z');

  const newYork = { ...shanghai, timezone: 'America/New_York', workdays: [6], windowEnd: '02:00' };
  assert.equal(isWithinSendWindow(newYork, new Date('2026-11-01T05:30:00Z')), true);
  assert.equal(isWithinSendWindow(newYork, new Date('2026-11-01T06:30:00Z')), true);
  assert.equal(isWithinSendWindow(newYork, new Date('2026-11-01T07:01:00Z')), false);
});

test('weekend and after-hours work rolls forward to the next weekday window', () => {
  // Sunday 17:46 in Shanghai -> Monday 09:30.
  assert.equal(
    nextSendWindow(window, new Date('2026-11-01T09:46:00.000Z')).toISOString(),
    '2026-11-02T01:30:00.000Z',
  );
  // Sunday follow-up due at 15:25 -> Monday 09:30.
  assert.equal(
    nextSendWindow(window, new Date('2026-11-08T07:25:00.000Z')).toISOString(),
    '2026-11-09T01:30:00.000Z',
  );
});

test('AI upstream 401/403 and structured output errors map to explicit messages and recovery matching', () => {
  assert.match(humanizeTaskError({ code: 'OPENAI_HTTP_401' }), /鉴权失败（401\/403）/);
  assert.match(humanizeTaskError({ code: 'OPENAI_HTTP_403' }), /鉴权失败（401\/403）/);
  assert.match(humanizeTaskError({ code: 'OPENAI_INVALID_STRUCTURED_OUTPUT' }), /输出长度上限|格式异常/);
  assert.match(humanizeTaskError({ code: 'TASK_BUDGET_EXCEEDED' }), /预算/);
  const failure = agentFailure(new AgentProviderError('OPENAI_HTTP_401'));
  assert.equal(failure.code, 'OPENAI_HTTP_401');
  assert.match(failure.message, /鉴权失败/);
  assert.equal(isAiUpstreamFailedEnrollmentReason('AI 上游连续失败 3 次（AI 服务鉴权失败（401/403））'), true);
  assert.equal(isAiUpstreamFailedEnrollmentReason('SMTP 550 拒绝投递'), false);
});
