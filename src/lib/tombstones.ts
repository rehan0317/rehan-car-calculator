/** Tombstones (deletes that stick) — 2026-12-13 hardening round.
 *
 *  A delete writes `deleted:<collection>:<rowId>` = ISO time into the
 *  local meta table (unchanged since 2026-11-24). NEW: an UNDO / restore /
 *  re-creation of the same id writes `restored:<collection>:<rowId>` =
 *  ISO time. A row counts as deleted only while its latest delete is
 *  NEWER than its latest restore.
 *
 *  Why: tombstones are never pruned and some ids are deterministic
 *  (routeOverrides use routeId "from--to"). Before this, resetting a km
 *  override and later typing a new km for the same route left the old
 *  tombstone in place, and the next sync deleted the NEW override —
 *  real data loss. And an undo had no way to take a delete back once
 *  the tombstone had reached the cloud.
 *
 *  Cloud copy: users/{uid}/deleted/<collection>__<rowId> carries
 *  { collection, rowId, deletedAt, restoredAt? }. Both devices merge
 *  every record by taking the LATER deletedAt and the LATER restoredAt,
 *  so whichever action happened last wins on every device, in any
 *  order of syncs.
 */
import { db, type CarDB } from "./db";

export interface TombRecord {
  collection: string;
  rowId: string;
  deletedAt: string;
  restoredAt?: string;
}

export const tombKey = (collection: string, rowId: string) => `${collection}__${rowId}`;

/** Deleted = the latest delete is newer than the latest restore. */
export function isEffectivelyDeleted(t: TombRecord): boolean {
  return (t.deletedAt || "") > (t.restoredAt || "");
}

/** Merge tombstone records from several sources (local + cloud): per row
 *  the LATER deletedAt and the LATER restoredAt win. Pure. */
export function mergeTombs(...lists: TombRecord[][]): Map<string, TombRecord> {
  const out = new Map<string, TombRecord>();
  for (const list of lists) {
    for (const t of list) {
      if (!t.collection || !t.rowId) continue;
      const k = tombKey(t.collection, t.rowId);
      const cur = out.get(k);
      if (!cur) { out.set(k, { ...t }); continue; }
      if ((t.deletedAt || "") > (cur.deletedAt || "")) cur.deletedAt = t.deletedAt;
      if ((t.restoredAt || "") > (cur.restoredAt || "")) cur.restoredAt = t.restoredAt;
    }
  }
  return out;
}

/** Ids that are deleted right now, grouped by collection. Pure. */
export function deletedIdsByCollection(merged: Map<string, TombRecord>): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const t of merged.values()) {
    if (!isEffectivelyDeleted(t)) continue;
    if (!out.has(t.collection)) out.set(t.collection, new Set());
    out.get(t.collection)!.add(t.rowId);
  }
  return out;
}

/** True when the merged record carries something the cloud copy lacks
 *  (a newer delete or a newer restore) and must be uploaded. Pure. */
export function needsUpload(merged: TombRecord, remote: TombRecord | undefined): boolean {
  if (!remote) return isEffectivelyDeleted(merged) || !!merged.restoredAt;
  return (merged.deletedAt || "") > (remote.deletedAt || "") || (merged.restoredAt || "") > (remote.restoredAt || "");
}

/** A strictly-later ISO stamp than `after` (clocks can tie within 1 ms). */
export function laterThan(after: string | undefined, now = new Date()): string {
  const n = now.toISOString();
  if (!after || n > after) return n;
  const t = Date.parse(after);
  return Number.isNaN(t) ? n : new Date(t + 1).toISOString();
}

/** Record a delete (call AFTER the local delete). Never throws. */
export async function recordDelete(collection: string, rowId: string): Promise<void> {
  try {
    const restored = (await db.meta.get(`restored:${collection}:${rowId}`))?.value;
    await db.meta.put({ id: `deleted:${collection}:${rowId}`, value: laterThan(restored) });
  } catch {
    // Meta write failed — the local delete already happened; never block the UI.
  }
}

/** Record that a deleted row is back (undo, restore, or a new row with a
 *  deterministic id). No-op when the row was never deleted. Never throws. */
export async function recordRestore(collection: string, rowId: string): Promise<void> {
  try {
    const deleted = (await db.meta.get(`deleted:${collection}:${rowId}`))?.value;
    if (!deleted) return;
    await db.meta.put({ id: `restored:${collection}:${rowId}`, value: laterThan(deleted) });
  } catch {
    // ignore — worst case the row is deleted again by the next sync
  }
}

/** All local tombstone records (deleted + restored keys merged). */
export async function localTombRecords(d: CarDB = db): Promise<TombRecord[]> {
  const byKey = new Map<string, TombRecord>();
  try {
    const rows = await d.meta.toArray();
    for (const r of rows) {
      const isDel = r.id.startsWith("deleted:");
      const isRes = r.id.startsWith("restored:");
      if (!isDel && !isRes) continue;
      const parts = r.id.split(":");
      if (parts.length !== 3) continue;
      const k = tombKey(parts[1], parts[2]);
      const t = byKey.get(k) ?? { collection: parts[1], rowId: parts[2], deletedAt: "" };
      if (isDel) t.deletedAt = r.value; else t.restoredAt = r.value;
      byKey.set(k, t);
    }
  } catch {
    // unreadable meta — sync proceeds without tombstones
  }
  return [...byKey.values()];
}

/** Store merged records locally (so this device keeps every delete and
 *  restore it has seen, even if the cloud copy changes). */
export async function saveLocalTombRecords(records: Iterable<TombRecord>, d: CarDB = db): Promise<void> {
  const puts: Array<{ id: string; value: string }> = [];
  for (const t of records) {
    if (t.deletedAt) puts.push({ id: `deleted:${t.collection}:${t.rowId}`, value: t.deletedAt });
    if (t.restoredAt) puts.push({ id: `restored:${t.collection}:${t.rowId}`, value: t.restoredAt });
  }
  if (puts.length) await d.meta.bulkPut(puts);
}

/** Ids deleted right now in this device's local records, per collection. */
export async function localDeletedIds(): Promise<Map<string, Set<string>>> {
  return deletedIdsByCollection(mergeTombs(await localTombRecords()));
}
