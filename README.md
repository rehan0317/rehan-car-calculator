# Car Calculator — Chichawatni (offline-first rent-a-car calculator)

English UI. Android phone, small screen, slow or no internet.
Core job: customer asks "Chichawatni to X, how much?" — owner gets a quote
in under 10 seconds and 4 taps or fewer.

**Thinking:** Gemini 4 Argon via OpenRouter (curl workaround — `think.py`'s
urllib hangs on this VM; see `~/workspace/thinking-model/curl_think.py`) —
log `~/workspace/thinking-model/calls/20261109-230050-car-app-plan.json`
(response cut at token limit 1200, items 1–9 of the hostile list received;
items 10–15 completed by the QA pass in `AUDIT.md`).

## 0. Capability check (run 2026-11-09, sandbox)

| Check | Result |
|---|---|
| Internet (curl) | YES — example.com, npm registry, OSRM, Overpass, Nominatim, Valhalla all reachable |
| Node / npm | Node v24.22.1, npm 10.9.4 — YES |
| JDK / Android SDK / Gradle | **NO — `java`, `gradle`, `sdkmanager` not installed, no Android SDK anywhere. APK build was NOT possible here.** See "Platform decision" |
| Headless Chromium / Playwright | YES — Playwright browsers cached (chromium-1243/1254); `npx playwright test` runs |
| Routing / geocoding | OSRM demo server YES (route works), Valhalla demo YES (second source), Nominatim YES (1 req/s, UA set), Overpass YES but flaky — returned 502 "at capacity" for ~1 hour, then 200 again |

## Platform decision (5 lines, as required)

1. Preferred APK (Capacitor, signed) was **not buildable in this sandbox**:
   no JDK, no Android SDK, no emulator; installing the full toolchain here
   was judged out of scope for one session and the emulator test would still
   be impossible.
2. Fallback shipped: **installable PWA** — manifest, service worker precaching
   the full app shell + seed data (12 entries, 32,024 KiB in v2), maskable icons.
3. Install needs internet **once** (first load caches everything); after that
   it opens offline, no login, no CAPTCHA, no splash over 1s.
4. Data lives in IndexedDB for this origin — clearing browser data or
   uninstalling the PWA can delete records (the app warns about this and
   pushes a 7-day backup banner).
5. Hosting: **not yet deployed** — no GitHub/Cloudflare/Netlify account was
   connected in this sandbox, so there is no live URL yet. `dist/` is built
   and ready to deploy free (GitHub Pages / Cloudflare Pages / Netlify,
   $0, static, permanent while the account exists). Deploy steps in
   `docs/INSTALL-ANDROID.md`. This is marked UNVERIFIED until a real URL
   is fetched with a clean client.

## Stack

TypeScript + Vite + Preact + Dexie (IndexedDB, schema v4, tested migration)
+ Vitest + Playwright + vite-plugin-pwa. No runtime CDN, no Google Fonts,
no analytics — everything is bundled locally. All money maths lives in ONE
pure module, `src/lib/calc.ts` (no UI imports). Money = whole PKR, litres to
2 decimals, round half up only at the final PKR amount.

## Calculation spec — v2 (spec section B, implemented + tested)

- `total_km = one_way_km x (return ? 2 : 1)` — auto-filled, editable, override flagged.
- `fuel_litres = total_km / avg_kmpl` (exact float); `fuel_cost = round(fuel_litres x petrol_price)`.
  Rounding litres first would give Rs 4,501 instead of Rs 4,500 on the test vector — tested.
- `rent = rate_per_km x total_km`.
- `toll = toll_out + (return ? toll_back : 0)`, or 0 if Excluded. Toll is paid
  at the plaza by the owner and recovered in the bill, so it appears in BOTH
  `total_bill = rent + toll` and `my_cost = fuel_cost + toll + extra`, and
  cancels out of `saving = total_bill - my_cost`. Exclude removes toll from
  every total. Plazas with no published fare carry the owner's Rs 100
  estimate (2026-11-11): shown as "Estimate Rs 100" per plaza and
  "Toll (estimate)" on the row, result card and sheet totals — the bill
  INCLUDES the estimate, never dressed up as verified. "Fare not
  verified" now appears only where a plaza has neither a verified fare
  nor an estimate (none in the seed); a route with 0 plazas shows
  "No toll plazas" and Toll Rs 0.
- Quote screen NEVER shows driver % or settlement (E2E-tested). No car name
  anywhere in the UI (one car only; only average km/L is remembered).
- Settlement (separate screen, owner's hisaab): fields Total deal (Rs, optional),
  Fuel (Rs), Other expenses (Rs, toll + other), Saving (Rs — auto = total −
  expenses, but directly enterable; a typed saving wins). `driver_share =
  floor(saving x pct)`; `owner_share = saving - driver_share` (sums exactly).
  Percent is on SAVING, never the total deal. Live auto-calc as he types;
  % quick-pick 20/30/40/50 + custom number; per-driver % remembered.
  Total/fuel/other prefill from the period's unsettled trips/expenses and
  never clobber a typed value. Negative saving: warning, driver 0 by default.
  Filters: week (Mon–Sun), month, custom range, driver. Save = immutable
  snapshot (period + total + expenses + saving + % + shares); reopening
  shows the snapshot and flags "Source data changed since saved —
  Recalculate?" when source trips changed. Overlap warning for the same
  driver. Double-count guard: `findDoubleCountedIds` + UI block.

Test vectors (in `src/lib/calc.test.ts`, all passing):
- Quote v2: 100 km one-way, return, 12 km/L, Rs 270/L, Rs 60/km, toll Rs 250 →
  200 km, fuel Rs 4,500, rent Rs 12,000, toll Rs 500, total bill Rs 12,500,
  saving Rs 7,500. Toll excluded one way: toll 0, total bill Rs 6,000,
  saving Rs 3,750. (v1 vector kept in the same file for back-compat.)
- Settlement: income 50,000, fuel 12,000, other 3,000 → net 35,000;
  30% → driver 10,500, owner 24,500. Manual: total 20,000, fuel 5,000 →
  saving 15,000; 40% → driver 6,000, owner 9,000. Saving typed directly
  (no total) gives the same split; % change re-computes live (15,000 at
  30% → driver 4,500, owner 10,500).
- Owner vector, Lahore (Google Maps 241 km one-way, 2026-11-11): rate
  43/km, petrol 350/L, avg 12 km/L, 5 plazas × Rs 100 estimate →
  two-way 482 km, fuel Rs 14,058, rent Rs 20,726, toll Rs 1,000, bill
  Rs 21,726, saving Rs 6,668; one-way 241 km, toll Rs 500, bill
  Rs 10,863, saving Rs 3,334.

## Routes & geo data

- `scripts/fetch_routes.py` — Nominatim coords (1 req/s, UA per policy) +
  OSRM road distances + Valhalla second-source check. Output:
  `public/data/places.json`, `public/data/routes-seed.json` (raw responses in
  `data/raw/`).
- `scripts/fetch_villages_trimmed.py` — Overpass villages around Chichawatni +
  Sahiwal/Okara/Pakpattan (the full `scripts/fetch_villages.py` stalled on
  Islamabad: Overpass 502 at capacity; re-run it when Overpass is quiet to
  add Lahore/Islamabad/Faisalabad/Multan villages), then OSRM
  Chichawatni → every village and hub → its nearby villages.
- Seed data (v2, 2026-11-10): **17,328 places** (45 city, 101 town, 16,678 village,
  165 hamlet, 338 suburb, 1 airport) and **27,960 routes** (Chichawatni → every
  place, hub ↔ hub). Full counts in `data/COVERAGE.md`. Tolls: 81 OSM plazas,
  6 with a verified official Car fare (Rs 100, N-5, eff. 2026-07-10) and 75
  with the owner's Rs 100 estimate (2026-11-11) — 81/81 carry a fare, zero
  remain "Fare not verified" (research + per-plaza notes in
  `data/TOLL-SOURCES.md` §13). Routes with plazas: 20,548 (6,289
  all-verified, 14,259 any-estimated). Motorway full-corridor tables are deliberately NOT
  applied to route totals (routes join motorways part-way; entry/exit not
  established) — see `data/COVERAGE.md`. 10 hub km are Google Maps
  recommended distances (2026-11-11, owner's order): Lahore 241,
  Lahore Airport 260, Islamabad 448, Multan 138, Faisalabad 143,
  Rawalpindi 450, Sargodha 224, Arifwala 62.6, Jhang 92.5, Sheikhupura
  231 (one-way km; rest OSRM).
- Seed routes are READ-ONLY. User edits go in the `routeOverrides` table
  (keyed by route ID), so app updates never overwrite them. Edit / add /
  duplicate (via custom place + manual km) / soft-delete supported.
  Every route shows "Source: OSRM, checked 2026-11-09" or "Manual, edited …"
  (the 10 Google Maps hub routes show "Source: Google Maps, checked
  2026-11-11").
- Straight-line (haversine) is a sanity check only — never a quote value.
  Road/straight ratio > 2.0 is flagged.
- Coverage: see `data/COVERAGE.md` (counts per hub/category, routing failures,
  Valhalla deviations > 10% — 17 routes flagged "VERIFY WITH ODOMETER", 9 from
  v1 + 8 new in v2; cross-check table in `data/CROSSCHECK-v2.md`).
- Search: normalised prefix + fuzzy, handles "chak 123 9L" / "123/9-L",
  number-only input ("112" finds Chak 112/12L), < 100 ms per keystroke over
  17,328 places once the index is built (unit-tested on the real seed;
  one-time index build measured separately). Every picker row shows the
  place's tehsil + district ("Tehsil Chichawatni, Sahiwal") so same-named
  villages can be told apart; the selected From/To shows it too. Tehsil
  or district is never invented — where the seed lacks one, only the other
  is shown (2 places lack a tehsil, 1,358 lack a district).

## Storage & backup

- Every change writes to IndexedDB immediately in a transaction. No save button.
- `navigator.storage.persist()` is requested on first load; the result is
  shown in Settings.
- Schema v4 with a tested migration (v3 → v4 on a populated DB, `src/lib/db.test.ts`:
  zero row loss, old trips byte-identical, new tables start empty).
- Manual JSON backup (`schemaVersion`, `appVersion`, checksum) + per-table CSV
  (UTF-8 BOM). Export via download AND Web Share API.
- Restore: validates file + checksum, previews counts, Replace/Merge,
  auto-snapshots current data as a download first, verifies counts.
- Google Drive: **NOT configured, NOT tested with a real account.**
  No OAuth Client ID exists. The Drive button is shipped DISABLED with the
  exact blocker text: "Not configured: Google OAuth Client ID missing."
  Exact free setup steps (~15 min, owner's Google account) are in
  `src/lib/drive.ts` and `docs/INSTALL-ANDROID.md`. Gmail inbox is not a backup.
- Last-backup date is shown; a banner appears if no backup in 7 days.

## UI

360x640 and 320px wide, base font 16px, tap targets ≥ 48px, numeric keypad
(`inputmode=decimal`), live recalculation. Cold start opens directly on Quote
with From = Chichawatni. Sections: Quote, Trips, Expenses, Settlement,
More (Saved Routes, Backup & Restore, About). No car-settings screen in v2:
one car only, no car name anywhere; petrol price, rate/km and average km/L
live on the Quote screen and are remembered with "as of" dates. Toll is a
row ("N plazas – Rs X", chevron opens the per-plaza breakdown sheet) with an
Include/Exclude switch. The From/To pickers sit in one soft card with a
minimize/expand toggle (chevron): collapsed, only "Route" + the
"Chichawatni → Lahore" summary shows and Total km stays visible and
manually editable — the quote works on manually entered km with no
destination picked. The collapsed/expanded state persists across reloads
(localStorage). Premium feel: soft cards (subtle shadow, larger radius,
airier spacing) on the warm off-white #f7f7f5 background with the muted
deep-green #0b6e4f accent; no red, no harsh colours. Each trip stores a snapshot of the rates used.
First run: empty fields, no defaults — the owner enters his real numbers
once and they are remembered.

## Tests

- `npm test` — Vitest: 61 tests (calc vectors incl. all v2 vectors + the
  Lahore owner vectors, rounding trap, validation,
  settlement property driver+owner=net, double-count, haversine, week range,
  search incl. real-seed 17,328-place timing, v1→v2 and v3→v4 migration, backup checksum + v3 restore, routes-shard merge == seed).
- `npm run build` — `tsc -b && vite build` (PWA precache 13 entries, 24,908 KiB).
- `npx playwright test` — v2 suite (quote, toll sheet, alias search, add place,
  settlement vector, expenses guard, migration, backup round-trip, hostile,
  screenshots at 360×640 and 320×568): see `tests/e2e/` and `AUDIT.md` §7 for
  the current count. E2E runs on Pixel 5 + 360×640 + 320×568.
  Lighthouse 13.6.0 (throttled CPU): Performance 82, Accessibility 100,
  Best practices 100, SEO 91. SW-update test (persistent profile,
  v1.0.0→v1.0.1 rebuild): trip survived — PASS.

## Assumptions

1. No JDK/Android SDK in the sandbox → no signed APK; PWA is the shipped
   install method. Capacitor config for a later APK build is in
   `capacitor.config.ts` (UNVERIFIED — never built).
2. OSRM demo server + Valhalla demo are the routing sources (public, free,
   rate-limited, no SLA). If either is down at build time, seed data is
   whatever was fetched; the app never invents km.
3. Valhalla disagrees with OSRM by >10% on 9 routes (8 cities + 1 village, up to 71% — Sargodha,
   Jhang). OSRM is kept as the seed source (its road/straight ratios are all
   sane 1.04–1.35 and durations sane); the 8 routes are flagged in-app and
   in `data/COVERAGE.md` for odometer verification. See `AUDIT.md`.
4. Nominatim returned the railway-station node for "Chichawatni" first;
   coordinates used are 30.5354804, 72.6903375 (town centre) — verified
   against the town's bounding box.
5. Petrol price, km/L, rate/km are the owner's real numbers — the app ships
   NO defaults. Sample values (270 / 12 / 60) are TEST ONLY, never defaults.
   App version is now 1.0.1; schema v4.
6. Google Drive needs the owner's Google Cloud setup; nothing about Drive
   was tested with a real account.
7. Hosting is not deployed yet (no connected account in the sandbox).
   `dist/` is ready; deploy is 3 commands in `docs/INSTALL-ANDROID.md`.
8. OpenRouter credits were nearly exhausted (402: could afford only 2,736
   tokens at call time). The thinking-model call succeeded via a curl-based
   gateway (`~/workspace/thinking-model/curl_think.py`) because `think.py`'s
   Python urllib hangs on this VM with the proxy env set; the response was
   cut at the 1,200-token cap (hostile items 10–15 finished by the QA pass).
