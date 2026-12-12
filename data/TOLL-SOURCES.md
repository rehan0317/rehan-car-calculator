# Toll data sources — Car Calculator v2 (section E)

## REVISION v2 — 2026-11-10 (this file supersedes the v1 version)

**Headline change vs v1:** the v1 agent concluded "0 verified fares" because it
stopped at `nha.gov.pk` returning 403 and never used the published NHA
notifications reported by the national press. That conclusion was wrong.
The July 2026 NHA notifications were reproduced — table-identical — by
many independent outlets. Under the v2 verification bar (**a fare is
`verified: true` ONLY if cross-checked against 2+ independent published
sources reproducing the NHA notification table**), **6 of 81 plazas now
carry a verified fare (N-5 Car Rs 100 per plaza)** and `motorway_tables`
holds **9 cross-checked full-corridor fares**. **UPDATE 2026-11-11 (§13):
owner rule — real fare where published, else Rs 100/plaza ESTIMATE. The
other 75 plazas are now estimated Rs 100 (verified=false,
estimated=true); zero plazas remain without a fare.**

**Honest labelling, read this first:** "verified" in v2 means
*secondary-source verified*. The NHA PDF itself was never read
(`nha.gov.pk` = 403 on every fetch; Wayback playback = 429). Every fare
below is therefore attributed as **"NHA notification <date> via
<publication> <URL>"** — NEVER "NHA PDF direct". If a human later opens
the NHA PDF (§1, §2 candidates) and confirms the same figures, that
upgrades the attribution to primary-source; until then the secondary
labelling stands.

**Rules applied throughout v2:**
- (a) Motorway figures are FULL-CORRIDOR end-to-end rates, NEVER split
  across plazas and NEVER pro-rated by km. The M-2 per-km figure (Rs 3.98)
  is stored only as a reference column; using it for part-routes would be
  a guess. The only per-plaza fare set anywhere is the N-5 national-highway
  per-plaza rate.
- (b) Attribution per fare reads "NHA notification <date> via
  <publication> <URL>".
- (c) Every stored rate was cross-checked against 2+ published sources.
  Conflicts resolve to the LATEST effective notification with its date.
- (d) A per-plaza fare is set ONLY on a plaza confidently placed on a
  national highway covered by the notification. When in doubt, fare stays
  NULL and the doubt is recorded (§7).

## 1. Official sources tried (every URL, with result) — unchanged from v1

| # | URL tried | Method | Result (2026-11-10) |
|---|---|---|---|
| 1 | https://nha.gov.pk/ | curl | **403** (1.3 s) — access denied |
| 2 | https://www.nha.gov.pk/ | curl | **403** (0.9 s) |
| 3 | http://nha.gov.pk/ | curl | **403** (0.3 s) |
| 4 | https://nha.gov.pk/toll-rates | curl | **403** |
| 5 | https://nha.gov.pk/toll-tax | curl | **403** |
| 6 | https://nha.gov.pk/downloads | curl | **403** |
| 7 | https://nha.gov.pk/notifications | curl | **403** |
| 8 | https://nha.gov.pk/tariff | curl | **403** |
| 9 | https://nha.gov.pk/wp-content/uploads/ | curl | **403** |
| 10 | https://nha.gov.pk/ | browser text fetch | **403** upstream_access_rejected |
| 11 | https://nhmp.gov.pk/ | curl | **200** (31,535 B) — homepage fetched, **0 mentions of "toll"** anywhere in the text; menu has no toll/tariff/rates page. NHMP publishes no toll sheet. |
| 12 | https://www.nhmp.gov.pk/ | curl | **200** |
| 13 | https://nhmp.gov.pk/robots.txt | curl | **200** (no sitemap help) |
| 14 | https://web.archive.org/web/20260714081251/https://nha.gov.pk/ (NHA homepage snapshot, 14 Jul 2026) | curl | **429** (rate-limited) on every attempt (06:06, 06:10, 06:22 UTC) |
| 15 | web.archive.org CDX search for nha.gov.pk PDFs Jul–Aug 2026 | curl | **200** — CDX works; candidate NHA PDFs found (see §2), but playback of every one returned **429** |
| 16 | https://overpass-api.de/api/interpreter (+ /api/status) | curl GET + POST, browser text fetch | **406 Not Acceptable** (nginx) on every attempt, both routes — the main Overpass endpoint is unreachable from this VM |
| 17 | https://overpass.private.coffee/api/interpreter | curl | **000** — timed out (60 s, 0 bytes) |
| 18 | https://overpass.kumi.systems/api/interpreter | curl | **WORKS but very slow** — tiny queries ~60 s, corridor tiles 60–500 s, some 504s; all toll tiles fetched here |
| 19 | https://overpass.nchc.org.tw/api/interpreter | curl | **000** — empty reply from server (1 s) |

Raw fetches saved under `data/raw/tolls/` (HTML + extracted `.txt`); v2
fetches under `data/raw/tolls/v2/` (HTML + `.txt`).

## 2. Verification table — every rate, its sources, its verdict

Car class throughout. "Stored" = entered in `tolls.json` (per-plaza fare
or `motorway_tables` row) with `verified: true`.

### 2a. NHA notification effective 10 July 2026 — "Revised Toll Rates on National Highways & Motorways" (NHA Finance Wing / Revenue Directorate, under Section 10(2)vii of the NHA Act 1991 as amended 2024)

| Rate | Source 1 | Source 2 (+ further) | Effective | Verdict |
|---|---|---|---|---|
| National highways, per plaza, Car **Rs 100** | ProPakistani, 2026-07-10 — https://propakistani.pk/2026/07/10/nha-increases-toll-tax-on-key-highways-and-motorways/ (table: Car 100 / wagon 200 / bus 300) | PakWheels — https://www.pakwheels.com/blog/nha-revised-motorway-toll-rates-pakistan-2026/ (old→new table: NH 70→100); MM News — https://mmnews.tv/nha-increases-toll-tax-on-motorways-and-highways-check-new-rates/ ("Rs100 for cars"); Gari — https://www.gari.pk/news/nha-revises-toll-tax-on-major-motorways-and-highways-5374/ (table 70→100); PakObserver — https://pakobserver.net/pakistan-increases-toll-tax-rates-on-national-highways-motorways/ (Car Rs100); Kashmir English — https://kashmirenglish.pk/nha-increases-toll-tax-on-national-highways-major-motorways/ (Rs 100, GT Road); TechJuice — https://www.techjuice.pk/nha-hikes-toll-tax-across-key-motorways-highways-in-pakistan/; Truth International — https://thetruthinternational.com/nha-revises-toll-rates-across-pakistans-major-highways-and-motorways/ | 2026-07-10 | **STORED** — per-plaza fare on the 6 N-5 plazas (§7); supersedes the April 2025 Rs 70 (§3) |
| M-1 Islamabad–Peshawar, full, Car **Rs 700** | ProPakistani 2026-07-10 (table: Car 700) | PakWheels (M-1 550→700); Gari (M-1 Rs 700 full journey); PakObserver (M-1 Cars Rs700) | 2026-07-10 | **STORED** in `motorway_tables` |
| M-3 Lahore–Abdul Hakeem, full, Car **Rs 1,000** | ProPakistani 2026-07-10 (table: Car 1000) | PakWheels (M-3 800→1000); Gari (M-3 Rs 1,000); PakObserver (M-3 Cars Rs1,000) | 2026-07-10 | **STORED** in `motorway_tables` |
| M-4 Pindi Bhattian–Faisalabad–Multan, full, Car **Rs 1,350** | ProPakistani 2026-07-10 (table: Car 1350) | PakWheels (M-4 →1350); Gari (M-4 Rs 1,350); PakObserver (M-4 Cars Rs1,350) | 2026-07-10 | **STORED** in `motorway_tables` |
| M-5 Multan–Sukkur, full, Car **Rs 1,500** | ProPakistani 2026-07-10 (table: Car 1500) | MM News ("from Rs1,200 to Rs1,500"); Gari (M-5 Rs 1,500); PakObserver (M-5 Cars Rs1,500) | 2026-07-10 | **STORED** in `motorway_tables` |
| M-14 D.I. Khan–Hakla, full, Car **Rs 800** | ProPakistani 2026-07-10 (table: Car 800) | MM News ("from Rs650 to Rs800"); PakObserver (M-14 Cars Rs800); Gari (table 650→800) | 2026-07-10 | **STORED** in `motorway_tables` |
| M-15 Hazara Motorway / E-35 Hassanabdal–Havelian–Mansehra, full, Car **Rs 400** | ProPakistani 2026-07-10 (table: E-35 Car 400) | Gari (table E-35 300→400); Threads table reproduced by Usman Nehal, 2026-07-10 (E-35 300→400) — https://www.threads.com/@usmannehal/post/Dan_g1HlQ2R | 2026-07-10 | **STORED** in `motorway_tables` as "M-15 (Hazara Motorway / E-35)". Identity check: M-15 = Hazara Motorway, formerly E-35 Expressway — https://en.wikipedia.org/wiki/M-15_motorway_(Pakistan) |
| E-75 Islamabad–Murree Dual Carriageway, Car **Rs 300** | ProPakistani 2026-07-10 (table: Car 300) | Geo Fact Check — https://www.geo.tv/latest/677462-fact-check-no-new-tax-imposed-on-entry-to-murree (NHA GM Revenue Ahmed Hassan confirms the notification and the July 10, 2026 effective date; E-75 Car Rs 300 each way); Gari (table 200→300) | 2026-07-10 | **STORED** in `motorway_tables` |
| Kohat Tunnel (N-55), Car **Rs 250** | ProPakistani 2026-07-10 (table: Car 250) | WatanMotors — https://www.watanmotors.pk/tools/motorway-toll-tax ("The Kohat Tunnel on N-55 costs a car Rs 250"); Gari (table 200→250) | 2026-07-10 | **STORED** in `motorway_tables` (from/to = the tunnel itself; it is a single-point toll, not a corridor) |

### 2b. Separate M-2 notice — Lahore–Islamabad, FWO/MORE concession (NOT part of the July 10 notification)

| Rate | Source 1 | Source 2 (+ further) | Effective | Verdict |
|---|---|---|---|---|
| M-2 Lahore–Islamabad, full, Car **Rs 1,430**; **Rs 3.98/km** | Dawn, 2026-07-06, Syed Irfan Raza — https://www.dawn.com/news/2013174 ("7 per cent… Rs1,430 for cars, jeeps and taxis… in effect till April 23, 2027"; MORE/FWO concession) | ProPakistani, 2026-07-05 — https://propakistani.pk/2026/07/05/nha-increases-lahore-islamabad-motorway-toll-rates/ (table: 3.98 / 1,430); Daily Ausaf — https://dailyausaf.com/en/pakistan/nha-increases-m-2-motorway-toll-rates-by-7-percent-from-july-5/ (1,430; Rs3.98/km); The Neutral — https://theneutral.pk/lahore-islamabad-motorway-toll-rates-increased-by-nha/ (1,430; 5 Jul 2026–23 Apr 2027); NewsGuru — https://newsguru.pk/pakistan/nha-increases-m-2-motorway-toll-rates-by-7/ (1,430; 3.98/km) | 2026-07-05 to 2027-04-23 | **STORED** in `motorway_tables` (per_km 3.98 kept as reference ONLY — never use it to price part-routes) |

**No return-ticket / fare_back anywhere:** no source lists a different
return fare. Motorway "return" figures in secondary calculators are just
2× one-way. `fare_back = fare_out` in `tolls.json` is the spec default,
not a published fare — recorded as such.

**Conflicting secondary source — DO NOT USE:** plandrivo.com
("Motorway Toll Tax Calculator", fetched 2026-11-10) claims M-3 Car
Rs 940, M-4 Rs 1,380, M-5 Rs 1,480, M-9 Rs 430 (matrix) / Rs 400 (trip
page), M-11 Rs 260, M-16 Rs 250 (matrix) / Rs 550 (trip page) — different
from the July 10 notification figures above and internally inconsistent
with its own pages. Excluded (carried over from v1; re-confirmed v2).

## 3. THE N-5 CONFLICT — Rs 70 (April 2025) vs Rs 100 (July 2026): RESOLVED

**Both figures are real. They are two successive notifications, not a
disagreement between sources.**

| Figure | Notification | Sources (fetched 2026-11-10, raw in `data/raw/tolls/v2/`) |
|---|---|---|
| National highways Car **Rs 70** (vans Rs 150, buses Rs 250) | NHA notification, **effective 1 April 2025** (notification issued ~20 Mar 2025; second hike in three months of 2025) | Profit Pakistan Today, 2025-03-23 — https://profit.pakistantoday.com.pk/2025/03/23/nha-increases-toll-taxes-on-highways-and-motorways-from-april-1 ("Rs70 for cars, Rs150 for vans, Rs250 for buses… effective April 1, 2025"; M-1 500→550, M-3 700→800); Insight Pakistan — https://insightpakistan.pk/nha-toll-tax-increases-once-again-in-just-three-months-of-2025/ (Car Rs 70; M-1 550, M-3 800); Tribune — https://tribune.com.pk/story/2535826/nha-imposes-heavy-toll-tax-hike-for-second-time-this-year (Rs 70 / 150 / 250); Daily Pakistan, 2025-03-23 — https://en.dailypakistan.com.pk/23-Mar-2025/nha-announces-toll-tax-hike-on-motorways-highways (Rs70/150/250; M-1 550, M-3 800); The Nation, 2025-03-22 — https://www.nation.com.pk/22-Mar-2025/nha-announces-toll-tax-hike-on-national-highways; Business Recorder — https://www.brecorder.com/news/amp/40354224; PakWheels — https://www.pakwheels.com/blog/highways-motorways-toll-tax-rates-raised-again/ (table: NH Car 70, Kohat 200, IMDCW 200); IncPak — https://www.incpak.com/auto/nha-revised-motorways-and-highways-toll-rates-from-april-1/ (table: NH Car 70; M-1 550, M-3 800, M-4 1050, M-5 1200, M-14 650, E-35 300) |
| National highways Car **Rs 100** (wagons Rs 200, buses Rs 300) | NHA notification, **effective 10 July 2026** | 8 outlets, §2a (ProPakistani, PakWheels, MM News, Gari, PakObserver, Kashmir English, TechJuice, Truth International) — every one prints the old→new column NH **70 → 100** |

**Resolution (rule c — latest effective notification wins): Rs 100 is
stored, effective 2026-07-10. Rs 70 is SUPERSEDED and must not be used.**
The July 10 old→new columns (NH 70→100, M-1 550→700, M-3 800→1000,
M-4 1050→1350, M-5 1200→1500, M-14 650→800, E-35 300→400, Kohat
200→250, E-75 200→300) match the April 2025 notification figures
exactly — the two notifications chain together cleanly, which is itself
a cross-check that both tables are the same notification series.

**Correction to a v1 line:** v1 wrote "Previous (April 5 2026)
notification had M-4 Car at Rs 1,300 and national highways at Rs 100".
That April 2026 increase never took effect: Pakistan Today, 2026-04-03
— https://www.pakistantoday.com.pk/2026/04/03/government-withdraws-toll-tax-increase-on-national-highways-for-current-fiscal-year —
reports the government withdrew the NHA notification issued April 1,
2026 and stopped the increase scheduled for April 5, 2026, freezing
adjustments for FY 2025-26. The in-force previous rates were therefore
the April 2025 ones (NH 70, M-4 1050 — confirmed by the IncPak April
2025 table and by the July 10 old column). The v1 "April 5 2026"
figures are struck; do not use them.

## 4. NHA notification PDFs located but NOT readable — unchanged from v1

The Wayback CDX index lists these NHA PDFs captured Jul–Aug 2026 (all
`https://nha.gov.pk/uploads/topics/<id>.pdf`, status 200 at capture):

- `16233025979872.pdf` — captured 2026-07-16 07:10 UTC
- `17689881181734.pdf` — captured 2026-07-17 08:11 UTC
- `16233023069733.pdf` — captured 2026-07-23 21:40 UTC
- `16233023753816.pdf` — captured 2026-07-24 14:24 UTC
- `16224597688975.pdf` — captured 2026-08-22 03:22 UTC
- `17292307722622.pdf` — captured 2026-08-25 01:42 UTC
- `17037539979318.pdf` — captured 2026-08-18 02:59 UTC (www.nha.gov.pk)

**None could be downloaded**: every `web.archive.org` playback request
returned HTTP 429 (rate-limited for this VM). Their contents are therefore
UNKNOWN — one of the July captures may be the toll notification, but that
is not established. A human on a normal connection should open
`https://nha.gov.pk/uploads/topics/16233025979872.pdf` and
`17689881181734.pdf` first (closest captures after the 10 Jul 2026
notification) and check whether either is the "Revised Toll Rates"
notification. Do NOT guess which one it is. If either matches the §2a
figures, the attribution for those fares upgrades to primary-source.

Also: the NHA notification was posted as a photo by the official NHA X
account (@nha_pakistan1, 10 Jul 2026) and reproduced in an Instagram post
(`instagram.com/p/DWqNLhQlH_p`) — neither is fetchable as a fare source
from here, and a social-media photo is not the tariff PDF.

## 5. M-Tag surcharge — NOT baked into any fare (suspended by the court)

- The 50% surcharge for vehicles without an M-Tag or with insufficient
  M-Tag balance was notified by NHA on **30 May 2025**, effective
  **15 June 2025** (The News —
  https://www.thenews.com.pk/amp/1318363-motorway-toll-for-vehicles-with-no-m-tag-or-low-balance-up-50pc).
  (Note: the parent brief said "notified 15 June 2025" — 15 June is the
  *effective* date; the notification itself is dated 30 May 2025.)
- The **Islamabad High Court suspended it on 3 July 2026**: Dawn,
  published 2026-07-04 — https://www.dawn.com/news/2012872 ("IHC on
  Friday suspended the operation of a National Highway Authority
  notification imposing an additional 50 per cent toll on vehicles
  travelling on motorways without an M-Tag or with an insufficient
  balance"; interim order by Justice Arbab Muhammad Tahir on a petition
  by advocate Muhammad Jalal Haider; case adjourned until Aug 3;
  "the impugned notification shall remain suspended"). Also: The Nation,
  2026-07-04 —
  https://www.nation.com.pk/04-Jul-2026/ihc-suspends-nha-decision-impose-50pc-additional-toll-surcharge;
  Kashmir English — https://kashmirenglish.pk/nha-additional-toll-vehicles-m-tags/.
- The suspension was **extended in early August 2026 until further
  orders** (TechJuice, 2026-08-03 —
  https://www.techjuice.pk/tag/islamabad-high-court-ihc/; PakEra —
  https://pakera.pk/extra-motorway-toll-without-mtag/ — "NHA reportedly
  told the court it had stopped collecting it").
- Status: **interim order, not a final judgment** — the charge is paused,
  not cancelled. That is exactly why it is NOT baked into any fare in
  `tolls.json`: the stored fares are the base M-Tag rates. If the court
  later revives the surcharge, fares need a surcharge flag — not a silent
  +50%.
- Background (for context, not a fare): the surcharge started at 25%
  (NHA notification 31 Jan 2025, effective 1 Feb 2025) and was doubled
  to 50% by the 30 May 2025 notification. Do not confuse the two.

## 6. Rates the parent brief hypothesised that FAILED verification — NOT stored

Each of these appears in the Pak Safar Cost FAQ list
(https://paksafarcost.com/ — "Revised July 2026 car toll rates", read via
browser text fetch 2026-11-10; the site itself is JS-rendered and curl
returns only a loading shell). Pak Safar Cost is ONE source for each.
Rule (c) needs two. Each fails on its own evidence:

### M-9 Karachi–Hyderabad — parent hypothesis Rs 550: NOT STORED
- For 550: Pak Safar Cost (550) + The News, June 2025
  (https://www.thenews.com.pk/amp/1318363-motorway-toll-for-vehicles-with-no-m-tag-or-low-balance-up-50pc
  — "On the Karachi–Hyderabad Motorway (M-9), the toll for a car is
  Rs550"). **But the The News figure is compromised**: the same article
  quotes M-5 car Rs 1,800 and E-35 car Rs 450 — exactly 1.5× the April
  2025 base rates (M-5 1200, E-35 300), because the article is about the
  50% non-M-Tag surcharge and quotes *surcharged* rates. Its M-9 Rs 550
  is therefore most plausibly the surcharged rate too (implied base
  ~Rs 367), NOT the base fare. It cannot count as an independent
  confirmation of a 550 base fare.
- Against 550: Dawn reader's letter, 2025-09-27 —
  https://www.dawn.com/news/amp/1944929 ("first pay Rs500 for one-sided
  car trip at the M-9 Motorway Toll Plaza"); Pakistan Today, 2025-09-29
  — https://www.pakistantoday.com.pk/2025/09/29/toll-plaza-overload
  (same Rs 500); PlanDrivo matrix Rs 430 / trip page Rs 400 (already
  excluded as unreliable, §2b — cited here only to show the spread).
- M-9 is also NOT in the July 10 NHA notification (WatanMotors states
  M-9/M-11/Swat "are run under separate arrangements and their tolls
  are not part of these NHA notices").
- **Verdict:** no two clean sources agree on the current M-9 base fare
  (candidates 400 / 430 / ~367 implied / 500 / 550). NOT stored. A human
  should read the M-9 concession tariff or check the plaza / One Network
  app before storing any M-9 figure.

### M-11 Lahore–Sialkot — parent hypothesis Rs 380: NOT STORED
- For 380: Pak Safar Cost ONLY. No second source says 380.
- Against: PlanDrivo matrix Rs 260; Nishaaan travel guide (early 2026)
  — https://nishaaan.com/blog/lahore-sialkot-motorway-travel
  ("approximately PKR 280 for cars… for a single end-to-end journey");
  BeautyOfPakistan Rs 528 (unexplained, likely includes another toll).
- M-11 is NOT in the July 10 NHA notification: PakEra, 2026-09-29 —
  https://www.instagram.com/p/Dd4YVKLlyjk/ ("NHA's 2026 Toll Notice
  Leaves Out the Lahore Sialkot Motorway"). Its toll comes from its own
  BOT concession, not the NHA notice.
- **Verdict:** 380 fails the 2-source rule; the other figures (260 /
  ~280) are older and also single-sourced. NOT stored.

### Swat Motorway (M-16) — parent hypothesis Rs 280: NOT STORED
- For 280: Pak Safar Cost ONLY. No second source says 280.
- Against / better-sourced: ARY News, 2026-08-24 —
  https://arynews.tv/swat-expressway-toll-tax-update — the KP
  government *proposed* a 20% increase on Swat Expressway Phase-I,
  "the toll tax will rise from Rs270 to Rs324", but the cabinet meeting
  of Aug 21 was postponed and the increase was "subject to approval by
  the provincial cabinet" — i.e. **current fare Rs 270, proposed Rs 324
  NOT approved** (at least as of the article's 2026-09-07 update).
  PlanDrivo matrix says Rs 250. Swat Expressway is a *provincial* (KP)
  motorway, not NHA — the July 10 NHA notification does not cover it.
- **Verdict:** 280 fails the 2-source rule; the best-supported figure
  is Rs 270 (ARY, Aug 2026) but it is single-sourced and possibly
  superseded since. NOT stored — check the KP cabinet decision / plaza
  before storing.

## 7. Plaza assignments — which 6 got a verified fare and why; the other 75

**VERIFIED (fare_out = fare_back = 100, effective 2026-07-10,
`verified: true`, source = NHA notification 2026-07-10 via ProPakistani,
cross-checked PakWheels):**

| Plaza | Coords | Why confident |
|---|---|---|
| toll-07 (unnamed) | 30.3275, 71.9913 | Road "قومی شاہراہ" (National Highway) per Nominatim; near Khanewal on N-5 |
| toll-13 (unnamed) | 30.7347, 73.3014 | Road "قومی شاہراہ" per Nominatim; near Sahiwal on N-5 |
| toll-16 (unnamed) | 30.9719, 73.7720 | Road "قومی شاہراہ" per Nominatim; near Pattoki on N-5 |
| toll-51 (unnamed) | 31.6916, 74.2749 | Road "گرینڈ ٹرنک روڈ" (GT Road / N-5) per Nominatim; near Kala Shah Kaku |
| toll-71 Mandra | 33.3937, 73.2282 | Road "گرینڈ ٹرنک روڈ" per Nominatim; Mandra is a known N-5 plaza |
| toll-81 Sang jani Toll Plaza | 33.6685, 72.8694 | Road "گرینڈ ٹرنک روڈ" per Nominatim; Sangjani is a known N-5 plaza |

Caveat carried from v1 (not fully closed): toll-81 sits where GT Road
and the M-2 run close at the Islamabad end — the road field says GT Road
and Sangjani is a known N-5 plaza, which is why it is verified, but an
on-ground check that it is the N-5 plaza (not a motorway slip-road
plaza) is still worthwhile. Same standing note for toll-51 vs toll-53
(Kala Shah Kaku, ~890 m apart — kept as two plazas).

**UNVERIFIED (75 plazas, fare null, `verified: false`) — by reason:**
- **Motorway plazas (~35):** M-2 (14), M-4 (13), M-3 (2), M-5 (2),
  M-1 (1) and others whose road field is a motorway. Motorway fares are
  distance-based per entry/exit interchange pair; a plaza has no
  single fare. Full-corridor totals are in `motorway_tables` (§8), never
  attached to a plaza.
- **Ring-road / city plazas (~13):** Lahore Ring Road, Rawalpindi Ring
  Road, Lahore Bypass, Defence Road, etc. — separate operators/tariffs,
  NOT the NHA national-highway Rs 100 rate. Verify with the ring-road
  operator.
- **Road not confirmed (~13):** Nominatim returned no road. Fare not
  assigned; verify on site.
- **Local-road plazas (rest):** nearest-road match is a local road
  (Faisalabad Road, Jaranwala Road, Lahore–Sheikhupura Road, etc.).
  Nominatim returns the NEAREST road, which near an interchange is
  often the local road, not the highway the plaza serves — so `road`
  is indicative, not authoritative, and no fare was guessed from it.
- **toll-12 (30.5750, 72.6766, unnamed, first booth out of
  Chichawatni):** Nominatim calls its road "Kamalia-Chichawati Road".
  It may be the N-5 Chichawatni toll plaza — but that is a guess, so it
  stays WITHOUT a fare. Verify on the ground before assigning Rs 100.

## 8. OSM toll booths fetched (Overpass, kumi.systems mirror) — unchanged from v1

Query per tile (16 tiles: 1 pilot + 11 corridor + 4 split-half retries):
`node["barrier"="toll_booth"] / way["barrier"="toll_booth"] /
node["highway"="toll_gantry"] / node["amenity"="toll_booth"]`, `out center tags`.
Raw responses: `data/raw/tolls-tile-*.json`, `tolls-s*.json`; fetch log:
`data/raw/tolls-fetch.log`; merge script: `data/raw/merge_tolls.py`.

**Caveats:**
- Mirror data timestamps (`osm3s.timestamp_osm_base`) range **2026-05-31
  to 2026-07-28** — the mirror serves snapshots 3–5 months old. Booths
  added/removed since then are missed.
- **37 of 81 plazas are unnamed in OSM** (tags = `{"barrier":
  "toll_booth"}` only); their `name` in `tolls.json` is null. The app
  must NOT invent names. Descriptive labels ("N-5 toll booth near
  Sahiwal") may be generated from coordinates, clearly marked as
  descriptive, not official.
- OSM does not record fares. No booth carries any fare tag.
- Route geometry intersection was NOT possible: v1 `routes-seed.json`
  stores km only, no route geometry. Plaza→route assignment must be done
  by corridor (which road the plaza sits on) and confirmed by the
  implementing agent, ideally with fresh OSRM geometry.

### Plazas found

**81 plazas** (from 419 raw OSM elements across 16 tiles; 330 unique after
dedupe of tile overlaps; lane-level nodes clustered — see
`data/raw/merge_tolls.py`). **44 named, 37 unnamed** (no OSM name tag).
**6 verified fares (N-5, Rs 100). 75 unverified.**

Tiles fetched (all HTTP 200 via overpass.kumi.systems; full log
`data/raw/tolls-fetch.log`):

| Tile file | Area | Elements |
|---|---|---|
| tolls-tile-s1.json | Chichawatni–Sahiwal (N-5) | 1 |
| tolls-s2-sahiwal-okara-renala.json | Sahiwal–Okara–Renala (N-5) | 3 |
| tolls-s3a-renala-pattoki.json | Renala–Pattoki (N-5) | 2 |
| tolls-s3b1-pattoki-west.json | Pattoki west | 0 |
| tolls-s3b2-lahore-south.json | Pattoki–Lahore south | 9 |
| tolls-s4-lahore-city.json | Lahore city / M-2 start | 86 |
| tolls-s5-chichawatni-mianchannu-khanewal.json | Chichawatni–Mian Channu–Khanewal | 13 |
| tolls-s6a-khanewal.json | Khanewal–Multan (N-5/M-4) | 49 |
| tolls-s6b-multan-north.json | Multan north | 24 |
| tolls-s7-m4-faisalabad-pindi.json | M-4 Faisalabad–Pindi Bhattian | 70 |
| tolls-s8-m3-jaranwala-samundri.json | M-3 Jaranwala–Samundri | 40 |
| tolls-s9a-m2-north.json | M-2 Lahore–Kalar Kahar | 42 |
| tolls-s9b1-chakri.json | M-2 Chakri/Balkasar | 10 |
| tolls-s9b2-islamabad.json | M-2 Islamabad approach | 38 |
| tolls-s10-sargodha-jhang.json | Sargodha/Jhang roads | 7 |
| tolls-s11-multan-m5.json | Multan / M-5 start | 25 |

Three tiles failed 3 attempts each (HTTP 504 / empty reply from the
mirror) and were replaced by smaller halves, all of which then succeeded:
s3 → s3a + s3b1 + s3b2; s6 → s6a + s6b; s9b → s9b1 + s9b2.

**Roads** (Nominatim reverse-geocode of each plaza centroid,
`data/raw/tolls-reverse.json`; Nominatim returns the NEAREST road, which
near an interchange is often the local road, not the highway the plaza
serves — so `road` is indicative, not authoritative): M-2 موٹروے 14,
M-4 موٹروے 13, no road returned 13, Lahore Ring Road 6+1, قومی شاہراہ
(National Highway) 3, گرینڈ ٹرنک روڈ (GT Road / N-5) 3, Faisalabad–
Sheikhupura–Lahore Road 3, M-5 موٹروے 2, M-3 موٹروے 2, Rawalpindi Ring
Road 2, M-1 موٹروے 1, plus 17 single local roads (incl. Kamalia–
Chichawatni Road, Jaranwala Road, Lahore Bypass, Sargodha–Faisalabad
Road, Airport Road, Defence Road, "Departure / Short stay" — the last
is the Lahore Airport entry barrier).

**Named plazas (44):** Abdul Hakeem, Aminpur, Babu Sabu, Balkasar,
Bhera, Deputy Wala, Faisalabad, Faisalabad Multan, Faizpur, Gatwala,
Islamabad Entry, Jaranwala, Kabirwala, Kalar Kahar, Khanewal, Kot Abdul
Malik, Kot Momin (×2 — see below), Kot Sarwar Sukheki, Lilla, M2 Toll
Islamabad, Makhdumpur Pahoran, Mandra, Nankana Sahib, Pindi Bhattian,
Ravi, Sahianwala, Salam, Sang jani, Sangla Hill, Shah Rukn-e-Alam /
Makhdoom Rasheed, Shah Shams Tabraiz, Sham Kot, Sharaqpur, Sher Shah,
Sial Mor, Talib Wala, Tarnol/Fatehjang, Tataay Pur, Toll Plaza Kala
shah kaku, Toll Plaza No 3, Toll Plaza No 4, AWT/Sangjani.

**Open items / possible duplicates (verify on the ground, do not guess):**
- **Kot Momin Toll Plaza appears twice** (toll-62 at 32.1872,73.0392
  and toll-64 at 32.1995,73.0326, ~1.4 km apart). Either two carriageway
  plazas of one interchange or two distinct plazas — left as two.
- **Kala Shah Kaku: toll-51 (unnamed, GT Road, 31.6916,74.2749) vs
  toll-53 ("Toll Plaza Kala shah kaku", Lahore Bypass, 31.6966,74.2677),
  ~890 m apart.** Possibly one N-5 plaza + one bypass plaza, or one
  complex split by the name guard. Left as two; only toll-51 carries the
  verified Rs 100.
- **toll-12 (30.5750,72.6766, unnamed, 1 node)** is the first booth
  out of Chichawatni; Nominatim calls its road "Kamalia-Chichawati
  Road". It may be the N-5 Chichawatni toll plaza with the nearest-road
  match pointing at the Kamalia road. Verify on the ground before
  assigning the Rs 100 — it is left WITHOUT a fare.
- **Sher Shah vs Toll Plaza M5 M4 Motorway** (toll-01/toll-02, ~450 m
  apart, different proper names) are kept as two plazas by the name
  guard; they may be one M-4/M-5 interchange complex.
- **Sangjani** (toll-81, 13 lane nodes incl. the "Sang jani Toll
  Plaza" way) sits on GT Road per Nominatim and carries the verified
  Rs 100 — but Sangjani is at the Islamabad end where GT Road and the
  M-2 run close; confirm on the ground that it is really an N-5 plaza,
  not a motorway slip-road plaza.
- **Mirror staleness:** per-tile `osm3s.timestamp_osm_base` ranges
  2026-05-31 to 2026-07-28 — the kumi mirror serves snapshots 3–5
  months old. Booths added/removed since then are missed; re-run
  against a current mirror before shipping v2.

## 9. Motorway entry/exit interchange tables — STATUS: STILL NOT FOUND

No official or secondary source found publishes a per-interchange-pair
fare table for M-2, M-3 or M-4. What exists:

- Full-route fares only (§2a–2b table). `motorway_tables` in `tolls.json`
  now holds **9 full-corridor reference rows** (M-2, M-1, M-3, M-4, M-5,
  M-14, M-15/E-35, E-75, Kohat Tunnel). They are reference totals for
  end-to-end travel. They must NEVER be attached to a single plaza and
  NEVER pro-rated (the M-2 per-km figure is a full-route average, and
  using it for part-routes would be a guess).
- The One Network (M-Tag operator) mobile app has an in-app toll
  calculator with entry/exit interchange selection — confirmed from its
  own promotional video (Facebook reel, 27 Oct 2026: M-1 MI-ISB →
  Peshawar, Car, Rs 700; Instagram reel 22 Aug 2026 shows a real receipt:
  Faisalabad → Thallian, Rs 1,060, 31 May 2026). The app is not fetchable
  by curl; its table cannot be extracted from here. **A human with the
  One Network app installed can read the exact pair fares for the pairs
  below and enter them with the app as source.**

Pairs the app's routes actually need (from Chichawatni, via M-3/M-4/M-2):

| Motorway | Entry → Exit needed | Status |
|---|---|---|
| M-3 | Lahore → Abdul Hakeem (full) | Full-route verified Rs 1,000 (§2a), pair table not found |
| M-3 | Abdul Hakeem → Lahore (full) | Same as above |
| M-3 | (any intermediate: Samundri / Tandalianwala / Jaranwala) → Lahore / Abdul Hakeem | Not found anywhere |
| M-4 | Abdul Hakeem → Faisalabad | Not found anywhere |
| M-4 | Faisalabad → Abdul Hakeem | Not found anywhere |
| M-4 | Abdul Hakeem → Multan (via M-4 Multan link) | Not found anywhere |
| M-4 | Pindi Bhattian → Faisalabad | Not found anywhere |
| M-2 | Lahore (Babu Sabu) → Islamabad (full) | Full-route verified Rs 1,430 (§2b); intermediate exits (Kalar Kahar, Chakri, etc.) not found |
| M-2 | Lahore → Chakri / Kalar Kahar / etc. | Not found anywhere |

## 10. Summary counts (v2)

| Item | Count |
|---|---|
| OSM toll-booth elements fetched (raw, 16 tiles) | 419 |
| Unique OSM elements after dedupe | 330 |
| Plazas in `data/tolls.json` after clustering | **81** |
| Named plazas (OSM `name`/`name:en`) | 44 |
| Unnamed plazas (no OSM name) | 37 |
| Plazas with a VERIFIED Car-class fare (N-5, Rs 100, eff. 2026-07-10) | **6** (toll-07, toll-13, toll-16, toll-51, toll-71, toll-81) |
| Plazas with `fare_out` / `fare_back` set | **6** (all Rs 100/100) |
| Plazas with NO verified fare (fare null, `verified: false`) | **75** |
| Full-corridor reference rows in `motorway_tables` | **9** (M-2, M-1, M-3, M-4, M-5, M-14, M-15/E-35, E-75, Kohat Tunnel) |
| Motorway entry/exit pair fares in `motorway_tables` | **0** (no pair table found anywhere) |
| Corridor totals NOT stored (failed 2-source rule) | 3 (M-9, M-11, Swat — §6) |
| Routes (of 202 stored) with a verified per-plaza toll | 6 plazas' worth (routes crossing them — see §11) |
| Routes (of 202 stored) that must show "Fare not verified - enter" | all toll-road routes except the N-5 stretches covered by the 6 verified plazas (§11) |

Files delivered (v2):
- `data/tolls.json` — 81 plazas (6 verified) + 9-row `motorway_tables`, `fetched_at: 2026-11-10`
- `data/TOLL-SOURCES.md` — this file (v2 rewrite)
- `data/raw/tolls-tile-*.json`, `data/raw/tolls-s*.json` — 16 raw Overpass tile responses (v1)
- `data/raw/tolls-fetch.log` — every tile attempt with HTTP status (v1)
- `data/raw/fetch_tolls.sh`, `fetch_tolls2.sh` (abandoned mid-run, see log), `fetch_tolls3.sh` — fetch scripts (v1)
- `data/raw/merge_tolls.py` — dedupe + clustering + `tolls.json` builder (v1; v2 edits were applied by script on top, not by re-running the builder)
- `data/raw/nominatim_reverse.py` + `data/raw/tolls-reverse.json` — road reverse-geocode (v1)
- `data/raw/tolls/*.html` + `*.txt` — raw tariff source pages, v1 (ProPakistani, PakWheels, TechJuice, Truth International, Geo fact-check, MM News, WatanMotors, NHMP home)
- `data/raw/tolls/v2/*.html` + `*.txt` — raw tariff source pages, v2 (Dawn M-2 2013174, Dawn IHC 2012872, Profit Apr 2025, Insight Pakistan Apr 2025, Pakistan Today withdrawal Apr 2026, IncPak Apr 2025, ARY Swat, The News M-Tag/M-9, Pak Safar Cost shell, Gari July 10)

## 11. Routes that will ship as "Fare not verified - enter"

**Most routes with any toll still ship unverified.** The 6 verified
plazas cover only the N-5 stretches they sit on; a route's fare is
verified only if every toll plaza it crosses is verified (and motorway
legs still have no pair fare). Concretely, of the 202 stored routes
(122 unique destinations), the ~100 local village routes around
Chichawatni cross no toll plaza and need no fare. Hub routes that MUST
still show "Fare not verified - enter" until verified (their motorway
legs have full-corridor reference totals only, and their N-5 legs mostly
cross unverified plazas — incl. the doubtful toll-12 Chichawatni plaza):

Lahore, Lahore Airport, Islamabad, Rawalpindi, Multan, Faisalabad,
Sargodha, Jhang, Gujranwala, Sheikhupura, Kasur, Bahawalpur, Khanewal,
Mian Channu, Burewala, Vehari, Toba Tek Singh, Arifwala, Okara, Sahiwal,
Pakpattan, Harappa — i.e. every destination reached via N-5 or a
motorway. The exact per-route plaza list is in `tolls.json` (plaza
coordinates) + the implementing agent's corridor assignment; the fare
column is Rs 100 only for the 6 plazas in §7 and null for the other 75.

## 12. What the implementing agent / owner must do next

1. Open the NHA PDF candidates in §4 from a normal connection and confirm
   the July 10 2026 notification figures (§2a) and the M-2 notice (§2b).
   If confirmed, the attribution for those fares upgrades from
   secondary-source to primary-source (same figures, same dates — only
   the source label changes).
2. Read M-3/M-4/M-2 pair fares from the One Network app for the pairs in
   §9 and enter them in `motorway_tables` with source "One Network app
   (M-Tag operator), read <date>".
3. Resolve the three open corridor totals in §6 before storing any of
   them: M-9 (read the M-9 concession tariff or the plaza / One Network
   app — do not store 550 on the current evidence); M-11 (concession
   tariff or plaza — do not store 380); Swat (KP cabinet decision on the
   proposed Rs 324, or the plaza — current best figure Rs 270, Aug 2026,
   single-sourced).
4. Verify toll-12 (Chichawatni) on the ground: if it is the N-5
   Chichawatni plaza, set Rs 100 with source "verified on site <date>".
   Same on-ground check for toll-81 Sangjani (N-5 vs M-2 slip road).
5. Re-run the Overpass tiles against a current mirror (kumi snapshots
   were 2026-05-31 to 2026-07-28) and re-run `merge_tolls.py`; give
   unnamed booths descriptive labels from coordinates, never invented
   proper names.
6. Get fresh OSRM route geometry for the hub routes and intersect it with
   plaza coordinates so each route's plaza list is geometric, not
   corridor-guessed.
7. Never back-fill fares from plandrivo.com (conflicts with the NHA
   notification, §2b) or from memory. Never split a corridor total
   across plazas. Never bake the 50% non-M-Tag surcharge into a fare
   while the IHC suspension stands (§5).

## 13. REVISION 2026-11-11 — owner rule: real fare where published, else Rs 100/plaza ESTIMATE

**Headline:** all 81 plazas now carry a fare — **6 verified Rs 100 + 75
estimated Rs 100**. Zero plazas remain "Fare not verified". The bill now
includes toll on every route that crosses a plaza (estimate included in
bill and in owner cost, so saving stays toll-invariant). Estimates are
NEVER presented as verified: the app shows "Estimate" badges and
"Toll (estimate)" totals.

**Research done 2026-11-11 (genuine search, all live):**
- NHA July 2026 notification: "NHA charges at each toll plaza on a
  national highway: Rs 100 for a car" — blanket rule, in force 10 July
  2026. Sources: watanmotors.pk/tools/motorway-toll-tax (cites the NHA
  notification), MM News, PakWheels, PakObserver, gari.pk, TechJuice.
  Confirms the 6 verified N-5 plazas and that no other plaza in the set
  sits on a national highway (road names checked one by one).
- Motorways: "The toll is worked out on the distance between the
  interchange where you join the motorway and the one where you leave
  it" (watanmotors, citing the NHA notification). NO flat per-plaza fare
  exists for any motorway plaza — M-2 per-km Rs 3.98 is the only
  per-km figure published. Corridor totals (M-2 1,430 etc.) are
  end-to-end and are NEVER split across plazas (rule (a)).
- Lahore Ring Road: LRRA toll is **Rs 70 per ENTRY** for cars (from Rs 60,
  effective 22 Dec 2025), reported by PakWheels, ProPakistani, The Nation,
  PakObserver, 24NewsHD. It is NOT a per-plaza fare: routes in the seed
  cross up to **6 LRR plazas** (96 routes cross 5, 205 cross 6), so
  Rs 70/plaza would charge Rs 350–420 for a Rs 70 entry. The LRR
  plazas therefore take the Rs 100 estimate like every other plaza.
  **Flagged for the owner:** if he wants LRR plazas at Rs 70, the app
  would need per-entry (not per-plaza) LRR pricing — a different model.
  Note also that the owner's mandated Lahore vector (5 plazas → Rs 500
  one-way) requires Rs 100/plaza including the LRR plaza on that route.
- Faisalabad–Sheikhupura–Lahore Road (Gatwala etc.): no published
  per-plaza fare found. One old user review mentions "42 rupees" and a
  2009 article mentions Rs 100 for the whole 114 km road — both stale /
  anecdotal, not usable. -> estimate.
- M-3 corridor discrepancy noted, NOT changed: plandrivo.com lists M-3
  Lahore–Abdul Hakeem at Rs 940, while the July 2026 NHA notification
  (ProPakistani + PakWheels, 2+ sources) says Rs 1,000.
  `motorway_tables` keeps Rs 1,000. Corridor tables are reference only
  and never enter a bill.

| Kind | Plazas | Fare | Basis |
|---|---|---|---|
| National highway (N-5 / GT Road) | 6 | Rs 100 verified | NHA notification eff. 2026-07-10, 2+ outlets |
| Motorway (M-1/2/3/4/5) | 32 | Rs 100 estimated | Distance-based toll; no flat per-plaza fare exists |
| Lahore Ring Road | 7 | Rs 100 estimated | LRRA Rs 70 is per entry, not per plaza |
| Other roads (incl. Rawalpindi Ring Rd, road=None) | 36 | Rs 100 estimated | No published per-plaza fare found |
| **Total** | **81** | — | **0 plazas without a fare** |

**Applied by:** `scripts/apply_toll_fares_2026-11-11.py` (reproducible).
`tolls.json` plazas carry `estimated: true/false`; routes in
`routes-seed.json` carry per-plaza `fareOut/fareBack/verified/estimated`
+ recomputed totals; `asOf` = 2026-11-11 and source "NHA notification
2026-07-10; Rs 100/plaza estimate" on any-estimated routes; all-verified
routes keep asOf 2026-07-10 + the ProPakistani URL. Shards rebuilt from
the seed (sorted-id halves, compact JSON); merged shards == seed verified.

**Km change carried by the same rebuild (NOT a toll change):** the seed's
10 hub km are Google Maps values (commit bc1ed7a, 2026-11-11 — owner's
order: Google Maps is the most accurate source, use what it says).
Lahore one-way 236.35 (OSRM) -> **241** (Google Maps), so the Lahore
two-way quote is now **482 km**, not 472.7 km. The 472.7 km test vector
from the task brief is superseded; the Lahore toll vector (5 plazas,
Rs 500 one-way / Rs 1,000 return) is unchanged. Affected hub routes:
Lahore 241, Lahore Airport 260, Islamabad 448, Multan 138, Faisalabad
143, Rawalpindi 450, Sargodha 224, Arifwala 62.6, Jhang 92.5,
Sheikhupura 231 (all one-way km, Google Maps recommended distances).

**Still open:** §12 items 4 (on-ground check of toll-12 Chichawatni and
toll-81 Sangjani) and 2 (One Network interchange-pair fares) remain open;
the LRR Rs 70 question above is new. The 50% non-M-Tag surcharge stays
out (IHC suspension, §5).

## 2026-11-23 — toll-12 named (fix round)
toll-12 (OSM node/8070084321, 30.5750421, 72.6766425) is the first plaza out of Chichawatni on the Lahore route (and 23 other routes). It has no name tag in OSM and no published proper name. Labelled descriptively from the verified location — "Kamalia Road Toll Plaza, Chichawatni" (Kamalia-Chichawati Road, Chichawatni — Nominatim reverse-geocode, zoom 16). This is a location label, NOT a claimed official NHA name. Applied in data/tolls.json and all three seed files (part1/part2/routes-seed.json). The remaining unnamed plazas in the deployed seed (toll-07, toll-13, toll-16, toll-73, toll-75) could not be named from verified sources — the toll sheet now lets the owner type a name for any plaza himself (saved with the tolls).
