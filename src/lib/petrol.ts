/** Automatic petrol price — the OGRA notified rate, fetched when the app
 *  opens (internet only; offline the stored price stays and the existing
 *  stale-price warning covers it).
 *
 *  FREE, no key, no signup, no server of ours — both endpoints are public
 *  JSON that parse OGRA notifications, verified live 2026-11-23:
 *  - Primary:  https://oilprices.pk/api/latest
 *    { effectiveDate: "2026-11-21", products: [{ product: "Motor Spirit
 *    (Petrol)", pricePkr: 322, unit: "litre" }, ...] }
 *    CORS: Access-Control-Allow-Origin: * (verified) — the app can fetch
 *    it straight from the browser. CC BY 4.0.
 *  - Fallback: https://api2.autoones.com/api/fuel-prices
 *    { prices: [{ fuel: "Petrol", slug: "petrol", price_pkr: 322,
 *    effective_date: "2026-11-23" }, ...] }
 *
 *  Both are INDEPENDENT third-party projects, not OGRA itself, and both
 *  disclaim any warranty — so the app NEVER trusts a fetched price
 *  blindly: it must pass the sanity band + date checks in
 *  isSanePetrolPrice, and the owner can always edit the price by hand.
 *  A failed fetch changes nothing. Old trips are snapshots and are never
 *  recomputed — only NEW quotes use the new price. */

export interface FetchedPetrolPrice {
  /** Rs per litre (OGRA national notified rate; a pump may add a small
   *  secondary-freight amount — the owner can still edit the price). */
  price: number;
  /** YYYY-MM-DD the rate took effect. */
  effectiveDate: string;
  /** Which endpoint supplied it ("oilprices.pk" | "autoones.com"). */
  source: string;
}

export const PETROL_PRICE_MIN = 150;
export const PETROL_PRICE_MAX = 600;

/** Petrol (Motor Spirit) out of an oilprices.pk /api/latest payload. */
export function parseOilPricesPayload(json: unknown): FetchedPetrolPrice | null {
  if (typeof json !== "object" || json === null) return null;
  const d = json as Record<string, unknown>;
  if (typeof d.effectiveDate !== "string") return null;
  if (!Array.isArray(d.products)) return null;
  for (const p of d.products as Record<string, unknown>[]) {
    if (typeof p !== "object" || p === null) continue;
    const name = typeof p.product === "string" ? p.product : "";
    // 2026-11-23 BUG (was live): /petrol/i matched "Liquefied Petroleum
    // Gas" (LPG, Rs 294.08/kg) because "Petroleum" contains "petrol" —
    // and LPG sits BEFORE Motor Spirit in the payload, so the app applied
    // the LPG price as the petrol price (saving showed 8,914 instead of
    // 7,792). Match the OGRA product name "Motor Spirit" — unique to
    // petrol in this feed.
    if (/motor spirit/i.test(name) && typeof p.pricePkr === "number") {
      return { price: p.pricePkr, effectiveDate: d.effectiveDate, source: "oilprices.pk" };
    }
  }
  return null;
}

/** Petrol out of an autoones /api/fuel-prices payload. */
export function parseAutoonesPayload(json: unknown): FetchedPetrolPrice | null {
  if (typeof json !== "object" || json === null) return null;
  const d = json as Record<string, unknown>;
  if (!Array.isArray(d.prices)) return null;
  for (const p of d.prices as Record<string, unknown>[]) {
    if (typeof p !== "object" || p === null) continue;
    if (p.slug === "petrol" && typeof p.price_pkr === "number" && typeof p.effective_date === "string") {
      return { price: p.price_pkr, effectiveDate: p.effective_date, source: "autoones.com" };
    }
  }
  return null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Sanity gate: a real number in a plausible band, a real YYYY-MM-DD date
 *  that is not in the future. Anything failing this is never applied. */
export function isSanePetrolPrice(fetched: FetchedPetrolPrice, todayIso: string): boolean {
  if (!Number.isFinite(fetched.price)) return false;
  if (fetched.price < PETROL_PRICE_MIN || fetched.price > PETROL_PRICE_MAX) return false;
  if (!DATE_RE.test(fetched.effectiveDate)) return false;
  const d = new Date(`${fetched.effectiveDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  if (fetched.effectiveDate > todayIso) return false;
  return true;
}

/** Apply only when the fetched rate is NEWER than the stored price's date
 *  and the price actually differs. A same-day re-check, an older rate, or
 *  the same price = no change (the stored price is already the latest).
 *  ONE exception (2026-11-23 self-heal): when the stored price itself came
 *  from the auto pipeline (storedSource set) and the fetched rate has the
 *  SAME effective date but a DIFFERENT price, re-apply — the stored value
 *  may be the 2026-11-23 LPG-parse bug (294.08 held with setOn
 *  2026-11-21). A manual price (source null) on the same date is never
 *  overwritten. */
export function shouldApplyPetrolPrice(
  fetched: FetchedPetrolPrice,
  storedPrice: number | null,
  storedSetOn: string | null,
  storedSource?: string | null,
): boolean {
  // LPG-misread repair (2026-11-23): the old /petrol/i parser stored the
  // LPG price 294.08 as the petrol price, and the old persist re-stamped
  // its setOn to the day it was touched — so the bad record can carry a
  // LATER date than the real rate and the date rules below would keep it
  // forever. An auto-applied 294.08 is therefore always repaired, whatever
  // its date. The bug could only ever produce 294.08 (only "Liquefied
  // Petroleum Gas" contains "petrol" in this feed). A manual price
  // (source null) is never touched by this clause.
  if (storedSource != null && storedPrice === 294.08 && fetched.price !== 294.08) return true;
  if (storedSetOn !== null && fetched.effectiveDate < storedSetOn) return false;
  if (storedSetOn !== null && fetched.effectiveDate === storedSetOn) {
    if (storedSource == null) return false;
    return storedPrice !== fetched.price;
  }
  if (storedPrice !== null && fetched.price === storedPrice) return false;
  return true;
}

async function fetchJson(url: string, timeoutMs: number, fetchImpl: typeof fetch): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Try the primary endpoint, then the fallback. Returns null on any
 *  failure (offline, timeout, bad payload, insane value) — the caller
 *  keeps the stored price. Never throws. */
export async function fetchLatestPetrolPrice(
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 5000,
  todayIso: string = new Date().toISOString().slice(0, 10),
): Promise<FetchedPetrolPrice | null> {
  const primary = parseOilPricesPayload(await fetchJson("https://oilprices.pk/api/latest", timeoutMs, fetchImpl));
  if (primary && isSanePetrolPrice(primary, todayIso)) return primary;
  const fallback = parseAutoonesPayload(await fetchJson("https://api2.autoones.com/api/fuel-prices", timeoutMs, fetchImpl));
  if (fallback && isSanePetrolPrice(fallback, todayIso)) return fallback;
  return null;
}
