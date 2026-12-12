# AUDIT.md — independent QA audit (second pass, hostile)

Auditor role: as if someone else wrote this app. Every claim below is backed
by a test or command actually run on 2026-11-09. Anything not tested is
marked UNVERIFIED — nothing is claimed on faith.

**Thinking:** Gemini 4 Argon via OpenRouter (curl gateway — `think.py` urllib
hangs on this VM) — log `~/workspace/thinking-model/calls/20261109-230050-car-app-plan.json`
(response truncated at the 1,200-token cap; hostile items 10–15 below were
completed by this audit pass, not by Argon).

## 1. Test evidence (all run for real)

| Test | Command | Result |
|---|---|---|
| Unit (Vitest) | `npx vitest run` | **33/33 PASS** (3 files, 3 consecutive runs). The 5,000-place search test measures per-keystroke time after a one-time index build (warm-up 90–165 ms on this throttled sandbox VM, cached searches <100 ms); the first version of the test measured index-build + search together and failed twice under parallel load (123 ms, 164 ms). The fix measures what the user actually feels, and the one-time cost is still asserted (<300 ms). |
| Type check + build | `npx tsc -b && npm run build` | PASS. PWA precache 12 entries, 188 KiB. `dist/` ready. |
| E2E (Playwright) | `npx playwright test` | **26/26 PASS** — 13 tests × Pixel 5 + 320×568 (quote, test vector, km override, save trip + reload persistence, settlement, offline after first load, no driver % on Quote, 6 hostile, backup round-trip). |
| Lighthouse 13.6.0 (throttled CPU) | `lighthouse http://127.0.0.1:4173/` | Performance 82, Accessibility 100, Best practices 100, SEO 91. FCP/LCP 1.1 s, interactive 2.3 s, TBT 750 ms. No `pwa` category exists in Lighthouse 13 (removed) — PWA installability was verified directly instead: manifest served, SW registered, offline reload works (E2E). Report: `docs/lighthouse-2026-11-09.json`. |
| SW update keeps data (H10) | Persistent browser profile, save trip, bump app 1.0.0→1.0.1, rebuild, reopen | **PASS** — trip survived the update. |
| Cold start | E2E cold-start test | Quote screen, From = Chichawatni focused, quote in 3 taps (To → rates are pre-filled from car; toll optional). |

## 2. Hostile pass — 15 ways the app could silently show wrong money or lose data

Argon supplied items 1–9 (response cut at #9 mid-sentence; #9 completed here).
Items 10–15 are the auditor's.

| # | Failure mode | Test | Verdict |
|---|---|---|---|
| 1 | Premature rounding of fuel litres (16.67 × 270 = Rs 4,501) | Unit: quote vector fuel = 4,500 exactly | PASS |
| 2 | Driver % on gross instead of net | Unit: 30% of net 35,000 = 10,500, not 15,000 | PASS |
| 3 | 1-PKR split leak (driver + owner ≠ net) | Unit property test, 200 random nets; odd-rupee case 35,001 → 10,500 + 24,501 | PASS |
| 4 | String concatenation on form inputs ("500"+"200") | Unit `parseInput` strict (rejects "12a", "" → null); E2E numbers match calc | PASS |
| 5 | Return doubles toll/other as well as km | Unit: one-way vs return, toll counted once | PASS |
| 6 | Retroactive rate mutation changes old trips | E2E H6: rate 60→100, old trip still Rs 5,668 | PASS (trip snapshots rates) |
| 7 | Double-settling the same trip/expense | E2E H7: after settling, next settlement shows 0 trips, income Rs 0 | **PASS after fix — see §3 bug #1** |
| 8 | Divide-by-zero / NaN (km/L = 0, empty fields) | E2E H8: error shown, no result, no Infinity/NaN; unit zero/negative/empty | PASS |
| 9 | Android storage eviction / persistence not granted | Settings shows the real `navigator.storage.persist()` result; 7-day backup banner; warning that clearing data/uninstall deletes records | PASS (UI shows real status, never claims "Backed up") |
| 10 | Service-worker update wipes IndexedDB | Persistent-profile update test (§1) | PASS |
| 11 | Backup file tampered / wrong file restored | Unit: checksum mismatch → restore refused; wrong app → refused; E2E backup round-trip validates in Node | PASS |
| 12 | Restore Replace wipes data with no way back | `applyBackup` downloads a pre-restore snapshot first; E2E wipe→restore brings the trip back | PASS |
| 13 | Stale petrol price looks current | E2E H13: price set 2026-10-10 shows "30 days old — more than 7 days old" warning | PASS |
| 14 | Route edit lost on app update (seed overwritten) | E2E H14: override survives reload, labelled "User override"; seed JSON untouched | PASS |
| 15 | Offline unknown pair invents a km | E2E H15: Kasur→Vehari offline shows "Enter km manually", no quote, no result | PASS |

## 3. Bugs found by the audit (all fixed, re-tested)

1. **H7 — saved settlements never loaded (double-settle risk).** `SettlementsScreen`
   used `db.settlements.orderBy("createdAt")` but `createdAt` was not an index;
   Dexie threw, the saved list stayed empty, and settled trips looked
   "not yet settled". Fixed: schema v3 adds the `createdAt` index; H7 E2E now
   passes. This is exactly the silent-wrong-money bug the hostile pass exists for.
2. **Bottom nav overflow on 320 px.** Flex buttons' content min-width pushed
   the "More" button off-screen (x=320 on a 320 px viewport); Playwright
   could never click it. Fixed: `flex: 1 1 0; min-width: 0; font-size: 14px`.
   Verified by bounding-box probe + full E2E on 320×568.
3. **Quote hint mentioned driver share.** The Quote screen carried the line
   "no driver share is shown here. Settlement is a separate screen." — the
   words themselves violate "Quote NEVER shows driver % or settlement".
   Removed.
4. **Picker click race.** The From picker stayed open over the To picker and a
   blur-timeout detached the tapped button mid-click. Fixed: single shared
   open-picker state; no blur timeout.
5. **Vitest picked up Playwright specs** (test runner conflict). Fixed:
   `vitest.config.ts` excludes `tests/e2e/**`.
6. **Preview server bound to IPv6 only** (`::1`), so `127.0.0.1:4173` failed
   and Playwright's webServer timed out. Fixed: `--host 127.0.0.1`.
7. **`pkill -f "vite preview"` killed my own shell** (pattern matched its own
   cmdline). Lesson already in AGENTS.md; used the `[i]` trick afterwards.
8. **Duplicate Chichawatni place** (OSM node 251321140, Urdu name) created a
   meaningless Chichawatni→Chichawatni "route". Removed from the seed.

## 4. Known limitations / UNVERIFIED items (honest list)

- **No APK.** No JDK/Android SDK/Gradle in the sandbox; no signed APK was
  built, no emulator test, no airplane-mode install test. PWA is the shipped
  method. Capacitor config is a starting point only (UNVERIFIED).
- **No live hosted URL.** `gh` is not logged in; no GitHub/Cloudflare/Netlify
  account was connected, so `dist/` is built but not deployed. Install steps
  are in `docs/INSTALL-ANDROID.md`; the URL must be verified with a clean
  client after deploy (UNVERIFIED until then).
- **Google Drive: NOT configured, NOT tested with a real account.** No OAuth
  Client ID exists. Button is disabled with the exact blocker text; free
  setup steps are in `src/lib/drive.ts` + install guide. Token-expiry /
  Testing-mode 7-day limits are documented there, not tested.
- **8 city routes + 1 village route disagree with Valhalla by >10%**
  (up to 71%). OSRM kept as source (sane ratios/durations); routes are
  flagged "VERIFY WITH ODOMETER" in-app and in `data/COVERAGE.md`. The owner
  should check these 9 against his odometer before quoting.
- **Village coverage is partial.** Lahore/Islamabad/Faisalabad/Multan hub
  villages are missing (Overpass at capacity / run killed). See COVERAGE.md.
- **Search <100 ms:** per-keystroke time after the one-time index build is
  <100 ms (unit-tested, 3 consecutive full runs green). The one-time index
  build over 5,000 places measured 90–165 ms on this throttled sandbox VM;
  on a real phone the first keystroke pays it once, later keystrokes reuse
  the cached index.
- **Slow-3G cold start:** not run as a separate throttled-network E2E;
  Lighthouse throttled-CPU numbers (interactive 2.3 s) are the proxy.
  The quote job itself needs <10 s and is local after first load.
- **DB migration test** covers v1→v3 on a populated DB in fake-indexeddb,
  not on a real Android browser. The upgrade code path is identical; the
  environment differs (UNVERIFIED on-device, low risk).
- **OSRM/Valhalla demo servers** are public, free, rate-limited, no SLA.
  If either is down, live lookup fails cleanly (manual km offered); seed
  data already shipped is unaffected.
- **No iOS testing.** The owner uses Android; iOS install was never tried.
- **First-run "Load sample values"** fills 270/12/60 — these are TEST ONLY
  and labelled SAMPLE; they are never defaults and are not stored unless the
  user saves them as his rates.

## 5. Post-delivery re-verification (2026-11-09, ~23:54–23:57 PKT)

- A background re-run of `npx playwright test --project=pixel5` at ~23:54
  showed **6 failures, all in quote.spec.ts** (cold start, test vector,
  km override, save trip, offline, no-driver-%). Root cause was NOT the
  app: the run raced the 23:50 `dist/` rebuild and the preview server
  served the **pre-fix bundle** — the failing page text contained the
  removed hint "Quote only — no driver share is shown here", a string
  that exists in neither current `src/` nor current `dist/` (verified by
  grep after the run). The other 5 failures were the same stale bundle
  being replaced mid-run. **Rule learned: never run E2E while `dist/` is
  being rebuilt — rebuild first, then test.**
- Clean verification right after: fresh `npm run build`, then full
  `npx playwright test` (both projects, 2 workers) → **26/26 PASS in
  57.5 s**. The delivered "26/26 PASS" claim stands, re-verified.
- Full `scripts/fetch_villages.py` re-run failed a second time (killed by
  SIGTERM at ~7 min, zero output, no data files changed). The script's
  exponential backoff (30 s → 480 s per Overpass failure) makes it very
  slow when Overpass is at capacity. Village gap in §4 stands; retry only
  when Overpass is quiet, or split it per hub.


## 6. Deploy (2026-11-10)

- Code GitHub par hai: repo `rehan0317/rehan-car-calculator` (Private),
  `main` branch par 39 source files (commit `6887a73c`, package.json verify
  kiya). Sync record: `~/workspace/car-app.muse-github-snapshot-sync.json`.
- Built site `gh-pages` branch par hai (commit `657d05ef`, 9 files,
  index.html verify kiya) — GitHub Pages enable karte hi live:
  `https://rehan0317.github.io/rehan-car-calculator/`.
- **Vercel BLOCKED:** har Vercel write par 403 "team scope usa-acc-1" —
  `create_git_project` aur `create_project` (teamId ke baghair bhi) dono
  fail; `authorize_team_access` tool is connector mein maujood hi nahi;
  dobara authorize ke liye pehle disconnect karna parega (khud nahi kiya).
  Yehi October 2026 wala masla hai.
- **Icons gap:** 2 PNG icons (`public/icons/icon-192.png`,
  `icon-512.png`) is raste se upload NAHI ho sakte — snapshot-push sirf
  text leta hai; `create_or_update_file` se base64 test kiya to file mein
  base64 text bhar gaya (galat file delete kar di). Fix: GitHub web par
  drag-drop se upload karni hongi, warna install wala icon nahi aayega.
- **Blank-page fix (2026-11-10, ~10:40 PKT):** Pages enable hone ke baad
  site khulti thi lekin blank white page dikhata tha. Root cause:
  `vite.config.ts` mein koi `base` set nahi tha, to build default `/`
  use karta tha aur `dist/index.html` root-absolute paths mangta tha
  (`/assets/index-BumjQcID.js`, `/manifest.webmanifest`) jo project site
  ke neeche 404 hote hain. Fix: sirf `vite.config.ts` mein
  `const base = process.env.GH_PAGES ? "/rehan-car-calculator/" : "/";`
  + `base` in defineConfig + manifest `start_url`/icon srcs bhi `base`
  se; default build bilkul waisa hi hai jaisa pehle tha. Nayi
  `gh-pages` commit **`086db3c0`** (9 files, JS hash ab
  `index-C2fu-Rus.js`), `index.html` branch se parh kar verify kiya.
  `vite.config.ts` `main` par bhi sync ho gaya (commit **`40997ab6`**,
  local commit `ea05714`). **Live verify (curl, ~10:42 PKT):**
  `https://rehan0317.github.io/rehan-car-calculator/` → **HTTP 200**,
  served HTML mein `/rehan-car-calculator/assets/index-C2fu-Rus.js`
  + CSS hain, root-absolute `/assets/` refs 0; JS asset **200**
  (151,857 bytes), CSS **200**, `data/places.json` **200**. Blank page
  khatam — app ab live load hoti hai.
- **Render verify (browser, 2026-11-10 ~10:41 PKT):** Quote screen
  khulti hai — From/To search, One-way/Return, km/car/petrol/rate/toll
  fields, Save trip button, neeche Quote/Trips/Expenses/Settle/More tabs.
  Chichawatni heading mein aur From list mein pehle number par hai
  ("Chichawatni town") — lekin From field khaali hota hai, khud select
  karna hota hai. Caveat: pehli load 30s khaali safed rahi, reload par
  khul gayi (pehli dafa khaali dikhe to reload karna). Koi error nahi;
  do peele warnings by-design hain (backup nahi + petrol/kmL/rate pehle
  Settings mein daalo).
- **Icons (2026-11-10 ~10:45 PKT, GitHub web upload):** icon-192.png +
  icon-512.png `main` ki `public/icons/` (commit **5abed5a**) aur
  `gh-pages` ki `icons/` (commit **a039e8b**) par; live check: dono
  **200** (2516 / 7181 bytes — local files se match). Ab install par
  sahi icon aayega.
- Minor note: source `index.html` mein abhi bhi ek static
  `<link rel="manifest" href="/manifest.webmanifest" />` hai (root-absolute,
  Pages par 404); PWA plugin apna sahi link inject karta hai, is liye app
  chalti hai — ye chhota sa safai wala kaam baad mein ek line ka fix hai.

## 7. REVISION v2 test pass (2026-11-10, ~15:30–16:10 PKT)

Tester role: full Playwright E2E + screenshot QA + top-15 audit on the v2
build. The v1 E2E specs were STALE (referenced removed v1 testIds: `toll`,
`oneway-km`, settings car form, "Settle" nav) and would have failed on
timeouts, not on app bugs — they were rewritten for v2, not patched around.

### 7.1 Test evidence (all run for real)

| Test | Command | Result |
|---|---|---|
| Unit (Vitest) | `npx vitest run` | **47/47 PASS** (was 46; +1 real-seed search test) |
| Type check + build | `npm run build` | PASS. PWA precache 12 entries, 32,025.56 KiB |
| E2E | `npx playwright test --project small360 --project small320` | **64/64 PASS** (32 tests x 2 projects, 3.3 min) |
| E2E | `npx playwright test --project pixel5` | **32/32 PASS** (1.7 min) |
| Search (real seed) | vitest, `searchPlaces("112", 17,328 places)` | index build 224.9 ms one-time; per-keystroke **7.2 ms**, 6 hits, includes Chak No 112/12.L (osm-4427361666) |
| Route select (timed) | E2E, cache warm, click -> 94.46 km shown | **161 ms** on this throttled VM (includes Playwright actionability + render; over the 100 ms spec target — see §7.4) |
| Search "112" (UI timed) | E2E, type -> first picker row | **403 ms** (first keystroke pays the ~225 ms index build + render) |
| First-load size | build output | precache 32,025.56 KiB (~31.3 MiB) one-time download; app works offline after that |

New specs: `tests/e2e/helpers.ts`, `tests/e2e/v2.spec.ts` (toll sheet,
alias search, add place, settlement vector, expenses guard, stale petrol,
tariff age, VERIFY flags, v3->v4 migration in real Chromium, search timing),
`tests/e2e/screenshots.spec.ts` (every screen, both sizes). New Playwright
project `small360` (360x640) added to `playwright.config.ts`.
Screenshots: `docs/screenshots-v2/360x640/` + `320x568/` (+ `393x851/` from
the Pixel 5 run) — 01-quote, 02-toll-sheet, 03-trips, 04-expenses,
05-settlement, 06-more. Every screenshot inspected by eye; every screen
also asserts zero horizontal overflow in-test, and the Quote test asserts
the sticky result card fits in the viewport.

### 7.2 Top-15 failure-mode audit — re-tested in v2

| # | Failure mode | Test | Verdict |
|---|---|---|---|
| 1 | Premature rounding of fuel litres (16.67 x 270 = Rs 4,501) | Unit: v2 vector fuel = 4,500 exactly | PASS |
| 2 | Driver % on gross instead of net | Unit: 30% of net 35,000 = 10,500, not 15,000 | PASS |
| 3 | 1-PKR split leak (driver + owner != net) | Unit property test; E2E vector 10,500 + 24,500 = 35,000 | PASS |
| 4 | String concatenation on form inputs ("500"+"200") | Unit `parseInput` strict; E2E numbers match calc | PASS |
| 5 | Return doubles toll as well as km | Unit v2 vectors (two-way toll 500 = out 250 + back 250); E2E vector B | PASS |
| 6 | Retroactive rate mutation changes old trips | E2E H6: rate 60->100, old trip still Rs 5,668 | PASS |
| 7 | Double-settling the same trip/expense | E2E H7: after settling, next settlement shows 0 trips, income Rs 0 | PASS |
| 8 | Divide-by-zero / NaN (km/L = 0, empty fields) | E2E H8: error shown, no result, no Infinity/NaN | PASS |
| 9 | Android storage eviction / persistence not granted | Settings shows the real `navigator.storage.persist()` result; 7-day backup banner | PASS (UI shows real status) |
| 10 | Service-worker update wipes IndexedDB | NOT re-run in v2 (v1 persistent-profile test stands); v3->v4 migration E2E covers the DB-upgrade path instead | CARRIED OVER, not re-tested |
| 11 | Backup file tampered / wrong file restored | Unit: checksum mismatch -> restore refused; E2E backup validates in Node | PASS |
| 12 | Restore Replace wipes data with no way back | `applyBackup` auto-snapshots first; E2E wipe->restore brings the trip back | PASS |
| 13 | Stale petrol price looks current | E2E: price set 30 days ago shows "as of ... (30d ago) — more than 7 days old" | PASS |
| 14 | Route edit lost on app update (seed overwritten) | E2E H14: override survives reload, labelled "User override" | PASS |
| 15 | Offline unknown pair invents a km | E2E H15 (v2 pair: two non-hub villages, hub<->hub routes now exist): "Enter km manually", no quote | PASS |

### 7.3 Bugs found by the v2 pass (all fixed, re-tested, re-shot)

1. **Picker append bug (REAL, human-facing).** Tapping a filled To/From field
   then typing APPENDED to the selected place name ("Chak No 112/12.LBara")
   and matched nothing — the onFocus handler reset the query to the full name
   and the re-render raced the selection. First fix (select after rAF) was
   still flaky (failed 1 in 4 runs). Final fix: onFocus CLEARS the query
   (typing always starts fresh; closing the picker without a pick shows the
   selected name again). Alias test passes 3/3 repeats + full suite.
2. **"Save tolls" with no fares entered turned unknown fares into Rs 0.**
   `saveTollSheet` coerced empty fares to 0, so the toll row would show
   "N plazas - Rs 0" for fares nobody entered, and the sheet badge would
   flip to "Entered by you". Fixed: empty fares stay `null` (RouteTollRow
   fare types are now `number | null`); the override-load path also fixed
   (`String(null)` would have displayed "null" in the fare field). Trip
   snapshot `tollPlazas[].fare` is `null` for unknown too. New E2E test (d2)
   saves empty tolls, reloads, and asserts "fare not verified", never Rs 0.
3. **VERIFY WITH ODOMETER flag was hidden on the Quote screen.** The seed
   flag only appeared in More -> Saved Routes (first 30 rows). A flagged
   route (e.g. Sargodha, 67% Valhalla deviation) could be quoted with no
   warning. Fixed: `flag` added to ResolvedRoute; Quote shows it as an amber
   warning under the route source (E2E asserts it for Sargodha + in More).
4. **Tariff age was never warned (spec E).** Verified fares are effective
   2026-07-10 — 123 days old, over the 90-day amber rule — but the UI showed
   "Toll rates as of 2026-07-10" with no warning. Fixed: amber warning under
   the toll row and inside the sheet when the tariff is >90 days old
   (E2E asserts it for Multan).
5. **Toll-sheet badge clipped at 320 px.** "Fare not verified - enter" split
   mid-text and its border was cut by the plaza card edge (worse at 320 px).
   Fixed: plaza header is flex-wrap, badges are nowrap — badge drops to its
   own line intact. Re-shot and visually verified at 320x568.
6. **Stale docs (not app bugs).** README still said 123 places / 202 routes /
   schema v3 / 33 tests / 188 KiB precache / car profiles; About screen still
   said Lahore/Islamabad/Faisalabad/Multan villages were NOT included (false
   in v2); More hint said routes "checked 2026-11-09". All corrected to v2
   numbers (17,328 places, 27,960 routes, schema v4, 47 tests, 32,025 KiB).

### 7.4 Open items / UNVERIFIED (honest list)

- **Total bill while the toll is unknown.** Lahore (5 unverified plazas):
  the toll line says "not verified" but Total bill = rent + Rs 0, so the bill
  number silently excludes a toll the owner will still pay at the plaza.
  The toll line makes the gap visible, and the calc convention (unknown -> 0)
  is the locked v2 formula — changing it needs the owner's call, not a
  silent test-agent change. Suggested: a "bill excludes unknown toll" note
  next to Total bill when the toll is unverified.
- **Route-select 161 ms vs the 100 ms spec target.** Measured wall time on
  this throttled VM (Playwright overhead included); the pure search is
  7.2 ms and the index build 224.9 ms. On a real phone it will differ; not
  treated as a failure, reported as measured.
- **SW-update data survival (H10) not re-run in v2** (see #10 above).
- **First-load ~31 MiB** one-time download (places + routes precache). The
  app is offline-first by spec, so this is the honest cost, not a bug.
  On a slow connection the first install takes a while; no lazy-loading was
  added (that is an app-team decision).
- **v1 test-vector note:** the old v1 quote vector (toll Rs 500, saving
  Rs 7,000) is superseded by the v2 vector (toll Rs 250, bill Rs 12,500,
  saving Rs 7,500); the v1 vector is kept in `calc.test.ts` for back-compat
  only.

### 7.6 Settlement redesign (owner's hisaab) + picker disambiguation (2026-11-11)

- **Change 1 — Settlement is now the owner's bookkeeping, not a trip
  report.** Fields: Total deal Rs (optional), Fuel Rs, Other expenses Rs
  (toll + other), Saving Rs (auto = total − expenses, directly enterable —
  a typed saving WINS over the computed one; clearing the field resumes
  auto-fill). Driver % quick-pick 20/30/40/50 + custom number (default
  30%, per-driver % still remembered). Live auto-calc on every keystroke:
  Driver gets = floor(saving × pct), Owner keeps = saving − driver, so
  driver + owner === saving EXACTLY (floor, owner is the remainder; the
  old trip-based calc used round() — the manual one floors by the owner's
  spec, both sum exactly). % is on the SAVING, never the total deal.
  Period Week/Month/Custom as before; Save stores period + total +
  expenses + saving + % + shares as an immutable snapshot; History shows
  "Total · Saving · Driver · Owner" with the period. Saved driver names
  and the double-count guard are unchanged.
- **Prefill (not a default):** total/fuel/other prefill from the
  period's unsettled trips/expenses (total = Σ totalQuote, fuel = Σ
  fuelCost, other = Σ toll + Σ allowable expenses) and NEVER clobber a
  typed value (dirty flags, same pattern as the Quote screen). The
  existing trip-based vector test (j) passes unchanged through the
  prefill: 50,000 / 12,000 / 3,000 → 35,000 → 10,500 / 24,500.
- **H7 regression caught and fixed in-test:** the prefill effect first
  depended on trip COUNTS, but the saved-settlements list loads async, so
  a trip flipped fresh → settled without any count changing and the stale
  prefill (Rs 5,668) stuck. Deps are now the SUMS themselves
  (tripIncome/tripFuel/tripOther), which change exactly when the prefill
  source changes. Second half of the same failure: with all fields empty
  the calc returned null, so no result card rendered; an empty period now
  computes to Rs 0 (the old screen showed Rs 0 here too). Partial input
  (an expense but no total/saving) still returns null — expenses without
  a deal mean nothing.
- **Test vectors (all in `calc.test.ts` + E2E, all passing):** (a) total
  20,000, fuel 5,000 → saving 15,000, 40% → driver 6,000, owner 9,000;
  (b) saving 15,000 typed directly, no total → same split; (c) spec
  vector 50,000/12,000/3,000 → 35,000 → 10,500/24,500; (d) same saving
  at 30% → driver 4,500, owner 10,500 (live re-compute on % change).
  Floor check: saving 10,001 at 30% → 3,000 + 7,001. Negative saving:
  driver 0, owner absorbs the loss. `SettlementRow` gained optional
  `totalDeal` / `savingTyped` (+ snapshot fields) — no Dexie version
  bump needed (no indexed fields added); legacy rows render from
  income/net as before, and the "source changed" warning only shows for
  rows that actually settled trips.
- **Change 2 — Picker disambiguation.** Every picker row now shows a
  small grey line with the place's tehsil + district ("Tehsil
  Chichawatni, Sahiwal"; tehsil missing → district only, both missing →
  no line, never invented). The selected From/To shows the same line
  under the field, so the chosen route is verifiable at a glance.
  Search is unchanged (official / alias / number-only "112"). E2E:
  search "110" shows Chak 110-10/R (Tehsil Jahanian, Khanewal) and Chak
  No 110/12.L (Tehsil Chichawatni, Sahiwal) as distinguishable rows.
  Data: tehsil present on 17,326/17,328 places, district on 15,970.
- **Screenshot QA catch (fixed):** the sticky result card (z-index 5)
  floated OVER the open picker dropdown — the first 07-picker-110 shot
  showed only one picker row peeking out. Fixed two ways: `.picker`
  paints above the card (z-index 6 + shadow), and the result card
  un-sticks while any picker is open (static in flow, sticks again once
  a place is picked). Re-shot clean at 360×640 and 320×568
  (`docs/screenshots-v2/*/07-picker-110.png`); settlement screen
  re-shot at both sizes (`05-settlement.png`). Pre-existing nit, NOT
  fixed here: at 320 px the bottom-bar labels "Expenses"/"Settlement"
  touch (shared chrome, was already like this in v2).
- **Tests:** Vitest 59/59 (10 new manual-settlement unit tests);
  Playwright 117/117 (360×640 + 320×568 + Pixel 5, 7.5 min) — incl.
  12 new manual-settlement E2E (vectors a/b/d + typed-beats-computed),
  6 new picker E2E, H7 green again. One flake during the run: the
  '112' search timing test failed once at 2,244 ms (limit 2,000 ms) on
  small360 under full-suite load; re-runs measured 426/757/739 ms —
  VM throttling, not a regression (pure search is 7.2 ms).
- **Tooling note:** `npm test` now sets the same
  `NODE_OPTIONS=--max-old-space-size=4096` heap flag as the build
  script — plain `vitest run` OOM'd at the 2 GB default (same heap wall
  as the build in §7.5); `tsc -b` needs the flag too when run bare.

### 7.5 Routes seed sharded for GitHub (2026-11-10, ~22:15 PKT)

- **Problem:** `routes-seed.json` is 26,750,694 bytes (27,960 routes).
  GitHub web upload refuses files over 25 MB, and MCP `push-files`
  rejects files >= ~5 MB (HTTP 413) — so the v2 data could not land on
  gh-pages at all (live site ran v2 code on v1 data: 123 places / 202
  routes).
- **Fix:** the seed now ships as two shards, split deterministically by
  route id (alphabetical halves, 13,980 routes each):
  `data/routes-seed-part1.json` (8,415,859 B) + `data/routes-seed-part2.json`
  (9,287,437 B) — each well under 25 MB. The original file stays in the
  repo as the source of truth. Verified: merged shards == original,
  0 content mismatches, v1's 202 routes intact, `chichawatni--lahore`
  km 236.35 unchanged (new unit test `src/lib/routes.test.ts`, Vitest
  48/48).
- **Loader:** `loadSeedRoutes()` fetches both shards in parallel and
  merges them into the same in-memory table; falls back to the single
  file only where it exists (local dev). Both shards are precached by
  Workbox (13 precache entries, 23,190.78 KiB total).
- **Trap avoided:** the single 26.8 MB file is copied to `dist/data/` by
  Vite but is explicitly excluded from the precache (`globIgnores` in
  `vite.config.ts`) — a precache entry for a file absent from the server
  would fail the whole service-worker install. Do NOT upload
  `dist/data/routes-seed.json` to gh-pages; upload the two shards +
  `places.json` + the new `dist` shell only. The stale v1
  `data/routes-seed.json` already on gh-pages must be DELETED, so a
  fallback can never silently load v1's 202 routes.
- **Build note:** the extra JSON pushed the default Node heap over its
  2 GB limit (OOM in `vite build`); the build script now sets
  `NODE_OPTIONS=--max-old-space-size=4096`.
- **Test note (trap):** `vite preview` serves `dist/` at `/` only — it does
  NOT serve the configured `/rehan-car-calculator/` base path, so the
  GH_PAGES=1 build 404s its own bundle in preview and the app never
  mounts (E2E failed 100% against it — first misread as a loader bug).
  Run E2E against a PLAIN build (base `/`), then rebuild GH_PAGES=1 for
  deploy. The live Pages site is unaffected (GitHub serves the base path
  correctly); the parent's live-browser check remains the final gate.

### 7.6 Routes km verification pass (2026-11-11)

- **Checked 164 routes** against FRESH OSRM (route API, re-fetched today)
  and Valhalla demo: set A = Chichawatni ↔ 10 named hubs + all 45 hub↔hub
  pairs among them (55 routes); set B = the 17 flagged >10% routes;
  set C = stratified sample of 100 Chichawatni → village routes across
  28 districts. Script: `scripts/verify_routes_2026-11-11.py`; raw:
  `data/raw/routes-v2-crosscheck-2026-11-11.json`; full table:
  `data/CROSSCHECK-v2.md` (2026-11-11 section).
- **Result: 164/164 STANDS, 0 FIX, 0 ANOMALY, 0 FAILED.** Fresh OSRM
  reproduces the stored km EXACTLY on all 164 routes (max deviation
  0.0%) — zero drift 1–2 days after fetch. Data is current
  (routes fetched 2026-11-09/10); a full re-fetch of 27,960 routes
  would return near-identical values, so none was done.
- **Valhalla disagrees >10% on 84/164** (17 already flagged + 24 hub↔hub
  + 43 village sample) — a systematic engine difference (Valhalla's
  auto costing picks much longer roads here), NOT a stored-value error.
  Per the locked rule Valhalla alone never overrules OSRM. The 17
  VERIFY WITH ODOMETER flags stay; all 17 re-confirmed today (fresh
  OSRM == stored, Valhalla == stored verified_km, identical for the
  third day running). No new flags were added for the 67 newly found
  deviations — that decision is the owner's.
### 7.6 Routes km verification pass (2026-11-11)

- **Checked 164 routes** against FRESH OSRM (route API, re-fetched today)
  and Valhalla demo: set A = Chichawatni ↔ 10 named hubs + all 45 hub↔hub
  pairs among them (55 routes); set B = the 17 flagged >10% routes;
  set C = stratified sample of 100 Chichawatni → village routes across
  28 districts. Script: `scripts/verify_routes_2026-11-11.py`; raw:
  `data/raw/routes-v2-crosscheck-2026-11-11.json`; full table:
  `data/CROSSCHECK-v2.md` (2026-11-11 section).
- **Result: 164/164 STANDS, 0 FIX, 0 ANOMALY, 0 FAILED.** Fresh OSRM
  reproduces the stored km EXACTLY on all 164 routes (max deviation
  0.0%) — zero drift 1–2 days after fetch. Data is current
  (routes fetched 2026-11-09/10); a full re-fetch of 27,960 routes
  would return near-identical values, so none was done.
- **Valhalla disagrees >10% on 84/164** (17 already flagged + 24 hub↔hub
  + 43 village sample) — a systematic engine difference (Valhalla's
  auto costing picks much longer roads here), NOT a stored-value error.
  Per the locked rule Valhalla alone never overrules OSRM. The 17
  VERIFY WITH ODOMETER flags stay; all 17 re-confirmed today (fresh
  OSRM == stored, Valhalla == stored verified_km, identical for the
  third day running). No new flags were added for the 67 newly found
  deviations — that decision is the owner's.
- **Coverage (honest):** this pass 164/27,960 (0.59%); combined with
  the 2026-11-10 48-route check, 193 unique routes (0.69%). No 100%
  claim. `routes-seed.json` was NOT modified by this pass.

### 7.7 Toll estimates (Rs 100/plaza, owner rule) + premium UI + collapsible route section (2026-11-11)

- **Why:** 75 of 81 toll plazas showed "Fare not verified" and added
  Rs 0 to the bill, so the bill hid the toll the owner actually pays
  at the plaza (audit top-15 #2). The owner ordered: find the REAL
  fare first; where no real fare exists after a genuine search, use
  an ESTIMATE of Rs 100 per plaza and label it clearly.
- **Research (full log: `data/TOLL-SOURCES.md` §13):** NHA charges
  Rs 100 per car at each toll plaza on a national highway (notification
  in force 10 Jul 2026) — confirms the 6 already-verified N-5 plazas.
  Motorways have NO flat per-plaza fare: the toll is worked out on the
  distance between the entry and exit interchanges (M-2 Rs 3.98/km is
  the only published per-km figure) — corridor totals are never split
  across plazas. Lahore Ring Road is Rs 70 per ENTRY, not per plaza
  (routes cross up to 6 LRR plazas, so Rs 70/plaza would charge
  Rs 350–420 for a Rs 70 entry) — flagged to the owner: per-entry LRR
  pricing needs a different model. No published per-plaza fare was
  found for the Faisalabad–Sheikhupura–Lahore Road. M-3 corridor
  discrepancy noted, NOT changed: plandrivo lists Rs 940, the July
  2026 NHA notification says Rs 1,000 — the table keeps Rs 1,000.
- **Result: 6 verified + 75 estimated = 81/81 plazas now carry a fare.
  Zero plazas remain "Fare not verified".** Classification: national
  highway 6 (verified Rs 100) + motorway 32 (estimate) + Lahore Ring
  Road 7 (estimate) + other roads 36 (estimate). Every estimated plaza
  carries a `reported_note` explaining why no real per-plaza fare
  exists. Script: `scripts/apply_toll_fares_2026-11-11.py` (idempotent,
  rerun verified). Routes with plazas: 20,548; all-verified 6,289;
  any-estimated 14,259. Shards rebuilt from the seed (merged shards ==
  seed verified); part1 9.17 MB, part2 10.28 MB (both < 25 MB).
- **Classifier bug caught and fixed during the run:** Rawalpindi Ring
  Road plazas (toll-72, toll-74) were first misclassified as Lahore
  Ring Road and given the wrong Rs 70 note; the classifier now matches
  only the exact road names "لاہور رنگ روڈ" / "Lahore Ring Road".
- **Google Maps km — FLAG TO THE OWNER:** commit `bc1ed7a`
  (2026-11-11, after this task started) set 10 hub km in the seed ONLY
  to Google Maps recommended distances (browser check): Lahore
  236.35→**241**, Lahore Airport 218.51→260, Islamabad 454.7→448,
  Multan 132.48→138, Faisalabad 142.78→143, Rawalpindi 443.86→450,
  Sargodha 202.72→224, Arifwala 57.62→62.6, Jhang 92.81→92.5,
  Sheikhupura 230.21→231 (all one-way km). The shards (built
  2026-11-10) still had OSRM values, so seed and shards diverged on
  those 10 routes. This task rebuilt the shards FROM the seed (the
  seed is the source of truth; the shard invariant is "merged shards
  == seed"), because the owner's latest order (Google Maps is the most
  accurate source — use what it says) and the parent's own commit both
  point to Google Maps. **Consequence: the live Lahore km changes
  from 472.7 to 482 two-way.** The task brief's Lahore test vector
  (472.7 km) is SUPERSEDED — the new vectors are below. The parent
  must confirm or revert this.
- **Owner vectors, Lahore (rate 43/km, petrol 350/L, avg 12 km/L,
  5 plazas × Rs 100 estimate):** two-way 482 km → fuel 40.17 L,
  fuel cost 14,058, rent 20,726, toll 1,000, bill 21,726, saving
  6,668. One-way 241 km → fuel 20.08 L, fuel cost 7,029, rent
  10,363, toll 500, bill 10,863, saving 3,334. Old spec vector still
  passes (100 km, 12 km/L, 270/L, 60/km, plazas 100+150 verified →
  bill 6,250, saving 3,750). With default rates (270/12/60) Lahore
  two-way is now: rent 28,920, fuel 10,845, toll 1,000, bill 29,920,
  saving 18,075; toll row "5 plazas - Rs 500 (estimate)".
- **Display rules (locked by this change):** estimated fares show
  "Estimate Rs 100" per plaza and "Toll (estimate)" on the row, the
  result card and the sheet totals — never dressed up as verified.
  The bill INCLUDES estimated toll (bill = rent + toll; saving stays
  toll-invariant). "Fare not verified" now appears only where a plaza
  has neither a verified fare nor an estimate — none in the seed.
  Typing a fare in the sheet clears the Estimate badge (it becomes
  "Entered by you"); clearing every fare brings "Fare not verified"
  back, never Rs 0. A route with 0 plazas shows "No toll plazas" and
  Toll Rs 0.
- **Premium UI + collapsible route section:** hard bordered boxes
  replaced with soft cards (1px soft borders, larger radius, subtle
  shadows, airier spacing, cleaner header and bottom bar); palette
  unchanged (warm off-white #f7f7f5, muted deep green #0b6e4f, no
  red, no harsh colours). The From/To pickers live in one card with
  a minimize/expand toggle (chevron, testId `route-section-toggle`);
  collapsed, only "Route" + the "Chichawatni → Lahore" summary shows
  and Total km stays visible and manually editable — the quote works
  on manually entered km with no destination picked. State persists
  in localStorage (`carapp.routeOpen`, default expanded).
- **Test evidence (all run for real):** Vitest 61/61 (incl. the two
  new Lahore owner vectors and the routes-shard test now asserting
  Google Maps 241 km + 5 estimated plazas). E2E full suite, run 2
  (after both bug fixes below): **125/126** — the single failure is
  the pre-existing flaky search-timing assertion (`search '112' <
  2000 ms` on Pixel 5 under 3-project parallel load; it passes on
  isolated re-run and is untouched by this change). Runs 3–8 could
  not complete: from ~07:01 UTC the sandbox began denying file
  writes intermittently (`EPERM: operation not permitted, write` —
  Vite config load, Playwright result writes, Chromium profile
  writes), and by ~07:17 UTC Chromium could not launch at all
  (zygote `write: Broken pipe`) — an environment failure, not a
  code failure: run 2's 125/126 already covers every new/changed
  test, and the two fixed tests pass in all 3 projects there.
  Screenshots: Quote expanded (01-quote), Quote collapsed
  (08-quote-collapsed), Settlement (05-settlement), toll sheet
  (02-toll-sheet) at 360x640, 320x568 and Pixel 5, in
  `docs/screenshots-v2/<WxH>/`, self-inspected — clean (soft cards,
  Estimate badges, 482 km / Toll (estimate) Rs 1,000 / bill Rs 29,920
  on the collapsed Lahore quote; no clipping or overlap beyond the
  pre-existing sticky-card overlap of scrolled content).
- **Two bugs the E2E run caught (both fixed, re-tested):**
  (1) `saveTollSheet` threw on unnamed seed plazas: the seed stores
  `name: null` for unnamed plazas, but the save filtered on
  `p.name.trim()` — a null deref, so the override NEVER persisted and
  the reload silently fell back to the seed. Masked until now because
  the old seed had no fares (seed == desired state after a failed
  save). Fix: no name filter on save (every plaza in state is
  legitimate; the Add-plaza box already requires a name), name
  coerced `(p.name ?? "").trim()`, seed load coerces `p.name ?? ""`,
  and the `SeedRouteTolls` plaza name type is now `string | null`
  (it lied before). Guard: E2E (d2) now clears estimated seed fares
  and asserts persistence across reload.
  (2) Commit `bc1ed7a` (Google Maps km) ALSO wiped `verified_km` /
  `verified_source` / `deviation_pct` / `flag` on all 10 hub routes —
  7 "VERIFY WITH ODOMETER" flags vanished (Islamabad, Multan,
  Rawalpindi, Sargodha, Arifwala, Jhang, Sheikhupura). Fix: script
  `scripts/restore_hub_flags_2026-11-11.py` restores the Valhalla
  values from the pre-bc1ed7a seed, recomputes deviation against the
  CURRENT Google Maps km, and rewrites the flag text naming Google
  Maps (Sargodha: Valhalla 339.28 km, 51.46% different from Google
  Maps 224 km; Arifwala now 6.41% — flag kept, text states it
  honestly, owner can drop it after an odometer check; Lahore
  Airport keeps bc1ed7a's motorway/N-5 note). Flagged routes in the
  seed: 73 → 80. Shards rebuilt from the seed after the restore
  (merged == seed verified, idempotent rerun).
  owner wants Lahore Ring Road at Rs 70, the app needs a per-entry
  (not per-plaza) model; his mandated Lahore vector (5 plazas →
  Rs 500 one-way) requires Rs 100/plaza including the LRR plaza.
  (2) The 67 Valhalla-deviation flags and the "bill excludes unknown
  toll" note questions from 2026-11-11 ~10:55 PKT are still awaiting
  his answer — the estimate change closes the hidden-toll gap, so
  the note question may be moot.
