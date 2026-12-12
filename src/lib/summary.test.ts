import { describe, expect, it } from "vitest";
import { periodRange, summarize, type SummaryPeriod } from "./summary";
import type { ExpenseRow, SettlementRow } from "./db";

function settlement(over: Partial<SettlementRow> & { endDate: string }): SettlementRow {
  return {
    id: "s-1", createdAt: "2026-11-22T10:00:00.000Z", startDate: "2026-11-17",
    carId: null, driverName: "Hamza", driverPct: 40, income: 20000, tripFuel: 3000, tripToll: 0,
    carExpensesAllowable: 2000, allowableExpenses: 5000, net: 15000, driverShare: 6000, ownerShare: 9000,
    tripIds: [], expenseIds: [],
    snapshot: { income: 20000, tripFuel: 3000, tripToll: 0, carExpensesAllowable: 2000, driverPct: 40 },
    sourceChangedSinceSaved: false,
    ...over,
  };
}

function expense(over: Partial<ExpenseRow> & { date: string; amount: number }): ExpenseRow {
  return {
    id: "e-1", carId: "", carName: "", category: "oil",
    allowable: true, note: "Engine oil", createdAt: "2026-11-22T18:00:00.000Z",
    ...over,
  };
}

describe("summary totals (owner-keeps formula, 2026-11-23)", () => {
  it("empty inputs -> all zeros", () => {
    expect(summarize([], [], null)).toEqual({
      totalDeal: 0, settlementSaving: 0, driverPaid: 0, ownerKeeps: 0,
      expensesCounted: 0, netSaving: 0, settlementCount: 0, expenseCount: 0,
    });
  });

  it("owner-keeps example: deal 20000, saving 15000, driver 40% -> net = 9000 - ticked expenses", () => {
    const s = settlement({ endDate: "2026-11-22", totalDeal: 20000 });
    const t = summarize([s], [
      expense({ id: "e-1", date: "2026-11-22", amount: 1000 }),
      expense({ id: "e-2", date: "2026-11-22", amount: 500, countInSummary: false }),
    ], null);
    expect(t.totalDeal).toBe(20000);
    expect(t.settlementSaving).toBe(15000);
    expect(t.driverPaid).toBe(6000);
    expect(t.ownerKeeps).toBe(9000);
    expect(t.expensesCounted).toBe(1000); // the unticked 500 is not counted
    expect(t.netSaving).toBe(8000);
    expect(t.settlementCount).toBe(1);
    expect(t.expenseCount).toBe(2); // both expenses are in the period
  });

  it("ticking the 500 back on counts it: net 9000 - 1500 = 7500", () => {
    const s = settlement({ endDate: "2026-11-22", totalDeal: 20000 });
    const t = summarize([s], [
      expense({ id: "e-1", date: "2026-11-22", amount: 1000 }),
      expense({ id: "e-2", date: "2026-11-22", amount: 500, countInSummary: true }),
    ], null);
    expect(t.expensesCounted).toBe(1500);
    expect(t.netSaving).toBe(7500);
  });

  it("an expense with no countInSummary flag counts (old rows stay counted)", () => {
    const s = settlement({ endDate: "2026-11-22", totalDeal: 20000 });
    const t = summarize([s], [expense({ id: "e-1", date: "2026-11-22", amount: 700 })], null);
    expect(t.expensesCounted).toBe(700);
    expect(t.netSaving).toBe(8300);
  });

  it("all expenses unticked -> counted 0, net = owner keeps", () => {
    const s = settlement({ endDate: "2026-11-22", totalDeal: 20000 });
    const t = summarize([s], [expense({ id: "e-1", date: "2026-11-22", amount: 1000, countInSummary: false })], null);
    expect(t.expensesCounted).toBe(0);
    expect(t.netSaving).toBe(9000);
  });

  it("expenses bigger than owner keeps -> negative net (no clamping, no hiding)", () => {
    const s = settlement({ endDate: "2026-11-22", totalDeal: 20000 });
    const t = summarize([s], [expense({ id: "e-1", date: "2026-11-22", amount: 10000 })], null);
    expect(t.netSaving).toBe(-1000);
  });

  it("legacy settlement without a typed total falls back to income for Total deal", () => {
    const s = settlement({ endDate: "2026-11-22", totalDeal: undefined, income: 50000, net: 34500, driverShare: 10350, ownerShare: 24150 });
    const t = summarize([s], [], null);
    expect(t.totalDeal).toBe(50000);
    expect(t.settlementSaving).toBe(34500);
    expect(t.ownerKeeps).toBe(24150);
  });

  it("period filter: only settlements whose endDate and expenses in range count", () => {
    const inWeek = settlement({ id: "s-in", endDate: "2026-11-24", totalDeal: 20000 });
    const old = settlement({ id: "s-old", endDate: "2026-10-15", totalDeal: 10000, income: 10000, net: 8000, driverShare: 3200, ownerShare: 4800 });
    const range = periodRange("week", new Date("2026-11-23T12:00:00")); // cycle Week 5: 21–27 Nov 2026
    const t = summarize([inWeek, old], [
      expense({ id: "e-in", date: "2026-11-24", amount: 1000 }),
      expense({ id: "e-old", date: "2026-10-15", amount: 2000 }),
    ], range);
    expect(t.totalDeal).toBe(20000);
    expect(t.ownerKeeps).toBe(9000);
    expect(t.expensesCounted).toBe(1000);
    expect(t.settlementCount).toBe(1);
    expect(t.expenseCount).toBe(1);
  });
});

describe("periodRange", () => {
  it("all -> null (no filtering)", () => {
    expect(periodRange("all")).toBeNull();
  });

  it("week is the 7-day cycle block from the car-given day (same as the Settlement screen)", () => {
    // Anchor 2026-10-24: 2026-11-23 is Week 5 (21–27 Nov).
    expect(periodRange("week", new Date("2026-11-23T12:00:00"))).toEqual({ start: "2026-11-21", end: "2026-11-27" });
    expect(periodRange("week", new Date("2026-11-25T12:00:00"))).toEqual({ start: "2026-11-21", end: "2026-11-27" });
    expect(periodRange("week", new Date("2026-11-27T12:00:00"))).toEqual({ start: "2026-11-21", end: "2026-11-27" });
    expect(periodRange("week", new Date("2026-11-28T12:00:00"))).toEqual({ start: "2026-11-28", end: "2026-12-04" });
  });

  it("month is the cycle month from the car-given day (24th → 23rd)", () => {
    expect(periodRange("month", new Date("2026-11-23T12:00:00"))).toEqual({ start: "2026-10-24", end: "2026-11-23" });
    expect(periodRange("month", new Date("2026-11-24T12:00:00"))).toEqual({ start: "2026-11-24", end: "2026-12-23" });
    // Anchor day 31 clamps to the short month (Jan 31 → Feb 28 start).
    expect(periodRange("month", new Date("2026-02-10T12:00:00"), "2026-01-31")).toEqual({ start: "2026-01-31", end: "2026-02-27" });
  });

  it("today is just the calendar day (start == end)", () => {
    expect(periodRange("today", new Date("2026-12-06T09:30:00"))).toEqual({ start: "2026-12-06", end: "2026-12-06" });
    expect(periodRange("today", new Date("2027-01-01T00:05:00"))).toEqual({ start: "2027-01-01", end: "2027-01-01" });
  });

  it("year is the calendar year Jan 1 – Dec 31", () => {
    expect(periodRange("year", new Date("2026-12-06T12:00:00"))).toEqual({ start: "2026-01-01", end: "2026-12-31" });
    expect(periodRange("year", new Date("2026-01-15T12:00:00"))).toEqual({ start: "2026-01-01", end: "2026-12-31" });
  });

  it("last5 is the five calendar years ending this year", () => {
    expect(periodRange("last5", new Date("2026-12-06T12:00:00"))).toEqual({ start: "2022-01-01", end: "2026-12-31" });
    expect(periodRange("last5", new Date("2027-03-10T12:00:00"))).toEqual({ start: "2023-01-01", end: "2027-12-31" });
  });

  it("year filter excludes last year's settlement + expense", () => {
    const thisYear = settlement({ id: "s-this", endDate: "2026-11-22", totalDeal: 20000 });
    const lastYear = settlement({ id: "s-last", endDate: "2025-12-20", totalDeal: 10000, income: 10000, net: 8000, driverShare: 3200, ownerShare: 4800 });
    const range = periodRange("year", new Date("2026-12-06T12:00:00"));
    const t = summarize([thisYear, lastYear], [
      expense({ id: "e-this", date: "2026-11-22", amount: 1000 }),
      expense({ id: "e-last", date: "2025-12-20", amount: 2000 }),
    ], range);
    expect(t.totalDeal).toBe(20000);
    expect(t.ownerKeeps).toBe(9000);
    expect(t.expensesCounted).toBe(1000);
    expect(t.settlementCount).toBe(1);
    expect(t.expenseCount).toBe(1);
  });
});
