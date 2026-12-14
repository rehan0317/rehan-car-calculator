import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { currentAuthUid, logInWithEmail, logOut, sendPasswordReset, signUpWithEmail, watchAuth, type AuthUserInfo } from "./lib/auth";
import { AutoSync, statusView, type SyncState as AutoSyncState } from "./lib/autoSync";
import { announceUndo, deleteCustomPlace as deleteCustomPlaceUndoable, deleteExpense, deleteSettlement as deleteSettlementUndoable, deleteTrip, emitUndone, onUndoable, onUndone, putSynced, putWithUndo, resetRouteOverride, undoBundle, UNDO_WINDOW_MS, type UndoBundle } from "./lib/deletes";
import { authErrorMessage, countUnsynced, getLastSyncAt, recordDelete, syncNow, MAX_PHOTO_SYNC_CHARS } from "./lib/sync";
import { calcQuoteV2, calcManualSettlement, findDoubleCountedIds, haversineKm, parseInput, roundPKR, round2, settlementPrefill, type QuoteV2Input } from "./lib/calc";
import { activeDbOwnedBy, attachGuestTo, declineGuest, enterAccount, guestOfferFor, knownAccounts, GUEST_DB } from "./lib/accounts";
import { activeDbName, db, getSettings, requestPersistence, todayISO, uid, daysSince, APP_VERSION, SCHEMA_VERSION, type CarRow, type DriverRow, type ExpenseRow, type RouteOverrideRow, type SettlementRow, type SettingsRow, type TaughtAnswerRow, type TripRow } from "./lib/db";
import { periodRange, summarize, type SummaryPeriod } from "./lib/summary";
import { computeOdometer, pendingStats, roundRate } from "./lib/odometer";
import { buildQuickSettlement, settlementByTrip } from "./lib/quickSettle";
import { cycleMonthRange, cyclePosition, cycleWeekRange, formatRangeShort, DEFAULT_CAR_GIVEN_ON } from "./lib/cycle";
import { loadPlaces, loadSeedRoutes, resolveRoute, liveLookupKm, routeId, invalidatePlacesCache, placeType, placeLocation, routeConfidence, type Place, type ResolvedRoute, type SeedRoute } from "./lib/routes";
import { normalise, searchPlaces, searchWithFallback, groupHits, type PlaceGroup, type SearchHit } from "./lib/search";
import { placeMeta } from "./lib/places";
import { applyBackup, buildBackup, deletedRowsInBackup, downloadText, exportCsv, hasUserData, listLocalSnapshots, restoreLocalSnapshot, saveLocalSnapshot, shareBackup, validateBackup, type BackupFile, type SnapshotInfo } from "./lib/backup";
import { loadQuoteDraft, saveQuoteDraft, type QuoteDraft } from "./lib/quoteDraft";
import { fetchLatestPetrolPrice } from "./lib/petrol";
import { watchServiceWorkerUpdate, applyServiceWorkerUpdate, checkForUpdate } from "./lib/swUpdate";
import { buildTimeISO, formatBuildStamp } from "./lib/version";
import { handleHelperMessage, resolveHelperAction, createHelperContext, HELPER_CHIPS, UNKNOWN_TEXT, type HelperAction, type HelperContext, type HelperData, type PendingCommand } from "./lib/assistant";

const fmtRs = (n: number) => `Rs ${Math.round(n).toLocaleString("en-PK")}`;
/** Rate per km with one decimal, e.g. "Rs 43/km", "Rs 41.2/km". */
const fmtRate = (n: number) => `Rs ${roundRate(n)}/km`;
const fmtNum = (n: number | null) => (n === null ? "" : String(n));
const fmtDateShort = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };

/** Money figure for the hero spots (bill, saving, totals): the "Rs" is a
 *  small quiet prefix and the digits carry the weight, so a glance reads
 *  the number. textContent stays exactly fmtRs(n) ("Rs 21,666"), so every
 *  copy, search and test sees the same string as before. */
/** Money that counts up/down to its new value (2026-12-13, alive UI):
 *  350 ms ease-out via useAnimatedNumber; instant under reduced motion. */
function CountMoney(props: { n: number; class?: string }) {
  const v = useAnimatedNumber(props.n);
  return <Money n={v} class={props.class ? `count-up ${props.class}` : "count-up"} />;
}

function Money(props: { n: number; class?: string }) {
  const s = fmtRs(props.n);
  return <span class={props.class ? `money ${props.class}` : "money"}><span class="money-cur">Rs</span>{" "}{s.slice(3)}</span>;
}

/** Chevron icon (one stroke family with the rest of the app). */
function Chevron(props: { open?: boolean; dir?: "down" | "right" }) {
  const rot = props.dir === "right" ? (props.open ? 90 : 0) : (props.open ? 180 : 0);
  return (
    <svg class="chev-ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style={{ transform: `rotate(${rot}deg)` }}>
      {props.dir === "right" ? <path d="M9 6l6 6-6 6" /> : <path d="M6 9l6 6 6-6" />}
    </svg>
  );
}

/** Helper text behind an (i): long explanations stay one tap away instead
 *  of crowding every form. The text stays in the DOM (hidden), so nothing
 *  is lost — tap (i) and it opens right under the field. */
function InfoTip(props: { label: string; children: any; testId?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div class="infotip">
      <button type="button" class={open ? "infotip-btn open" : "infotip-btn"} aria-expanded={open} aria-label={`About ${props.label}`} data-testid={props.testId} onClick={() => setOpen(!open)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.6v.4" /></svg>
        <span>{props.label}</span>
      </button>
      <div class="infotip-body" hidden={!open}>{props.children}</div>
    </div>
  );
}

/** Auto-dismissing toast: every screen's confirmation message (`Trip
 *  saved.` / `Expense saved.` / `Settlement saved.` / `Restore done…` /
 *  `Route hidden.` …) renders through this, instead of a static green
 *  line under the form. Playwright expect() polls, so the 2.5s lifetime
 *  does not break the existing message assertions. */
function Toast(props: { msg: string; clear: () => void }) {
  useEffect(() => {
    const t = setTimeout(props.clear, 2500);
    return () => clearTimeout(t);
  }, [props.msg]);
  return (
    <div class="toast" role="status" data-testid="toast">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#4ADE80" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5" /></svg>
      {props.msg}
    </div>
  );
}

/** Numeric field. Focus SELECTS the current value so typing replaces it
 *  — without this, tapping the km box (showing 138) and typing "5"
 *  appended to "1385", and the blur then saved that as the route's
 *  permanent override (2026-12-12 Multan 1195 km bug). */
function NumField(props: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; testId?: string; onBlur?: () => void; suffix?: string }) {
  return (
    <label class="field">
      <span>{props.label}</span>
      <span class={props.suffix ? "affix-wrap has-affix" : "affix-wrap"}>
        <input data-testid={props.testId} type="text" inputMode="decimal" autocomplete="off"
          value={props.value} placeholder={props.placeholder ?? ""}
          onFocus={(e) => e.currentTarget.select()}
          onInput={(e) => props.onChange((e.target as HTMLInputElement).value)}
          onBlur={props.onBlur} />
        {props.suffix && <span class="affix" aria-hidden="true">{props.suffix}</span>}
      </span>
    </label>
  );
}

/** Route facts the picker needs for its Maps-style rows and place
 *  sheet: road km, drive time and tolls, all from the offline seed
 *  (plus the owner's route overrides). No network anywhere here. */
export interface PickerRoute {
  km: number;
  /** Seed km before any user override — picker rows/subtitles identify
   *  the place by the saved-route km, never by a possibly stale
   *  override (2026-12-12: a poisoned 1195 km override on Multan). */
  seedKm: number | null;
  durationMin: number | null;
  tollOut: number | null;
  tollBack: number | null;
  tollKnown: boolean;
  /** Seed route trust (places v3): true when the seed route is
   *  auto-added/flagged ("APPROXIMATE … verify with odometer"). Search
   *  rows then show its km grey with "~". Overrides keep the seed's value. */
  approx?: boolean;
}

type PickerFilter = "all" | "cities" | "nearby" | "recent";
interface PickerEntry {
  place: Place;
  section: "favourite" | "recent" | "nearby" | "result";
  matchedText: string;
  distanceKm: number | null;
  /** Result group header (Cities & towns / Areas in cities / Villages)
   *  when the typed list is grouped (2+ groups and 6+ rows), else null. */
  group?: string | null;
}

/** Same place listed twice in the seed (OSM has ~330 same-name pairs
 *  within a couple of km, e.g. two "Ali Pur" nodes): show it once, keeping
 *  the better-ranked row. Different names, or the same name far apart
 *  (a real second village), both stay. */
function dedupeHits<T extends Place>(hits: SearchHit<T>[]): SearchHit<T>[] {
  const seenIds = new Set<string>();
  const kept: SearchHit<T>[] = [];
  for (const h of hits) {
    if (seenIds.has(h.item.id)) continue;
    const key = normalise(h.item.name);
    const twin = kept.find((k) => normalise(k.item.name) === key
      && !!k.item.lat && !!h.item.lat
      && haversineKm(k.item.lat, k.item.lon, h.item.lat, h.item.lon) < 2);
    if (twin) continue;
    seenIds.add(h.item.id);
    kept.push(h);
  }
  return kept;
}

/** Left icon per result group (spec: the only colour on the row). */
function GroupIcon(props: { group: PlaceGroup | "custom"; kind?: string | null }) {
  const k = (props.kind ?? "").toLowerCase();
  if (props.group === "custom") {
    return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>;
  }
  if (props.group === "city") {
    return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 21V9l6-3v15M9 21V3l8 4v14M17 21v-8l4 2v6M2 21h20" /></svg>;
  }
  if (props.group === "village") {
    return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 11 12 4l9 7M5 10v10h14V10M10 20v-5h4v5" /></svg>;
  }
  if (k.includes("hospital")) {
    return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
  }
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" /></svg>;
}

function titleCase(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function compassLabel(from: Place, to: Place): string | null {
  if (!from.lat || !to.lat) return null;
  const p1 = (from.lat * Math.PI) / 180;
  const p2 = (to.lat * Math.PI) / 180;
  const dl = ((to.lon - from.lon) * Math.PI) / 180;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  const dirs = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
  return dirs[Math.round(deg / 45) % 8];
}

function formatDriveTime(minutes: number): string {
  const m = Math.max(1, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

/** Bold the typed part of a suggestion name, Maps-style. Falls back to
 *  the plain name when the match came from an alias. */
function HighlightedName(props: { name: string; query: string }) {
  const q = props.query.trim().toLowerCase();
  const at = q ? props.name.toLowerCase().indexOf(q) : -1;
  if (at < 0) return <>{props.name}</>;
  return <>{props.name.slice(0, at)}<mark>{props.name.slice(at, at + q.length)}</mark>{props.name.slice(at + q.length)}</>;
}

function PlacePicker(props: {
  label: string; places: Place[]; value: Place | null; onPick: (p: Place | null) => void;
  testId: string; autoFocus?: boolean; open: boolean; onOpenChange: (open: boolean) => void;
  usage: Map<string, number>; lastUsed?: Map<string, string>; onAddAlias: (placeId: string, alias: string) => Promise<void>;
  hub: Place | null; origin: Place | null; routeMap: Map<string, PickerRoute>;
  ratePerKm: number | null; isReturn: boolean; tollIncluded: boolean;
  recentIds: string[]; favouriteIds: string[]; onToggleFavourite: (placeId: string) => Promise<void>;
}) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<PickerFilter>("all");
  const [preview, setPreview] = useState<Place | null>(null);
  const [aliasFor, setAliasFor] = useState<string | null>(null);
  const [aliasText, setAliasText] = useState("");
  const [listening, setListening] = useState(false);
  const [favourites, setFavourites] = useState<string[]>(props.favouriteIds);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const open = props.open;
  const setOpen = props.onOpenChange;
  const hub = props.hub;
  const origin = props.origin ?? hub;
  // Voice search only where the browser actually supports it — the mic
  // button is hidden entirely otherwise (never a dead button).
  const speechCtor = typeof window !== "undefined"
    ? ((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition ?? null)
    : null;

  useEffect(() => { setFavourites(props.favouriteIds); }, [props.favouriteIds]);
  useEffect(() => () => { try { recognitionRef.current?.abort?.(); } catch { /* already stopped */ } }, []);

  const routeBetween = (a: Place | null, b: Place): PickerRoute | null => {
    if (!a) return null;
    if (a.id === b.id) return { km: 0, seedKm: 0, durationMin: 0, tollOut: 0, tollBack: 0, tollKnown: true };
    return props.routeMap.get(routeId(a.id, b.id)) ?? props.routeMap.get(routeId(b.id, a.id)) ?? null;
  };
  const hubKm = (place: Place): number | null => routeBetween(hub, place)?.km ?? null;
  // Identity km for rows/subtitles: the seed km, never a stale override.
  const hubSeedKm = (place: Place): number | null => {
    const r = routeBetween(hub, place);
    return r ? r.seedKm ?? r.km : null;
  };
  const straightFromHub = (place: Place): number | null =>
    hub && hub.lat && place.lat ? Math.round(haversineKm(hub.lat, hub.lon, place.lat, place.lon) * 10) / 10 : null;

  // Result-row meta (spec §4): "Area in Lahore · 211 km", "~" = approx.
  const rowMeta = (place: Place) => {
    const r = routeBetween(hub, place);
    const route = r ? { km: r.seedKm ?? r.km, approx: !!r.approx } : null;
    return placeMeta(place, props.places, route, hub && hub.lat ? hub : null);
  };
  const rowGroup = (place: Place): PlaceGroup | "custom" =>
    (place.source ?? "").startsWith("Custom") ? "custom" : rowMeta(place).group;
  const searchView = useMemo<{ list: PickerEntry[]; dym: Place | null; corr: boolean }>(() => {
    let dym: Place | null = null;
    let corr = false;
    const done = (list: PickerEntry[]) => ({ list, dym, corr });
    const byId = new Map(props.places.map((p) => [p.id, p]));
    const entry = (place: Place, section: PickerEntry["section"], matchedText = place.name): PickerEntry => ({
      place, section, matchedText, distanceKm: straightFromHub(place),
    });
    const query = q.trim();
    if (!query && filter === "all") {
      // Maps home state: saved (favourite) first, then recent; with
      // neither yet, nearby cities so the list is never useless.
      const seen = new Set<string>();
      const out: PickerEntry[] = [];
      for (const id of favourites) {
        const p = byId.get(id);
        if (p && !seen.has(id)) { seen.add(id); out.push(entry(p, "favourite")); }
      }
      for (const id of props.recentIds) {
        const p = byId.get(id);
        if (p && !seen.has(id)) { seen.add(id); out.push(entry(p, "recent")); }
      }
      if (out.length > 0) return done(out.slice(0, 12));
      return done(searchPlaces("", props.places, 40, {
        origin: hub, usage: props.usage, categories: ["city", "town"],
      })
        .filter((h) => h.item.id !== hub?.id)
        .sort((a, b) => (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9))
        .slice(0, 12)
        .map((h) => entry(h.item, "nearby", h.matchedText)));
    }
    const options = {
      origin: hub,
      usage: props.usage,
      lastUsed: props.lastUsed,
      boostIds: [...favourites, ...props.recentIds],
      ...(filter === "cities" ? { categories: ["city", "town"] } : {}),
      ...(filter === "recent" ? { ids: props.recentIds } : {}),
      ...(filter === "nearby" ? { maxDistanceKm: 90 } : {}),
    };
    // Search v3 (places-v1): typo-tolerant with a Did-you-mean fallback
    // ("lahor" -> Lahore, "faslabad" -> Faisalabad). Rows are already the
    // corrected results, so the owner never has to retype.
    const res = searchWithFallback(query, props.places, 40, options);
    // No duplicate rows: same name with the same secondary line (type,
    // parent, district, km) reads as one place to the owner — keep the
    // better-ranked one. Same name in another city/district stays.
    const seenRow = new Set<string>();
    let hits = dedupeHits(res.hits).filter((h) => {
      const key = `${normalise(h.item.name)}|${rowMeta(h.item).secondary}`;
      if (seenRow.has(key)) return false;
      seenRow.add(key);
      return true;
    });
    if (filter === "nearby") {
      hits = hits
        .filter((h) => {
          const road = hubKm(h.item);
          return road !== null ? road <= 75 : (h.distanceKm ?? 1e9) <= 75;
        })
        .sort((a, b) => (hubKm(a.item) ?? a.distanceKm ?? 1e9) - (hubKm(b.item) ?? b.distanceKm ?? 1e9));
    }
    if (filter === "cities" && !query) {
      hits = [...hits].sort((a, b) => (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9));
    }
    hits = hits.slice(0, 12);
    if (query && res.didYouMean && hits.some((h) => h.item.id === res.didYouMean!.item.id)) {
      dym = res.didYouMean.item;
      corr = res.corrected;
    }
    const toEntry = (h: SearchHit<Place>, group: string | null): PickerEntry => ({
      ...entry(
        h.item,
        favourites.includes(h.item.id) ? "favourite" : filter === "recent" ? "recent" : "result",
        h.matchedText,
      ),
      group,
    });
    // Grouping (spec §3): only with 2+ groups and 6+ rows; sections in
    // the order of their best hit, no re-sort inside a group.
    const groups = query ? groupHits(hits) : [];
    if (groups.length >= 2 && hits.length >= 6) {
      return done(groups.flatMap((g) => g.hits.map((h) => toEntry(h, g.label))));
    }
    return done(hits.map((h) => toEntry(h, null)));
    // routeMap/hubKm identity changes are covered by routeMap in deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, filter, props.places, props.usage, props.lastUsed, props.recentIds, favourites, hub, props.routeMap]);
  const entries = searchView.list;
  const didYouMean = searchView.dym;
  const corrected = searchView.corr;

  const selectedLoc = props.value ? placeLocation(props.value) : "";
  const subtitle = (place: Place): string => {
    const road = hubSeedKm(place);
    const straight = straightFromHub(place);
    const parts = [titleCase(placeType(place))];
    const area = place.district ?? place.tehsil ?? placeLocation(place);
    if (area) parts.push(area);
    if (road !== null) parts.push(`${Math.round(road)} km`);
    else if (straight !== null) parts.push(`~${Math.round(straight)} km`);
    return parts.join(" · ");
  };

  // Selected-place line under the closed field: type · district · km
  // from the other endpoint (Maps-style), so the owner can see WHICH
  // Multan is selected — "Tehsil Multan Saddar, Multan" alone did not
  // say. Km is the seed km, never a possibly stale override. Falls
  // back to the tehsil/district line when no km is known.
  const selectedSubtitle = ((): string => {
    const v = props.value;
    if (!v) return "";
    const parts = [titleCase(placeType(v))];
    const area = v.district ?? v.tehsil ?? "";
    if (area) parts.push(area);
    const pair = origin && origin.id !== v.id ? routeBetween(origin, v) : null;
    const roadKm = pair ? pair.seedKm ?? pair.km : null;
    const straight = origin && origin.id !== v.id && origin.lat && v.lat
      ? Math.round(haversineKm(origin.lat, origin.lon, v.lat, v.lon))
      : null;
    if (roadKm !== null && roadKm > 0) parts.push(`${Math.round(roadKm)} km`);
    else if (straight !== null && straight > 0) parts.push(`~${straight} km`);
    if (!area && parts.length === 1) return selectedLoc;
    return parts.join(" · ");
  })();

  const toggleFavourite = async (placeId: string) => {
    setFavourites((prev) => prev.includes(placeId) ? prev.filter((id) => id !== placeId) : [placeId, ...prev]);
    await props.onToggleFavourite(placeId);
  };

  const startVoice = () => {
    if (!speechCtor || listening) return;
    try {
      const rec = new speechCtor();
      recognitionRef.current = rec;
      rec.lang = "en-PK";
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.onresult = (event: any) => {
        let transcript = "";
        for (const result of Array.from(event.results ?? [])) transcript += (result as any)[0]?.transcript ?? "";
        if (transcript.trim()) {
          setFilter("all");
          setQ(transcript.trim());
          setOpen(true);
        }
      };
      rec.onend = () => setListening(false);
      rec.onerror = () => setListening(false);
      setListening(true);
      setOpen(true);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const previewRoute = preview ? routeBetween(origin, preview) : null;
  const previewStraight = preview && origin && origin.lat && preview.lat
    ? haversineKm(origin.lat, origin.lon, preview.lat, preview.lon)
    : null;
  const previewDirection = preview && origin ? compassLabel(origin, preview) : null;
  const previewTotalKm = previewRoute ? previewRoute.km * (props.isReturn ? 2 : 1) : null;
  const previewToll = previewRoute && previewRoute.tollKnown
    ? (previewRoute.tollOut ?? 0) + (props.isReturn ? previewRoute.tollBack ?? previewRoute.tollOut ?? 0 : 0)
    : null;
  const previewBill = previewTotalKm !== null && props.ratePerKm !== null
    ? props.ratePerKm * previewTotalKm + (props.tollIncluded ? previewToll ?? 0 : 0)
    : null;
  const previewMinutes = previewRoute?.durationMin != null
    ? previewRoute.durationMin * (props.isReturn ? 2 : 1)
    : previewTotalKm !== null
      ? (previewTotalKm / 45) * 60
      : null;

  const sectionLabel = (section: PickerEntry["section"]): string =>
    section === "favourite" ? "Saved" : section === "recent" ? "Recent" : section === "nearby" ? "Nearby cities" : "Results";

  return (
    <div class="field">
      <label htmlFor={props.testId}>{props.label}</label>
      <div class="place-search">
        <svg class="place-search-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input ref={inputRef} data-testid={props.testId} id={props.testId} aria-label={props.label} type="text" autocomplete="off" autoFocus={props.autoFocus}
          value={open ? q : props.value ? props.value.name : q}
          placeholder="Search a place…"
          onFocus={() => {
            // Clear the query when opening from closed: the closed field
            // shows the selected place NAME, and typing after a tap would
            // otherwise APPEND to that name ("Chak No 112/12.LBara") and
            // match nothing. Re-focusing while already open (e.g. after
            // tapping a filter chip) must keep query + filter.
            if (!open) { setQ(""); setFilter("all"); setPreview(null); }
            setOpen(true);
          }}
          onInput={(e) => { setQ((e.target as HTMLInputElement).value); setOpen(true); }} />
        {open && q !== "" && (
          <button type="button" class="place-search-btn" data-testid={`${props.testId}-clear`} aria-label="Clear search"
            onClick={() => { setQ(""); inputRef.current?.focus(); }}>✕</button>
        )}
        {speechCtor && (
          <button type="button" class={listening ? "place-search-btn listening" : "place-search-btn"} data-testid={`${props.testId}-mic`}
            aria-label={listening ? "Listening…" : "Search by voice"} onClick={startVoice}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          </button>
        )}
      </div>
      {listening && <p class="asof" role="status">Listening… say the place name.</p>}
      {!open && selectedSubtitle && <p class="asof" data-testid={`${props.testId}-location`}>{selectedSubtitle}</p>}
      {open && (
        <div class="picker" data-testid={`${props.testId}-picker`}>
          <div class="picker-chips" role="group" aria-label="Place filters">
            {([
              ["all", "All"], ["cities", "Cities"], ["nearby", "Nearby"], ["recent", "Recent"],
            ] as Array<[PickerFilter, string]>).map(([key, label]) => (
              <button type="button" key={key} data-testid={`picker-chip-${key}`}
                class={filter === key ? "picker-chip active" : "picker-chip"}
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}>{label}</button>
            ))}
          </div>
          {didYouMean && (
            <div class="picker-dym" data-testid={`${props.testId}-didyoumean`}>
              Did you mean{" "}
              <button type="button" class="picker-dym-name" data-testid="did-you-mean"
                onClick={() => { props.onPick(didYouMean); setPreview(null); setOpen(false); }}>{didYouMean.name}</button>?
              {corrected && <small class="picker-dym-note">Showing closest matches</small>}
            </div>
          )}
          {entries.length === 0 && (
            <div class="picker-empty">
              {filter === "recent" && !q.trim()
                ? "No recent places yet — pick a place and it will show here."
                : "Not found — add it as a custom place below."}
            </div>
          )}
          {entries.map((e, i) => {
            const isFav = favourites.includes(e.place.id);
            const showSection = e.group != null
              ? i === 0 || entries[i - 1].group !== e.group
              : i === 0 || entries[i - 1].section !== e.section;
            const meta = q.trim() || e.section === "nearby" || e.section === "result" ? rowMeta(e.place) : null;
            const grp = e.section === "favourite" ? null : e.section === "recent" ? null : rowGroup(e.place);
            return (
              <div key={e.place.id}>
                {showSection && <div class="picker-section">{e.group ?? sectionLabel(e.section)}</div>}
                <div class="picker-row">
                  <button type="button" class="picker-main" data-testid="picker-result" aria-label={e.place.name}
                    onClick={() => { setPreview(e.place); setAliasFor(null); }}>
                    <span class={`picker-pin${grp ? ` pin-${grp}` : ""}`} aria-hidden="true">
                      {e.section === "recent" ? (
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                      ) : e.section === "favourite" ? (
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 3 2.7 5.5 6 .9-4.4 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6L3.3 9.4l6-.9z" /></svg>
                      ) : (
                        <GroupIcon group={grp ?? "area"} kind={e.place.kind} />
                      )}
                    </span>
                    <span class="picker-text">
                      <span class="picker-name"><HighlightedName name={e.place.name} query={q} /></span>
                      <small class="picker-loc">{meta ? meta.secondary : subtitle(e.place)}</small>
                      {normalise(e.matchedText) !== normalise(e.place.name) && (
                        <small class="picker-alias">also “{e.matchedText}”</small>
                      )}
                    </span>
                  </button>
                  <button type="button" class={isFav ? "picker-star active" : "picker-star"}
                    data-testid="picker-favourite"
                    aria-label={isFav ? `Remove ${e.place.name} from favourites` : `Save ${e.place.name} as favourite`}
                    aria-pressed={isFav}
                    onClick={() => void toggleFavourite(e.place.id)}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill={isFav ? "currentColor" : "none"} stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.7 5.5 6 .9-4.4 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6L3.3 9.4l6-.9z" /></svg>
                  </button>
                </div>
              </div>
            );
          })}
          {didYouMean && entries.length > 0 && (
            <div class="picker-empty picker-empty-after" data-testid={`${props.testId}-not-found-hint`}>Not the place you mean? Not found — add it as a custom place below.</div>
          )}
        </div>
      )}
      {preview && (
        <div class="sheet-backdrop" role="button" tabIndex={0} aria-label="Close place details"
          onClick={(e) => { if (e.target === e.currentTarget) setPreview(null); }}
          onKeyDown={(e) => { if (e.key === "Escape") setPreview(null); }}>
          <div class="sheet place-sheet" role="dialog" aria-label={`${preview.name} details`} data-testid="place-sheet">
            <div class="sheet-handle" aria-hidden="true" />
            <div class="place-sheet-head">
              <div>
                <h3>{preview.name}</h3>
                <p class="hint">{subtitle(preview)}</p>
                {origin && previewDirection && previewStraight !== null && (
                  <p class="hint">{titleCase(previewDirection)} of {origin.name} · {Math.round(previewStraight)} km straight-line</p>
                )}
              </div>
              <button type="button" class={favourites.includes(preview.id) ? "picker-star active" : "picker-star"}
                data-testid="place-sheet-favourite"
                aria-label={favourites.includes(preview.id) ? `Remove ${preview.name} from favourites` : `Save ${preview.name} as favourite`}
                aria-pressed={favourites.includes(preview.id)}
                onClick={() => void toggleFavourite(preview.id)}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill={favourites.includes(preview.id) ? "currentColor" : "none"} stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.7 5.5 6 .9-4.4 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6L3.3 9.4l6-.9z" /></svg>
              </button>
            </div>
            <div class="place-metrics">
              <div><span>{props.isReturn ? "Road km (return)" : "Road km"}</span><b>{previewTotalKm !== null ? `${Math.round(previewTotalKm)} km` : "Not saved"}</b></div>
              <div><span>Drive time</span><b>{previewMinutes !== null ? `≈ ${formatDriveTime(previewMinutes)}` : "—"}</b></div>
              <div><span>Toll</span><b>{previewRoute ? (previewToll !== null ? fmtRs(previewToll) : "Not verified") : "—"}</b></div>
              <div><span>Bill preview</span><b>{previewBill !== null ? fmtRs(previewBill) : props.ratePerKm === null ? "Set rate first" : "—"}</b></div>
            </div>
            {!previewRoute && <p class="hint">No saved road route for this pair — pick it and enter km manually, or compute it when online.</p>}
            <button type="button" class="primary" data-testid="use-place"
              onClick={() => { props.onPick(preview); setPreview(null); setOpen(false); }}>
              Use this place
            </button>
            {aliasFor === preview.id ? (
              <div class="alias-form">
                <input type="text" value={aliasText} aria-label="Popular name for this place" placeholder="Popular name for this place"
                  onInput={(e) => setAliasText((e.target as HTMLInputElement).value)} />
                <button type="button" onClick={async () => { await props.onAddAlias(preview.id, aliasText); setAliasFor(null); }}>Save</button>
                <button type="button" onClick={() => setAliasFor(null)}>Cancel</button>
              </div>
            ) : (
              <button type="button" class="mini" onClick={() => { setAliasFor(preview.id); setAliasText(""); }}>+ popular name</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Account-separate (2026-12-13): the app re-mounts when the account (and
// so the database) changes; these keep the open tab and tell the new
// mount which database was shown before, for the "switched" note.
let rememberedTab: "quote" | "trips" | "expenses" | "settlements" | "summary" | "more" = "quote";
let lastShownDb: string | null = null;

export default function App() {
  const [tab, setTabState] = useState<"quote" | "trips" | "expenses" | "settlements" | "summary" | "more">(rememberedTab);
  const setTab = (t: typeof tab) => { rememberedTab = t; setTabState(t); };
  const [places, setPlaces] = useState<Place[]>([]);
  const [settings, setSettings] = useState<SettingsRow | null>(null);
  const [cars, setCars] = useState<CarRow[]>([]);
  const [trips, setTrips] = useState<TripRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [usage, setUsage] = useState<Map<string, number>>(new Map());
  const [lastUsed, setLastUsed] = useState<Map<string, string>>(new Map());
  const [seedCount, setSeedCount] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [loaded, setLoaded] = useState(false);
  // Cloud sync (2026-11-23): email+password login + Firestore. Offline-first
  // stays — the app works fully signed out; sync only runs when signed in.
  // 2026-12-13: WHEN a sync runs is owned by the AutoSync controller
  // (lib/autoSync.ts): on sign-in / app open, back online, back in view,
  // 4 s after any change, retry with backoff — never blocking the UI.
  const [authUser, setAuthUser] = useState<{ uid: string; email: string | null } | null>(null);
  const [sync, setSync] = useState<AutoSyncState | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const [undos, setUndos] = useState<Array<{ b: UndoBundle; until: number }>>([]);
  const [focusAccount, setFocusAccount] = useState(0);
  // Guest space (signed-out records) waiting to be added to this account —
  // asked, never automatic (lib/accounts.ts).
  const [guestOffer, setGuestOffer] = useState<{ uid: string; email: string | null; count: number } | null>(null);
  const [acctNote, setAcctNote] = useState("");
  useEffect(() => { if (!acctNote) return; const t = window.setTimeout(() => setAcctNote(""), 8000); return () => window.clearTimeout(t); }, [acctNote]);
  const refreshRef = useRef<(fromSync?: boolean) => Promise<void>>(async () => {});
  const ctl = useRef<AutoSync | null>(null);
  // Test seam (e2e + screenshots only): Playwright can pre-set
  // window.__carTestSeam = { user, sync } before the app loads, to show the
  // signed-in backup states without touching the real Firebase project.
  // Nothing in the app ever sets it, so production always uses Firebase.
  const seam = typeof window !== "undefined" ? (window as any).__carTestSeam : undefined;
  if (!ctl.current) {
    ctl.current = new AutoSync({
      // Account-separate (2026-12-13): a database only ever syncs with the
      // cloud of the account it belongs to.
      sync: async (uid) => {
        if (!(await activeDbOwnedBy(uid))) throw new Error("This phone's records belong to another account — not synced.");
        return seam?.sync ? seam.sync(uid) : syncNow(uid);
      },
      isOnline: () => (typeof navigator === "undefined" ? true : navigator.onLine !== false),
      now: () => Date.now(),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (h) => window.clearTimeout(h as number),
      onState: (st) => setSync(st),
      onSynced: () => { void refreshRef.current(true); },
      hasSyncedBefore: async (uid) => (await db.meta.get("sync:uid"))?.value === uid,
      beforeFirstSync: async () => {
        // Safety net: the first sync of an account on a phone that already
        // holds data keeps a local copy first (More > Backup & restore >
        // Safety copies), so a surprise merge can be undone.
        try { if (await hasUserData()) await saveLocalSnapshot("Before the first sync on this phone"); } catch { /* storage full — sync anyway, it never deletes untombstoned rows */ }
      },
    });
  }
  useEffect(() => {
    const c = ctl.current!;
    const on = () => c.goOnline();
    const off = () => c.goOffline();
    const vis = () => { if (document.visibilityState === "visible") c.appVisible(); };
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    document.addEventListener("visibilitychange", vis);
    const tick = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); document.removeEventListener("visibilitychange", vis); window.clearInterval(tick); c.dispose(); };
  }, []);
  // Undo snackbar (2026-12-13): every delete announces an UndoBundle. The
  // change-sync is held until the undo window ends, so a tombstone only
  // reaches the cloud once the owner had his chance to undo (and an undo
  // after a sync still wins — see lib/tombstones.ts).
  useEffect(() => onUndoable((b) => {
    const until = Date.now() + UNDO_WINDOW_MS;
    setUndos((cur) => [...cur, { b, until }].slice(-3));
    ctl.current?.hold(until);
  }), []);
  const dropUndo = (id: string) => {
    setUndos((cur) => {
      const next = cur.filter((u) => u.b.id !== id);
      if (!next.length) ctl.current?.release();
      return next;
    });
  };
  const doUndo = async (b: UndoBundle) => {
    dropUndo(b.id);
    await undoBundle(b);
    emitUndone(b);
    await refresh();
  };
  const syncStatus = sync ? statusView(sync, nowTick).text : "";
  // Update banner (2026-11-23): the PWA only checked for a new service
  // worker on load, so the owner had to refresh again and again to see a
  // deploy. The watcher checks while the app is open; one tap applies it.
  const [updateReady, setUpdateReady] = useState(false);
  useEffect(() => watchServiceWorkerUpdate(() => setUpdateReady(true)), []);

  const refresh = async (fromSync = false) => {
    setSettings(await getSettings());
    setCars(await db.cars.toArray());
    setTrips(await db.trips.orderBy("date").reverse().toArray());
    setExpenses(await db.expenses.orderBy("date").reverse().toArray());
    setSeedCount((await loadSeedRoutes()).length);
    setLoaded(true);
    // Debounced auto-backup after any local change (never re-triggered by
    // a sync's own refresh). Signed out, the controller ignores it.
    if (!fromSync) ctl.current?.notifyChange();
  };
  refreshRef.current = refresh;

  const runSync = async () => { await ctl.current?.syncNowManual(); };

  // Signed-in state drives sync: on sign-in (or on app start when the
  // login is remembered) the phone's data syncs up first, then downloads.
  // Firebase Auth loads in its own chunk (lib/auth.ts); the listener is
  // attached as soon as it arrives, and detached on unmount either way.
  useEffect(() => {
    let unsub: (() => void) | null = null;
    let cancelled = false;
    getLastSyncAt().then((last) => { if (!ctl.current?.current.email) setSync((st) => st ?? { phase: "signedOut", email: null, lastSyncAt: last, pending: false, failures: 0, nextRetryAt: null, lastResult: null, error: null }); }).catch(() => {});
    // Account-separate (2026-12-13): every login state opens its own
    // database first (lib/accounts.ts). When that changes the database
    // the whole app re-mounts on it, and this listener runs again there.
    let seq = 0;
    const onUser = async (u: AuthUserInfo | null) => {
      const my = ++seq;
      const user = u ? { uid: u.uid, email: u.email } : null;
      try { if (await enterAccount(user)) return; } catch { /* storage error — stay on the open database */ }
      if (cancelled || my !== seq) return;
      setAuthUser(user);
      ctl.current?.setUser(user, await getLastSyncAt());
      const switched = lastShownDb !== null && lastShownDb !== activeDbName();
      lastShownDb = activeDbName();
      if (user && switched) setAcctNote(`Showing ${user.email ?? "this account"}'s records — each email keeps its own.`);
      if (user) {
        try { const n = await guestOfferFor(user.uid); if (!cancelled && my === seq) setGuestOffer(n ? { ...user, count: n } : null); } catch { /* ignore */ }
      } else {
        setGuestOffer(null);
        if (switched) setAcctNote(activeDbName() === GUEST_DB ? "Signed out. Your account's records are kept safe on this phone and come back when you log in. Anything you add now stays separate." : "");
      }
    };
    if (seam?.watch) {
      // Test seam with a switchable fake login (e2e only).
      unsub = seam.watch(onUser);
      return () => { cancelled = true; unsub?.(); };
    }
    if (seam?.user) {
      void onUser(seam.user);
      return () => { cancelled = true; };
    }
    watchAuth(onUser).then((off) => { if (cancelled) off(); else unsub = off; }).catch(() => { /* offline first load: stays signed out, app works */ });
    return () => { cancelled = true; unsub?.(); };
  }, []);

  useEffect(() => {
    (async () => {
      try {
        setPlaces(await loadPlaces());
        await loadSeedRoutes();
      } catch (e) { setLoadError(String(e)); }
      // One car only: no default car is created and no car name is ever
      // shown or asked for. The owner's existing car row (if any) stays in
      // the database; the Quote screen reads its avgKmpl only as a fallback
      // — the remembered average lives in settings (see persistKmpl).
      const u = await db.placeUsage.toArray();
      setUsage(new Map(u.map((r) => [r.placeId, r.count])));
      setLastUsed(new Map(u.filter((r) => r.lastUsed).map((r) => [r.placeId, r.lastUsed as string])));
      await refresh();
      await requestPersistence();
    })();
  }, []);

  const bumpUsage = async (placeId: string) => {
    const row = await db.placeUsage.get(placeId);
    const count = (row?.count ?? 0) + 1;
    await db.placeUsage.put({ placeId, count, lastUsed: new Date().toISOString() });
    setUsage((prev) => new Map(prev).set(placeId, count));
    setLastUsed((prev) => new Map(prev).set(placeId, new Date().toISOString()));
  };

  const reloadPlaces = async () => {
    setPlaces(await loadPlaces());
  };

  const petrolAge = daysSince(settings?.petrolPriceSetOn ?? null);
  const backupAge = daysSince(settings?.lastBackupAt ? settings.lastBackupAt.slice(0, 10) : null);
  const backupStale = settings?.lastBackupAt == null || (backupAge !== null && backupAge >= 7);

  // One-tap backup from the header pill (same download as More → Backup &
  // restore). Once saved, the pill disappears by itself on refresh.
  const doBackupNow = async () => {
    const b = await buildBackup();
    downloadText(`car-backup-${b.exportedAt.slice(0, 10)}.json`, JSON.stringify(b, null, 2), "application/json");
    await db.settings.update("app", { lastBackupAt: new Date().toISOString() });
    await refresh();
  };

  return (
    <div class="app">
      <header class="appbar">
        <span class="appbar-mark" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 16.5h14M6.2 11l1.6-4.2A2 2 0 0 1 9.7 5.5h4.6a2 2 0 0 1 1.9 1.3L17.8 11" /><path d="M4 16.5v-3.2A2.3 2.3 0 0 1 6.3 11h11.4a2.3 2.3 0 0 1 2.3 2.3v3.2" /><path d="M6 16.5V19M18 16.5V19" /><circle cx="7.5" cy="13.8" r=".6" fill="currentColor" /><circle cx="16.5" cy="13.8" r=".6" fill="currentColor" /></svg></span>
        <div class="appbar-title"><h1>Rehan Car Calculator</h1><span class="appbar-loc"><svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7z" fill="currentColor" /><circle cx="12" cy="9" r="2.5" fill="var(--surface)" /></svg>Chichawatni</span></div>
        {/* Backup chip (2026-12-13). Signed out: the one-tap file-backup
            pill stays exactly as before while the file backup is stale;
            otherwise a small "Not backed up" nudge opens the account.
            Signed in: the live cloud-backup state (tap to retry on error). */}
        {!authUser && backupStale && tab !== "more" ? (
          <button type="button" class="backup-pill" data-testid="backup-pill" onClick={doBackupNow} title="Download a backup copy now"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" /></svg>{backupAge === null ? <>Backup<span class="pill-extra"> now</span></> : `Backup · ${backupAge}d`}</button>
        ) : (sync && (authUser || trips.length + expenses.length > 0)) ? (
          <SyncChip view={statusView(sync, nowTick, { hasData: trips.length + expenses.length > 0 })} onTap={(action) => {
            if (action === "retry") void runSync();
            else if (action === "signin") { setTab("more"); setFocusAccount((n) => n + 1); }
            else setTab("more");
          }} />
        ) : null}
      </header>
      {loadError && <div class="warn" role="alert">Could not load saved routes: {loadError}. Manual km entry still works.</div>}
      {guestOffer && (
        <div class="logout-warn" role="alert" data-testid="guest-attach" style={{ margin: "8px 12px 0" }}>
          <b>{guestOffer.count === 1 ? "1 record was" : `${guestOffer.count} records were`} added on this phone while signed out.</b>
          <p>Add {guestOffer.count === 1 ? "it" : "them"} to {guestOffer.email ?? "this account"}? Nothing is added unless you say so — kept separate, {guestOffer.count === 1 ? "it stays" : "they stay"} on this phone for signed-out use.</p>
          <div class="row">
            <button type="button" class="primary" data-testid="guest-attach-yes" onClick={async () => {
              const offer = guestOffer; setGuestOffer(null);
              try {
                const n = await attachGuestTo(db, async () => { if (await hasUserData()) await saveLocalSnapshot("Before adding signed-out records"); });
                setAcctNote(`${n === 1 ? "1 record" : `${n} records`} added to ${offer.email ?? "this account"}.`);
              } catch { setAcctNote("Couldn't add the signed-out records — they are still kept on this phone."); }
              await refresh();
            }}>Add to this account</button>
            <button type="button" data-testid="guest-attach-no" onClick={() => { declineGuest(guestOffer.uid, guestOffer.count); setGuestOffer(null); }}>Keep separate</button>
          </div>
        </div>
      )}
      {acctNote && <p class="ok-note" role="status" data-testid="acct-note" style={{ margin: "8px 12px 0" }} onClick={() => setAcctNote("")}>{acctNote}</p>}
      <div class="tab-view" key={tab} data-loaded={loaded ? "1" : "0"}>
      {tab === "quote" && <QuoteScreen places={places} cars={cars} settings={settings} usage={usage} lastUsed={lastUsed} bumpUsage={bumpUsage} onSaved={refresh} onReloadPlaces={reloadPlaces} onSettingsChanged={refresh} />}
      {tab === "trips" && <TripsScreen trips={trips} settings={settings} onChanged={refresh} setTab={setTab} loaded={loaded} />}
      {tab === "expenses" && <ExpensesScreen expenses={expenses} cars={cars} settings={settings} onChanged={refresh} />}
      {tab === "settlements" && <SettlementsScreen trips={trips} expenses={expenses} settings={settings} carGivenOn={settings?.carGivenOn ?? DEFAULT_CAR_GIVEN_ON} onChanged={refresh} />}
      {tab === "summary" && <SummaryScreen trips={trips} settings={settings} expenses={expenses} carGivenOn={settings?.carGivenOn ?? DEFAULT_CAR_GIVEN_ON} onChanged={refresh} />}
      {tab === "more" && <MoreScreen settings={settings} seedCount={seedCount} onChanged={refresh} setTab={setTab} authUser={authUser} syncStatus={syncStatus} onSyncNow={runSync} sync={sync} nowTick={nowTick} focusAccount={focusAccount} hasData={trips.length + expenses.length > 0} />}
      </div>
      <nav class="bottombar" aria-label="Sections">
        <button class={tab === "quote" ? "active" : ""} aria-current={tab === "quote" ? "page" : undefined} onClick={() => setTab("quote")}><span class="nav-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21z" /><path d="M9 8h6M9 12h6" /></svg></span><span class="nav-label">Quote</span></button>
        <button class={tab === "trips" ? "active" : ""} aria-current={tab === "trips" ? "page" : undefined} onClick={() => setTab("trips")}><span class="nav-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="19" r="2.5" /><circle cx="18" cy="5" r="2.5" /><path d="M8.5 19H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5" /></svg></span><span class="nav-label">Trips</span></button>
        <button class={tab === "expenses" ? "active" : ""} aria-current={tab === "expenses" ? "page" : undefined} onClick={() => setTab("expenses")}><span class="nav-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18M16 15h2" /></svg></span><span class="nav-label">Expenses</span></button>
        <button class={tab === "settlements" ? "active" : ""} aria-current={tab === "settlements" ? "page" : undefined} onClick={() => setTab("settlements")}><span class="nav-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3" /><path d="M3.5 19c.7-2.8 2.8-4.5 5.5-4.5s4.8 1.7 5.5 4.5" /><circle cx="17" cy="9" r="2.5" /><path d="M16 14.7c2.3.3 4 1.8 4.5 4.3" /></svg></span><span class="nav-label">Settlement</span></button>
        <button class={tab === "summary" ? "active" : ""} aria-current={tab === "summary" ? "page" : undefined} onClick={() => setTab("summary")}><span class="nav-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 20h18" /><path d="M7 20v-7" /><path d="M12 20V6" /><path d="M17 20v-4" /></svg></span><span class="nav-label">Summary</span></button>
        <button class={tab === "more" ? "active" : ""} aria-current={tab === "more" ? "page" : undefined} onClick={() => setTab("more")}><span class="nav-ic"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg></span><span class="nav-label">More</span></button>
      </nav>
      {updateReady && (
        <div class="update-banner" data-testid="update-banner" role="status">
          <span>A new version is ready.</span>
          <button type="button" class="primary" data-testid="update-now" onClick={() => applyServiceWorkerUpdate()}>Update now</button>
        </div>
      )}
      {undos.length > 0 && (
        <div class="snack-stack" aria-live="polite">
          {undos.map((u) => <UndoSnack key={u.b.id} label={u.b.label} until={u.until} onUndo={() => doUndo(u.b)} onExpire={() => dropUndo(u.b.id)} />)}
        </div>
      )}
      <HelperChat trips={trips} expenses={expenses} settings={settings} syncStatus={syncStatus} places={places} onChanged={refresh} />
    </div>
  );
}

// ---------------- Helper chat (2026-11-24) ----------------
// A small offline helper, not a real AI model: it answers from the live
// data and the app's own maths (src/lib/assistant.ts), and it can add /
// edit / delete trips and expenses from a typed message, or attach a
// photo to a trip. Deletes ALWAYS ask first in the chat. Photos are
// stored in IndexedDB on this phone only — they never sync and are never
// in a backup (Firestore docs are limited to 1 MB).
async function downscaleImage(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const max = 1280;
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.8));
    return blob ?? file;
  } catch { return file; }
}

function HelperChat(props: { trips: TripRow[]; expenses: ExpenseRow[]; settings: SettingsRow | null; syncStatus: string; places: Place[]; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Array<{ who: "user" | "assistant"; text: string }>>([
    { who: "assistant", text: "Ask me about your data — saving, driver, pending trips, rate, petrol — or tell me to add, edit or delete a trip or expense. I work offline and only use what is already in the app." },
  ]);
  const [input, setInput] = useState("");
  const [settlements, setSettlements] = useState<SettlementRow[]>([]);
  // Seed routes + user route overrides, for the helper's bill computation
  // (any of the 206 places, not only saved trips). Loaded when the chat
  // opens, from the same cache the Quote screen uses.
  const [routes, setRoutes] = useState<SeedRoute[]>([]);
  const [routeOverrides, setRouteOverrides] = useState<RouteOverrideRow[]>([]);
  // Teach mode (v3): answers the user taught the helper, loaded when the
  // chat opens so the scorer can match them.
  const [taughtAnswers, setTaughtAnswers] = useState<TaughtAnswerRow[]>([]);
  // The question the helper asked the user to teach (normalised) — the
  // user's next message is stored as its answer. Null when not teaching.
  const [pendingTeach, setPendingTeach] = useState<{ question: string } | null>(null);
  // What the helper remembers within this chat (last place/bill), so
  // follow-ups like "fuel kitna?" mean the last thing asked about.
  const ctxRef = useRef<HelperContext>(createHelperContext());
  const [pendingConfirm, setPendingConfirm] = useState<HelperAction | null>(null);
  const [pendingChoice, setPendingChoice] = useState<{ kind: "trip" | "expense"; matches: Array<{ id: string; label: string }>; pending: PendingCommand } | null>(null);
  const msgsEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      db.settlements.toArray().then(setSettlements).catch(() => { /* best-effort; the chat still answers from trips/expenses */ });
      loadSeedRoutes().then(setRoutes).catch(() => { /* best-effort; bills fall back to saved trips */ });
      db.routeOverrides.toArray().then(setRouteOverrides).catch(() => { /* best-effort */ });
      db.taughtAnswers.toArray().then(setTaughtAnswers).catch(() => { /* best-effort; teach mode just has nothing to match */ });
    }
  }, [open, props.trips]);

  useEffect(() => { msgsEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs, pendingConfirm, pendingChoice]);

  const data: HelperData = { trips: props.trips, expenses: props.expenses, settlements, settings: props.settings, syncStatus: props.syncStatus, places: props.places, routes, routeOverrides, taughtAnswers };
  // Every assistant message becomes the last answer, so a bare "Kea?"
  // repeats it (v3).
  const say = (text: string) => {
    ctxRef.current.lastAnswer = text;
    setMsgs((m) => [...m, { who: "assistant", text }]);
  };

  const execute = async (action: HelperAction) => {
    switch (action.type) {
      case "answer": say(action.text); break;
      case "unknown": say(UNKNOWN_TEXT); break;
      case "addTrip": {
        const s = props.settings;
        if (!s || s.avgKmpl == null || s.petrolPricePerLitre == null) { say("Average km/L or petrol price is not set yet — open the Quote screen once and enter them there."); break; }
        const { result, errors } = calcQuoteV2({ oneWayKm: action.km, isReturn: false, totalKmOverride: null, avgKmpl: s.avgKmpl, petrolPricePerLitre: s.petrolPricePerLitre, ratePerKm: action.rate, tollOut: 0, tollBack: 0, tollIncluded: true, extraCost: 0 });
        if (!result) { say(errors[0]?.message ?? "Could not calculate this trip."); break; }
        const slug = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "place";
        await db.trips.add({
          id: uid(), date: todayISO(), carId: "", carName: "",
          fromId: `manual-${slug(action.from)}`, fromName: action.from, toId: `manual-${slug(action.to)}`, toName: action.to,
          oneWayKm: action.km, isReturn: false, totalKm: result.totalKm, kmOverridden: true, routeSource: "Manual entry",
          avgKmpl: s.avgKmpl, petrolPricePerLitre: s.petrolPricePerLitre, ratePerKm: action.rate, flatRent: null,
          toll: 0, other: 0, billTollToCustomer: true,
          fuelLitres: result.fuelLitres, fuelCost: result.fuelCost, customerRent: result.rent,
          totalQuote: result.totalBill, estimatedSaving: result.saving,
          note: "", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
          tollPlazas: [], tollIncluded: true, extraCost: 0,
        });
        say(`Trip saved: ${action.from} → ${action.to}, ${action.km} km, bill ${fmtRs(result.totalBill)}, saving ${fmtRs(result.saving)}.`);
        props.onChanged();
        break;
      }
      case "addExpense": {
        await db.expenses.add({ id: uid(), date: todayISO(), carId: "", carName: "", category: action.category, amount: action.amount, allowable: true, note: action.note, createdAt: new Date().toISOString() });
        say(`Expense saved: ${fmtRs(action.amount)} (${action.note}).`);
        props.onChanged();
        break;
      }
      case "editTrip": {
        const t = props.trips.find((x) => x.id === action.id);
        if (!t) { say("Wo trip ab nahi hai."); break; }
        const newRate = action.patch.ratePerKm ?? t.ratePerKm;
        const newTotalKm = action.patch.totalKm ?? (t.kmOverridden ? t.totalKm : null);
        const { result, errors } = calcQuoteV2({ oneWayKm: t.oneWayKm, isReturn: t.isReturn, totalKmOverride: newTotalKm, avgKmpl: t.avgKmpl, petrolPricePerLitre: t.petrolPricePerLitre, ratePerKm: newRate, tollOut: t.toll, tollBack: 0, tollIncluded: t.tollIncluded ?? true, extraCost: t.extraCost });
        if (!result) { say(errors[0]?.message ?? "Could not recalculate this trip."); break; }
        // A flat rent replaces the computed rent (calcQuoteV2 has no flatRent
        // input) — the bill is then flat rent + toll, the saving follows the
        // same formula (bill − fuel − toll − extra).
        const rent = t.flatRent ?? result.rent;
        const totalBill = rent + result.toll;
        const saving = totalBill - (result.fuelCost + result.toll + result.extraCost);
        await db.trips.update(action.id, {
          ratePerKm: newRate, totalKm: result.totalKm,
          oneWayKm: action.patch.totalKm !== undefined && !t.isReturn ? action.patch.totalKm : t.oneWayKm,
          kmOverridden: action.patch.totalKm !== undefined ? true : t.kmOverridden,
          fuelLitres: result.fuelLitres, fuelCost: result.fuelCost, customerRent: rent,
          totalQuote: totalBill, estimatedSaving: saving, updatedAt: new Date().toISOString(),
        });
        say(`Trip updated: ${action.describe}. Bill ${fmtRs(totalBill)}, saving ${fmtRs(saving)}.`);
        props.onChanged();
        break;
      }
      case "deleteTrip":
      case "deleteExpense":
        // The actual delete happens only on Yes — see confirmYes.
        setPendingConfirm(action);
        say(`${action.type === "deleteTrip" ? "Delete this trip?" : "Delete this expense?"} ${action.describe}`);
        break;
      case "askWhich":
        setPendingChoice({ kind: action.kind, matches: action.matches, pending: action.pending });
        say(`Which one? ${action.matches.length} matches — tap one below.`);
        break;
    }
  };

  const send = async (text: string) => {
    const t = text.trim();
    if (!t) return;
    setMsgs((m) => [...m, { who: "user", text: t }]);
    setInput("");
    setPendingConfirm(null);
    setPendingChoice(null);
    const action = handleHelperMessage(t, data, ctxRef.current);
    // Teach mode (v3): the helper asked for this question's answer, and
    // the user's next message is the answer — unless it is something the
    // helper DOES understand, in which case the user asked a new
    // question instead and the teach prompt is dropped.
    if (pendingTeach) {
      if (action.type === "answer" && action.teach) {
        const now = new Date().toISOString();
        const question = pendingTeach.question;
        const existing = await db.taughtAnswers.where("question").equals(question).first().catch(() => undefined);
        if (existing) {
          await db.taughtAnswers.update(existing.id, { answer: t, updatedAt: now });
          setTaughtAnswers((prev) => prev.map((r) => (r.id === existing.id ? { ...r, answer: t, updatedAt: now } : r)));
        } else {
          const row: TaughtAnswerRow = { id: uid(), question, answer: t, createdAt: now, updatedAt: now };
          await db.taughtAnswers.put(row);
          setTaughtAnswers((prev) => [...prev, row]);
        }
        setPendingTeach(null);
        say("Yaad kar liya.");
        return;
      }
      setPendingTeach(null);
    }
    if (action.type === "answer" && action.teach) setPendingTeach({ question: action.teach });
    await execute(action);
  };

  const confirmYes = async () => {
    const a = pendingConfirm;
    setPendingConfirm(null);
    if (!a) return;
    if (a.type === "deleteTrip") {
      announceUndo(await deleteTrip(a.id));
      say("Trip deleted.");
    } else if (a.type === "deleteExpense") {
      announceUndo(await deleteExpense(a.id));
      say("Expense deleted.");
    }
    props.onChanged();
  };

  const confirmNo = () => {
    setPendingConfirm(null);
    say("OK — nothing deleted.");
  };

  const choose = async (id: string) => {
    const c = pendingChoice;
    setPendingChoice(null);
    if (!c) return;
    await execute(resolveHelperAction(c.pending, id, data));
  };

  const onAttach = async (e: any) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    (e.target as HTMLInputElement).value = "";
    const latest = [...props.trips].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
    if (!latest) { say("No trip yet — save a trip first, then attach a photo to it."); return; }
    try {
      const blob = await downscaleImage(file);
      const photoId = uid();
      const now = new Date().toISOString();
      await db.tripAttachments.add({ id: photoId, tripId: latest.id, name: file.name, addedAt: now, data: blob });
      // Sync the photo (2026-11-25): signed in + small enough → a base64
      // row in tripPhotoSync, which syncs like any other table (Firebase
      // Storage needs a paid Blaze plan, so photos travel as data URLs
      // inside Firestore documents instead). Otherwise the photo stays on
      // this phone only (the old message, word-for-word).
      const signedIn = !!currentAuthUid();
      let synced = false;
      if (signedIn) {
        try {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error("read failed"));
            reader.readAsDataURL(blob);
          });
          if (dataUrl.length <= MAX_PHOTO_SYNC_CHARS) {
            await db.tripPhotoSync.put({ id: photoId, tripId: latest.id, name: file.name, addedAt: now, dataUrl, updatedAt: now });
            synced = true;
          }
        } catch { /* sync copy failed — the local photo is still saved */ }
      }
      say(synced
        ? `Photo attached to ${latest.fromName} → ${latest.toName} (latest trip). It will sync to your other devices.`
        : `Photo attached to ${latest.fromName} → ${latest.toName} (latest trip). It stays on this phone only — photos do not sync yet.`);
      props.onChanged();
    } catch { say("That photo could not be saved. Try a smaller one."); }
  };

  return (
    <>
      {!open && (
        <button type="button" class="helper-fab" data-testid="helper-fab" aria-label="Ask helper" onClick={() => setOpen(true)}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5a8 8 0 0 1-11.6 7.1L4 20l1.4-4.1A8 8 0 1 1 20 11.5z" /><path d="M9.8 9.4a2.3 2.3 0 0 1 4.4.9c0 1.5-2.2 1.9-2.2 3.2M12 16.3v.2" /></svg></button>
      )}
      {open && (
        <div class="helper-sheet" data-testid="helper-sheet" role="dialog" aria-label="Helper">
          <div class="helper-head">
            <div><b>Helper</b><span>Ask about your data, or tell me to add, edit or delete.</span></div>
            <button type="button" class="mini" data-testid="helper-close" onClick={() => { setPendingTeach(null); setOpen(false); }}>Close</button>
          </div>
          <div class="helper-chips">
            {HELPER_CHIPS.map((c) => (
              <button key={c.key} type="button" class="chip" data-testid={`helper-chip-${c.key}`} onClick={() => send(c.ask)}>{c.label}</button>
            ))}
          </div>
          <div class="helper-msgs">
            {msgs.map((m, i) => (
              <div key={i} class={`helper-msg ${m.who === "user" ? "helper-msg-user" : ""}`} data-testid="helper-msg">{m.text}</div>
            ))}
            {pendingConfirm && (
              <div class="helper-actions">
                <button type="button" class="primary" data-testid="helper-confirm-yes" onClick={confirmYes}>Yes, delete it</button>
                <button type="button" data-testid="helper-confirm-no" onClick={confirmNo}>Keep it</button>
              </div>
            )}
            {pendingChoice && (
              <div class="helper-actions">
                {pendingChoice.matches.map((m) => (
                  <button key={m.id} type="button" data-testid="helper-option" onClick={() => choose(m.id)}>{m.label}</button>
                ))}
              </div>
            )}
            <div ref={msgsEndRef} />
          </div>
          <div class="helper-input-row">
            <label class="helper-attach" data-testid="helper-attach">Photo
              <input type="file" accept="image/*" data-testid="helper-file" hidden onChange={onAttach} />
            </label>
            <input data-testid="helper-input" type="text" aria-label="Ask or tell me to do something" placeholder="Ask or tell me to do something…" value={input} onInput={(e) => setInput((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === "Enter") send(input); }} />
            <button type="button" class="primary" data-testid="helper-send" onClick={() => send(input)}>Send</button>
          </div>
        </div>
      )}
    </>
  );
}

// ---------------- Quote ----------------

interface PlazaEdit {
  key: string;
  plazaId: string | null;
  name: string;
  fareOut: string;
  fareBack: string;
  verified: boolean;
  /** True when the fare is the owner's Rs 100/plaza ESTIMATE (2026-11-11),
   *  not a published fare. Estimates are shown as "Estimate", never as
   *  verified. Typing a fare clears it (the fare becomes user-entered). */
  estimated: boolean;
}

function QuoteScreen(props: {
  places: Place[]; cars: CarRow[]; settings: SettingsRow | null;
  usage: Map<string, number>; lastUsed?: Map<string, string>; bumpUsage: (placeId: string) => Promise<void>;
  onSaved: () => void; onReloadPlaces: () => Promise<void>; onSettingsChanged: () => void;
}) {
  const { places, cars } = props;
  const chichawatni = places.find((p) => p.id === "chichawatni") ?? null;
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  const [isReturn, setIsReturn] = useState(true);
  const [route, setRoute] = useState<ResolvedRoute | null>(null);
  const [routeMsg, setRouteMsg] = useState("");
  const [oneWay, setOneWay] = useState("");
  const [totalOverride, setTotalOverride] = useState("");
  // Draft of the Total km field while it is focused. Without it the field
  // can never be empty: totalOverride "" means "use the route km", so the
  // derived value snaps back the moment the last digit is deleted.
  const [kmText, setKmText] = useState<string | null>(null);
  // Quote draft (fix round 2026-11-23): the quote survives tab switches —
  // QuoteScreen unmounts when another tab opens, so From/To/km live in
  // localStorage (carapp.quoteDraft), restored when places load. The draft
  // is read ONCE (lazy state); later writes never clobber the restore.
  const [draft] = useState<QuoteDraft | null>(() => { try { return loadQuoteDraft(localStorage); } catch { return null; } });
  const draftRestored = useRef(false);
  const restoredOverride = useRef("");
  const [petrol, setPetrol] = useState("");
  const [kmpl, setKmpl] = useState("");
  const [rate, setRate] = useState("");
  const [extraCost, setExtraCost] = useState("");
  // Manual booking amount (2026-12-12): the agreed total when the deal
  // closed at another price. Empty = estimate mode. Not in the quote
  // draft on purpose — it belongs to one booking, never restored stale.
  const [manualAmount, setManualAmount] = useState("");
  const [savedMsg, setSavedMsg] = useState("");
  const [customPlaceName, setCustomPlaceName] = useState("");
  const [customPlaceKm, setCustomPlaceKm] = useState("");
  const [customPlaceMsg, setCustomPlaceMsg] = useState("");
  // The owner's own added places, with a Delete each (2026-11-11): a
  // deleted place also drops its manual route and aliases, and clears it
  // from the From/To pickers when it was selected there.
  const [customPlaces, setCustomPlaces] = useState<any[]>([]);
  const loadCustomPlaces = () => db.placesCustom.toArray().then(setCustomPlaces);
  useEffect(() => { loadCustomPlaces(); }, []);
  // After an Undo (place / km reset), reload the place + route caches.
  useEffect(() => onUndone(async () => {
    invalidatePlacesCache();
    await props.onReloadPlaces();
    await loadCustomPlaces();
    void refreshPickerRoutes();
  }), []);
  const [openPicker, setOpenPicker] = useState<"from" | "to" | null>(null);
  // Offline route facts for the Maps-style picker rows/place sheet:
  // seed routes merged with the owner's overrides (override wins,
  // soft-deleted routes drop out). Loaded once from the precached
  // seed — no network.
  const [pickerRoutes, setPickerRoutes] = useState<Map<string, PickerRoute>>(new Map());
  const refreshPickerRoutes = async () => {
    try {
      const seed = await loadSeedRoutes();
      const map = new Map<string, PickerRoute>();
      for (const r of seed) {
        map.set(r.id, {
          km: r.km,
          seedKm: r.km,
          durationMin: r.duration_min ?? null,
          tollOut: r.tolls?.totalOut ?? null,
          tollBack: r.tolls?.totalBack ?? r.tolls?.totalOut ?? null,
          tollKnown: !!r.tolls && r.tolls.plazas.some((p) => p.fareOut !== null || p.fareBack !== null),
          approx: routeConfidence(r, false) === "approx",
        });
      }
      for (const ov of await db.routeOverrides.toArray()) {
        if (ov.deleted) { map.delete(ov.routeId); continue; }
        const prev = map.get(ov.routeId);
        map.set(ov.routeId, {
          km: ov.km,
          seedKm: prev?.seedKm ?? null,
          durationMin: prev?.durationMin ?? null,
          tollOut: prev?.tollOut ?? null,
          tollBack: prev?.tollBack ?? null,
          tollKnown: prev?.tollKnown ?? false,
          approx: prev?.approx ?? false,
        });
      }
      setPickerRoutes(map);
    } catch { /* picker still searches; rows just omit km */ }
  };
  useEffect(() => { void refreshPickerRoutes(); }, []);
  const [tollSheetOpen, setTollSheetOpen] = useState(false);
  const [tollIncluded, setTollIncluded] = useState(true);
  const [tollPlazas, setTollPlazas] = useState<PlazaEdit[]>([]);
  const [tollAsOf, setTollAsOf] = useState<string | null>(null);
  const [tollSource, setTollSource] = useState("");
  // Collapsible route section (owner: premium, open feel). Minimized, the
  // From/To pickers hide and only Total km + the rest of the quote form
  // show — the quote still works on manually entered km. Persists across
  // reloads in localStorage; default expanded.
  const [routeOpen, setRouteOpen] = useState<boolean>(() => {
    try { const v = localStorage.getItem("carapp.routeOpen"); return v === null ? true : v === "1"; } catch { return true; }
  });
  useEffect(() => { try { localStorage.setItem("carapp.routeOpen", routeOpen ? "1" : "0"); } catch { /* storage unavailable — default expanded */ } }, [routeOpen]);
  const [newPlazaName, setNewPlazaName] = useState("");
  const [newPlazaOut, setNewPlazaOut] = useState("");
  const [newPlazaBack, setNewPlazaBack] = useState("");

  // Sticky mini-bill bar: the result card is no longer sticky itself (the
  // card scrolls with the page); an IntersectionObserver shows a coral
  // strip with Bill · Saving while the card is out of view.
  const resultRef = useRef<HTMLElement | null>(null);
  const [miniBillVisible, setMiniBillVisible] = useState(false);
  const fromSet = useRef(false);
  // Dirty flags: once the user types a rate, later data refreshes must
  // never clobber what they typed.
  const dirtyPetrol = useRef(false);
  const dirtyRate = useRef(false);
  const dirtyKmpl = useRef(false);

  // The single car row (if one exists) is only a fallback storage slot for
  // the remembered average km/L. Its name is never displayed anywhere; the
  // primary store is settings.avgKmpl (persistKmpl).
  const car = cars[0] ?? null;

  useEffect(() => {
    if (!fromSet.current && chichawatni) {
      // A restored draft's From wins over the Chichawatni default.
      const f = draft?.fromId ? places.find((p) => p.id === draft.fromId) ?? chichawatni : chichawatni;
      setFrom(f); fromSet.current = true;
    }
  }, [chichawatni]);

  // Persist the draft on every change. DECLARED BEFORE the restore effect
  // below on purpose: in the commit where places load, this runs first
  // (draftRestored is still false, so the mount-time empty state is
  // skipped) and the restore runs after it; from the next commit on, the
  // restored values are what gets saved.
  useEffect(() => {
    if (!draftRestored.current) return;
    try { saveQuoteDraft({ fromId: from?.id ?? null, toId: to?.id ?? null, isReturn, totalOverride, extraCost }, localStorage); } catch { /* ignore */ }
  }, [from, to, isReturn, totalOverride, extraCost]);

  // Restore the draft once places are loaded: To, Two Way, extra cost, and
  // the manual km (the pair-change effect applies it — it owns the km
  // reset — via restoredOverride; a draft with no destination applies the
  // manual km directly here, since no pair effect will run for it).
  useEffect(() => {
    if (draftRestored.current || places.length === 0) return;
    // The restore phase is done whether or not a draft existed — the flag
    // gates the WRITE effect, so a fresh install (no draft) must flip it
    // too, or the draft is never saved at all.
    draftRestored.current = true;
    if (!draft) return;
    const t = draft.toId ? places.find((p) => p.id === draft.toId) ?? null : null;
    if (t) setTo(t);
    else if (draft.totalOverride) setTotalOverride(draft.totalOverride);
    // The pair-change effect consumes this (it owns the km reset) — it
    // keeps the override only when the pair matches the draft pair.
    restoredOverride.current = draft.totalOverride;
    setIsReturn(draft.isReturn);
    if (draft.extraCost) setExtraCost(draft.extraCost);
  }, [places]);

  // Prefill once from remembered values (settings, falling back to the
  // single car row's stored values). Empty stays empty — no defaults.
  useEffect(() => {
    if (!props.settings) return;
    if (!dirtyPetrol.current) {
      const p = props.settings.petrolPricePerLitre ?? car?.petrolPricePerLitre ?? null;
      if (p !== null) setPetrol(String(p));
    }
    if (!dirtyRate.current) {
      const r = props.settings.ratePerKm ?? car?.ratePerKm ?? null;
      if (r !== null) setRate(String(r));
    }
    if (!dirtyKmpl.current) {
      const k = props.settings?.avgKmpl ?? car?.avgKmpl ?? null;
      if (k !== null) setKmpl(String(k));
    }
  }, [cars, props.settings]);

  // Automatic petrol price (fix round 2026-11-23): when the app opens and
  // the phone is online, fetch the OGRA notified rate (free public API, no
  // key — oilprices.pk, autoones.com fallback). Applied ONLY when the rate
  // is newer than the stored price's date and the price differs, and never
  // over a price the owner just typed. Offline / API down / insane value
  // = nothing changes, silently. The owner can always edit the price.
  const petrolAutoChecked = useRef(false);
  const checkLatestPetrol = async (manual: boolean) => {
    if (!props.settings) return;
    // Read settings fresh from the database: the owner may have just typed
    // a price (blur persists it) and tapped "Check latest price" before the
    // props refresh landed — the check must see the typed price, not the
    // stale prop (2026-11-23: the manual check then said "already latest"
    // instead of "kept yours").
    const s = await getSettings();
    const fetched = await fetchLatestPetrolPrice(fetch, 5000, todayISO());
    if (!fetched) {
      if (manual) setSavedMsg("Could not reach the price service — kept your price.");
      return;
    }
    // Auto-check only: never clobber a price the owner is typing. The
    // fetch can resolve mid-keystroke — the field is focused but
    // dirtyPetrol has not flipped yet, so focus is the guard that closes
    // the race (2026-11-25: "322350" — fetched 322 re-rendered into the
    // field while the test typed 350). The rate applies on the next check.
    const petrolBeingTyped = typeof document !== "undefined" && document.activeElement?.getAttribute("data-testid") === "petrol-price";
    if (!manual && (dirtyPetrol.current || petrolBeingTyped)) return;
    const storedPrice = s.petrolPricePerLitre ?? null;
    const storedSetOn = s.petrolPriceSetOn ?? null;
    const storedSource = s.petrolPriceSource ?? null;
    // Self-heal (2026-11-23 LPG-parse bug): a phone that already
    // auto-applied the bad 294.08 rate holds it with setOn 2026-11-21.
    // A same-date fetch that came from the auto pipeline itself must be
    // re-applied when the price differs; a manual price (source null) on
    // the same date is never overwritten.
    const sameDayAuto = storedSetOn !== null && fetched.effectiveDate === storedSetOn && storedSource !== null;
    // LPG-misread repair: the bad 294.08 can also carry a LATER setOn
    // (the old persist re-stamped it to the day it was touched), so the
    // date rules would keep it forever — an auto-applied 294.08 is always
    // repaired (same clause as shouldApplyPetrolPrice in petrol.ts).
    const lpgRepair = storedSource !== null && storedPrice === 294.08 && fetched.price !== 294.08;
    const newerRate = storedSetOn === null || fetched.effectiveDate > storedSetOn || sameDayAuto || lpgRepair;
    const samePrice = storedPrice !== null && fetched.price === storedPrice;
    if (!newerRate) {
      // The stored price is newer than the fetched rate (e.g. the owner
      // typed his pump price today) — never overwrite it with an older
      // rate. Say so plainly instead of claiming "already latest".
      if (manual) setSavedMsg(samePrice ? `Petrol price is already the latest (Rs ${fetched.price}, ${fetched.effectiveDate}).` : `Your price (Rs ${storedPrice}, set ${storedSetOn}) is newer than the latest OGRA rate (Rs ${fetched.price}, ${fetched.effectiveDate}) — kept yours.`);
      return;
    }
    if (samePrice) {
      if (manual) setSavedMsg(`Petrol price is already the latest (Rs ${fetched.price}, ${fetched.effectiveDate}).`);
      return;
    }
    // The owner may have typed a price while the fetch was in flight —
    // an automatic check never overwrites that; a manual check does (the
    // owner asked for the latest).
    if (!manual && dirtyPetrol.current) return;
    await db.settings.update("app", { petrolPricePerLitre: fetched.price, petrolPriceSetOn: fetched.effectiveDate, petrolPriceSource: fetched.source, updatedAt: new Date().toISOString() });
    setPetrol(String(fetched.price));
    setSavedMsg(`Petrol price updated to Rs ${fetched.price} (OGRA, ${fetched.effectiveDate}) — tap the price to change it.`);
    props.onSettingsChanged();
  };
  useEffect(() => {
    if (!props.settings || petrolAutoChecked.current) return;
    petrolAutoChecked.current = true;
    if (!dirtyPetrol.current) void checkLatestPetrol(false);
  }, [props.settings]);

  // The pair effect must NOT run on mount: on the first run from/to are
  // still null (the restore has not applied yet), and the reset below
  // would wipe a restored draft before the restore's values land. It
  // always re-runs right after mount — fromSet/restore set from/to — so
  // skipping the mount run loses nothing.
  const pairEffectMounted = useRef(false);
  // Staleness guard: resolveRoute/liveLookup are async (first seed load
  // is ~24 MB), so a slow resolve for a PREVIOUS pair must never land
  // on the pair now on screen and overwrite its route/km.
  const pairSeq = useRef(0);
  useEffect(() => {
    if (!pairEffectMounted.current) { pairEffectMounted.current = true; return; }
    const seq = ++pairSeq.current;
    // A new pair means a fresh quote: the previous pair's km, override and
    // in-progress edit must not leak into it. EXCEPTION: a restored draft's
    // manual km for THIS pair survives (fix round 2026-11-23) — the draft
    // restore sets restoredOverride before this effect runs, and it is
    // consumed exactly once here. (A null destination counts as a match
    // when the draft has none either — a manual-km-only quote.)
    const pairMatchesDraft = !!draft && (from?.id ?? null) === draft.fromId && (to?.id ?? null) === draft.toId;
    const keepOverride = pairMatchesDraft ? restoredOverride.current : "";
    restoredOverride.current = "";
    setKmText(null); setTotalOverride(keepOverride); setOneWay("");
    // An agreed amount belongs to the previous pair's booking — never
    // carry it onto a new route's quote.
    setManualAmount("");
    // Extra cost is per-trip too: a restored draft's extra cost survives
    // only for the draft's own pair, never onto the next destination
    // (audit 2026-12-12: it stuck across pair changes and silently
    // lowered the next quote's saving).
    if (!pairMatchesDraft) setExtraCost("");
    // A restored manual km with no destination pair still needs a one-way
    // value — calcQuoteV2 requires oneWayKm even when the total is
    // overridden (onTotalKmChange derives it when the user types; the
    // restore has no typing event, so derive it here).
    if (keepOverride && (!from || !to)) {
      const t = parseInput(keepOverride);
      if (t !== null) setOneWay(String(t / (isReturn ? 2 : 1)));
    }
    (async () => {
      if (!from || !to) { setRoute(null); setRouteMsg(""); return; }
      const r = await resolveRoute(from.id, to.id, places);
      if (seq !== pairSeq.current) return; // a newer pair owns the screen
      if (r && !r.isDeleted) {
        setRoute(r); setOneWay(String(r.km)); setTotalOverride(keepOverride);
        setRouteMsg(r.ratioFlag ? `Warning: road km is ${r.ratio?.toFixed(1)}x the straight-line distance — check the km before quoting.` : "");
      } else if (r?.isDeleted) {
        setRoute(null); setRouteMsg("This route was deleted. Enter km manually.");
      } else {
        setRoute(null);
        const live = await liveLookupKm(from, to);
        if (seq !== pairSeq.current) return;
        if (live) {
          setOneWay(String(live.km));
          setRouteMsg(`${live.sourceLabel}. Check the km before quoting.`);
        } else {
          setRouteMsg("No saved route for this pair (offline or not in the list). Enter km manually below.");
        }
      }
    })();
  }, [from, to]);

  // The mini-bill bar tracks whether the result card is in view. Re-run
  // when the card mounts/unmounts (destination picked or manual km typed).
  useEffect(() => {
    const el = resultRef.current;
    if (!el) { setMiniBillVisible(false); return; }
    const obs = new IntersectionObserver((entries) => setMiniBillVisible(!entries[0].isIntersecting), { threshold: 0 });
    obs.observe(el);
    return () => obs.disconnect();
  }, [to, totalOverride]);

  // Tolls for the selected route: seed tolls if present, routeTolls override
  // wins. No data at all = empty plaza list ("Fare not verified - enter").
  const loadTollState = async (r: ResolvedRoute | null) => {
    if (!r) { setTollPlazas([]); setTollAsOf(null); setTollSource(""); return; }
    const ov = await db.routeTolls.get(r.id);
    if (ov) {
      setTollPlazas(ov.plazas.map((p) => ({ key: p.plazaId, plazaId: p.plazaId, name: p.name, fareOut: p.fareOut === null ? "" : String(p.fareOut), fareBack: p.fareBack === null ? "" : String(p.fareBack), verified: p.verified, estimated: p.estimated ?? false })));
      setTollAsOf(ov.asOf); setTollSource(ov.source);
    } else if (r.tolls) {
      setTollPlazas(r.tolls.plazas.map((p, i) => ({ key: `seed-${i}`, plazaId: null, name: p.name ?? "", fareOut: p.fareOut === null ? "" : String(p.fareOut), fareBack: p.fareBack === null ? "" : String(p.fareBack), verified: p.verified, estimated: p.estimated ?? false })));
      setTollAsOf(r.tolls.asOf); setTollSource(r.tolls.source ?? "");
    } else {
      setTollPlazas([]); setTollAsOf(null); setTollSource("");
    }
  };
  useEffect(() => { loadTollState(route); }, [route]);

  // Per-plaza fareBack defaults to fareOut (calc boundary: null means 0, so
  // the default is resolved HERE before summing totals for calcQuoteV2).
  const tollOut = tollPlazas.reduce((s, p) => s + (parseInput(p.fareOut) ?? 0), 0);
  const tollBack = tollPlazas.reduce((s, p) => {
    const o = parseInput(p.fareOut);
    const b = parseInput(p.fareBack);
    return s + (b ?? o ?? 0);
  }, 0);
  // True when at least one plaza has a known fare (seed-verified or entered
  // by the user). With plazas but NO known fare, the totals must NOT display
  // "Rs 0" — the fare is unknown, and the row/card say so instead (v2 ships
  // with 0 verified official fares, so this is the common case, not an edge).
  const tollFaresKnown = tollPlazas.some((p) => parseInput(p.fareOut) !== null || parseInput(p.fareBack) !== null);
  // True when any plaza fare is the owner's Rs 100 estimate (not a
  // published fare). The row, the result card and the sheet totals all
  // say "(estimate)" then — the estimate is in the bill, but it is
  // labelled, never dressed up as verified.
  const anyEstimated = tollPlazas.some((p) => p.estimated && (parseInput(p.fareOut) !== null || parseInput(p.fareBack) !== null));

  const oneWayNum = parseInput(oneWay);
  const computedTotal = oneWayNum !== null ? oneWayNum * (isReturn ? 2 : 1) : null;
  const totalKmShown = kmText !== null ? kmText : (totalOverride !== "" ? totalOverride : (computedTotal !== null ? String(computedTotal) : ""));

  const input: QuoteV2Input = {
    oneWayKm: oneWayNum, isReturn,
    totalKmOverride: parseInput(totalOverride),
    avgKmpl: parseInput(kmpl), petrolPricePerLitre: parseInput(petrol),
    ratePerKm: parseInput(rate),
    tollOut: tollPlazas.length > 0 ? tollOut : null,
    tollBack: tollPlazas.length > 0 ? tollBack : null,
    tollIncluded,
    extraCost: parseInput(extraCost),
    manualAmount: parseInput(manualAmount),
  };
  const { result, errors } = calcQuoteV2(input);

  // Km-override visibility (2026-12-12 Multan 1195 km bug): whenever the
  // effective km differs from the saved-route (seed) km, say so plainly
  // with both numbers and a one-tap reset; when it is wildly off, warn
  // prominently. An override must never drive a quote silently.
  // Effective km independent of the computed result: the warning must
  // show even before petrol/rate are entered (result is null then).
  const typedTotalKm = parseInput(totalOverride);
  const effectiveOneWayKm = typedTotalKm !== null ? typedTotalKm / (isReturn ? 2 : 1) : oneWayNum;
  const seedOneWayKm = route && !route.isDeleted ? route.seedKm : null;
  const kmOverrideActive = effectiveOneWayKm !== null && seedOneWayKm !== null && seedOneWayKm > 0
    && Math.abs(effectiveOneWayKm - seedOneWayKm) > 0.5;
  const kmWild = kmOverrideActive && effectiveOneWayKm !== null && seedOneWayKm !== null && (
    effectiveOneWayKm > seedOneWayKm * 2.5
    || effectiveOneWayKm < seedOneWayKm * 0.4
    || (route?.straightKm ? effectiveOneWayKm / route.straightKm > 2.5 : false)
  );

  const persistPetrol = async () => {
    const v = parseInput(petrol);
    // Wild-value guard (audit 2026-12-12, same class as the km append
    // accident): an implausible typed price is used for this quote only,
    // never persisted where it would poison every future quote + sync.
    if (v !== null && (v < 100 || v > 700)) {
      setSavedMsg(`Petrol Rs ${v}/L looks wrong — used for this quote only, not saved.`);
      return;
    }
    // A price the owner types himself is no longer "the OGRA rate" — the
    // source label goes away with it (unchanged value keeps the label).
    const changed = v !== props.settings?.petrolPricePerLitre;
    // Unchanged value: touch NOTHING. Re-stamping setOn to today made the
    // stored price look newer than the OGRA rate and blocked the
    // auto-update + self-heal (2026-11-23: the bad 294.08 got re-stamped
    // to 2026-11-23, so the real 322 rate @ 2026-11-21 was then "older"
    // and the app kept the wrong price).
    if (!changed) return;
    await db.settings.update("app", { petrolPricePerLitre: v, petrolPriceSetOn: v !== null ? todayISO() : props.settings?.petrolPriceSetOn ?? null, petrolPriceSource: null, updatedAt: new Date().toISOString() });
    props.onSettingsChanged();
  };
  const persistRate = async () => {
    const v = parseInput(rate);
    if (v !== null && (v < 5 || v > 200)) {
      setSavedMsg(`Rate Rs ${v}/km looks wrong — used for this quote only, not saved.`);
      return;
    }
    if (v === props.settings?.ratePerKm) return; // same no-re-stamp rule
    await db.settings.update("app", { ratePerKm: v, ratePerKmSetOn: v !== null ? todayISO() : props.settings?.ratePerKmSetOn ?? null, updatedAt: new Date().toISOString() });
    props.onSettingsChanged();
  };
  const persistKmpl = async () => {
    const v = parseInput(kmpl);
    if (v !== null && (v < 3 || v > 40)) {
      setSavedMsg(`Average ${v} km/L looks wrong — used for this quote only, not saved.`);
      return;
    }
    if (v === props.settings?.avgKmpl) return; // same no-re-stamp rule
    // Primary store is settings (works even with no car row at all, e.g. a
    // fresh install); the single car row, if one exists, is kept in sync.
    await db.settings.update("app", { avgKmpl: v, avgKmplSetOn: v !== null ? todayISO() : props.settings?.avgKmplSetOn ?? null, updatedAt: new Date().toISOString() });
    if (car) { await db.cars.update(car.id, { avgKmpl: v, updatedAt: new Date().toISOString() }); }
    props.onSettingsChanged();
  };

  /** Total-km edit: saves a routeOverride (existing pattern) so the edit
   *  survives; the trip is still flagged "overridden". */
  const saveTotalOverride = async () => {
    // Leaving the field ends the edit: the shown value falls back to the
    // override (or the route km when the field was cleared).
    setKmText(null);
    const t = parseInput(totalOverride);
    if (t === null || !route || route.isDeleted) return;
    if (computedTotal !== null && Math.abs(t - computedTotal) < 0.005) return;
    const oneWayKm = Math.round((t / (isReturn ? 2 : 1)) * 100) / 100;
    // Wild-km guard (2026-12-12): a value far from the saved route is
    // almost always an accident (appended digit, wrong field) — use it
    // for THIS quote only, never persist it as the route's permanent
    // override where it would poison every future quote + sync.
    if (route.seedKm !== null && route.seedKm > 0 && (oneWayKm > route.seedKm * 3 || oneWayKm < route.seedKm / 3)) {
      setSavedMsg(`That km is far from the saved route (${Math.round(route.seedKm)} km) — used for this quote only, not saved.`);
      return;
    }
    await putSynced("routeOverrides", { routeId: route.id, fromId: route.fromId, fromName: route.fromName, toId: route.toId, toName: route.toName, km: oneWayKm, source: `User override, edited ${todayISO()}`, deleted: false, updatedAt: new Date().toISOString() });
    void refreshPickerRoutes();
    setSavedMsg("Route km override saved. Seed route unchanged.");
  };

  /** One-tap cure for a stale/accidental override: drop the typed km,
   *  delete the saved route override (tombstoned for sync), and put
   *  the seed km back on screen. Only offered when a seed route exists
   *  to fall back to — a custom place's km IS its override. */
  const resetKmOverride = async () => {
    if (!route || route.seedKm === null) return;
    setKmText(null);
    setTotalOverride("");
    if (route.isOverride) {
      announceUndo(await resetRouteOverride(route.id, "Km reset to the saved road km"));
    }
    const r = await resolveRoute(route.fromId, route.toId, places);
    if (r && !r.isDeleted) {
      setRoute(r);
      setOneWay(String(r.km));
      setRouteMsg(r.ratioFlag ? `Warning: road km is ${r.ratio?.toFixed(1)}x the straight-line distance — check the km before quoting.` : "");
    }
    void refreshPickerRoutes();
    setSavedMsg(`Km reset to the saved route (${Math.round(route.seedKm)} km).`);
  };

  const onTotalKmChange = (v: string) => {
    setKmText(v);
    setTotalOverride(v);
    // No saved route: the typed total is the only km — derive one-way so the
    // quote can compute at all.
    if (!route) {
      const t = parseInput(v);
      setOneWay(t === null ? "" : String(t / (isReturn ? 2 : 1)));
    }
  };

  const saveTrip = async () => {
    if (!result || !from || !to) return;
    await persistPetrol();
    await persistRate();
    await persistKmpl();
    const extra = parseInput(extraCost) ?? 0;
    // carId/carName are stored only because the trip snapshot schema
    // requires them; the name is never shown in the UI (one car only).
    const row: TripRow = {
      id: uid(), date: todayISO(), carId: car?.id ?? "", carName: car?.name ?? "",
      fromId: from.id, fromName: from.name, toId: to.id, toName: to.name,
      oneWayKm: input.oneWayKm!, isReturn, totalKm: result.totalKm, kmOverridden: result.kmWasOverridden,
      routeSource: route ? route.sourceLabel : "Manual, entered by user",
      avgKmpl: input.avgKmpl!, petrolPricePerLitre: input.petrolPricePerLitre!,
      ratePerKm: input.ratePerKm!, flatRent: null,
      toll: result.toll, other: extra, billTollToCustomer: tollIncluded,
      fuelLitres: result.fuelLitres, fuelCost: result.fuelCost, customerRent: result.rent,
      totalQuote: result.totalBill, estimatedSaving: result.saving,
      note: "", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      tollPlazas: tollPlazas.map((p) => ({ name: p.name, fare: parseInput(p.fareOut) ?? null })),
      tollIncluded, extraCost: extra,
      // Manual booking: totalQuote/customerRent/estimatedSaving above
      // are already the agreed numbers (calcQuoteV2 adjusted them), so
      // settlement + summary income use the real amount with no
      // special case. The field only marks WHY the bill differs.
      ...(result.manualAmount !== null ? { manualAmount: result.manualAmount } : {}),
    };
    await db.trips.add(row);
    setSavedMsg(`Trip saved: ${from.name} → ${to.name}, ${fmtRs(result.totalBill)}.`);
    props.onSaved();
  };

  const addAlias = async (placeId: string, alias: string) => {
    const a = alias.trim();
    if (!a) return;
    await db.placeAliases.add({ id: uid(), placeId, alias: a, createdAt: new Date().toISOString() });
    invalidatePlacesCache();
    await props.onReloadPlaces();
    setSavedMsg(`Popular name "${a}" saved.`);
  };

  const addCustomPlace = async () => {
    const name = customPlaceName.trim();
    if (!name) return;
    const km = parseInput(customPlaceKm);
    const id = `custom-${uid()}`;
    await db.placesCustom.add({ id, name, aliases: [], category: "custom", createdAt: new Date().toISOString() });
    if (km !== null && from) {
      await putSynced("routeOverrides", { routeId: routeId(from.id, id), fromId: from.id, fromName: from.name, toId: id, toName: name, km, source: `Manual, entered by user ${todayISO()}`, deleted: false, updatedAt: new Date().toISOString() });
    }
    setCustomPlaceName(""); setCustomPlaceKm(""); setCustomPlaceMsg("Place added. Pick it in the To field.");
    invalidatePlacesCache();
    await props.onReloadPlaces();
    await loadCustomPlaces();
    void refreshPickerRoutes();
  };

  const deleteCustomPlace = async (p: any) => {
    // Tombstones everything this place owns (place, its manual routes,
    // its aliases) so sync never resurrects it — and keeps the full
    // before-state for the Undo snackbar (lib/deletes.ts, 2026-12-13).
    announceUndo(await deleteCustomPlaceUndoable(p.id, `Place deleted · ${p.name}`));
    if (to?.id === p.id) setTo(null);
    if (from?.id === p.id) setFrom(null);
    invalidatePlacesCache();
    await props.onReloadPlaces();
    await loadCustomPlaces();
    void refreshPickerRoutes();
    setCustomPlaceMsg(`"${p.name}" deleted.`);
  };

  const computeKmOnline = async () => {
    const name = customPlaceName.trim();
    if (!name) return;
    setCustomPlaceMsg("Looking it up online…");
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(name)}`);
      if (!res.ok) throw new Error("lookup failed");
      const d = await res.json();
      if (!d[0]) { setCustomPlaceMsg("Place not found online — enter km manually."); return; }
      const origin = from ?? chichawatni;
      if (!origin) { setCustomPlaceMsg("Enter km manually."); return; }
      const target: Place = { id: "tmp", name, aliases: [], category: "place", lat: Number(d[0].lat), lon: Number(d[0].lon), source: "Nominatim", fetched_at: "" };
      const live = await liveLookupKm(origin, target);
      if (live) { setCustomPlaceKm(String(live.km)); setCustomPlaceMsg(`${live.sourceLabel}. Check the km before quoting.`); }
      else setCustomPlaceMsg("Could not compute km online — enter km manually.");
    } catch {
      setCustomPlaceMsg("Could not compute km online — enter km manually.");
    }
  };

  const saveTollSheet = async () => {
    if (!route) { setTollSheetOpen(false); return; }
    // Empty fare stays null (unknown) — NEVER coerced to 0, or the row
    // would show "Rs 0" for a fare nobody entered (see top-15 audit #2b).
    const plazas = tollPlazas.map((p) => {
      const fo = parseInput(p.fareOut);
      const fb = parseInput(p.fareBack) ?? fo;
      // No name filter: every plaza in state is legitimate, including
      // unnamed seed plazas (name "" — they display as "Unnamed toll
      // plaza"). Filtering on p.name.trim() dropped them on save AND
      // threw on null names, so the override never persisted and the
      // reload silently fell back to the seed (caught by E2E (d2)).
      return { plazaId: p.plazaId ?? `user-${uid()}`, name: (p.name ?? "").trim(), fareOut: fo, fareBack: fb, verified: p.verified, estimated: p.estimated };
    });
    const totalOut = plazas.reduce((s, p) => s + (p.fareOut ?? 0), 0);
    const totalBack = plazas.reduce((s, p) => s + (p.fareBack ?? 0), 0);
    await db.routeTolls.put({ routeId: route.id, plazas, tollTotalOut: totalOut, tollTotalBack: totalBack, asOf: todayISO(), source: "User-entered fares" });
    setTollPlazas(plazas.map((p) => ({ key: p.plazaId, plazaId: p.plazaId, name: p.name, fareOut: p.fareOut === null ? "" : String(p.fareOut), fareBack: p.fareBack === null ? "" : String(p.fareBack), verified: p.verified, estimated: p.estimated })));
    setTollAsOf(todayISO()); setTollSource("User-entered fares");
    setTollSheetOpen(false);
    setSavedMsg("Toll fares saved for this route.");
  };
  const closeTollSheet = () => { setTollSheetOpen(false); loadTollState(route); };

  // Maps-style personalisation: every pick bumps usage and joins the
  // Recent list (newest first, cap 10) in the synced settings row.
  const rememberPlace = async (p: Place) => {
    props.bumpUsage(p.id);
    const s = await getSettings();
    const recent = [p.id, ...(s.recentPlaceIds ?? []).filter((id) => id !== p.id)].slice(0, 10);
    await db.settings.update("app", { recentPlaceIds: recent, updatedAt: new Date().toISOString() });
    props.onSettingsChanged();
  };
  const toggleFavourite = async (placeId: string) => {
    const s = await getSettings();
    const current = s.favouritePlaceIds ?? [];
    const next = current.includes(placeId) ? current.filter((id) => id !== placeId) : [placeId, ...current];
    await db.settings.update("app", { favouritePlaceIds: next, updatedAt: new Date().toISOString() });
    props.onSettingsChanged();
  };
  const pickFrom = (p: Place | null) => {
    setFrom(p);
    if (p) void rememberPlace(p);
  };
  const pickTo = (p: Place | null) => {
    setTo(p);
    if (p) void rememberPlace(p);
  };

  const petrolAge = daysSince(props.settings?.petrolPriceSetOn ?? null);
  const stalePetrol = petrolAge !== null && petrolAge > (props.settings?.petrolStaleDays ?? 7);
  const rateAge = daysSince(props.settings?.ratePerKmSetOn ?? null);
  const kmplAge = daysSince(props.settings?.avgKmplSetOn ?? null);

  return (
    <main>
      <section class="route-section" data-testid="route-section">
        <button type="button" class="route-toggle" data-testid="route-section-toggle" aria-expanded={routeOpen} onClick={() => { if (routeOpen) setOpenPicker(null); setRouteOpen(!routeOpen); }}>
          <span>Route</span>
          {from && to && <span class="route-summary">{from.name} → {to.name}</span>}
          <span class="chev" aria-hidden="true"><Chevron open={routeOpen} /></span>
        </button>
        {routeOpen && (
          <>
            <div class="route-rail-wrap">
              <PlacePicker label="From" places={places} value={from} onPick={pickFrom} testId="from-input" open={openPicker === "from"} onOpenChange={(o) => setOpenPicker(o ? "from" : null)} usage={props.usage} lastUsed={props.lastUsed} onAddAlias={addAlias} hub={chichawatni} origin={to ?? chichawatni} routeMap={pickerRoutes} ratePerKm={parseInput(rate)} isReturn={isReturn} tollIncluded={tollIncluded} recentIds={props.settings?.recentPlaceIds ?? []} favouriteIds={props.settings?.favouritePlaceIds ?? []} onToggleFavourite={toggleFavourite} />
              <PlacePicker label="To" places={places} value={to} onPick={pickTo} testId="to-input" open={openPicker === "to"} onOpenChange={(o) => setOpenPicker(o ? "to" : null)} usage={props.usage} lastUsed={props.lastUsed} onAddAlias={addAlias} hub={chichawatni} origin={from ?? chichawatni} routeMap={pickerRoutes} ratePerKm={parseInput(rate)} isReturn={isReturn} tollIncluded={tollIncluded} recentIds={props.settings?.recentPlaceIds ?? []} favouriteIds={props.settings?.favouritePlaceIds ?? []} onToggleFavourite={toggleFavourite} />
            </div>
            <details>
              <summary>Not found — add as custom place</summary>
              <div class="row">
                <input type="text" value={customPlaceName} aria-label="Place name" placeholder="Place name, e.g. Chak 112/12-L" onInput={(e) => setCustomPlaceName((e.target as HTMLInputElement).value)} />
              </div>
              <div class="row">
                <input type="text" inputMode="decimal" value={customPlaceKm} aria-label="Km from Chichawatni" placeholder="Km from Chichawatni" onInput={(e) => setCustomPlaceKm((e.target as HTMLInputElement).value)} />
                <button type="button" onClick={computeKmOnline}>Compute km when online</button>
              </div>
              <div class="row"><button type="button" onClick={addCustomPlace}>Add place</button></div>
              {customPlaceMsg && <p class="hint">{customPlaceMsg}</p>}
              {customPlaces.length > 0 && (
                <>
                  <p class="hint">Your added places:</p>
                  {customPlaces.map((p) => (
                    <div class="row" key={p.id}><span>{p.name}</span><button type="button" class="mini danger" data-testid="delete-custom-place" onClick={() => deleteCustomPlace(p)}>Delete</button></div>
                  ))}
                </>
              )}
              <p class="hint">After adding, pick it in the To field. The km is saved with the route.</p>
            </details>
          </>
        )}
      </section>
      <div class="toggle big" role="group" aria-label="One-way or return">
        <button type="button" class={!isReturn ? "active" : ""} onClick={() => setIsReturn(false)}>One Way{!isReturn && <svg class="toggle-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15M13 5l7 7-7 7" /></svg>}</button>
        <button type="button" class={isReturn ? "active" : ""} onClick={() => setIsReturn(true)}>Two Way{isReturn && <svg class="toggle-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h13l-3-3M20 17H7l3 3" /></svg>}</button>
      </div>
      <h2 class="section-head">Trip details</h2>
      <div class="instrument">
        {/* Total bill (manual) FIRST (2026-12-12 owner report): it was
         * the 7th field, below the fold on his phone, so he never found
         * it. The agreed TOTAL goes here; rent/saving/diff set
         * themselves in the receipt. */}
        <div class="instrument-extra instrument-booking">
          <span>Total bill (manual) — agreed amount</span>
          <span class="booking-input">
            <span class="booking-prefix" aria-hidden="true">Rs</span>
            <input data-testid="manual-amount" type="text" inputMode="decimal" autocomplete="off" placeholder="optional — whole bill" aria-label="Total bill (manual) — agreed amount" value={manualAmount} onFocus={(e) => e.currentTarget.select()} onInput={(e) => setManualAmount((e.target as HTMLInputElement).value)} />
            {manualAmount !== "" && (
              <button type="button" class="booking-clear" data-testid="manual-amount-clear" aria-label="Clear manual total bill" onClick={() => setManualAmount("")}>✕</button>
            )}
          </span>
        </div>
        <div class="grid2-fixed">
          <div class="instrument-cell">
            <NumField label="Total km — edit to override (flagged on the trip)" value={totalKmShown} onChange={onTotalKmChange} onBlur={saveTotalOverride} placeholder="auto" testId="total-km-override" suffix="km" />
          </div>
          <div class="instrument-cell">
            <NumField label="Rate" value={rate} onChange={(v) => { dirtyRate.current = true; setRate(v); }} onBlur={persistRate} testId="rate-per-km" suffix="Rs/km" />
            <p class="asof">{props.settings?.ratePerKmSetOn ? `as of ${props.settings.ratePerKmSetOn}${rateAge !== null && rateAge > 0 ? ` (${rateAge}d ago)` : ""}` : "not set yet"}</p>
          </div>
        </div>
        <div class="grid2-fixed">
          <div class="instrument-cell">
            <NumField label="Petrol" value={petrol} onChange={(v) => { dirtyPetrol.current = true; setPetrol(v); }} onBlur={persistPetrol} testId="petrol-price" suffix="Rs/L" />
            <p class="asof">{props.settings?.petrolPriceSetOn ? `as of ${props.settings.petrolPriceSetOn}${petrolAge !== null && petrolAge > 0 ? ` (${petrolAge}d ago)` : ""}` : "not set yet"}{props.settings?.petrolPriceSource ? " · OGRA rate" : ""}{stalePetrol ? " — more than 7 days old, update before quoting." : ""}</p>
            <button type="button" class="mini" data-testid="check-petrol-price" onClick={() => void checkLatestPetrol(true)}>Check latest price</button>
          </div>
          <div class="instrument-cell">
            <NumField label="Average" value={kmpl} onChange={(v) => { dirtyKmpl.current = true; setKmpl(v); }} onBlur={persistKmpl} testId="kmpl" suffix="km/L" />
            <p class="asof">{props.settings?.avgKmplSetOn ? `as of ${props.settings.avgKmplSetOn}${kmplAge !== null && kmplAge > 0 ? ` (${kmplAge}d ago)` : ""}` : "enter once — remembered afterwards"}</p>
          </div>
        </div>
        <div class="instrument-extra">
          <span>Extra cost</span>
          <span class="affix-wrap has-affix">
            <input data-testid="extra-cost" type="text" inputMode="decimal" autocomplete="off" value={extraCost} onFocus={(e) => e.currentTarget.select()} onInput={(e) => setExtraCost((e.target as HTMLInputElement).value)} />
            <span class="affix" aria-hidden="true">Rs</span>
          </span>
        </div>
        <div class={tollIncluded ? "tollrow" : "tollrow toll-excluded"} data-testid="toll-row">
          <button type="button" class="tollrow-main" onClick={() => setTollSheetOpen(true)}>
            <span class="toll-icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21V10a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v11" /><path d="M2 21h20" /><path d="M16 8h4" /><path d="M9 12h2M9 16h2" /></svg></span>
            <span>Toll</span>
            <b>{tollPlazas.length === 0 ? "No toll plazas" : tollFaresKnown ? `${tollPlazas.length} plaza${tollPlazas.length > 1 ? "s" : ""} - ${fmtRs(tollOut)}${anyEstimated ? " (estimate)" : ""}` : `${tollPlazas.length} plaza${tollPlazas.length > 1 ? "s" : ""} · fare not verified`}</b>
            <span class="chev" aria-hidden="true"><Chevron dir="right" /></span>
          </button>
          <label class="switch"><input type="checkbox" data-testid="toll-include" checked={tollIncluded} onChange={(e) => setTollIncluded((e.target as HTMLInputElement).checked)} /><span>{tollIncluded ? "Included" : "Excluded"}</span></label>
        </div>
      </div>
      {kmWild && effectiveOneWayKm !== null && seedOneWayKm !== null && (
        <p class="warn" role="alert" data-testid="km-override-warning">
          Warning: {Math.round(effectiveOneWayKm)} km is far from the saved route ({Math.round(seedOneWayKm)} km) — check the km before quoting, or reset it below.
        </p>
      )}
      {kmOverrideActive && effectiveOneWayKm !== null && seedOneWayKm !== null && (
        <p class="hint" data-testid="km-override-line">
          Your override: {Math.round(effectiveOneWayKm)} km one way · saved route {Math.round(seedOneWayKm)} km{" "}
          <button type="button" class="mini" data-testid="km-override-reset" onClick={() => void resetKmOverride()}>Reset to saved route</button>
        </p>
      )}
      <div class="infotip-row">
        <InfoTip label="Agreed total bill" testId="info-manual-amount"><p class="hint">Total bill (manual): if the trip was agreed at a fixed total, type that whole bill at the top — rent, saving and the difference from the estimate set themselves. Leave empty for the estimate.</p></InfoTip>
        <InfoTip label="Extra cost" testId="info-extra-cost"><p class="hint">An extra owner cost for this trip (not fuel, not toll). It lowers your saving, not the bill.</p></InfoTip>
      </div>
      {route?.flag && <p class="warn" role="alert" data-testid="route-flag">{route.flag}</p>}
      {routeMsg && <p class={routeMsg.startsWith("Warning:") ? "warn" : "hint"} role={routeMsg.startsWith("Warning:") ? "alert" : undefined}>{routeMsg}</p>}
      {tollAsOf && <p class="asof">Toll rates as of {tollAsOf}{tollSource ? ` · ${tollSource}` : ""}</p>}
      {tollAsOf && daysSince(tollAsOf) !== null && (daysSince(tollAsOf) as number) > 90 && (
        <p class="warn" role="alert">Toll tariff is {daysSince(tollAsOf)} days old (more than 90 days) — fares may have changed. Check before quoting.</p>
      )}
      {!to && totalOverride === "" && <p class="hint">Pick a destination to see the quote. Enter petrol price, km/L and rate/km — they are remembered.</p>}
      {(to || totalOverride !== "") && errors.length > 0 && <div class="warn" role="alert">{errors.map((e) => e.message).join(". ")}</div>}
      {/* No destination and no manual km yet: no result card at all — seven
       * rows of "—" are visual noise. The card appears once a destination
       * is picked, or as soon as a manual km is typed (the quote computes
       * from the typed km alone). With a destination picked but no computable
       * quote it shows "—" + the error instead. */}
      {(to || totalOverride !== "") && (<>
        <h2 class="section-head">Receipt</h2>
        <section class="result receipt" aria-live="polite" data-testid="quote-result" ref={(el) => { resultRef.current = el; }}>
          <div class="receipt-body">
            <div><span>Total km</span><b>{result ? `${result.totalKm} km${result.kmWasOverridden ? " (overridden)" : ""}` : "—"}</b></div>
            <div><span>Fuel needed</span><b>{result ? `${result.fuelLitresDisplay} L` : "—"}</b></div>
            <div><span>Fuel cost</span><b>{result ? fmtRs(result.fuelCost) : "—"}</b></div>
            <div><span>{anyEstimated ? "Toll (estimate)" : `Toll ${isReturn ? "(return ×2)" : "(one way)"}`}</span><b>{result ? (tollPlazas.length === 0 ? fmtRs(0) : tollFaresKnown ? fmtRs(result.toll) : "not verified") : "—"}</b></div>
            <div><span>{result?.manualAmount != null ? "Rent (agreed)" : "Rent"}</span><b>{result ? fmtRs(result.rent) : "—"}</b></div>
          </div>
          <div class="receipt-footer">
            <div class="bill"><span>{result?.manualAmount != null ? "Total bill (manual)" : "Total bill"}</span><b>{result ? <CountMoney n={result.totalBill} /> : "—"}</b></div>
            {result?.manualAmount != null && result.manualDiff !== null && (
              <div class="manual-diff" data-testid="manual-diff">
                <span>{result.manualDiff === 0
                  ? `Same as estimate${result.effectiveRatePerKm !== null ? ` · ≈ ${fmtRate(result.effectiveRatePerKm)}` : ""}`
                  : `${fmtRs(Math.abs(result.manualDiff))} ${result.manualDiff < 0 ? "less" : "more"} than estimate${result.effectiveRatePerKm !== null ? ` · ≈ ${fmtRate(result.effectiveRatePerKm)}` : ""}`}</span>
              </div>
            )}
            <div class="foot-div" aria-hidden="true" />
            <div class={result && result.saving < 0 ? "saving negative" : "saving"}><span>Your saving</span><b>{result ? <Money n={result.saving} /> : "—"}</b></div>
          </div>
        </section>
      </>)}
      {route && <p class="source-line" data-testid="route-source">{route.sourceLabel}{route.isOverride ? " (your override)" : ""}</p>}
      {!route && totalOverride !== "" && <p class="source-line" data-testid="route-source">Manual km — entered by you.</p>}
      <button type="button" class="primary" data-testid="save-trip" disabled={!result || !from || !to} onClick={saveTrip}>Save trip</button>
      {(!result || !from || !to) && <p class="hint">Pick a destination above to save</p>}
      {savedMsg && <Toast msg={savedMsg} clear={() => setSavedMsg("")} />}
      {result && miniBillVisible && !savedMsg && (
        <div class="mini-bill" data-testid="mini-bill" role="status">
          <span>Bill <b>{fmtRs(result.totalBill)}</b> · Saving <b>{fmtRs(result.saving)}</b></span>
          <button type="button" onClick={() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>View<Chevron /></button>
        </div>
      )}

      {tollSheetOpen && (
        <div class="sheet-backdrop" role="button" tabIndex={0} aria-label="Close toll breakdown" onClick={(e) => { if (e.target === e.currentTarget) closeTollSheet(); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " " || e.key === "Escape") { e.preventDefault(); closeTollSheet(); } }}>
          <div class="sheet" role="dialog" aria-label="Toll breakdown" data-testid="toll-sheet">
            <div class="sheet-handle" aria-hidden="true" />
            <h3>Toll — {to ? `${from?.name ?? ""} → ${to.name}` : "no destination yet"}</h3>
            {tollAsOf && <p class="hint">Toll rates as of {tollAsOf}{tollSource ? ` · ${tollSource}` : ""}</p>}
            {tollAsOf && daysSince(tollAsOf) !== null && (daysSince(tollAsOf) as number) > 90 && (
              <p class="warn" role="alert">Toll tariff is {daysSince(tollAsOf)} days old (more than 90 days) — fares may have changed. Check before quoting.</p>
            )}
            {!route && <p class="hint">Select a destination first.</p>}
            {tollPlazas.length === 0 && route && <p class="hint">No toll data for this route yet. Add the plazas you cross and their fares below.</p>}
            {tollPlazas.map((p, i) => (
              <div class="plaza" key={p.key}>
                <label class="field"><span>Plaza name</span>
                  <input type="text" value={p.name} placeholder="Unnamed toll plaza — tap to name it" onInput={(e) => setTollPlazas((prev) => prev.map((x, j) => j === i ? { ...x, name: (e.target as HTMLInputElement).value } : x))} />
                </label>
                <div>{p.verified ? <span class="badge-ok">Verified</span> : p.estimated ? <span class="badge-est">Estimate</span> : (parseInput(p.fareOut) !== null ? <span class="badge">Entered by you</span> : <span class="badge-warn">Fare not verified - enter</span>)}</div>
                <div class="grid2">
                  <NumField label="Fare out" value={p.fareOut} onChange={(v) => setTollPlazas((prev) => prev.map((x, j) => j === i ? { ...x, fareOut: v, estimated: false } : x))} suffix="Rs" />
                  <NumField label="Fare back" value={p.fareBack} onChange={(v) => setTollPlazas((prev) => prev.map((x, j) => j === i ? { ...x, fareBack: v, estimated: false } : x))} placeholder="same as out" suffix="Rs" />
                </div>
              </div>
            ))}
            {tollPlazas.length > 0 && (
              <div class="sheet-total" data-testid="toll-sheet-total">
                <div><span>Total (one way)</span><b>{tollFaresKnown ? `${fmtRs(tollOut)}${anyEstimated ? " (estimate)" : ""}` : "fare not verified"}</b></div>
                {isReturn && <div><span>Total (return)</span><b>{tollFaresKnown ? `${fmtRs(tollOut + tollBack)}${anyEstimated ? " (estimate)" : ""}` : "fare not verified"}</b></div>}
                {tollPlazas.some((p) => parseInput(p.fareOut) === null && parseInput(p.fareBack) === null) && (
                  <p class="hint">{tollPlazas.filter((p) => parseInput(p.fareOut) === null && parseInput(p.fareBack) === null).length} plaza(s) have no fare yet — not included in the total. Enter the fare above.</p>
                )}
              </div>
            )}
            <div class="plaza">
              <b>Add a plaza</b>
              <label class="field"><span>Plaza name</span>
                <input type="text" value={newPlazaName} placeholder="e.g. Sahiwal Toll Plaza" onInput={(e) => setNewPlazaName((e.target as HTMLInputElement).value)} />
              </label>
              <div class="grid2">
                <NumField label="Fare out" value={newPlazaOut} onChange={setNewPlazaOut} suffix="Rs" />
                <NumField label="Fare back" value={newPlazaBack} onChange={setNewPlazaBack} placeholder="same as out" suffix="Rs" />
              </div>
              <button type="button" onClick={() => {
                const name = newPlazaName.trim();
                if (!name) return;
                setTollPlazas((prev) => [...prev, { key: `new-${uid()}`, plazaId: null, name, fareOut: newPlazaOut, fareBack: newPlazaBack, verified: false, estimated: false }]);
                setNewPlazaName(""); setNewPlazaOut(""); setNewPlazaBack("");
              }}>Add plaza</button>
            </div>
            <button type="button" class="primary" data-testid="save-tolls" onClick={saveTollSheet}>Save tolls</button>
            <button type="button" onClick={closeTollSheet}>Close without saving</button>
          </div>
        </div>
      )}
    </main>
  );
}

// ---------------- Trips ----------------

function TripsScreen(props: { trips: TripRow[]; settings: SettingsRow | null; onChanged: () => void; setTab: (t: "quote" | "trips" | "expenses" | "settlements" | "summary" | "more") => void; loaded?: boolean }) {
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  // Manual trip entry (follow-up round 2026-11-23; detailing expanded
  // 2026-12-12 on the owner's report that the form lacked the Quote
  // screen's amounts): after the accounts are done, the owner records
  // the trip here — from, to, date, km, rate, and optionally the agreed
  // TOTAL bill (manual), toll and extra cost. Petrol + average prefill
  // from settings. Bill + saving are calculated with the SAME maths as
  // the Quote screen (calcQuoteV2) and previewed live before saving;
  // the saved record is shaped exactly like a Quote-saved trip.
  const [mFrom, setMFrom] = useState("Chichawatni");
  const [mTo, setMTo] = useState("");
  const [mDate, setMDate] = useState(todayISO());
  const [mKm, setMKm] = useState("");
  const [mRate, setMRate] = useState("");
  const [mManual, setMManual] = useState("");
  const [mToll, setMToll] = useState("");
  const [mExtra, setMExtra] = useState("");
  const [mPetrol, setMPetrol] = useState("");
  const [mAvg, setMAvg] = useState("");
  const [mMsg, setMMsg] = useState("");
  // The manual form folds shut (remembered on this phone) so the trip
  // list is one tap away; open by default, nothing inside it changed.
  const [formOpen, setFormOpen] = useState<boolean>(() => {
    try { const v = localStorage.getItem("carapp.trips.formOpen"); return v === null ? true : v === "1"; } catch { return true; }
  });
  const toggleForm = () => setFormOpen((o) => { const n = !o; try { localStorage.setItem("carapp.trips.formOpen", n ? "1" : "0"); } catch { /* ignore */ } return n; });
  const rateTouched = useRef(false);
  const petrolTouched = useRef(false);
  const avgTouched = useRef(false);
  // Settled/pending badges (2026-11-24): a trip is settled when it
  // appears in any settlement's tripIds. Photo counts come from the
  // local-only tripAttachments table. Reloaded whenever the trip list
  // changes (a settlement is made on another tab, so the badges refresh
  // on the next visit / refresh).
  // Quick settle (live 12 Dec 2026, source recovered 13 Dec): the
  // settlement each trip sits in, so a card can offer "Mark settled" or
  // (quick-settled only) "Undo — mark not settled"; drivers feed the
  // driver + % a one-tap settle splits with (lib/quickSettle.ts).
  const [settledBy, setSettledBy] = useState<Map<string, SettlementRow>>(new Map());
  const [drivers, setDrivers] = useState<DriverRow[]>([]);
  const [photoCounts, setPhotoCounts] = useState<Map<string, number>>(new Map());
  const [viewingPhoto, setViewingPhoto] = useState<{ src: string; blobUrl: string | null } | null>(null);
  const loadSettled = async () => {
    setSettledBy(settlementByTrip(await db.settlements.toArray()));
    setDrivers(await db.drivers.toArray());
  };
  useEffect(() => {
    (async () => {
      await loadSettled();
      const atts = await db.tripAttachments.toArray();
      const synced = await db.tripPhotoSync.toArray();
      // The same photo lives in both tables under one id — count distinct ids.
      const seen = new Set<string>();
      const m = new Map<string, number>();
      for (const a of [...atts, ...synced]) {
        if (seen.has(a.id)) continue;
        seen.add(a.id);
        m.set(a.tripId, (m.get(a.tripId) ?? 0) + 1);
      }
      setPhotoCounts(m);
    })();
  }, [props.trips]);
  const markSettled = async (t: TripRow) => {
    if (settledBy.has(t.id)) return;
    const mode = props.settings?.drivingMode ?? "driver";
    // Read fresh: a settlement made on another tab or phone since the
    // list loaded must not get a second, double-counting row.
    const all = await db.settlements.toArray();
    const out = buildQuickSettlement(t, mode, all, await db.drivers.toArray());
    if (out.kind === "already") { await loadSettled(); props.onChanged(); return; }
    if (out.kind === "no-driver") { setMsg("Driver hisab: name the driver once on the Settlement screen first — then Mark settled can split the saving."); return; }
    if (out.kind === "calc") { setMsg("Could not settle this trip — check it on the Settlement screen."); return; }
    // putSynced: the id is deterministic (qs-<tripId>), so settling again
    // after an undo clears that undo's tombstone instead of being
    // deleted by the next sync.
    await putSynced("settlements", out.row);
    setMsg(mode === "self"
      ? `Hisab ho gaya — settled. Saving ${fmtRs(out.row.net)} is now in Summary.`
      : `Hisab ho gaya — settled with ${out.driver.name} (${out.driver.pct}%). Owner keeps ${fmtRs(out.row.ownerShare)}, driver ${fmtRs(out.row.driverShare)} — now in Summary.`);
    await loadSettled();
    props.onChanged();
  };
  const markNotSettled = async (t: TripRow) => {
    const s = settledBy.get(t.id);
    if (!s || !s.quickSettle) return;
    // Deletes the quick settlement AND its edit history, each tombstoned
    // (the live build deleted the edits without tombstones, so they could
    // come back from the cloud), with the usual 15 s Undo.
    // The live build's toast ("Marked not settled again — its saving left
    // the Summary big number.") sat under the Undo snackbar in this
    // design, so the snackbar alone carries the message here.
    announceUndo(await deleteSettlementUndoable(s.id, `Marked not settled · ${t.toName}`));
    await loadSettled();
    props.onChanged();
  };
  // In-app viewer (2026-11-25): window.open() cannot open data: URLs in
  // Chrome, and synced photos arrive as base64 — so the photo opens
  // full-screen inside the app instead of a new tab, for local and
  // synced photos alike.
  const viewPhoto = async (tripId: string) => {
    const att = await db.tripAttachments.where("tripId").equals(tripId).first();
    if (att) {
      const url = URL.createObjectURL(att.data);
      setViewingPhoto({ src: url, blobUrl: url });
      return;
    }
    const synced = await db.tripPhotoSync.where("tripId").equals(tripId).first();
    if (synced) setViewingPhoto({ src: synced.dataUrl, blobUrl: null });
  };
  const closePhoto = () => {
    if (viewingPhoto?.blobUrl) URL.revokeObjectURL(viewingPhoto.blobUrl);
    setViewingPhoto(null);
  };
  // Prefill rate / petrol / average from the Quote screen's remembered
  // values once the settings arrive (they load async); never clobber a
  // typed value.
  useEffect(() => {
    if (!rateTouched.current && mRate === "" && props.settings?.ratePerKm != null) {
      setMRate(String(props.settings.ratePerKm));
    }
    if (!petrolTouched.current && mPetrol === "" && props.settings?.petrolPricePerLitre != null) {
      setMPetrol(String(props.settings.petrolPricePerLitre));
    }
    if (!avgTouched.current && mAvg === "" && props.settings?.avgKmpl != null) {
      setMAvg(String(props.settings.avgKmpl));
    }
  }, [props.settings]);
  // Live hisaab preview — the exact Quote maths (calcQuoteV2). The
  // typed km IS the total km for a manual trip (oneWayKm with
  // isReturn false), toll is the whole trip's toll.
  const mPreview = (() => {
    const km = parseInput(mKm);
    const rate = parseInput(mRate);
    const avg = parseInput(mAvg);
    const petrol = parseInput(mPetrol);
    const toll = parseInput(mToll);
    const extra = parseInput(mExtra);
    const manual = parseInput(mManual);
    if (km === null || km <= 0 || rate === null || rate <= 0 || avg === null || avg <= 0 || petrol === null || petrol <= 0) return null;
    if ((toll !== null && toll < 0) || (extra !== null && extra < 0) || (manual !== null && manual <= 0)) return null;
    const { result } = calcQuoteV2({
      oneWayKm: km, isReturn: false, totalKmOverride: null,
      avgKmpl: avg, petrolPricePerLitre: petrol, ratePerKm: rate,
      tollOut: toll ?? 0, tollBack: 0, tollIncluded: true,
      extraCost: extra ?? 0, manualAmount: manual,
    });
    return result;
  })();
  const saveManualTrip = async () => {
    const to = mTo.trim();
    const km = parseInput(mKm);
    const rate = parseInput(mRate);
    const avg = parseInput(mAvg);
    const petrol = parseInput(mPetrol);
    const toll = parseInput(mToll);
    const extra = parseInput(mExtra);
    const manual = parseInput(mManual);
    if (!to) { setMMsg("Enter where the trip went to."); return; }
    if (km === null || km <= 0) { setMMsg("Enter the total km (more than 0)."); return; }
    if (rate === null || rate <= 0) { setMMsg("Enter the rate per km (more than 0)."); return; }
    if (avg === null || avg <= 0 || petrol === null || petrol <= 0) { setMMsg("Average km/L or petrol price is not set yet — enter them in this form (or once on the Quote screen)."); return; }
    if (toll !== null && toll < 0) { setMMsg("Toll cannot be negative."); return; }
    if (extra !== null && extra < 0) { setMMsg("Extra cost cannot be negative."); return; }
    if (manual !== null && manual <= 0) { setMMsg("Total bill (manual) must be more than 0 — or leave it empty for the estimate."); return; }
    // Same wild-value guards as the Quote screen (2026-12-12): a typed
    // value far outside reality is an accident (appended digit) and
    // must not be baked into a saved trip record.
    if (petrol < 100 || petrol > 700) { setMMsg(`Petrol Rs ${petrol}/L looks wrong — check it before saving.`); return; }
    if (rate < 5 || rate > 200) { setMMsg(`Rate Rs ${rate}/km looks wrong — check it before saving.`); return; }
    if (avg < 3 || avg > 40) { setMMsg(`Average ${avg} km/L looks wrong — check it before saving.`); return; }
    const { result, errors } = calcQuoteV2({
      oneWayKm: km, isReturn: false, totalKmOverride: null,
      avgKmpl: avg, petrolPricePerLitre: petrol, ratePerKm: rate,
      tollOut: toll ?? 0, tollBack: 0, tollIncluded: true,
      extraCost: extra ?? 0, manualAmount: manual,
    });
    if (!result) { setMMsg(errors[0]?.message ?? "Could not calculate this trip."); return; }
    const from = mFrom.trim() || "Chichawatni";
    const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "place";
    const row: TripRow = {
      id: uid(), date: mDate, carId: "", carName: "",
      fromId: `manual-${slug(from)}`, fromName: from, toId: `manual-${slug(to)}`, toName: to,
      oneWayKm: km, isReturn: false, totalKm: result.totalKm, kmOverridden: true,
      routeSource: "Manual entry",
      avgKmpl: avg, petrolPricePerLitre: petrol,
      ratePerKm: rate, flatRent: null,
      toll: result.toll, other: result.extraCost, billTollToCustomer: true,
      fuelLitres: result.fuelLitres, fuelCost: result.fuelCost, customerRent: result.rent,
      totalQuote: result.totalBill, estimatedSaving: result.saving,
      note: "", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      tollPlazas: [], tollIncluded: true, extraCost: result.extraCost,
      // Manual total bill: totalQuote/customerRent/estimatedSaving are
      // already the agreed numbers, exactly like a Quote-saved trip.
      ...(result.manualAmount !== null ? { manualAmount: result.manualAmount } : {}),
    };
    await db.trips.add(row);
    setMMsg(`Trip saved: ${from} → ${to}, ${fmtRs(result.totalBill)}.`);
    setMTo(""); setMKm(""); setMManual(""); setMToll(""); setMExtra(""); props.onChanged();
  };
  const filtered = props.trips.filter((t) => !q || `${t.fromName} ${t.toName} ${t.date}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <main>
      <div class="screen-head">
        <h2>Trips</h2>
        {props.trips.length > 0 && <span class="count-pill">{props.trips.length}</span>}
        <button type="button" class="outline-btn" disabled={props.trips.length === 0} onClick={async () => { await exportCsv("trips"); setMsg("Trips CSV downloaded."); }}>Export trips CSV</button>
      </div>
      <div class="search-sticky">
        <div class="search-pill">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <input type="text" placeholder="Search trips…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} aria-label="Search trips" />
          {q && <button type="button" class="search-clear" aria-label="Clear search" onClick={() => setQ("")}>×</button>}
        </div>
      </div>
      <div class="form-sheet" data-testid="manual-trip-form">
        <button type="button" class="route-toggle form-toggle" data-testid="manual-trip-toggle" aria-expanded={formOpen} onClick={toggleForm}>
          <span class="form-toggle-ic" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg></span>
          <span>Add a trip manually</span>
          <span class="chev" aria-hidden="true"><Chevron open={formOpen} /></span>
        </button>
        {formOpen && (<>
        <InfoTip label="When to use this"><p class="hint">After the accounts are done — no notepad needed. Same detailing and maths as the Quote screen: type the agreed total bill and the rest sets itself.</p></InfoTip>
        <div class="grid2">
          <label class="field"><span>From</span><input type="text" data-testid="manual-trip-from" value={mFrom} onInput={(e) => setMFrom((e.target as HTMLInputElement).value)} /></label>
          <label class="field"><span>To</span><input type="text" data-testid="manual-trip-to" value={mTo} onInput={(e) => setMTo((e.target as HTMLInputElement).value)} placeholder="Where did it go?" /></label>
        </div>
        <div class="grid2">
          <label class="field"><span>Date</span><input type="date" data-testid="manual-trip-date" value={mDate} onInput={(e) => setMDate((e.target as HTMLInputElement).value)} /></label>
          <label class="field"><span>Total km</span><input type="text" inputMode="decimal" autocomplete="off" data-testid="manual-trip-km" value={mKm} onFocus={(e) => e.currentTarget.select()} onInput={(e) => setMKm((e.target as HTMLInputElement).value)} placeholder="e.g. 482" /></label>
        </div>
        <label class="field"><span>Total bill (manual) — agreed amount</span>
          <span class="booking-input">
            <span class="booking-prefix" aria-hidden="true">Rs</span>
            <input type="text" inputMode="decimal" autocomplete="off" data-testid="manual-trip-manual" aria-label="Total bill (manual) — agreed amount" value={mManual} onFocus={(e) => e.currentTarget.select()} onInput={(e) => setMManual((e.target as HTMLInputElement).value)} placeholder="optional — whole bill" />
            {mManual !== "" && (
              <button type="button" class="booking-clear" data-testid="manual-trip-manual-clear" aria-label="Clear manual total bill" onClick={() => setMManual("")}>✕</button>
            )}
          </span>
        </label>
        <div class="grid2">
          <label class="field"><span>Rate per km (Rs) — decided at the car stand</span><input type="text" inputMode="decimal" autocomplete="off" data-testid="manual-trip-rate" value={mRate} onFocus={(e) => e.currentTarget.select()} onInput={(e) => { rateTouched.current = true; setMRate((e.target as HTMLInputElement).value); }} /></label>
          <label class="field"><span>Toll (Rs, optional)</span><input type="text" inputMode="decimal" autocomplete="off" data-testid="manual-trip-toll" value={mToll} onFocus={(e) => e.currentTarget.select()} onInput={(e) => setMToll((e.target as HTMLInputElement).value)} placeholder="0" /></label>
        </div>
        <div class="grid2">
          <label class="field"><span>Petrol price (Rs/L)</span><input type="text" inputMode="decimal" autocomplete="off" data-testid="manual-trip-petrol" value={mPetrol} onFocus={(e) => e.currentTarget.select()} onInput={(e) => { petrolTouched.current = true; setMPetrol((e.target as HTMLInputElement).value); }} /></label>
          <label class="field"><span>Average (km/L)</span><input type="text" inputMode="decimal" autocomplete="off" data-testid="manual-trip-avg" value={mAvg} onFocus={(e) => e.currentTarget.select()} onInput={(e) => { avgTouched.current = true; setMAvg((e.target as HTMLInputElement).value); }} /></label>
        </div>
        <label class="field"><span>Extra cost (Rs, optional)</span><input type="text" inputMode="decimal" autocomplete="off" data-testid="manual-trip-extra" value={mExtra} onFocus={(e) => e.currentTarget.select()} onInput={(e) => setMExtra((e.target as HTMLInputElement).value)} placeholder="0 — lowers saving, not the bill" /></label>
        {mPreview ? (
          <div class="manual-preview" data-testid="manual-trip-preview" aria-live="polite">
            <div><span>{mPreview.manualAmount != null ? "Rent (agreed)" : "Rent"}</span><b>{fmtRs(mPreview.rent)}</b></div>
            <div><span>Fuel</span><b>{mPreview.fuelLitresDisplay} L · {fmtRs(mPreview.fuelCost)}</b></div>
            <div><span>Toll</span><b>{fmtRs(mPreview.toll)}</b></div>
            {mPreview.extraCost > 0 && <div><span>Extra cost</span><b>{fmtRs(mPreview.extraCost)}</b></div>}
            <div class="manual-preview-bill"><span>{mPreview.manualAmount != null ? "Total bill (manual)" : "Total bill"}</span><b>{fmtRs(mPreview.totalBill)}</b></div>
            {mPreview.manualAmount != null && mPreview.manualDiff !== null && (
              <div class="manual-preview-diff" data-testid="manual-trip-diff">
                <span>{mPreview.manualDiff === 0
                  ? `Same as estimate${mPreview.effectiveRatePerKm !== null ? ` · ≈ ${fmtRate(mPreview.effectiveRatePerKm)}` : ""}`
                  : `${fmtRs(Math.abs(mPreview.manualDiff))} ${mPreview.manualDiff < 0 ? "less" : "more"} than estimate${mPreview.effectiveRatePerKm !== null ? ` · ≈ ${fmtRate(mPreview.effectiveRatePerKm)}` : ""}`}</span>
              </div>
            )}
            <div class={mPreview.saving < 0 ? "manual-preview-saving negative" : "manual-preview-saving"}><span>Your saving</span><b>{fmtRs(mPreview.saving)}</b></div>
          </div>
        ) : (
          <p class="hint">Fill total km, rate, petrol and average to see the hisaab here before saving.</p>
        )}
        <button type="button" class="primary" data-testid="manual-trip-save" onClick={saveManualTrip}>Save trip</button>
        {mMsg && <p class="hint">{mMsg}</p>}
        </>)}
      </div>
      {msg && <Toast msg={msg} clear={() => setMsg("")} />}
      {props.loaded === false && props.trips.length === 0 && (
        <div data-testid="trips-skeleton" aria-hidden="true">{[0, 1, 2].map((i) => <div class="skeleton-card" key={i}><span class="sk-line w60" /><span class="sk-line w90" /><span class="sk-line w40" /></div>)}</div>
      )}
      {props.loaded !== false && props.trips.length === 0 && (
        <div class="empty">
          <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-5.5-7-11a7 7 0 1 1 14 0c0 5.5-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>
          <b>No trips yet</b>
          <p>Save your first trip from the Quote screen — pick a destination, check the bill, tap Save trip.</p>
          <button type="button" class="primary" data-testid="empty-trips-cta" onClick={() => props.setTab("quote")}>Add a trip</button>
        </div>
      )}
      {props.trips.length > 0 && filtered.length === 0 && <p>No trips match your search.</p>}
      {filtered.map((t) => (
        <article class="card trip-card" key={t.id}>
          <div class="trip-row1"><span class="trip-route">{t.fromName} → {t.toName}</span><b class="trip-bill"><Money n={t.totalQuote} /></b></div>
          <div class="trip-row2"><span>{t.date} · {t.totalKm} km ({t.isReturn ? "return" : "one-way"}) · {t.totalKm > 0 ? fmtRate(t.totalQuote / t.totalKm) : "—"}</span><span class={t.estimatedSaving < 0 ? "saving-pill negative" : "saving-pill"}>Saving {fmtRs(t.estimatedSaving)}</span></div>
          <small>Rent {fmtRs(t.customerRent)} · Fuel {fmtRs(t.fuelCost)} · Toll {fmtRs(t.toll)}</small>
          <small>{t.routeSource}{t.kmOverridden ? " · km overridden" : ""}{t.tollIncluded === false ? " · toll excluded" : ""}{t.extraCost ? ` · Extra cost ${fmtRs(t.extraCost)}` : ""}</small>
          <div class="row trip-foot">
            {settledBy.has(t.id) ? <span class="badge-ok">Settled</span> : <span class="badge">Not settled</span>}
            {t.manualAmount != null && <span class="badge-manual" data-testid="trip-manual-tag">manual</span>}
            {(photoCounts.get(t.id) ?? 0) > 0 && <button type="button" class="mini" onClick={() => viewPhoto(t.id)}>Photo ({photoCounts.get(t.id)})</button>}
            <span class="spacer" />
            <button type="button" class="mini danger trip-delete" data-testid="delete-trip" onClick={async () => {
              // 2026-12-13: no browser popup — delete at once, with a 15 s
              // Undo snackbar that puts the trip, its photos and their
              // synced copies back (lib/deletes.ts).
              announceUndo(await deleteTrip(t.id, `Trip deleted · ${t.toName}`));
              props.onChanged();
            }}>Delete</button>
          </div>
          {!settledBy.has(t.id) && (
            <button type="button" class="settle-btn" data-testid="trip-mark-settled" onClick={() => markSettled(t)}>
              Mark settled — hisab ho gaya
              <small>{(props.settings?.drivingMode ?? "driver") === "self" ? `Saving ${fmtRs(t.estimatedSaving)} joins Summary` : `Saving ${fmtRs(t.estimatedSaving)} splits with the driver, owner share joins Summary`}</small>
            </button>
          )}
          {settledBy.get(t.id)?.quickSettle && (
            <button type="button" class="mini settle-undo" data-testid="trip-mark-unsettled" onClick={() => markNotSettled(t)}>Undo — mark not settled</button>
          )}
          {settledBy.has(t.id) && !settledBy.get(t.id)?.quickSettle && (
            <small>Settled in a settlement — to undo, delete that settlement in Settlement → History.</small>
          )}
        </article>
      ))}
      {viewingPhoto && (
        <div class="photo-viewer" data-testid="photo-viewer" role="dialog" aria-label="Trip photo">
          <img src={viewingPhoto.src} alt="Trip photo" />
          <button type="button" class="mini" data-testid="photo-viewer-close" onClick={closePhoto}>Close</button>
        </div>
      )}
    </main>
  );
}

// ---------------- Expenses ----------------

/** Expense categories as a chip grid (replaces the old <select>).
 *  Icons are inline SVG, stroke currentColor; CSS sizes them (15px in
 *  chips, 18px in list rows). The grid stays 3 columns: at the app's
 *  phone widths (320–393px) a 4th column would squeeze "Maintenance"
 *  / "Insurance" mid-word — 8 chips read as 3 rows instead.
 *  Order: vehicle costs first (petrol sits with oil, its neighbour),
 *  then food (the daily stand meal), then Other. */
const CATEGORIES: { value: ExpenseRow["category"]; label: string; icon: preact.JSX.Element }[] = [
  { value: "maintenance", label: "Maintenance", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5 5l2.1 2.1M16.9 16.9L19 19M19 5l-2.1 2.1M7.1 16.9L5 19" /></svg> },
  { value: "repair", label: "Repair", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4l6 6M12.5 5.5L18 11" /><path d="M10.5 9.5L4 16l2 2 6.5-6.5" /></svg> },
  { value: "oil", label: "Oil", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" /></svg> },
  { value: "petrol", label: "Petrol", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16" /><path d="M3 21h12" /><path d="M15 9h2.5a1.5 1.5 0 0 1 1.5 1.5V15" /><path d="M8 7.5h4M8 11h4" /></svg> },
  { value: "tyre", label: "Tyre", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.5" /></svg> },
  { value: "insurance", label: "Insurance", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z" /></svg> },
  { value: "food", label: "Food", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16l-1.4 5.2a2 2 0 0 1-2 1.3H7.4a2 2 0 0 1-2-1.3L4 12z" /><path d="M9 8.5c.9-.9.9-1.8 0-2.7M13.5 8.5c.9-.9.9-1.8 0-2.7" /></svg> },
  { value: "other", label: "Other", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" /></svg> },
];
function categoryIcon(cat: ExpenseRow["category"]) {
  const found = CATEGORIES.find((c) => c.value === cat);
  return found ? found.icon : CATEGORIES.find((c) => c.value === "other")!.icon;
}

function ExpensesScreen(props: { expenses: ExpenseRow[]; cars: CarRow[]; settings: SettingsRow | null; onChanged: () => void }) {
  const [date, setDate] = useState(todayISO());
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<ExpenseRow["category"]>("maintenance");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  // Edit (2026-11-23, owner's request): like Settlement Edit — an Edit
  // button per row loads that expense into the form; Save becomes "Save
  // changes"; Cancel restores a blank form. db.expenses.update only
  // touches the four form fields, so allowable + the Summary tick
  // (countInSummary) survive an edit untouched.
  const [editingId, setEditingId] = useState<string | null>(null);
  const total = props.expenses.reduce((s, x) => s + x.amount, 0);

  const startEdit = (x: ExpenseRow) => {
    setEditingId(x.id);
    setAmount(String(x.amount)); setCategory(x.category); setDate(x.date); setNote(x.note);
    setMsg("");
  };
  const cancelEdit = () => {
    setEditingId(null);
    setAmount(""); setNote(""); setDate(todayISO()); setCategory("maintenance"); setMsg("");
  };
  const save = async () => {
    const a = parseInput(amount);
    if (a === null || a <= 0) { setMsg("Enter an amount above 0."); return; }
    if (editingId) {
      await db.expenses.update(editingId, { amount: roundPKR(a), category, date, note, updatedAt: new Date().toISOString() });
      setMsg("Expense updated.");
      setEditingId(null);
    } else {
      // Every expense is allowable — no checkbox. Petrol fills are the
      // one fuel exception: they ARE entered here, and a settlement
      // counts them as Fuel (never as Other). Toll is never entered
      // here — it lives on the trip.
      // One car only: carId/carName are stored only because the schema
      // requires them; no car name is ever shown.
      const car = props.cars[0] ?? null;
      await db.expenses.add({ id: uid(), date, carId: car?.id ?? "", carName: car?.name ?? "", category, amount: roundPKR(a), allowable: true, note, createdAt: new Date().toISOString() });
      setMsg("Expense saved.");
    }
    setAmount(""); setNote(""); setDate(todayISO()); setCategory("maintenance");
    props.onChanged();
  };
  return (
    <main>
      <h2>{editingId ? "Edit expense" : "Add car expense"}</h2>
      <div class="quick-add">
        <label class="field"><span>Amount</span>
          <span class="amount-well"><span class="affix amount-prefix" aria-hidden="true">Rs</span>
            <input data-testid="expense-amount" type="text" inputMode="numeric" autocomplete="off" value={amount} placeholder="0" onInput={(e) => setAmount((e.target as HTMLInputElement).value)} />
          </span>
        </label>
        <div class="chip-grid" role="group" aria-label="Category">
          {CATEGORIES.map((c) => (
            <button type="button" key={c.value} data-testid={`expense-category-${c.value}`} class={category === c.value ? "chip active" : "chip"} aria-pressed={category === c.value} onClick={() => setCategory(c.value)}>{c.icon}<span>{c.label}</span></button>
          ))}
        </div>
        <div class="grid2">
          <label class="field"><span>Date</span>
            <input type="date" value={date} onChange={(e) => setDate((e.target as HTMLInputElement).value)} />
          </label>
          <label class="field"><span>Note</span><input type="text" data-testid="expense-note" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></label>
        </div>
        <button type="button" class="primary" data-testid="save-expense" onClick={save}>{editingId ? "Save changes" : "Save expense"}</button>
        {editingId && <button type="button" data-testid="cancel-edit-expense" onClick={cancelEdit}>Cancel edit</button>}
      </div>
      {msg && <Toast msg={msg} clear={() => setMsg("")} />}
      <div class="screen-head list-head">
        <h3>All expenses</h3>
        {props.expenses.length > 0 && <span class="count-pill">{props.expenses.length}</span>}
        <button type="button" class="outline-btn" onClick={async () => { await exportCsv("expenses"); }}>Export expenses CSV</button>
      </div>
      <p class="stat-line">Total (all expenses): <b><CountMoney n={total} /></b></p>
      <InfoTip label="Petrol and toll"><p class="hint">Petrol fills go here — a settlement counts them as Fuel, not Other. Toll still lives on the trip.</p></InfoTip>
      {props.expenses.length === 0 && (
        <div class="empty">
          <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18M16 15h2" /></svg>
          <p class="hint">No expenses yet.</p>
        </div>
      )}
      {props.expenses.length > 0 && (
        <div class="expense-sheet">
          {props.expenses.map((x) => {
            // Petrol row: how many litres the amount bought, from the
            // current petrol price (Drivvo's derive-the-third-value:
            // amount ÷ price). Display-only, prefixed ≈ — the stored
            // row is just the rupees, as with every category.
            const price = props.settings?.petrolPricePerLitre;
            const litres = x.category === "petrol" && price && price > 0 ? round2(x.amount / price) : null;
            return (
            <article class="expense-row" key={x.id}>
              <span class="expense-icon" aria-hidden="true">{categoryIcon(x.category)}</span>
              <span class="expense-main"><b>{x.category}</b><span>{x.note || "—"}</span><small>{x.date}{litres !== null ? ` · ≈ ${litres} L` : ""}</small></span>
              <b class="expense-amount">{fmtRs(x.amount)}</b>
              <button type="button" class="icon-btn" data-testid="edit-expense" aria-label="Edit expense" onClick={() => startEdit(x)}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" /></svg></button>
              <button type="button" class="icon-btn" data-testid="delete-expense" aria-label="Delete expense" onClick={async () => { if (editingId === x.id) cancelEdit(); announceUndo(await deleteExpense(x.id)); props.onChanged(); }}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6.5 7l1 13h9l1-13" /></svg></button>
            </article>
            );
          })}
        </div>
      )}
    </main>
  );
}

// ---------------- Settlements ----------------

function SettlementsScreen(props: { trips: TripRow[]; expenses: ExpenseRow[]; settings: SettingsRow | null; carGivenOn: string; onChanged: () => void }) {
  // Driving mode (2026-12-03): "driver" = the car is with a driver and
  // the saving is split; "self" = the owner drives it himself. The
  // setting lives in the synced settings row, so it follows him to the
  // other device. Missing = "driver" (every row before this field).
  const mode = props.settings?.drivingMode ?? "driver";
  // Minimise (2026-12-03): the settlement form collapses to a one-line
  // summary (the toggle button IS the summary — period, total, saving,
  // driver/owner — so the collapsed state still says what it holds).
  // Khud mode defaults collapsed (no driver fields to fill); driver
  // mode defaults expanded. Local useState only — never persisted.
  const [formCollapsed, setFormCollapsed] = useState(false);
  useEffect(() => { setFormCollapsed(mode === "self"); }, [mode]);
  const [start, setStart] = useState(() => cycleWeekRange(props.carGivenOn).start);
  // The period ends TODAY, not at the week's end: you settle the trips that
  // happened. (2026-11-23: the week's end (27 Nov) fell in the NEXT cycle
  // month, so a settlement saved today vanished from Summary "This month".)
  const [end, setEnd] = useState(() => todayISO());
  const [driverName, setDriverName] = useState("");
  const [driverSelect, setDriverSelect] = useState("");
  const [drivers, setDrivers] = useState<DriverRow[]>([]);
  // % starts at 30 (the usual share) so the result shows as soon as a
  // saving is known; picking a saved driver loads their own %.
  const [pct, setPct] = useState("30");
  const [saved, setSaved] = useState<any[]>([]);
  const [edits, setEdits] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [preset, setPreset] = useState("week");
  // Manual hisaab fields (owner's bookkeeping, 2026-11-11): the owner types
  // the deal total and/or the saving himself; the split auto-calculates
  // live as he types.
  const [totalText, setTotalText] = useState("");
  const [fuelText, setFuelText] = useState("");
  const [otherText, setOtherText] = useState("");
  const [savingText, setSavingText] = useState("");
  // savingAuto: the saving field currently shows the app-computed value
  // (total − expenses), not a number the owner typed. Clearing the field
  // resumes auto-fill; typing in it switches to manual.
  const savingAuto = useRef(true);
  // manualDirty: once the owner edits any money field, period changes must
  // never clobber what he typed (same dirty-flag pattern as QuoteScreen).
  const manualDirty = useRef(false);

  // Editing a saved settlement (2026-11-11): Edit loads the row back into
  // the form; Save changes updates it in place and logs the change in
  // settlementEdits (the audit trail), instead of adding a second row.
  // Delete removes the row only — its trips/expenses are never deleted,
  // they become unsettled again and can be settled again.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const preEdit = useRef<{ start: string; end: string; driverName: string; driverSelect: string; pct: string; totalText: string; fuelText: string; otherText: string; savingText: string; savingAuto: boolean; manualDirty: boolean; preset: string } | null>(null);

  const loadSaved = () => { db.settlements.orderBy("createdAt").reverse().toArray().then(setSaved); db.settlementEdits.orderBy("at").toArray().then(setEdits); };
  useEffect(() => {
    loadSaved();
    db.drivers.toArray().then(setDrivers);
  }, [props.trips]);

  const setRange = (p: string) => {
    setPreset(p);
    const now = new Date();
    // Follow-up round 2026-11-23: week/month run from the car-given day,
    // not the calendar Mon–Sun / 1st.
    if (p === "week") { const w = cycleWeekRange(props.carGivenOn, now); setStart(w.start); setEnd(w.end); }
    if (p === "month") { const m = cycleMonthRange(props.carGivenOn, now); setStart(m.start); setEnd(m.end); }
  };

  const inRange = props.trips.filter((t) => t.date >= start && t.date <= end);
  const exInRange = props.expenses.filter((x) => x.date >= start && x.date <= end);
  const settledTripIds = new Set(saved.flatMap((s) => s.tripIds));
  const settledExpIds = new Set(saved.flatMap((s) => s.expenseIds));
  const freshTrips = inRange.filter((t) => !settledTripIds.has(t.id));
  const freshExp = exInRange.filter((x) => !settledExpIds.has(x.id));
  const dupeCheck = findDoubleCountedIds(saved.map((s) => ({ tripIds: s.tripIds, expenseIds: s.expenseIds })));

  // Prefill from the period's unsettled trips/expenses (income = cash
  // actually collected = total bill; fuel = actual petrol fills when
  // any were logged, else the trip fuel estimate; other = trip toll +
  // allowable car expenses EXCEPT petrol — a fill is fuel, never
  // Other). Runs on period change and when the trip list arrives /
  // changes — never after the owner edited a money field.
  // settlementPrefill (calc.ts) is the pure version of this, so the
  // rule is unit-tested there; the sums below are its outputs.
  const prefill = settlementPrefill(freshTrips, freshExp);
  const tripIncome = prefill.income;
  const tripFuel = prefill.fuel;
  const tripOther = prefill.other;
  const petrolFuel = prefill.petrolFuel;
  useEffect(() => {
    if (manualDirty.current) return;
    setTotalText(tripIncome > 0 ? String(tripIncome) : "");
    setFuelText(tripFuel > 0 ? String(tripFuel) : "");
    setOtherText(tripOther > 0 ? String(tripOther) : "");
    // Saving is derived by the effect below (it runs when these change).
    // Deps are the SUMS, not the trip counts: the saved-settlements list
    // loads async, so a trip can flip fresh -> settled without any count
    // changing (H7 regression: prefill ran on the stale sums and the stale
    // 5,668 stuck). Sums change exactly when the prefill source changes.
  }, [start, end, tripIncome, tripFuel, tripOther]);

  // Saving auto-fill: while the owner has not typed a saving himself, the
  // field shows total − expenses (or blank when there is no total). Runs
  // whenever the money fields change; never touches a typed saving.
  const totalNum = parseInput(totalText);
  const fuelNum = parseInput(fuelText);
  const otherNum = parseInput(otherText);
  const expensesNum = (fuelNum ?? 0) + (otherNum ?? 0);
  const computedSaving = totalNum !== null ? roundPKR(totalNum - expensesNum) : null;
  useEffect(() => {
    if (!savingAuto.current) return;
    setSavingText(computedSaving !== null ? String(computedSaving) : "");
  }, [totalText, fuelText, otherText]);

  const pctNum = parseInput(pct);
  // Typed saving wins; when the field is auto-filled (or empty) the calc
  // uses the computed total − expenses. Result appears as soon as a saving
  // and a % are known — live, on every keystroke.
  const typedSaving = savingAuto.current ? null : parseInput(savingText);
  // Which "mode" this form is in: the mode switch, EXCEPT when editing
  // a saved settlement — then the row decides, so editing a Hamza
  // settlement in Khud mode still shows its driver fields (and editing
  // a "Khud" row in driver mode hides them). The mode never rewrites a
  // saved row's driver.
  const editing = saved.find((s) => s.id === editingId) ?? null;
  const formMode = editing ? (editing.driverName === "Khud" ? "self" : "driver") : mode;
  // Effective driver for this save: "Khud" at 0% in self mode (the same
  // calcManualSettlement with pct 0 — driverShare 0, ownerShare the full
  // saving; no second formula), the typed name/% in driver mode.
  // "Khud" is never added to the drivers table.
  const effName = formMode === "self" ? "Khud" : driverName.trim();
  const effPct = formMode === "self" ? 0 : pctNum;
  const calc = effPct !== null ? calcManualSettlement({ total: totalNum, fuel: fuelNum, other: otherNum, saving: typedSaving, driverPct: effPct }) : null;
  const overlap = saved.filter((s) => s.id !== editingId && s.driverName === effName && effName && !(end < s.startDate || start > s.endDate));

  const onMoneyChange = (which: "total" | "fuel" | "other", v: string) => {
    manualDirty.current = true;
    if (which === "total") setTotalText(v);
    if (which === "fuel") setFuelText(v);
    if (which === "other") setOtherText(v);
  };
  const onSavingChange = (v: string) => {
    setSavingText(v);
    // Clearing the field resumes auto-fill from total − expenses.
    savingAuto.current = v.trim() === "";
    if (v.trim() !== "") manualDirty.current = true;
  };

  const onDriverNameInput = (v: string) => {
    setDriverName(v);
    setDriverSelect("");
    const match = drivers.find((d) => d.name.toLowerCase() === v.trim().toLowerCase());
    if (match) setPct(String(match.defaultPct));
    else if (pct === "") setPct("30");
  };

  const saveSettlement = async () => {
    if (!calc || effPct === null || !effName) { setMsg(formMode === "self" ? "Enter the total deal or the saving first." : "Enter a driver name and a driver % first."); return; }
    const name = effName;
    // Driver mode only: remember the driver + their % for next time.
    // Self mode saves as "Khud" at 0% and never touches the drivers table.
    if (formMode === "driver") {
      const existing = drivers.find((d) => d.name.toLowerCase() === name.toLowerCase());
      if (existing) await db.drivers.update(existing.id, { defaultPct: effPct });
      else await db.drivers.add({ id: uid(), name, defaultPct: effPct, createdAt: new Date().toISOString() });
    }
    // Legacy income field: the typed total, or the saving + expenses when
    // only the saving was given (implied total, arithmetic from his own
    // numbers — never invented). The explicit manual fields live on the
    // row + snapshot so History renders exactly what he typed.
    const income = totalNum ?? (calc.saving + calc.expenses);
    const fields = {
      startDate: start, endDate: end,
      driverName: name, driverPct: effPct,
      income, tripFuel: fuelNum ?? 0, tripToll: 0, carExpensesAllowable: otherNum ?? 0,
      allowableExpenses: calc.expenses, net: calc.saving,
      driverShare: calc.driverShare, ownerShare: calc.ownerShare,
      totalDeal: totalNum, savingTyped: calc.savingTyped,
      // Sync fix 2026-11-24: every save (new or edit) stamps the row, so
      // the other device can tell a real edit from a stale copy.
      updatedAt: new Date().toISOString(),
      snapshot: { income, tripFuel: fuelNum ?? 0, tripToll: 0, carExpensesAllowable: otherNum ?? 0, driverPct: effPct, totalDeal: totalNum, fuelExpense: fuelNum, otherExpense: otherNum, savingTyped: calc.savingTyped, saving: calc.saving },
      sourceChangedSinceSaved: false,
    };
    if (editingId) {
      // Edit: update the row in place (same id, same trips) and log the
      // change — never a second row for the same settlement.
      const old = saved.find((s) => s.id === editingId);
      const bits: string[] = [];
      if (old) {
        if (old.net !== calc.saving) bits.push(`Saving ${fmtRs(old.net)} → ${fmtRs(calc.saving)}`);
        if (old.driverPct !== effPct) bits.push(`Driver ${old.driverPct}% → ${effPct}%`);
        if (old.driverShare !== calc.driverShare) bits.push(`Driver ${fmtRs(old.driverShare)} → ${fmtRs(calc.driverShare)}`);
        if (old.ownerShare !== calc.ownerShare) bits.push(`Owner ${fmtRs(old.ownerShare)} → ${fmtRs(calc.ownerShare)}`);
        if (old.startDate !== start || old.endDate !== end) bits.push(`Period ${old.startDate}–${old.endDate} → ${start}–${end}`);
        if (old.driverName !== name) bits.push(`Driver ${old.driverName} → ${name}`);
      }
      await db.settlements.update(editingId, fields as any);
      await db.settlementEdits.add({ id: uid(), settlementId: editingId, at: new Date().toISOString(), change: bits.length > 0 ? bits.join("; ") : "Edited (no number changed)" } as any);
      setEditingId(null);
      setMsg("Settlement updated.");
      loadSaved();
      props.onChanged();
      return;
    }
    const prev = saved[0];
    const row = {
      id: uid(), createdAt: new Date().toISOString(), carId: null,
      ...fields,
      tripIds: freshTrips.map((t) => t.id), expenseIds: freshExp.map((x) => x.id),
    };
    await db.settlements.add(row as any);
    setMsg(prev ? `Settlement saved. Previous settlement saving was ${fmtRs(prev.net)} — change ${fmtRs(calc.saving - prev.net)}.` : "Settlement saved.");
    loadSaved();
    props.onChanged();
  };

  const numText = (v: any) => (v === null || v === undefined || v === "" ? "" : String(v));

  const startEdit = (s: any) => {
    preEdit.current = { start, end, driverName, driverSelect, pct, totalText, fuelText, otherText, savingText, savingAuto: savingAuto.current, manualDirty: manualDirty.current, preset };
    setDriverName(s.driverName);
    const match = drivers.find((d) => d.name.toLowerCase() === String(s.driverName).toLowerCase());
    setDriverSelect(match ? match.id : "");
    setStart(s.startDate);
    setEnd(s.endDate);
    setPreset("custom");
    setTotalText(numText(s.totalDeal ?? s.income));
    setFuelText(numText(s.snapshot?.fuelExpense ?? s.tripFuel));
    setOtherText(numText(s.snapshot?.otherExpense ?? s.carExpensesAllowable));
    setSavingText(String(s.net));
    savingAuto.current = false;
    setPct(String(s.driverPct));
    manualDirty.current = true;
    setConfirmDeleteId(null);
    setEditingId(s.id);
    setMsg("");
    setFormCollapsed(false); // an edit always shows the form
    window.scrollTo(0, 0);
  };

  const cancelEdit = () => {
    const p = preEdit.current;
    if (p) {
      setStart(p.start); setEnd(p.end); setDriverName(p.driverName); setDriverSelect(p.driverSelect);
      setPct(p.pct); setTotalText(p.totalText); setFuelText(p.fuelText); setOtherText(p.otherText);
      setSavingText(p.savingText); savingAuto.current = p.savingAuto; manualDirty.current = p.manualDirty; setPreset(p.preset);
    }
    preEdit.current = null;
    setEditingId(null);
    setMsg("");
  };

  // Driving mode switch (2026-12-03): stored in the synced settings
  // row, so the other device follows. Switching to "self" also stamps
  // selfModeSince (today) — the helper uses it to tell driver-era
  // pending trips (still owed) from self-era ones; switching back to
  // "driver" clears it. The form follows the new mode's default
  // (collapsed in Khud, expanded in Driver). Switching mid-edit
  // abandons the edit first, so a half-edited Hamza settlement can
  // never be saved as "Khud".
  const setMode = async (m: "driver" | "self") => {
    if (m === mode) return;
    if (editingId) cancelEdit();
    await getSettings(); // ensure the settings row exists (fresh install)
    await db.settings.update("app", { drivingMode: m, selfModeSince: m === "self" ? todayISO() : null, updatedAt: new Date().toISOString() });
    setFormCollapsed(m === "self");
    props.onChanged();
  };

  const deleteSettlement = async (id: string) => {
    // 2026-12-13: settlement + its edit history, each tombstoned (the
    // edit rows used to come back from the cloud), with Undo.
    announceUndo(await deleteSettlementUndoable(id));
    if (id === editingId) { preEdit.current = null; setEditingId(null); }
    setConfirmDeleteId(null);
    setMsg("Settlement deleted. Its trips and expenses are unsettled again and can be settled again.");
    loadSaved();
    props.onChanged();
  };

  return (
    <main>
      <h2>Settlement</h2>
      <p class="hint">{mode === "self" ? "Khud hisab — the whole saving stays with the owner." : "Driver % applies to the SAVING — never to the total deal."}</p>
      <div class="toggle" data-testid="driving-mode" role="group" aria-label="Driving mode">
        <button type="button" class={mode === "driver" ? "active" : ""} onClick={() => setMode("driver")}>Driver hisab</button>
        <button type="button" class={mode === "self" ? "active" : ""} onClick={() => setMode("self")}>Khud hisab</button>
      </div>
      <p class="hint" data-testid="settlement-cycle-line">Month {cyclePosition(props.carGivenOn).monthN} · Week {cyclePosition(props.carGivenOn).weekM} since the car was given ({fmtDateShort(props.carGivenOn)}) — this {preset === "month" ? "month" : preset === "week" ? "week" : "period"}: {fmtDateShort(start)} → {fmtDateShort(end)}</p>
      <p class="cycle-pill"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>{fmtDateShort(start)} → {fmtDateShort(end)}</p>
      <button type="button" class="collapse-toggle" data-testid="settlement-form-toggle" aria-expanded={!formCollapsed} onClick={() => setFormCollapsed(!formCollapsed)}>
        <span class="ct-head"><span class="vh">{formCollapsed ? "▸" : "▾"} </span><span class="ct-title">Settlement form</span><span class="ct-period"><span class="vh"> — </span>{fmtDateShort(start)} → {fmtDateShort(end)}</span><span class="chev" aria-hidden="true"><Chevron open={!formCollapsed} /></span></span>
        <span class="ct-stats">
          <span><small>Total</small> <b>{totalNum !== null ? fmtRs(totalNum) : "—"}</b></span>
          <span><small>Saving</small> <b>{calc ? fmtRs(calc.saving) : "—"}</b></span>
          <span><small>Driver</small> <b>{calc ? fmtRs(calc.driverShare) : "—"}</b></span>
          <span><small>Owner</small> <b>{calc ? fmtRs(calc.ownerShare) : "—"}</b></span>
        </span>
      </button>
      {!formCollapsed && (<>
      <div class="toggle">
        <button type="button" class={preset === "week" ? "active" : ""} onClick={() => setRange("week")}>This week</button>
        <button type="button" class={preset === "month" ? "active" : ""} onClick={() => setRange("month")}>This month</button>
        <button type="button" class={preset === "custom" ? "active" : ""} onClick={() => setPreset("custom")}>Custom</button>
      </div>
      {overlap.length > 0 && <div class="warn">Warning: this date range overlaps an earlier settlement for the same driver. Check before saving.</div>}
      <div class="grid2">
        <label class="field"><span>From</span><input type="date" value={start} onChange={(e) => setStart((e.target as HTMLInputElement).value)} /></label>
        <label class="field"><span>To</span><input type="date" value={end} onChange={(e) => setEnd((e.target as HTMLInputElement).value)} /></label>
      </div>
      {formMode === "driver" && (
      <label class="field"><span>Driver (saved)</span>
        <select data-testid="driver-select" value={driverSelect} onChange={(e) => {
          const id = (e.target as HTMLSelectElement).value;
          setDriverSelect(id);
          const d = drivers.find((x) => x.id === id);
          if (d) { setDriverName(d.name); setPct(String(d.defaultPct)); }
        }}>
          <option value="">Type a new driver name below</option>
          {drivers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      )}
      <div class="form-sheet">
        <NumField label="Total deal" value={totalText} onChange={(v) => onMoneyChange("total", v)} placeholder="e.g. 20000" testId="total-deal" suffix="Rs" />
        <div class="grid2">
          <NumField label="Fuel" value={fuelText} onChange={(v) => onMoneyChange("fuel", v)} placeholder="petrol cost" testId="fuel-expense" suffix="Rs" />
          <NumField label="Other expenses" value={otherText} onChange={(v) => onMoneyChange("other", v)} placeholder="toll + other" testId="other-expense" suffix="Rs" />
        </div>
        <div class="saving-row">
          <NumField label="Saving" value={savingText} onChange={onSavingChange} placeholder="auto: total − expenses" testId="saving-input" suffix="Rs" />
          <span class={savingAuto.current ? "badge-auto" : "badge-auto manual"}>{savingAuto.current ? "Auto" : "Manual"}</span>
        </div>
        {formMode === "driver" && (<>
        <label class="field"><span>Driver name</span><input type="text" data-testid="driver-name" value={driverName} onInput={(e) => onDriverNameInput((e.target as HTMLInputElement).value)} /></label>
        <NumField label="Driver % of saving" value={pct} onChange={setPct} placeholder="30" testId="driver-pct" />
        <div class="toggle pct-pick" role="group" aria-label="Driver percent quick pick">
          {[20, 30, 40, 50].map((p) => (
            <button type="button" key={p} class={pctNum === p ? "active" : ""} onClick={() => setPct(String(p))}>{p}%</button>
          ))}
          <button type="button" class={pctNum !== null && ![20, 30, 40, 50].includes(pctNum) ? "active" : ""} onClick={() => { const el = document.querySelector<HTMLInputElement>('[data-testid="driver-pct"]'); el?.focus(); el?.select(); }}>Custom</button>
        </div>
        </>)}
      </div>
      <InfoTip label="How the saving fills in"><p class="hint">Saving is auto-filled from total − expenses. Type the saving yourself and your number wins. Clear the field to go back to auto.</p></InfoTip>
      {petrolFuel > 0 && <p class="hint">Fuel is from your petrol fills (actual) — not the trip estimate.</p>}
      {dupeCheck.length > 0 && <div class="warn">Data problem: {dupeCheck.length} trip/expense(s) appear in more than one settlement: {dupeCheck.join(", ")}. Do not save until this is fixed.</div>}
      <p class="hint">{freshTrips.length} trip(s), {freshExp.length} expense(s) in range, not yet settled. Total, fuel and other are filled from them — edit the numbers, or type the saving directly.</p>
      {calc && calc.savingTyped && computedSaving !== null && computedSaving !== calc.saving && (
        <p class="hint">Total − expenses = {fmtRs(computedSaving)} — you entered {fmtRs(calc.saving)} as the saving.</p>
      )}
      {calc && (
        <div class="result" data-testid="settlement-result">
          <div><span>Total deal</span><b>{totalNum !== null ? fmtRs(totalNum) : "—"}</b></div>
          <div><span>Expenses</span><b>{fmtRs(calc.expenses)}</b></div>
          <div><span>Saving</span><b>{fmtRs(calc.saving)}</b></div>
          <div><span>Driver %</span><b>{effPct !== null ? `${effPct}%` : "—"}</b></div>
          <div class="split-score">
            <div class="split-driver"><span>Driver gets</span><b><Money n={calc.driverShare} /></b></div>
            <div class="split-owner"><span>Owner keeps</span><b><Money n={calc.ownerShare} /></b></div>
          </div>
          {calc.negativeSavingWarning && <div class="warn">Warning: saving is negative (expenses are more than the total). Driver share is 0 by default — the owner absorbs the loss.</div>}
        </div>
      )}
      {!calc && <p class="hint">{formMode === "self" ? "Enter the total deal or the saving to see the result — the whole saving stays with the owner." : "Enter the total deal or the saving, and a driver %, to see the result."}</p>}
      {editing && <p class="warn">Editing {editing.driverName}’s settlement ({editing.startDate} to {editing.endDate}) — change the numbers above, then Save changes. <button type="button" class="mini" data-testid="cancel-edit" onClick={cancelEdit}>Cancel edit</button></p>}
      <button type="button" class="primary" data-testid="save-settlement" disabled={!calc || dupeCheck.length > 0} onClick={saveSettlement}>{editingId ? "Save changes" : "Save settlement"}</button>
      {msg && <Toast msg={msg} clear={() => setMsg("")} />}
      </>)}
      <details>
        <summary>History</summary>
        {saved.length === 0 && <p class="hint">No settlements saved yet.</p>}
        {saved.map((s) => {
          const current = props.trips.filter((t) => s.tripIds.includes(t.id));
          const changed = current.reduce((a, t) => a + t.totalQuote, 0) !== s.snapshot.income;
          const manual = s.totalDeal !== undefined || s.savingTyped !== undefined;
          const sEdits = edits.filter((e) => e.settlementId === s.id);
          // Per-deal rate (2026-11-24): the deal divided by its trips' km.
          // Manual settlements with no trips have no km to divide by.
          const tripKm = current.reduce((a, t) => a + (t.totalKm || 0), 0);
          const dealRate = tripKm > 0 ? (s.totalDeal ?? s.income) / tripKm : null;
          return (
            <article class="card settlement-card" key={s.id}>
              <div class="hist-top"><span><b>{s.driverName}</b> · {s.startDate} to {s.endDate}</span></div>
              <div class="hist-line">{manual
                ? <>Total {fmtRs(s.totalDeal ?? s.income)} · Saving {fmtRs(s.net)} · Driver {fmtRs(s.driverShare)} ({s.driverPct}%) · Owner {fmtRs(s.ownerShare)}</>
                : <>Income {fmtRs(s.income)} · Net {fmtRs(s.net)} · Driver {fmtRs(s.driverShare)} ({s.driverPct}%) · Owner {fmtRs(s.ownerShare)}</>}</div>
              {dealRate !== null && <small>Rate {fmtRate(dealRate)} ({tripKm} km)</small>}
              <div class="split-chips"><span class="chip-mini">Driver {fmtRs(s.driverShare)}</span><span class="chip-mini owner">Owner {fmtRs(s.ownerShare)}</span></div>
              <small>Snapshot saved {s.createdAt.slice(0, 10)} · {s.tripIds.length} trips, {s.expenseIds.length} expenses</small>
              {changed && s.tripIds.length > 0 && <span class="warn">Source data changed since saved — Recalculate?</span>}
              {sEdits.length > 0 && (
                <details class="edit-log">
                  <summary>Edited ({sEdits.length}) ▾</summary>
                  <ul>{sEdits.map((e) => <li key={e.id}>{e.at.slice(0, 10)}: {e.change}</li>)}</ul>
                </details>
              )}
              <div class="hist-footer">
                <button type="button" class="mini" data-testid="edit-settlement" onClick={() => startEdit(s)}>Edit</button>
                <span class="spacer" />
                <button type="button" class="mini danger" data-testid="delete-settlement" onClick={() => deleteSettlement(s.id)}>Delete</button>
              </div>
            </article>
          );
        })}
      </details>
    </main>
  );
}

// ---------------- Summary (portfolio, 2026-11-23) ----------------
// One screen that answers "kitni bachat ho rahi hai": settlements and
// expenses finally in one place. The big number is OWNER KEEPS (his
// decision 2026-11-23) minus the expenses he ticks:
//   Your saving so far = Σ(ownerShare) − Σ(checked expenses in period)
// Periods (iteration 2, 2026-12-06): Today / This month / This year /
// Last 5 years / All. "This month" is the cycle month (24th → 23rd) —
// the SAME definition as the Settlement screen, so the two screens never
// disagree about the month. "This year" / "Last 5 years" are calendar
// years; "This week" was removed (user's call) but periodRange("week")
// still exists for the Helper's "is week" answers.
// Each expense has a tick: unticked = not counted in the saving (the flag
// lives on the expense row as countInSummary; missing = counted, so old
// rows keep counting). This is NOT the `allowable` flag (that one is
// "counts in settlements") — the two are independent.

// Animated number (2026-12-06 iteration 2): when a figure changes (period
// switch, tick), count to the new value over ~350ms instead of jumping —
// the "alive" feel. Settles exactly on the target; reduced-motion skips it.
// Playwright's expect() polls, so assertions still see the final value.
function useAnimatedNumber(value: number) {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);
  useEffect(() => {
    const from = prevRef.current;
    prevRef.current = value;
    if (from === value) { setDisplay(value); return; }
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setDisplay(value); return; }
    const start = performance.now();
    const dur = 350;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(from + (value - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return display;
}

// Fixed colour per category (2026-12-06 iteration 2): a category keeps its
// colour whatever its rank, so the user learns "petrol = teal". Eight
// distinct hues, readable on the dark surface and on light. NO "Other"
// bucket any more — every category is its own slice (user's call).
const CATEGORY_COLORS: Record<ExpenseRow["category"], string> = {
  maintenance: "#FF6B4A",
  repair: "#F59E0B",
  oil: "#AB47BC",
  petrol: "#2DD4BF",
  tyre: "#81C784",
  insurance: "#64B5F6",
  food: "#F06292",
  other: "#8E8A7E",
};

// Donut (2026-12-06 iteration 2 — ALIVE): every slice is a button.
// Hover (PC) or tap (mobile) a slice: it pops out (thicker ring), the
// others dim, and the centre shows THAT category's name + amount + %.
// Tap the same slice again, tap the centre hole, or tap the track: back
// to the period total. Slices draw in on first paint and glide to their
// new sizes when the period changes (CSS transitions on the dash values).
function ExpenseDonut(props: {
  segments: { key: string; label: string; total: number; color: string }[];
  total: number;
  active: { key: string; label: string; total: number; pct: number } | null;
  onHover: (key: string | null) => void;
  onSelect: (key: string) => void;
  onClear: () => void;
}) {
  const R = 70;
  const C = 2 * Math.PI * R;
  // Draw-in: first paint renders every segment at zero length, then the
  // real dash values land on the next frame and the CSS transition sweeps
  // the ring in. Later changes (period switch) animate the same way.
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const animTotal = useAnimatedNumber(props.active ? props.active.total : props.total);
  let acc = 0;
  const segs = props.segments.map((s) => {
    const frac = props.total > 0 ? s.total / props.total : 0;
    const start = acc;
    acc += frac;
    return { ...s, frac, start };
  });
  const activeKey = props.active?.key ?? null;
  return (
    <div class={activeKey ? "summary-donut has-active" : "summary-donut"} data-testid="summary-donut" role="img" aria-label={props.active ? `${props.active.label} ${fmtRs(props.active.total)} (${props.active.pct}%)` : `Expenses counted ${fmtRs(props.total)}`}>
      <svg viewBox="0 0 180 180" width="180" height="180" aria-hidden="true">
        <circle class="donut-track" cx="90" cy="90" r={R} fill="none" stroke="var(--bg-track)" stroke-width="24" onClick={props.onClear} style={{ cursor: props.active ? "pointer" : "default" }} />
        <g transform="rotate(-90 90 90)">
          {segs.map((s) => (
            <circle
              key={s.key}
              class={s.key === activeKey ? "donut-seg active" : "donut-seg"}
              data-testid={`summary-donut-slice-${s.key}`}
              role="button"
              tabIndex={0}
              aria-label={`${s.label}: ${fmtRs(s.total)}`}
              aria-pressed={s.key === activeKey}
              cx="90" cy="90" r={R} fill="none" stroke={s.color} stroke-width="24"
              stroke-dasharray={drawn ? `${s.frac * C} ${C - s.frac * C}` : `0 ${C}`}
              stroke-dashoffset={drawn ? -s.start * C : 0}
              onMouseEnter={() => props.onHover(s.key)}
              onMouseLeave={() => props.onHover(null)}
              onFocus={() => props.onHover(s.key)}
              onBlur={() => props.onHover(null)}
              onClick={() => { props.onHover(null); props.onSelect(s.key); }}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); props.onSelect(s.key); } }}
            />
          ))}
        </g>
      </svg>
      {/* Centre hole is clickable (clears the selection); the ring itself
          sits outside this box, so slice clicks still reach the SVG. */}
      <div class={props.active ? "summary-donut-center clickable" : "summary-donut-center"} role="button" tabIndex={props.active ? 0 : -1} aria-label={props.active ? "Show total" : undefined} onClick={() => { if (props.active) props.onClear(); }} onKeyDown={(e) => { if (props.active && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); props.onClear(); } }}>
        <div class="center-swap" key={activeKey ?? "total"}>
          {props.active ? (
            <>
              <span>{props.active.label}</span>
              <b>{fmtRs(animTotal)}</b>
              <span>{props.active.pct}%</span>
            </>
          ) : (
            <>
              <span>Expenses counted</span>
              <b>{fmtRs(animTotal)}</b>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function SummaryScreen(props: { trips: TripRow[]; settings: SettingsRow | null; expenses: ExpenseRow[]; carGivenOn: string; onChanged: () => void }) {
  const [settlements, setSettlements] = useState<SettlementRow[]>([]);
  const [period, setPeriod] = useState<SummaryPeriod>("all");
  // Optimistic tick: the checkbox is controlled from the parent's Dexie
  // reload, which takes ~100ms — under a loaded test run the box flips
  // back to the stale value before the reload lands and the click looks
  // like it did nothing (Playwright "did not change its state", full
  // suite 2026-11-23: 2 failed on this exact tick-back). The local
  // override flips the box instantly; the parent's fresh data clears it.
  const [tickOverride, setTickOverride] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setTickOverride((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const id of Object.keys(next)) {
        const row = props.expenses.find((x) => x.id === id);
        if (!row || (row.countInSummary !== false) === next[id]) { delete next[id]; changed = true; }
      }
      return changed ? next : prev;
    });
  }, [props.expenses]);

  const loadSettlements = () => db.settlements.orderBy("createdAt").reverse().toArray().then(setSettlements);
  useEffect(() => { loadSettlements(); }, []);

  const range = periodRange(period, new Date(), props.carGivenOn);
  const t = summarize(settlements, props.expenses, range);
  // Odometer card (2026-11-24): all-time, from the meter readings — the
  // period pills do not split it (readings are cumulative).
  const odo = computeOdometer(settlements, props.expenses, props.trips, props.settings);
  // Period-aware since the live 12 Dec 2026 build: the strip counts the
  // period's unsettled trips and names how many sit outside it.
  const pend = pendingStats(settlements, props.trips, range);
  const shownExpenses = props.expenses.filter((x) => !range || (x.date >= range.start && x.date <= range.end));

  // Donut + ranked categories (2026-12-06 iteration 2): EVERY category is
  // its own slice and row — no "Other" bucket (user's call, 2026-12-06).
  // Only expenses with countInSummary !== false feed the donut amounts;
  // every expense in the period stays reachable — unticked rows live inside
  // their category detail so they can be ticked back on. Totals come from
  // summarize() (t.expensesCounted); this only groups them for display.
  const catGroups = (() => {
    const map = new Map<ExpenseRow["category"], { counted: number; rows: ExpenseRow[] }>();
    for (const x of shownExpenses) {
      const g = map.get(x.category) ?? { counted: 0, rows: [] };
      if (x.countInSummary !== false) g.counted += x.amount;
      g.rows.push(x);
      map.set(x.category, g);
    }
    const totalOf = (g: { rows: ExpenseRow[] }) => g.rows.reduce((s, r) => s + r.amount, 0);
    return [...map.entries()]
      .map(([cat, g]) => ({ cat, ...g }))
      .sort((a, b) => b.counted - a.counted || totalOf(b) - totalOf(a));
  })();
  // Donut segments: every category with counted money gets its own slice
  // (fixed colour per category); a zero-counted category has no slice to
  // tap, but its list row still shows (Rs 0) and expands to its rows.
  const donutSegs = catGroups
    .filter((g) => g.counted > 0)
    .map((g) => ({ key: g.cat, label: CATEGORIES.find((c) => c.value === g.cat)?.label ?? g.cat, total: g.counted, color: CATEGORY_COLORS[g.cat] }));
  // Selected category drives BOTH the donut highlight and which list row
  // is expanded — one state, so slice and row can never disagree. The
  // top-ranked one is selected by default, so the expense rows stay
  // visible on first paint (and the Summary tick tests keep passing).
  // Reset when the period changes. Hover is transient (desktop preview)
  // and never expands a row.
  const defaultSelected = catGroups.length > 0 ? catGroups[0].cat : null;
  const [selectedCat, setSelectedCat] = useState<string | null>(defaultSelected);
  const [hoveredCat, setHoveredCat] = useState<string | null>(null);
  useEffect(() => { setSelectedCat(defaultSelected); setHoveredCat(null); }, [period]);
  // The donut's active category: hover preview wins on desktop, otherwise
  // the pinned selection. Its centre content comes from the group, so a
  // category with no slice (counted 0) still reports its own Rs 0.
  const activeCatKey = hoveredCat ?? selectedCat;
  const activeGroup = activeCatKey ? catGroups.find((g) => g.cat === activeCatKey) ?? null : null;
  const activeDonut = activeGroup ? {
    key: activeGroup.cat,
    label: CATEGORIES.find((c) => c.value === activeGroup.cat)?.label ?? activeGroup.cat,
    total: activeGroup.counted,
    pct: t.expensesCounted > 0 ? Math.round((activeGroup.counted / t.expensesCounted) * 100) : 0,
  } : null;
  const animNet = useAnimatedNumber(t.netSaving);

  // One ranked category row + its own expense rows (the existing
  // summary-expense rows and tick, reused verbatim). Tapping a row pins
  // the category (donut slice pops, centre shows it). Rows deliberately
  // have NO hover preview: ticking re-sorts the ranked list, and a row
  // sliding under a stationary mouse would stick a hover preview on a
  // category the user never pointed at (seen 2026-12-06: centre jumped
  // to "Other" after ticking Food back on). Hover lives on the donut
  // slices only, where the pointer can't be during a tick.
  const renderCategory = (key: string, label: string, iconCat: ExpenseRow["category"], total: number, color: string, rows: ExpenseRow[]) => {
    const expanded = selectedCat === key;
    const pct = t.expensesCounted > 0 ? Math.round((total / t.expensesCounted) * 100) : 0;
    return (
      <div class="summary-cat-group" key={key}>
        <button type="button" class="summary-cat" data-testid={`summary-category-${key}`} aria-expanded={expanded} onClick={() => { setHoveredCat(null); setSelectedCat(expanded ? null : key); }}>
          <span class="expense-icon" aria-hidden="true">{categoryIcon(iconCat)}</span>
          <span class="summary-cat-main">
            <span class="summary-cat-top"><b>{label}</b><b>{fmtRs(total)}</b></span>
            <span class="summary-cat-bar"><i style={{ width: `${pct}%`, background: color }} /></span>
            <span class="summary-cat-sub">{rows.length} expense{rows.length === 1 ? "" : "s"} · {pct}%</span>
          </span>
          <span class="summary-cat-chev" aria-hidden="true">›</span>
        </button>
        {expanded && (
          <div class="summary-cat-detail" data-testid="summary-category-detail">
            {rows.map((x) => (
              <article class="expense-row" key={x.id} data-testid="summary-expense">
                <label class="expense-toggle">
                  <input type="checkbox" data-testid="summary-expense-toggle" checked={tickOverride[x.id] ?? (x.countInSummary !== false)} onChange={(e) => toggleExpense(x, (e.target as HTMLInputElement).checked)} />
                  <span><b class={x.countInSummary === false ? "dimmed" : ""}>{fmtRs(x.amount)}</b> · {x.note ? x.note : x.category} · {x.date}</span>
                </label>
              </article>
            ))}
          </div>
        )}
      </div>
    );
  };

  const toggleExpense = async (x: ExpenseRow, checked: boolean) => {
    // A tick re-renders the donut/list under a stationary mouse — a
    // scroll-induced hover preview would otherwise stick to whatever row
    // the pointer happens to rest over, so the hover clears with the tick.
    setHoveredCat(null);
    setTickOverride((p) => ({ ...p, [x.id]: checked }));
    try {
      await db.expenses.update(x.id, { countInSummary: checked, updatedAt: new Date().toISOString() });
    } catch {
      setTickOverride((p) => { const n = { ...p }; delete n[x.id]; return n; });
      return;
    }
    props.onChanged();
  };

  return (
    <main>
      <h2>Summary</h2>
      <p class="hint">Your saving so far — settlements minus the expenses you tick.</p>
      <div class="toggle periods" data-testid="summary-period">
        <button type="button" class={period === "today" ? "active" : ""} onClick={() => setPeriod("today")}>Today</button>
        <button type="button" class={period === "month" ? "active" : ""} onClick={() => setPeriod("month")}>This month</button>
        <button type="button" class={period === "year" ? "active" : ""} onClick={() => setPeriod("year")}>This year</button>
        <button type="button" class={period === "last5" ? "active" : ""} onClick={() => setPeriod("last5")}>Last 5 years</button>
        <button type="button" class={period === "all" ? "active" : ""} onClick={() => setPeriod("all")}>All</button>
      </div>
      <p class="hint" data-testid="summary-cycle-line">Month {cyclePosition(props.carGivenOn).monthN} · Week {cyclePosition(props.carGivenOn).weekM} since the car was given ({fmtDateShort(props.carGivenOn)}){range ? ` · ${formatRangeShort(range)}` : ""}</p>
      <div class={t.netSaving < 0 ? "summary-hero negative" : "summary-hero"} data-testid="summary-hero">
        <div class="hero-label">Your saving so far</div>
        <div class="hero-figure"><Money n={animNet} /></div>
        <div class="hero-strip">Owner keeps {fmtRs(t.ownerKeeps)} − Expenses {fmtRs(t.expensesCounted)}</div>
      </div>
      <div class="result summary-breakdown" data-testid="summary-result">
        <div><span>Total deal</span><b>{fmtRs(t.totalDeal)}</b></div>
        <div><span>Settlement saving</span><b>{fmtRs(t.settlementSaving)}</b></div>
        <div><span>Driver paid</span><b>{fmtRs(t.driverPaid)}</b></div>
        <div class="expense-row-sum"><span>Expenses counted</span><b>{t.expensesCounted > 0 ? `− ${fmtRs(t.expensesCounted)}` : fmtRs(0)}</b></div>
        <div class="net-row"><span>Net saving</span><b>{fmtRs(t.netSaving)}</b></div>
      </div>
      {/* Unsettled strip (pending trips 2026-11-24; moved under the
          breakdown + period-aware in the live 12 Dec 2026 build): trips
          whose account is still open. Their saving is UNSPLIT — the
          driver share is only known once the trip is settled. */}
      {(pend.count > 0 || (pend.outsideCount ?? 0) > 0) && (
        <div class="result summary-pending-strip" data-testid="summary-pending">
          {pend.count > 0 ? (
            <>
              <div class="net-row"><span>Not settled yet ({pend.count} trip{pend.count > 1 ? "s" : ""})</span><b>{fmtRs(pend.saving)}</b></div>
              <div><span>Unsettled trips · Bill</span><b>{pend.count} · {fmtRs(pend.bill)}</b></div>
              <div><span>Km</span><b>{pend.km} km</b></div>
              <p class="hint">{props.settings?.drivingMode === "self" ? "Khud hisab — settle a trip (Trips tab → Mark settled) and its whole saving joins Owner keeps above. The big number counts settled trips only." : "Settle a trip (Trips tab → Mark settled, or the Settlement screen) and the owner share joins Owner keeps above. The big number counts settled trips only."}</p>
            </>
          ) : (
            <div class="net-row"><span>Not settled yet</span><b>{fmtRs(0)} in this period</b></div>
          )}
          {(pend.outsideCount ?? 0) > 0 && (
            <p class="hint" data-testid="summary-pending-outside">+ {pend.outsideCount} more unsettled trip{(pend.outsideCount ?? 0) > 1 ? "s" : ""} outside this period — pick All to see {(pend.outsideCount ?? 0) > 1 ? "them" : "it"}.</p>
          )}
        </div>
      )}
      {shownExpenses.length > 0 && (
        <>
          <p class="warn-callout">Already counted inside a settlement? Untick it here so it is not counted twice.</p>
          <div class="summary-donut-card">
            <div class="summary-donut-title">Expenses by category</div>
            <ExpenseDonut
              segments={donutSegs}
              total={t.expensesCounted}
              active={activeDonut}
              onHover={setHoveredCat}
              onSelect={(key) => { setHoveredCat(null); setSelectedCat(selectedCat === key ? null : key); }}
              onClear={() => { setHoveredCat(null); setSelectedCat(null); }}
            />
            {selectedCat && (
              <button type="button" class="donut-reset" data-testid="summary-donut-reset" onClick={() => { setHoveredCat(null); setSelectedCat(null); }}>✕ Back to total</button>
            )}
            <div class="expense-sheet summary-cats">
              {catGroups.map((g) => renderCategory(g.cat, CATEGORIES.find((c) => c.value === g.cat)?.label ?? g.cat, g.cat, g.counted, CATEGORY_COLORS[g.cat], g.rows))}
            </div>
          </div>
        </>
      )}
      {/* Odometer card (2026-11-24): meter readings → total km, total deal,
          the rate the deals actually achieved, and the saving at the
          intended rate. All-time, since the car was given. */}
      <div class="result" data-testid="summary-odometer">
        <div class="net-row"><span>Meter readings (all time)</span><b>{odo.ready ? `${odo.totalKm} km` : "—"}</b></div>
        {odo.ready ? (
          <>
            <div><span>Reading when given → latest</span><b>{odo.odoGivenKm?.toLocaleString("en-PK")} → {odo.odoLatestKm?.toLocaleString("en-PK")} km{odo.odoLatestSetOn ? ` (${odo.odoLatestSetOn})` : ""}</b></div>
            <div><span>Total deal done</span><b>{fmtRs(odo.totalDeal)}</b></div>
            <div><span>Actual rate (deal ÷ km)</span><b>{odo.impliedRate !== null ? fmtRate(odo.impliedRate) : "—"}</b></div>
            <div><span>Intended rate</span><b>{odo.intendedRate !== null ? fmtRate(odo.intendedRate) : "—"}</b></div>
            <div><span>Deal at intended rate</span><b>{odo.expectedDeal !== null ? fmtRs(odo.expectedDeal) : "—"}</b></div>
            <div><span>Difference (deal)</span><b>{odo.dealShortfall !== null ? (odo.dealShortfall >= 0 ? `${fmtRs(odo.dealShortfall)} less` : `${fmtRs(-odo.dealShortfall)} more`) : "—"}</b></div>
            <div><span>Km recorded in trips</span><b>{odo.tripKm} km{odo.unrecordedKm !== null && odo.unrecordedKm > 0 ? ` · ${odo.unrecordedKm} km more on the meter` : ""}</b></div>
            <div class="net-row"><span>Saving — now vs at intended rate</span><b>{fmtRs(odo.actualSaving)} vs {odo.savingAtIntended !== null ? fmtRs(odo.savingAtIntended) : "—"}</b></div>
            <p class="hint">The saving at the intended rate is an estimate (driver {odo.avgDriverPct !== null ? `${odo.avgDriverPct}%` : "—"}) — the shortfall is split the same way.</p>
          </>
        ) : (
          <p class="hint">Add the meter readings — More → Car section, "Reading when given" and "Latest reading" — and the total km, deal and rate work themselves out.</p>
        )}
      </div>
      <p class="hint" data-testid="summary-counts">{t.settlementCount} settlement(s) · {t.expenseCount} expense(s) in period</p>
      {t.settlementCount === 0 && <p class="hint">No settlements saved yet.</p>}
      {shownExpenses.length === 0 && <p class="hint">No expenses yet.</p>}
    </main>
  );
}

// ---------------- More: Saved Routes + Backup/Restore + About ----------------

// ---------------- Backup chip + Undo snackbar (2026-12-13) ----------------
function SyncChip(props: { view: ReturnType<typeof statusView>; onTap: (action: "retry" | "signin" | "none") => void }) {
  const v = props.view;
  return (
    <button type="button" class={`sync-chip tone-${v.tone}`} data-testid="sync-chip" data-tone={v.tone} title={v.text} aria-label={v.text} onClick={() => props.onTap(v.action)}>
      <span class="sync-dot" aria-hidden="true" />
      <span class="sync-chip-text">{v.chip}</span>
    </button>
  );
}

/** One snackbar per delete, above the bottom bar: label, a visible
 *  countdown (seconds + a shrinking bar) and UNDO. Several quick deletes
 *  stack (newest at the bottom, max 3), each with its own timer. */
function UndoSnack(props: { label: string; until: number; onUndo: () => void; onExpire: () => void }) {
  const [left, setLeft] = useState(() => Math.max(0, props.until - Date.now()));
  const total = useRef(Math.max(1, props.until - Date.now()));
  useEffect(() => {
    const t = window.setInterval(() => {
      const l = Math.max(0, props.until - Date.now());
      setLeft(l);
      if (l <= 0) { window.clearInterval(t); props.onExpire(); }
    }, 250);
    return () => window.clearInterval(t);
  }, [props.until]);
  const secs = Math.ceil(left / 1000);
  return (
    <div class="snackbar" role="status" data-testid="undo-snackbar">
      <span class="snack-label">{props.label}</span>
      <span class="snack-count" data-testid="undo-countdown" aria-label={`${secs} seconds left to undo`}>{secs}s</span>
      <button type="button" class="snack-undo" data-testid="undo-btn" onClick={props.onUndo}>UNDO</button>
      <span class="snack-bar" aria-hidden="true" style={{ animationDuration: `${total.current}ms` }} />
    </div>
  );
}

// ---------------- Account & sync (2026-11-23, hardened 2026-12-13) --------
// Email+password login (Firebase Auth) + Firestore sync. The user creates
// his own password here — it is never shown, stored, or sent anywhere
// except the login service itself. Signed out, the app works exactly as
// before on this phone's local data only. Log out NEVER deletes local
// data; it warns first when changes have not reached the account yet.
function AccountSection(props: { authUser: { uid: string; email: string | null } | null; syncStatus: string; onSyncNow: () => Promise<void>; sync: AutoSyncState | null; nowTick: number; hasData: boolean }) {
  const [mode, setMode] = useState<"login" | "signup" | "reset">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [logoutWarn, setLogoutWarn] = useState<number | null>(null);
  const view = props.sync ? statusView(props.sync, props.nowTick, { hasData: props.hasData }) : null;
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  // Log out only signs out of the account — it never touches local data.
  const doLogOut: () => Promise<void> = (typeof window !== "undefined" && (window as any).__carTestSeam?.logout) || logOut;

  const submit = async (m: "signup" | "login") => {
    const e = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { setError("That email doesn't look right — check it and try again."); return; }
    if (password.length < 6) { setError("Password must be at least 6 characters."); return; }
    if (typeof navigator !== "undefined" && navigator.onLine === false) { setError("No internet — check your connection and try again. Your data is safe on this phone."); return; }
    setError(""); setInfo("");
    setBusy(true);
    try {
      const seamAuth = typeof window !== "undefined" ? (window as any).__carTestSeam : undefined;
      if (m === "signup") await (seamAuth?.signup ?? signUpWithEmail)(e, password);
      else await (seamAuth?.login ?? logInWithEmail)(e, password);
      setPassword("");
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const sendReset = async () => {
    const e = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { setError("Type the email you signed up with first."); return; }
    if (typeof navigator !== "undefined" && navigator.onLine === false) { setError("No internet — check your connection and try again."); return; }
    setError(""); setInfo("");
    setBusy(true);
    try {
      await sendPasswordReset(e);
      setInfo(`If ${e} has an account, a reset link is on its way. Check your inbox (and spam), set a new password, then log in here.`);
    } catch (err: any) {
      // Never reveal whether an email has an account.
      if (String(err?.code ?? "") === "auth/user-not-found") setInfo(`If ${e} has an account, a reset link is on its way. Check your inbox (and spam), set a new password, then log in here.`);
      else setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const startLogout = async () => {
    setBusy(true);
    try {
      // Try to back up first; then count what still has not reached the account.
      if (!offline) { try { await props.onSyncNow(); } catch { /* counted below */ } }
      const n = await countUnsynced();
      if (n > 0) { setLogoutWarn(n); return; }
      await doLogOut();
    } finally {
      setBusy(false);
    }
  };

  if (props.authUser) {
    return (
      <div class="backup-card account-card">
        <div class="account-who"><span class="account-avatar" aria-hidden="true">{(props.authUser.email ?? "?").slice(0, 1).toUpperCase()}</span><span><small>Signed in as</small><b data-testid="account-email">{props.authUser.email}</b></span></div>
        <div class={`sync-status-line tone-${view?.tone ?? "muted"}`} data-testid="auth-status"><span class="sync-dot" aria-hidden="true" />{view?.text ?? props.syncStatus}</div>
        <p class="hint">Your data backs up to your account by itself — a few seconds after every change, when the app opens, and when the internet comes back.</p>
        <div class="row">
          <button type="button" class="primary" data-testid="sync-now" disabled={props.sync?.phase === "syncing"} onClick={props.onSyncNow}>{props.sync?.phase === "syncing" ? "Backing up…" : view?.action === "retry" ? "Retry backup" : "Back up now"}</button>
          <button type="button" data-testid="auth-logout" disabled={busy} onClick={startLogout}>{busy ? "Please wait…" : "Log out"}</button>
        </div>
        {logoutWarn !== null && (
          <div class="logout-warn" role="alert" data-testid="logout-warn">
            <b>{logoutWarn === 1 ? "1 change has" : `${logoutWarn} changes have`} not reached your account yet.</b>
            <p>{offline ? "You are offline. " : ""}They stay safe on this phone and back up the next time you log in here. Logging out never deletes anything on this phone.</p>
            <div class="row">
              <button type="button" class="primary" data-testid="logout-cancel" onClick={() => { setLogoutWarn(null); void props.onSyncNow(); }}>Stay signed in</button>
              <button type="button" data-testid="logout-anyway" onClick={async () => { setLogoutWarn(null); await doLogOut(); }}>Log out anyway</button>
            </div>
          </div>
        )}
        <p class="hint">Logging out keeps everything on this phone. Log in on any phone or PC to get your data back.</p>
        <p class="hint" data-testid="account-separate-note">Each email has its own records. Logging in with another email opens its own separate records — this account's stay here, untouched, for when you log back in.</p>
      </div>
    );
  }
  const others = knownAccounts().filter((a) => a.email);

  return (
    <div class="backup-card account-card">
      <div class={`sync-status-line tone-${props.hasData ? "warn" : "muted"}`} data-testid="signed-out-status"><span class="sync-dot" aria-hidden="true" />{offline ? "Offline — you can still use the app. Sign in when the internet is back to back up." : props.hasData ? "Not signed in — sign in to back up. Your records are only on this phone." : "Not signed in — sign in to back up."}</div>
      {activeDbName() === GUEST_DB && <p class="hint" data-testid="guest-space-note">Signed out: you are in a separate space on this phone. Your accounts' records are kept safe and come back when you log in.</p>}
      {others.length > 0 && (
        <div class="acct-known" data-testid="known-accounts">
          <small>Accounts on this phone (tap to log in):</small>
          <div class="row" style={{ flexWrap: "wrap" }}>
            {others.map((a) => <button type="button" class="mini" key={a.uid} data-testid="known-account" onClick={() => { setEmail(a.email ?? ""); setMode("login"); setError(""); }}>{a.email}</button>)}
          </div>
        </div>
      )}
      <div class="seg account-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === "login"} class={mode === "login" ? "active" : ""} data-testid="auth-tab-login" onClick={() => { setMode("login"); setError(""); setInfo(""); }}>Log in</button>
        <button type="button" role="tab" aria-selected={mode === "signup"} class={mode === "signup" ? "active" : ""} data-testid="auth-tab-signup" onClick={() => { setMode("signup"); setError(""); setInfo(""); }}>Create account</button>
      </div>
      <p class="hint">{mode === "reset" ? "Type your email and we'll send a link to set a new password." : "One account for all your devices — sign up once, log in anywhere and your data comes back. Your password is yours only."}</p>
      <label class="field"><span>Email</span>
        <input data-testid="auth-email" type="email" inputMode="email" autocomplete="email" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} placeholder="you@example.com" />
      </label>
      {mode !== "reset" && (
        <label class="field"><span>Password (at least 6 characters)</span>
          <span class="pw-wrap">
            <input data-testid="auth-password" type={showPw ? "text" : "password"} autocomplete={mode === "signup" ? "new-password" : "current-password"} value={password} onInput={(e) => setPassword((e.target as HTMLInputElement).value)} />
            <button type="button" class="pw-toggle" data-testid="auth-show-password" aria-label={showPw ? "Hide password" : "Show password"} onClick={() => setShowPw((v) => !v)}>{showPw ? "Hide" : "Show"}</button>
          </span>
        </label>
      )}
      {error && <p class="warn" role="alert" data-testid="auth-error">{error}</p>}
      {info && <p class="ok-note" role="status" data-testid="auth-info">{info}</p>}
      {mode === "reset" ? (
        <div class="row">
          <button type="button" class="primary" data-testid="auth-reset-send" disabled={busy} onClick={sendReset}>{busy ? "Please wait…" : "Send reset link"}</button>
          <button type="button" data-testid="auth-reset-back" onClick={() => { setMode("login"); setError(""); setInfo(""); }}>Back to log in</button>
        </div>
      ) : (
        <>
          <div class="row">
            <button type="button" class={mode === "signup" ? "primary" : ""} data-testid="auth-signup" disabled={busy} onClick={() => { setMode("signup"); void submit("signup"); }}>{busy && mode === "signup" ? "Please wait…" : "Create account"}</button>
            <button type="button" class={mode === "login" ? "primary" : ""} data-testid="auth-login" disabled={busy} onClick={() => { setMode("login"); void submit("login"); }}>{busy && mode === "login" ? "Please wait…" : "Log in"}</button>
          </div>
          <button type="button" class="link-btn" data-testid="auth-forgot" onClick={() => { setMode("reset"); setError(""); setInfo(""); }}>Forgot password?</button>
        </>
      )}
    </div>
  );
}

/** Local safety copies (2026-12-13): taken before a restore and before the
 *  first sync of an account on a phone that already had data. Going back
 *  to one is itself undoable (a new safety copy is taken first). */
function SafetyCopies(props: { onChanged: () => void; setMsg: (m: string) => void }) {
  const [snaps, setSnaps] = useState<SnapshotInfo[]>([]);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const load = () => listLocalSnapshots().then(setSnaps).catch(() => setSnaps([]));
  useEffect(() => { load(); }, []);
  if (!snaps.length) return <p class="hint" data-testid="safety-copies-empty">Safety copies: none yet. One is kept automatically before any restore and before the first sync on a phone that already has data.</p>;
  return (
    <div class="safety-copies" data-testid="safety-copies">
      <b>Safety copies on this phone</b>
      {snaps.map((sn) => (
        <div class="safety-row" key={sn.id}>
          <span><small>{sn.at.slice(0, 16).replace("T", " ")} UTC · {sn.reason}</small><span>{sn.trips} trips · {sn.expenses} expenses · {sn.settlements} settlements</span></span>
          {confirmId === sn.id ? (
            <span class="row-confirm">Replace current data with this copy? <button type="button" class="mini danger" data-testid="safety-restore-yes" onClick={async () => { setConfirmId(null); const ok = await restoreLocalSnapshot(sn.id); props.setMsg(ok ? "Safety copy restored. Your data from just before is kept as a new safety copy." : "That safety copy could not be read."); await load(); props.onChanged(); }}>Yes, go back</button> <button type="button" class="mini" onClick={() => setConfirmId(null)}>Cancel</button></span>
          ) : (
            <button type="button" class="mini" data-testid="safety-restore" onClick={() => setConfirmId(sn.id)}>Go back to this</button>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------------- More: collapsible sections (UI simplify 2026-11-24) ----
// The More tab had grown into one long scroll (account, car, backup,
// routes, about). Same sections, same features — each now folds shut,
// and the open/closed choice is remembered on this device. The h2 wraps
// the toggle button so the section title stays a real heading (the
// sync-auth test pins "Account & sync" as a heading).
function MoreSection(props: { title: string; testId: string; summary?: string; defaultOpen?: boolean; forceOpen?: number; children: any }) {
  const [open, setOpen] = useState(() => {
    try {
      const v = localStorage.getItem(`carapp.more.${props.testId}`);
      return v === null ? (props.defaultOpen ?? false) : v === "1";
    } catch { return props.defaultOpen ?? false; }
  });
  // The app-bar "Not backed up" chip opens and scrolls to Account.
  const secRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!props.forceOpen) return;
    setOpen(true);
    window.setTimeout(() => secRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }, [props.forceOpen]);
  const toggle = () => {
    setOpen((o) => {
      const n = !o;
      try { localStorage.setItem(`carapp.more.${props.testId}`, n ? "1" : "0"); } catch { /* ignore */ }
      return n;
    });
  };
  return (
    <section ref={secRef as any}>
      <h2 class="more-sec-h">
        <button type="button" class="route-toggle" data-testid={props.testId} aria-expanded={open} onClick={toggle}>
          <span>{props.title}</span>
          {props.summary && <span class="route-summary">{props.summary}</span>}
          <span class="chev" aria-hidden="true"><Chevron open={open} /></span>
        </button>
      </h2>
      {open && props.children}
    </section>
  );
}

function MoreScreen(props: { settings: SettingsRow | null; seedCount: number; onChanged: () => void; setTab: (t: any) => void; authUser: { uid: string; email: string | null } | null; syncStatus: string; onSyncNow: () => Promise<void>; sync: AutoSyncState | null; nowTick: number; focusAccount: number; hasData: boolean }) {
  const [routes, setRoutes] = useState<any[]>([]);
  const [placeNames, setPlaceNames] = useState<Map<string, string>>(new Map());
  const [overrides, setOverrides] = useState<any[]>([]);
  const [routeQ, setRouteQ] = useState("");
  const [msg, setMsg] = useState("");
  const [confirmHideId, setConfirmHideId] = useState<string | null>(null);
  const [updateCheck, setUpdateCheck] = useState<"idle" | "checking" | "latest" | "found" | "downloading" | "timeout" | "unsupported">("idle");
  // Odometer readings (2026-11-24): drafts saved on blur (same no-re-stamp
  // rule as petrol — an unchanged value writes nothing).
  const [odoGiven, setOdoGiven] = useState("");
  const [odoLatest, setOdoLatest] = useState("");
  const odoInit = useRef(false);
  useEffect(() => {
    if (!odoInit.current && props.settings) {
      odoInit.current = true;
      if (props.settings.odoGivenKm != null) setOdoGiven(String(props.settings.odoGivenKm));
      if (props.settings.odoLatestKm != null) setOdoLatest(String(props.settings.odoLatestKm));
    }
  }, [props.settings]);
  const saveOdo = async (which: "given" | "latest") => {
    const raw = which === "given" ? odoGiven : odoLatest;
    const v = raw.trim() === "" ? null : parseInput(raw);
    if (v !== null && v < 0) return; // invalid: leave the stored value alone
    const cur = which === "given" ? props.settings?.odoGivenKm ?? null : props.settings?.odoLatestKm ?? null;
    if (v === cur) return;
    const patch: any = which === "given"
      ? { odoGivenKm: v, updatedAt: new Date().toISOString() }
      : { odoLatestKm: v, odoLatestSetOn: v !== null ? todayISO() : null, updatedAt: new Date().toISOString() };
    await db.settings.update("app", patch);
    props.onChanged();
  };

  // Routes in the seed carry destination IDs (e.g. "osm-10017556567"), not
  // names — the name lives in places.json. Resolve them here, so the list
  // shows real place names (Kot Haji Nawab, Jawad Avenue, …) instead of IDs.
  const loadRoutes = async () => {
    const [rs, ps, ovs] = await Promise.all([loadSeedRoutes(), loadPlaces(), db.routeOverrides.toArray()]);
    setRoutes(rs);
    setPlaceNames(new Map(ps.map((p: any) => [p.id, p.name])));
    setOverrides(ovs);
  };
  useEffect(() => { loadRoutes(); }, []);
  useEffect(() => onUndone(() => { void loadRoutes(); }), []);

  const nameOf = (id: string) => placeNames.get(id) ?? "Unnamed place";
  const deletedIds = new Set(overrides.filter((o) => o.deleted).map((o) => o.routeId));
  const visibleRoutes = routes.filter((r) => !deletedIds.has(r.id));
  const hiddenRoutes = routes.filter((r) => deletedIds.has(r.id));

  const doBackup = async () => {
    const b = await buildBackup();
    const { downloadText } = await import("./lib/backup");
    downloadText(`car-backup-${b.exportedAt.slice(0, 10)}.json`, JSON.stringify(b, null, 2), "application/json");
    await db.settings.update("app", { lastBackupAt: new Date().toISOString() });
    setMsg("Backup downloaded. Save it somewhere safe (Google Drive / WhatsApp).");
    props.onChanged();
  };

  const doShare = async () => {
    const r = await shareBackup();
    await db.settings.update("app", { lastBackupAt: new Date().toISOString() });
    setMsg(r === "shared" ? "Backup shared from the Android share sheet." : "Share sheet not available — backup downloaded instead.");
    props.onChanged();
  };

  const doRestore = async (file: File, mode: "replace" | "merge") => {
    try {
      const data = JSON.parse(await file.text()) as BackupFile;
      const v = validateBackup(data);
      if (!v.ok) { setMsg(`Restore stopped: ${v.error}`); return; }
      if (!confirm(`Restore this backup? Counts: ${JSON.stringify(v.counts)}. Mode: ${mode}. Your current data is auto-saved as a download first.`)) return;
      // Deletes stick (2026-12-13): rows deleted AFTER this backup stay
      // deleted unless the owner explicitly brings them back.
      const gone = await deletedRowsInBackup(data);
      const includeDeleted = gone.length > 0 && confirm(`This backup has ${gone.length} item${gone.length === 1 ? "" : "s"} you deleted later. Bring ${gone.length === 1 ? "it" : "them"} back too?\n\nOK = bring back · Cancel = keep deleted`);
      const r = await applyBackup(data, mode, { includeDeleted });
      setMsg(`Restore done. Counts verified — check Trips and Expenses.${r.skippedDeleted ? ` ${r.skippedDeleted} item${r.skippedDeleted === 1 ? "" : "s"} you deleted later stayed deleted.` : ""} A safety copy of your data from before is kept below.`);
      props.onChanged();
    } catch (e) { setMsg(`Restore failed: ${String(e)}`); }
  };

  const lastBackup = props.settings?.lastBackupAt ? props.settings.lastBackupAt.slice(0, 10) : null;
  const backupAge = daysSince(lastBackup);
  const backupFresh = lastBackup !== null && backupAge !== null && backupAge < 7;
  const cloudView = props.sync ? statusView(props.sync, props.nowTick, { hasData: props.hasData }) : null;
  const cloudCurrent = !!props.authUser && !!props.sync?.lastSyncAt && props.nowTick - Date.parse(props.sync.lastSyncAt) < 7 * 86400000;

  const shownRoutes = visibleRoutes.filter((r) => !routeQ || `${nameOf(r.from)} ${nameOf(r.to)}`.toLowerCase().includes(routeQ.toLowerCase())).slice(0, 30);

  // Hide a seed route: a soft-delete override (the seed itself is never
  // touched). Hidden routes stay restorable below.
  const hideRoute = async (r: any) => {
    announceUndo(await putWithUndo("routeOverrides", { routeId: r.id, fromId: r.from, fromName: nameOf(r.from), toId: r.to, toName: nameOf(r.to), km: r.km, source: `Hidden by user ${todayISO()}`, deleted: true, updatedAt: new Date().toISOString() }, "Route hidden"));
    setConfirmHideId(null);
    setMsg("Route hidden. You can restore it from Hidden routes below.");
    await loadRoutes();
  };
  const restoreRoute = async (r: any) => {
    const ov = overrides.find((o) => o.routeId === r.id);
    if (ov) await putSynced("routeOverrides", { ...ov, deleted: false, source: `Restored by user ${todayISO()}`, updatedAt: new Date().toISOString() });
    else { await db.routeOverrides.delete(r.id); await recordDelete("routeOverrides", r.id); }
    setMsg("Route restored.");
    await loadRoutes();
  };

  return (
    <main>
      <MoreSection title="Account & sync" testId="more-account" defaultOpen forceOpen={props.focusAccount} summary={props.authUser ? `Signed in as ${props.authUser.email}` : undefined}>
        <AccountSection authUser={props.authUser} syncStatus={props.syncStatus} onSyncNow={props.onSyncNow} sync={props.sync} nowTick={props.nowTick} hasData={props.hasData} />
      </MoreSection>
      <MoreSection title="Car" testId="more-car" defaultOpen summary={`Given ${fmtDateShort(props.settings?.carGivenOn ?? DEFAULT_CAR_GIVEN_ON)}`}>
      <div class="backup-card">
        <label class="field"><span>Car given to the driver on</span>
          <input type="date" data-testid="car-given-on" value={props.settings?.carGivenOn ?? DEFAULT_CAR_GIVEN_ON} onChange={async (e) => { const v = (e.target as HTMLInputElement).value; if (!v) return; await db.settings.update("app", { carGivenOn: v, updatedAt: new Date().toISOString() }); props.onChanged(); }} />
        </label>
        <InfoTip label="Why this date matters"><p class="hint">Your month and week run from this day (24th → 23rd), not the calendar month. Change it only if the car was given on a different day.</p></InfoTip>
        <NumField label="Reading when given" value={odoGiven} onChange={setOdoGiven} onBlur={() => saveOdo("given")} testId="odo-given" suffix="km" />
        <NumField label="Latest reading" value={odoLatest} onChange={setOdoLatest} onBlur={() => saveOdo("latest")} testId="odo-latest" suffix="km" />
        {props.settings?.odoLatestSetOn && <p class="hint">Latest reading noted on {props.settings.odoLatestSetOn}.</p>}
        <InfoTip label="What the readings do"><p class="hint">The meter readings drive the Summary card: total km, total deal, the rate the deals actually achieved, and the saving at the intended rate.</p></InfoTip>
      </div>
      </MoreSection>
      <MoreSection title="Backup & restore" testId="more-backup" summary={cloudView && props.authUser ? `Cloud: ${cloudView.chip}` : lastBackup ? `Last backup: ${lastBackup}` : "No backup yet"}>
      <div class="backup-card">
        {/* 2026-12-13: the live app showed only the FILE date ("Last backup:
            2026-12-07") while the account was syncing every few seconds.
            Now the cloud backup time comes first; the file copy is the
            optional extra. */}
        {props.authUser && cloudView && <div class={`sync-status-line tone-${cloudView.tone}`} data-testid="cloud-backup-line"><span class="sync-dot" aria-hidden="true" />Cloud backup: {cloudView.text}</div>}
        <div class="backup-status"><span class={backupFresh || cloudCurrent ? "status-dot ok-dot" : "status-dot warn-dot"} aria-hidden="true" />{props.authUser ? "File backup" : "Last backup"}: {lastBackup ?? "never"}</div>
        {!backupFresh && cloudCurrent && <p class="hint">Your account backup is current. A downloaded file is optional extra safety.</p>}
        {!backupFresh && !cloudCurrent && <div class="backup-strip">{lastBackup === null ? "No backup yet — clearing browser data or uninstalling can delete your records." : `Last backup is ${backupAge} days old — keep a fresh copy outside this phone.`}</div>}
        <p class="hint">Storage persistence: {props.settings?.persistenceGranted === true ? "granted by the browser" : props.settings?.persistenceGranted === false ? "NOT granted — the browser may clear data under storage pressure" : "unknown (not checked yet)"}.</p>
        <div class="row"><button type="button" class="primary" onClick={doBackup}>Download backup (JSON)</button><button type="button" onClick={doShare}>Share backup (Drive / WhatsApp)</button></div>
        <button type="button" onClick={async () => { await exportCsv("trips"); await exportCsv("expenses"); }}>Export CSVs</button>
        <label class="field"><span>Restore from backup file</span>
          <input type="file" accept="application/json,.json" onChange={async (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) await doRestore(f, "replace"); }} />
        </label>
        <p class="hint">Restore replaces this phone's data with the backup file. Your current data is saved as a download first, so nothing is lost.</p>
        <SafetyCopies onChanged={props.onChanged} setMsg={setMsg} />
      </div>
      </MoreSection>
      {msg && <Toast msg={msg} clear={() => setMsg("")} />}
      <MoreSection title="Saved routes" testId="more-routes" summary={`${props.seedCount} routes`}>
      <p class="hint">Seed routes are read-only — your edits survive app updates.</p>
      <input type="text" aria-label="Search routes" placeholder="Search routes…" value={routeQ} onInput={(e) => setRouteQ((e.target as HTMLInputElement).value)} />
      <div data-testid="saved-routes-list">
      {shownRoutes.map((r) => (
        <article class="card" key={r.id}>
          <b>{nameOf(r.from)} → {nameOf(r.to)}</b> · {r.km} km<br />
          <small>Source: {r.source}, checked {r.fetched_at}{r.verified_km ? ` · second source (Valhalla): ${r.verified_km} km (${r.deviation_pct}% different)` : ""}</small>
          {r.flag && <div class="warn">{r.flag}</div>}
          <div class="row">
          <button type="button" onClick={async () => {
            const v = prompt(`Edit km for ${nameOf(r.from)} → ${nameOf(r.to)} (current ${r.km} km). Enter the real road km:`);
            const n = v === null ? null : parseInput(v);
            if (n === null || n <= 0) return;
            await putSynced("routeOverrides", { routeId: r.id, fromId: r.from, fromName: nameOf(r.from), toId: r.to, toName: nameOf(r.to), km: n, source: `User override, edited ${todayISO()}`, deleted: false, updatedAt: new Date().toISOString() });
            setMsg("Route override saved. Seed route unchanged.");
            await loadRoutes();
          }}>Edit km</button>
          <button type="button" class="mini danger" data-testid="delete-route" onClick={() => hideRoute(r)}>Delete</button>
          </div>
        </article>
      ))}
      </div>
      {hiddenRoutes.length > 0 && (
        <details data-testid="hidden-routes">
          <summary>Hidden routes ({hiddenRoutes.length})</summary>
          {hiddenRoutes.map((r) => (
            <article class="card" key={r.id}>
              <b>{nameOf(r.from)} → {nameOf(r.to)}</b> · {r.km} km<br />
              <button type="button" class="mini" data-testid="restore-route" onClick={() => restoreRoute(r)}>Restore</button>
            </article>
          ))}
        </details>
      )}
      </MoreSection>

      <h2>About</h2>
      <div class="about">
        <p><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6z" /></svg>© OpenStreetMap contributors. Places and road distances: OpenStreetMap data via Nominatim, OSRM and Valhalla (Nov 2026). Coverage: {placeNames.size} places, {props.seedCount} routes. Tolls: 6 of 81 plazas verified (Rs 100, eff. 10 Jul 2026); others show "Fare not verified". Missing place? Add it as a custom place from the Quote screen and enter km manually.</p>
        <p>App version {APP_VERSION} · Build <span data-testid="build-stamp">{formatBuildStamp(buildTimeISO())}</span> · Schema v{SCHEMA_VERSION} · Works fully offline. An account is optional — only if you want your data on more than one device (sync). No tracking.</p>
        <p>
          <button type="button" className="mini" data-testid="check-update" disabled={updateCheck === "checking"} onClick={async () => {
            if (!("serviceWorker" in navigator)) { setUpdateCheck("unsupported"); return; }
            setUpdateCheck("checking");
            // Always finishes (2026-12-13): up to date / ready / downloading / timeout.
            const r = await checkForUpdate();
            setUpdateCheck(r === "ready" ? "found" : r === "downloading" ? "downloading" : r === "timeout" ? "timeout" : r === "unsupported" ? "unsupported" : "latest");
          }}>Check for update</button>{" "}
          {updateCheck === "checking" && <span data-testid="check-update-status">Checking for update…</span>}
          {updateCheck === "latest" && <span data-testid="check-update-status">You're up to date — you are on the latest version.</span>}
          {updateCheck === "downloading" && <span data-testid="check-update-status">A new version is downloading — a "new version is ready" bar appears by itself when it's done.</span>}
          {updateCheck === "timeout" && <span data-testid="check-update-status">Couldn't check right now — the internet looks slow. Try again in a minute.</span>}
          {updateCheck === "unsupported" && <span data-testid="check-update-status">Updates are not available in this browser — open the link in Chrome.</span>}
          {updateCheck === "found" && <span data-testid="check-update-status">Update ready — a new version is ready. <button type="button" className="mini" data-testid="check-update-now" onClick={applyServiceWorkerUpdate}>Reload</button></span>}
        </p>
      </div>
    </main>
  );
}
