/** One phone, several accounts — every email keeps its OWN data
 *  (2026-12-13, Rehan: "har email ka data alag alag hona chahiye, sync
 *  or save").
 *
 *  HOW: each account has its own Dexie database on the phone, with the
 *  same schema (SCHEMA_VERSION 7 — no schema change). Cloud data was
 *  already per account (Firestore users/{uid}/...), so a database only
 *  ever syncs with the cloud of the account it belongs to.
 *
 *  WHICH DATABASE:
 *  - "car-calculator" (LEGACY_DB): the database every phone had before
 *    this change. It belongs to ONE account, written in its own meta as
 *    "account:owner". Untagged, its owner is the account it already
 *    synced with ("sync:uid" — on Rehan's phone, his own account), else
 *    the FIRST account that signs in on this phone. Its rows never move
 *    and are never copied into any other account.
 *  - "car-calculator-u-<uid>": every other account. Starts empty on this
 *    phone; its own cloud data downloads into it on the first sync.
 *  - "car-calculator-guest" (GUEST_DB): signed-out use AFTER the legacy
 *    database has an owner (e.g. after logging out). The owner's records
 *    are hidden while signed out — never deleted — and come back on the
 *    next sign-in. Anything added while signed out stays in the guest
 *    space; at the next sign-in the app ASKS whether to add it to that
 *    account (never automatic). Before anyone has signed in, signed-out
 *    use is the unclaimed legacy database itself (it becomes the first
 *    account's, as above).
 *
 *  Logging out never deletes a database or a row. Tombstones, undo,
 *  safety copies, the sync state and the backup chip all live inside each
 *  database (meta + settings), so they are per account automatically.
 */
import Dexie from "dexie";
import { laterThan } from "./tombstones";
import { activeDbName, dbByName, LEGACY_DB_NAME, setActiveDb, type CarDB } from "./db";

export const LEGACY_DB = LEGACY_DB_NAME;
export const GUEST_DB = "car-calculator-guest";
export const ACCOUNT_DB_PREFIX = "car-calculator-u-";
export const OWNER_META = "account:owner";
export const EMAIL_META = "account:email";
/** localStorage: the database open last time (opened at start, before
 *  the login is known, so the right records show at once — offline too). */
export const ACTIVE_DB_KEY = "carapp.activeDb";
/** localStorage: accounts seen on this phone (uid + email), for the list. */
export const KNOWN_ACCOUNTS_KEY = "carapp.accounts";
/** localStorage: guest-attach answers ("keep separate"), per account. */
export const GUEST_DECLINED_KEY = "carapp.guestDeclined";

export function accountDbName(uid: string): string {
  return ACCOUNT_DB_PREFIX + uid.replace(/[^A-Za-z0-9_-]/g, "_");
}

export function isAppDbName(name: string | null | undefined): name is string {
  return !!name && (name === LEGACY_DB || name === GUEST_DB || (name.startsWith(ACCOUNT_DB_PREFIX) && name.length > ACCOUNT_DB_PREFIX.length));
}

function ls(): Storage | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}

/** Open the database used last time (call once, before the first render). */
export function bootActiveDb(): string {
  const last = ls()?.getItem(ACTIVE_DB_KEY) ?? null;
  if (isAppDbName(last) && last !== activeDbName()) setActiveDb(last);
  return activeDbName();
}

/** Owner of the legacy database: its tag, else the account it already
 *  synced with, else null (nobody has signed in on this phone yet). */
export async function legacyOwner(): Promise<string | null> {
  const legacy = dbByName(LEGACY_DB);
  return (await legacy.meta.get(OWNER_META))?.value ?? (await legacy.meta.get("sync:uid"))?.value ?? null;
}

/** Which database belongs to this login (null = signed out). Claims the
 *  untagged legacy database for the first account that signs in. */
export async function resolveDbFor(uid: string | null): Promise<string> {
  const legacy = dbByName(LEGACY_DB);
  return legacy.transaction("rw", legacy.meta, async () => {
    const tag = (await legacy.meta.get(OWNER_META))?.value ?? null;
    const owner = tag ?? (await legacy.meta.get("sync:uid"))?.value ?? null;
    if (uid === null) return owner ? GUEST_DB : LEGACY_DB;
    if (!owner || owner === uid) {
      if (tag !== uid) await legacy.meta.put({ id: OWNER_META, value: uid });
      return LEGACY_DB;
    }
    return accountDbName(uid);
  });
}

/** True when the ACTIVE database belongs to `uid` — checked before every
 *  sync, so a database can only ever sync with its own account's cloud. */
export async function activeDbOwnedBy(uid: string): Promise<boolean> {
  const name = activeDbName();
  if (name === GUEST_DB) return false;
  const owner = (await dbByName(name).meta.get(OWNER_META))?.value ?? null;
  if (name === LEGACY_DB) return owner === uid;
  return name === accountDbName(uid) && (owner === null || owner === uid);
}

type Listener = (name: string) => void;
const listeners = new Set<Listener>();
/** The app re-mounts on every switch, so no screen keeps showing (or
 *  writing) the previous account's records. */
export function onActiveDbChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Make `name` the active database (tagging it for `user`), remember it
 *  for the next start, and tell the app to re-mount. */
export async function switchActiveDb(name: string, user: { uid: string; email: string | null } | null): Promise<void> {
  const d = dbByName(name);
  if (user && name !== GUEST_DB) {
    const tag = (await d.meta.get(OWNER_META))?.value ?? null;
    if (!tag) await d.meta.put({ id: OWNER_META, value: user.uid });
    if (user.email) await d.meta.put({ id: EMAIL_META, value: user.email });
  }
  setActiveDb(name);
  try { ls()?.setItem(ACTIVE_DB_KEY, name); } catch { /* storage unavailable */ }
  if (user) rememberAccount(user, name);
  for (const fn of [...listeners]) fn(name);
}

/** Pick the database for this login state; returns true when it CHANGED
 *  (the app re-mounts — the caller should stop there). */
export async function enterAccount(user: { uid: string; email: string | null } | null): Promise<boolean> {
  const target = await resolveDbFor(user?.uid ?? null);
  if (user && target !== GUEST_DB) {
    const d = dbByName(target);
    if (user.email && (await d.meta.get(EMAIL_META))?.value !== user.email) await d.meta.put({ id: EMAIL_META, value: user.email });
    if (!(await d.meta.get(OWNER_META))) await d.meta.put({ id: OWNER_META, value: user.uid });
    rememberAccount(user, target);
  }
  if (target === activeDbName()) {
    try { ls()?.setItem(ACTIVE_DB_KEY, target); } catch { /* ignore */ }
    return false;
  }
  await switchActiveDb(target, user);
  return true;
}

export interface KnownAccount { uid: string; email: string | null; db: string }
export function knownAccounts(): KnownAccount[] {
  try {
    const v = JSON.parse(ls()?.getItem(KNOWN_ACCOUNTS_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((a) => a && typeof a.uid === "string") : [];
  } catch { return []; }
}
function rememberAccount(user: { uid: string; email: string | null }, name: string): void {
  try {
    const list = knownAccounts().filter((a) => a.uid !== user.uid);
    list.unshift({ uid: user.uid, email: user.email, db: name });
    ls()?.setItem(KNOWN_ACCOUNTS_KEY, JSON.stringify(list.slice(0, 10)));
  } catch { /* storage unavailable — the list is only a convenience */ }
}

// ---- Guest space → account (explicit, never automatic) -----------------

/** Tables carried over when the owner says "add to this account".
 *  Settings are NOT carried over (the account keeps its own). */
export const GUEST_TABLES = ["cars", "trips", "expenses", "settlements", "settlementEdits", "routeOverrides", "placesCustom", "drivers", "placeAliases", "tripAttachments", "tripPhotoSync", "taughtAnswers"] as const;

const ID_FIELD: Record<string, string> = { routeOverrides: "routeId" };
const COLLECTION: Record<string, string> = { tripPhotoSync: "tripPhotos" };

/** Records waiting in the guest space (0 when it was never used). */
export async function guestRecordCount(): Promise<number> {
  if (!(await Dexie.exists(GUEST_DB))) return 0;
  const g = dbByName(GUEST_DB);
  let n = 0;
  for (const t of GUEST_TABLES) n += await g.table(t).count();
  return n;
}

/** Should the "add guest records to this account?" question show? */
export async function guestOfferFor(uid: string): Promise<number> {
  if (activeDbName() === GUEST_DB) return 0;
  const n = await guestRecordCount();
  if (!n) return 0;
  try {
    const declined = JSON.parse(ls()?.getItem(GUEST_DECLINED_KEY) ?? "{}");
    if (declined?.[uid] === n) return 0;
  } catch { /* ask */ }
  return n;
}

/** "Keep separate": don't ask again for this account until the guest
 *  space changes. Nothing is moved or deleted. */
export function declineGuest(uid: string, count: number): void {
  try {
    const declined = JSON.parse(ls()?.getItem(GUEST_DECLINED_KEY) ?? "{}") || {};
    declined[uid] = count;
    ls()?.setItem(GUEST_DECLINED_KEY, JSON.stringify(declined));
  } catch { /* ignore */ }
}

/** "Add to this account": copy every guest record into `target` (a row
 *  the account already has with the same id keeps the newer copy), mark
 *  each copied row restored (so an old delete in this account cannot
 *  remove it on the next sync), then — only after every row is verified
 *  in the account — empty the guest space. `beforeCopy` takes a safety
 *  copy of the account first. Returns how many records were added. */
export async function attachGuestTo(target: CarDB, beforeCopy?: () => Promise<void>): Promise<number> {
  if (target.name === GUEST_DB) return 0;
  const g = dbByName(GUEST_DB);
  const rows: Record<string, any[]> = {};
  let total = 0;
  for (const t of GUEST_TABLES) { rows[t] = await g.table(t).toArray(); total += rows[t].length; }
  if (!total) return 0;
  if (beforeCopy) { try { await beforeCopy(); } catch { /* storage full — copy anyway, nothing is deleted until verified */ } }
  const stamp = (r: any) => String(r?.updatedAt ?? r?.createdAt ?? r?.addedAt ?? r?.at ?? "");
  const restored: Array<{ id: string; value: string }> = [];
  await target.transaction("rw", [...GUEST_TABLES.map((t) => target.table(t)), target.meta], async () => {
    for (const t of GUEST_TABLES) {
      const f = ID_FIELD[t] ?? "id";
      for (const r of rows[t]) {
        const cur = await target.table(t).get(r[f]);
        if (cur && stamp(cur) > stamp(r)) continue;
        await target.table(t).put(r);
        if (t !== "tripAttachments") {
          const c = COLLECTION[t] ?? t;
          const del = (await target.meta.get(`deleted:${c}:${r[f]}`))?.value;
          if (del) restored.push({ id: `restored:${c}:${r[f]}`, value: laterThan(del) });
        }
      }
    }
    if (restored.length) await target.meta.bulkPut(restored);
  });
  // Verify, then empty the guest space (its settings row stays).
  for (const t of GUEST_TABLES) {
    const f = ID_FIELD[t] ?? "id";
    for (const r of rows[t]) if (!(await target.table(t).get(r[f]))) throw new Error(`guest record missing after copy: ${t}`);
  }
  await g.transaction("rw", GUEST_TABLES.map((t) => g.table(t)), async () => {
    for (const t of GUEST_TABLES) await g.table(t).clear();
  });
  return total;
}
