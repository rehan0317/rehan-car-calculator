/** Summary (portfolio) totals — pure functions, no DB access.
 *  The user's decision (2026-11-23): the big number is OWNER KEEPS —
 *  what remains after paying the driver — minus the expenses he ticks.
 *    Net saving = Σ(ownerShare) − Σ(checked expenses in period)
 *  A settlement's date for period filtering is its endDate (the day the
 *  period closed); an expense's date is its date. Dates are YYYY-MM-DD
 *  strings, so plain string comparison is a correct range check. */
import { cycleMonthRange, cycleWeekRange, fmtDay, DEFAULT_CAR_GIVEN_ON } from "./cycle";
import type { ExpenseRow, SettlementRow } from "./db";

// "week" stays in the type even though the Summary tab no longer shows a
// This-week pill (2026-12-06 iteration 2): the Helper answers "is week
// ka hisab" through periodRange("week"), so the lib keeps supporting it.
export type SummaryPeriod = "all" | "month" | "week" | "today" | "year" | "last5";

/** Date range for a period, or null for "All" (no filtering).
 *  Follow-up round 2026-11-23: "This week" and "This month" run from the
 *  day the car was given (anchor), NOT the calendar Mon–Sun / 1st — the
 *  SAME definition as the Settlement screen's presets, so the two screens
 *  never disagree. Iteration 2 (2026-12-06): "Today" is the calendar day,
 *  "This year" the calendar year (Jan 1 – Dec 31), "Last 5 years" the
 *  five calendar years ending this year (e.g. 2022-01-01 – 2026-12-31).
 *  `now` and `anchor` are injectable so tests can pin them. */
export function periodRange(period: SummaryPeriod, now: Date = new Date(), anchor: string = DEFAULT_CAR_GIVEN_ON): { start: string; end: string } | null {
  if (period === "all") return null;
  if (period === "week") {
    const w = cycleWeekRange(anchor, now);
    return { start: w.start, end: w.end };
  }
  if (period === "today") {
    const t = fmtDay(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
    return { start: t, end: t };
  }
  if (period === "year") {
    const y = now.getFullYear();
    return { start: `${y}-01-01`, end: `${y}-12-31` };
  }
  if (period === "last5") {
    const y = now.getFullYear();
    return { start: `${y - 4}-01-01`, end: `${y}-12-31` };
  }
  const m = cycleMonthRange(anchor, now);
  return { start: m.start, end: m.end };
}

export interface SummaryTotals {
  /** Σ(totalDeal ?? income) — the deal the owner typed, or the income for
   *  legacy trip-derived rows that have no typed total. */
  totalDeal: number;
  /** Σ(net) — the settlement saving before the driver split. */
  settlementSaving: number;
  /** Σ(driverShare) — what went to the driver. */
  driverPaid: number;
  /** Σ(ownerShare) — what stayed with the owner. */
  ownerKeeps: number;
  /** Σ(amount) over expenses with countInSummary !== false. */
  expensesCounted: number;
  /** ownerKeeps − expensesCounted. */
  netSaving: number;
  settlementCount: number;
  /** All expenses in the period (ticked or not). */
  expenseCount: number;
}

export function summarize(
  settlements: SettlementRow[],
  expenses: ExpenseRow[],
  range: { start: string; end: string } | null,
): SummaryTotals {
  const inRange = (d: string) => !range || (d >= range.start && d <= range.end);
  // A settlement with no endDate (never happens from the form, which
  // always sets start/end) is counted only in "All", never in a period.
  const ss = settlements.filter((s) => inRange(s.endDate ?? ""));
  const ex = expenses.filter((x) => inRange(x.date));
  const totalDeal = ss.reduce((s, x) => s + (x.totalDeal ?? x.income), 0);
  const settlementSaving = ss.reduce((s, x) => s + x.net, 0);
  const driverPaid = ss.reduce((s, x) => s + x.driverShare, 0);
  const ownerKeeps = ss.reduce((s, x) => s + x.ownerShare, 0);
  const expensesCounted = ex
    .filter((x) => x.countInSummary !== false)
    .reduce((s, x) => s + x.amount, 0);
  return {
    totalDeal,
    settlementSaving,
    driverPaid,
    ownerKeeps,
    expensesCounted,
    netSaving: ownerKeeps - expensesCounted,
    settlementCount: ss.length,
    expenseCount: ex.length,
  };
}
