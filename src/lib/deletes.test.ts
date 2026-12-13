import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cloud, fakeFirestoreModule, net, resetCloud } from "./testutil/fakeFirestore";

vi.mock("firebase/firestore", () => fakeFirestoreModule);
vi.mock("./firebaseApp", () => ({ firebaseApp: () => ({}), FIREBASE_PROJECT_ID: "test" }));

import { db } from "./db";
import { syncNow, applyGuarded, planTable, hashRow, SYNC_TABLES, countUnsynced } from "./sync";
import { deleteTrip, deleteExpense, deleteSettlement, deleteCustomPlace, resetRouteOverride, putWithUndo, putSynced, undoBundle, UNDO_WINDOW_MS } from "./deletes";
import { applyBackup, buildBackup, deletedRowsInBackup, listLocalSnapshots, restoreLocalSnapshot, saveLocalSnapshot, SNAPSHOT_KEEP } from "./backup";
import { isEffectivelyDeleted, mergeTombs, laterThan, needsUpload, recordDelete } from "./tombstones";

/** Deletes must stick (2026-12-13). Two phones are simulated on the one
 *  Dexie database by saving/loading each phone's full local copy; the
 *  cloud is an in-memory Firestore stand-in. Every scenario Rehan listed
 *  runs end to end through the real syncNow(). */

const UID = "owner-uid";
type Dump = Record<string, any[]>;

async function dumpDevice(): Promise<Dump> {
  const out: Dump = {};
  for (const t of db.tables) out[t.name] = await t.toArray();
  return out;
}
async function loadDevice(d: Dump | null) {
  for (const t of db.tables) await t.clear();
  if (!d) return;
  for (const t of db.tables) if (d[t.name]?.length) await t.bulkPut(d[t.name]);
}
const trip = (id: string, extra: any = {}): any => ({ id, date: "2026-12-10", carId: "", fromName: "Chichawatni", toName: "Lahore", totalKm: 482, toll: 940, totalQuote: 21666, createdAt: "2026-12-10T08:00:00.000Z", updatedAt: "2026-12-10T08:00:00.000Z", ...extra });
const expense = (id: string, amount = 1000): any => ({ id, date: "2026-12-10", carId: "", carName: "", category: "oil", amount, allowable: true, note: "Oil", createdAt: "2026-12-10T09:00:00.000Z" });
const cloudHas = (col: string, id: string) => cloud.has(`users/${UID}/${col}/${id}`);

beforeEach(async () => {
  resetCloud();
  await loadDevice(null);
});

describe("tombstone records (pure)", () => {
  it("a restore newer than the delete un-deletes; a newer delete wins again", () => {
    expect(isEffectivelyDeleted({ collection: "trips", rowId: "t1", deletedAt: "2026-12-13T10:00:00.000Z" })).toBe(true);
    expect(isEffectivelyDeleted({ collection: "trips", rowId: "t1", deletedAt: "2026-12-13T10:00:00.000Z", restoredAt: "2026-12-13T10:00:05.000Z" })).toBe(false);
    expect(isEffectivelyDeleted({ collection: "trips", rowId: "t1", deletedAt: "2026-12-13T10:01:00.000Z", restoredAt: "2026-12-13T10:00:05.000Z" })).toBe(true);
  });
  it("merge takes the later delete and the later restore from each side", () => {
    const m = mergeTombs(
      [{ collection: "trips", rowId: "t1", deletedAt: "2026-12-13T10:00:00.000Z" }],
      [{ collection: "trips", rowId: "t1", deletedAt: "2026-12-13T09:00:00.000Z", restoredAt: "2026-12-13T10:00:05.000Z" }],
    );
    const t = m.get("trips__t1")!;
    expect(t.deletedAt).toBe("2026-12-13T10:00:00.000Z");
    expect(t.restoredAt).toBe("2026-12-13T10:00:05.000Z");
    expect(isEffectivelyDeleted(t)).toBe(false);
  });
  it("needsUpload only when the cloud copy lacks a newer delete/restore", () => {
    const t = { collection: "trips", rowId: "t1", deletedAt: "a", restoredAt: "b" };
    expect(needsUpload(t, undefined)).toBe(true);
    expect(needsUpload(t, { ...t })).toBe(false);
    expect(needsUpload({ ...t, restoredAt: "c" }, t)).toBe(true);
  });
  it("laterThan is strictly later even on a clock tie", () => {
    const now = new Date("2026-12-13T10:00:00.000Z");
    expect(laterThan("2026-12-13T10:00:00.000Z", now) > "2026-12-13T10:00:00.000Z").toBe(true);
    expect(laterThan(undefined, now)).toBe("2026-12-13T10:00:00.000Z");
  });
  it("undo window is ~15 s (between 10 and 20)", () => {
    expect(UNDO_WINDOW_MS).toBeGreaterThanOrEqual(10_000);
    expect(UNDO_WINDOW_MS).toBeLessThanOrEqual(20_000);
  });
});

describe("deletes stick across sync (end to end, mocked Firestore)", () => {
  it("delete OFFLINE, then go online: the delete reaches the cloud and the row never comes back", async () => {
    await db.trips.put(trip("t1"));
    await syncNow(UID);
    expect(cloudHas("trips", "t1")).toBe(true);
    await deleteTrip("t1");
    net.offline = true;
    await expect(syncNow(UID)).rejects.toThrow();
    expect(await db.trips.get("t1")).toBeUndefined();
    net.offline = false;
    await syncNow(UID);
    expect(cloudHas("trips", "t1")).toBe(false);
    expect(cloud.get(`users/${UID}/deleted/trips__t1`)).toBeTruthy();
    await syncNow(UID);
    expect(await db.trips.get("t1")).toBeUndefined();
  });

  it("delete on phone A while phone B still has the row: B syncs later and the row goes from B too", async () => {
    await db.trips.put(trip("t1"));
    await db.expenses.put(expense("e1"));
    await syncNow(UID);
    const phoneB = await dumpDevice(); // B synced the same rows
    await deleteTrip("t1");
    await deleteExpense("e1");
    await syncNow(UID);
    await loadDevice(phoneB);
    expect(await db.trips.get("t1")).toBeTruthy();
    await syncNow(UID);
    expect(await db.trips.get("t1")).toBeUndefined();
    expect(await db.expenses.get("e1")).toBeUndefined();
    expect(cloudHas("trips", "t1")).toBe(false);
  });

  it("phone B that never synced before (offline for days) cannot re-upload a row A deleted", async () => {
    await db.trips.put(trip("t1"));
    const phoneB = await dumpDevice(); // B has t1 locally, never synced
    await syncNow(UID);
    await deleteTrip("t1");
    await syncNow(UID);
    await loadDevice(phoneB);
    await syncNow(UID);
    expect(await db.trips.get("t1")).toBeUndefined();
    expect(cloudHas("trips", "t1")).toBe(false);
  });

  it("delete, then app reload / service-worker update (DB closed and reopened): still deleted", async () => {
    await db.trips.put(trip("t1"));
    await syncNow(UID);
    const phoneB = await dumpDevice();
    await deleteTrip("t1");
    db.close();
    await db.open();
    await syncNow(UID);
    expect(await db.trips.get("t1")).toBeUndefined();
    // and B, holding the old row, loses it on its next sync
    await loadDevice(phoneB);
    await syncNow(UID);
    expect(await db.trips.get("t1")).toBeUndefined();
  });

  it("delete, then import an OLDER backup file: the deleted row is NOT brought back (merge and replace)", async () => {
    await db.trips.put(trip("t1"));
    await db.trips.put(trip("t2"));
    const old = await buildBackup();
    await deleteTrip("t1");
    expect((await deletedRowsInBackup(old)).map((r) => r.id)).toEqual(["t1"]);
    const r1 = await applyBackup(old, "merge");
    expect(r1.skippedDeleted).toBe(1);
    expect(await db.trips.get("t1")).toBeUndefined();
    const r2 = await applyBackup(old, "replace");
    expect(r2.skippedDeleted).toBe(1);
    expect(await db.trips.get("t1")).toBeUndefined();
    expect(await db.trips.get("t2")).toBeTruthy();
  });

  it("replace-restore no longer wipes UNSYNCED tombstones (old bug: the cloud copy came back)", async () => {
    await db.trips.put(trip("t1"));
    await syncNow(UID);
    const old = await buildBackup(); // taken while t1 existed, before the delete
    await deleteTrip("t1"); // not synced yet
    await applyBackup(old, "replace");
    await syncNow(UID);
    expect(await db.trips.get("t1")).toBeUndefined();
    expect(cloudHas("trips", "t1")).toBe(false);
  });

  it("explicit restore of deleted rows (includeDeleted) brings them back and syncs them back", async () => {
    await db.trips.put(trip("t1"));
    await syncNow(UID);
    const old = await buildBackup();
    await deleteTrip("t1");
    await syncNow(UID);
    const phoneB = await dumpDevice();
    await applyBackup(old, "merge", { includeDeleted: true });
    expect(await db.trips.get("t1")).toBeTruthy();
    await syncNow(UID);
    expect(cloudHas("trips", "t1")).toBe(true);
    await loadDevice(phoneB);
    await syncNow(UID);
    expect(await db.trips.get("t1")).toBeTruthy();
  });

  it("delete, then log out and log in again (local data and tombstones kept): still deleted", async () => {
    await db.trips.put(trip("t1"));
    await syncNow(UID);
    await deleteTrip("t1"); // made while "logged out": no sync
    // logout never touches Dexie; log back in = next sync with the same uid
    await syncNow(UID);
    expect(cloudHas("trips", "t1")).toBe(false);
    // a brand-new phone logging in never receives it
    await loadDevice(null);
    await syncNow(UID);
    expect(await db.trips.get("t1")).toBeUndefined();
  });

  it("UNDO before any sync: the row is back, nothing is deleted anywhere", async () => {
    await db.trips.put(trip("t1"));
    await syncNow(UID);
    const phoneB = await dumpDevice();
    const b = await deleteTrip("t1");
    await undoBundle(b);
    await syncNow(UID);
    expect(await db.trips.get("t1")).toEqual(trip("t1"));
    expect(cloudHas("trips", "t1")).toBe(true);
    await loadDevice(phoneB);
    await syncNow(UID);
    expect(await db.trips.get("t1")).toBeTruthy();
  });

  it("UNDO after the delete already synced: the row comes back on this phone, in the cloud and on phone B", async () => {
    await db.trips.put(trip("t1"));
    await syncNow(UID);
    const b = await deleteTrip("t1");
    await syncNow(UID);
    expect(cloudHas("trips", "t1")).toBe(false);
    const phoneB = await dumpDevice(); // B already got the delete... simulate B synced:
    await undoBundle(b);
    await syncNow(UID);
    expect(cloudHas("trips", "t1")).toBe(true);
    expect(cloud.get(`users/${UID}/deleted/trips__t1`).restoredAt).toBeTruthy();
    const phoneA = await dumpDevice();
    await loadDevice(phoneB); // B: row gone, local tombstone says deleted
    expect(await db.trips.get("t1")).toBeUndefined();
    await syncNow(UID);
    expect(await db.trips.get("t1")).toBeTruthy();
    // and deleting it AGAIN later wins again everywhere
    await deleteTrip("t1");
    await syncNow(UID);
    await loadDevice(phoneA);
    await syncNow(UID);
    expect(await db.trips.get("t1")).toBeUndefined();
  });

  it("several quick deletes are each undoable on their own", async () => {
    await db.expenses.bulkPut([expense("e1"), expense("e2"), expense("e3")]);
    const b1 = await deleteExpense("e1");
    await deleteExpense("e2");
    const b3 = await deleteExpense("e3");
    await undoBundle(b3);
    await undoBundle(b1);
    await syncNow(UID);
    expect((await db.expenses.toArray()).map((e) => e.id).sort()).toEqual(["e1", "e3"]);
    expect(cloudHas("expenses", "e2")).toBe(false);
  });

  it("trip delete takes its photos + synced photo copies; undo puts all of them back", async () => {
    await db.trips.put(trip("t1"));
    await db.tripPhotoSync.put({ id: "p1", tripId: "t1", name: "deal.jpg", addedAt: "2026-12-10T08:00:00.000Z", dataUrl: "data:image/jpeg;base64,AA", updatedAt: "2026-12-10T08:00:00.000Z" });
    await (db.tripAttachments as any).put({ id: "p1", tripId: "t1", name: "deal.jpg", addedAt: "2026-12-10T08:00:00.000Z", data: "blob-stand-in" });
    await syncNow(UID);
    const b = await deleteTrip("t1");
    expect(await db.tripPhotoSync.count()).toBe(0);
    expect(await db.tripAttachments.count()).toBe(0);
    await syncNow(UID);
    expect(cloudHas("tripPhotos", "p1")).toBe(false);
    await undoBundle(b);
    expect(await db.tripAttachments.count()).toBe(1);
    await syncNow(UID);
    expect(cloudHas("tripPhotos", "p1")).toBe(true);
    expect(cloudHas("trips", "t1")).toBe(true);
  });

  it("FIX: a deleted settlement's edit history no longer comes back from the cloud", async () => {
    await db.settlements.put({ id: "s1", startDate: "2026-12-01", endDate: "2026-12-07", createdAt: "2026-12-08T08:00:00.000Z", updatedAt: "2026-12-08T08:00:00.000Z" } as any);
    await db.settlementEdits.put({ id: "se1", settlementId: "s1", at: "2026-12-08T09:00:00.000Z" } as any);
    await syncNow(UID);
    await deleteSettlement("s1");
    await syncNow(UID);
    expect(await db.settlementEdits.get("se1")).toBeUndefined();
    expect(cloudHas("settlementEdits", "se1")).toBe(false);
    expect(cloudHas("settlements", "s1")).toBe(false);
  });

  it("FIX: reset a km override, later type a new km for the SAME route: the new km survives sync", async () => {
    const ov = (km: number, at: string) => ({ routeId: "chichawatni--lahore", fromId: "chichawatni", fromName: "Chichawatni", toId: "lahore", toName: "Lahore", km, source: "User override", deleted: false, updatedAt: at });
    await db.routeOverrides.put(ov(250, "2026-12-10T08:00:00.000Z"));
    await syncNow(UID);
    await resetRouteOverride("chichawatni--lahore");
    await syncNow(UID);
    await putSynced("routeOverrides", ov(245, new Date().toISOString()));
    await syncNow(UID);
    expect((await db.routeOverrides.get("chichawatni--lahore"))?.km).toBe(245);
    expect(cloudHas("routeOverrides", "chichawatni--lahore")).toBe(true);
  });

  it("the old way (plain put after a tombstone) WOULD lose the new override — proves the fix matters", async () => {
    const row = { routeId: "a--b", fromId: "a", fromName: "A", toId: "b", toName: "B", km: 10, source: "x", deleted: false, updatedAt: new Date().toISOString() };
    await recordDelete("routeOverrides", "a--b");
    await db.routeOverrides.put(row);
    await syncNow(UID);
    expect(await db.routeOverrides.get("a--b")).toBeUndefined();
  });

  it("custom place delete takes its manual routes and aliases; undo brings all back and they sync", async () => {
    await db.placesCustom.put({ id: "c1", name: "Chak 43", aliases: [], category: "custom", createdAt: "2026-12-10T08:00:00.000Z" } as any);
    await db.routeOverrides.put({ routeId: "chichawatni--c1", fromId: "chichawatni", fromName: "Chichawatni", toId: "c1", toName: "Chak 43", km: 12, source: "Manual", deleted: false, updatedAt: "2026-12-10T08:00:00.000Z" } as any);
    await db.placeAliases.put({ id: "a1", placeId: "c1", alias: "43", createdAt: "2026-12-10T08:00:00.000Z" } as any);
    await syncNow(UID);
    const b = await deleteCustomPlace("c1");
    await syncNow(UID);
    expect(cloudHas("placesCustom", "c1")).toBe(false);
    expect(cloudHas("routeOverrides", "chichawatni--c1")).toBe(false);
    expect(cloudHas("placeAliases", "a1")).toBe(false);
    await undoBundle(b);
    await syncNow(UID);
    expect(cloudHas("placesCustom", "c1")).toBe(true);
    expect(cloudHas("routeOverrides", "chichawatni--c1")).toBe(true);
    expect(cloudHas("placeAliases", "a1")).toBe(true);
  });

  it("hide a seed route (soft delete) with undo: undo removes the new override everywhere; hiding again works", async () => {
    const hidden = { routeId: "x--y", fromId: "x", fromName: "X", toId: "y", toName: "Y", km: 50, source: "Hidden", deleted: true, updatedAt: new Date().toISOString() };
    const b = await putWithUndo("routeOverrides", hidden, "Route hidden");
    await syncNow(UID);
    expect(cloudHas("routeOverrides", "x--y")).toBe(true);
    await undoBundle(b);
    await syncNow(UID);
    expect(cloudHas("routeOverrides", "x--y")).toBe(false);
    expect(await db.routeOverrides.get("x--y")).toBeUndefined();
    await putWithUndo("routeOverrides", { ...hidden, updatedAt: new Date().toISOString() }, "Route hidden");
    await syncNow(UID);
    expect((await db.routeOverrides.get("x--y"))?.deleted).toBe(true);
    expect(cloudHas("routeOverrides", "x--y")).toBe(true);
  });

  it("taught answers: a tombstoned answer is removed on both sides and never re-copied", async () => {
    await db.taughtAnswers.put({ id: "ta1", question: "q", answer: "a", createdAt: "2026-12-10T08:00:00.000Z", updatedAt: "2026-12-10T08:00:00.000Z" });
    await syncNow(UID);
    const phoneB = await dumpDevice();
    await db.taughtAnswers.delete("ta1");
    await recordDelete("taughtAnswers", "ta1");
    await syncNow(UID);
    await loadDevice(phoneB);
    await syncNow(UID);
    expect(await db.taughtAnswers.get("ta1")).toBeUndefined();
  });
});

describe("sync safety (2026-12-13)", () => {
  it("an edit made WHILE a sync is downloading is kept, not overwritten", async () => {
    const t = SYNC_TABLES.find((x) => x.table === "expenses")!;
    const before = expense("e1", 1000);
    await db.expenses.put(before);
    const stored = { "expenses:e1": { h: hashRow(before), s: "s0" } };
    const remote = [{ id: "e1", stamp: "s1", data: expense("e1", 2000) }];
    const plan = planTable([before], remote, stored, "id", "expenses");
    expect(plan.download.map((d) => d.id)).toEqual(["e1"]);
    const localHash = new Map([["e1", hashRow(before)]]);
    await db.expenses.put(expense("e1", 1500)); // owner edits mid-sync
    const res = await applyGuarded(t, plan, localHash, stored);
    expect(res.skipped).toEqual(["e1"]);
    expect((await db.expenses.get("e1"))?.amount).toBe(1500);
    expect(plan.newState["expenses:e1"]).toEqual(stored["expenses:e1"]); // next sync sees "changed here"
  });

  it("a different account signing in on this phone ignores the old account's merge state", async () => {
    await db.expenses.put(expense("e1", 1000));
    await syncNow("account-A");
    // account B's cloud already has e1 with other content and an OLDER stamp
    cloud.set("users/account-B/expenses/e1", { ...expense("e1", 3000), _syncUpdatedAt: "2026-12-01T00:00:00.000Z" });
    await syncNow("account-B");
    // With A's stale state the phone's row looked "unchanged" and B's older
    // copy silently replaced it. With a fresh state the newer copy (this
    // phone's) is kept.
    expect((await db.expenses.get("e1"))?.amount).toBe(1000);
    expect(cloud.get("users/account-B/expenses/e1").amount).toBe(1000);
  });

  it("countUnsynced: 0 right after a sync, counts edits and deletes made after it", async () => {
    await db.expenses.bulkPut([expense("e1"), expense("e2")]);
    await syncNow(UID);
    expect(await countUnsynced()).toBe(0);
    await db.expenses.put(expense("e1", 5000));
    await deleteExpense("e2");
    expect(await countUnsynced()).toBe(2);
  });

  it("local safety snapshots: kept newest-first, capped, never inside a backup file, and restorable", async () => {
    await db.trips.put(trip("t1"));
    for (let i = 0; i < SNAPSHOT_KEEP + 2; i++) { await saveLocalSnapshot(`snap ${i}`); await new Promise((r) => setTimeout(r, 3)); }
    const snaps = await listLocalSnapshots();
    expect(snaps.length).toBe(SNAPSHOT_KEEP);
    expect(snaps[0].reason).toBe(`snap ${SNAPSHOT_KEEP + 1}`);
    const b = await buildBackup();
    expect((b.tables.meta as any[]).some((m) => String(m.id).startsWith("snapshot:"))).toBe(false);
    await db.trips.clear();
    expect(await restoreLocalSnapshot(snaps[0].id)).toBe(true);
    expect(await db.trips.get("t1")).toBeTruthy();
  });

  it("a restore keeps this phone's sync state (sync:uid/state) instead of the file's", async () => {
    await db.trips.put(trip("t1"));
    await syncNow(UID);
    const b = await buildBackup();
    (b.tables.meta as any[]).push({ id: "sync:uid", value: "someone-else" });
    await applyBackup(b, "replace");
    expect((await db.meta.get("sync:uid"))?.value).toBe(UID);
  });
});
