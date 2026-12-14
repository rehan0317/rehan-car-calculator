/** Backup / restore: manual JSON (schemaVersion, appVersion, checksum) +
 *  per-table CSV (UTF-8 BOM so Excel opens it). Export via download AND the
 *  Web Share API. Restore validates, previews counts, Replace/Merge, and
 *  auto-snapshots current data first. */
import { APP_VERSION, SCHEMA_VERSION, db } from "./db";
import { SYNC_TABLES } from "./sync";
import { deletedIdsByCollection, localTombRecords, mergeTombs, recordRestore, saveLocalTombRecords, type TombRecord } from "./tombstones";

export interface BackupFile {
  app: string;
  appVersion: string;
  schemaVersion: number;
  exportedAt: string;
  checksum: string;
  tables: Record<string, unknown[]>;
}

const TABLES = ["settings", "cars", "trips", "expenses", "settlements", "settlementEdits", "routeOverrides", "placesCustom", "meta", "drivers", "placeAliases", "tollPlazas", "routeTolls", "placeUsage", "tripPhotoSync", "taughtAnswers"] as const;
/** v5 note: tripAttachments is DELIBERATELY not in TABLES — photos are
 *  Blobs (local only) and cannot live in a JSON backup file. A backup
 *  never deletes a photo; a restore never brings one back. tripPhotoSync
 *  (v6) IS in TABLES: its rows are base64 strings, so they fit in JSON
 *  and a restore brings the synced photos back. */

/** v4 note: validateBackup ACCEPTS schema v3 backups (schemaVersion 3 < 4):
 *  the check below only rejects backups NEWER than this app. A v3 backup
 *  simply has no rows for the five v4 tables — those stay empty on restore. */

/** FNV-1a 32-bit checksum over the canonical JSON of the tables (not crypto-grade,
 *  a corruption tripwire — the file is a local backup, not a signed document). */
export function checksumOf(tables: Record<string, unknown[]>): string {
  const s = JSON.stringify(tables);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

export async function buildBackup(): Promise<BackupFile> {
  const tables: Record<string, unknown[]> = {};
  for (const t of TABLES) tables[t] = await (db as any)[t].toArray();
  // Local safety snapshots live in meta but never go into a backup file
  // (they would nest every older snapshot inside the new one).
  tables.meta = (tables.meta as any[]).filter((m) => !String(m.id).startsWith("snapshot:"));
  return {
    app: "chichawatni-car-calculator", appVersion: APP_VERSION, schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(), checksum: checksumOf(tables), tables,
  };
}

export function validateBackup(data: unknown): { ok: boolean; error?: string; counts?: Record<string, number> } {
  if (!data || typeof data !== "object") return { ok: false, error: "Not a JSON object" };
  const b = data as Partial<BackupFile>;
  if (b.app !== "chichawatni-car-calculator") return { ok: false, error: "Not a car-calculator backup file" };
  if (typeof b.schemaVersion !== "number" || b.schemaVersion > SCHEMA_VERSION)
    return { ok: false, error: `Backup schema v${b.schemaVersion} is newer than this app (v${SCHEMA_VERSION}). Update the app first.` };
  if (!b.tables || typeof b.tables !== "object") return { ok: false, error: "Backup has no tables" };
  if (b.checksum !== checksumOf(b.tables as Record<string, unknown[]>))
    return { ok: false, error: "Checksum mismatch — file may be corrupted. Restore stopped." };
  const counts: Record<string, number> = {};
  for (const t of TABLES) counts[t] = Array.isArray((b.tables as any)[t]) ? (b.tables as any)[t].length : 0;
  return { ok: true, counts };
}

/** Meta keys that describe THIS phone's sync with its account. A restore
 *  never takes them from the file (an old file's merge state would be
 *  wrong for today's cloud copy) and never wipes them. */
// account:* (owner tag, 2026-12-13) is per database too: a backup file
// from one account must never re-tag another account's database.
const isDeviceMeta = (id: string) => id.startsWith("sync:") || id.startsWith("snapshot:") || id.startsWith("account:");
const isTombMeta = (id: string) => id.startsWith("deleted:") || id.startsWith("restored:");

function tombsFromMetaRows(rows: any[]): TombRecord[] {
  const byKey = new Map<string, TombRecord>();
  for (const r of rows ?? []) {
    const id = String(r?.id ?? "");
    if (!isTombMeta(id)) continue;
    const parts = id.split(":");
    if (parts.length !== 3) continue;
    const k = `${parts[1]}__${parts[2]}`;
    const t = byKey.get(k) ?? { collection: parts[1], rowId: parts[2], deletedAt: "" };
    if (id.startsWith("deleted:")) t.deletedAt = String(r.value ?? ""); else t.restoredAt = String(r.value ?? "");
    byKey.set(k, t);
  }
  return [...byKey.values()];
}

/** Rows in a backup file that were deleted on this phone (or in the file's
 *  own tombstones) AFTER the backup — a restore skips them by default. */
export async function deletedRowsInBackup(b: BackupFile): Promise<Array<{ table: string; id: string }>> {
  const merged = mergeTombs(await localTombRecords(), tombsFromMetaRows((b.tables as any).meta));
  const del = deletedIdsByCollection(merged);
  const out: Array<{ table: string; id: string }> = [];
  for (const t of SYNC_TABLES) {
    const ids = del.get(t.collection);
    if (!ids) continue;
    for (const row of ((b.tables as any)[t.table] ?? []) as any[]) {
      const id = String(row?.[t.idField]);
      if (ids.has(id)) out.push({ table: t.table, id });
    }
  }
  return out;
}

export interface ApplyBackupOptions {
  /** Bring back rows the owner deleted after the backup was made. Only
   *  when he explicitly says so; the default keeps deletes deleted. */
  includeDeleted?: boolean;
  /** Label for the local safety snapshot taken first. */
  snapshotReason?: string;
}

export async function applyBackup(b: BackupFile, mode: "replace" | "merge", opts: ApplyBackupOptions = {}): Promise<{ skippedDeleted: number; snapshotId: string | null }> {
  // Safety net 1: a LOCAL snapshot inside the app (undo from More >
  // Backup & restore > Safety copies) — works even where no download can
  // happen. Safety net 2: the downloadable before-restore file, as before.
  let snapshotId: string | null = null;
  try { snapshotId = await saveLocalSnapshot(opts.snapshotReason ?? "Before restore"); } catch { /* storage full — still try the download */ }
  // Guarded: in a headless/test environment there is no document to download
  // through — the snapshot is skipped there, the restore still runs.
  try {
    const snapshot = await buildBackup();
    downloadText(`car-backup-before-restore-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(snapshot, null, 2), "application/json");
  } catch {
    // No download surface (tests / headless) — continue with the restore.
  }
  // Deletes must stick (2026-12-13): a restore no longer wipes this
  // phone's tombstones (that is how deleted rows came back), never takes
  // the file's sync state, and skips rows deleted after the backup unless
  // the owner explicitly asked to bring them back.
  const currentMeta = await db.meta.toArray();
  const keepMeta = currentMeta.filter((m) => isDeviceMeta(m.id));
  const mergedTombs = mergeTombs(tombsFromMetaRows(currentMeta), tombsFromMetaRows((b.tables as any).meta));
  const deleted = deletedIdsByCollection(mergedTombs);
  const syncByTable = new Map(SYNC_TABLES.map((t) => [t.table, t]));
  const revived: Array<{ collection: string; id: string }> = [];
  let skippedDeleted = 0;
  await db.transaction("rw", [db.settings, db.cars, db.trips, db.expenses, db.settlements, db.settlementEdits, db.routeOverrides, db.placesCustom, db.meta, db.drivers, db.placeAliases, db.tollPlazas, db.routeTolls, db.placeUsage, db.tripPhotoSync, db.taughtAnswers], async () => {
    if (mode === "replace") {
      for (const t of TABLES) await (db as any)[t].clear();
    }
    for (const t of TABLES) {
      let rows = (b.tables as any)[t];
      if (!Array.isArray(rows) || !rows.length) continue;
      if (t === "meta") {
        rows = rows.filter((m: any) => !isDeviceMeta(String(m?.id ?? "")) && !isTombMeta(String(m?.id ?? "")));
      } else {
        const st = syncByTable.get(t);
        const ids = st ? deleted.get(st.collection) : undefined;
        if (st && ids) {
          rows = rows.filter((r: any) => {
            const id = String(r?.[st.idField]);
            if (!ids.has(id)) return true;
            if (opts.includeDeleted) { revived.push({ collection: st.collection, id }); return true; }
            skippedDeleted++;
            return false;
          });
        }
      }
      if (rows.length) await (db as any)[t].bulkPut(rows);
    }
    if (keepMeta.length) await db.meta.bulkPut(keepMeta);
  });
  await saveLocalTombRecords(mergedTombs.values());
  for (const r of revived) await recordRestore(r.collection, r.id);
  return { skippedDeleted, snapshotId };
}

// ---- Local safety snapshots (2026-12-13) --------------------------------
// A full copy of the data kept INSIDE the app (meta "snapshot:<iso>"),
// taken before a restore and before the first sync of an account on a
// phone that already has data. The newest SNAPSHOT_KEEP are kept.
export const SNAPSHOT_KEEP = 3;

export interface SnapshotInfo { id: string; reason: string; at: string; trips: number; expenses: number; settlements: number }

export async function saveLocalSnapshot(reason: string): Promise<string> {
  const b = await buildBackup();
  const id = `snapshot:${b.exportedAt}`;
  await db.meta.put({ id, value: JSON.stringify({ reason, at: b.exportedAt, backup: b }) });
  const all = (await db.meta.where("id").startsWith("snapshot:").primaryKeys()) as string[];
  all.sort();
  for (const old of all.slice(0, Math.max(0, all.length - SNAPSHOT_KEEP))) await db.meta.delete(old);
  return id;
}

export async function listLocalSnapshots(): Promise<SnapshotInfo[]> {
  const rows = await db.meta.where("id").startsWith("snapshot:").toArray();
  const out: SnapshotInfo[] = [];
  for (const r of rows) {
    try {
      const v = JSON.parse(r.value);
      const t = v.backup?.tables ?? {};
      out.push({ id: r.id, reason: String(v.reason ?? ""), at: String(v.at ?? ""), trips: (t.trips ?? []).length, expenses: (t.expenses ?? []).length, settlements: (t.settlements ?? []).length });
    } catch { /* unreadable snapshot — skip */ }
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : -1));
}

export async function getLocalSnapshot(id: string): Promise<BackupFile | null> {
  const r = await db.meta.get(id);
  if (!r) return null;
  try { return JSON.parse(r.value).backup as BackupFile; } catch { return null; }
}

/** Put a snapshot back (replace). The current data is snapshotted first,
 *  so this is itself undoable. */
export async function restoreLocalSnapshot(id: string): Promise<boolean> {
  const b = await getLocalSnapshot(id);
  if (!b) return false;
  await applyBackup(b, "replace", { snapshotReason: "Before going back to a safety copy" });
  return true;
}

/** True when the phone holds the owner's own data (not just a fresh
 *  settings row) — decides the first-sync snapshot and the nudge. */
export async function hasUserData(): Promise<boolean> {
  return (await db.trips.count()) + (await db.expenses.count()) + (await db.settlements.count()) > 0;
}

export function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function shareBackup(): Promise<"shared" | "downloaded" | "unsupported"> {
  const b = await buildBackup();
  const file = new File([JSON.stringify(b, null, 2)], `car-backup-${b.exportedAt.slice(0, 10)}.json`, { type: "application/json" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: "Car calculator backup" }); return "shared"; } catch { return "downloaded"; }
  }
  downloadText(file.name, JSON.stringify(b, null, 2), "application/json");
  return "unsupported";
}

function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function tableToCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const headers = Object.keys(rows[0]);
  const lines = [headers.join(",")];
  for (const r of rows) lines.push(headers.map((h) => csvEscape(r[h])).join(","));
  // UTF-8 BOM so Excel opens it correctly.
  return "\uFEFF" + lines.join("\r\n");
}

export async function exportCsv(table: (typeof TABLES)[number]): Promise<void> {
  const rows = await (db as any)[table].toArray();
  downloadText(`${table}-${new Date().toISOString().slice(0, 10)}.csv`, tableToCsv(rows), "text/csv");
}
