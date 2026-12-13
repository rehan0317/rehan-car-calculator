/** Cloud sync (2026-11-23): email+password login + Firestore.
 *
 *  OFFLINE-FIRST stays: the phone's Dexie copy is the working copy and
 *  the app works fully without a login or internet. When the user is
 *  signed in, this module copies rows both ways between Dexie and the
 *  user's own Firestore documents (users/{uid}/...), so opening the
 *  link anywhere and logging in brings the same data back.
 *
 *  MERGE RULES (per row, last-write-wins by content, not by clock):
 *  - A row only on one side is copied to the other side.
 *  - A row on both sides with identical content is left alone.
 *  - A row changed on one side only since the last sync is copied over.
 *  - A row changed on BOTH sides since the last sync: the NEWER copy
 *    wins (by updatedAt stamp; a tie goes to local). The old local-wins
 *    rule is gone — it silently clobbered the other device's edits.
 *  Change is detected by content hash, not by timestamps, because most
 *  rows carry no updatedAt (an edited expense keeps its createdAt).
 *  The hash+stamp of every row as of the last sync lives in the local
 *  meta table under "sync:state"; nothing about it ever leaves the phone.
 *
 *  DELETES (2026-11-24 fix): a local delete writes a tombstone into the
 *  meta table ("deleted:<collection>:<id>") and the sync uploads it to
 *  users/{uid}/deleted. On the next sync both sides delete the row
 *  instead of re-copying it — the old "never deletes anything" design
 *  is what made every delete come back. Tombstones are tiny and are
 *  never pruned in v1. Trip photos (tripAttachments) are local-only and
 *  are never synced at all — but their base64 mirror rows (tripPhotoSync,
 *  collection "tripPhotos") DO sync, so a photo reaches the owner's other
 *  devices as a data URL inside a Firestore document.
 *
 *  PHOTO SYNC LIMIT: a Firestore document is 1 MB. A synced photo row
 *  must stay under MAX_PHOTO_SYNC_CHARS (data URL length); anything
 *  bigger stays on the phone it was attached on.
 *
 *  TAUGHT ANSWERS (v7, 2026-11-27): teach-mode pairs sync like any
 *  other table, so a taught answer reaches the owner's other devices.
 *
 *  MIGRATION: the first sync from his phone uploads his existing data
 *  first (remote starts empty, so every local row is "only local").
 *  A second device signing in with an empty local copy downloads it all.
 *
 *  NOT synced (rebuilt locally): tollPlazas / routeTolls (seed-derived),
 *  placeUsage (rebuilt by use), meta (local only).
 */
import { db, type CarDB } from "./db";
import { deletedIdsByCollection, localTombRecords, mergeTombs, needsUpload, saveLocalTombRecords, tombKey, type TombRecord } from "./tombstones";

// Firestore is loaded on demand (2026-12-12, slow-net round): only a
// signed-in sync needs it, so it lives in its own chunk instead of the
// app's first download. syncNow() fills these before any call below
// runs; the sync logic itself is unchanged.
type Firestore = typeof import("firebase/firestore");
let collection: Firestore["collection"];
let doc: Firestore["doc"];
let getDocs: Firestore["getDocs"];
let writeBatch: Firestore["writeBatch"];
async function loadFirestore(): Promise<any> {
  // Destructured straight from the import so the bundler keeps only
  // these four functions (a namespace object would pull in all of it).
  const { collection: c, doc: d, getDocs: g, writeBatch: w, getFirestore } = await import("firebase/firestore");
  collection = c; doc = d; getDocs = g; writeBatch = w;
  const { firebaseApp } = await import("./firebaseApp");
  return getFirestore(firebaseApp());
}

export interface SyncTable {
  table: string;
  collection: string;
  idField: string;
}

export const SYNC_TABLES: SyncTable[] = [
  { table: "settings", collection: "settings", idField: "id" },
  { table: "cars", collection: "cars", idField: "id" },
  { table: "trips", collection: "trips", idField: "id" },
  { table: "expenses", collection: "expenses", idField: "id" },
  { table: "settlements", collection: "settlements", idField: "id" },
  { table: "settlementEdits", collection: "settlementEdits", idField: "id" },
  { table: "routeOverrides", collection: "routeOverrides", idField: "routeId" },
  { table: "placesCustom", collection: "placesCustom", idField: "id" },
  { table: "drivers", collection: "drivers", idField: "id" },
  { table: "placeAliases", collection: "placeAliases", idField: "id" },
  { table: "tripPhotoSync", collection: "tripPhotos", idField: "id" },
  { table: "taughtAnswers", collection: "taughtAnswers", idField: "id" },
];

/** Max data-URL length of a synced photo row (Firestore 1 MB doc limit,
 *  with headroom for the row's other fields). */
export const MAX_PHOTO_SYNC_CHARS = 900_000;

/** Firestore rejects `undefined` anywhere — a JSON round-trip drops it.
 *  All our rows are plain JSON already (strings, numbers, booleans,
 *  arrays, nested objects), so nothing else is lost. */
export function cleanRow(row: any): any {
  return JSON.parse(JSON.stringify(row));
}

/** Short content hash (djb2) for change detection. */
export function hashRow(row: any): string {
  const s = JSON.stringify(cleanRow(row));
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

/** The stamp carried on a Firestore doc. Rows carry their own updatedAt
 *  (set on every edit since the 2026-11-24 sync fix); anything without
 *  one falls back to createdAt / at; a row with no stamp at all uses the
 *  upload time. */
export function rowStamp(row: any): string {
  return row.updatedAt ?? row.createdAt ?? row.at ?? "";
}

export interface RemoteDoc {
  id: string;
  stamp: string;
  data: any; // row as stored (without the _syncUpdatedAt stamp field)
}

export interface RowState {
  h: string; // content hash as of the last sync
  s: string; // remote stamp as of the last sync
}

export type SyncState = Record<string, RowState>;

export interface SyncPlan {
  upload: any[];
  download: RemoteDoc[];
  /** ids to delete from the cloud (the owner deleted them here) */
  deleteRemote: string[];
  /** ids to delete locally (the owner deleted them on another device) */
  deleteLocal: string[];
  newState: SyncState;
}

/** recordDelete / recordRestore live in ./tombstones (2026-12-13: a
 *  delete can now be taken back — undo, restore, or a new row reusing a
 *  deterministic id). Re-exported here so existing imports keep working. */
export { recordDelete, recordRestore } from "./tombstones";

/** Pure merge plan for one table. `stored` is the sync state for this
 *  table from the last sync ({} on the first sync). `tombstoned` is the
 *  set of row ids the owner deleted (either device). Returns the rows to
 *  upload, the remote docs to download, the ids to delete on each side,
 *  and the state to store after. */
export function planTable(
  local: any[],
  remote: RemoteDoc[],
  stored: SyncState,
  idField: string,
  prefix: string,
  tombstoned: Set<string> = new Set(),
): SyncPlan {
  const localById = new Map<string, any>();
  for (const r of local) localById.set(String(r[idField]), r);
  const remoteById = new Map<string, RemoteDoc>();
  for (const d of remote) remoteById.set(d.id, d);
  const upload: any[] = [];
  const download: RemoteDoc[] = [];
  const deleteRemote: string[] = [];
  const deleteLocal: string[] = [];
  const newState: SyncState = {};
  const ids = new Set([...localById.keys(), ...remoteById.keys()]);
  for (const id of ids) {
    const key = `${prefix}:${id}`;
    const row = localById.get(id);
    const doc = remoteById.get(id);
    const prev = stored[key];
    if (tombstoned.has(id)) {
      // Deleted by the owner (on some device): remove it everywhere.
      // Never upload it, never download it — that is what made every
      // delete come back.
      if (row) deleteLocal.push(id);
      if (doc) deleteRemote.push(id);
      continue;
    }
    if (row && !doc) {
      upload.push(row);
      newState[key] = { h: hashRow(row), s: rowStamp(row) || "" };
      continue;
    }
    if (doc && !row) {
      download.push(doc);
      newState[key] = { h: hashRow(doc.data), s: doc.stamp };
      continue;
    }
    // Both sides have the row.
    const lh = hashRow(row);
    const rh = hashRow(doc!.data);
    if (lh === rh) {
      newState[key] = { h: lh, s: doc!.stamp || prev?.s || "" };
      continue;
    }
    const localChanged = !prev || prev.h !== lh;
    const remoteChanged = !prev || prev.s !== doc!.stamp;
    if (localChanged && !remoteChanged) {
      upload.push(row);
      newState[key] = { h: lh, s: rowStamp(row) || "" };
    } else if (remoteChanged && !localChanged) {
      download.push(doc!);
      newState[key] = { h: rh, s: doc!.stamp };
    } else {
      // Changed on both sides (or no record of the last sync): the
      // NEWER copy wins (ISO stamps compare as strings). A tie, or a
      // row with no stamp at all, goes to local.
      const ls = rowStamp(row) || "";
      const rs = doc!.stamp || "";
      if (rs > ls) {
        download.push(doc!);
        newState[key] = { h: rh, s: doc!.stamp };
      } else {
        upload.push(row);
        newState[key] = { h: lh, s: rowStamp(row) || "" };
      }
    }
  }
  return { upload, download, deleteRemote, deleteLocal, newState };
}

async function uploadRows(
  fs: any,
  uid: string,
  t: SyncTable,
  rows: any[],
): Promise<{ count: number; stamps: Map<string, string> }> {
  let count = 0;
  const stamps = new Map<string, string>();
  for (let i = 0; i < rows.length; i += 400) {
    const batch = writeBatch(fs);
    for (const row of rows.slice(i, i + 400)) {
      const id = String(row[t.idField]);
      const stamp = rowStamp(row) || new Date().toISOString();
      batch.set(doc(fs, `users/${uid}/${t.collection}/${id}`), {
        ...cleanRow(row),
        _syncUpdatedAt: stamp,
      });
      stamps.set(id, stamp);
      count++;
    }
    await batch.commit();
  }
  return { count, stamps };
}

export interface SyncResult {
  ok: boolean;
  uploaded: number;
  downloaded: number;
  /** rows deleted on either side by tombstones this sync */
  deleted: number;
}

/** One full two-way sync for the signed-in user. Throws on network or
 *  permission failure — the caller shows "Backup failed — tap to retry".
 *  Deletes propagate both ways via tombstones (see ./tombstones); rows
 *  are otherwise only ever copied from one side to the other.
 *
 *  2026-12-13 hardening:
 *  - Tombstones carry restoredAt, so undo / restore / re-creation of an
 *    id wins over an older delete on every device.
 *  - Downloads and local deletes are applied inside a Dexie transaction
 *    that first re-checks the local row: if the owner edited it while the
 *    sync was reading the cloud, the edit is KEPT (not overwritten) and
 *    the next sync settles it by the normal rules.
 *  - The stored merge state belongs to one account (sync:uid). When a
 *    different account signs in on this phone, the old state is ignored
 *    (treated as a first sync), so a stale state can never make a
 *    download overwrite this phone's rows. */
export async function syncNow(uid: string): Promise<SyncResult> {
  // Pinned for the whole sync (account-separate round, 2026-12-13): if
  // the owner switches account while this sync is in flight, it keeps
  // reading and writing the database it started on — never the new one.
  const sdb = db;
  const fs = await loadFirestore();
  const storedUid = (await sdb.meta.get("sync:uid"))?.value ?? null;
  const stored: SyncState = storedUid && storedUid !== uid
    ? {}
    : JSON.parse((await sdb.meta.get("sync:state"))?.value ?? "{}");
  let uploaded = 0;
  let downloaded = 0;
  let deleted = 0;
  // Tombstones: local records (deletes + restores written on this phone)
  // merged with the cloud records (written by the other device).
  const localTombs = await localTombRecords(sdb);
  let remoteTombs: TombRecord[] = [];
  try {
    const snap = await getDocs(collection(fs, `users/${uid}/deleted`));
    remoteTombs = snap.docs.map((d) => {
      const data: any = d.data();
      const t: TombRecord = { collection: String(data.collection ?? ""), rowId: String(data.rowId ?? ""), deletedAt: String(data.deletedAt ?? "") };
      if (data.restoredAt) t.restoredAt = String(data.restoredAt);
      return t;
    }).filter((t) => t.collection && t.rowId);
  } catch {
    // Deleted collection unreadable — sync proceeds with local tombstones only.
  }
  const merged = mergeTombs(localTombs, remoteTombs);
  const remoteByKey = new Map(remoteTombs.map((t) => [tombKey(t.collection, t.rowId), t]));
  const toUploadTombs = [...merged.values()].filter((t) => needsUpload(t, remoteByKey.get(tombKey(t.collection, t.rowId))));
  for (let i = 0; i < toUploadTombs.length; i += 400) {
    const batch = writeBatch(fs);
    for (const t of toUploadTombs.slice(i, i + 400)) {
      const body: any = { collection: t.collection, rowId: t.rowId, deletedAt: t.deletedAt };
      if (t.restoredAt) body.restoredAt = t.restoredAt;
      batch.set(doc(fs, `users/${uid}/deleted/${tombKey(t.collection, t.rowId)}`), body);
    }
    await batch.commit();
  }
  // Keep every record this phone has now seen (so it survives even if the
  // cloud copy is ever pruned).
  try { await saveLocalTombRecords(merged.values(), sdb); } catch { /* ignore */ }
  const tombByCollection = deletedIdsByCollection(merged);
  const nextState: SyncState = {};
  for (const t of SYNC_TABLES) {
    const snap = await getDocs(collection(fs, `users/${uid}/${t.collection}`));
    const remote: RemoteDoc[] = snap.docs.map((d) => {
      const data: any = d.data();
      const { _syncUpdatedAt, ...rest } = data;
      return { id: d.id, stamp: (_syncUpdatedAt as string) ?? "", data: rest };
    });
    const local = await sdb.table(t.table).toArray();
    const localHashAtPlan = new Map<string, string>();
    for (const r of local) localHashAtPlan.set(String(r[t.idField]), hashRow(r));
    const tableState: SyncState = {};
    for (const [k, v] of Object.entries(stored)) {
      if (k.startsWith(`${t.table}:`)) tableState[k] = v;
    }
    const plan = planTable(local, remote, tableState, t.idField, t.table, tombByCollection.get(t.collection) ?? new Set());
    const up = await uploadRows(fs, uid, t, plan.upload);
    uploaded += up.count;
    // Record the exact stamps that were written (rows without their own
    // stamp got a fresh upload-time stamp), so the next sync compares
    // against the real remote stamp.
    for (const row of plan.upload) {
      const id = String(row[t.idField]);
      const entry = plan.newState[`${t.table}:${id}`];
      if (entry) entry.s = up.stamps.get(id) ?? entry.s;
    }
    // Apply downloads + local deletes atomically, skipping any row the
    // owner changed since it was read above (see applyGuarded).
    const applied = await applyGuarded(t, plan, localHashAtPlan, tableState, sdb);
    downloaded += applied.downloaded;
    deleted += applied.deleted;
    if (plan.deleteRemote.length) {
      const batch = writeBatch(fs);
      for (const id of plan.deleteRemote) batch.delete(doc(fs, `users/${uid}/${t.collection}/${id}`));
      await batch.commit();
      deleted += plan.deleteRemote.length;
    }
    Object.assign(nextState, plan.newState);
  }
  await sdb.meta.put({ id: "sync:state", value: JSON.stringify(nextState) });
  await sdb.meta.put({ id: "sync:lastSyncAt", value: new Date().toISOString() });
  await sdb.meta.put({ id: "sync:uid", value: uid });
  return { ok: true, uploaded, downloaded, deleted };
}

/** Apply a plan's downloads and local deletes in one Dexie transaction.
 *  A row whose local content changed after the plan was made (the owner
 *  edited it mid-sync) is left alone, and its merge state is rolled back
 *  to the previous sync's entry, so the next sync sees "changed here"
 *  and settles it by the normal rules instead of silently losing the
 *  edit. A tombstoned row is deleted only if it was not re-created. */
export async function applyGuarded(
  t: SyncTable,
  plan: SyncPlan,
  localHashAtPlan: Map<string, string>,
  prevState: SyncState,
  d: CarDB = db,
): Promise<{ downloaded: number; deleted: number; skipped: string[] }> {
  let downloaded = 0;
  let deleted = 0;
  const skipped: string[] = [];
  const table = d.table(t.table);
  const rollback = (id: string) => {
    const key = `${t.table}:${id}`;
    if (prevState[key]) plan.newState[key] = prevState[key];
    else delete plan.newState[key];
    skipped.push(id);
  };
  await d.transaction("rw", table, async () => {
    for (const d of plan.download) {
      const cur = await table.get(d.id);
      const before = localHashAtPlan.get(d.id);
      const nowHash = cur ? hashRow(cur) : undefined;
      if (nowHash !== before) { rollback(d.id); continue; }
      await table.put(d.data);
      downloaded++;
    }
    for (const id of plan.deleteLocal) {
      const cur = await table.get(id);
      if (!cur) continue;
      await table.delete(id);
      deleted++;
    }
  });
  return { downloaded, deleted, skipped };
}

/** How many local changes have NOT reached the cloud yet: rows whose
 *  content differs from the last synced state (or were never synced),
 *  plus deletes/restores made after the last sync. Used for the logout
 *  warning and the "sign in to back up" nudge. Pure over its inputs. */
export function countUnsyncedFrom(
  tables: Array<{ t: SyncTable; rows: any[] }>,
  stored: SyncState,
  tombs: TombRecord[],
  lastSyncAt: string | null,
): number {
  let n = 0;
  for (const { t, rows } of tables) {
    for (const r of rows) {
      const prev = stored[`${t.table}:${String(r[t.idField])}`];
      if (!prev || prev.h !== hashRow(r)) n++;
    }
  }
  for (const tb of tombs) {
    const last = tb.restoredAt && tb.restoredAt > tb.deletedAt ? tb.restoredAt : tb.deletedAt;
    if (!lastSyncAt || last > lastSyncAt) n++;
  }
  return n;
}

export async function countUnsynced(): Promise<number> {
  try {
    const stored: SyncState = JSON.parse((await db.meta.get("sync:state"))?.value ?? "{}");
    const lastSyncAt = (await db.meta.get("sync:lastSyncAt"))?.value ?? null;
    const tables = [] as Array<{ t: SyncTable; rows: any[] }>;
    for (const t of SYNC_TABLES) tables.push({ t, rows: await db.table(t.table).toArray() });
    return countUnsyncedFrom(tables, stored, await localTombRecords(), lastSyncAt);
  } catch {
    return 0;
  }
}

export async function getLastSyncAt(): Promise<string | null> {
  return (await db.meta.get("sync:lastSyncAt"))?.value ?? null;
}

/** Firebase auth errors in plain English (the app UI is English). */
export function authErrorMessage(e: any): string {
  const code = String(e?.code ?? "");
  switch (code) {
    case "auth/email-already-in-use":
      return "This email already has an account — try Log in instead.";
    case "auth/invalid-email":
      return "That email doesn't look right — check it and try again.";
    case "auth/weak-password":
      return "Password must be at least 6 characters.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Wrong email or password.";
    case "auth/network-request-failed":
      return "No internet — check your connection and try again.";
    case "auth/too-many-requests":
      return "Too many tries — wait a few minutes and try again.";
    case "auth/missing-password":
      return "Type your password.";
    case "auth/missing-email":
      return "Type your email first.";
    case "auth/user-disabled":
      return "This account is switched off. Use another email or create a new account.";
    case "auth/operation-not-allowed":
      return "Email sign-in is not available right now. Your data is safe on this phone.";
    case "auth/requires-recent-login":
      return "Please log in again, then try once more.";
    case "auth/timeout":
    case "auth/internal-error":
      return "The sign-in service did not answer — check your internet and try again.";
    default:
      return "Couldn't sign you in — check your email and password, then try again.";
  }
}
