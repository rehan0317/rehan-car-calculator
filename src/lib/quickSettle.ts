/** Quick settle — "Mark settled — hisab ho gaya" on a Trips card.
 *
 *  Recovered 2026-12-13 from the live build (gh-pages 416e3bb, 12 Dec
 *  2026, "Mark settled button + Summary unsettled strip"), whose source
 *  was never committed to any branch. Behaviour is kept exactly as live:
 *
 *  - One tap settles ONE trip: a normal SettlementRow is written for
 *    that trip alone (startDate = endDate = trip date, tripIds = [trip],
 *    expenseIds = []), marked `quickSettle: true`. Being a normal
 *    settlement row, it flows through Summary, the Helper, sync, backup
 *    and Settlement → History like any other settlement. `quickSettle`
 *    is an optional, unindexed field — no Dexie schema change (stays v7)
 *    and rows written by the live build read back unchanged.
 *  - Driver + % (driver mode): the driver of the newest named settlement
 *    (his saved default % when he is in the drivers list, else that
 *    settlement's %); with no settlement yet, the first saved driver;
 *    with neither, the owner is asked to name the driver on the
 *    Settlement screen first. Self-drive ("Khud") mode: "Khud", 0 %.
 *  - Money: the trip's own numbers through the SAME locked settlement
 *    maths (calcManualSettlement): total = bill, fuel = trip fuel,
 *    other = bill − fuel − saving (floored at the toll); when the trip's
 *    saving cannot be reached that way (extra cost below the toll), the
 *    trip's saving is passed as the typed saving instead.
 *  - "Undo — mark not settled" shows only on quick-settled trips; it
 *    deletes that settlement (with tombstones — see App). Trips settled
 *    inside a full settlement say how to undo instead.
 *
 *  One deliberate difference from the live build: the row id is
 *  deterministic (`qs-<tripId>`) instead of random, so two phones that
 *  both quick-settle the same trip offline write ONE row (no
 *  double-counted trip after sync), and a settle → undo → settle again
 *  rides the existing tombstone restore records. Live rows with random
 *  ids are still found by tripIds, so nothing changes for old data.
 */
import { calcManualSettlement, roundPKR } from "./calc";
import type { DriverRow, SettlementRow, TripRow } from "./db";

export type DrivingMode = "driver" | "self";

export const quickSettleId = (tripId: string) => `qs-${tripId}`;

/** Who a one-tap settle splits with. null = no driver known yet. */
export function quickSettleDriver(
  mode: DrivingMode,
  settlements: SettlementRow[],
  drivers: DriverRow[],
): { name: string; pct: number } | null {
  if (mode === "self") return { name: "Khud", pct: 0 };
  const named = settlements
    .filter((s) => s.driverName && s.driverName !== "Khud")
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  if (named.length > 0) {
    const name = named[0].driverName;
    const d = drivers.find((x) => x.name.toLowerCase() === name.toLowerCase());
    return { name, pct: d ? d.defaultPct : named[0].driverPct };
  }
  return drivers.length > 0 ? { name: drivers[0].name, pct: drivers[0].defaultPct } : null;
}

export type QuickSettleFields = Omit<SettlementRow, "id" | "createdAt" | "carId" | "tripIds" | "expenseIds" | "sourceChangedSinceSaved" | "updatedAt">;

/** The settlement numbers for one trip (null = trip numbers unusable). */
export function quickSettleFields(trip: TripRow, driverName: string, driverPct: number): QuickSettleFields | null {
  if (!driverName || driverPct < 0 || driverPct > 100) return null;
  for (const v of [trip.totalQuote, trip.fuelCost, trip.toll, trip.estimatedSaving]) {
    if (!Number.isFinite(v)) return null;
  }
  const income = roundPKR(trip.totalQuote);
  const tripFuel = roundPKR(trip.fuelCost);
  const tripToll = roundPKR(trip.toll);
  const otherRaw = roundPKR(income - tripFuel - roundPKR(trip.estimatedSaving));
  const reachable = otherRaw >= tripToll;
  const other = reachable ? otherRaw : tripToll;
  const r = calcManualSettlement({
    total: income, fuel: tripFuel, other,
    saving: reachable ? null : roundPKR(trip.estimatedSaving),
    driverPct,
  });
  if (!r) return null;
  return {
    startDate: trip.date, endDate: trip.date, driverName, driverPct,
    income, tripFuel, tripToll, carExpensesAllowable: other,
    allowableExpenses: r.expenses, net: r.saving,
    driverShare: r.driverShare, ownerShare: r.ownerShare,
    totalDeal: income, savingTyped: r.savingTyped,
    snapshot: {
      income, tripFuel, tripToll, carExpensesAllowable: other, driverPct,
      totalDeal: income, fuelExpense: tripFuel, otherExpense: other,
      savingTyped: r.savingTyped, saving: r.saving,
    },
  };
}

export type QuickSettleOutcome =
  | { kind: "ok"; row: SettlementRow; driver: { name: string; pct: number } }
  | { kind: "already" }
  | { kind: "no-driver" }
  | { kind: "calc" };

/** Build the quick-settle row for a trip. Pure. */
export function buildQuickSettlement(
  trip: TripRow,
  mode: DrivingMode,
  settlements: SettlementRow[],
  drivers: DriverRow[],
  now: Date = new Date(),
): QuickSettleOutcome {
  if (settlements.some((s) => s.tripIds.includes(trip.id))) return { kind: "already" };
  const driver = quickSettleDriver(mode, settlements, drivers);
  if (!driver) return { kind: "no-driver" };
  const f = quickSettleFields(trip, driver.name, driver.pct);
  if (!f) return { kind: "calc" };
  const at = now.toISOString();
  const row: SettlementRow = {
    id: quickSettleId(trip.id), createdAt: at, carId: null, ...f,
    tripIds: [trip.id], expenseIds: [], quickSettle: true,
    sourceChangedSinceSaved: false, updatedAt: at,
  };
  return { kind: "ok", row, driver };
}

/** tripId → the settlement that holds it (as live: the last one in the
 *  list wins when a trip is, wrongly, in two settlements). */
export function settlementByTrip(settlements: SettlementRow[]): Map<string, SettlementRow> {
  const m = new Map<string, SettlementRow>();
  for (const s of settlements) for (const t of s.tripIds) m.set(t, s);
  return m;
}
