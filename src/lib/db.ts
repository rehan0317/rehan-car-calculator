/** Dexie schema, versioned with tested migrations.
 *  Tables:
 *  - settings: single row (id='app'): petrol price + as-of date, driver %, stale-days, car defaults
 *  - cars: car profiles with rate history (effective dates)
 *  - trips: each row stores a SNAPSHOT of the rates used, so old trips never
 *    change when rates change. sourceId links to a route or 'manual'.
 *  - expenses: car expenses; `allowable` flags whether it counts in settlements
 *  - settlements: IMMUTABLE snapshots (inputs, percent, totals, trip/expense IDs)
 *  - settlementEdits: change log for settlement edits
 *  - routeOverrides: user edits, keyed by route ID — seed routes are read-only
 *    and live in the bundled JSON, never in this table, so app updates never
 *    overwrite user edits.
 *  - placesCustom: user-added places ("Not found - add as custom place")
 *  - meta: schema/app version + last backup info
 *  v4 adds (all start empty; v3 rows are left byte-identical by the migration):
 *  - drivers: saved driver names + per-driver default settlement %
 *  - placeAliases: user-added popular names for places (survive app updates)
 *  - tollPlazas: toll plazas with official Car-class fares (or unverified)
 *  - routeTolls: per-route plaza list + toll totals, keyed by routeId
 *  - placeUsage: most-used counts for search ordering
 *  v4 also adds settings.ratePerKm + ratePerKmSetOn (remembered from last
 *  use, with "as of <date>"), and TripRow gains optional tollPlazas /
 *  tollIncluded / extraCost. Old trips keep their stored v1 numbers: trips
 *  are snapshots by design and are never recomputed.
 *  v5 adds tripAttachments (local-only trip photos); v6 adds
 *  tripPhotoSync (synced base64 copy of a trip photo); v7 adds
 *  taughtAnswers (teach-mode question → answer pairs). Each starts
 *  empty; older rows are left byte-identical by the migration.
 */
import Dexie, { type Table } from "dexie";

export const SCHEMA_VERSION = 7;
export const APP_VERSION = "1.0.1";

export interface SettingsRow {
  id: string; // 'app'
  petrolPricePerLitre: number | null;
  petrolPriceSetOn: string | null; // YYYY-MM-DD
  petrolStaleDays: number; // default 7
  driverPct: number | null;
  defaultCarId: string | null;
  lastBackupAt: string | null; // ISO
  persistenceGranted: boolean | null;
  /** v4: rate/km remembered from last use (Quote screen), with its as-of date. */
  ratePerKm: number | null;
  ratePerKmSetOn: string | null; // YYYY-MM-DD
  /** v4: average km/L remembered from last use (Quote screen), with its
   *  as-of date. Stored in settings (not the car row) so it is remembered
   *  even on a fresh install with no car row at all. Optional: rows written
   *  before v2 (and the v3 migration fixture) simply lack these keys. */
  avgKmpl?: number | null;
  avgKmplSetOn?: string | null; // YYYY-MM-DD
  /** Fix round 2026-11-23: where the petrol price came from when it was
   *  auto-fetched ("oilprices.pk" | "autoones.com"), else null = typed by
   *  the owner. Optional: older rows simply lack the key. */
  petrolPriceSource?: string | null;
  /** Follow-up round 2026-11-23: the day the car was given to the driver
   *  (YYYY-MM-DD). His month/week run from this day, not the calendar.
   *  Optional: older rows lack the key and fall back to the default. */
  carGivenOn?: string | null;
  /** Odometer round 2026-11-24: meter readings, for the all-time
   *  km / deal / rate card in Summary. odoGivenKm = reading on the day
   *  the car was given; odoLatestKm = latest reading seen, with the date
   *  it was noted. Optional: older rows lack the keys. */
  odoGivenKm?: number | null;
  odoLatestKm?: number | null;
  odoLatestSetOn?: string | null; // YYYY-MM-DD
  /** Sync-fix round 2026-11-24: when this row was last written, so the
   *  other device can tell a real edit from a stale copy. Optional:
   *  older rows lack the key and fall back to the upload time. */
  updatedAt?: string | null;
  /** Self-drive mode (2026-12-03): "driver" = the car is with a driver
   *  (the old model — a settlement splits the saving with the driver);
   *  "self" = the owner drives it himself (a settlement is saved as
   *  driver "Khud" at 0%, so the whole saving stays with the owner).
   *  Missing = "driver" (every row written before this field existed).
   *  selfModeSince = the day he took the car back (YYYY-MM-DD); the
   *  helper uses it to tell driver-era pending trips (still owed) from
   *  self-era ones (all owner's). Cleared when switching back to
   *  "driver". Optional: no schema bump needed. */
  drivingMode?: "driver" | "self";
  selfModeSince?: string | null;
  /** Maps-style picker (2026-12-12): most recently picked place ids
   *  (newest first, capped at 10) and starred favourite place ids.
   *  Kept in the synced settings row so they follow the owner across
   *  devices; optional, no schema bump. */
  recentPlaceIds?: string[];
  favouritePlaceIds?: string[];
}

export interface CarRow {
  id: string;
  name: string;
  avgKmpl: number | null;
  petrolPricePerLitre: number | null;
  petrolPriceSetOn: string | null;
  ratePerKm: number | null;
  createdAt: string;
  /** Sync-fix round 2026-11-24: set on every edit, so the other device
   *  can tell a real edit from a stale copy. */
  updatedAt?: string;
  /** Rate history: { effectiveFrom: YYYY-MM-DD, ratePerKm, avgKmpl, petrolPricePerLitre } */
  rateHistory: Array<{ effectiveFrom: string; ratePerKm: number | null; avgKmpl: number | null; petrolPricePerLitre: number | null }>;
}

export interface TripRow {
  id: string;
  date: string; // YYYY-MM-DD
  carId: string;
  carName: string;
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  oneWayKm: number;
  isReturn: boolean;
  totalKm: number;
  kmOverridden: boolean;
  routeSource: string; // e.g. "OSRM, checked 2026-11-09" | "Manual, edited 2026-11-09"
  avgKmpl: number;
  petrolPricePerLitre: number;
  ratePerKm: number;
  flatRent: number | null;
  toll: number;
  other: number;
  billTollToCustomer: boolean;
  fuelLitres: number;
  fuelCost: number;
  customerRent: number;
  totalQuote: number;
  estimatedSaving: number;
  note: string;
  createdAt: string;
  updatedAt: string;
  /** v4 (optional — old trips are snapshots and never gain these fields):
   *  per-plaza toll breakdown as charged, whether toll was included in the
   *  bill, and any extra owner cost added at quote time. A plaza fare is
   *  null when it was unknown at save time — never 0 for an unknown fare. */
  tollPlazas?: Array<{ name: string; fare: number | null }>;
  tollIncluded?: boolean;
  extraCost?: number;
  /** Manual booking (2026-12-12): the agreed total when the deal closed
   *  at a price other than the estimate. When present, totalQuote IS
   *  this amount and customerRent/estimatedSaving are already adjusted
   *  to it — settlement/summary income needs no special case. Optional,
   *  not indexed: no Dexie schema bump. Syncs as part of the trip row
   *  (cleanRow JSON round-trip keeps it). */
  manualAmount?: number;
  /** Odometer round 2026-11-24: per-trip rate is derived (totalQuote /
   *  totalKm) and shown on the trip row — no stored field needed. Photos
   *  attached to a trip live in the separate tripAttachments table
   *  (local only, never synced), not on this row. */
}

export type ExpenseCategory = "maintenance" | "repair" | "oil" | "petrol" | "tyre" | "insurance" | "food" | "other";

export interface ExpenseRow {
  id: string;
  date: string;
  carId: string;
  carName: string;
  category: ExpenseCategory;
  amount: number; // whole PKR
  allowable: boolean; // counts in settlements when true
  note: string;
  createdAt: string;
  /** Sync-fix round 2026-11-24: set on every edit (and on the Summary
   *  tick), so the other device can tell a real edit from a stale copy.
   *  Optional: older rows lack the key and fall back to createdAt. */
  updatedAt?: string;
  /** Summary tab (2026-11-23): unticked = NOT counted in "Your saving so
   *  far". Missing = counted (rows written before this field existed).
   *  Different from `allowable` (counts in settlements) — the two flags
   *  are independent. Optional: no Dexie schema bump needed. */
  countInSummary?: boolean;
}

export interface SettlementRow {
  id: string;
  createdAt: string;
  startDate: string;
  endDate: string;
  carId: string | null; // null = all cars
  driverName: string;
  driverPct: number;
  income: number;
  tripFuel: number;
  tripToll: number;
  carExpensesAllowable: number;
  allowableExpenses: number;
  net: number;
  driverShare: number;
  ownerShare: number;
  tripIds: string[];
  expenseIds: string[];
  /** Snapshot inputs, so reopening shows exactly what was saved. */
  snapshot: { income: number; tripFuel: number; tripToll: number; carExpensesAllowable: number; driverPct: number; totalDeal?: number | null; fuelExpense?: number | null; otherExpense?: number | null; savingTyped?: boolean; saving?: number };
  sourceChangedSinceSaved: boolean;
  /** Manual settlement (2026-11-11): the owner types the deal / saving
   *  himself. totalDeal = typed total (null = not given); savingTyped =
   *  the saving was typed directly, not computed from total − expenses.
   *  Legacy (trip-derived) rows lack both fields; the UI renders those
   *  from income/net instead. Optional fields need no schema bump. */
  totalDeal?: number | null;
  savingTyped?: boolean;
  /** Sync-fix round 2026-11-24: set on every edit, so the other device
   *  can tell a real edit from a stale copy. Optional: older rows lack
   *  the key and fall back to createdAt. */
  updatedAt?: string;
  /** Quick settle (live 12 Dec 2026, source recovered 13 Dec): a
   *  one-trip settlement made with "Mark settled" on the Trips card.
   *  Only these show "Undo — mark not settled". Optional + unindexed:
   *  no schema bump. */
  quickSettle?: boolean;
}

export interface SettlementEditRow {
  id: string;
  settlementId: string;
  at: string;
  change: string;
}

export interface RouteOverrideRow {
  routeId: string; // e.g. "chichawatni--lahore" or "custom:<uuid>"
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  km: number;
  source: string; // "Manual, edited <date>" | "User override, edited <date>"
  deleted: boolean; // soft-delete
  updatedAt: string;
}

export interface CustomPlaceRow {
  id: string;
  name: string;
  aliases: string[];
  category: string;
  createdAt: string;
}

/** v4: drivers, saved by name (typed once). defaultPct is the per-driver
 *  settlement percent (default 30); settings.driverPct stays for migration
 *  compat only — the UI no longer uses the global value. */
export interface DriverRow {
  id: string;
  name: string;
  defaultPct: number; // default 30
  createdAt: string;
}

/** v4: user-added popular names for a place. Stored separately from the
 *  bundled seed so app updates never overwrite them. */
export interface PlaceAliasRow {
  id: string;
  placeId: string;
  alias: string;
  createdAt: string;
}

/** v4: a toll plaza with its official Car-class fares. fareBack defaults to
 *  fareOut; it differs only when the official tariff has a return-ticket
 *  fare. Null fare / verified=false = "Fare not verified — enter", never a guess. */
export interface TollPlazaRow {
  id: string;
  name: string;
  lat: number;
  lon: number;
  fareOut: number | null;
  fareBack: number | null;
  effectiveDate: string | null; // tariff effective date, YYYY-MM-DD
  sourceUrl: string | null;
  verified: boolean;
}

/** v4: tolls for one stored route (keyed by routeId). Km and toll belong to
 *  the same path; plazas are the ones actually crossed on that route.
 *  fareOut/fareBack are null when the fare is NOT verified/entered — never
 *  0: saving an empty fare as 0 would make the UI show "Rs 0" for an
 *  unknown fare. tollTotalOut/Back sum KNOWN fares only; the UI recomputes
 *  from the plaza list and shows "fare not verified" when any fare is null. */
export interface RouteTollRow {
  routeId: string; // key, e.g. "chichawatni--lahore"
  plazas: Array<{ plazaId: string; name: string; fareOut: number | null; fareBack: number | null; verified: boolean; estimated?: boolean }>;
  tollTotalOut: number;
  tollTotalBack: number;
  asOf: string; // YYYY-MM-DD
  source: string;
}

/** v4: usage counts driving most-used-first search ordering. */
export interface PlaceUsageRow {
  placeId: string; // key
  count: number;
  lastUsed: string; // ISO
}

/** v5 (2026-11-24): photos attached to a trip (deal proof, meter photo).
 *  Stored as a Blob in its own table, LOCAL ONLY — never synced (a photo
 *  would blow the 1 MB Firestore doc limit). The row survives app updates
 *  and is deleted with its trip (the UI deletes both together). */
export interface TripAttachmentRow {
  id: string;
  tripId: string;
  name: string; // file name, or "Photo"
  addedAt: string; // ISO
  data: Blob;
}

/** v6 (2026-11-25): the SYNCED copy of a trip photo. The local Blob stays
 *  in tripAttachments (never synced); this row carries the same photo as a
 *  base64 data URL so it fits in a Firestore document (1 MB limit) and
 *  syncs to the owner's other devices. Same id as the tripAttachments row
 *  it mirrors, so the two tables never double-count a photo. */
export interface TripPhotoSyncRow {
  id: string;
  tripId: string;
  name: string;
  addedAt: string; // ISO
  dataUrl: string; // data:image/jpeg;base64,...
  updatedAt: string; // ISO — the sync stamp (rowStamp)
}

/** v7 (2026-11-27): teach mode — answers the user taught the helper
 *  ("Ye sawal samajh nahi aaya — iska jawab kya hona chahiye?").
 *  `question` is stored NORMALISED (see normalizeMessage in
 *  assistant.ts), so "Train kr skta ho khud ko?" and "train kar sakta
 *  ho khud ko" are the same key. Plain JSON, so it syncs and backs up
 *  like any other table. One row per question: re-teaching the same
 *  question updates the answer instead of adding a duplicate. */
export interface TaughtAnswerRow {
  id: string;
  question: string; // normalised question
  answer: string; // the user's taught answer, verbatim
  createdAt: string; // ISO
  updatedAt: string; // ISO — the sync stamp (rowStamp)
}

export interface MetaRow {
  id: string;
  value: string;
}

export class CarDB extends Dexie {
  settings!: Table<SettingsRow, string>;
  cars!: Table<CarRow, string>;
  trips!: Table<TripRow, string>;
  expenses!: Table<ExpenseRow, string>;
  settlements!: Table<SettlementRow, string>;
  settlementEdits!: Table<SettlementEditRow, string>;
  routeOverrides!: Table<RouteOverrideRow, string>;
  placesCustom!: Table<CustomPlaceRow, string>;
  meta!: Table<MetaRow, string>;
  drivers!: Table<DriverRow, string>;
  placeAliases!: Table<PlaceAliasRow, string>;
  tollPlazas!: Table<TollPlazaRow, string>;
  routeTolls!: Table<RouteTollRow, string>;
  placeUsage!: Table<PlaceUsageRow, string>;
  tripAttachments!: Table<TripAttachmentRow, string>;
  tripPhotoSync!: Table<TripPhotoSyncRow, string>;
  taughtAnswers!: Table<TaughtAnswerRow, string>;

  constructor(name = "car-calculator") {
    super(name);
    // v1: base schema
    this.version(1).stores({
      settings: "id",
      cars: "id, name",
      trips: "id, date, carId",
      expenses: "id, date, carId",
      settlements: "id, startDate, endDate, carId",
      settlementEdits: "id, settlementId",
      routeOverrides: "routeId",
      placesCustom: "id, name",
      meta: "id",
    });
    // v2: index trips/expenses by date+car for settlement filters; add updatedAt
    this.version(2).stores({
      settings: "id",
      cars: "id, name",
      trips: "id, date, carId, [date+carId]",
      expenses: "id, date, carId, [date+carId]",
      settlements: "id, startDate, endDate, carId",
      settlementEdits: "id, settlementId",
      routeOverrides: "routeId",
      placesCustom: "id, name",
      meta: "id",
    }).upgrade(async (tx) => {
      // v1 -> v2: backfill updatedAt on trips that lack it (populated-DB migration)
      const trips = await tx.table("trips").toArray();
      for (const t of trips) {
        if (!t.updatedAt) await tx.table("trips").update(t.id, { updatedAt: t.createdAt ?? new Date().toISOString() });
      }
    });
    // v3: index settlements.createdAt (H7 hostile test caught orderBy on a
    // non-indexed field throwing, so the saved-settlements list never loaded
    // and settled trips looked "not yet settled" — a double-settle risk).
    this.version(3).stores({
      settings: "id",
      cars: "id, name",
      trips: "id, date, carId, [date+carId]",
      expenses: "id, date, carId, [date+carId]",
      settlements: "id, startDate, endDate, carId, createdAt",
      settlementEdits: "id, settlementId",
      routeOverrides: "routeId",
      placesCustom: "id, name",
      meta: "id",
    });
    // v4: NEW tables only — drivers, placeAliases, tollPlazas, routeTolls,
    // placeUsage. Every v3 table keeps its exact v3 schema. The upgrade
    // deliberately touches NO v3 row: new tables start empty, old rows stay
    // byte-identical (trips are snapshots; old stored numbers are never
    // recomputed). Settings rows keep driverPct for compat; ratePerKm /
    // ratePerKmSetOn / avgKmpl / avgKmplSetOn are only set on fresh rows
    // or by the UI going forward (never by the migration itself).
    this.version(4).stores({
      settings: "id",
      cars: "id, name",
      trips: "id, date, carId, [date+carId]",
      expenses: "id, date, carId, [date+carId]",
      settlements: "id, startDate, endDate, carId, createdAt",
      settlementEdits: "id, settlementId",
      routeOverrides: "routeId",
      placesCustom: "id, name",
      meta: "id",
      drivers: "id, name",
      placeAliases: "id, placeId",
      tollPlazas: "id, name",
      routeTolls: "routeId",
      placeUsage: "placeId",
    }).upgrade(async () => {
      // No-op by design: Dexie creates the new (empty) tables from the
      // stores() definition above. No v3 row is read, written, or deleted.
    });
    // v5 (2026-11-24): NEW table only — tripAttachments (local-only trip
    // photos). Every v4 table keeps its exact v4 schema; the upgrade
    // touches NO v4 row.
    this.version(5).stores({
      settings: "id",
      cars: "id, name",
      trips: "id, date, carId, [date+carId]",
      expenses: "id, date, carId, [date+carId]",
      settlements: "id, startDate, endDate, carId, createdAt",
      settlementEdits: "id, settlementId",
      routeOverrides: "routeId",
      placesCustom: "id, name",
      meta: "id",
      drivers: "id, name",
      placeAliases: "id, placeId",
      tollPlazas: "id, name",
      routeTolls: "routeId",
      placeUsage: "placeId",
      tripAttachments: "id, tripId",
    }).upgrade(async () => {
      // No-op by design: Dexie creates the new (empty) table. No v4 row
      // is read, written, or deleted.
    });
    // v6 (2026-11-25): NEW table only — tripPhotoSync (synced base64 copy
    // of a trip photo; the Blob stays local in tripAttachments). Every v5
    // table keeps its exact v5 schema; the upgrade touches NO v5 row.
    this.version(6).stores({
      settings: "id",
      cars: "id, name",
      trips: "id, date, carId, [date+carId]",
      expenses: "id, date, carId, [date+carId]",
      settlements: "id, startDate, endDate, carId, createdAt",
      settlementEdits: "id, settlementId",
      routeOverrides: "routeId",
      placesCustom: "id, name",
      meta: "id",
      drivers: "id, name",
      placeAliases: "id, placeId",
      tollPlazas: "id, name",
      routeTolls: "routeId",
      placeUsage: "placeId",
      tripAttachments: "id, tripId",
      tripPhotoSync: "id, tripId",
    }).upgrade(async () => {
      // No-op by design: Dexie creates the new (empty) table. No v5 row
      // is read, written, or deleted.
    });
    // v7 (2026-11-27): NEW table only — taughtAnswers (teach mode:
    // question → answer pairs the user taught the helper). Every v6
    // table keeps its exact v6 schema; the upgrade touches NO v6 row.
    this.version(7).stores({
      settings: "id",
      cars: "id, name",
      trips: "id, date, carId, [date+carId]",
      expenses: "id, date, carId, [date+carId]",
      settlements: "id, startDate, endDate, carId, createdAt",
      settlementEdits: "id, settlementId",
      routeOverrides: "routeId",
      placesCustom: "id, name",
      meta: "id",
      drivers: "id, name",
      placeAliases: "id, placeId",
      tollPlazas: "id, name",
      routeTolls: "routeId",
      placeUsage: "placeId",
      tripAttachments: "id, tripId",
      tripPhotoSync: "id, tripId",
      taughtAnswers: "id, question",
    }).upgrade(async () => {
      // No-op by design: Dexie creates the new (empty) table. No v6 row
      // is read, written, or deleted.
    });
  }
}

/** The ACTIVE database (2026-12-13, account-separate round).
 *  Each signed-in email keeps its records in its own Dexie database, so
 *  one account's data is never shown to, merged into, or synced to
 *  another account (see lib/accounts.ts for which database is active and
 *  why). `db` is a live binding: every module that imports it reads the
 *  account database that is active right now. Switching never deletes or
 *  closes anything — the other databases stay on the phone untouched.
 *  The schema (SCHEMA_VERSION 7) is identical in every database. */
export const LEGACY_DB_NAME = "car-calculator";
const openDbs = new Map<string, CarDB>();
/** The CarDB for a database name (one shared instance per name). */
export function dbByName(name: string): CarDB {
  let d = openDbs.get(name);
  if (!d) { d = new CarDB(name); openDbs.set(name, d); }
  return d;
}
export let db: CarDB = dbByName(LEGACY_DB_NAME);
/** Make `name` the active database. Only lib/accounts.ts calls this. */
export function setActiveDb(name: string): CarDB {
  db = dbByName(name);
  return db;
}
export function activeDbName(): string { return db.name; }

export function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export async function getSettings(): Promise<SettingsRow> {
  const s = await db.settings.get("app");
  if (s) return s;
  const fresh: SettingsRow = {
    id: "app", petrolPricePerLitre: null, petrolPriceSetOn: null, petrolStaleDays: 7,
    driverPct: null, defaultCarId: null, lastBackupAt: null, persistenceGranted: null,
    ratePerKm: null, ratePerKmSetOn: null,
    avgKmpl: null, avgKmplSetOn: null,
    carGivenOn: "2026-10-24",
    odoGivenKm: null, odoLatestKm: null, odoLatestSetOn: null,
    updatedAt: null,
    drivingMode: "driver", selfModeSince: null,
  };
  await db.settings.put(fresh);
  return fresh;
}

export async function requestPersistence(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null;
    const granted = await navigator.storage.persist();
    await db.settings.update("app", { persistenceGranted: granted });
    return granted;
  } catch {
    return null;
  }
}

/** Days since a YYYY-MM-DD date (null when no date). */
export function daysSince(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const then = new Date(dateStr + "T00:00:00");
  if (Number.isNaN(then.getTime())) return null;
  return Math.floor((Date.now() - then.getTime()) / 86400000);
}
