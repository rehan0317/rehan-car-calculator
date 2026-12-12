# Valhalla cross-check — REVISION v2

Fetched 2026-11-10. OSRM = OSRM demo server (router.project-osrm.org, table service, same values as in `routes-seed.json`). Valhalla = Valhalla demo (valhalla1.openstreetmap.de, costing auto). Deviation % = |Valhalla − OSRM| / OSRM × 100. OSRM stays the seed source; every route deviating >10% is flagged VERIFY WITH ODOMETER.

## The 9 known-deviation routes (v1, re-checked)

These 9 keep their stored v1 OSRM km and their v1 verified values in `routes-seed.json` — a re-fetch never silently replaces them. The table below shows the FRESH Valhalla re-check from this run next to the stored v1 Valhalla value, so any drift is visible.

| Route | OSRM km (seed) | Valhalla km (v1 stored) | Valhalla km (fresh v2) | Deviation % (fresh) |
|---|---|---|---|---|
| chichawatni--sargodha | 202.72 | 339.28 | 339.28 | 67.36 |
| chichawatni--jhang | 92.81 | 159.01 | 159.01 | 71.33 |
| chichawatni--lahore-airport | 218.51 | 263.19 | 263.19 | 20.45 |
| chichawatni--rawalpindi | 443.86 | 527.1 | 527.1 | 18.75 |
| chichawatni--islamabad | 454.7 | 528.17 | 528.17 | 16.16 |
| chichawatni--multan | 132.48 | 153.57 | 153.57 | 15.92 |
| chichawatni--arifwala | 57.62 | 66.61 | 66.61 | 15.6 |
| chichawatni--sheikhupura | 230.21 | 259.59 | 259.59 | 12.76 |
| chichawatni--osm-4427361667 | 7.1 | 9.3 | 9.3 | 30.99 |

## Full cross-check table (48 routes)

| Route | Type | OSRM km | Valhalla km | Deviation % | >10% |
|---|---|---|---|---|---|
| chichawatni--sargodha | city | 202.72 | 339.28 | 67.36 | YES |
| chichawatni--jhang | city | 92.81 | 159.01 | 71.33 | YES |
| chichawatni--lahore-airport | airport | 218.51 | 263.19 | 20.45 | YES |
| chichawatni--rawalpindi | city | 443.86 | 527.1 | 18.75 | YES |
| chichawatni--islamabad | city | 454.7 | 528.17 | 16.16 | YES |
| chichawatni--multan | city | 132.48 | 153.57 | 15.92 | YES |
| chichawatni--arifwala | town | 57.62 | 66.61 | 15.6 | YES |
| chichawatni--sheikhupura | city | 230.21 | 259.59 | 12.76 | YES |
| chichawatni--osm-4427361667 | village | 7.1 | 9.3 | 30.99 | YES |
| chichawatni--al-falah-modern-city | town | 123.33 | 123.89 | 0.45 |  |
| chichawatni--bahawalpur | city | 193.91 | 194.85 | 0.48 |  |
| chichawatni--bodla-town | town | 38.09 | 38.63 | 1.42 |  |
| chichawatni--burewala | town | 50.6 | 50.75 | 0.3 |  |
| chichawatni--chak-12-8-r | town | 74.06 | 70.28 | 5.1 |  |
| chichawatni--chak-17eb | town | 63.78 | 72.77 | 14.1 | YES |
| chichawatni--faisalabad | city | 142.78 | 143.06 | 0.2 |  |
| chichawatni--faisalabad-2 | town | 142.14 | 142.41 | 0.19 |  |
| chichawatni--gujranwala | city | 293.24 | 315.4 | 7.56 |  |
| chichawatni--gujranwala-3 | town | 293.19 | 315.84 | 7.73 |  |
| chichawatni--harappa | town | 23.51 | 23.52 | 0.04 |  |
| chichawatni--jhang-city | town | 96.4 | 177.65 | 84.28 | YES |
| chichawatni--kasur | city | 203.4 | 209.85 | 3.17 |  |
| chichawatni--khanewal | city | 83.7 | 84.24 | 0.65 |  |
| chichawatni--lahore | city | 236.35 | 236.54 | 0.08 |  |
| chichawatni--akbar-ke-kathia | village | 7.98 | 7.99 | 0.13 |  |
| chichawatni--chak-one-hundred-ten-twelve-left | village | 7.21 | 9.4 | 30.37 | YES |
| chichawatni--ishaq-di-bhani | village | 12.56 | 12.58 | 0.16 |  |
| chichawatni--adda-chanddni | village | 13.04 | 13.98 | 7.21 |  |
| chichawatni--chak-five-eleven-left | village | 18.72 | 18.73 | 0.05 |  |
| chichawatni--chak-one-hundred-twenty-three-seven-e-right | village | 30.34 | 34.0 | 12.06 | YES |
| chichawatni--firdaus | village | 16.84 | 16.87 | 0.18 |  |
| chichawatni--nanak-sar | village | 23.77 | 23.79 | 0.08 |  |
| chichawatni--102 | village | 51.64 | 76.56 | 48.26 | YES |
| chichawatni--chak-51sp | village | 56.94 | 81.86 | 43.77 | YES |
| chichawatni--chak-ninety-five-twelve-left | village | 40.23 | 41.02 | 1.96 |  |
| chichawatni--chak-seven-hundred-one-hundred-forty-three-b | village | 77.99 | 111.78 | 43.33 | YES |
| chichawatni--chak-two-hundred-ninety-five | village | 51.31 | 51.48 | 0.33 |  |
| chichawatni--magneja | village | 38.8 | 38.89 | 0.23 |  |
| chichawatni--1-249 | village | 135.41 | 135.67 | 0.19 |  |
| chichawatni--chah-nur-muhammad | village | 110.56 | 109.1 | 1.32 |  |
| chichawatni--chak-sixty-seven-ten-right | village | 92.03 | 92.6 | 0.62 |  |
| chichawatni--ismailpur | village | 119.12 | 117.69 | 1.2 |  |
| chichawatni--osm-9244417085 | village | 89.45 | 95.53 | 6.8 |  |
| chichawatni--1 | village | 147.32 | 159.68 | 8.39 |  |
| chichawatni--chak-one-hundred-forty-seven-ten-right-branch | village | 116.23 | 116.87 | 0.55 |  |
| chichawatni--gulshan-e-ayazk | village | 297.69 | 319.91 | 7.46 |  |
| chichawatni--mir-waia | village | 116.05 | 189.97 | 63.7 | YES |
| chichawatni--place-859 | village | 225.41 | 225.63 | 0.1 |  |

## Summary

- Routes cross-checked: 48 (9 known deviations + 15 cities/hubs + 24 villages)
- Deviating >10%: 17 — chichawatni--sargodha, chichawatni--jhang, chichawatni--lahore-airport, chichawatni--rawalpindi, chichawatni--islamabad, chichawatni--multan, chichawatni--arifwala, chichawatni--sheikhupura, chichawatni--osm-4427361667, chichawatni--chak-17eb, chichawatni--jhang-city, chichawatni--chak-one-hundred-ten-twelve-left, chichawatni--chak-one-hundred-twenty-three-seven-e-right, chichawatni--102, chichawatni--chak-51sp, chichawatni--chak-seven-hundred-one-hundred-forty-three-b, chichawatni--mir-waia
- Valhalla failures (no second-source value): 0 — none
- No drift on the 9: the fresh v2 Valhalla values are IDENTICAL to the v1
  stored values for all 9 routes (same numbers to 2 decimals, one day apart).
- Routes flagged VERIFY WITH ODOMETER in `routes-seed.json`: the 9 known ones (v1 values kept) plus every new >10% route above.
- Raw responses: `data/raw/routes-v2-crosscheck.json`.

## Verification pass 2026-11-11 (164 routes — fresh OSRM + Valhalla)

Fetched 2026-11-11. Stored km = OSRM demo (router.project-osrm.org), fetched 2026-11-09 (202 routes) / 2026-11-10 (27,758 routes). Fresh OSRM = OSRM demo route API, same coords, re-fetched today. Valhalla = Valhalla demo (valhalla1.openstreetmap.de, costing auto), re-fetched today. Deviation % = |other − stored| / stored × 100. Script: scripts/verify_routes_2026-11-11.py. Raw responses: data/raw/routes-v2-crosscheck-2026-11-11.json.

Sets checked (unique routes 164): A — Chichawatni ↔ 10 named hubs (Lahore, Lahore Airport, Islamabad, Rawalpindi, Multan, Faisalabad, Sargodha, Jhang, Sheikhupura, Arifwala) + all 45 hub↔hub pairs among them present in the seed = 55 routes. B — the 17 routes flagged >10% (VERIFY WITH ODOMETER) = 17 routes. C — stratified sample of 100 Chichawatni → village routes, proportional by district across 28 districts, evenly spaced by straight-line distance within each district.

### Headline result

- Fresh OSRM reproduces the stored km EXACTLY on 164/164 routes (max deviation 0.0%). Zero drift in the 1–2 days since fetch. No route was wrong by the fix rule (fresh OSRM and Valhalla agreeing with each other but both >10% from stored) — so **0 fixes, 0 flag removals, routes-seed.json unchanged**.
- Valhalla disagrees >10% with the stored/OSRM km on 84/164 routes (17 already flagged + 24 hub↔hub + 43 village sample). Valhalla alone never overrules OSRM per the locked rule: its auto costing systematically picks much longer roads in this region (e.g. via motorways), so the gap is an engine difference, not a stored-value error. The 17 VERIFY WITH ODOMETER flags stay — ground truth is still the owner's odometer.
- All 17 flagged routes re-confirmed: fresh OSRM == stored AND Valhalla today == stored verified_km, identical to the third day running (v1, 2026-11-10, 2026-11-11).
- API failures: 0 OSRM, 0 Valhalla.
- Coverage of this pass: 164/27,960 routes (0.59%). Combined with the 2026-11-10 48-route check (19 overlapping), 193 unique routes cross-checked overall (0.69%). No claim of 100% — the remaining 27,767 routes are OSRM values from the same fetch, unverified by a second source.
- No new VERIFY WITH ODOMETER flags were added for the 67 newly found >10% Valhalla deviations (24 hub↔hub + 43 village sample) — flagging them is the owner/parent's decision, not this pass's. They are listed below so the decision can be made from data.

### Every Valhalla deviation >10% (84 routes — stored / fresh OSRM / Valhalla)

| Route | Sets | Stored km | Fresh OSRM km | Valhalla km | Deviation % (Valhalla vs stored) |
|---|---|---|---|---|---|
| chichawatni--harreyanwala | C | 73.59 | 73.59 | 147.4 | 100.3 |
| chichawatni--jhang-city | B | 96.4 | 96.4 | 177.65 | 84.28 |
| arifwala--sargodha | A | 228.32 | 228.32 | 401.56 | 75.88 |
| chichawatni--jhang | A,B | 92.81 | 92.81 | 159.01 | 71.33 |
| chichawatni--sargodha | A,B | 202.72 | 202.72 | 339.28 | 67.36 |
| chichawatni--mir-waia | B | 116.05 | 116.05 | 189.97 | 63.7 |
| chichawatni--tarejwala-khu | C | 117.66 | 117.66 | 191.57 | 62.82 |
| chichawatni--basti-nunan | C | 100.63 | 100.63 | 163.59 | 62.57 |
| chichawatni--khairuwala-bangla | C | 118.72 | 118.72 | 191.48 | 61.29 |
| chichawatni--basti-rasalewala | C | 87.17 | 87.17 | 139.36 | 59.87 |
| chichawatni--dera-chaudhary-muhammad-hayat | C | 217.95 | 217.95 | 342.55 | 57.17 |
| chichawatni--chak-one-hundred-eighty-five-b-nine-left | C | 29.79 | 29.79 | 46.6 | 56.43 |
| chichawatni--chak-ninety-western-branch | C | 99.23 | 99.23 | 153.22 | 54.41 |
| chichawatni--88-3 | C | 214.83 | 214.83 | 327.31 | 52.36 |
| chichawatni--113-2 | C | 187.68 | 187.68 | 281.98 | 50.25 |
| arifwala--jhang | A | 147.9 | 147.9 | 221.29 | 49.62 |
| chichawatni--102 | B | 51.64 | 51.64 | 76.56 | 48.26 |
| chichawatni--chak-one-hundred-forty-2 | C | 153.12 | 153.12 | 225.93 | 47.55 |
| faisalabad--sheikhupura | A | 98.29 | 98.29 | 145.02 | 47.54 |
| chichawatni--chak-51sp | B | 56.94 | 56.94 | 81.86 | 43.77 |
| chichawatni--chak-seven-hundred-one-hundred-forty-three-b | B | 77.99 | 77.99 | 111.78 | 43.33 |
| chichawatni--nawan-chak-rakh-kakki-kohna | C | 77.29 | 77.29 | 107.76 | 39.42 |
| lahore-airport--sheikhupura | A | 49.36 | 49.36 | 68.54 | 38.86 |
| lahore-airport--rawalpindi | A | 287.36 | 287.36 | 388.6 | 35.23 |
| lahore--rawalpindi | A | 276.65 | 276.65 | 370.94 | 34.08 |
| chichawatni--mallian-khurd | C | 209.3 | 209.3 | 278.3 | 32.97 |
| lahore-airport--islamabad | A | 295.56 | 295.56 | 389.68 | 31.84 |
| lahore--sheikhupura | A | 38.65 | 38.65 | 50.88 | 31.64 |
| chichawatni--osm-4427361667 | B | 7.1 | 7.1 | 9.3 | 30.99 |
| arifwala--rawalpindi | A | 450.53 | 450.53 | 589.38 | 30.82 |
| lahore--islamabad | A | 284.84 | 284.84 | 372.01 | 30.6 |
| chichawatni--chak-one-hundred-ten-twelve-left | B | 7.21 | 7.21 | 9.4 | 30.37 |
| lahore-airport--faisalabad | A | 150.61 | 150.61 | 195.66 | 29.91 |
| arifwala--islamabad | A | 461.37 | 461.37 | 590.46 | 27.98 |
| rawalpindi--sheikhupura | A | 263.74 | 263.74 | 335.54 | 27.22 |
| jhang--sargodha | A | 111.1 | 111.1 | 140.46 | 26.43 |
| lahore--faisalabad | A | 141.96 | 141.96 | 178.0 | 25.39 |
| multan--sargodha | A | 284.78 | 284.78 | 356.51 | 25.19 |
| chichawatni--bhaini-nunandi | C | 114.59 | 114.59 | 143.09 | 24.87 |
| chichawatni--yareywala | C | 159.25 | 159.25 | 198.09 | 24.39 |
| islamabad--sheikhupura | A | 271.88 | 271.88 | 335.7 | 23.47 |
| chichawatni--lahore-airport | A,B | 218.51 | 218.51 | 263.19 | 20.45 |
| chichawatni--dhok-parian | C | 426.51 | 426.51 | 511.21 | 19.86 |
| jhang--rawalpindi | A | 326.19 | 326.19 | 389.87 | 19.52 |
| jhang--sheikhupura | A | 177.72 | 177.72 | 212.06 | 19.32 |
| chichawatni--rawalpindi | A,B | 443.86 | 443.86 | 527.1 | 18.75 |
| chichawatni--place-1254 | C | 317.55 | 317.55 | 377.0 | 18.72 |
| chichawatni--dhok-mustaqim | C | 441.17 | 441.17 | 522.62 | 18.46 |
| rawalpindi--sargodha | A | 238.36 | 238.36 | 282.26 | 18.42 |
| chichawatni--luddan | C | 119.04 | 119.04 | 140.38 | 17.93 |
| chichawatni--basti-jhedwala | C | 122.12 | 122.12 | 143.47 | 17.48 |
| chichawatni--place-1304 | C | 432.09 | 432.09 | 505.54 | 17.0 |
| chichawatni--kalri | C | 436.82 | 436.82 | 510.29 | 16.82 |
| chichawatni--shiekhpur | C | 437.74 | 437.74 | 511.24 | 16.79 |
| chichawatni--kainthl | C | 460.34 | 460.34 | 537.02 | 16.66 |
| chichawatni--gogra | C | 444.09 | 444.09 | 517.68 | 16.57 |
| chichawatni--bhaikar-akku | C | 451.42 | 451.42 | 524.89 | 16.28 |
| chichawatni--islamabad | A,B | 454.7 | 454.7 | 528.17 | 16.16 |
| chichawatni--chak-one-hundred-twenty-one-seven-e-right | C | 25.85 | 25.85 | 30.02 | 16.13 |
| chichawatni--multan | A,B | 132.48 | 132.48 | 153.57 | 15.92 |
| islamabad--jhang | A | 338.71 | 338.71 | 391.86 | 15.69 |
| chichawatni--arifwala | A,B | 57.62 | 57.62 | 66.61 | 15.6 |
| chichawatni--pandal | C | 489.0 | 489.0 | 563.64 | 15.26 |
| chichawatni--talian-ni-kas | C | 483.21 | 483.21 | 556.69 | 15.21 |
| chichawatni--hariala | C | 484.7 | 484.7 | 558.2 | 15.16 |
| chichawatni--mughalpura | C | 217.85 | 217.85 | 250.78 | 15.12 |
| chichawatni--kalal | C | 485.7 | 485.7 | 558.72 | 15.03 |
| chichawatni--gambhir-garan | C | 489.99 | 489.99 | 563.49 | 15.0 |
| chichawatni--nawan-pind-3 | C | 237.84 | 237.84 | 272.08 | 14.4 |
| chichawatni--chak-17eb | B | 63.78 | 63.78 | 72.77 | 14.1 |
| chichawatni--meharpura | C | 204.96 | 204.96 | 233.36 | 13.86 |
| islamabad--sargodha | A | 248.88 | 248.88 | 282.42 | 13.48 |
| jhang--lahore-airport | A | 234.95 | 234.95 | 266.16 | 13.28 |
| chichawatni--sheikhupura | A,B | 230.21 | 230.21 | 259.59 | 12.76 |
| chichawatni--chak-214-gb-jarar | C | 70.3 | 70.3 | 79.17 | 12.62 |
| chichawatni--chak-fifteen-khidar-branch | C | 73.37 | 73.37 | 82.38 | 12.28 |
| chichawatni--doctor-nazir-di-bhini | C | 101.19 | 101.19 | 113.51 | 12.18 |
| chichawatni--chak-one-hundred-twenty-three-seven-e-right | B | 30.34 | 30.34 | 34.0 | 12.06 |
| chichawatni--tanbipura | C | 203.59 | 203.59 | 227.68 | 11.83 |
| multan--sheikhupura | A | 324.79 | 324.79 | 362.88 | 11.73 |
| chichawatni--mariwala-2 | C | 146.36 | 146.36 | 163.51 | 11.72 |
| chichawatni--chak-ten-khidar-branch | C | 82.36 | 82.36 | 91.38 | 10.95 |
| chichawatni--ahmadabad-4 | C | 136.37 | 136.37 | 151.27 | 10.93 |
| chichawatni--place-1223 | C | 312.84 | 312.84 | 344.8 | 10.22 |

All other 80 checked routes: fresh OSRM == stored exactly, Valhalla within 10% of stored.

## 2026-11-11 — Google Maps hub check (owner order: Google Maps is the authority)

Browser check of Google Maps directions (recommended/fastest route) Chichawatni to 10 hubs, 2026-11-11 ~11:29 PKT. Stored km set to Google's recommended distance for all 10. Old OSRM values + Valhalla numbers preserved in git history.

| Route | Old km (OSRM) | New km (Google) | Change | Flag |
|---|---|---|---|---|
| lahore | 236.35 | 241 | +2.0% | no flag |
| lahore-airport | 218.51 | 260 | +19.0% | flag removed |
| islamabad | 454.7 | 448 | -1.5% | flag removed |
| rawalpindi | 443.86 | 450 | +1.4% | flag removed |
| multan | 132.48 | 138 | +4.2% | flag removed |
| faisalabad | 142.78 | 143 | +0.2% | no flag |
| sargodha | 202.72 | 224 | +10.5% | flag removed |
| jhang | 92.81 | 92.5 | -0.3% | flag removed |
| sheikhupura | 230.21 | 231 | +0.3% | flag removed |
| arifwala | 57.62 | 62.6 | +8.6% | flag removed |

Notes:
- Lahore Airport: Google recommended (motorway) 260 km, but Google also offers N-5 alternatives 222/226 km; stored OSRM 218.51 was the N-5 road. New flag kept: confirm which road the owner drives (motorway 260 vs N-5 222).
- 7 of the 10 hub flags resolved by this check (Google confirms stored within ~4% or the value was corrected to Google's): Sargodha, Jhang, Islamabad, Rawalpindi, Multan, Arifwala, Sheikhupura. Remaining flagged routes (not Google-checked) keep their flags.
- Google distances are whole-km readings from the Maps UI; duration_min left as OSRM's (traffic-dependent, not used in money maths).
