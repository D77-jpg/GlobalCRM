interface SendWindow {
  windowStart: string;
  windowEnd: string;
  timezone: string;
  workdays?: number[];
}

const DAY_MS = 86_400_000;
const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

const dayFormatter = (timezone: string): Intl.DateTimeFormat => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' });
  }
};

const timeFormatter = (timezone: string): Intl.DateTimeFormat => {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' });
  } catch {
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' });
  }
};

export function dayIn(timezone: string, now = new Date()): string {
  return dayFormatter(timezone).format(now);
}

export function localClock(timezone: string, now = new Date()): { minutes: number; weekday: number } {
  return clockParts(timeFormatter(timezone), now);
}

function clockParts(formatter: Intl.DateTimeFormat, now: Date) {
  const parts = formatter.formatToParts(now);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? 0);
  const weekdayName = parts.find((part) => part.type === 'weekday')?.value ?? 'Mon';
  return { minutes: hour * 60 + minute, weekday: WEEKDAY_INDEX[weekdayName] ?? 1 };
}

export function isWithinSendWindow(
  config: SendWindow,
  now = new Date(),
): boolean {
  return windowMatcher(config)(now);
}

function windowMatcher(config: SendWindow) {
  const formatter = timeFormatter(config.timezone);
  const workdays = config.workdays ?? [1, 2, 3, 4, 5];
  const [startHour, startMinute] = config.windowStart.split(':').map(Number);
  const [endHour, endMinute] = config.windowEnd.split(':').map(Number);
  const start = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;
  return (now: Date) => {
    const { minutes, weekday } = clockParts(formatter, now);
    if (start <= end) return workdays.includes(weekday) && minutes >= start && minutes <= end;
    // A shift starting before midnight belongs to its opening weekday.
    return (minutes >= start && workdays.includes(weekday))
      || (minutes <= end && workdays.includes((weekday + 6) % 7));
  };
}

/** 下一个实际可发送的时间；周末/非当地工作日和夜间会顺延到下一个工作日时段（自动兼容夏令时）。 */
export function nextSendWindow(
  config: SendWindow,
  from: Date,
): Date {
  const startAt = new Date(from);
  const matches = windowMatcher(config);
  for (let minute = 0; minute <= 8 * 24 * 60; minute += 1) {
    const candidate = new Date(startAt.getTime() + minute * 60_000);
    if (matches(candidate)) return candidate;
  }
  return startAt;
}

const WEEKDAY_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

export function formatLocalWindowLabel(effectiveAt: Date, timezone: string, now = new Date()): string {
  const targetDay = dayIn(timezone, effectiveAt);
  const todayDay = dayIn(timezone, now);
  const tomorrowDay = dayIn(timezone, new Date(now.getTime() + DAY_MS));
  const { minutes, weekday } = localClock(timezone, effectiveAt);
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  const timeText = `${hh}:${mm}`;
  if (targetDay === todayDay) return `预计客户当地今天 ${timeText} 后发送`;
  if (targetDay === tomorrowDay) return `预计客户当地明天 ${timeText} 后发送`;
  const dayLabel = WEEKDAY_ZH[weekday] ?? targetDay;
  return `预计客户当地${dayLabel} ${timeText} 后发送`;
}
