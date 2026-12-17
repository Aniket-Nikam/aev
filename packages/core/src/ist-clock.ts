import type { DayIst, IsoUtc, IsoWeek } from './types.ts';

const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30 fixed (India observes zero DST)

export interface IstClock {
  nowUtc(): Date;
}

export class SystemIstClock implements IstClock {
  nowUtc(): Date {
    return new Date();
  }
}

export class FixedIstClock implements IstClock {
  private currentMs: number;
  constructor(initialIsoUtc: IsoUtc) {
    this.currentMs = Date.parse(initialIsoUtc);
  }
  nowUtc(): Date {
    return new Date(this.currentMs);
  }
  advanceMinutes(minutes: number): void {
    this.currentMs += minutes * 60 * 1000;
  }
  setUtc(isoUtc: IsoUtc): void {
    this.currentMs = Date.parse(isoUtc);
  }
}

export interface IstComponents {
  day_ist: DayIst;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  iso_weekday: number; // 1 = Monday .. 7 = Sunday
}

/** Convert a UTC Date into authoritative Asia/Kolkata components cleanly without host OS timezone drift. */
export function getIstComponents(utcDate: Date): IstComponents {
  const ist = new Date(utcDate.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1;
  const day = ist.getUTCDate();
  const hour = ist.getUTCHours();
  const minute = ist.getUTCMinutes();
  const second = ist.getUTCSeconds();
  const jsDay = ist.getUTCDay(); // 0=Sun .. 6=Sat
  const iso_weekday = jsDay === 0 ? 7 : jsDay;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return {
    day_ist: `${year}-${pad(month)}-${pad(day)}`,
    year,
    month,
    day,
    hour,
    minute,
    second,
    iso_weekday,
  };
}

export function toDayIst(utcDate: Date): DayIst {
  return getIstComponents(utcDate).day_ist;
}

export function toIsoUtc(utcDate: Date): IsoUtc {
  return utcDate.toISOString();
}

export function parseDayIstToUtcMidnightMs(dayIst: DayIst): number {
  const parts = dayIst.split('-').map(Number);
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  return Date.UTC(y, m - 1, d, 0, 0, 0, 0) - IST_OFFSET_MS;
}

export function istTimeToUtc(dayIst: DayIst, hour: number, minute: number, second = 0): IsoUtc {
  const midnightMs = parseDayIstToUtcMidnightMs(dayIst);
  const ms = midnightMs + (hour * 3600 + minute * 60 + second) * 1000;
  return new Date(ms).toISOString();
}

export function addDaysIst(dayIst: DayIst, deltaDays: number): DayIst {
  const midnightMs = parseDayIstToUtcMidnightMs(dayIst);
  return toDayIst(new Date(midnightMs + deltaDays * 86400_000 + IST_OFFSET_MS / 2));
}

export function diffDaysIst(earlierDayIst: DayIst, laterDayIst: DayIst): number {
  const a = parseDayIstToUtcMidnightMs(earlierDayIst);
  const b = parseDayIstToUtcMidnightMs(laterDayIst);
  return Math.round((b - a) / 86400_000);
}

/** Enumerate inclusive calendar dates from startDayIst through endDayIst cleanly. */
export function enumerateDaysIst(startDayIst: DayIst, endDayIst: DayIst): DayIst[] {
  const out: DayIst[] = [];
  const total = diffDaysIst(startDayIst, endDayIst);
  if (total < 0) return out;
  for (let i = 0; i <= total; i++) {
    out.push(addDaysIst(startDayIst, i));
  }
  return out;
}

/** Monday-through-Sunday reporting week key & bounds matching Section 12. */
export function getReportingWeekMonSun(dayIst: DayIst): {
  iso_week: IsoWeek;
  week_start_ist: DayIst;
  week_end_ist: DayIst;
} {
  const probe = new Date(parseDayIstToUtcMidnightMs(dayIst) + 12 * 3600_000);
  const comp = getIstComponents(probe);
  const weekStart = addDaysIst(dayIst, -(comp.iso_weekday - 1));
  const weekEnd = addDaysIst(weekStart, 6);

  // ISO week calculation on Thursday of that week
  const thursday = addDaysIst(weekStart, 3);
  const thuComp = getIstComponents(new Date(parseDayIstToUtcMidnightMs(thursday) + 12 * 3600_000));
  const jan4 = `${thuComp.year}-01-04`;
  const jan4Comp = getIstComponents(new Date(parseDayIstToUtcMidnightMs(jan4) + 12 * 3600_000));
  const week1Monday = addDaysIst(jan4, -(jan4Comp.iso_weekday - 1));
  const weekNum = Math.floor(diffDaysIst(week1Monday, weekStart) / 7) + 1;
  return {
    iso_week: `${thuComp.year}-W${String(weekNum).padStart(2, '0')}`,
    week_start_ist: weekStart,
    week_end_ist: weekEnd,
  };
}

export function minutesUntil2230Ist(utcDate: Date): number {
  const c = getIstComponents(utcDate);
  const currentMins = c.hour * 60 + c.minute;
  const cutoffMins = 22 * 60 + 30;
  return Math.max(0, cutoffMins - currentMins);
}

export type StartupLifecycleAction =
  | { action: 'schedule_morning_0900'; day_ist: DayIst; target_utc: IsoUtc }
  | { action: 'show_morning_selection'; day_ist: DayIst }
  | { action: 'resume_today_workspace'; day_ist: DayIst }
  | { action: 'show_daily_report_and_reflection'; day_ist: DayIst; requires_report_generation: boolean };

/**
 * Resolves Section 6 Windows/Mobile startup lifecycle without duplicating prompts:
 * - < 09:00 IST -> schedule 09:00 without interrupting
 * - 09:00..22:29 IST -> resume if plan exists, else show Morning Selection
 * - >= 22:30 IST -> generate/display Daily Report + reflection request
 */
export function resolveStartupAction(
  nowUtc: Date,
  hasPlanForToday: boolean,
  hasDailyReportForToday: boolean
): StartupLifecycleAction {
  const c = getIstComponents(nowUtc);
  const mins = c.hour * 60 + c.minute;
  if (mins < 9 * 60) {
    return {
      action: 'schedule_morning_0900',
      day_ist: c.day_ist,
      target_utc: istTimeToUtc(c.day_ist, 9, 0, 0),
    };
  }
  if (mins >= 22 * 60 + 30) {
    return {
      action: 'show_daily_report_and_reflection',
      day_ist: c.day_ist,
      requires_report_generation: !hasDailyReportForToday,
    };
  }
  if (hasPlanForToday) {
    return { action: 'resume_today_workspace', day_ist: c.day_ist };
  }
  return { action: 'show_morning_selection', day_ist: c.day_ist };
}
