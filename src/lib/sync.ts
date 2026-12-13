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
import { db } from "./db";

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

/** Record that a row was deleted, so the sync removes it everywhere
 *  instead of downloading it back. Call AFTER the local delete.
 *  The tombstone lives in the local meta table (never in the synced
 *  tables) and is uploaded to users/{uid}/deleted on the next sync. */
export async function recordDelete(collection: string, rowId: string): Promise<void> {
  try {
    await db.meta.put({ id: `deleted:${collection}:${rowId}`, value: new Date().toISOString() });
  } catch {
    // Meta write failed — the delete itself already happened locally;
    // the row may come back on the next sync, and the fix-up below
    // (tombstone upload) retries it. Never block the UI on this.
  }
}

/** All local tombstones: { collection, rowId, deletedAt }. */
async function localTombstones(): Promise<Array<{ collection: string; rowId: string; deletedAt: string }>> {
  const out: Array<{ collection: string; rowId: string; deletedAt: string }> = [];
  try {
    const rows = await db.meta.toArray();
    for (const r of rows) {
      if (!r.id.startsWith("deleted:")) continue;
      const parts = r.id.split(":");
      if (parts.length !== 3) continue;
      out.push({ collection: parts[1], rowId: parts[2], deletedAt: r.value });
    }
  } catch {
    // Meta unreadable — sync proceeds without tombstones.
  }
  return out;
}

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
 *  permission failure — the caller shows "Sync failed — check internet".
 *  Deletes propagate both ways via tombstones (see the header comment);
 *  rows are otherwise only ever copied from one side to the other. */
export async function syncNow(uid: string): Promise<SyncResult> {
  const fs = await loadFirestore();
  const stored: SyncState = JSON.parse((await db.meta.get("sync:state"))?.value ?? "{}");
  let uploaded = 0;
  let downloaded = 0;
  let deleted = 0;
  // Tombstones: local ones (written by recordDelete) plus remote ones
  // (written by the other device). Upload the local-only ones first so
  // both devices agree, then use the union for every table.
  const localTombs = await localTombstones();
  let remoteTombs: Array<{ collection: string; rowId: string; deletedAt: string }> = [];
  try {
    const snap = await getDocs(collection(fs, `users/${uid}/deleted`));
    remoteTombs = snap.docs.map((d) => {
      const data: any = d.data();
      return { collection: String(data.collection ?? ""), rowId: String(data.rowId ?? ""), deletedAt: String(data.deletedAt ?? "") };
    }).filter((t) => t.collection && t.rowId);
  } catch {
    // Deleted collection unreadable — sync proceeds with local tombstones only.
  }
  const tombByCollection = new Map<string, Set<string>>();
  const seen = new Set<string>();
  for (const t of [...localTombs, ...remoteTombs]) {
    const key = `${t.collection}__${t.rowId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!tombByCollection.has(t.collection)) tombByCollection.set(t.collection, new Set());
    tombByCollection.get(t.collection)!.add(t.rowId);
  }
  // Upload local tombstones the cloud does not have yet, and remember
  // remote-only tombstones locally (so this device keeps them even if
  // the cloud copy is ever pruned).
  const remoteKeys = new Set(remoteTombs.map((t) => `${t.collection}__${t.rowId}`));
  const toUploadTombs = localTombs.filter((t) => !remoteKeys.has(`${t.collection}__${t.rowId}`));
  if (toUploadTombs.length) {
    const batch = writeBatch(fs);
    for (const t of toUploadTombs) {
      batch.set(doc(fs, `users/${uid}/deleted/${t.collection}__${t.rowId}`), { collection: t.collection, rowId: t.rowId, deletedAt: t.deletedAt });
    }
    await batch.commit();
  }
  const localKeys = new Set(localTombs.map((t) => `${t.collection}__${t.rowId}`));
  for (const t of remoteTombs) {
    if (!localKeys.has(`${t.collection}__${t.rowId}`)) {
      try { await db.meta.put({ id: `deleted:${t.collection}:${t.rowId}`, value: t.deletedAt }); } catch { /* ignore */ }
    }
  }
  const nextState: SyncState = {};
  for (const t of SYNC_TABLES) {
    const snap = await getDocs(collection(fs, `users/${uid}/${t.collection}`));
    const remote: RemoteDoc[] = snap.docs.map((d) => {
      const data: any = d.data();
      const { _syncUpdatedAt, ...rest } = data;
      return { id: d.id, stamp: (_syncUpdatedAt as string) ?? "", data: rest };
    });
    const local = await db.table(t.table).toArray();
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
    for (const d of plan.download) {
      await db.table(t.table).put(d.data);
      downloaded++;
    }
    // Tombstone deletes: local rows first, then the cloud copies.
    for (const id of plan.deleteLocal) {
      await db.table(t.table).delete(id);
      deleted++;
    }
    if (plan.deleteRemote.length) {
      const batch = writeBatch(fs);
      for (const id of plan.deleteRemote) batch.delete(doc(fs, `users/${uid}/${t.collection}/${id}`));
      await batch.commit();
      deleted += plan.deleteRemote.length;
    }
    Object.assign(nextState, plan.newState);
  }
  await db.meta.put({ id: "sync:state", value: JSON.stringify(nextState) });
  await db.meta.put({ id: "sync:lastSyncAt", value: new Date().toISOString() });
  await db.meta.put({ id: "sync:uid", value: uid });
  return { ok: true, uploaded, downloaded, deleted };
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
      return "Too many tries — wait a bit and try again.";
    default:
      return "Couldn't sign you in — check your email and password, then try again.";
  }
}
