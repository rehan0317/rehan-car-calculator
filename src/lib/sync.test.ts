import { describe, expect, it } from "vitest";
import {
  authErrorMessage,
  cleanRow,
  hashRow,
  planTable,
  rowStamp,
  SYNC_TABLES,
  MAX_PHOTO_SYNC_CHARS,
  type RemoteDoc,
  type SyncState,
} from "./sync";

function expense(id: string, amount: number, note = "Oil"): any {
  return { id, date: "2026-11-23", carId: "", carName: "", category: "oil", amount, allowable: true, note, createdAt: "2026-11-23T10:00:00.000Z" };
}

function remoteDoc(row: any, stamp: string): RemoteDoc {
  return { id: String(row.id), stamp, data: row };
}

describe("sync merge plan (2026-11-23)", () => {
  it("settings row is a synced table (2026-12-03) — driving mode follows the other device", () => {
    expect(SYNC_TABLES.map((t) => t.table)).toContain("settings");
  });

  it("only-local rows upload; only-remote rows download", () => {
    const local = [expense("e1", 1000)];
    const remote = [remoteDoc(expense("e2", 500), "2026-11-23T11:00:00.000Z")];
    const plan = planTable(local, remote, {}, "id", "expenses");
    expect(plan.upload.map((r: any) => r.id)).toEqual(["e1"]);
    expect(plan.download.map((d) => d.id)).toEqual(["e2"]);
  });

  it("identical rows on both sides do nothing", () => {
    const row = expense("e1", 1000);
    const stored: SyncState = { "expenses:e1": { h: hashRow(row), s: "2026-11-23T10:00:00.000Z" } };
    const plan = planTable([row], [remoteDoc(row, "2026-11-23T10:00:00.000Z")], stored, "id", "expenses");
    expect(plan.upload).toEqual([]);
    expect(plan.download).toEqual([]);
  });

  it("local-only change uploads (edit keeps createdAt, hash catches it)", () => {
    const before = expense("e1", 1000);
    const after = expense("e1", 1500); // same createdAt, different amount
    const stored: SyncState = { "expenses:e1": { h: hashRow(before), s: "2026-11-23T10:00:00.000Z" } };
    const plan = planTable([after], [remoteDoc(before, "2026-11-23T10:00:00.000Z")], stored, "id", "expenses");
    expect(plan.upload.map((r: any) => r.id)).toEqual(["e1"]);
    expect(plan.download).toEqual([]);
  });

  it("remote-only change downloads", () => {
    const before = expense("e1", 1000);
    const after = expense("e1", 1500);
    const stored: SyncState = { "expenses:e1": { h: hashRow(before), s: "2026-11-23T10:00:00.000Z" } };
    const plan = planTable([before], [remoteDoc(after, "2026-11-23T12:00:00.000Z")], stored, "id", "expenses");
    expect(plan.upload).toEqual([]);
    expect(plan.download.map((d) => d.id)).toEqual(["e1"]);
  });

  it("changed on both sides: the NEWER copy wins (sync fix 2026-11-24)", () => {
    const before = expense("e1", 1000);
    const stored: SyncState = { "expenses:e1": { h: hashRow(before), s: "2026-11-23T10:00:00.000Z" } };
    // Remote edited later (12:00) than local (10:00) -> download.
    const localEdit = expense("e1", 1500);
    const remoteEdit = expense("e1", 2000);
    const planRemote = planTable([localEdit], [remoteDoc(remoteEdit, "2026-11-23T12:00:00.000Z")], stored, "id", "expenses");
    expect(planRemote.upload).toEqual([]);
    expect(planRemote.download.map((d) => d.id)).toEqual(["e1"]);
    // Local edited later (13:00, via updatedAt) than remote (12:00) -> upload.
    const localNewer = { ...expense("e1", 1500), updatedAt: "2026-11-23T13:00:00.000Z" };
    const planLocal = planTable([localNewer], [remoteDoc(remoteEdit, "2026-11-23T12:00:00.000Z")], stored, "id", "expenses");
    expect(planLocal.upload.map((r: any) => r.id)).toEqual(["e1"]);
    expect(planLocal.download).toEqual([]);
    // Tie (same stamp) -> local wins.
    const localTie = { ...expense("e1", 1500), updatedAt: "2026-11-23T12:00:00.000Z" };
    const planTie = planTable([localTie], [remoteDoc(remoteEdit, "2026-11-23T12:00:00.000Z")], stored, "id", "expenses");
    expect(planTie.upload.map((r: any) => r.id)).toEqual(["e1"]);
    expect(planTie.download).toEqual([]);
  });

  it("first sync with no stored state: rows on both sides resolve to local (upload)", () => {
    const local = expense("e1", 1500);
    const remote = expense("e1", 1000);
    const plan = planTable([local], [remoteDoc(remote, "2026-11-23T10:00:00.000Z")], {}, "id", "expenses");
    expect(plan.upload.map((r: any) => r.id)).toEqual(["e1"]);
    expect(plan.download).toEqual([]);
  });

  it("tombstoned rows are deleted on both sides, never re-copied", () => {
    const tomb = new Set(["e1"]);
    // Deleted here: remote copy exists, local gone -> delete the remote copy, do NOT download it.
    const planRemote = planTable([], [remoteDoc(expense("e1", 1000), "2026-11-23T10:00:00.000Z")], {}, "id", "expenses", tomb);
    expect(planRemote.download).toEqual([]);
    expect(planRemote.deleteRemote).toEqual(["e1"]);
    expect(planRemote.deleteLocal).toEqual([]);
    // Deleted on the other device: local copy exists, remote gone -> delete it locally, do NOT upload it.
    const planLocal = planTable([expense("e1", 1000)], [], {}, "id", "expenses", tomb);
    expect(planLocal.upload).toEqual([]);
    expect(planLocal.deleteLocal).toEqual(["e1"]);
    expect(planLocal.deleteRemote).toEqual([]);
    // Both sides still have it -> delete on both sides.
    const planBoth = planTable([expense("e1", 1000)], [remoteDoc(expense("e1", 1000), "2026-11-23T10:00:00.000Z")], {}, "id", "expenses", tomb);
    expect(planBoth.upload).toEqual([]);
    expect(planBoth.download).toEqual([]);
    expect(planBoth.deleteLocal).toEqual(["e1"]);
    expect(planBoth.deleteRemote).toEqual(["e1"]);
    // A different id is untouched by the tombstone.
    const planOther = planTable([expense("e2", 500)], [], {}, "id", "expenses", tomb);
    expect(planOther.upload.map((r: any) => r.id)).toEqual(["e2"]);
    expect(planOther.deleteLocal).toEqual([]);
  });

  it("routeOverrides key on routeId, not id", () => {
    const row = { routeId: "chichawatni--lahore", fromId: "chichawatni", toId: "lahore", km: 241, deleted: false, updatedAt: "2026-11-23T10:00:00.000Z" };
    const plan = planTable([row], [], {}, "routeId", "routeOverrides");
    expect(plan.upload).toHaveLength(1);
    expect(plan.newState["routeOverrides:chichawatni--lahore"].h).toBe(hashRow(row));
  });

  it("tripPhotos sync like any other table (photo sync 2026-11-25)", () => {
    // Wiring: the tripPhotoSync table is registered under "tripPhotos".
    expect(SYNC_TABLES.find((t) => t.collection === "tripPhotos")?.table).toBe("tripPhotoSync");
    // The 1 MB doc limit leaves headroom for the row's other fields.
    expect(MAX_PHOTO_SYNC_CHARS).toBeLessThan(1_000_000);
    const photo = (id: string) => ({ id, tripId: "t1", name: "deal.jpg", addedAt: "2026-11-25T09:00:00.000Z", dataUrl: "data:image/jpeg;base64,/9j/", updatedAt: "2026-11-25T09:00:00.000Z" });
    const plan = planTable([photo("p1")], [remoteDoc(photo("p2"), "2026-11-25T09:00:00.000Z")], {}, "id", "tripPhotos");
    expect(plan.upload.map((r: any) => r.id)).toEqual(["p1"]);
    expect(plan.download.map((d) => d.id)).toEqual(["p2"]);
    // A tombstoned photo deletes on both sides, never re-copies.
    const tomb = new Set(["p1"]);
    const planBoth = planTable([photo("p1")], [remoteDoc(photo("p1"), "2026-11-25T09:00:00.000Z")], {}, "id", "tripPhotos", tomb);
    expect(planBoth.upload).toEqual([]);
    expect(planBoth.download).toEqual([]);
    expect(planBoth.deleteLocal).toEqual(["p1"]);
    expect(planBoth.deleteRemote).toEqual(["p1"]);
  });

  it("cleanRow strips undefined (Firestore rejects it)", () => {
    expect(cleanRow({ a: 1, b: undefined, c: { d: undefined, e: 2 } })).toEqual({ a: 1, c: { e: 2 } });
  });

  it("manual booking amount round-trips on the trip row (2026-12-12)", () => {
    const trip = { id: "t1", totalQuote: 11038, customerRent: 10938, estimatedSaving: 3369, manualAmount: 11038 };
    expect(cleanRow(trip)).toEqual(trip);
    // And the merge plan uploads it as part of the row, unchanged.
    const plan = planTable([trip], [], {}, "id", "trips");
    expect(plan.upload).toEqual([trip]);
  });

  it("manual-trip detailing row round-trips whole (2026-12-12)", () => {
    // A Trips-form save with agreed total + toll + extra cost: every
    // detailing field must survive the Firestore cleanRow round-trip.
    const trip = {
      id: "t2", date: "2026-12-12", fromName: "Chichawatni", toName: "Lahore",
      totalKm: 482, avgKmpl: 12, petrolPricePerLitre: 350, ratePerKm: 43,
      toll: 940, other: 500, extraCost: 500, tollIncluded: true, tollPlazas: [],
      fuelCost: 14058, customerRent: 20060, totalQuote: 21000,
      estimatedSaving: 5502, manualAmount: 21000,
    };
    expect(cleanRow(trip)).toEqual(trip);
    const plan = planTable([trip], [], {}, "id", "trips");
    expect(plan.upload).toEqual([trip]);
  });

  it("taughtAnswers sync like any other table (teach mode 2026-11-27)", () => {
    // Wiring: the taughtAnswers table is registered under "taughtAnswers".
    expect(SYNC_TABLES.find((t) => t.collection === "taughtAnswers")?.table).toBe("taughtAnswers");
    const row = (id: string, answer: string) => ({ id, question: "train kr skta ho khud ko", answer, createdAt: "2026-11-27T10:00:00.000Z", updatedAt: "2026-11-27T10:00:00.000Z" });
    const plan = planTable([row("ta1", "Nahi")], [remoteDoc(row("ta2", "Nahi"), "2026-11-27T10:00:00.000Z")], {}, "id", "taughtAnswers");
    expect(plan.upload.map((r: any) => r.id)).toEqual(["ta1"]);
    expect(plan.download.map((d) => d.id)).toEqual(["ta2"]);
    // A tombstoned taught answer deletes on both sides, never re-copies.
    const tomb = new Set(["ta1"]);
    const planBoth = planTable([row("ta1", "Nahi")], [remoteDoc(row("ta1", "Nahi"), "2026-11-27T10:00:00.000Z")], {}, "id", "taughtAnswers", tomb);
    expect(planBoth.upload).toEqual([]);
    expect(planBoth.download).toEqual([]);
    expect(planBoth.deleteLocal).toEqual(["ta1"]);
    expect(planBoth.deleteRemote).toEqual(["ta1"]);
  });

  it("rowStamp prefers updatedAt, then createdAt, then at", () => {
    expect(rowStamp({ updatedAt: "u", createdAt: "c", at: "a" })).toBe("u");
    expect(rowStamp({ createdAt: "c", at: "a" })).toBe("c");
    expect(rowStamp({ at: "a" })).toBe("a");
    expect(rowStamp({})).toBe("");
  });

  it("auth errors map to plain English", () => {
    expect(authErrorMessage({ code: "auth/email-already-in-use" })).toMatch(/already has an account/);
    expect(authErrorMessage({ code: "auth/invalid-email" })).toMatch(/doesn't look right/);
    expect(authErrorMessage({ code: "auth/weak-password" })).toMatch(/at least 6 characters/);
    expect(authErrorMessage({ code: "auth/invalid-credential" })).toMatch(/Wrong email or password/);
    expect(authErrorMessage({ code: "auth/network-request-failed" })).toMatch(/No internet/);
    expect(authErrorMessage({ code: "auth/unknown-thing" })).toMatch(/try again/);
    // 2026-12-13 additions
    expect(authErrorMessage({ code: "auth/too-many-requests" })).toMatch(/Too many tries/);
    expect(authErrorMessage({ code: "auth/missing-password" })).toMatch(/password/);
    expect(authErrorMessage({ code: "auth/user-disabled" })).toMatch(/switched off/);
  });
});
