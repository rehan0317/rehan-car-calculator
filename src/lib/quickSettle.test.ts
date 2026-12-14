import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cloud, fakeFirestoreModule, resetCloud } from "./testutil/fakeFirestore";

vi.mock("firebase/firestore", () => fakeFirestoreModule);
vi.mock("./firebaseApp", () => ({ firebaseApp: () => ({}), FIREBASE_PROJECT_ID: "test" }));

import { db, type DriverRow, type SettlementRow, type TripRow } from "./db";
import { syncNow } from "./sync";
import { deleteSettlement, putSynced, undoBundle } from "./deletes";
import { applyBackup, buildBackup, validateBackup } from "./backup";
import { pendingStats } from "./odometer";
import { summarize } from "./summary";
import { findDoubleCountedIds } from "./calc";
import { buildQuickSettlement, quickSettleDriver, quickSettleFields, quickSettleId, settlementByTrip } from "./quickSettle";

/** Quick settle ("Mark settled — hisab ho gaya" on a Trips card).
 *  Source recovered 2026-12-13 from the live bundle (gh-pages 416e3bb);
 *  these tests pin the live behaviour and the sync/backup/tombstone
 *  wiring. */

const UID = "owner-uid";

function trip(over: Partial<TripRow> = {}): TripRow {
  return {
    id: "t1", date: "2026-12-10", carId: "", carName: "", fromId: "chichawatni", fromName: "Chichawatni",
    toId: "lahore", toName: "Lahore", oneWayKm: 241, isReturn: true, totalKm: 482, kmOverridden: false,
    routeSource: "OSRM", avgKmpl: 12, petrolPricePerLitre: 322, ratePerKm: 43, flatRent: null,
    toll: 940, other: 0, billTollToCustomer: true, fuelLitres: 40.17, fuelCost: 12934,
    customerRent: 20726, totalQuote: 21666, estimatedSaving: 7792, note: "",
    createdAt: "2026-12-10T08:00:00.000Z", updatedAt: "2026-12-10T08:00:00.000Z", ...over,
  } as TripRow;
}
const driver = (name: string, defaultPct: number, createdAt = "2026-11-01T00:00:00.000Z"): DriverRow => ({ id: `d-${name}`, name, defaultPct, createdAt });
function settlement(over: Partial<SettlementRow> = {}): SettlementRow {
  return {
    id: "s1", createdAt: "2026-12-01T10:00:00.000Z", startDate: "2026-11-21", endDate: "2026-11-30", carId: null,
    driverName: "Hamza", driverPct: 40, income: 0, tripFuel: 0, tripToll: 0, carExpensesAllowable: 0,
    allowableExpenses: 0, net: 0, driverShare: 0, ownerShare: 0, tripIds: ["old"], expenseIds: [],
    snapshot: { income: 0, tripFuel: 0, tripToll: 0, carExpensesAllowable: 0, driverPct: 40 },
    sourceChangedSinceSaved: false, ...over,
  } as SettlementRow;
}

/** The live build's kR(), transcribed from the minified bundle (its vv()
 *  is calcManualSettlement inlined) — the parity reference. */
function liveKR(n: TripRow, name: string, pct: number) {
  const Br = (x: number) => Math.sign(x) * Math.round(Math.abs(x));
  const vv = (o: { total: number; fuel: number; other: number; saving: number | null; driverPct: number }) => {
    const a = Br(o.fuel + o.other), hasS = o.saving !== null, B = Br(o.total - a), h = hasS ? Br(o.saving as number) : B;
    const p = h <= 0 ? 0 : Math.floor((h * o.driverPct) / 100);
    return { expenses: a, saving: h, savingTyped: hasS, driverShare: p, ownerShare: h - p };
  };
  const r = Br(n.totalQuote), i = Br(n.fuelCost), s = Br(n.toll), a = Br(r - i - Br(n.estimatedSaving)), ok = a >= s, B = ok ? a : s;
  const h = vv({ total: r, fuel: i, other: B, saving: ok ? null : Br(n.estimatedSaving), driverPct: pct });
  return { income: r, tripFuel: i, tripToll: s, carExpensesAllowable: B, allowableExpenses: h.expenses, net: h.saving, driverShare: h.driverShare, ownerShare: h.ownerShare, totalDeal: r, savingTyped: h.savingTyped, driverName: name, driverPct: pct };
}

describe("quick settle — maths (same as live)", () => {
  it("Lahore trip, Hamza 40%: saving 7,792 → driver 3,116, owner 4,676", () => {
    const f = quickSettleFields(trip(), "Hamza", 40)!;
    expect(f).toMatchObject({ startDate: "2026-12-10", endDate: "2026-12-10", income: 21666, totalDeal: 21666, tripFuel: 12934, tripToll: 940, carExpensesAllowable: 940, allowableExpenses: 13874, net: 7792, driverShare: 3116, ownerShare: 4676, savingTyped: false });
    expect(f.driverShare + f.ownerShare).toBe(f.net);
    expect(f.snapshot).toMatchObject({ totalDeal: 21666, fuelExpense: 12934, otherExpense: 940, saving: 7792, savingTyped: false, driverPct: 40 });
  });

  it("a saving that bill − fuel − toll cannot reach is passed as the typed saving", () => {
    const f = quickSettleFields(trip({ estimatedSaving: 9000 }), "Hamza", 40)!;
    expect(f.carExpensesAllowable).toBe(940);
    expect(f.savingTyped).toBe(true);
    expect(f.net).toBe(9000);
  });

  it("negative saving: driver 0, owner absorbs the loss", () => {
    const f = quickSettleFields(trip({ totalQuote: 10000, estimatedSaving: -3874 }), "Hamza", 40)!;
    expect(f.net).toBe(-3874);
    expect(f.driverShare).toBe(0);
    expect(f.ownerShare).toBe(-3874);
  });

  it("matches the live kR() on many trips (parity)", () => {
    let seed = 7;
    let compared = 0;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let k = 0; k < 300; k++) {
      const fuel = 1000 + rnd(20000), toll = rnd(3) * 470, extra = rnd(4) === 0 ? rnd(2000) : 0;
      const bill = fuel + toll + rnd(15000) - 2000;
      const t = trip({ totalQuote: bill, fuelCost: fuel + rnd(100) / 100, toll, estimatedSaving: bill - fuel - toll - extra + (rnd(10) === 0 ? 5000 : 0) });
      const pct = rnd(101);
      const mine = quickSettleFields(t, "Hamza", pct);
      const live = liveKR(t, "Hamza", pct);
      if (live.net !== null && [live.income, live.tripFuel, live.carExpensesAllowable].every((v) => v >= 0) && (live.savingTyped ? live.net >= 0 : true)) {
        expect(mine).toMatchObject(live);
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(200);
  });

  it("bad numbers or a bad % give null", () => {
    expect(quickSettleFields(trip({ totalQuote: NaN }), "Hamza", 40)).toBeNull();
    expect(quickSettleFields(trip(), "Hamza", 140)).toBeNull();
    expect(quickSettleFields(trip(), "", 40)).toBeNull();
  });
});

describe("quick settle — who it splits with (same as live)", () => {
  it("self-drive mode: Khud, 0%", () => {
    expect(quickSettleDriver("self", [settlement()], [driver("Hamza", 30)])).toEqual({ name: "Khud", pct: 0 });
  });
  it("newest named settlement's driver, with his saved default %", () => {
    const s = [settlement({ id: "a", driverName: "Ali", driverPct: 25, createdAt: "2026-11-01T00:00:00.000Z" }), settlement({ id: "b", driverName: "Hamza", driverPct: 40, createdAt: "2026-12-01T00:00:00.000Z" }), settlement({ id: "c", driverName: "Khud", createdAt: "2026-12-05T00:00:00.000Z" })];
    expect(quickSettleDriver("driver", s, [driver("hamza", 35)])).toEqual({ name: "Hamza", pct: 35 });
    expect(quickSettleDriver("driver", s, [])).toEqual({ name: "Hamza", pct: 40 });
  });
  it("no settlement yet: first saved driver; nobody at all: null", () => {
    expect(quickSettleDriver("driver", [], [driver("Hamza", 30)])).toEqual({ name: "Hamza", pct: 30 });
    expect(quickSettleDriver("driver", [], [])).toBeNull();
  });
});

describe("quick settle — the row", () => {
  it("one-trip settlement, quickSettle true, deterministic id, no expenses", () => {
    const out = buildQuickSettlement(trip(), "driver", [settlement()], [driver("Hamza", 40)], new Date("2026-12-13T10:00:00.000Z"));
    expect(out.kind).toBe("ok");
    if (out.kind !== "ok") return;
    expect(out.row).toMatchObject({ id: "qs-t1", tripIds: ["t1"], expenseIds: [], quickSettle: true, carId: null, sourceChangedSinceSaved: false, createdAt: "2026-12-13T10:00:00.000Z", updatedAt: "2026-12-13T10:00:00.000Z", driverName: "Hamza", driverPct: 40 });
    expect(quickSettleId("t1")).toBe("qs-t1");
  });
  it("a trip already in any settlement is not settled twice", () => {
    expect(buildQuickSettlement(trip(), "driver", [settlement({ tripIds: ["t1"] })], [driver("Hamza", 40)]).kind).toBe("already");
  });
  it("no driver known: asks for one", () => {
    expect(buildQuickSettlement(trip(), "driver", [], []).kind).toBe("no-driver");
  });
  it("settlementByTrip reads live rows (random id) and new rows alike", () => {
    const live = settlement({ id: "lzx81-abc", tripIds: ["t9"], quickSettle: true });
    const full = settlement({ id: "s2", tripIds: ["t2", "t3"] });
    const m = settlementByTrip([live, full]);
    expect(m.get("t9")?.quickSettle).toBe(true);
    expect(m.get("t2")?.quickSettle).toBeUndefined();
  });
});

describe("Summary unsettled strip (period-aware, as live)", () => {
  it("counts only the period's unsettled trips; the rest are outsideCount", () => {
    const trips = [trip({ id: "a", date: "2026-12-10" }), trip({ id: "b", date: "2026-11-02" }), trip({ id: "c", date: "2026-12-11" })];
    const s = [settlement({ tripIds: ["c"] })];
    const p = pendingStats(s, trips, { start: "2026-12-01", end: "2026-12-31" });
    expect(p.count).toBe(1);
    expect(p.outsideCount).toBe(1);
    const all = pendingStats(s, trips);
    expect(all.count).toBe(2);
    expect(all.outsideCount).toBe(0);
  });
  it("a quick-settled trip leaves the strip and its owner share joins Summary", () => {
    const t = trip();
    const out = buildQuickSettlement(t, "driver", [], [driver("Hamza", 40)]);
    if (out.kind !== "ok") throw new Error("expected ok");
    expect(pendingStats([out.row], [t]).count).toBe(0);
    const sum = summarize([out.row], [], { start: "2026-12-01", end: "2026-12-31" });
    expect(sum.ownerKeeps).toBe(4676);
    expect(sum.driverPaid).toBe(3116);
  });
});

describe("quick settle — sync, tombstones, backup (mocked Firestore)", () => {
  const cloudHas = (col: string, id: string) => cloud.has(`users/${UID}/${col}/${id}`);
  type Dump = Record<string, any[]>;
  const dump = async (): Promise<Dump> => { const o: Dump = {}; for (const t of db.tables) o[t.name] = await t.toArray(); return o; };
  const load = async (d: Dump | null) => { for (const t of db.tables) await t.clear(); if (d) for (const t of db.tables) if (d[t.name]?.length) await t.bulkPut(d[t.name]); };
  const settleRow = () => { const o = buildQuickSettlement(trip(), "driver", [], [driver("Hamza", 40)]); if (o.kind !== "ok") throw new Error("ok"); return o.row; };

  beforeEach(async () => { resetCloud(); await load(null); });

  it("mark settled syncs with quickSettle intact; the other phone sees it", async () => {
    await db.trips.put(trip());
    await putSynced("settlements", settleRow());
    await syncNow(UID);
    expect(cloudHas("settlements", "qs-t1")).toBe(true);
    await load(null); // a fresh phone signs in
    await syncNow(UID);
    const s = await db.settlements.get("qs-t1");
    expect(s?.quickSettle).toBe(true);
    expect(s?.tripIds).toEqual(["t1"]);
  });

  it("undo (mark not settled) sticks: settlement and its edits never come back from the cloud or another phone", async () => {
    await db.trips.put(trip());
    await putSynced("settlements", settleRow());
    await db.settlementEdits.put({ id: "se1", settlementId: "qs-t1", at: "2026-12-13T10:05:00.000Z", change: "x" });
    await syncNow(UID);
    const phoneB = await dump();
    await deleteSettlement("qs-t1");
    await syncNow(UID);
    expect(cloudHas("settlements", "qs-t1")).toBe(false);
    expect(cloudHas("settlementEdits", "se1")).toBe(false);
    await load(phoneB); // phone B still had it
    await syncNow(UID);
    expect(await db.settlements.get("qs-t1")).toBeUndefined();
    expect(await db.settlementEdits.get("se1")).toBeUndefined();
  });

  it("settle → undo → settle again: the new settle survives sync (restore beats the old tombstone)", async () => {
    await db.trips.put(trip());
    await putSynced("settlements", settleRow());
    await syncNow(UID);
    await deleteSettlement("qs-t1");
    await syncNow(UID);
    await new Promise((r) => setTimeout(r, 5));
    await putSynced("settlements", settleRow());
    await syncNow(UID);
    expect(await db.settlements.get("qs-t1")).toBeTruthy();
    expect(cloudHas("settlements", "qs-t1")).toBe(true);
    await load(null);
    await syncNow(UID);
    expect(await db.settlements.get("qs-t1")).toBeTruthy();
  });

  it("the snackbar Undo after mark-not-settled puts the quick settlement back", async () => {
    await putSynced("settlements", settleRow());
    const b = await deleteSettlement("qs-t1");
    expect(await db.settlements.get("qs-t1")).toBeUndefined();
    await undoBundle(b);
    expect((await db.settlements.get("qs-t1"))?.quickSettle).toBe(true);
  });

  it("two phones quick-settle the same trip offline: one row after sync, no double count", async () => {
    await db.trips.put(trip());
    await syncNow(UID);
    const base = await dump();
    await putSynced("settlements", settleRow());
    await syncNow(UID);
    await load(base);
    await putSynced("settlements", settleRow());
    await syncNow(UID);
    const all = await db.settlements.toArray();
    expect(all.length).toBe(1);
    expect(findDoubleCountedIds(all)).toEqual([]);
  });

  it("backup file keeps quickSettle and restores it", async () => {
    await db.trips.put(trip());
    await putSynced("settlements", settleRow());
    const b = await buildBackup();
    expect(validateBackup(b).ok).toBe(true);
    await load(null);
    await applyBackup(b as any, "replace");
    expect((await db.settlements.get("qs-t1"))?.quickSettle).toBe(true);
  });

  it("a live-build row (random id, quickSettle) is read and synced unchanged", async () => {
    const live = { ...settleRow(), id: "mj3k2-9f8e7d6c" };
    await db.settlements.put(live);
    await syncNow(UID);
    await load(null);
    await syncNow(UID);
    const s = await db.settlements.get("mj3k2-9f8e7d6c");
    expect(s?.quickSettle).toBe(true);
    expect(settlementByTrip([s!]).get("t1")?.id).toBe("mj3k2-9f8e7d6c");
  });
});
