# Places coverage report — REVISION v2, generated 2026-11-10

Sources: OpenStreetMap via Overpass API (place nodes, `place=city/town/village/
hamlet/suburb`, incl. `name`, `alt_name`, `loc_name`, `old_name`, `name:en`,
`name:ur`) + GeoNames Pakistan dump (`PK.zip`, download.geonames.org,
class P populated places) + OSM admin_level 6/7 boundary relations for
tehsil/district (point-in-polygon).
Scripts: `scripts/fetch_places_v2.py` (stages: `osm`, `admin`, `merge`,
per-area resume files), `scripts/fetch_admin_chunk23.py` (one-off single
relation fetches). Raw responses: `data/raw/places-v2-*.json`
(22 area files), `places-v2-admin-*-list.json` (3 tiles),
`places-v2-admin-geom-*.json` (33 chunks + 7 single-relation files),
`geonames-PK.zip`, `places-v2-merge-report.json`.
Shipped seed: `public/data/places.json` (17,328 places, 5.87 MB).
Fetched 2026-11-10. Previous v1 seed: 123 places (see `data/raw/places-all.json`).

**We do NOT claim "all villages included" and we do NOT claim 100%.**
No authoritative per-tehsil settlement list exists in usable public form
(see "Comparison with official counts" below), so no honest coverage %
can be computed against a known denominator. What this file states is what
is actually in the seed, where it came from, and what is known to be missing.

## Counts

| | Count |
|---|---|
| Places total | 17,328 |
| — village | 16,678 |
| — suburb | 338 |
| — hamlet | 165 |
| — town | 101 |
| — city | 45 |
| — airport | 1 (Lahore Airport) |
| By source: Overpass/OSM | 2,973 |
| By source: GeoNames | 14,332 |
| By source: Nominatim/OSM (v1 cities, kept) | 23 |
| With Urdu-script name (`name_ur`, OSM `name:ur` only) | 629 |
| With ≥1 alias | 8,090 |
| With tehsil | 17,326 (99.99%) |
| With tehsil = null | 2 (listed below) |
| With district | 15,970 (92.2%) |
| With district = null | 1,358 (explained below) |

## Dedupe / merge stats

| Step | Count |
|---|---|
| v1 places preserved (IDs unchanged) | 123 of 123 |
| OSM unique elements fetched (22 areas) | 3,024 |
| OSM places added as new | 2,873 |
| OSM duplicates skipped (same name within 500 m) | 51 |
| v1 OSM places refreshed from live OSM tags | 100 |
| GeoNames candidates inside coverage areas (class P) | 14,725 |
| GeoNames places added as new | 14,332 |
| GeoNames duplicates skipped (same name within 500 m) | 393 |
| Routes in `routes-seed.json` still valid | 202 of 202 (0 broken refs) |

Dedupe key: normalised name (lower-cased, "chak/no." stripped, punctuation
removed) + location within 500 m. Same name at a different spot is kept
(common in Punjab: e.g. "Islampura" appears 15 times at distinct locations).

Place model per place: `{id, name, aliases[], name_ur, type, tehsil,
district, lat, lon, source, fetched_at}` plus `osm_id` (OSM places) or
`geonameid` (GeoNames places). New places get slug IDs from their name.
Aliases are OSM-provided (`alt_name`/`loc_name`/`old_name`/`name:en`) or
published GeoNames alternates ONLY — no invented aliases, no machine
transliteration. 4 v1 places had hand-added aliases that are NOT in OSM
(Chichawatni: "Chicha Watni", "ChichaWatni"; Lahore Airport: "Allama Iqbal
Airport", "LHE"; Rawalpindi: "Pindi"; Toba Tek Singh: "Toba") — they were
removed from `aliases[]` per the spec and recorded in
`data/raw/places-v2-merge-report.json` (`dropped_v1_aliases`) so the app
team can move them into the user-alias table instead of losing them.

## Places by district

| District | Places |
|---|---|
| Khanewal | 1,707 |
| Okara | 1,670 |
| Faisalabad | 1,337 |
| Multan | 1,237 |
| Lahore | 1,234 |
| Jhang | 1,147 |
| Sahiwal | 1,141 |
| Vehari | 1,104 |
| Pakpattan | 1,054 |
| Sheikhupura | 943 |
| Toba Tek Singh | 940 |
| Rawalpindi | 627 |
| Bahawalnagar | 469 |
| Sargodha | 444 |
| Haripur | 217 |
| Chiniot | 135 |
| Muzaffargarh | 129 |
| Sialkot | 128 |
| Wazirabad | 115 |
| Nankana Sahib | 49 |
| Kot Addu | 45 |
| Murree | 26 |
| Bahawalpur | 23 |
| Abbottabad | 21 |
| Attock | 19 |
| Kasur | 9 |
| (no district — see below) | 1,358 |

## Places by tehsil (district / tehsil: total, villages)

Sahiwal district: Sahiwal tehsil 677 (670 villages), Chichawatni tehsil
464 (461 villages). Full table:

| District / Tehsil | Total | Villages |
|---|---|---|
| Multan / Multan Saddar | 1,216 | 1,165 |
| Jhang / Jhang | 781 | 774 |
| Okara / Okara | 722 | 708 |
| Okara / Depalpur | 721 | 708 |
| Khanewal / Kabirwala | 690 | 687 |
| Sahiwal / Sahiwal | 677 | 670 |
| Pakpattan / Pakpattan | 649 | 641 |
| (no district) / Gujranwala Saddar | 542 | 511 |
| Khanewal / Khanewal | 479 | 473 |
| Vehari / Burewala | 466 | 463 |
| Sahiwal / Chichawatni | 464 | 461 |
| Sheikhupura / Sheikhupura | 460 | 450 |
| Khanewal / Mian Channu | 442 | 432 |
| Vehari / Vehari | 430 | 426 |
| Faisalabad / Tandlianwala | 421 | 420 |
| Pakpattan / Arifwala | 405 | 399 |
| Faisalabad / Faisalabad Saddar | 401 | 395 |
| Bahawalnagar / Minchinabad | 371 | 365 |
| Rawalpindi / Rawalpindi City | 371 | 295 |
| Sargodha / Sargodha | 362 | 355 |
| Lahore / Lahore City | 323 | 284 |
| Lahore / Shalimar | 305 | 273 |
| Jhang / Shorkot | 277 | 277 |
| Toba Tek Singh / Toba Tek Singh | 270 | 266 |
| Sheikhupura / Ferozewala | 258 | 246 |
| Toba Tek Singh / Kamalia | 253 | 252 |
| (no district) / Zone 1 (Islamabad) | 252 | 205 |
| Lahore / Model Town | 251 | 216 |
| Lahore / Lahore Cantonment | 248 | 219 |
| Toba Tek Singh / Pirmahal | 234 | 232 |
| Okara / Renala Khurd | 227 | 220 |
| Faisalabad / Jaranwala | 224 | 222 |
| Vehari / Mailsi | 208 | 208 |
| (no district) / Zone IV (Islamabad) | 203 | 145 |
| Haripur / Khanpur | 191 | 190 |
| Toba Tek Singh / Gojra | 183 | 182 |
| Rawalpindi / Rawalpindi Cantonment | 161 | 156 |
| Sheikhupura / Sharak Pur | 146 | 143 |
| Muzaffargarh / Muzaffargarh | 129 | 129 |
| (no district) / Zone V (Islamabad) | 128 | 114 |
| Sialkot / Daska | 128 | 121 |
| Faisalabad / Faisalabad City | 120 | 112 |
| Lahore / Raiwind | 107 | 91 |
| (no district) / Nowshera Virkan | 97 | 95 |
| Khanewal / Jahanian | 96 | 96 |
| Wazirabad / Wazirabad | 95 | 94 |
| Faisalabad / Chak Jhumra | 93 | 92 |
| (no district) / Zone III (Islamabad) | 91 | 62 |
| Chiniot / Chiniot | 91 | 91 |
| Bahawalnagar / Bahawalnagar | 90 | 90 |
| Jhang / 18-Hazari | 89 | 88 |
| Sheikhupura / Muridke | 79 | 76 |
| Faisalabad / Samundari | 78 | 78 |
| Rawalpindi / Taxila | 53 | 51 |
| Nankana Sahib / Nankana Sahib | 49 | 48 |
| Kot Addu / Chowk Sarwar Shaheed | 45 | 45 |
| Chiniot / Bhawana | 44 | 43 |
| Sargodha / Shahpur Saddar | 36 | 36 |
| (no district) / Kamoke | 31 | 31 |
| Rawalpindi / Rawalpindi Saddar | 27 | 27 |
| Haripur / Haripur | 26 | 26 |
| Murree / Murree | 24 | 20 |
| Multan / Shujabad | 21 | 21 |
| Wazirabad / Ali Pur Chatha | 20 | 19 |
| Attock / Fateh Jang | 19 | 17 |
| Bahawalpur / Hasilpur | 19 | 19 |
| Abbottabad / Lora | 17 | 17 |
| Rawalpindi / Kahuta | 15 | 15 |
| Sargodha / Sahiwal | 14 | 14 |
| Sargodha / Sillanwali | 14 | 14 |
| (no district) / Zone 2 (Islamabad) | 13 | 8 |
| Sargodha / Kot Momin | 11 | 11 |
| Bahawalnagar / Chishtian | 8 | 8 |
| Sargodha / Bhalwal | 7 | 7 |
| Abbottabad / Havelian | 4 | 4 |
| Kasur / Chunian | 4 | 4 |
| Kasur / Pattoki | 4 | 4 |
| Bahawalpur / Khairpur Tamewali | 3 | 3 |
| Murree / Kotli Sattian | 2 | 2 |
| Kasur / Kasur | 1 | 0 |
| (no district) / (no tehsil) | 1 | 1 |
| Bahawalpur / (no tehsil) | 1 | 0 |

Note: tehsil names repeat across districts — "Sahiwal" tehsil exists in
both Sahiwal district (677 places) and Sargodha district (14 places).
Counts above are by (district, tehsil) pair, not by tehsil name alone.
Islamabad has no tehsils in OSM; its admin_level 7 units are "Zone 1",
"Zone III", "Zone IV", "Zone V", "Zone 2" — those are the tehsil values
for Islamabad places.

## Comparison with official counts

Searched 2026-11-10 (web): the Pakistan Bureau of Statistics 2023 census
publishes population/area by district and tehsil, but NO settlement list
and NO village count per tehsil in usable public form. Per-tehsil expected
village counts were NOT found — as the spec anticipated. The only
district-level figures found, all old and mutually inconsistent:

- Sahiwal district: **531 revenue estates/villages** (Wikipedia /
  en-academic, 1998-era figure); **510 villages**
  (sahiwalprovince.com); **1,371 villages** (Wikipedia article text).
- Tehsil populations (2023 census, for scale only): Chichawatni
  1,155,978; Sahiwal 1,725,833. District total 2,881,811.

Our Sahiwal-district count (1,141 places, 1,131 of them villages) is
HIGHER than 531/510 because the denominators differ: 531 counts revenue
estates (mouzas); our dataset counts named settlements, including
bastis, abadis and chak blocks that sit inside one mouza (GeoNames alone
adds thousands of these). A "% of 531" would exceed 100% and would be
meaningless, so no coverage % is stated. Honest position: within the
fetched areas, OSM + GeoNames together are the best public record
available, but a settlement with no OSM node and no GeoNames entry is
still missing, and GeoNames is known to duplicate some settlements
(e.g. "Chak Eight Eleven Left" recorded twice at different coordinates —
kept as two places because they are >500 m apart and neither source
proves they are one place).

## What is NOT covered / known gaps

- **Routes for new places: DONE (2026-11-10).** `routes-seed.json` now has
  27,960 routes: 202 v1 preserved + 17,205 Chichawatni → new places +
  10,553 hub↔hub. Every v2 place has exactly one Chichawatni → place route.
  Full method, counts and caveats: "Distances — REVISION v2" section below.
- **Tehsil null (2 places):** Ranian (31.708, 74.518, near the
  India border — no OSM tehsil polygon covers it) and Bahawalpur city
  (29.403, 71.652 — Bahawalpur district polygon exists, but no
  Bahawalpur tehsil polygon was in the fetched OSM relations).
  Never guessed; left null.
- **District null (1,358 places):** Gujranwala district 670 places
  (Gujranwala Saddar 542, Kamoke 31, Nowshera Virkan 97, plus Gujranwala
  City tehsil places) — NO Gujranwala District relation exists in OSM;
  Islamabad 687 places (Zones 1/III/IV/V/2) — Islamabad Capital
  Territory has no district relation in OSM; Ranian 1 place (border).
  Tehsils for all of these ARE present.
- **OSM is sparse in places:** Vehari area returned only 12 OSM place
  nodes in 30 km, Harappa only 33 in 20 km. GeoNames filled both areas,
  but a village missing from BOTH sources is still missing.
- **GeoNames quality limits:** chak names are spelled out in words
  ("Chak Eight Eleven Left" instead of "8/11-L"); some settlements are
  recorded twice under slightly different spellings/coordinates beyond
  the 500 m dedupe radius; GeoNames `alternates` are kept as aliases
  (published names, not invented). One OSM node is literally named "3"
  (alias "Chak 273 EB", Burewala tehsil) — kept as OSM gives it.
- **Overpass flakiness (2026-11-10):** 502 "at capacity" and 180 s
  timeouts hit repeatedly on all 3 mirrors (overpass-api.de,
  overpass.kumi.systems, overpass.private.coffee). Mitigations that
  worked: per-area queries with resume files, exponential backoff
  (30 s → 480 s), node-only queries (the node+way query was too heavy
  and was dropped mid-run), admin geometry by explicit relation ID in
  chunks of 8 (a bbox `out geom` query never completed), and single
  relation fetches for the one stubborn chunk. Two VM restarts during
  the run lost only in-flight queries — resume files saved everything.
  One admin relation (Lodhran District, 16117647) failed all attempts
  and is still missing; it likely covers zero seeded places.
- **Admin boundary caveat:** OSM names for Pakistani admin units are
  Urdu-script (`name`), with `name:en` as the English name. Area lookup
  by English name returns nothing — bbox listing + ID fetch is the
  working method. India/AJK use admin_level 6 for tehsils, so level-6
  relations ending in "Tahsil"/"Tehsil" were excluded as districts
  (25 such relations). Tehsil/district values come ONLY from
  point-in-polygon against these boundaries, never from guessing.

## Reproduce

```bash
python3 -m venv ~/workspace/.venv-v2places
~/workspace/.venv-v2places/bin/python scripts/fetch_places_v2.py osm    # 22 areas, resume per area
~/workspace/.venv-v2places/bin/python scripts/fetch_places_v2.py admin  # 3 tiles + 34 geom chunks
~/workspace/.venv-v2places/bin/python scripts/fetch_places_v2.py merge  # builds public/data/places.json
```

Merge input is the immutable v1 artifact `data/raw/places-all.json`
(123 places) — NEVER re-merge from `public/data/places.json` once it is
v2: the script aborts if the input looks like v2 (this exact mistake
stripped all GeoNames aliases once during the build, and was caught and
rebuilt from v1). HTTP is via curl subprocess only (Python urllib hangs
on this VM with the proxy env).

## Distances — REVISION v2 (2026-11-10)

Script: `scripts/fetch_distances_v2.py` (stages `table`, `crosscheck`,
`tollmap`, `build`; resume files in `data/raw/routes-v2-state.json`).
HTTP via curl subprocess only (Python urllib hangs on this VM).
Seed: `public/data/routes-seed.json` (27,960 rows, 26,750,694 bytes / ~25.5 MB
— the app team should note the size; lazy-loading or splitting the seed
may be needed, that is not this agent's call).

### Counts

| | Count |
|---|---|
| Routes total | 27,960 |
| — v1 preserved verbatim (only a `tolls` field added) | 202 |
| — new Chichawatni → place | 17,205 |
| — new hub↔hub (one row per unordered pair) | 10,553 |
| Chichawatni → place coverage | 17,327 / 17,327 places (exactly one route each) |
| Routes missing (no OSRM route found) | 0 |
| OSRM table nulls (unreachable pairs) | 0 of 38,643 pairs fetched |

Method: OSRM TABLE service (`router.project-osrm.org/table/v1/driving/`),
Chichawatni as single source, destinations in batches of 100 (174 batches)
+ one table call per hub source, destinations = all 147 hubs (146 calls).
`straight_km` = haversine from place coordinates (same formula as
`src/lib/calc.ts`); `road_straight_ratio` flagged `ratio>2.0 needs review`
above 2.0 (65 rows). `fetched_at: 2026-11-10` on new rows; v1 rows keep
`2026-11-09`. Spot-checks vs v1 are identical (Lahore 236.35, Sahiwal 47.23,
Multan 132.48, Sargodha 202.72 km) — OSRM data unchanged since v1.
Hub↔hub direction: alphabetically-first place id → second (v1 rows keep
their original direction; one row per unordered pair — a first build that
added 13 reverse-direction duplicates was caught by the sanity check and
rebuilt, see build log).

### Valhalla cross-check

48 routes (9 known deviations + 15 cities/hubs + 24 stratified villages),
Valhalla demo (`valhalla1.openstreetmap.de`, costing auto), 0 failures.
17 deviate >10% — the 9 known ones plus 8 new: chak-17eb 14.1%,
jhang-city 84.28%, chak-one-hundred-ten-twelve-left 30.37%,
chak-one-hundred-twenty-three-seven-e-right 12.06%, 102 48.26%,
chak-51sp 43.77%, chak-701-143-b 43.33%, mir-waia 63.7%.
All 17 carry `VERIFY WITH ODOMETER` in the seed. The 9 known routes keep
their stored v1 OSRM km AND v1 verified values; the fresh v2 Valhalla
re-check returned IDENTICAL values for all 9 (no drift). Full table:
`data/CROSSCHECK-v2.md`; raw: `data/raw/routes-v2-crosscheck.json`.
Valhalla tends to take much longer (often motorway) routes where it
disagrees — the odometer check, not either engine, settles those 17.

### Toll-plaza mapping (route geometry × OSM plazas)

Method (exact, auditable): (a) corridor pre-filter — haversine
point-to-segment distance (equirectangular local projection) from each of
the 81 plazas in `data/tolls.json` to the straight from→to segment; plaza
within **25 km** ⇒ candidate route. (b) Candidate routes ONLY get a full
OSRM route fetch (`overview=full&geometries=geojson`) and a precise
point-to-line intersection: plaza within **60 m** of the route LineString
⇒ crossed. (c) Routes with no plaza within 25 km of the corridor get zero
plazas by method — full-geometry intersection is NOT claimed for those.

**Corridor finding — the pre-filter barely filters.** 27,327 of 27,973
candidate pairs (97.7%) needed a geometry fetch; only 646 routes get zero
plazas by corridor. Reason: plaza toll-12 sits ~4.5 km from Chichawatni,
so EVERY Chichawatni-origin straight segment passes within 25 km of it
(the segment starts at the origin, which is itself within 25 km of the
plaza). The 25 km threshold is wide relative to the region. Geometry
fetches: 27,327 (6 workers, ~1.6/s, 0 failures; 13 of them were for the
reverse-duplicate rows later removed). Result: 20,548 routes cross ≥1
plaza, 63,599 plaza assignments, 73 of 81 plaza ids used (41 of 44 named
plazas; 26,257 assignments are unnamed plazas, mostly toll-12 on routes
leaving Chichawatni). 7,412 routes cross no plaza (`totalOut: 0`).
Every route carries a `tolls` field:
`{plazas: [{id, name, fareOut, fareBack, verified}], totalOut, totalBack,
asOf, source}`. `name` is null for the 37 unnamed OSM plazas — never
invented. Raw per-batch results: `data/raw/routes-v2-tollmap-*.json`
(547 files, 12 MB); candidates: `data/raw/routes-v2-tollmap-candidates.json`.

### Fares (read fresh from data/tolls.json at build time)

At build (2026-11-10 ~15:28 PKT) `tolls.json` had **6 plazas with verified
fares** (Rs 100 out / Rs 100 back, effective 2026-07-10, N-5 plazas
toll-07, toll-13, toll-16, toll-51, toll-71 Mandra, toll-81 Sang jani).
Route fare coverage: all fares known 6,289 routes; partial (some plazas
verified, some not) 1,330; no fare known 12,929; zero plazas 7,412.
`totalOut`/`totalBack` known on 13,701 routes (6,289 + 7,412); totals are
null — never a partial sum — when any crossed plaza lacks a verified fare.
`asOf`/`source` are set only when the totals are fully known.
No fare was filled from memory or from the reported Rs 100 figure by this
agent; values are exactly what the fare agent wrote in `tolls.json`.
**`motorway_tables` (9 full-route pair fares, e.g. M-2 Lahore→Islamabad
Rs 1,430) are NOT applied to route totals:** they are full-route fares
for named endpoint pairs, and a Chichawatni-origin route joins/leaves
motorways part-way — the entry/exit interchange per route is not
established (no interchange table), so applying a full-route fare would
overstate the toll. Routes crossing motorway plazas therefore show null
totals until per-plaza or per-route pair fares are established. That is
the app/fare team's next step, not a silent guess here.

### Reliability notes (what went wrong, what held)

- OSRM demo server throttled twice (~30–35 min stalls, 09:24–09:54 and
  09:57–10:33 UTC) after bursts of fast calls; 2 hub table calls failed
  with curl exit 28 during a stall and both recovered on retry. Final
  OSRM failure count: **0**. Valhalla: 0 failures. Pacing that worked:
  2 s between table calls, 6 geometry workers.
- Two VM restarts SIGTERM'd the tollmap run (run1 at 13,350 routes, run2
  at 22,750); resume files saved everything, run3 finished the last
  4,577. No batch file was corrupted.
- Edge cases in the seed (all genuine OSRM output, kept and flagged, not
  invented): 3 routes with km < straight-line — chichawatni--block-three
  (0.45 vs 0.79 km) and chichawatni--block-two (1.40 vs 1.47 km) are
  sub-km endpoint-snapping artifacts; place-9--vehari (0.0 km) is a
  coincident-coordinate pair (place-9 IS Vehari, 0.11 km apart).
  12 routes with km == straight_km are all 0.0/0.0 coincident-coordinate
  pairs (GeoNames duplicate records sitting exactly on a hub, e.g.
  arifwala--place-106); 14 routes total have km 0.0.
- Stale entries in `data/raw/routes-v2-state.json` (`table_failures` still
  lists hub-place-121 / hub-place-184 from the throttled smoke run) are
  historical only — both hubs were re-fetched OK in the full run; the
  build log is the authoritative record.

### What is still missing

- Odometer verification for the 17 flagged routes (9 known + 8 new) —
  still the user's check, as in v1.
- Motorway pair-fare application (see above) needs entry/exit
  interchange derivation per route.
- 75 of 81 plazas have no verified fare; every route crossing one shows
  "Fare not verified - enter" until the fare agent verifies it.
- "Exact" km means routing-engine accuracy (OSRM on OSM data), not
  surveyed distance.

### Reproduce

```bash
python3 scripts/fetch_distances_v2.py table       # 174 chi batches + 146 hub calls
python3 scripts/fetch_distances_v2.py crosscheck  # 48 Valhalla routes
python3 scripts/fetch_distances_v2.py tollmap --workers 6  # 27,327 geometry fetches
python3 scripts/fetch_distances_v2.py build       # assembles public/data/routes-seed.json
```

Build inputs are frozen: v1 rows from `data/raw/routes-seed-v1.json`
(202 rows, from git HEAD — the build NEVER reads the live
`routes-seed.json` as its v1 source). Raw table responses:
`data/raw/routes-v2-table-*.json` (320 files, 9.4 MB). Build log:
`data/raw/routes-v2-build-log.json`.
