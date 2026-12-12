# Car Calculator — Gap analysis: v1.0.1 (shipped) vs REVISION v2 spec

Date: 2026-11-10 ~11:00 PKT. Method: read the actual shipped code and seed data
(`src/App.tsx`, `src/lib/calc.ts`, `src/lib/db.ts`, `src/lib/search.ts`,
`src/lib/routes.ts`, `public/data/places.json`, `public/data/routes-seed.json`,
`data/COVERAGE.md`, `README.md`, `AUDIT.md`), counted real rows, ran the v2
test vectors through the v1 formula by hand. Nothing in this file is from
memory. The user sent the v2 spec twice (05:55 and 05:56 PKT, 2026-11-10) —
treated as one job.

Live state: v1.0.1 is LIVE at https://rehan0317.github.io/rehan-car-calculator/
(verified 2026-11-10 ~10:42 PKT, icons uploaded ~10:45 PKT). Tests re-verified
2026-11-09 ~23:57 PKT: Vitest 33/33, Playwright 26/26 (AUDIT.md §5).

## Verdict table

| Spec § | Item | Status | Evidence |
|---|---|---|---|
| A | Remove separate car-settings screen | MISSING | Settings screen still exists (`MoreScreen`, App.tsx:534 "Settings — car & rates": name, avg km/L, petrol, rate/km, rateHistory). Quote empty-state still says "go to More → Settings" (App.tsx:209). |
| A | Car selector chip (default "GLI"), tiny sheet name + avg only | MISSING | Car is a full `<select>` dropdown (App.tsx:236+); no chip, no sheet. No "GLI" default exists. |
| A | Petrol price + rate/km on Quote screen, remembered, "as of <date>" | PARTIAL | The three NumFields DO live on the Quote screen already (App.tsx:236–244: Petrol, Average, Rate) and pre-fill from the selected car; petrol "set on <date> (N days old)" + amber >7d warning exists in More/Settings (App.tsx:542, db.ts:24). What is missing: the v2 rule "no separate car-settings screen" and an "as of" label ON the Quote screen itself. |
| A | Nav Quote \| Trips \| Expenses \| Settlement \| More | DONE | Already exactly this (App.tsx:98–102; "Settle" label for Settlement). No dashboard/onboarding. |
| B | Result card, exactly 7 lines, sticky | CHANGED | v1 card shows 6 lines (App.tsx:253–258): Total distance, Fuel "8.33 L · Rs 2,250" (litres+cost combined in ONE line), Other expenses, Customer rent, Total quote, Estimated saving. Missing: standalone Toll line, standalone Fuel-needed (litres) line. "Other expenses" line must go. Not sticky. |
| B | Toll row "N plazas – Rs X", Include/Exclude switch, per-plaza breakdown tap | MISSING | Toll is one manual number field ("Toll Rs", App.tsx:244) + "Bill toll to customer" checkbox (App.tsx:247). No plaza data anywhere: 0 of 202 seed routes carry any toll field (counted). |
| B | v2 formula: saving is toll-invariant | CHANGED | v1 `calcQuote` (calc.ts:106–114): `saving = rent − fuel − otherExpenses`, toll counts as expense when NOT billed. Hand-run v2 vectors: one-way toll-included 250 → total 6,250 ✓, saving 3,750 ✓ (only when "bill toll" is ON); toll EXCLUDED → total 6,000 ✓ but saving 3,500 ✗ (v2 wants 3,750); two-way → v1 never doubles toll (single manual number), so total 12,250 ✗ (v2 wants 12,500) unless the user types 500 by hand. v2 convention (toll in both bill and cost, so it cancels in saving) must replace the v1 convention, and the README convention note must be rewritten. |
| B | "+ Extra cost" collapsed by default | MISSING | "Other Rs" is a always-visible field (App.tsx:245); no collapsed extra-cost link. Flat-rent override exists and can stay (v2 does not forbid it, but it is a control that changes a number — keep). |
| C | Places: whole Sahiwal district + 60–80 km buffer (Okara, Pakpattan, Khanewal, Vehari, TTS, Faisalabad border) + hubs | PARTIAL | Seed = 123 places (21 city, 7 town, 89 village, 2 hamlet, 3 suburb, 1 airport). By area: Chichawatni 49, Okara 25, Pakpattan 15, Sahiwal 12 (COVERAGE.md). Khanewal, Vehari, Toba Tek Singh, Faisalabad-border villages: ZERO. Lahore/Islamabad/Faisalabad/Multan villages were never fetched — full `fetch_villages.py` failed twice on Overpass 502 "at capacity" (AUDIT.md §5, killed by SIGTERM at ~7 min). |
| C | Second dataset merged (GeoNames / HDX) + dedupe | MISSING | Sources are Nominatim + Overpass only (places.json `source: "Nominatim/OSM"` on every row). No second dataset, no dedupe step. |
| C | Place model: Urdu name, tehsil/district, aliases | MISSING | 0 of 123 places have a Urdu-script name; 0 have a tehsil/district value (all blank); only 4 of 123 have any alias (e.g. Chichawatni: "Chicha Watni"). No "Add popular name" action; no user-alias table (only `placesCustom` for whole custom places, db.ts:158–170). |
| C | Search: number-only "112", instant, most-used first | PARTIAL | Fuzzy/normalised search exists and handles "chak 123 9L" / "123/9-L" (search.ts, search.test.ts; <100 ms claim unit-tested). Most-used-first ordering: NOT implemented. Alias search works only for the 4 places that have aliases. |
| C | Coverage report with real % | PARTIAL | `data/COVERAGE.md` exists with honest counts and "We do NOT claim all villages included". Missing: per-tehsil counts, census/official expected-count comparison, real coverage %. |
| D | Precomputed OSRM road km, Chichawatni → every place + hub↔hub | DONE (for current 123) | 202 routes, OSRM primary, `fetched_at: 2026-11-09`, source/engine/date stored per route. Other pairs: live lookup when online + manual entry already exists (`liveLookupKm`, App.tsx:160). Per-route km editable as overrides, never overwritten (routeOverrides table). |
| D | Cross-check ≥40 routes vs second source, log >10% in AUDIT.md | PARTIAL | 32 routes verified vs Valhalla (not 40); 9 deviations >10% already logged in COVERAGE.md/AUDIT.md (Sargodha 67%, Jhang 71%, Lahore Airport 20%…). Need ≥8 more cross-checks; the 9 flagged routes still await the user's odometer check. |
| E | Toll plazas from route geometry × OSM toll booths + official NHA tariff (Car class), per-plaza fare_out/fare_back, tariff date, source URL | MISSING — biggest work item | No plaza table, no tariff fetch attempted, no fare anywhere in the codebase or seed. Motorway entry/exit-pair pricing: not present. "Fare not verified – enter" state: not present. This is a fresh data pipeline (Overpass toll booths + NHA tariff source), not a UI tweak. |
| F | Expenses quick-add + list + period total, no trip fuel/toll double count | DONE | Quick-add (date, car, category, amount, note) + list + period total exist; double-count guard `findDoubleCountedIds` + UI block exists (calc.ts:155+). |
| F | Settlement: driver name (typed once, saved), period Week/Month/Custom, % saved per driver (default 30%), one clear result card, immutable snapshot, History collapsed | PARTIAL | Formula DONE: net-based %, driver+owner = net exactly, negative-net warning, immutable snapshot, overlap warning, "Driver % applies to NET" note (calc.ts:125–150, App.tsx:335–440). Missing: driver name is typed fresh every time (not saved/remembered); % is one global `settings.driverPct`, NOT saved per driver and has no 30% default (`driverPct: null`, db.ts:220); no collapsed "History" section (saved list renders inline). Result card already shows the v2 lines (income, trip fuel, trip toll, net, driver, owner). |
| G | Unit tests for every v2 vector; Playwright 360×640 + 320×568; screenshots every screen; migration from populated v1 DB; backup/wipe/restore E2E; top-15 wrong-quote audit | PARTIAL | Vitest 33/33 + Playwright 26/26 pass (both projects, re-verified 2026-11-09 ~23:57 PKT) — but v2 vectors (toll include/exclude, two-way toll doubling, toll-invariant saving) are NOT in `calc.test.ts` yet. Migration v1→v2 on a populated DB IS tested (db.test.ts); the v2 spec needs a NEW migration (schema v4) from the shipped v1.0.1 DB (Dexie schema v3) — new tables needed: tollPlazas, routeTolls, userAliases, drivers; TripRow needs toll-breakdown fields. Top-15 audit: v1 AUDIT.md has a 15-item hostile list (§4, items 1–15); it must be re-run against v2 risks (wrong toll, wrong plaza, stale tariff). E2E viewports: the 320×568 project EXISTS (`small320` in playwright.config.ts); the other project is Pixel 5 (393×851), so an exact 360×640 viewport project is still missing. |
| H | Final report (Roman Urdu): item \| PASS/FAIL/UNVERIFIED, coverage, toll status, cross-checks, UI changes, update-without-data-loss steps, what does not work | NOT STARTED | v1 README + AUDIT.md are in English and cover v1. The v2 report must be written fresh in simple Roman Urdu after the build. |

## What v2 must NOT break (from the shipped v1.0.1)

- User data lives in IndexedDB (Dexie schema v3) on the installed PWA. A v2
  schema change needs a tested v3→v4 migration on a populated DB, exactly
  like the tested v1→v2 migration in `src/lib/db.test.ts`. Backup/restore
  (JSON + checksum, CSV export) must keep working through the migration.
- The 9 Valhalla-deviation routes (COVERAGE.md) still say "VERIFY WITH
  ODOMETER" — v2 must not silently replace their km with a new fetch.
- "Load sample values" (270/12/60) is TEST ONLY and labelled SAMPLE — v2 test
  vectors reuse the same numbers; they must never become defaults.
- Quote screen must still never show driver % (v1 E2E-tested); v2 repeats this.

## Hardest / riskiest parts (in order)

1. **Toll data (§E)** — entirely new: find the official NHA/M-NHA Car-class
   tariff source, fetch it, map plazas to routes by geometry. If the tariff
   cannot be fetched, the spec forbids guessing — those routes ship as
   "Fare not verified – enter" and the report must list them.
2. **Place coverage (§C)** — Overpass is flaky (502 at capacity twice;
   full script SIGTERM at ~7 min). Split per hub, retry when quiet, add the
   second dataset; never claim 100%.
3. **Formula change (§B)** — saving becomes toll-invariant; the v1 "bill toll"
   checkbox semantics change. Every saved trip's stored `estimatedSaving`
   was computed under v1 rules — decide and document whether old trips are
   recomputed or left as snapshots (trips store a rates snapshot by design).
4. **UI simplification (§A)** — delete the Settings screen and move its
   fields; the car row still stores petrol/rate history, so the data model
   needs a home for "petrol as of <date>" on the Quote screen.

## Suggested build order

1. §B formula + result card + toll row UI (toll data stubbed as "not verified").
2. §A UI simplification (chip + sheet, delete Settings screen, "as of" labels).
3. §F settlement gaps (saved drivers, per-driver %, collapsed History).
4. §C places expansion + second dataset + user aliases + coverage report.
5. §D cross-checks to ≥40.
6. §E toll pipeline (last — it depends on §D routes being final).
7. §G tests + screenshots + top-15 audit; §H Roman Urdu report.
8. Deploy to the live GitHub Pages site (gh-pages branch) — installed PWA
   updates on next launch; verify no data loss on the real installed app.

## Open questions for Rehan (do not guess)

- Toll tariff source: is there an official NHA tariff page/PDF he already
  uses, or should the fetch use whatever NHA publishes publicly?
- Old trips: recompute their saving under the v2 formula, or keep v1 numbers
  as snapshots?
- "GLI" as default car: confirm the car name and its real avg km/L (never
  invent — the spec names GLI but gives no km/L).
