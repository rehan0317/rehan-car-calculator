/** Odometer (meter-reading) math + pending-trip stats — pure functions.
 *  Odometer round 2026-11-24: the owner types two readings (More → Car):
 *  the meter when the car was given, and the latest reading he saw.
 *  From those + the settlements, the Summary shows the all-time picture:
 *  total km driven, total deal done, the rate the deals actually achieved
 *  (deal ÷ km), and what the saving would have been at the intended rate.
 *  All-time only — readings are cumulative, so the period pills do not
 *  split them. The saving-at-intended-rate is an ESTIMATE: the deal
 *  shortfall is exact, but how much of it the owner would have kept
 *  depends on the driver split, so it uses the weighted average driver
 *  % across settlements (shown next to the number). */
import type { ExpenseRow, SettlementRow, SettingsRow, TripRow } from "./db";
import { summarize } from "./summary";

/** Rate per km, one decimal (43, 41.2, 44.9). */
export function roundRate(n: number): number {
  return Math.round(n * 10) / 10;
}

export interface OdometerResult {
  ready: boolean;
  odoGivenKm: number | null;
  odoLatestKm: number | null;
  odoLatestSetOn: string | null;
  totalKm: number | null;
  /** Σ trip km as recorded in the app. */
  tripKm: number;
  /** totalKm − tripKm: km the meter ran that no trip recorded. */
  unrecordedKm: number | null;
  /** Σ(totalDeal ?? income) over all settlements. */
  totalDeal: number;
  /** totalDeal ÷ totalKm — the rate the deals actually achieved. */
  impliedRate: number | null;
  /** The rate the owner wants (Quote screen's remembered rate). */
  intendedRate: number | null;
  /** totalKm × intendedRate — the deal that should have been done. */
  expectedDeal: number | null;
  /** expectedDeal − totalDeal (negative = deals beat the intended rate). */
  dealShortfall: number | null;
  /** All-time net saving (owner keeps − ticked expenses). */
  actualSaving: number;
  /** Weighted average driver % across settlements (fallback: settings). */
  avgDriverPct: number | null;
  /** actualSaving + shortfall × (1 − driver%) — ESTIMATE, labelled so. */
  savingAtIntended: number | null;
}

export function computeOdometer(
  settlements: SettlementRow[],
  expenses: ExpenseRow[],
  trips: TripRow[],
  settings: SettingsRow | null,
): OdometerResult {
  const given = settings?.odoGivenKm ?? null;
  const latest = settings?.odoLatestKm ?? null;
  const ready = given !== null && latest !== null && latest >= given;
  const totalKm = ready ? latest! - given! : null;
  const tripKm = trips.reduce((s, t) => s + (t.totalKm || 0), 0);
  const totalDeal = settlements.reduce((s, x) => s + (x.totalDeal ?? x.income), 0);
  const impliedRate = totalKm !== null && totalKm > 0 ? roundRate(totalDeal / totalKm) : null;
  const intendedRate = settings?.ratePerKm ?? null;
  const expectedDeal = intendedRate !== null && totalKm !== null ? Math.round(totalKm * intendedRate) : null;
  const dealShortfall = expectedDeal !== null ? expectedDeal - totalDeal : null;
  const actualSaving = summarize(settlements, expenses, null).netSaving;
  // Weighted average driver % across DRIVER settlements only (2026-12-03):
  // a "Khud" (self-drive, 0%) settlement has no driver split, so it must
  // not drag the average down — the estimate is about the driver era.
  const driverSettlements = settlements.filter((x) => x.driverName !== "Khud");
  const totalNet = driverSettlements.reduce((s, x) => s + x.net, 0);
  const totalDriver = driverSettlements.reduce((s, x) => s + x.driverShare, 0);
  const avgDriverPct = totalNet > 0 ? roundRate((totalDriver / totalNet) * 100) : (settings?.driverPct ?? null);
  const savingAtIntended = dealShortfall !== null && avgDriverPct !== null
    ? Math.round(actualSaving + dealShortfall * (1 - avgDriverPct / 100))
    : null;
  return {
    ready,
    odoGivenKm: given,
    odoLatestKm: latest,
    odoLatestSetOn: settings?.odoLatestSetOn ?? null,
    totalKm,
    tripKm,
    unrecordedKm: totalKm !== null ? totalKm - tripKm : null,
    totalDeal,
    impliedRate,
    intendedRate,
    expectedDeal,
    dealShortfall,
    actualSaving,
    avgDriverPct,
    savingAtIntended,
  };
}

/** The trip ids that appear in any settlement. */
export function settledTripIds(settlements: SettlementRow[]): Set<string> {
  return new Set(settlements.flatMap((s) => s.tripIds));
}

export interface PendingStats {
  count: number;
  km: number;
  bill: number;
  saving: number;
  trips: TripRow[];
  /** Unsettled trips left out by the period filter (0 without one).
   *  Optional so hand-built PendingStats (Helper) need not set it. */
  outsideCount?: number;
}

/** Trips whose account with the driver is still open (not in any
 *  settlement). Their saving is shown UNSPLIT — the driver share is
 *  only known once the settlement is made. `range` (Summary period,
 *  live 12 Dec 2026) keeps only trips dated inside it and counts the
 *  rest in outsideCount; without it every unsettled trip counts. */
export function pendingStats(settlements: SettlementRow[], trips: TripRow[], range: { start: string; end: string } | null = null): PendingStats {
  const settled = settledTripIds(settlements);
  const all = trips.filter((t) => !settled.has(t.id));
  const pending = range ? all.filter((t) => t.date >= range.start && t.date <= range.end) : all;
  return {
    count: pending.length,
    km: pending.reduce((s, t) => s + (t.totalKm || 0), 0),
    bill: pending.reduce((s, t) => s + (t.totalQuote || 0), 0),
    saving: pending.reduce((s, t) => s + (t.estimatedSaving || 0), 0),
    trips: pending,
    outsideCount: all.length - pending.length,
  };
}
