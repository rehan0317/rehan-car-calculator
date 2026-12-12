/** In-app helper (2026-11-24, expanded 2026-11-25, smart offline v2
 *  2026-11-25, v3 2026-11-27) — a small OFFLINE helper, not a real AI model. It answers
 *  like one as far as offline code can: the message is normalised first
 *  (Roman Urdu spelling variants folded: "kasa" = "kaisa", "bil" =
 *  "bill", "k" = "ka"), keywords and place names match fuzzily (a typo
 *  or two still lands), and a bill is COMPUTED for any of the 206 places
 *  from the seed routes with the same maths as the Quote screen — not
 *  only looked up among saved trips. It also remembers the last place
 *  and bill in the conversation, so "fuel kitna?" after a Lahore bill
 *  means Lahore's fuel. Nothing is downloaded, nothing leaves the
 *  phone, and the whole thing is a few KB of code — so it adds nothing
 *  to the bundle and cannot slow the app down.
 *
 *  v3 (benchmark verdict: no model ships — the deterministic scorer
 *  beat NLP.js and MiniLM on every slice, so the scorer stays and
 *  only its known bugs are fixed): "Sumry" matches "summary" (the
 *  fuzzy length guard used to contradict the edit allowance); a
 *  driver name + "hisab"/"bacha" answers driver-owed instead of
 *  falling for "bacha" ~ "bachat"; a negated question ("... nahi
 *  kitna") goes to the unknown path instead of answering a bill; a
 *  bare "Kea?" repeats the last answer; and the unknown answer is in
 *  Roman Urdu. Teach mode: when the helper does not understand, it
 *  asks for the answer, the user tells it once, and the pair is
 *  stored (taughtAnswers table, synced like any other table) — the
 *  next time the same or a closely similar question arrives, the
 *  taught answer is returned.
 *  v4 (2026-12-03): "petrol" and "food" are expense categories
 *  ("expense 5000 petrol", "petrol par kitna kharcha", "khana par
 *  kitna kharcha"); self-drive mode (settings.drivingMode "self"):
 *  driver-owed questions never claim an amount is owed for self-era
 *  trips — only driver-era pending trips (before selfModeSince) count,
 *  and with none the answer says so plainly in Roman Urdu.
 *
 *  What it understands:
 *  - Questions: saving / summary (all / this month / this week), driver
 *    (paid + what is still owed), pending trips, total km, rate (actual,
 *    intended, average), petrol price + when it was last updated, sync,
 *    backup, and a place's bill — saved trip first, otherwise computed
 *    ("Lahore ka bill kitna", "lahore k bil", "Lahore ka bill bnao rs43
 *    k hisab sa"), fuel and toll on a trip (or on the last place asked).
 *  - Trips: how many trips, the longest / shortest / latest trip, and a
 *    trip search by place name ("Lahore ki trip", or just "Lahore" — a
 *    bare place with no saved trip gets its computed bill instead).
 *  - Deals & settlements: total deal vs the intended rate, settlements
 *    by driver name or date, how many settlements, owner keeps.
 *  - Expenses: total kharcha, by category ("oil par kitna kharcha"),
 *    this month / this week, and the biggest expense.
 *  - Odds and ends: average km/L, the car-given date, greetings
 *    ("salam", "kasa ho"), thanks, "tum kaun ho", and "tum kya kar
 *    sakte ho" (what it can do).
 *  - Commands: "trip add karo ... km rate ...", "expense ...",
 *    "trip edit karo <place> rate/km ...", "trip/expense delete karo
 *    <place/amount>". Deletes ALWAYS ask first in the chat; adds and
 *    edits run at once and say what they did.
 *  - Anything else: it says so in Roman Urdu and offers the 3 closest
 *    things it CAN answer, picked by keyword overlap with the message
 *    — or, when a place name is almost matched, asks if that place was
 *    meant — and asks the user to teach it the answer, so the next
 *    time it knows.
 *  This module is pure (no DB access): the UI executes the actions it
 *  returns, so every write goes through the same code as the screens.
 *  NOTE: the E2E suite pins several reply strings word-for-word — never
 *  reword an existing answer, confirm, or error string. */
import type { ExpenseRow, RouteOverrideRow, SettlementRow, SettingsRow, TaughtAnswerRow, TripRow } from "./db";
import { calcQuoteV2 } from "./calc";
import { placeType, type Place, type SeedRoute } from "./routes";
import { computeOdometer, pendingStats, roundRate, settledTripIds, type PendingStats } from "./odometer";
import { periodRange, summarize } from "./summary";

export interface HelperData {
  trips: TripRow[];
  expenses: ExpenseRow[];
  settlements: SettlementRow[];
  settings: SettingsRow | null;
  syncStatus: string;
  /** Seed data for bill computation (loaded when the chat opens; absent
   *  in unit tests that don't feed it — then only saved trips answer). */
  places?: Place[];
  routes?: SeedRoute[];
  routeOverrides?: RouteOverrideRow[];
  /** Answers the user taught the helper (teach mode, v3) — matched
   *  against the question with the same fuzzy matcher as everything
   *  else. Loaded when the chat opens; absent in unit tests that don't
   *  feed it. */
  taughtAnswers?: TaughtAnswerRow[];
}

/** What the helper remembers within one chat session, so follow-ups
 *  ("fuel kitna?", "saving kitni?") mean the last place/bill asked
 *  about. The UI holds one per open chat and passes it in; without it
 *  every message stands alone. */
export interface HelperContext {
  lastPlace?: string;
  lastPlaceId?: string;
  lastTripId?: string;
  lastIntent?: "bill" | "trip" | "other";
  lastBill?: { place: string; totalBill: number; saving: number; fuelCost: number; fuelLitres: number; toll: number; totalKm: number };
  /** The last answer the helper gave in this chat (v3) — a bare "Kea?"
   *  repeats it. The UI sets this on every message it shows; the
   *  scorer only reads it. */
  lastAnswer?: string;
}

export function createHelperContext(): HelperContext {
  return {};
}

const fmtRs = (n: number) => `Rs ${Math.round(n).toLocaleString("en-PK")}`;
const fmtRate = (n: number) => `Rs ${roundRate(n)}/km`;
const fmtDateShort = (d: string) => {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [y, m, dd] = d.split("-").map(Number);
  return `${dd} ${months[(m || 1) - 1]} ${y}`;
};

/** Tappable shortcuts shown above the input. `ask` is the exact message
 *  sent when the chip is tapped, so chips and typing behave identically. */
export const HELPER_CHIPS: Array<{ key: string; label: string; ask: string }> = [
  { key: "summary", label: "Saving summary", ask: "saving summary batao" },
  { key: "month", label: "This month", ask: "is month ki saving kitni" },
  { key: "driver", label: "Driver", ask: "driver ko kitna dena hai" },
  { key: "pending", label: "Pending trips", ask: "pending trips kitni hain" },
  { key: "rate", label: "Rate", ask: "rate kitna laga" },
  { key: "petrol", label: "Petrol price", ask: "petrol price kya hai" },
  { key: "add-trip", label: "Add trip", ask: "trip add karo" },
  { key: "add-expense", label: "Add expense", ask: "expense add karo" },
];

export type HelperAction =
  | { type: "answer"; text: string; teach?: string }
  | { type: "addTrip"; from: string; to: string; km: number; rate: number }
  | { type: "addExpense"; amount: number; category: ExpenseRow["category"]; note: string }
  | { type: "editTrip"; id: string; patch: { ratePerKm?: number; totalKm?: number }; describe: string }
  | { type: "deleteTrip"; id: string; describe: string }
  | { type: "deleteExpense"; id: string; describe: string }
  | { type: "askWhich"; kind: "trip" | "expense"; matches: Array<{ id: string; label: string }>; pending: PendingCommand }
  | { type: "unknown" };

export interface PendingCommand {
  kind: "deleteTrip" | "deleteExpense" | "editTrip";
  place: string;
  field?: "ratePerKm" | "totalKm";
  value?: number;
}

/** Roman Urdu spelling variants, folded to one canonical word so
 *  "kasa ho", "kaise ho" and "kese ho" all mean the same thing, "bil"
 *  means "bill", and a lone "k" means "ka". Only whole words fold —
 *  "km", "rs43" and "112/12l" are untouched. */
const WORD_FOLD: Record<string, string> = {
  kasa: "kaisa", kaise: "kaisa", kese: "kaisa", kesa: "kaisa",
  bil: "bill", kiraya: "bill", kiraaya: "bill",
  bnao: "banao", bna: "banao", banado: "banao", bana: "banao",
  hisaab: "hisab", hesab: "hisab",
  btao: "batao", batain: "batao", bataein: "batao", btaen: "batao", bta: "batao",
  kitne: "kitna", kitni: "kitna",
  sa: "se",
  rupay: "rs", rupee: "rs", rupees: "rs", rupai: "rs",
  k: "ka", kr: "kar", krna: "karna", skta: "sakta", skte: "sakte",
  thek: "theek",
};

function norm(s: string): string {
  const words = s
    .toLowerCase()
    // A comma inside a number is a thousands separator, not a word
    // break ("5,000" must stay one number for the amount parsers).
    .replace(/(\d),(\d)/g, "$1$2")
    // Keep letters, digits, "/" (Chak 112/12L), "-" and "." (decimals);
    // everything else becomes a space.
    .replace(/[^\p{L}\p{N}\s/.-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    // Strip a stray "." or "-" off a word's ends ("kitna." -> "kitna").
    .map((w) => w.replace(/^[.-]+|[.-]+$/g, ""))
    .filter(Boolean)
    .map((w) => WORD_FOLD[w] ?? w);
  return words.join(" ");
}

/** The same normalisation, for the UI: teach mode stores the taught
 *  question in this normalised form, so the key is stable. */
export const normalizeMessage = norm;

/** Levenshtein edit distance (small strings only — keywords and place
 *  names). */
function lev(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let cur = new Array<number>(n + 1);
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}

/** Is the word the key, or one typo away from it? Short keys match
 *  exactly only (a 2-letter key would match everything); longer keys
 *  allow 1 edit up to 6 letters and 2 beyond — tight enough that
 *  "sawal" never matches "safar" and "log" never matches "login".
 *  The length guard allows the same spread as the edit allowance
 *  (v3 fix: "sumry" is 2 shorter than "summary" and 2 edits away, so
 *  the old guard — length spread at most 1 — rejected it before the
 *  distance was even measured). */
function fuzzyWord(word: string, key: string): boolean {
  if (word === key) return true;
  if (key.length <= 2 || word.length <= 2) return false;
  const max = key.length <= 6 ? 1 : 2;
  if (Math.abs(word.length - key.length) > max) return false;
  return lev(word, key) <= max;
}

/** Common English words that must never fuzzy-match a keyword —
 *  "are" is not "fare", "can" is not "car". "kar" (2026-12-03) is the
 *  Roman Urdu verb "do" — it sits in nearly every imperative, and it is
 *  one edit from BOTH "car" and "kab", so without this stop "train kr
 *  skta ho khud ko" answered the car-given date instead of "I don't
 *  understand". */
const FUZZY_STOP = new Set(["are", "the", "how", "what", "when", "you", "can", "kar", "for", "with", "this", "that", "and", "all", "one", "two", "was", "were", "have", "has", "had", "will", "would", "there", "here", "from", "into", "your", "much", "many", "more", "some", "any", "who", "which", "where", "why", "get", "got"]);

/** Does the message contain the key (multi-word keys: exact substring;
 *  single words: exact or one typo away)? */
function fuzzyHas(msg: string, key: string): boolean {
  if (key.includes(" ")) return msg.includes(key);
  return msg.split(" ").some((w) => !FUZZY_STOP.has(w) && fuzzyWord(w, key));
}

/** The first number in the message, or null. Commas are allowed
 *  ("5,000", "Rs 500", "500 rupay" all read as 5000 / 500 / 500). */
function firstNumber(s: string): number | null {
  const m = s.match(/(\d[\d,]*(?:\.\d+)?)/);
  return m ? parseFloat(m[1].replace(/,/g, "")) : null;
}

/** Trips whose from/to name contains the word (min 3 letters). */
function matchTrips(trips: TripRow[], word: string): TripRow[] {
  const w = word.toLowerCase();
  if (w.length < 3) return [];
  return trips.filter((t) => t.fromName.toLowerCase().includes(w) || t.toName.toLowerCase().includes(w));
}

function tripLabel(t: TripRow): string {
  return `${t.fromName} → ${t.toName}, ${t.totalKm} km, bill ${fmtRs(t.totalQuote)}`;
}

/** Latest trip first. */
function latestTrip(trips: TripRow[]): TripRow | undefined {
  return [...trips].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
}

/** "Hisab ho gaya" / "Hisab baaki hai" for one trip. */
function tripSettledText(t: TripRow, settlements: SettlementRow[]): string {
  return settledTripIds(settlements).has(t.id) ? "Hisab ho gaya." : "Hisab baaki hai.";
}

function tripDetailText(t: TripRow, settlements: SettlementRow[], label: string): string {
  return `${label}: ${t.fromName} → ${t.toName} (${fmtDateShort(t.date)}): ${t.totalKm} km, bill ${fmtRs(t.totalQuote)}, saving ${fmtRs(t.estimatedSaving)}, rate ${t.totalKm > 0 ? fmtRate(t.totalQuote / t.totalKm) : "—"}. ${tripSettledText(t, settlements)}`;
}

/** Words that show the user is asking about a place or destination.
 *  Deliberately narrow: "kitna" is a generic quantity word (it also
 *  appears in saving/expense questions), not a place signal. */
const PLACE_INTENT_WORDS = ["bill", "kiraya", "fare", "jana", "jao", "jaana", "kahan", "kidhar", "safar", "trip", "trips", "rasta", "fasla", "door"];

/** Find a place in the message: exact (folded) name/alias first, longest
 *  wins ("Jawad Avenue" beats "Jawad"); then one typo away on a
 *  single-word name ("Lahor" still finds Lahore). Short names need a
 *  whole-word match so "ali" never matches "wali". */
function findPlaceInMessage(msg: string, data: HelperData): { place: Place; exact: boolean } | null {
  const places = data.places ?? [];
  if (places.length === 0) return null;
  const padded = ` ${msg} `;
  const exact: Array<{ place: Place; len: number }> = [];
  for (const p of places) {
    for (const n of [p.name, ...(p.aliases ?? [])].map((x) => norm(x)).filter((x) => x.length >= 3)) {
      if (padded.includes(` ${n} `)) exact.push({ place: p, len: n.length });
    }
  }
  if (exact.length) {
    exact.sort((a, b) => b.len - a.len);
    return { place: exact[0].place, exact: true };
  }
  // Word-level fuzzy on single-word names. The first letter must match
  // and the distance stays tight — otherwise an ordinary word becomes
  // a place ("sawal" is one typo from "Jawad" at distance 2, and
  // answering a Jawad Avenue bill for "kuch ajeeb sawal xyz" is
  // exactly the wrong kind of smart).
  // With 22,512 places the tight distance is not enough on its own:
  // any ordinary word is one typo from SOME village's first word
  // ("hoon" ~ "Hon", "sawal" ~ "Samal", "bill" ~ "Bilal"), so a fuzzy
  // match only counts for a prominent place (city/town — a typo'd city
  // name is almost certainly meant) or when the message shows place
  // intent. Intent/command words are never place candidates
  // themselves, so "bill" cannot match "Bilal".
  const intent = msg.split(" ").some((w) => PLACE_INTENT_WORDS.includes(w));
  let best: { place: Place; d: number } | null = null;
  for (const p of places) {
    const kind = placeType(p).toLowerCase();
    if (kind !== "city" && kind !== "town" && !intent) continue;
    const first = norm(p.name).split(" ")[0];
    if (!first || first.length < 3) continue;
    for (const w of msg.split(" ")) {
      if (w.length < 3 || PLACE_STOP.has(w) || w[0] !== first[0]) continue;
      const d = lev(w, first);
      const max = first.length <= 6 ? 1 : 2;
      if (Math.abs(w.length - first.length) <= 1 && d <= max && (best === null || d < best.d)) best = { place: p, d };
    }
  }
  return best ? { place: best.place, exact: false } : null;
}

/** A rate mentioned in the message ("rate 43", "rs43", "43 rs",
 *  "43 k hisab se") — otherwise the remembered rate. */
function parseRate(msg: string, data: HelperData): number | null {
  for (const p of [/rate\s*(\d+(?:\.\d+)?)/, /rs\s*(\d+(?:\.\d+)?)/, /(\d+(?:\.\d+)?)\s*rs\b/, /(\d+(?:\.\d+)?)\s*(?:k|ka|ke|ki)\s*hisab/]) {
    const m = msg.match(p);
    if (m) {
      const v = parseFloat(m[1]);
      if (v > 0 && v < 1000) return v;
    }
  }
  return data.settings?.ratePerKm ?? null;
}

/** One-way only when the message says so ("one way", "sirf jana",
 *  "ek tarfa") — the Quote screen default is return (ana-jana). */
function isReturnFromMsg(msg: string): boolean {
  return !(msg.includes("one way") || msg.includes("one-way") || msg.includes("sirf jana") || msg.includes("ek tarfa") || msg.includes("single"));
}

/** Seed route for Chichawatni → place, user override winning over the
 *  seed (a soft-deleted override hides the route). Tolls always come
 *  from the seed row — an override only changes the km. */
function resolveSeedRoute(data: HelperData, fromId: string, toId: string): { km: number; tollOut: number | null; tollBack: number | null; flag?: string | null } | null {
  const id = `${fromId}--${toId}`;
  const ov = data.routeOverrides?.find((o) => o.routeId === id);
  if (ov?.deleted) return null;
  const seed = data.routes?.find((r) => r.id === id);
  if (ov) return { km: ov.km, tollOut: seed?.tolls?.totalOut ?? null, tollBack: seed?.tolls?.totalBack ?? null, flag: seed?.flag ?? null };
  if (!seed) return null;
  return { km: seed.km, tollOut: seed.tolls?.totalOut ?? null, tollBack: seed.tolls?.totalBack ?? null, flag: seed.flag ?? null };
}

interface ComputedBill {
  text: string;
  place: string;
  placeId: string;
  totalBill: number;
  saving: number;
  fuelCost: number;
  fuelLitres: number;
  toll: number;
  totalKm: number;
}

/** A place's bill, computed from the seed route with the same maths as
 *  the Quote screen (calcQuoteV2) — works with no saved trip at all.
 *  Returns null when the route is unknown or no rate is available. */
function computeBill(place: Place, data: HelperData, rate: number | null, isReturn: boolean): ComputedBill | null {
  const places = data.places ?? [];
  const home = places.find((p) => p.id === "chichawatni") ?? places.find((p) => norm(p.name) === "chichawatni") ?? null;
  const fromId = home?.id ?? "chichawatni";
  if (place.id === fromId) return null;
  const route = resolveSeedRoute(data, fromId, place.id);
  if (!route) return null;
  if (rate === null || rate <= 0) return null;
  const s = data.settings;
  const tollKnown = route.tollOut !== null || route.tollBack !== null;
  const tollNote = tollKnown ? "" : " Toll ka fare abhi verify nahi — bill mein toll 0 gin liya hai.";
  const flagNote = route.flag ? ` Note: ${route.flag}` : "";
  const leg = isReturn ? "ana-jana" : "one-way";
  if (s?.avgKmpl != null && s?.petrolPricePerLitre != null) {
    const { result } = calcQuoteV2({ oneWayKm: route.km, isReturn, totalKmOverride: null, avgKmpl: s.avgKmpl, petrolPricePerLitre: s.petrolPricePerLitre, ratePerKm: rate, tollOut: route.tollOut, tollBack: route.tollBack, tollIncluded: true, extraCost: 0 });
    if (!result) return null;
    const text = `${place.name} (${leg}): ${result.totalKm} km, rate ${fmtRate(rate)} — kiraya ${fmtRs(result.rent)} + toll ${fmtRs(result.toll)} = bill ${fmtRs(result.totalBill)}. Fuel ${result.fuelLitresDisplay} L, ${fmtRs(result.fuelCost)} (${fmtRs(s.petrolPricePerLitre)}/L, ${s.avgKmpl} km/L). Saving ${fmtRs(result.saving)}.${tollNote}${flagNote}`;
    return { text, place: place.name, placeId: place.id, totalBill: result.totalBill, saving: result.saving, fuelCost: result.fuelCost, fuelLitres: result.fuelLitresDisplay, toll: result.toll, totalKm: result.totalKm };
  }
  const totalKm = route.km * (isReturn ? 2 : 1);
  const rent = Math.round(rate * totalKm);
  const toll = (route.tollOut ?? 0) + (isReturn ? (route.tollBack ?? 0) : 0);
  const text = `${place.name} (${leg}): ${totalKm} km, rate ${fmtRate(rate)} — kiraya ${fmtRs(rent)} + toll ${fmtRs(toll)} = bill ${fmtRs(rent + toll)}. Fuel aur saving ke liye average aur petrol price Quote screen par ek dafa set kar lo.${tollNote}${flagNote}`;
  return { text, place: place.name, placeId: place.id, totalBill: rent + toll, saving: 0, fuelCost: 0, fuelLitres: 0, toll, totalKm };
}

const EXPENSE_CATEGORIES: Array<{ keys: string[]; category: ExpenseRow["category"] }> = [
  { keys: ["maintenance", "service", "servicing"], category: "maintenance" },
  { keys: ["repair", "fix"], category: "repair" },
  { keys: ["oil"], category: "oil" },
  { keys: ["petrol"], category: "petrol" },
  { keys: ["tyre", "tire"], category: "tyre" },
  { keys: ["insurance"], category: "insurance" },
  { keys: ["khana", "khaana", "food"], category: "food" },
];

const CATEGORY_LABEL: Record<ExpenseRow["category"], string> = {
  maintenance: "Maintenance",
  repair: "Repair",
  oil: "Oil",
  petrol: "Petrol",
  tyre: "Tyre",
  insurance: "Insurance",
  food: "Food",
  other: "Other",
};

function expenseCategory(s: string): ExpenseRow["category"] {
  for (const c of EXPENSE_CATEGORIES) {
    if (c.keys.some((k) => s.includes(k))) return c.category;
  }
  return "other";
}

function summaryText(data: HelperData, period: "all" | "month" | "week"): string {
  const range = period === "all" ? null : periodRange(period, new Date(), data.settings?.carGivenOn ?? "2026-10-24");
  const t = summarize(data.settlements, data.expenses, range);
  const label = period === "all" ? "Saving so far" : period === "month" ? "This month's saving" : "This week's saving";
  return `${label}: ${fmtRs(t.netSaving)} (Owner keeps ${fmtRs(t.ownerKeeps)} − Expenses ${fmtRs(t.expensesCounted)}). Total deal ${fmtRs(t.totalDeal)} · Driver paid ${fmtRs(t.driverPaid)}.`;
}

function driverText(data: HelperData): string {
  const t = summarize(data.settlements, data.expenses, null);
  const p = pendingStats(data.settlements, data.trips);
  if (isSelfMode(data)) {
    return `Driver paid so far: ${fmtRs(t.driverPaid)}. Pending trips ki saving ${fmtRs(p.saving)} hai — khud hisab hai, ye sab owner ki hai, driver ko kuch nahi dena.`;
  }
  return `Driver paid so far: ${fmtRs(t.driverPaid)}. Pending trips' saving (not split yet): ${fmtRs(p.saving)} — ${p.count} trip(s), ${p.km} km.`;
}

/** Self-drive mode (2026-12-03): the car is with the owner now, not a
 *  driver. settings.drivingMode "self" + selfModeSince (the day he took
 *  the car back) split the pending trips into the driver era (before
 *  the switch — still owed) and the self era (all owner's). */
function isSelfMode(data: HelperData): boolean {
  return data.settings?.drivingMode === "self";
}

/** Pending trips from the driver era — the only ones a driver can still
 *  be owed for. In driver mode (or with no switch date) that is every
 *  pending trip. */
function driverEraPending(data: HelperData): PendingStats {
  const p = pendingStats(data.settlements, data.trips);
  const since = data.settings?.selfModeSince;
  if (!isSelfMode(data) || !since) return p;
  const era = p.trips.filter((t) => t.date < since);
  return {
    count: era.length,
    km: era.reduce((s, t) => s + (t.totalKm || 0), 0),
    bill: era.reduce((s, t) => s + (t.totalQuote || 0), 0),
    saving: era.reduce((s, t) => s + (t.estimatedSaving || 0), 0),
    trips: era,
  };
}

/** Average driver % over driver settlements only — a "Khud" (0%)
 *  settlement must not drag the driver-era estimate down. */
function driverEraAvgPct(data: HelperData): number | null {
  const ss = data.settlements.filter((s) => s.driverName !== "Khud");
  const net = ss.reduce((s, x) => s + x.net, 0);
  if (net <= 0) return data.settings?.driverPct ?? null;
  return roundRate((ss.reduce((s, x) => s + x.driverShare, 0) / net) * 100);
}

/** What the driver is still owed, from the pending (un-split) trips.
 *  Shared by the "driver ko kitna dena baaki hai" branch and the
 *  driver-name check below ("hamza ka hisab kitna bacha"). In self
 *  mode only driver-era pending trips count — with none, the answer
 *  says plainly that no driver is owed anything now. */
function driverOwedText(data: HelperData): string {
  const t = summarize(data.settlements, data.expenses, null);
  if (isSelfMode(data)) {
    const p = driverEraPending(data);
    if (p.count === 0) {
      return `Gaari ab khud chal rahi hai — kisi driver ko kuch dena baaki nahi hai. Driver paid so far: ${fmtRs(t.driverPaid)}.`;
    }
    const pct = driverEraAvgPct(data);
    if (pct !== null) {
      const est = Math.round(p.saving * pct / 100);
      return `Driver ko baaki (estimate, purana hisab): pending driver-era trips ki saving ${fmtRs(p.saving)} hai — abhi split nahi hui. Average ${pct}% driver share ke hisab se takreeban ${fmtRs(est)} driver ko milega.`;
    }
    return `Driver ko baaki (purana hisab): pending driver-era trips ki saving ${fmtRs(p.saving)} hai — abhi split nahi hui. Driver share settlement ke waqt tay hoga.`;
  }
  const p = pendingStats(data.settlements, data.trips);
  if (p.count === 0) {
    return `Driver ko kuch dena baaki nahi hai — sab trips settled hain. Driver paid so far: ${fmtRs(t.driverPaid)}.`;
  }
  const o = computeOdometer(data.settlements, data.expenses, data.trips, data.settings);
  if (o.avgDriverPct !== null) {
    const est = Math.round(p.saving * o.avgDriverPct / 100);
    return `Driver ko baaki (estimate): pending trips ki saving ${fmtRs(p.saving)} hai — abhi split nahi hui. Average ${o.avgDriverPct}% driver share ke hisab se takreeban ${fmtRs(est)} driver ko milega.`;
  }
  return `Driver ko baaki: pending trips ki saving ${fmtRs(p.saving)} hai — abhi split nahi hui. Driver share settlement ke waqt tay hoga.`;
}

/** Does the message name a driver — a settlement driver's first name,
 *  or the word "driver" itself? */
function mentionsDriver(msg: string, data: HelperData): boolean {
  const words = msg.split(" ");
  if (words.includes("driver")) return true;
  return data.settlements.some((s) => {
    const first = s.driverName.toLowerCase().split(" ")[0];
    return first.length >= 3 && words.includes(first);
  });
}

function rateText(data: HelperData): string {
  const o = computeOdometer(data.settlements, data.expenses, data.trips, data.settings);
  if (o.ready && o.impliedRate !== null) {
    return `Actual rate ${fmtRate(o.impliedRate)} (deal ${fmtRs(o.totalDeal)} ÷ ${o.totalKm} km). Intended rate ${o.intendedRate !== null ? fmtRate(o.intendedRate) : "—"}.`;
  }
  const last = latestTrip(data.trips);
  if (last && last.totalKm > 0) {
    return `Latest trip's rate: ${fmtRate(last.totalQuote / last.totalKm)} (${last.fromName} → ${last.toName}). Meter readings add karo (More → Car) for the all-time rate.`;
  }
  return "No trips yet — no rate to show. Meter readings add karo (More → Car) once trips are saved.";
}

function kmText(data: HelperData): string {
  const o = computeOdometer(data.settlements, data.expenses, data.trips, data.settings);
  if (o.ready) {
    return `Total km driven: ${o.totalKm} km (meter ${o.odoGivenKm?.toLocaleString("en-PK")} → ${o.odoLatestKm?.toLocaleString("en-PK")}). Trips record ${o.tripKm} km${o.unrecordedKm !== null && o.unrecordedKm > 0 ? ` — ${o.unrecordedKm} km more on the meter` : ""}.`;
  }
  return `Trips record ${o.tripKm} km in total. Meter readings add karo (More → Car) for the meter total.`;
}

function petrolText(data: HelperData): string {
  const s = data.settings;
  if (s?.petrolPricePerLitre == null) return "Petrol price is not set yet — open the Quote screen once and enter it there.";
  return `Petrol ${fmtRs(s.petrolPricePerLitre)}/L${s.petrolPriceSetOn ? ` (as of ${s.petrolPriceSetOn})` : ""}${s.petrolPriceSource ? " · OGRA rate" : ""}.`;
}

function pendingText(data: HelperData): string {
  const p = pendingStats(data.settlements, data.trips);
  if (p.count === 0) return "No pending trips — every trip's account with the driver is settled.";
  const lines = p.trips.slice(0, 5).map((t) => `${t.fromName} → ${t.toName}, ${t.totalKm} km, bill ${fmtRs(t.totalQuote)}, saving ${fmtRs(t.estimatedSaving)}`).join(" · ");
  return `Not settled yet: ${p.count} trip(s), ${p.km} km, bill ${fmtRs(p.bill)}, saving ${fmtRs(p.saving)} (not split yet). ${lines}`;
}

/** One settlement as a single line. */
function settlementLine(s: SettlementRow): string {
  return `${s.driverName}, ${fmtDateShort(s.startDate)} → ${fmtDateShort(s.endDate)}: Total deal ${fmtRs(s.totalDeal ?? s.income)} · Saving ${fmtRs(s.net)} · Driver ${fmtRs(s.driverShare)} (${s.driverPct}%) · Owner ${fmtRs(s.ownerShare)} · ${s.tripIds.length} trip(s)`;
}

const MONTH_NUM: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

/** Settlement lookup: by driver name, by date, how many, or the latest. */
function settlementText(msg: string, data: HelperData): HelperAction | null {
  const ss = data.settlements;
  if (ss.length === 0) return { type: "answer", text: "Abhi koi settlement nahi hai." };
  // How many settlements.
  if (msg.includes("kitna") || msg.includes("total") || msg.includes("kul")) {
    const t = summarize(ss, data.expenses, null);
    return { type: "answer", text: `Settlements: ${t.settlementCount}. Total deal ${fmtRs(t.totalDeal)} · Driver paid ${fmtRs(t.driverPaid)} · Owner keeps ${fmtRs(t.ownerKeeps)}.` };
  }
  // By driver name ("Hamza ki settlement").
  const byName = ss.filter((s) => {
    const name = s.driverName.toLowerCase();
    return msg.includes(name) || msg.includes(name.split(" ")[0]);
  });
  if (byName.length > 0) {
    if (byName.length === 1) return { type: "answer", text: `Settlement — ${settlementLine(byName[0])}.` };
    return { type: "answer", text: `Settlements (${byName.length}): ${byName.slice(0, 3).map((s, i) => `${i + 1}. ${settlementLine(s)}`).join(" | ")}` };
  }
  // By date: "2026-11-22", "22 Nov 2026", or "aaj".
  let target: string | null = null;
  const iso = msg.match(/(\d{4})-(\d{2})-(\d{2})/);
  const dmy = msg.match(/(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{4})/);
  if (iso) target = iso[0];
  else if (dmy) target = `${dmy[3]}-${MONTH_NUM[dmy[2]]}-${dmy[1].padStart(2, "0")}`;
  else if (msg.includes("aaj")) target = new Date().toISOString().slice(0, 10);
  if (target) {
    const hit = ss.filter((s) => s.startDate <= target! && target! <= s.endDate);
    if (hit.length === 0) return { type: "answer", text: "Us din ki koi settlement nahi hai." };
    if (hit.length === 1) return { type: "answer", text: `Settlement — ${settlementLine(hit[0])}.` };
    return { type: "answer", text: `Settlements (${hit.length}): ${hit.slice(0, 3).map((s, i) => `${i + 1}. ${settlementLine(s)}`).join(" | ")}` };
  }
  // Otherwise the latest settlement.
  const last = [...ss].sort((a, b) => String(b.endDate).localeCompare(String(a.endDate)))[0];
  return { type: "answer", text: `Settlement — ${settlementLine(last)}.` };
}

/** Expense totals: all-time or this month/week, whole list, one
 *  category, or the single biggest expense. */
function expenseText(msg: string, data: HelperData): string {
  const period: "all" | "month" | "week" = msg.includes("is month") || msg.includes("mahina") ? "month" : msg.includes("is week") || msg.includes("hafta") ? "week" : "all";
  const range = period === "all" ? null : periodRange(period, new Date(), data.settings?.carGivenOn ?? "2026-10-24");
  const inRange = (d: string) => !range || (d >= range.start && d <= range.end);
  const list = data.expenses.filter((x) => inRange(x.date));
  const label = period === "month" ? "Is month " : period === "week" ? "Is week " : "";
  if (list.length === 0) return "Abhi koi kharcha nahi hai.";
  // The single biggest expense ("sab se bara kharcha").
  if (msg.includes("sab se") || msg.includes("sabse") || msg.includes("bara") || msg.includes("bari") || msg.includes("zyada")) {
    const big = [...list].sort((a, b) => b.amount - a.amount)[0];
    return `Sab se bara kharcha: ${CATEGORY_LABEL[big.category]} · ${fmtRs(big.amount)} · ${big.note || "—"} · ${fmtDateShort(big.date)}.`;
  }
  // One category ("oil par kitna kharcha").
  for (const c of EXPENSE_CATEGORIES) {
    if (c.keys.some((k) => msg.includes(k))) {
      const inCat = list.filter((x) => x.category === c.category);
      if (inCat.length === 0) return `${label}${CATEGORY_LABEL[c.category]} par koi kharcha nahi hai.`;
      const total = inCat.reduce((s, x) => s + x.amount, 0);
      return `${label}${CATEGORY_LABEL[c.category]} par kharcha: ${fmtRs(total)} (${inCat.length} expense(s)).`;
    }
  }
  const total = list.reduce((s, x) => s + x.amount, 0);
  const parts: string[] = [];
  for (const cat of ["maintenance", "repair", "oil", "petrol", "tyre", "insurance", "food", "other"] as const) {
    const sub = list.filter((x) => x.category === cat).reduce((s, x) => s + x.amount, 0);
    if (sub > 0) parts.push(`${CATEGORY_LABEL[cat]} ${fmtRs(sub)}`);
  }
  const head = period === "all" ? "Total kharcha" : period === "month" ? "Is month ka kharcha" : "Is week ka kharcha";
  return `${head}: ${fmtRs(total)} (${list.length} expense(s)).${parts.length ? ` ${parts.join(" · ")}` : ""}`;
}

/** Words that never name a place (skipped when hunting for a place). */
const PLACE_STOP = new Set([
  "bill", "kiraya", "fare", "batao", "bataein", "bata", "kitna", "kitni", "kitne", "kya", "hai", "ka", "ki", "ke", "ko",
  "the", "trip", "trips", "safar", "wali", "wala", "last", "aakhri", "akhri", "pichli", "pichhla", "se", "par", "mein", "me",
  "kis", "konsi", "konsa", "kaunsa", "kaunsi", "baare", "aur", "ye", "wo", "yeh", "woh", "thi", "tha", "hain", "lambi",
  "lamba", "chhoti", "chhota", "sab", "fuel", "toll", "rate", "kharcha", "kharche", "kharch", "expense",
  "banao", "hisab", "rs", "petrol", "khana", "food",
]);

/** Place words in the message, destination-first ("Chichawatni se
 *  Lahore" tries Lahore before Chichawatni). */
function placeWords(msg: string): string[] {
  return msg.split(" ").filter((w) => w.length >= 3 && !PLACE_STOP.has(w)).reverse();
}

/** A place's last bill: match a trip by any word in the message. */
function billText(msg: string, data: HelperData, ctx?: HelperContext): string {
  for (const w of placeWords(msg)) {
    const found = matchTrips(data.trips, w);
    if (found.length) {
      const last = latestTrip(found)!;
      if (ctx) {
        ctx.lastPlace = last.toName;
        ctx.lastPlaceId = last.toId;
        ctx.lastTripId = last.id;
        ctx.lastIntent = "bill";
        ctx.lastBill = { place: last.toName, totalBill: last.totalQuote, saving: last.estimatedSaving, fuelCost: last.fuelCost, fuelLitres: last.fuelLitres, toll: last.toll, totalKm: last.totalKm };
      }
      return `Last trip ${last.fromName} → ${last.toName} (${last.date}): ${last.totalKm} km, bill ${fmtRs(last.totalQuote)}, saving ${fmtRs(last.estimatedSaving)}, rate ${last.totalKm > 0 ? fmtRate(last.totalQuote / last.totalKm) : "—"}.`;
    }
  }
  // No saved trip: compute the bill from the seed route instead of
  // sending the owner to the Quote screen.
  const place = findPlaceInMessage(msg, data);
  if (place) {
    const rate = parseRate(msg, data);
    if (rate === null) return `Rate pata nahi — "${place.place.name} ka bill kitna" ke saath rate bhi likho, jaise "Lahore ka bill rate 43", ya Quote screen par rate set kar lo.`;
    const computed = computeBill(place.place, data, rate, isReturnFromMsg(msg));
    if (computed) {
      if (ctx) {
        ctx.lastPlace = computed.place;
        ctx.lastPlaceId = computed.placeId;
        ctx.lastIntent = "bill";
        ctx.lastBill = { place: computed.place, totalBill: computed.totalBill, saving: computed.saving, fuelCost: computed.fuelCost, fuelLitres: computed.fuelLitres, toll: computed.toll, totalKm: computed.totalKm };
      }
      return computed.text;
    }
    if (place.exact) return `${place.place.name} ki road km mere paas nahi hai — Quote screen par jaa kar km manually likh lo.`;
    return `Us naam ki jagah nahi mili — kya tumhara matlab ${place.place.name} tha? Us ka bill poochne ke liye "${place.place.name} ka bill kitna" likho.`;
  }
  return "Us jagah ki koi trip nahi hai — Quote screen par jaa kar bill nikal lo.";
}

/** The unknown answer, in Roman Urdu (v3 — the English "I didn't
 *  understand that." is gone; the user's own complaint was that the
 *  helper answers in English when it doesn't understand). */
export const UNKNOWN_TEXT = "Samajh nahi aaya — zara aur saaf likho, jaise \"Lahore ka bill kitna?\".";

/** Words that negate the question ("Lahore ka bill nahi kitna" is not
 *  a bill question — v3). Bare "na" is NOT here: "kitna hai na?" is a
 *  tag question, not a negation. */
const NEGATION = new Set(["nahi", "nahin", "nhi"]);

/** A bare clarification — "Kea?", "kya?", "matlab?" — repeats the last
 *  answer (v3). */
const CLARIFICATION = new Set(["kea", "kia", "kya", "matlab"]);

/** A taught answer for this question (or a close phrasing of it), if the
 *  user taught one — matched with the same fuzzy word matcher as the
 *  rest of the helper, so "saving kitni" finds a "saving kitna hai"
 *  teaching. Every word of the shorter side must match a word of the
 *  longer side, with at most 2 unmatched words overall; single-word
 *  questions never match (they are greetings or places, never taught). */
export function findTaughtAnswer(msg: string, taught?: TaughtAnswerRow[]): TaughtAnswerRow | null {
  if (!taught || taught.length === 0) return null;
  const msgWords = msg.split(" ");
  let best: { row: TaughtAnswerRow; extra: number } | null = null;
  for (const row of taught) {
    const q = norm(row.question);
    if (q === msg) return row;
    const qWords = q.split(" ");
    if (Math.min(msgWords.length, qWords.length) < 2) continue;
    const used = new Array<boolean>(qWords.length).fill(false);
    let matched = 0;
    for (const w of msgWords) {
      const idx = qWords.findIndex((qw, i) => !used[i] && (qw === w || fuzzyWord(w, qw) || fuzzyWord(qw, w)));
      if (idx >= 0) { used[idx] = true; matched++; }
    }
    const shorter = Math.min(msgWords.length, qWords.length);
    const extra = (msgWords.length - matched) + (qWords.length - matched);
    if (matched === shorter && extra <= 2 && (best === null || extra < best.extra)) best = { row, extra };
  }
  return best?.row ?? null;
}

/** Nearest intents, by keyword overlap — for the fallback. */
const INTENT_CATALOG: Array<{ keys: string[]; ask: string }> = [
  { keys: ["saving", "bachat", "summary", "hisab"], ask: "saving summary batao" },
  { keys: ["driver", "hamza"], ask: "driver ko kitna dena hai" },
  { keys: ["pending", "baaki", "baki"], ask: "pending trips kitni hain" },
  { keys: ["rate"], ask: "rate kitna laga" },
  { keys: ["petrol"], ask: "petrol price kya hai" },
  { keys: ["bill", "kiraya"], ask: "Lahore ka bill kitna" },
  { keys: ["trip", "trips", "safar"], ask: "kitni trips hain" },
  { keys: ["kharcha", "expense"], ask: "total kharcha kitna hai" },
  { keys: ["settlement"], ask: "Hamza ki settlement batao" },
  { keys: ["km", "meter"], ask: "total km kitne hain" },
  { keys: ["deal"], ask: "total deal kitni hui" },
  { keys: ["aakhri", "last", "latest", "pichli"], ask: "aakhri trip batao" },
];

function unknownWithSuggestions(msg: string, data?: HelperData): HelperAction {
  // A place name one typo away is worth asking about directly.
  if (data) {
    const place = findPlaceInMessage(msg, data);
    if (place && !place.exact) {
      return { type: "answer", text: `Us naam ki jagah nahi mili — kya tumhara matlab ${place.place.name} tha? Us ka bill poochne ke liye "${place.place.name} ka bill kitna" likho.` };
    }
  }
  const scored = INTENT_CATALOG
    .map((c) => ({ ask: c.ask, score: c.keys.filter((k) => fuzzyHas(msg, k)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  const picks: string[] = [];
  for (const s of scored) if (picks.length < 3 && !picks.includes(s.ask)) picks.push(s.ask);
  const defaults = ["saving summary batao", "driver ko kitna dena hai", "Lahore ka bill kitna"];
  for (const d of defaults) if (picks.length < 3 && !picks.includes(d)) picks.push(d);
  // `teach` carries the normalised question: the UI asks the user for
  // this question's answer and stores the next message as the taught
  // answer (teach mode, v3).
  return { type: "answer", text: `${UNKNOWN_TEXT} Ya in mein se ek poochho: ${picks.map((p) => `"${p}"`).join(" · ")}. Is sawal ka jawab pata hai to bata do — main yaad rakhunga.`, teach: msg };
}

const GREETINGS = new Set(["salam", "assalamualaikum", "assalam", "walaikum", "aoa", "hello", "hi", "hey", "adaab", "salaam"]);

export function handleHelperMessage(raw: string, data: HelperData, ctx?: HelperContext): HelperAction {
  const msg = norm(raw);
  if (!msg) return { type: "unknown" };
  // Single-word keys also match one typo away ("petrl" = petrol);
  // multi-word keys match as an exact phrase.
  const has = (...words: string[]) => words.some((w) => fuzzyHas(msg, w));
  const words = msg.split(" ");
  const c = ctx ?? createHelperContext();

  // Teach mode (v3): a question the user already taught an answer for
  // wins over everything — including negation below, so a taught
  // "Lahore ka bill nahi kitna" still returns its taught answer.
  const taught = findTaughtAnswer(msg, data.taughtAnswers);
  if (taught) return { type: "answer", text: taught.answer };

  // A bare clarification ("Kea?", "kya?") repeats the last answer; with
  // no last answer it is just unknown.
  if (words.length === 1 && CLARIFICATION.has(words[0])) {
    if (c.lastAnswer) return { type: "answer", text: c.lastAnswer };
    return unknownWithSuggestions(msg, data);
  }
  if (msg === "kya hai" || msg === "dobara batao" || msg === "phir se batao") {
    if (c.lastAnswer) return { type: "answer", text: c.lastAnswer };
    return unknownWithSuggestions(msg, data);
  }

  // Negation (v3): "Lahore ka bill nahi kitna" is not a bill question —
  // it goes to the unknown path instead of answering a bill.
  if (words.some((w) => NEGATION.has(w))) return unknownWithSuggestions(msg, data);

  // A message that is only a greeting.
  if (words.length <= 3 && words.every((w) => GREETINGS.has(w))) {
    return { type: "answer", text: "Walaikum salam! Kya poochna hai — saving, driver, bill, ya trip add karni hai?" };
  }

  // Small talk — short messages only, so "theek karo" (a command) never
  // lands here.
  if (words.length <= 4 && (msg.includes("kaisa ho") || msg.includes("kya haal") || msg.includes("haal hai") || msg.includes("theek ho"))) {
    return { type: "answer", text: "Main theek hoon, shukriya! Aap sunao — bill, saving, driver, kuch poochna hai?" };
  }
  if (words.length <= 3 && has("shukriya", "shukran", "thanks", "thank")) {
    return { type: "answer", text: "Koi baat nahi! Aur kuch chahiye to batao." };
  }
  if (has("tum kaun ho", "tumhara naam", "tum kon ho", "who are you")) {
    return { type: "answer", text: "Main tumhara offline helper hoon — tumhare trips, kharche aur hisab se jawab deta hoon, bina net ke." };
  }

  // Commands use EXACT matching: a fuzzy command word is dangerous —
  // "batao" is one edit from "hatao" (delete) and "Jhang" from
  // "change" (edit). Question words below use the fuzzy `has`.
  const hasExact = (...words: string[]) => words.some((w) => msg.includes(w));
  const isDelete = hasExact("delete", "delete karo", "hatao", "mitao", "remove", "khatam");
  const isEdit = hasExact("edit", "badlo", "change", "update", "theek karo");
  const isAdd = hasExact("add karo", "add", "save karo", "likho", "likh do", "daalo", "daal do", "jama karo");

  // ---- Commands (verbs win over question words) ----
  if (isDelete) return handleDelete(msg, data);
  if (isEdit && has("trip")) return handleEditTrip(msg, data);
  if (isAdd && has("trip")) return handleAddTrip(msg, data);
  if (isAdd && (has("expense", "kharcha"))) return handleAddExpense(msg, data);
  // A bare "expense 500 oil" (no verb) is an add too; a message starting
  // with "trip" + a km figure is a trip add ("trip Jhang 100 km rate 43").
  // A statement like "Lahore trip 482 km thi" is NOT — it does not start
  // with "trip", so it falls through to the questions below.
  if (has("expense", "kharcha") && firstNumber(msg) !== null) return handleAddExpense(msg, data);
  if ((msg.startsWith("trip") || msg.startsWith("nayi trip") || msg.startsWith("new trip")) && /km/.test(msg) && firstNumber(msg) !== null) return handleAddTrip(msg, data);

  // What it can do ("tum kya kar sakte ho").
  if (has("kya kar sakte", "kya kar sakta", "kya kar sakti", "help", "madad", "kya pooch", "kya poochh")) {
    return { type: "answer", text: "Main ye kar sakta hoon: saving, driver, pending trips, rate, petrol, bill, trips aur kharcha bata sakta hoon — aur trip/expense add, edit ya delete kar sakta hoon. Koi sawal likho ya upar wala option chuno." };
  }

  // ---- Questions ----
  // Driver-owed beats the fuzzy "bacha" ~ "bachat" summary match (v3):
  // "hamza ka hisab kitna bacha" is a driver question, not a saving
  // one — an exact intent word ("hisab") + a driver name decides it.
  // A real "bachat" question has no driver name and still reaches the
  // summary branch below.
  if (mentionsDriver(msg, data) && (words.includes("hisab") || has("baaki", "baki", "baqi", "bacha")) && !has("settlement")) {
    return { type: "answer", text: driverOwedText(data) };
  }
  if (has("summary", "saving", "bachat", "hisab batao", "poora hisab")) {
    // A bare "saving kitni?" right after a bill means THAT bill's saving.
    if (c.lastIntent === "bill" && c.lastBill && c.lastBill.fuelCost > 0 &&
        (msg === "saving kitna" || msg === "saving kitna hai" || msg === "bachat kitna" || msg === "kitna saving" || msg === "saving")) {
      const b = c.lastBill;
      return { type: "answer", text: `${b.place} ki saving ${fmtRs(b.saving)} hai (bill ${fmtRs(b.totalBill)} − fuel ${fmtRs(b.fuelCost)} − toll ${fmtRs(b.toll)}).` };
    }
    if (has("month", "mahina", "is month")) return { type: "answer", text: summaryText(data, "month") };
    if (has("week", "hafta", "is week")) return { type: "answer", text: summaryText(data, "week") };
    return { type: "answer", text: summaryText(data, "all") };
  }
  // Settlement lookup (by driver name or date) — before the driver branch.
  if (has("settlement")) {
    const found = settlementText(msg, data);
    if (found) return found;
  }
  // Driver: what is still owed ("driver ko kitna dena baaki hai").
  if (has("driver") && has("baaki", "baki", "baqi", "remaining", "rehta")) {
    return { type: "answer", text: driverOwedText(data) };
  }
  if (has("driver")) {
    return { type: "answer", text: driverText(data) };
  }
  if (has("pending", "hisab baaki", "baaki", "baki", "rehta", "reh gaya")) {
    return { type: "answer", text: pendingText(data) };
  }
  // Petrol: when was it last updated.
  if (has("petrol") && has("kab", "update", "updated", "last")) {
    const s = data.settings;
    if (s?.petrolPricePerLitre == null || !s.petrolPriceSetOn) return { type: "answer", text: petrolText(data) };
    const today = new Date().toISOString().slice(0, 10);
    const days = Math.round((Date.parse(today) - Date.parse(s.petrolPriceSetOn)) / 86400000);
    const age = days <= 0 ? " — aaj" : days === 1 ? " — kal" : ` — ${days} din pehle`;
    return { type: "answer", text: `Petrol last updated: ${fmtDateShort(s.petrolPriceSetOn)} (${fmtRs(s.petrolPricePerLitre)}/L)${age}.` };
  }
  // Fuel on a trip ("Lahore trip ka fuel kitna laga") — or on the last
  // place asked about ("fuel kitna?" right after a bill).
  if (has("fuel") || (has("petrol") && has("laga", "lagega", "lagta"))) {
    let target: TripRow | undefined;
    for (const w of placeWords(msg)) {
      const found = matchTrips(data.trips, w);
      if (found.length) { target = latestTrip(found); break; }
    }
    if (!target && c.lastTripId) target = data.trips.find((t) => t.id === c.lastTripId);
    if (!target && c.lastBill && c.lastBill.fuelCost > 0) {
      const litres = Number.isInteger(c.lastBill.fuelLitres) ? String(c.lastBill.fuelLitres) : c.lastBill.fuelLitres.toFixed(2);
      return { type: "answer", text: `Fuel — ${c.lastBill.place}: ${litres} L, ${fmtRs(c.lastBill.fuelCost)}.` };
    }
    if (!target) target = latestTrip(data.trips);
    if (!target) return { type: "answer", text: "Abhi koi trip nahi hai." };
    const litres = Number.isInteger(target.fuelLitres) ? String(target.fuelLitres) : target.fuelLitres.toFixed(2);
    return { type: "answer", text: `Fuel — ${target.fromName} → ${target.toName} (${fmtDateShort(target.date)}): ${litres} L, ${fmtRs(target.fuelCost)}.` };
  }
  // Petrol price — but "petrol par kitna kharcha" is an expense
  // question (petrol is a category now); the expense branch below
  // answers it, so a kharcha message never lands here.
  if (has("petrol") && !has("kharch", "expense")) {
    return { type: "answer", text: petrolText(data) };
  }
  // A bill question that mentions a rate ("Lahore ka bill rate 45")
  // is a bill question, not a rate question.
  if (has("rate") && !has("bill", "kiraya", "fare")) {
    return { type: "answer", text: rateText(data) };
  }
  if (has("total km", "kitna km", "kul km", "meter", "odometer", "total safar", "kitna safar")) {
    return { type: "answer", text: kmText(data) };
  }
  if (has("sync", "login", "account")) {
    return { type: "answer", text: data.syncStatus ? `Sync: ${data.syncStatus}` : "Not signed in — your data lives only on this phone. Sign in from More → Account & sync to sync it." };
  }
  if (has("backup")) {
    const at = data.settings?.lastBackupAt;
    return { type: "answer", text: at ? `Last backup: ${fmtDateShort(at.slice(0, 10))}.` : "No backup yet — take one from More → Backup & restore." };
  }
  // Longest / shortest trip.
  if ((has("sab se") || has("sabse")) && has("lambi", "lamba", "longest", "long")) {
    if (data.trips.length === 0) return { type: "answer", text: "Abhi koi trip nahi hai." };
    const t = [...data.trips].sort((a, b) => b.totalKm - a.totalKm)[0];
    return { type: "answer", text: `Sab se lambi trip: ${t.fromName} → ${t.toName}, ${t.totalKm} km, bill ${fmtRs(t.totalQuote)} (${fmtDateShort(t.date)}).` };
  }
  if ((has("sab se") || has("sabse")) && has("chhoti", "chhota", "shortest", "short")) {
    if (data.trips.length === 0) return { type: "answer", text: "Abhi koi trip nahi hai." };
    const t = [...data.trips].sort((a, b) => a.totalKm - b.totalKm)[0];
    return { type: "answer", text: `Sab se chhoti trip: ${t.fromName} → ${t.toName}, ${t.totalKm} km, bill ${fmtRs(t.totalQuote)} (${fmtDateShort(t.date)}).` };
  }
  // Latest trip.
  if (has("aakhri trip", "akhri trip", "pichli trip", "pichhla trip", "last trip", "latest trip")) {
    const t = latestTrip(data.trips);
    if (!t) return { type: "answer", text: "Abhi koi trip nahi hai." };
    return { type: "answer", text: tripDetailText(t, data.settlements, "Aakhri trip") };
  }
  // Toll on a trip — before the trip search, or "Lahore ka toll" would
  // be answered as a trip search (every non-stop word matches a trip).
  if (has("toll")) {
    let target: TripRow | undefined;
    for (const w of placeWords(msg)) {
      const found = matchTrips(data.trips, w);
      if (found.length) { target = latestTrip(found); break; }
    }
    if (!target && c.lastTripId) target = data.trips.find((t) => t.id === c.lastTripId);
    if (!target && c.lastBill) {
      return { type: "answer", text: `Toll — ${c.lastBill.place}: ${fmtRs(c.lastBill.toll)}.` };
    }
    if (!target) target = latestTrip(data.trips);
    if (!target) return { type: "answer", text: "Abhi koi trip nahi hai." };
    return { type: "answer", text: `Toll — ${target.fromName} → ${target.toName} (${fmtDateShort(target.date)}): ${fmtRs(target.toll)}.` };
  }
  if (has("bill", "kiraya", "fare")) {
    return { type: "answer", text: billText(msg, data, c) };
  }
  // Total deal vs the intended rate.
  if (has("deal")) {
    const o = computeOdometer(data.settlements, data.expenses, data.trips, data.settings);
    if (data.settlements.length === 0) return { type: "answer", text: "Abhi koi deal nahi hui — koi settlement nahi hai." };
    if (!o.ready) return { type: "answer", text: `Total deal: ${fmtRs(o.totalDeal)}. Meter readings add karo (More → Car) for the rate comparison.` };
    if (o.impliedRate === null || o.intendedRate === null || o.dealShortfall === null) {
      return { type: "answer", text: `Total deal: ${fmtRs(o.totalDeal)} on ${o.totalKm} km. Actual rate ${o.impliedRate !== null ? fmtRate(o.impliedRate) : "—"}. Intended rate set nahi hai.` };
    }
    const diff = o.dealShortfall;
    const head = `Total deal: ${fmtRs(o.totalDeal)} on ${o.totalKm} km. Actual rate ${fmtRate(o.impliedRate)} (intended ${fmtRate(o.intendedRate)})`;
    if (diff < 0) return { type: "answer", text: `${head} — deal is ${fmtRs(-diff)} better than intended.` };
    if (diff > 0) return { type: "answer", text: `${head} — deal is ${fmtRs(diff)} less than intended.` };
    return { type: "answer", text: `${head} — deal is exactly as intended.` };
  }
  // How many trips.
  if (has("kitna trip", "total trip", "kul trip", "trips kitna", "kitna trips", "total trips", "how many trip", "many trips")) {
    if (data.trips.length === 0) return { type: "answer", text: "Abhi koi trip nahi hai." };
    const settled = settledTripIds(data.settlements);
    const settledCount = data.trips.filter((t) => settled.has(t.id)).length;
    return { type: "answer", text: `Total trips: ${data.trips.length}. Settled: ${settledCount}, pending: ${data.trips.length - settledCount}.` };
  }
  // Trip search by place name ("Lahore ki trip", or just "Lahore").
  // A bare place with no saved trip gets its computed bill instead.
  // The place match only opens this branch on a place signal: an
  // explicit trip/bill question, or a message that is (nearly) just
  // the place name. Otherwise an ordinary word that happens to be a
  // place name or alias ("khud" is an alias of a Chak, "bara" is a
  // village) would hijack the question — and a later branch (expense,
  // owner, car-given, average) owns messages with those intents.
  const place = findPlaceInMessage(msg, data);
  const placeIntent = has("bill", "kiraya", "fare", "jana", "jao", "jaana", "kahan", "kidhar");
  const contentWords = words.filter((w) => w.length >= 3 && !PLACE_STOP.has(w));
  const barePlace = place !== null && contentWords.length > 0 && contentWords.every((w) =>
    [place.place.name, ...(place.place.aliases ?? [])].some((n) =>
      norm(n).split(" ").some((pw) => fuzzyWord(w, pw) || fuzzyWord(pw, w))));
  const laterIntent = has("kharch", "expense", "owner", "mera hissa", "mere paas", "kitna bacha", "bacha kitna", "mera kitna", "average", "ausat", "mileage") ||
    (has("gari", "car") && has("kab", "mili", "di", "given"));
  if ((has("trip", "trips", "safar") || words.every((w) => w.length < 3 || PLACE_STOP.has(w) || matchTrips(data.trips, w).length > 0) || (place && (placeIntent || barePlace))) && !laterIntent) {
    for (const w of placeWords(msg)) {
      const found = matchTrips(data.trips, w);
      if (found.length) {
        const t = latestTrip(found)!;
        c.lastPlace = t.toName;
        c.lastPlaceId = t.toId;
        c.lastTripId = t.id;
        c.lastIntent = "trip";
        c.lastBill = { place: t.toName, totalBill: t.totalQuote, saving: t.estimatedSaving, fuelCost: t.fuelCost, fuelLitres: t.fuelLitres, toll: t.toll, totalKm: t.totalKm };
        return { type: "answer", text: tripDetailText(t, data.settlements, "Latest trip") };
      }
    }
    if (place) {
      const rate = parseRate(msg, data);
      if (rate !== null) {
        const computed = computeBill(place.place, data, rate, isReturnFromMsg(msg));
        if (computed) {
          c.lastPlace = computed.place;
          c.lastPlaceId = computed.placeId;
          c.lastIntent = "bill";
          c.lastBill = { place: computed.place, totalBill: computed.totalBill, saving: computed.saving, fuelCost: computed.fuelCost, fuelLitres: computed.fuelLitres, toll: computed.toll, totalKm: computed.totalKm };
          return { type: "answer", text: computed.text };
        }
      }
      if (place.exact) return { type: "answer", text: `${place.place.name} ki road km mere paas nahi hai — Quote screen par jaa kar km manually likh lo.` };
    }
  }
  // Expenses: total, by category, this month/week, biggest.
  if (has("kharch", "expense")) {
    return { type: "answer", text: expenseText(msg, data) };
  }
  // Owner keeps.
  if (has("owner", "mera hissa", "mere paas", "kitna bacha", "bacha kitna", "mera kitna")) {
    const t = summarize(data.settlements, data.expenses, null);
    return { type: "answer", text: `Owner keeps (aapka hissa): ${fmtRs(t.ownerKeeps)}. Total deal ${fmtRs(t.totalDeal)} · Driver paid ${fmtRs(t.driverPaid)} · Expenses ${fmtRs(t.expensesCounted)}.` };
  }
  // When was the car given.
  if (has("gari", "car") && has("kab", "mili", "di", "given")) {
    const given = data.settings?.carGivenOn;
    if (!given) return { type: "answer", text: "Car dene ki date set nahi hai — More → Car mein likh lo." };
    return { type: "answer", text: `Car ${fmtDateShort(given)} ko di gayi thi.` };
  }
  // Average km/L (a "rate" question was already answered above).
  if (has("average", "ausat", "mileage")) {
    const s = data.settings;
    if (s?.avgKmpl == null) return { type: "answer", text: "Average abhi set nahi hai — Quote screen par ek dafa likh lo." };
    return { type: "answer", text: `Average: ${s.avgKmpl} km/L${s.avgKmplSetOn ? ` (as of ${s.avgKmplSetOn})` : ""}.` };
  }
  return unknownWithSuggestions(msg, data);
}

/** Words that are part of the command itself, never a place name. */
const ADD_COMMAND_WORDS = ["trip", "add", "karo", "kar", "do", "likho", "likh", "daalo", "daal", "jama", "save", "nayi", "new"];

function handleAddTrip(msg: string, data: HelperData): HelperAction {
  const kmMatch = msg.match(/([\d,]+(?:\.\d+)?)\s*km/);
  const rateMatch = msg.match(/rate\s*([\d,]+(?:\.\d+)?)/);
  if (!kmMatch) return { type: "answer", text: "Km bhi batao — jaise: trip add karo Chichawatni se Jhang 100 km rate 43." };
  const km = parseFloat(kmMatch[1].replace(/,/g, ""));
  if (km <= 0) return { type: "answer", text: "Km 0 se zyada hona chahiye." };
  // From / to: "X se Y <km>" wins; otherwise the words before "<km>" are the destination.
  let from = "Chichawatni";
  let to = "";
  const seIdx = msg.indexOf(" se ");
  if (seIdx >= 0) {
    const before = msg.slice(0, seIdx);
    const fromWord = before.split(" ").filter((w) => !ADD_COMMAND_WORDS.includes(w)).pop();
    if (fromWord) from = fromWord[0].toUpperCase() + fromWord.slice(1);
    const after = msg.slice(seIdx + 4, kmMatch.index);
    to = after.trim().split(" ").filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
  } else {
    const before = msg.slice(0, kmMatch.index);
    const words = before.split(" ").filter((w) => w && !ADD_COMMAND_WORDS.includes(w));
    to = words.map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
  }
  if (!to) return { type: "answer", text: "Kahan ki trip hai? Jaise: trip add karo Chichawatni se Jhang 100 km rate 43." };
  let rate = rateMatch ? parseFloat(rateMatch[1].replace(/,/g, "")) : null;
  if (rate === null) rate = data.settings?.ratePerKm ?? null;
  if (rate === null || rate <= 0) return { type: "answer", text: "Rate bhi batao — jaise 'rate 43' — ya Quote screen par rate ek dafa set kar lo." };
  if (data.settings?.avgKmpl == null || data.settings?.petrolPricePerLitre == null) {
    return { type: "answer", text: "Average km/L or petrol price is not set yet — open the Quote screen once and enter them there." };
  }
  return { type: "addTrip", from, to, km, rate };
}

function handleAddExpense(msg: string, _data: HelperData): HelperAction {
  const amount = firstNumber(msg);
  if (amount === null || amount <= 0) return { type: "answer", text: "Amount bhi batao — jaise: expense 500 oil." };
  const category = expenseCategory(msg);
  // The note is the words that are not the command, the amount, or the category word.
  const note = msg
    .replace(/expense|add|karo|kar|kharcha|kharch|daalo|daal|likho|likh|jama|save/g, "")
    .replace(/[\d,]+(?:\.\d+)?/g, "")
    .replace(/\brs\b|\brupay\b|\brupees\b|\bpkr\b/g, "")
    .replace(/oil|tyre|tire|insurance|maintenance|service|repair|fix|petrol|khana|food/g, "")
    .trim()
    .split(" ").filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
  return { type: "addExpense", amount: Math.round(amount), category, note: note || (category[0].toUpperCase() + category.slice(1)) };
}

function handleEditTrip(msg: string, data: HelperData): HelperAction {
  const rateMatch = msg.match(/rate\s*([\d,]+(?:\.\d+)?)/);
  const kmMatch = msg.match(/([\d,]+(?:\.\d+)?)\s*km/);
  if (!rateMatch && !kmMatch) return { type: "answer", text: "Kya badalna hai? Jaise: Lahore wali trip edit karo rate 45 — ya km 120." };
  const field: "ratePerKm" | "totalKm" = rateMatch ? "ratePerKm" : "totalKm";
  const value = parseFloat(((rateMatch ?? kmMatch)![1]).replace(/,/g, ""));
  if (value <= 0) return { type: "answer", text: "Nayi value 0 se zyada honi chahiye." };
  // The place word: everything except the command words and the numbers.
  const place = msg
    .replace(/trip|edit|karo|kar|badlo|change|update|theek|wali|wala/g, "")
    .replace(/rate\s*[\d,]+(?:\.\d+)?/g, "")
    .replace(/[\d,]+(?:\.\d+)?\s*km/g, "")
    .trim().split(" ").filter(Boolean)[0] ?? "";
  const pending: PendingCommand = { kind: "editTrip", place, field, value };
  const matches = matchTrips(data.trips, place);
  if (matches.length === 0) return { type: "answer", text: `Us naam ki koi trip nahi mili${place ? ` (${place})` : ""}.` };
  if (matches.length > 1) {
    return { type: "askWhich", kind: "trip", matches: matches.map((t) => ({ id: t.id, label: `${tripLabel(t)} · ${t.date}` })), pending };
  }
  const t = matches[0];
  return { type: "editTrip", id: t.id, patch: { [field]: value }, describe: `${t.fromName} → ${t.toName}: ${field === "ratePerKm" ? `rate ${t.ratePerKm} → ${value}` : `km ${t.totalKm} → ${value}`}` };
}

function handleDelete(msg: string, data: HelperData): HelperAction {
  const isExpense = msg.includes("expense") || msg.includes("kharcha") || msg.includes("kharch");
  if (isExpense) {
    const amount = firstNumber(msg);
    const matches = data.expenses.filter((x) => {
      if (amount !== null && x.amount === amount) return true;
      const words = msg.split(" ").filter((w) => w.length >= 3);
      return words.some((w) => x.note.toLowerCase().includes(w) || x.category.includes(w));
    });
    if (matches.length === 0) return { type: "answer", text: "Us jaisa koi expense nahi mila." };
    if (matches.length > 1) {
      return { type: "askWhich", kind: "expense", matches: matches.map((x) => ({ id: x.id, label: `${x.category} · ${fmtRs(x.amount)} · ${x.note || "—"} · ${x.date}` })), pending: { kind: "deleteExpense", place: msg } };
    }
    const x = matches[0];
    return { type: "deleteExpense", id: x.id, describe: `${x.category} · ${fmtRs(x.amount)} · ${x.note || "—"} · ${x.date}` };
  }
  // Trip delete: the place word is everything except the command words.
  const place = msg
    .replace(/trip|delete|karo|kar|hatao|mitao|remove|khatam|wali|wala/g, "")
    .trim().split(" ").filter(Boolean)[0] ?? "";
  const pending: PendingCommand = { kind: "deleteTrip", place };
  const matches = matchTrips(data.trips, place);
  if (matches.length === 0) return { type: "answer", text: `Us naam ki koi trip nahi mili${place ? ` (${place})` : ""}.` };
  if (matches.length > 1) {
    return { type: "askWhich", kind: "trip", matches: matches.map((t) => ({ id: t.id, label: `${tripLabel(t)} · ${t.date}` })), pending };
  }
  const t = matches[0];
  return { type: "deleteTrip", id: t.id, describe: tripLabel(t) };
}

/** Resolve an askWhich choice into the concrete action. */
export function resolveHelperAction(pending: PendingCommand, id: string, data: HelperData): HelperAction {
  if (pending.kind === "deleteTrip") {
    const t = data.trips.find((x) => x.id === id);
    if (!t) return { type: "answer", text: "Wo trip ab nahi hai." };
    return { type: "deleteTrip", id, describe: tripLabel(t) };
  }
  if (pending.kind === "deleteExpense") {
    const x = data.expenses.find((e) => e.id === id);
    if (!x) return { type: "answer", text: "Wo expense ab nahi hai." };
    return { type: "deleteExpense", id, describe: `${x.category} · ${fmtRs(x.amount)} · ${x.note || "—"} · ${x.date}` };
  }
  const t = data.trips.find((x) => x.id === id);
  if (!t || !pending.field || pending.value === undefined) return { type: "answer", text: "Wo trip ab nahi hai." };
  return { type: "editTrip", id, patch: { [pending.field]: pending.value }, describe: `${t.fromName} → ${t.toName}: ${pending.field === "ratePerKm" ? `rate ${t.ratePerKm} → ${pending.value}` : `km ${t.totalKm} → ${pending.value}`}` };
}
