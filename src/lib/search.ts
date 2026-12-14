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
  /** Parent city id for an area/landmark inside a city (places v3). */
  parentId?: string | null;
  /** Landmark kind (hospital, airport, market, university, station...). */
  kind?: string | null;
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
  /** Last time each place was picked (ISO string or epoch ms), from the
   *  placeUsage table. Picked in the last 30 days = small recency boost,
   *  Maps-style personalisation. Never outranks a better relevance tier. */
  lastUsed?: Map<string, string | number> | Record<string, string | number>;
  /** "Now" for the recency boost (tests pass a fixed clock). */
  now?: number;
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

const ROMAN: Record<string, string> = { i: "1", ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10" };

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
      // Glued chak forms: "chak12l" / "chk12" -> "chak 12l".
      .replace(/\b(chak|chuk|chk|chakk|chaak|chck)(?=\d)/g, "$1 ")
      // Roman Urdu spellings of Chak: chuk, chk, chakk, chaak.
      .replace(/\b(chak|chuk|chk|chakk|chaak|chck)\b/g, "chak")
      // "No" / "Number" before a chak number is noise: "Chak No 12/11-L"
      // = "Chak 12/11L". Only dropped when a digit follows.
      .replace(/\b(no|nmbr|number|num|nambar)\s+(?=\d)/g, "")
      // Housing phases/sectors in Roman numerals: "DHA Phase VI" = "DHA
      // Phase 6"; "Ph 6" = "Phase 6".
      .replace(/\b(phase|ph|sector|block)\s+(x|ix|viii|vii|vi|v|iv|iii|ii|i)\b/g,
        (_m, w: string, r: string) => `${w === "ph" ? "phase" : w} ${ROMAN[r]}`)
      .replace(/\bph\s*(?=\d)/g, "phase ")
      // Canal-colony suffixes: Left/Right = L/R ("12/11 Left" = "12/11L").
      .replace(/(\d)\s*(left)\b/g, "$1 l")
      .replace(/(\d)\s*(right)\b/g, "$1 r")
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
  /** Relevance tier of the best name/alias match (before boosts):
   *  exact | prefix | word | contains | number | fuzzy | suggest. "fuzzy"
   *  means the place was found despite a typo; "suggest" only comes from
   *  the Did-you-mean fallback. */
  tier: MatchTier;
}

export type MatchTier = "exact" | "prefix" | "word" | "contains" | "number" | "fuzzy" | "suggest";

/** Tier from a base (pre-boost) score — see scoreName. */
export function tierOf(base: number): MatchTier {
  if (base >= 100) return "exact";
  if (base >= 86) return "prefix";
  if (base >= 76) return "word";
  if (base === 72) return "number";
  if (base >= 66) return "contains";
  if (base >= 40) return "fuzzy";
  return "suggest";
}

/** Place-type rank (prominence): famous places first. A city beats a
 *  town beats a city area beats a village at equal relevance — "pindi"
 *  must find Rawalpindi (alias "Pindi"), not a village literally called
 *  Pindi, and "Gulberg" should offer Gulberg (Lahore) before a small
 *  village that happens to share the name. Proximity and the Chak-number
 *  boost still put the owner's nearby village first where it matters. */
export function placeTypeRank(category?: string): number {
  switch ((category ?? "").toLowerCase()) {
    case "city": return 0;
    case "town": return 1;
    case "airport": return 2;
    case "suburb": return 3;
    case "neighbourhood": return 4;
    case "landmark": return 5;
    case "village": return 6;
    case "hamlet": return 7;
    default: return 8;
  }
}

/** Result groups (Maps-style sections): cities/towns, places inside a
 *  city (areas, colonies, markets, hospitals, airports), villages. */
export type PlaceGroup = "city" | "area" | "village" | "other";

export function placeGroup(category?: string | null): PlaceGroup {
  switch ((category ?? "").toLowerCase()) {
    case "city":
    case "town":
      return "city";
    case "suburb":
    case "neighbourhood":
    case "quarter":
    case "airport":
    case "landmark":
      return "area";
    case "village":
    case "hamlet":
      return "village";
    default:
      return "other";
  }
}

export const PLACE_GROUP_LABEL: Record<PlaceGroup, string> = {
  city: "Cities & towns",
  area: "Areas in cities",
  village: "Villages",
  other: "Other places",
};

/** Short type word for the secondary line ("City", "Area", "Village",
 *  "Hospital"...). Landmarks show their kind. */
export function placeTypeLabel(p: { category?: string; type?: string; kind?: string | null }): string {
  const cat = (p.category ?? p.type ?? "").toLowerCase();
  const kind = (p.kind ?? "").trim();
  if (cat === "landmark" && kind) return kind.charAt(0).toUpperCase() + kind.slice(1);
  switch (cat) {
    case "city": return "City";
    case "town": return "Town";
    case "suburb":
    case "neighbourhood":
    case "quarter": return "Area";
    case "airport": return "Airport";
    case "village": return "Village";
    case "hamlet": return "Village";
    case "custom": return "Your place";
    case "landmark": return "Place";
    default: return cat ? cat.charAt(0).toUpperCase() + cat.slice(1) : "Place";
  }
}

/** Secondary line for a result row, Maps-style:
 *  "Area · Lahore · Lahore District · 207 km" collapses repeats, so
 *  Gulberg (Lahore) reads "Area in Lahore · 207 km" and a village reads
 *  "Village · Sahiwal · 18 km". `kmApprox` prefixes "~" (unverified
 *  route or straight-line fallback). */
export function secondaryLine(meta: {
  typeLabel: string;
  parentName?: string | null;
  district?: string | null;
  km?: number | null;
  kmApprox?: boolean;
}): string {
  const parts: string[] = [];
  const parent = (meta.parentName ?? "").trim();
  const district = (meta.district ?? "").trim();
  parts.push(parent ? `${meta.typeLabel} in ${parent}` : meta.typeLabel);
  if (district && district.toLowerCase() !== parent.toLowerCase()) parts.push(district);
  if (meta.km !== null && meta.km !== undefined && Number.isFinite(meta.km)) {
    parts.push(`${meta.kmApprox ? "~" : ""}${Math.round(meta.km)} km`);
  }
  return parts.join(" · ");
}

/** Group hits into ordered sections, keeping each section's hit order and
 *  ordering sections by their best hit (so the top result's section comes
 *  first, like Maps). Empty sections are dropped. */
export function groupHits<T extends SearchablePlace>(hits: SearchHit<T>[]): Array<{ group: PlaceGroup; label: string; hits: SearchHit<T>[] }> {
  const order: PlaceGroup[] = [];
  const by = new Map<PlaceGroup, SearchHit<T>[]>();
  for (const h of hits) {
    const g = placeGroup(effectiveCategory(h.item));
    if (!by.has(g)) { by.set(g, []); order.push(g); }
    by.get(g)!.push(h);
  }
  return order.map((g) => ({ group: g, label: PLACE_GROUP_LABEL[g], hits: by.get(g)! }));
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
interface IndexedPlace<T> { item: T; names: string[]; rawNames: string[]; tokens: string[][]; joined: string[]; contextFrom: number }
const indexCache = new WeakMap<object, IndexedPlace<any>[]>();

function indexPlaces<T extends SearchablePlace>(places: T[]): IndexedPlace<T>[] {
  const hit = indexCache.get(places);
  if (hit) return hit as IndexedPlace<T>[];
  const indexed: IndexedPlace<T>[] = places.map((p) => {
    const rawNames = [p.name, ...(p.aliases ?? [])];
    const names = rawNames.map(normalise);
    // Context name, Maps-style "Gulberg Lahore" / "A Block Vehari" /
    // "Harappa Sahiwal": the place name followed by its district, so the
    // owner can type the city after an area or village name. Scored a
    // little below the plain name; never shown as the matched text.
    const contextFrom = names.length;
    const district = normalise(p.district ?? "");
    if (district && !names[0].includes(district) && effectiveCategory(p) !== "city") {
      names.push(`${names[0]} ${district}`);
      rawNames.push(p.name);
    }
    return { item: p, names, rawNames, tokens: names.map(tokenise), joined: names.map((n) => n.replace(/ /g, "")), contextFrom };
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

/** Edit allowance for a typed word/string of this length: 1 for short
 *  words, 2 for normal names, 3 for long joined names. */
function editAllowance(len: number): number {
  if (len <= 4) return 1;
  if (len <= 10) return 2;
  return 3;
}

/** Score one normalised name/alias against the query. Tiers:
 *  exact 100 > prefix 90 > word-prefix 80 > contains 70 > fuzzy 50 >
 *  fuzzy-prefix 45. Small fractions keep shorter/closer matches ahead
 *  inside a tier. */
type Scored = [number, MatchTier];
const NO_MATCH: Scored = [-1, "suggest"];

function scoreName(q: string, qtokens: string[], qj: string, nn: string, ntokens: string[], nj: string, isAlias: boolean, allowFuzzy = true): Scored {
  if (!nn) return NO_MATCH;
  if (nn === q) return [100, "exact"];
  // Space-insensitive exact: "chicha watni" = "chichawatni".
  if (qj.length >= 4 && nj === qj) return [99, "exact"];
  if (nn.startsWith(q)) return [90 - Math.min(4, (nn.length - q.length) / 10), "prefix"];
  if (qj.length >= 4 && nj.startsWith(qj)) return [88 - Math.min(2, (nj.length - qj.length) / 10), "prefix"];
  // Word-prefix: every typed token starts a name token. A chak number
  // that is not the last typed token must match whole ("chak 12 l" is
  // Chak x/12L, never Chak 129 L); the last token may still be typing.
  const last = qtokens.length - 1;
  const allWordPrefix = qtokens.every((qt, i) => ntokens.some((nt) =>
    (i < last && /^[0-9]+$/.test(qt)) ? nt === qt : nt.startsWith(qt)));
  if (allWordPrefix) return [80 - Math.min(4, Math.max(0, ntokens.length - qtokens.length)), "word"];
  if (nn.includes(q)) {
    const at = nn.indexOf(q);
    // At a word start = a real "contains" hit. Mid-word ("okra" inside
    // "...nokranwala") is weak: it ranks below a one-typo city match.
    if (at === 0 || nn[at - 1] === " ") return [70 - Math.min(4, at / 5), "contains"];
    if (/\d/.test(q)) return [68, "contains"];
    return [47.5 - Math.min(2, at / 10), "contains"];
  }
  const hasDigit = /\d/.test(q);
  // Joined-number form: "11212l" typed without separators must still
  // find "Chak No 112/12.L" (tokens chak/no/112/12/l). Compare the
  // separator-free forms; only for queries carrying a digit, so plain
  // word queries never take this path.
  if (hasDigit) {
    if (qj.length >= 3 && nj.includes(qj)) return [72, "number"];
    // Numbers are identity, not spelling: no fuzzy for chak numbers.
    return NO_MATCH;
  }
  if (!allowFuzzy) return NO_MATCH;
  // Spelling-tolerant tier: every query token must exact/prefix-match a
  // name token or be within a small edit distance of one. Alphabetic
  // tokens only, length >= 3. Cheap pre-filter before edit distance:
  // length within the threshold and a shared first/second letter (or a
  // transposed first pair), so "nultan", "multna" and "umltan" all
  // still reach "multan" without admitting half the seed to the
  // edit-distance loop.
  let worstEdit = 0;
  let tokensOk = true;
  for (const qt of qtokens) {
    if (!/^[a-z]{3,}$/.test(qt)) { tokensOk = false; break; }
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
    if (best > maxEdit) { tokensOk = false; break; }
    worstEdit = Math.max(worstEdit, best);
  }
  // A typo match on the primary name beats one on an alias, and a name
  // with many extra words (junk aliases like "kmalyh pakstan") ranks
  // below a name the typed words cover fully.
  const penalty = (isAlias ? 1 : 0) + Math.min(3, 0.5 * Math.max(0, ntokens.length - qtokens.length));
  if (tokensOk) return [Math.max(40.5, 50 - worstEdit - penalty), "fuzzy"];
  // Whole-string fuzzy on the joined forms: catches a typo plus a
  // missing/extra space ("toba teksingh", "chichawtni", "faisl abad").
  if (qj.length >= 5 && (nj[0] === qj[0] || nj[1] === qj[1])) {
    const maxEdit = editAllowance(qj.length);
    if (Math.abs(nj.length - qj.length) <= maxEdit) {
      const d = editDistance(qj, nj);
      if (d <= maxEdit) return [Math.max(40.5, 49 - d - (isAlias ? 1 : 0)), "fuzzy"];
    }
    // Fuzzy prefix while still typing: "faslab" ~ "fesalab|ad".
    if (nj.length > qj.length && nj[0] === qj[0]) {
      const pre = qj.length <= 6 ? 1 : 2;
      const d = Math.min(
        editDistance(qj, nj.slice(0, qj.length)),
        editDistance(qj, nj.slice(0, qj.length + 1)),
        editDistance(qj, nj.slice(0, qj.length - 1)),
      );
      if (d <= pre) return [Math.max(40.5, 45 - d - (isAlias ? 1 : 0)), "fuzzy"];
    }
  }
  return NO_MATCH;
}

const DAY_MS = 24 * 3600 * 1000;

function lastUsedMs(options: SearchOptions, id: string): number | null {
  const lu = options.lastUsed;
  if (!lu) return null;
  const v = lu instanceof Map ? lu.get(id) : lu[id];
  if (v === undefined || v === null) return null;
  const ms = typeof v === "number" ? v : Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

/** Personalisation + proximity boost (Maps blends relevance, prominence,
 *  distance and the user's own history). Bounded small: never lifts a
 *  result across a relevance tier (tiers are 10 apart, max boost here is
 *  +7). */
function personalBoost<T extends SearchablePlace>(options: SearchOptions, item: T, distanceKm: number | null): number {
  let b = 0;
  const u = usageOf(options, item.id);
  if (u > 0) b += Math.min(3, Math.log2(1 + u));
  const lu = lastUsedMs(options, item.id);
  if (lu !== null) {
    const age = (options.now ?? Date.now()) - lu;
    if (age >= 0 && age <= 30 * DAY_MS) b += 2;
  }
  if (distanceKm !== null) {
    if (distanceKm <= 15) b += 2;
    else if (distanceKm <= 50) b += 1;
  }
  return b;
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
  const makeHit = (item: T, score: number, matchedText: string, tier: MatchTier): SearchHit<T> => ({
    item,
    score,
    matchedText,
    distanceKm: distanceOf(options, item),
    usage: usageOf(options, item.id),
    tier,
  });
  const withinDistance = (hit: SearchHit<T>): boolean =>
    options.maxDistanceKm === undefined || (hit.distanceKm !== null && hit.distanceKm <= options.maxDistanceKm);

  if (!q) {
    // Empty query: Recent keeps its stored order; otherwise prominence,
    // then proximity, then usage (the picker's Cities/Nearby chips).
    const pool = places.filter(eligible);
    let hits = pool.map((item) => makeHit(item, 0, item.name, "exact")).filter(withinDistance);
    if (options.ids) {
      const order = new Map(options.ids.map((id, i) => [id, i]));
      hits.sort((a, b) => (order.get(a.item.id) ?? 0) - (order.get(b.item.id) ?? 0));
    } else {
      hits.sort(compareSearchHits);
    }
    return hits.slice(0, limit);
  }

  const qtokens = tokenise(q);
  const qj = q.replace(/ /g, "");
  const numericQuery = qtokens.every((t) => /^[0-9]+$/.test(t) || t === "chak" || t === "no");
  const indexed = indexPlaces(places);
  // Two passes for speed: the typo-tolerant tiers (edit distance) are the
  // expensive part. When the cheap pass already fills the list with
  // word-prefix-or-better matches (base >= 76), no typo match (max ~70
  // after boosts) could rank among them, so the fuzzy pass is skipped.
  const first = runPass(false);
  if (first.filter((h) => h.base >= 76).length >= limit) {
    return finish(first);
  }
  return finish(runPass(true));

  function finish(list: Array<SearchHit<T> & { base: number }>): SearchHit<T>[] {
    const out = list.map(({ base: _b, ...h }) => h as SearchHit<T>);
    out.sort(compareSearchHits);
    return out.slice(0, limit);
  }

  function runPass(allowFuzzy: boolean): Array<SearchHit<T> & { base: number }> {
  const hits: Array<SearchHit<T> & { base: number }> = [];
  for (const p of indexed) {
    if (!eligible(p.item)) continue;
    let best = -1;
    let bestTier: MatchTier = "suggest";
    let matchedText = p.item.name;
    for (let ni = 0; ni < p.names.length; ni++) {
      let [score, tier] = scoreName(q, qtokens, qj, p.names[ni], p.tokens[ni], p.joined[ni], ni > 0, allowFuzzy);
      // Context name only counts when the query needs it (has more
      // words than the name alone), so "gulberg" never double-scores.
      if (ni >= p.contextFrom) {
        if (qtokens.length <= p.tokens[0].length || score < 0) continue;
        score -= 2;
      }
      if (score > best) {
        best = score;
        bestTier = tier;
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
      if (numericQuery && options.origin && p.item.lat && p.item.lon) {
        const d = straightKm(options.origin, { lat: p.item.lat, lon: p.item.lon });
        if (d <= 15) boosted += 25;
        else if (d <= 30) boosted += 15;
        else if (d <= 60) boosted += 6;
      }
      const hit = { ...makeHit(p.item, boosted, matchedText, bestTier), base: best };
      hit.score += personalBoost(options, p.item, hit.distanceKm);
      if (withinDistance(hit)) hits.push(hit);
    }
  }
  return hits;
  }
}

/** Consonant skeleton: vowels and y/h-glides dropped ("fesalabad" -> "fslbd"). */
function skeleton(s: string): string {
  return s.replace(/[aeiouy]/g, "").replace(/([a-z])\1+/g, "$1");
}

/** Character-bigram Dice similarity of two joined strings (0..1). */
function diceSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const grams = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const g = a.slice(i, i + 2);
    grams.set(g, (grams.get(g) ?? 0) + 1);
  }
  let inter = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.slice(i, i + 2);
    const n = grams.get(g) ?? 0;
    if (n > 0) { inter++; grams.set(g, n - 1); }
  }
  return (2 * inter) / (a.length - 1 + b.length - 1);
}

/** "Did you mean …" candidates for a query that matched nothing (or only
 *  weak fuzzy hits): loose bigram similarity over every name/alias, with
 *  cities/towns and nearby places preferred. Digit queries are never
 *  "corrected" (a chak number is identity). */
export function suggestPlaces<T extends SearchablePlace>(
  query: string,
  places: T[],
  limit = 3,
  options: SearchOptions = {},
): SearchHit<T>[] {
  const q = normalise(query);
  const qj = q.replace(/ /g, "");
  if (qj.length < 3 || /\d/.test(qj)) return [];
  const qsk = skeleton(qj);
  const out: SearchHit<T>[] = [];
  for (const p of indexPlaces(places)) {
    let best = 0;
    let matchedText = p.item.name;
    for (let ni = 0; ni < p.joined.length; ni++) {
      const nj = p.joined[ni];
      if (!nj || Math.abs(nj.length - qj.length) > Math.max(3, qj.length * 0.6)) continue;
      let sim = diceSimilarity(qj, nj);
      // Vowel-dropped typing ("fsalbd", "shwl"): compare consonant
      // skeletons too — Roman Urdu writers often skip short vowels.
      if (sim < 0.6 && qsk.length >= 3) {
        const nsk = skeleton(nj);
        if (nsk === qsk) sim = Math.max(sim, 0.9);
        else if (nsk[0] === qsk[0] && Math.abs(nsk.length - qsk.length) <= 2) {
          const d = diceSimilarity(qsk, nsk);
          if (d >= 0.67) sim = Math.max(sim, 0.9 * d);
        }
      }
      if (sim > best) { best = sim; matchedText = p.rawNames[ni]; }
    }
    if (best < 0.45) continue;
    const cat = effectiveCategory(p.item).toLowerCase();
    let score = best * 40;
    if (cat === "city") score += 6;
    else if (cat === "town") score += 4;
    const hit: SearchHit<T> = {
      item: p.item, score, matchedText,
      distanceKm: distanceOf(options, p.item), usage: usageOf(options, p.item.id), tier: "suggest",
    };
    hit.score += personalBoost(options, p.item, hit.distanceKm);
    out.push(hit);
  }
  out.sort(compareSearchHits);
  return out.slice(0, limit);
}

export interface SearchResult<T> {
  /** Rows to show (possibly the corrected spelling's results). */
  hits: SearchHit<T>[];
  /** Best guess at what the owner meant when the typed text did not
   *  match closely: show "Did you mean <name>?" above the rows. Null when
   *  the top hit is a clean (non-typo) match. */
  didYouMean: SearchHit<T> | null;
  /** True when no exact/prefix/word/contains match exists, i.e. every
   *  row is a spelling-tolerant guess. */
  corrected: boolean;
}

/** Maps-style search with automatic typo handling and a Did-you-mean
 *  fallback:
 *  1. clean match (exact/prefix/word/contains/number) -> rows, no banner;
 *  2. only typo-tolerant (fuzzy) matches -> rows + didYouMean = top row
 *     (the place is still found automatically: "lahor", "faslabad");
 *  3. nothing at all -> loose bigram suggestions as rows + didYouMean.
 */
export function searchWithFallback<T extends SearchablePlace>(
  query: string,
  places: T[],
  limit = 20,
  options: SearchOptions = {},
): SearchResult<T> {
  const hits = searchPlaces(query, places, limit, options);
  if (!normalise(query)) return { hits, didYouMean: null, corrected: false };
  // The top row decides, Maps-style: when the best result is a typo
  // correction, say so ("Did you mean Okara?") — even if some weak
  // clean match (a mid-word hit) exists lower down.
  if (hits.length > 0 && hits[0].tier !== "fuzzy") return { hits, didYouMean: null, corrected: false };
  if (hits.length > 0) return { hits, didYouMean: hits[0], corrected: !hits.some((h) => h.tier !== "fuzzy") };
  const sugg = suggestPlaces(query, places, Math.min(limit, 5), options);
  return { hits: sugg, didYouMean: sugg[0] ?? null, corrected: sugg.length > 0 };
}
