/** Offline place search, modelled on the useful parts of Google Maps
 *  autocomplete: relevance first (exact > prefix > word-prefix >
 *  contains > spelling-tolerant fuzzy), then prominence (city/town
 *  before village), then proximity to Chichawatni, then the owner's
 *  own usage. Pure module, no UI/network imports. */

export interface SearchablePlace {
  id: string;
  name: string;
  aliases?: string[];
  category?: string;
  type?: string;
  district?: string | null;
  tehsil?: string | null;
  lat?: number;
  lon?: number;
}

export interface SearchOptions {
  /** Proximity bias origin (Chichawatni in the app). */
  origin?: { lat: number; lon: number } | null;
  /** Owner usage counts by place id (personalisation, last tie-break). */
  usage?: Map<string, number> | Record<string, number>;
  /** Restrict to these place types (e.g. ["city", "town"] for Cities). */
  categories?: string[];
  /** Restrict to these ids (Recent chip), preserving id order when the
   *  query is empty. */
  ids?: string[];
  /** Straight-line proximity cap in km (Nearby chip pre-filter). */
  maxDistanceKm?: number;
  /** Recent/favourite ids: a small personalisation boost inside the
   *  relevance tier (Maps does the same with saved/recent places), so
   *  the owner's own popular name is findable by its short form. */
  boostIds?: string[];
}

/** Roman Urdu phonetic fold: the spellings the owner actually types for
 *  the same sound collapse to one form, Maps-style ("multaan", "mulltan"
 *  and "multann" are all "multan"; "qasur" is "kasur"; "wehari" is
 *  "vehari"). Applied to BOTH the query and every indexed name inside
 *  normalise, so a folded-equal spelling scores as an exact match
 *  instead of scraping into the fuzzy tier tied with villages.
 *  Digits are untouched — Chak numbers are identity, not spelling. */
function phoneticFold(s: string): string {
  return s
    .replace(/ph/g, "f")
    .replace(/q/g, "k")
    .replace(/z/g, "j")
    .replace(/v/g, "w")
    // c -> k, but the "ch" digraph (Chak, Chichawatni) is one sound.
    .replace(/c(?!h)/g, "k")
    .replace(/aa/g, "a")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/ai/g, "e")
    .replace(/au/g, "o")
    .replace(/ou/g, "o")
    // Doubled letters are the commonest typing slip (ll, nn, tt...).
    .replace(/([a-z])\1+/g, "$1");
}

/** Normalise: lowercase, strip diacritics, collapse separators, expand chak
 *  forms, then phonetic-fold Roman Urdu spelling variants.
 *  "Chak 123 9L" -> "chak 123 9l"; "123/9-L" -> "123 9 l"; "Chicha Watni" -> "chicha watni". */
export function normalise(q: string): string {
  return phoneticFold(
    q
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\b(chak|chk)\b/g, "chak")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

/** Split a normalised string into tokens, splitting digit/letter runs too:
 *  "1239l" -> ["123", "9", "l"]; "9l" -> ["9", "l"]. */
export function tokenise(norm: string): string[] {
  const out: string[] = [];
  for (const part of norm.split(" ")) {
    if (!part) continue;
    const pieces = part.match(/[a-z]+|[0-9]+/g);
    if (pieces) out.push(...pieces);
    else out.push(part);
  }
  return out;
}

/** Damerau-Levenshtein (optimal string alignment): a swapped pair of
 *  letters costs 1, so the common typing slip "multna" is distance 1
 *  from "multan", not 2. */
function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const rows: number[][] = [Array.from({ length: b.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        rows[i - 1][j] + 1,
        cur[j - 1] + 1,
        rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        cur[j] = Math.min(cur[j], rows[i - 2][j - 2] + 1);
      }
    }
    rows.push(cur);
  }
  return rows[a.length][b.length];
}

export interface SearchHit<T> {
  item: T;
  score: number;
  /** The name/alias that produced the best score (for highlight/"also"). */
  matchedText: string;
  /** Straight-line km from the search origin, when both have coords. */
  distanceKm: number | null;
  usage: number;
}

/** Place-type rank (prominence): famous places first. A city beats a
 *  town beats a village at equal relevance — "pindi" must find
 *  Rawalpindi (alias "Pindi"), not a village literally called Pindi. */
export function placeTypeRank(category?: string): number {
  switch ((category ?? "").toLowerCase()) {
    case "city": return 0;
    case "town": return 1;
    case "village": return 2;
    case "suburb": return 3;
    case "neighbourhood": return 4;
    case "hamlet": return 5;
    case "airport": return 6;
    default: return 7;
  }
}

function effectiveCategory(p: SearchablePlace): string {
  return p.category ?? p.type ?? "";
}

function straightKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371;
  const p1 = (a.lat * Math.PI) / 180;
  const p2 = (b.lat * Math.PI) / 180;
  const dp = ((b.lat - a.lat) * Math.PI) / 180;
  const dl = ((b.lon - a.lon) * Math.PI) / 180;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Shared hit order: relevance tier, prominence, proximity, usage, name.
 *  Used by searchPlaces and any App-level wrapper so the picker can
 *  never re-sort its way back to the old confusing order. */
export function compareSearchHits<T extends SearchablePlace>(a: SearchHit<T>, b: SearchHit<T>): number {
  return (
    b.score - a.score ||
    placeTypeRank(effectiveCategory(a.item)) - placeTypeRank(effectiveCategory(b.item)) ||
    (a.distanceKm ?? Number.POSITIVE_INFINITY) - (b.distanceKm ?? Number.POSITIVE_INFINITY) ||
    b.usage - a.usage ||
    a.item.name.localeCompare(b.item.name)
  );
}

/** Precomputed index per places array (WeakMap: same array reused across
 *  keystrokes, so normalise/tokenise run once, not once per query). */
interface IndexedPlace<T> { item: T; names: string[]; rawNames: string[]; tokens: string[][] }
const indexCache = new WeakMap<object, IndexedPlace<any>[]>();

function indexPlaces<T extends SearchablePlace>(places: T[]): IndexedPlace<T>[] {
  const hit = indexCache.get(places);
  if (hit) return hit as IndexedPlace<T>[];
  const indexed: IndexedPlace<T>[] = places.map((p) => {
    const rawNames = [p.name, ...(p.aliases ?? [])];
    const names = rawNames.map(normalise);
    return { item: p, names, rawNames, tokens: names.map(tokenise) };
  });
  indexCache.set(places, indexed);
  return indexed;
}

function usageOf(options: SearchOptions, id: string): number {
  if (!options.usage) return 0;
  return options.usage instanceof Map ? options.usage.get(id) ?? 0 : options.usage[id] ?? 0;
}

function distanceOf<T extends SearchablePlace>(options: SearchOptions, item: T): number | null {
  const o = options.origin;
  if (!o || !item.lat || !item.lon) return null;
  return Math.round(straightKm(o, { lat: item.lat, lon: item.lon }) * 10) / 10;
}

/** Score one normalised name/alias against the query. Tiers:
 *  exact 100 > prefix 90 > word-prefix 80 > contains 70 > fuzzy 50.
 *  Small fractions keep shorter/closer matches ahead inside a tier. */
function scoreName(q: string, qtokens: string[], nn: string, ntokens: string[]): number {
  if (!nn) return -1;
  if (nn === q) return 100;
  if (nn.startsWith(q)) return 90 - Math.min(4, (nn.length - q.length) / 10);
  const allWordPrefix = qtokens.every((qt) => ntokens.some((nt) => nt.startsWith(qt)));
  if (allWordPrefix) return 80 - Math.min(4, Math.max(0, ntokens.length - qtokens.length));
  if (nn.includes(q)) return 70 - Math.min(4, nn.indexOf(q) / 5);
  // Joined-number form: "11212l" typed without separators must still
  // find "Chak No 112/12.L" (tokens chak/no/112/12/l). Compare the
  // separator-free forms; only for queries carrying a digit, so plain
  // word queries never take this path.
  if (/\d/.test(q)) {
    const qj = qtokens.join("");
    if (qj.length >= 3 && ntokens.join("").includes(qj)) return 72;
  }
  // Spelling-tolerant tier: every query token must exact/prefix-match a
  // name token or be within a small edit distance of one. Alphabetic
  // tokens only, length >= 3 — numbers must match exactly (Chak numbers
  // are identity, not spelling). Cheap pre-filter before edit distance:
  // length within the threshold and a shared first/second letter (or a
  // transposed first pair), so "nultan", "multna" and "umltan" all
  // still reach "multan" without admitting half the seed to the
  // edit-distance loop. Edit allowance grows with word length: 1 for
  // short words, 2 for longer names.
  let worstEdit = 0;
  for (const qt of qtokens) {
    if (!/^[a-z]{3,}$/.test(qt)) return -1;
    if (ntokens.some((nt) => nt === qt || nt.startsWith(qt))) continue;
    const maxEdit = qt.length <= 4 ? 1 : 2;
    let best = Number.POSITIVE_INFINITY;
    for (const nt of ntokens) {
      if (!/^[a-z]+$/.test(nt)) continue;
      if (Math.abs(nt.length - qt.length) > maxEdit) continue;
      if (nt[0] !== qt[0] && nt[1] !== qt[1] && !(nt[0] === qt[1] && nt[1] === qt[0])) continue;
      best = Math.min(best, editDistance(qt, nt));
      if (best === 1) break;
    }
    if (best > maxEdit) return -1;
    worstEdit = Math.max(worstEdit, best);
  }
  return 50 - worstEdit;
}

export function searchPlaces<T extends SearchablePlace>(
  query: string,
  places: T[],
  limit = 20,
  options: SearchOptions = {},
): SearchHit<T>[] {
  const q = normalise(query);
  const idSet = options.ids ? new Set(options.ids) : null;
  const categorySet = options.categories ? new Set(options.categories.map((c) => c.toLowerCase())) : null;
  const eligible = (item: T): boolean => {
    if (idSet && !idSet.has(item.id)) return false;
    if (categorySet && !categorySet.has(effectiveCategory(item).toLowerCase())) return false;
    return true;
  };
  const makeHit = (item: T, score: number, matchedText: string): SearchHit<T> => ({
    item,
    score,
    matchedText,
    distanceKm: distanceOf(options, item),
    usage: usageOf(options, item.id),
  });
  const withinDistance = (hit: SearchHit<T>): boolean =>
    options.maxDistanceKm === undefined || (hit.distanceKm !== null && hit.distanceKm <= options.maxDistanceKm);

  if (!q) {
    // Empty query: Recent keeps its stored order; otherwise prominence,
    // then proximity, then usage (the picker's Cities/Nearby chips).
    const pool = places.filter(eligible);
    let hits = pool.map((item) => makeHit(item, 0, item.name)).filter(withinDistance);
    if (options.ids) {
      const order = new Map(options.ids.map((id, i) => [id, i]));
      hits.sort((a, b) => (order.get(a.item.id) ?? 0) - (order.get(b.item.id) ?? 0));
    } else {
      hits.sort(compareSearchHits);
    }
    return hits.slice(0, limit);
  }

  const qtokens = tokenise(q);
  const hits: SearchHit<T>[] = [];
  for (const p of indexPlaces(places)) {
    if (!eligible(p.item)) continue;
    let best = -1;
    let matchedText = p.item.name;
    for (let ni = 0; ni < p.names.length; ni++) {
      const score = scoreName(q, qtokens, p.names[ni], p.tokens[ni]);
      if (score > best) {
        best = score;
        matchedText = p.rawNames[ni];
        if (best >= 100) break;
      }
    }
    if (best >= 0) {
      let boosted = options.boostIds?.includes(p.item.id) ? best + 3 : best;
      // Prominence inside the score, Maps-style: a city/town prefix
      // match must not lose to a village that merely carries the word
      // as an exact alias (audit 2026-12-12). Small enough that a
      // relevance tier still wins (exact village 100 > fuzzy city 58).
      const cat = effectiveCategory(p.item).toLowerCase();
      if (cat === "city") boosted += 8;
      else if (cat === "town") boosted += 5;
      // Chak-number queries ("112", "chak 112") are ambiguous across
      // Punjab — dozens of Chak 112s exist. Like Maps, the nearby one
      // the owner means must outrank a far village literally named
      // "112" (audit 2026-12-12: "112" put a Faisalabad chak 149 km
      // away above Chak 112/12L 9 km from home).
      const numericQuery = qtokens.every((t) => /^[0-9]+$/.test(t) || t === "chak" || t === "no");
      if (numericQuery && options.origin && p.item.lat && p.item.lon) {
        const d = straightKm(options.origin, { lat: p.item.lat, lon: p.item.lon });
        if (d <= 15) boosted += 25;
        else if (d <= 30) boosted += 15;
        else if (d <= 60) boosted += 6;
      }
      const hit = makeHit(p.item, boosted, matchedText);
      if (withinDistance(hit)) hits.push(hit);
    }
  }
  hits.sort(compareSearchHits);
  return hits.slice(0, limit);
}
