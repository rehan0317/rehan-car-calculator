# Prompt: UI/UX redesign suggestions for "Rehan Car Calculator"

Copy everything below the line and paste it into a top-tier LLM (e.g. Gemini / Claude / ChatGPT).
The app's functionality must stay EXACTLY the same — only the UI/UX may change.

---

## Your role

You are a top-tier product designer and front-end UX consultant who has shipped
polished consumer apps used daily on cheap Android phones. You give concrete,
implementable design suggestions — never generic advice.

## What the app is

"Rehan Car Calculator" is an offline-first progressive web app (PWA) for a
small rent-a-car business in Chichawatni, Punjab, Pakistan. One car (Toyota
Corolla GLI 2011), one owner (Rehan), one driver (Hamza). The owner uses it on
a cheap Android phone, often outdoors in bright daylight, one-handed, with
slow or no internet. It must work fully offline after the first load. No
accounts, no login, no server, no tracking — all data lives on the phone
(IndexedDB). All money is in Pakistani Rupees (Rs). The UI is in English.

## The core job

"Chichawatni to X — how much?" in under 10 seconds and at most 4 taps. The
owner quotes a trip, saves it, logs expenses, and settles accounts with the
driver at the end of each week/month.

## Tech stack — do NOT propose changing it

Vite + Preact + Dexie (IndexedDB) + vite-plugin-pwa, plain CSS (no component
library, no Tailwind). Hosted as a static site on GitHub Pages. All logic is
client-side. Any UI change must be implementable in plain CSS + Preact, with
inline SVG only (no downloadable images — the app is offline-first).

## Screens (in order, bottom tab bar)

### 1. Quote (home)
- Header: app name + "Chichawatni" + a backup pill ("⚠ Backup now" /
  "⚠ Backup · Nd") when no backup exists or the last backup is 7+ days old.
- Collapsible "Route" card: From picker (Chichawatni by default) and To
  picker with search. Similar village names are disambiguated with a small
  grey tehsil/district line. Collapsing shows a "Chichawatni → Lahore" summary.
- One Way / Two Way segmented pills.
- Total km field (editable; typing a km manually works even with no
  destination picked). Rate (Rs/km), Petrol (Rs/L, with an "as of <date>"
  label), Average (km/L), Extra cost (Rs) — all with unit suffixes inside the
  fields.
- Toll row: "N plazas – Rs X" + Include/Exclude switch; tapping it opens a
  bottom sheet with a per-plaza breakdown (verified fares vs "Estimate Rs 100").
- Result card with EXACTLY 7 lines: Total km | Fuel needed | Fuel cost |
  Toll | Rent | Total bill (large) | Your saving. A small source line says
  where the km came from ("Google Maps" / "OSRM" / "Manual km — entered by
  you."). The card appears once a destination is picked or a manual km is typed.
- "Save trip" button (disabled without a destination).

### 2. Trips
List of saved trips (route, date, km, bill, saving), search, export to CSV,
empty state with an "Add a trip" call to action. Manual trip entry is planned:
From, To, date, km, per-trip rate (the rate is bargained per trip, Rs 40–44/km,
never fixed), bill and saving calculated automatically.

### 3. Expenses
List of expenses (category + note + date + amount) and an add form: amount
(Rs), category (maintenance / repair / oil / tyre / insurance / other), date,
note. Each expense has an internal "allowable" flag (whether it counts inside
settlements). Delete option per expense.

### 4. Settlement
End-of-week/month settlement with the driver. Period picker (This week /
This month / Custom) plus a form: Total deal (optional), Fuel, Other
expenses, Saving (auto = total − expenses, or typed directly), driver name,
driver % quick-pick (20/30/40/50 + custom). Live result shows driver share
and owner share. Saving creates an immutable snapshot; History cards have
Edit / Delete, plus an edit log. An overlap warning appears if periods overlap.
- The owner's business cycle does NOT follow the calendar: the car was given
  to the driver on 24 Oct 2026, so his months run 24th → 23rd and his weeks
  are 7-day blocks counted from 24 Oct. The period picker is being changed to
  this cycle (showing the date range and how many months/weeks have passed
  since the car was given).

### 5. Summary (being added right now)
A portfolio/dashboard tab: period filter (All / This month / This week),
a big "Your saving so far" number = total owner-keeps across settlements
minus ticked expenses; breakdown rows (Total deal, Settlement saving,
Driver paid, Owner keeps, Expenses counted, Net saving); an expense list
where each expense has a tick/untick checkbox controlling whether it is
subtracted; a hint line warning not to double-count an expense already
inside a settlement's Fuel/Other fields.

### 6. More
Saved routes (names, Edit km, Delete with Restore under "Hidden routes"),
"Your added places" (custom places + delete), Backup & restore (download a
JSON backup, restore from file), About (app version, schema version,
"No accounts, no tracking").

## Data and maths — do NOT change

- 176 places, 175 routes from Chichawatni (OSRM distances; 10 hub cities use
  Google Maps distances). 81 toll plazas (Rs 100/plaza estimate; Lahore Ring
  Road Rs 70 per entry).
- Quote: total_km = one_way_km × (two_way ? 2 : 1); fuel_litres =
  total_km / avg; fuel_cost = litres × petrol price; rent = rate × total_km;
  toll = sum of plaza fares; total_bill = rent + toll; saving = total_bill −
  (fuel_cost + toll).
- Settlement: saving = total deal − (fuel + other expenses); driver share =
  floor(saving × %); owner share = saving − driver share.
- Summary: net saving = Σ(owner share) − Σ(ticked expenses).

## The user and his context

- Rehan, the owner, is a beginner with apps and wants everything obvious at
  a glance — no learning curve, no hidden gestures, no tiny text.
- The driver (Hamza) is paid a % of the saving per settlement period.
- The rate is never fixed: Rs 40–44/km is an estimate; the real rate is
  bargained per trip at the car stand.
- The petrol price changes often; the app shows its age and warns after 7 days.
- The phone is old and slow; the app must stay fast and light.

## Current UI state — what feels wrong

- Clean but generic: soft off-white cards (#f7f7f5), one deep-green accent
  (#0b6e4f), soft amber warnings only, no red for normal states, system
  sans-serif (system-ui / Roboto), base 16px, 48px minimum touch targets,
  standard bottom tab bar with icon + label, plain forms. The owner's words:
  "quite generic" and earlier "dabba dabba sa" (boxy). He wants it to feel
  premium, friendly and effortless — like a polished consumer app — while
  staying fast on a weak phone and readable in bright sunlight.
- If you propose changing the palette, justify it against daylight
  readability on a cheap Android phone; the current light theme exists for
  that reason.

## What I want from you

Concrete UI/UX improvement suggestions. Functionality, flows, screens,
fields and data must stay EXACTLY the same — only presentation, layout,
hierarchy, components, micro-interactions and visual polish may change. No
new features, no removed features, no renamed fields (if a label is genuinely
confusing, flag it separately as a proposal, do not silently rename it).

## Output format — follow this

1. Design direction (2–3 sentences) + 3 design principles for this app.
2. Global tokens: colours, type scale, spacing, corner radii, shadows, touch
   targets — as concrete values, not vague advice.
3. Per-screen suggestions (Quote, Trips, Expenses, Settlement, Summary,
   More): what changes, in what order, with the reason. Be specific, e.g.
   "make the Total bill row 22px tabular numerals and keep it visible while
   scrolling the Quote card".
4. Micro-interactions and feedback (taps, saves, toasts, empty states,
   loading) — concrete, per screen where relevant.
5. Accessibility and daylight-readability notes (contrast, font sizes,
   one-handed reach, thumb zones).
6. Priority list: the top 5 changes by impact, in order, each with effort
   (small / medium).
7. Things NOT to do — traps to avoid for this user and this device.

## Rules for your suggestions

- Must work in plain CSS + Preact; no new dependencies, no framework
  change, no images that need downloading (offline-first; inline SVG only).
- Must fit 320px-wide screens with no horizontal scroll; minimum 44px touch
  targets; numbers readable at a glance in sunlight.
- Keep the light theme (daylight use). If you propose dark mode, justify it
  and keep light as the default.
- Do NOT propose: desktop layouts, two-column workspaces, animations that
  delay the numbers, count-up animations, or anything that slows the quote
  flow.
- Be specific and opinionated. No generic advice ("improve hierarchy", "use
  more whitespace") without saying exactly where and how.
