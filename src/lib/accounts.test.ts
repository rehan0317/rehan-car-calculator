import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cloud, fakeFirestoreModule, net, resetCloud } from "./testutil/fakeFirestore";

vi.mock("firebase/firestore", () => fakeFirestoreModule);
vi.mock("./firebaseApp", () => ({ firebaseApp: () => ({}), FIREBASE_PROJECT_ID: "test" }));

// A tiny localStorage for node (the app remembers the open database there).
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => store.clear(),
};

import Dexie from "dexie";
import { db, dbByName, activeDbName, setActiveDb, SCHEMA_VERSION } from "./db";
import { syncNow, countUnsynced, getLastSyncAt } from "./sync";
import { deleteTrip, deleteExpense, undoBundle } from "./deletes";
import { listLocalSnapshots, saveLocalSnapshot, applyBackup, buildBackup } from "./backup";
import {
  ACTIVE_DB_KEY, GUEST_DB, LEGACY_DB, OWNER_META, accountDbName, activeDbOwnedBy, attachGuestTo, bootActiveDb,
  declineGuest, enterAccount, guestOfferFor, guestRecordCount, knownAccounts, legacyOwner, onActiveDbChange, resolveDbFor,
} from "./accounts";

const A = { uid: "uid-rehan", email: "rehanch0317@gmail.com" };
const B = { uid: "uid-second", email: "second@example.com" };

const trip = (id: string, extra: any = {}): any => ({ id, date: "2026-12-10", carId: "", fromName: "Chichawatni", toName: "Lahore", totalKm: 482, toll: 940, totalQuote: 21666, createdAt: "2026-12-10T08:00:00.000Z", updatedAt: "2026-12-10T08:00:00.000Z", ...extra });
const expense = (id: string, amount = 1000): any => ({ id, date: "2026-12-10", carId: "", carName: "", category: "oil", amount, allowable: true, note: "Oil", createdAt: "2026-12-10T09:00:00.000Z" });
const cloudIds = (uid: string, col: string) => [...cloud.keys()].filter((k) => k.startsWith(`users/${uid}/${col}/`)).map((k) => k.split("/").pop());

async function wipeAll() {
  for (const name of await Dexie.getDatabaseNames()) {
    const d = dbByName(name);
    await d.open();
    for (const t of d.tables) await t.clear();
  }
  setActiveDb(LEGACY_DB);
}

beforeEach(async () => {
  resetCloud();
  store.clear();
  await wipeAll();
});

describe("which database belongs to which account", () => {
  it("legacy data (no account tag) belongs to the FIRST account that signs in; a second account gets its own empty database", async () => {
    await db.trips.bulkPut([trip("t1"), trip("t2")]);
    expect(await resolveDbFor(A.uid)).toBe(LEGACY_DB);
    expect((await dbByName(LEGACY_DB).meta.get(OWNER_META))?.value).toBe(A.uid);
    expect(await resolveDbFor(B.uid)).toBe(accountDbName(B.uid));
    expect(await dbByName(accountDbName(B.uid)).trips.count()).toBe(0);
    // asking again never changes the owner
    expect(await resolveDbFor(B.uid)).toBe(accountDbName(B.uid));
    expect(await resolveDbFor(A.uid)).toBe(LEGACY_DB);
    expect(await dbByName(LEGACY_DB).trips.count()).toBe(2);
  });

  it("a phone that already synced with Rehan's account keeps that data for him even if another email signs in first after the update", async () => {
    await db.trips.put(trip("t1"));
    await db.meta.put({ id: "sync:uid", value: A.uid });
    expect(await legacyOwner()).toBe(A.uid);
    expect(await resolveDbFor(B.uid)).toBe(accountDbName(B.uid));
    expect(await resolveDbFor(A.uid)).toBe(LEGACY_DB);
  });

  it("signed out: the unclaimed legacy database before anyone signed in; the separate guest space after", async () => {
    expect(await resolveDbFor(null)).toBe(LEGACY_DB);
    await resolveDbFor(A.uid);
    expect(await resolveDbFor(null)).toBe(GUEST_DB);
  });

  it("schema is unchanged (v7) in every account database", async () => {
    expect(SCHEMA_VERSION).toBe(7);
    await enterAccount(A); await enterAccount(B);
    await db.trips.put(trip("b1"));
    expect(db.verno).toBe(7);
    expect(dbByName(LEGACY_DB).verno).toBe(7);
  });
});

describe("two accounts on one phone (real syncNow, mocked Firestore)", () => {
  it("switch back and forth: each account sees and syncs ONLY its own records", async () => {
    // Before the update: Rehan's records, untagged, on the phone.
    await db.trips.bulkPut([trip("rehan-1"), trip("rehan-2")]);
    await db.expenses.put(expense("rehan-e1"));
    expect(await enterAccount(A)).toBe(false); // legacy claimed, no switch
    await syncNow(A.uid);
    expect(cloudIds(A.uid, "trips").sort()).toEqual(["rehan-1", "rehan-2"]);

    // Second email: its own cloud already has one trip.
    cloud.set(`users/${B.uid}/trips/second-1`, { ...trip("second-1"), _syncUpdatedAt: "2026-12-11T00:00:00.000Z" });
    expect(await enterAccount(B)).toBe(true);
    expect(activeDbName()).toBe(accountDbName(B.uid));
    expect(await db.trips.count()).toBe(0); // starts empty locally
    expect(await activeDbOwnedBy(B.uid)).toBe(true);
    expect(await activeDbOwnedBy(A.uid)).toBe(false);
    await syncNow(B.uid);
    expect((await db.trips.toArray()).map((t) => t.id)).toEqual(["second-1"]); // its own cloud data downloads
    await db.expenses.put(expense("second-e1", 500));
    await syncNow(B.uid);
    expect(cloudIds(B.uid, "trips")).toEqual(["second-1"]);
    expect(cloudIds(B.uid, "expenses")).toEqual(["second-e1"]);
    // Rehan's records never reached the second account (and vice versa)
    expect(cloudIds(A.uid, "expenses")).toEqual(["rehan-e1"]);
    expect(cloudIds(A.uid, "trips").sort()).toEqual(["rehan-1", "rehan-2"]);

    // Back to Rehan: intact.
    expect(await enterAccount(A)).toBe(true);
    expect(activeDbName()).toBe(LEGACY_DB);
    expect((await db.trips.toArray()).map((t) => t.id).sort()).toEqual(["rehan-1", "rehan-2"]);
    expect((await db.expenses.toArray()).map((e) => e.id)).toEqual(["rehan-e1"]);
    await syncNow(A.uid);
    expect(cloudIds(A.uid, "trips").sort()).toEqual(["rehan-1", "rehan-2"]);
    expect(await db.expenses.get("second-e1")).toBeUndefined();
  });

  it("offline: switching accounts is purely local and each account's records still show (and changes wait for its own cloud)", async () => {
    await db.trips.put(trip("rehan-1"));
    await enterAccount(A);
    await syncNow(A.uid);
    await enterAccount(B);
    await syncNow(B.uid);
    net.offline = true;
    await enterAccount(A);
    expect((await db.trips.toArray()).map((t) => t.id)).toEqual(["rehan-1"]);
    await db.expenses.put(expense("offline-a"));
    await expect(syncNow(A.uid)).rejects.toThrow();
    await enterAccount(B);
    expect(await db.expenses.count()).toBe(0);
    await enterAccount(A);
    expect(await countUnsynced()).toBeGreaterThan(0);
    net.offline = false;
    await syncNow(A.uid);
    expect(cloudIds(A.uid, "expenses")).toEqual(["offline-a"]);
    expect(cloudIds(B.uid, "expenses")).toEqual([]);
  });

  it("app restart (offline too) opens the database used last time, before the login is known", async () => {
    await enterAccount(A);
    await db.trips.put(trip("rehan-1"));
    await enterAccount(B);
    await db.trips.put(trip("second-1"));
    expect(localStorage.getItem(ACTIVE_DB_KEY)).toBe(accountDbName(B.uid));
    await enterAccount(A);
    expect(localStorage.getItem(ACTIVE_DB_KEY)).toBe(LEGACY_DB);
    setActiveDb(GUEST_DB); // "fresh process": pretend something else was open
    expect(bootActiveDb()).toBe(LEGACY_DB);
    expect((await db.trips.toArray()).map((t) => t.id)).toEqual(["rehan-1"]);
    localStorage.setItem(ACTIVE_DB_KEY, "not-a-car-db");
    setActiveDb(GUEST_DB);
    expect(bootActiveDb()).toBe(GUEST_DB); // junk value ignored
  });

  it("delete in account A does not touch account B (even a row with the same id), tombstones stay per account", async () => {
    await enterAccount(A);
    await db.trips.put(trip("same-id"));
    await db.expenses.put(expense("a-e"));
    await syncNow(A.uid);
    await enterAccount(B);
    await db.trips.put(trip("same-id", { note: "B's own copy" })); // e.g. imported from a file
    await syncNow(B.uid);
    await enterAccount(A);
    await deleteTrip("same-id");
    await deleteExpense("a-e");
    await syncNow(A.uid);
    expect(cloudIds(A.uid, "trips")).toEqual([]);
    expect(cloud.has(`users/${A.uid}/deleted/trips__same-id`)).toBe(true);
    expect(cloud.has(`users/${B.uid}/deleted/trips__same-id`)).toBe(false);
    await enterAccount(B);
    expect(await db.meta.get("deleted:trips:same-id")).toBeUndefined();
    await syncNow(B.uid);
    expect(await db.trips.get("same-id")).toBeTruthy();
    expect(cloudIds(B.uid, "trips")).toEqual(["same-id"]);
    // B deleting later never resurrects A's deleted row
    await deleteTrip("same-id");
    await syncNow(B.uid);
    await enterAccount(A);
    await syncNow(A.uid);
    expect(await db.trips.get("same-id")).toBeUndefined();
  });

  it("undo stays inside its own account: an undo bundle restores into the database it was made in", async () => {
    await enterAccount(A);
    await db.trips.put(trip("a1"));
    const bundle = await deleteTrip("a1");
    await undoBundle(bundle);
    expect(await db.trips.get("a1")).toBeTruthy();
    await enterAccount(B);
    expect(await db.trips.get("a1")).toBeUndefined();
  });

  it("safety copies, last-sync time and unsynced counts are per account", async () => {
    await enterAccount(A);
    await db.trips.put(trip("a1"));
    await saveLocalSnapshot("A's copy");
    await syncNow(A.uid);
    const aLast = await getLastSyncAt();
    expect(aLast).toBeTruthy();
    await enterAccount(B);
    expect(await listLocalSnapshots()).toEqual([]);
    expect(await getLastSyncAt()).toBeNull();
    await enterAccount(A);
    expect((await listLocalSnapshots()).map((s) => s.reason)).toEqual(["A's copy"]);
    expect(await getLastSyncAt()).toBe(aLast);
  });

  it("a sync already running when the account switches finishes on ITS database, never the new one", async () => {
    await enterAccount(A);
    await db.trips.bulkPut([trip("a1"), trip("a2")]);
    cloud.set(`users/${A.uid}/expenses/a-cloud`, { ...expense("a-cloud"), _syncUpdatedAt: "2026-12-11T00:00:00.000Z" });
    const running = syncNow(A.uid);
    await enterAccount(B); // switch mid-sync
    await db.expenses.put(expense("b-local"));
    await running;
    expect(await db.expenses.get("a-cloud")).toBeUndefined(); // not downloaded into B
    expect((await db.expenses.toArray()).map((e) => e.id)).toEqual(["b-local"]);
    expect(cloudIds(A.uid, "expenses")).toEqual(["a-cloud"]); // B's row never uploaded to A
    expect((await dbByName(LEGACY_DB).expenses.get("a-cloud"))?.id).toBe("a-cloud");
  });

  it("restoring a backup file never re-tags this account's database with the file's owner", async () => {
    await enterAccount(A);
    await db.trips.put(trip("a1"));
    const file = await buildBackup();
    await enterAccount(B);
    await applyBackup(file, "merge");
    expect((await db.meta.get(OWNER_META))?.value).toBe(B.uid);
    expect(await activeDbOwnedBy(B.uid)).toBe(true);
  });
});

describe("log out / signed-out use", () => {
  it("log out never deletes local data; logging back in shows it", async () => {
    await db.trips.put(trip("rehan-1"));
    await enterAccount(A);
    await enterAccount(null); // log out
    expect(activeDbName()).toBe(GUEST_DB);
    expect(await db.trips.count()).toBe(0); // hidden, not deleted
    expect(await dbByName(LEGACY_DB).trips.count()).toBe(1);
    await enterAccount(A);
    expect((await db.trips.toArray()).map((t) => t.id)).toEqual(["rehan-1"]);
  });

  it("records added while signed out are only added to an account when the owner says so", async () => {
    await enterAccount(A);
    await db.trips.put(trip("rehan-1"));
    await syncNow(A.uid);
    await enterAccount(null);
    await db.expenses.put(expense("guest-e1", 300));
    await db.trips.put(trip("guest-t1"));
    // Signing in with B: asked, B says keep separate → nothing moves
    await enterAccount(B);
    expect(await guestOfferFor(B.uid)).toBe(2);
    declineGuest(B.uid, 2);
    expect(await guestOfferFor(B.uid)).toBe(0);
    expect(await db.expenses.count()).toBe(0);
    await syncNow(B.uid);
    expect(cloudIds(B.uid, "expenses")).toEqual([]);
    // Signing in with A: asked, A says add
    await enterAccount(A);
    expect(await guestOfferFor(A.uid)).toBe(2);
    let snap = 0;
    expect(await attachGuestTo(db, async () => { snap++; await saveLocalSnapshot("Before adding signed-out records"); })).toBe(2);
    expect(snap).toBe(1);
    expect((await db.trips.toArray()).map((t) => t.id).sort()).toEqual(["guest-t1", "rehan-1"]);
    expect(await guestRecordCount()).toBe(0);
    await syncNow(A.uid);
    expect(cloudIds(A.uid, "expenses")).toEqual(["guest-e1"]);
    expect(cloudIds(B.uid, "expenses")).toEqual([]);
  });

  it("a guest row whose id this account deleted earlier survives the next sync after being added", async () => {
    await enterAccount(A);
    await db.expenses.put(expense("x1"));
    await syncNow(A.uid);
    await deleteExpense("x1");
    await syncNow(A.uid);
    await enterAccount(null);
    await db.expenses.put({ ...expense("x1", 777), createdAt: "2026-12-13T09:00:00.000Z" });
    await enterAccount(A);
    await attachGuestTo(db);
    await syncNow(A.uid);
    expect((await db.expenses.get("x1"))?.amount).toBe(777);
  });

  it("re-mount signal fires on every database change and the known-accounts list remembers both emails", async () => {
    const seen: string[] = [];
    const off = onActiveDbChange((n) => seen.push(n));
    await enterAccount(A);
    await enterAccount(B);
    await enterAccount(null);
    await enterAccount(A);
    off();
    expect(seen).toEqual([accountDbName(B.uid), GUEST_DB, LEGACY_DB]);
    expect(knownAccounts().map((a) => a.email)).toEqual([A.email, B.email]);
  });
});
