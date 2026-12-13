/** Every delete in the app, in one place, with UNDO (2026-12-13).
 *
 *  Each function captures the full "before" state of every row it is
 *  about to touch (the row itself plus its linked rows: a trip's photos
 *  and synced photo copies, a settlement's edit history, a custom place's
 *  manual routes and aliases), applies the change, writes a tombstone for
 *  every synced row it removed, and returns an UndoBundle. undoBundle()
 *  puts the before-state back exactly and writes a RESTORE record for
 *  each synced row, so sync brings it back instead of deleting it —
 *  whether or not a sync already ran in between (see ./tombstones).
 *
 *  A change that is not a delete (hiding a seed route = a soft-delete
 *  override) uses the same bundle: undo writes the old override back, or
 *  removes the new one (tombstoned) when there was none before.
 */
import { db } from "./db";
import { SYNC_TABLES } from "./sync";
import { recordDelete, recordRestore } from "./tombstones";

export interface UndoEntry { table: string; key: string; row: any | null }
export interface UndoBundle { id: string; label: string; entries: UndoEntry[]; createdAt: number }

const SYNC_BY_TABLE = new Map(SYNC_TABLES.map((t) => [t.table, t]));
const idFieldOf = (table: string) => SYNC_BY_TABLE.get(table)?.idField ?? "id";
const collectionOf = (table: string) => SYNC_BY_TABLE.get(table)?.collection ?? null;

let seq = 0;
function bundle(label: string, entries: UndoEntry[]): UndoBundle {
  seq += 1;
  return { id: `undo-${Date.now().toString(36)}-${seq}`, label, entries, createdAt: Date.now() };
}

function entriesFor(table: string, rows: any[]): UndoEntry[] {
  const f = idFieldOf(table);
  return rows.map((row) => ({ table, key: String(row[f]), row }));
}

/** Delete every captured row, then tombstone the synced ones. */
async function removeEntries(entries: UndoEntry[]): Promise<void> {
  const tables = [...new Set(entries.map((e) => e.table))].map((t) => db.table(t));
  if (tables.length) {
    await db.transaction("rw", tables, async () => {
      for (const e of entries) await db.table(e.table).delete(e.key);
    });
  }
  for (const e of entries) {
    const c = collectionOf(e.table);
    if (c) await recordDelete(c, e.key);
  }
}

export async function deleteTrip(id: string, label = "Trip deleted"): Promise<UndoBundle> {
  const trip = await db.trips.get(id);
  const atts = await db.tripAttachments.where("tripId").equals(id).toArray();
  const photos = await db.tripPhotoSync.where("tripId").equals(id).toArray();
  const entries = [
    ...entriesFor("trips", trip ? [trip] : []),
    ...entriesFor("tripAttachments", atts),
    ...entriesFor("tripPhotoSync", photos),
  ];
  await removeEntries(entries);
  // A trip that was already gone still leaves a tombstone, as before.
  if (!trip) await recordDelete("trips", id);
  return bundle(label, entries);
}

export async function deleteExpense(id: string, label = "Expense deleted"): Promise<UndoBundle> {
  const row = await db.expenses.get(id);
  const entries = entriesFor("expenses", row ? [row] : []);
  await removeEntries(entries);
  if (!row) await recordDelete("expenses", id);
  return bundle(label, entries);
}

/** Settlement + its edit history. FIX 2026-12-13: the edit rows used to
 *  be deleted locally with NO tombstone, so they came back from the cloud
 *  on the next sync (orphan history). Now each one is tombstoned too. */
export async function deleteSettlement(id: string, label = "Settlement deleted"): Promise<UndoBundle> {
  const row = await db.settlements.get(id);
  const edits = await db.settlementEdits.where("settlementId").equals(id).toArray();
  const entries = [...entriesFor("settlements", row ? [row] : []), ...entriesFor("settlementEdits", edits)];
  await removeEntries(entries);
  if (!row) await recordDelete("settlements", id);
  return bundle(label, entries);
}

/** A custom place + the manual routes to it + its aliases. */
export async function deleteCustomPlace(id: string, label = "Place deleted"): Promise<UndoBundle> {
  const place = await db.placesCustom.get(id);
  const routes = await db.routeOverrides.filter((o: any) => o.toId === id).toArray();
  const aliases = await db.placeAliases.where("placeId").equals(id).toArray();
  const entries = [
    ...entriesFor("placesCustom", place ? [place] : []),
    ...entriesFor("routeOverrides", routes),
    ...entriesFor("placeAliases", aliases),
  ];
  await removeEntries(entries);
  if (!place) await recordDelete("placesCustom", id);
  return bundle(label, entries);
}

/** Drop a saved km override (the seed km comes back). */
export async function resetRouteOverride(routeId: string, label = "Km reset"): Promise<UndoBundle> {
  const row = await db.routeOverrides.get(routeId);
  const entries = entriesFor("routeOverrides", row ? [row] : []);
  await removeEntries(entries);
  return bundle(label, entries);
}

/** Write a row with undo: the old row (or "nothing") is captured first.
 *  Re-creating an id that was deleted before clears its tombstone. */
export async function putWithUndo(table: string, row: any, label: string): Promise<UndoBundle> {
  const key = String(row[idFieldOf(table)]);
  const before = (await db.table(table).get(key)) ?? null;
  await db.table(table).put(row);
  const c = collectionOf(table);
  if (c) await recordRestore(c, key);
  return bundle(label, [{ table, key, row: before }]);
}

/** Put a synced row that may reuse a deterministic id (route overrides):
 *  clears any old tombstone so the next sync does not delete it. */
export async function putSynced(table: string, row: any): Promise<void> {
  await db.table(table).put(row);
  const c = collectionOf(table);
  if (c) await recordRestore(c, String(row[idFieldOf(table)]));
}

/** Put every captured row back exactly (or remove rows that did not exist
 *  before), and record restores / deletes so sync agrees. */
export async function undoBundle(b: UndoBundle): Promise<void> {
  const tables = [...new Set(b.entries.map((e) => e.table))].map((t) => db.table(t));
  if (tables.length) {
    await db.transaction("rw", tables, async () => {
      for (const e of b.entries) {
        if (e.row) await db.table(e.table).put(e.row);
        else await db.table(e.table).delete(e.key);
      }
    });
  }
  for (const e of b.entries) {
    const c = collectionOf(e.table);
    if (!c) continue;
    if (e.row) await recordRestore(c, e.key);
    else await recordDelete(c, e.key);
  }
}

// ---- Undo bus: any screen announces a bundle; the App shows the snackbar.
type Listener = (b: UndoBundle) => void;
const listeners = new Set<Listener>();
export function onUndoable(fn: Listener): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function announceUndo(b: UndoBundle): void { for (const fn of listeners) fn(b); }

/** How long the Undo snackbar stays (ms). Rehan: ~15 s, between 10 and 20. */
export const UNDO_WINDOW_MS = 15_000;

// ---- Undone bus: screens with their own lists reload after an undo.
type UndoneListener = (b: UndoBundle) => void;
const undoneListeners = new Set<UndoneListener>();
export function onUndone(fn: UndoneListener): () => void { undoneListeners.add(fn); return () => { undoneListeners.delete(fn); }; }
export function emitUndone(b: UndoBundle): void { for (const fn of undoneListeners) fn(b); }
