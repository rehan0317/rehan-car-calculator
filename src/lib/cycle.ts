/** Cycle dates (2026-11-23, owner's rule): his month/week do NOT run on
 *  the calendar 1st/Monday — they run from the day the car was given.
 *  Months run anchor-day → anchor-day minus 1 (24th → 23rd); weeks are
 *  7-day blocks counted from the anchor day. All pure functions, all
 *  local dates (YYYY-MM-DD parsed by parts, so no timezone shift).
 *  Verified anchor: car given 2026-10-24 — so 2026-11-23 is Month 1's
 *  last day and Week 5 (21–27 Nov). */
export const DEFAULT_CAR_GIVEN_ON = "2026-10-24";

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function parseDay(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function fmtDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

/** Whole days from a to b (b − a); both dates are local midnights. */
export function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function daysInMonth(y: number, m: number): number {
  return new Date(y, m + 1, 0).getDate();
}

export interface CycleRange {
  start: string; // YYYY-MM-DD
  end: string; // YYYY-MM-DD
  n: number; // 1-based cycle number (0 = before the car was given)
}

/** The cycle month containing `now`: starts on the anchor day-of-month
 *  and ends the day before the next anchor day. The anchor day clamps
 *  to the month's last day (anchor 31 → Feb 28). Before the anchor day
 *  the number is 0 and the range is the first month. */
export function cycleMonthRange(anchor: string, now: Date = new Date()): CycleRange {
  const a = parseDay(anchor);
  const anchorDay = a.getDate();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (today.getTime() < a.getTime()) {
    const firstEnd = addDays(anchorDayInMonth(a.getFullYear(), a.getMonth() + 1, anchorDay), -1);
    return { start: fmtDay(a), end: fmtDay(firstEnd), n: 0 };
  }
  // How many whole anchor-months have passed since the anchor month.
  let months = (today.getFullYear() - a.getFullYear()) * 12 + (today.getMonth() - a.getMonth());
  let start = anchorDayInMonth(today.getFullYear(), today.getMonth(), anchorDay);
  if (start.getTime() > today.getTime()) {
    months -= 1;
    const prev = addMonths(today, -1);
    start = anchorDayInMonth(prev.getFullYear(), prev.getMonth(), anchorDay);
  }
  const next = anchorDayInMonth(start.getFullYear(), start.getMonth() + 1, anchorDay);
  return { start: fmtDay(start), end: fmtDay(addDays(next, -1)), n: months + 1 };
}

function anchorDayInMonth(y: number, m: number, anchorDay: number): Date {
  // m may be -1 or 12 — Date normalises it (Dec of previous year / Jan
  // of next year), which is exactly what the month walk needs.
  const norm = new Date(y, m, 1);
  return new Date(norm.getFullYear(), norm.getMonth(), Math.min(anchorDay, daysInMonth(norm.getFullYear(), norm.getMonth())));
}

function addMonths(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + n, 1);
}

/** The 7-day block containing `now`, counted from the anchor day.
 *  Week 1 = anchor → anchor+6. Before the anchor: n = 0, first week. */
export function cycleWeekRange(anchor: string, now: Date = new Date()): CycleRange {
  const a = parseDay(anchor);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = daysBetween(a, today);
  if (diff < 0) return { start: fmtDay(a), end: fmtDay(addDays(a, 6)), n: 0 };
  const n = Math.floor(diff / 7) + 1;
  const start = addDays(a, (n - 1) * 7);
  return { start: fmtDay(start), end: fmtDay(addDays(start, 6)), n };
}

export function cyclePosition(anchor: string, now: Date = new Date()): {
  monthN: number;
  weekM: number;
  month: CycleRange;
  week: CycleRange;
} {
  const month = cycleMonthRange(anchor, now);
  const week = cycleWeekRange(anchor, now);
  return { monthN: month.n, weekM: week.n, month, week };
}

/** Short label for a range: "24 Oct – 23 Nov 2026", or "21 – 27 Nov 2026"
 *  when both ends fall in the same month. A single day ("Today") shows
 *  just the date, not "6 – 6 Dec 2026". */
export function formatRangeShort(r: { start: string; end: string }): string {
  const s = parseDay(r.start);
  const e = parseDay(r.end);
  const y = e.getFullYear();
  if (r.start === r.end) {
    return `${s.getDate()} ${MONTHS_SHORT[s.getMonth()]} ${y}`;
  }
  if (s.getFullYear() === y && s.getMonth() === e.getMonth()) {
    return `${s.getDate()} – ${e.getDate()} ${MONTHS_SHORT[e.getMonth()]} ${y}`;
  }
  return `${s.getDate()} ${MONTHS_SHORT[s.getMonth()]} – ${e.getDate()} ${MONTHS_SHORT[e.getMonth()]} ${y}`;
}
