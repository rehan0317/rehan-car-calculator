import { describe, expect, it } from "vitest";
import { computeOdometer, pendingStats, roundRate } from "./odometer";
import type { ExpenseRow, SettlementRow, SettingsRow, TripRow } from "./db";

function settlement(over: Partial<SettlementRow> = {}): SettlementRow {
  return {
    id: "s1", createdAt: "2026-11-23T10:00:00.000Z", startDate: "2026-11-21", endDate: "2026-11-23",
    carId: null, driverName: "Hamza", driverPct: 40, income: 21666, tripFuel: 12934, tripToll: 940,
    carExpensesAllowable: 0, allowableExpenses: 0, net: 10000, driverShare: 4000, ownerShare: 6000,
    tripIds: ["t1"], expenseIds: [],
    snapshot: { income: 21666, tripFuel: 12934, tripToll: 0, carExpensesAllowable: 0, driverPct: 40 },
    sourceChangedSinceSaved: false, totalDeal: 21666, ...over,
  } as SettlementRow;
}

function trip(over: Partial<TripRow> = {}): TripRow {
  return {
    id: "t1", date: "2026-11-22", carId: "", carName: "", fromId: "chichawatni", fromName: "Chichawatni",
    toId: "lahore", toName: "Lahore", oneWayKm: 241, isReturn: true, totalKm: 482, kmOverridden: false,
    routeSource: "OSRM", avgKmpl: 12, petrolPricePerLitre: 322, ratePerKm: 43, flatRent: null,
    toll: 940, other: 0, billTollToCustomer: true, fuelLitres: 40.17, fuelCost: 12934,
    customerRent: 20726, totalQuote: 21666, estimatedSaving: 7792, note: "",
    createdAt: "2026-11-22T10:00:00.000Z", updatedAt: "2026-11-22T10:00:00.000Z", ...over,
  } as TripRow;
}

function settings(over: Partial<SettingsRow> = {}): SettingsRow {
  return {
    id: "app", petrolPricePerLitre: 322, petrolPriceSetOn: "2026-11-21", petrolStaleDays: 7,
    driverPct: 40, defaultCarId: null, lastBackupAt: null, persistenceGranted: null,
    ratePerKm: 43, ratePerKmSetOn: "2026-11-13", carGivenOn: "2026-10-24",
    odoGivenKm: 100000, odoLatestKm: 100482, odoLatestSetOn: "2026-11-23", ...over,
  } as SettingsRow;
}

describe("odometer math (2026-11-24)", () => {
  it("not ready without both readings", () => {
    const r = computeOdometer([settlement()], [], [trip()], settings({ odoGivenKm: null }));
    expect(r.ready).toBe(false);
    expect(r.totalKm).toBeNull();
    expect(r.impliedRate).toBeNull();
    const r2 = computeOdometer([settlement()], [], [trip()], settings({ odoLatestKm: null }));
    expect(r2.ready).toBe(false);
  });

  it("latest reading below the given reading is not ready", () => {
    const r = computeOdometer([settlement()], [], [trip()], settings({ odoGivenKm: 100482, odoLatestKm: 100000 }));
    expect(r.ready).toBe(false);
  });

  it("Lahore example: 482 km, deal 21,666, rate 43 intended", () => {
    const r = computeOdometer([settlement()], [], [trip()], settings());
    expect(r.ready).toBe(true);
    expect(r.totalKm).toBe(482);
    expect(r.tripKm).toBe(482);
    expect(r.unrecordedKm).toBe(0);
    expect(r.totalDeal).toBe(21666);
    // 21666 / 482 = 44.95 -> 45: the deal beat the intended 43.
    expect(r.impliedRate).toBe(45);
    expect(r.intendedRate).toBe(43);
    expect(r.expectedDeal).toBe(20726);
    expect(r.dealShortfall).toBe(-940);
    expect(r.actualSaving).toBe(6000);
    expect(r.avgDriverPct).toBe(40);
    // 6000 + (-940) * 0.6 = 5436: at rate 43 the owner would have kept less.
    expect(r.savingAtIntended).toBe(5436);
  });

  it("unrecorded km: meter ran further than the trips record", () => {
    const r = computeOdometer([settlement()], [], [trip({ totalKm: 400 })], settings());
    expect(r.totalKm).toBe(482);
    expect(r.tripKm).toBe(400);
    expect(r.unrecordedKm).toBe(82);
  });

  it("under-priced deal: shortfall positive, saving-at-intended higher", () => {
    // Deal done at 40/km on 482 km = 19,280, intended 43 -> 20,726.
    const s = settlement({ totalDeal: 19280, income: 19280, net: 8000, driverShare: 3200, ownerShare: 4800 });
    const r = computeOdometer([s], [], [trip()], settings());
    expect(r.impliedRate).toBe(40);
    expect(r.expectedDeal).toBe(20726);
    expect(r.dealShortfall).toBe(1446);
    expect(r.actualSaving).toBe(4800);
    // 4800 + 1446 * 0.6 = 5667.6 -> 5668.
    expect(r.savingAtIntended).toBe(5668);
  });

  it("a 'Khud' (self-drive, 0%) settlement does not drag the driver-% average down", () => {
    const khud = settlement({ id: "s2", driverName: "Khud", driverPct: 0, net: 15000, driverShare: 0, ownerShare: 15000, startDate: "2026-12-03", endDate: "2026-12-05" });
    const r = computeOdometer([settlement(), khud], [], [trip()], settings());
    expect(r.avgDriverPct).toBe(40); // Hamza's 40% only — not (4000 / 25000) = 16%
  });

  it("roundRate keeps one decimal", () => {
    expect(roundRate(44.94)).toBe(44.9);
    expect(roundRate(43)).toBe(43);
    expect(roundRate(41.25)).toBe(41.3);
  });
});

describe("pending trips (2026-11-24)", () => {
  it("settled trips excluded; pending sums are un-split", () => {
    const t2 = trip({ id: "t2", toName: "Multan", totalKm: 276, totalQuote: 12000, estimatedSaving: 4000 });
    const t3 = trip({ id: "t3", toName: "Arifwala", totalKm: 126, totalQuote: 5500, estimatedSaving: 1800 });
    const p = pendingStats([settlement()], [trip(), t2, t3]);
    expect(p.count).toBe(2);
    expect(p.km).toBe(402);
    expect(p.bill).toBe(17500);
    expect(p.saving).toBe(5800);
    expect(p.trips.map((t) => t.id)).toEqual(["t2", "t3"]);
  });

  it("no settlements: everything is pending", () => {
    const p = pendingStats([], [trip()]);
    expect(p.count).toBe(1);
    expect(p.saving).toBe(7792);
  });
});
