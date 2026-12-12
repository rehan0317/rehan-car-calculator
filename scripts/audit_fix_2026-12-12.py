#!/usr/bin/env python3
"""Audit fix 2026-12-12: duplicate merge, 60km coverage additions
(OSM Overpass + GeoNames), missing Punjab towns (Nominatim-verified),
district/tehsil backfill, Chak digit aliases, GeoNames alias enrichment,
Pakpattan hub route re-route. Atomic writes. Hub Google-Maps routes
are never modified (asserted at the end).

Sources (free only, no Google data): OpenStreetMap/Overpass,
GeoNames PK dump (data/raw/geonames-PK.zip), Nominatim verification,
OSRM demo server for road km.
"""
import json, math, os, re, subprocess, sys, tempfile, unicodedata, zipfile, io
from collections import defaultdict, Counter
from datetime import date

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(BASE, "public", "data")
TODAY = date.today().isoformat()
HUB = {"lat": 30.5354804, "lon": 72.6903375}
UA = "CarAppBuild/1.0 (offline rent-a-car calculator, Chichawatni; low-volume build script)"
report = {}

def hav(a, b):
    R = 6371
    p1, p2 = math.radians(a["lat"]), math.radians(b["lat"])
    dp = math.radians(b["lat"] - a["lat"]); dl = math.radians(b["lon"] - a["lon"])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))

def norm(s):
    if not s: return ""
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)

def is_latin(s): return bool(re.search(r"[A-Za-z]", s or ""))
RANK = {"city": 0, "town": 1, "village": 2, "suburb": 3, "neighbourhood": 4, "hamlet": 5, "airport": 6}

places = json.load(open(os.path.join(DATA, "places.json")))
routes = json.load(open(os.path.join(DATA, "routes-seed.json")))
report["before"] = {"places": len(places), "routes": len(routes)}
google_before = {x["id"]: (x["km"], json.dumps(x.get("tolls"), sort_keys=True))
                 for x in routes if x.get("source") == "Google Maps"}

# ---------- 1. duplicate merge ----------
byid = {p["id"]: p for p in places}
parent = {p["id"]: p["id"] for p in places}
def find(x):
    while parent[x] != x:
        parent[x] = parent[parent[x]]; x = parent[x]
    return x
def union(a, b):
    ra, rb = find(a), find(b)
    if ra != rb: parent[rb] = ra

CELL = 0.05
grid = defaultdict(list)
for p in places: grid[(math.floor(p["lat"] / CELL), math.floor(p["lon"] / CELL))].append(p)
pairs = set()
for (gx, gy), grp in grid.items():
    cand = []
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            cand += grid.get((gx + dx, gy + dy), [])
    for a in grp:
        for b in cand:
            if a["id"] < b["id"]: pairs.add((a["id"], b["id"]))

rule_counts = Counter()
for aid, bid in pairs:
    a, b = byid[aid], byid[bid]
    d = hav(a, b)
    if d > 5.0: continue
    na, nb = norm(a["name"]), norm(b["name"])
    aa = {norm(x) for x in [a["name"]] + (a.get("aliases") or []) if norm(x)}
    ab = {norm(x) for x in [b["name"]] + (b.get("aliases") or []) if norm(x)}
    big = a.get("type") in ("city", "town") or b.get("type") in ("city", "town")
    rule = None
    if na and na == nb and d < 5.0 and big: rule = "R1"
    elif d < 5.0 and big and ((na and na in ab) or (nb and nb in aa)): rule = "R5"
    elif na and na == nb and d < 0.5: rule = "R2"
    elif d < 0.15 and (not is_latin(a["name"]) or not is_latin(b["name"])): rule = "R3"
    elif d < 0.5 and (aa & ab) and na != nb: rule = "R4"
    if rule:
        rule_counts[rule] += 1
        union(aid, bid)

hub_ids = {x["from"] for x in routes}
def keep_score(p):
    return (
        RANK.get(p.get("type"), 7),
        0 if is_latin(p["name"]) else 1,
        0 if p["id"] in hub_ids else 1,
        1 if re.search(r"-\d+$", p["id"]) else 0,
        0 if p.get("source") != "GeoNames" else 1,
        -len(p.get("aliases") or []),
    )

clusters = defaultdict(list)
for p in places: clusters[find(p["id"])].append(p["id"])
remap = {}
merged_places = []
absorbed_list = []
for root, ids in clusters.items():
    if len(ids) == 1:
        merged_places.append(byid[ids[0]])
        continue
    keep_id = sorted(ids, key=lambda i: keep_score(byid[i]))[0]
    keep = dict(byid[keep_id])
    # best type in cluster, Latin name preferred
    keep["type"] = sorted(ids, key=lambda i: RANK.get(byid[i].get("type"), 7))[0]
    keep["type"] = byid[keep["type"]].get("type")
    if not is_latin(keep["name"]):
        latin = [byid[i] for i in ids if is_latin(byid[i]["name"])]
        if latin: keep["name"] = latin[0]["name"]
    aliases, seen = [], set()
    for i in ids:
        for cand in [byid[i]["name"]] + (byid[i].get("aliases") or []):
            if cand == keep["name"]: continue
            n = norm(cand)
            if not n or n in seen: continue
            if not is_latin(cand): continue  # Urdu forms live in name_ur
            seen.add(n); aliases.append(cand)
    keep["aliases"] = aliases[:24]
    if not keep.get("name_ur"):
        for i in ids:
            if byid[i].get("name_ur"): keep["name_ur"] = byid[i]["name_ur"]; break
    for field in ("tehsil", "district"):
        if not keep.get(field):
            for i in ids:
                if byid[i].get(field): keep[field] = byid[i][field]; break
    merged_places.append(keep)
    for i in ids:
        if i != keep_id:
            remap[i] = keep_id
            absorbed_list.append((i, byid[i]["name"], byid[i].get("type"), keep_id))
places = merged_places
byid = {p["id"]: p for p in places}
report["merge"] = {"rules": dict(rule_counts), "absorbed": len(absorbed_list),
                   "city_town_absorbed": [a for a in absorbed_list if a[2] in ("city", "town")]}

# remap routes
new_routes, seen_route = [], set()
dropped_routes = 0
for x in routes:
    f, t = remap.get(x["from"], x["from"]), remap.get(x["to"], x["to"])
    if f == t:
        dropped_routes += 1; continue
    nid = f"{f}--{t}"
    if nid in seen_route:
        dropped_routes += 1; continue
    seen_route.add(nid)
    y = dict(x); y["id"], y["from"], y["to"] = nid, f, t
    new_routes.append(y)
routes = new_routes
report["merge"]["routes_dropped_in_remap"] = dropped_routes

# ---------- helpers for additions ----------
def slugify(name, taken):
    s = re.sub(r"[^a-z0-9]+", "-", unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()).strip("-")
    if not s: s = "place"
    base, n = s, 2
    while s in taken:
        s = f"{base}-{n}"; n += 1
    taken.add(s)
    return s

def nearest_district_tehsil(lat, lon):
    best_d, best_t = (None, 1e9), (None, 1e9)
    pt = {"lat": lat, "lon": lon}
    for p in places:
        d = hav(pt, p)
        if d > 25: continue
        if p.get("district") and d < best_d[1]: best_d = (p["district"], d)
        if p.get("tehsil") and d < best_t[1]: best_t = (p["tehsil"], d)
    return (best_d[0] if best_d[1] <= 12 else None,
            best_t[0] if best_t[1] <= 10 else None)

def osrm_table(dests):
    """dests: list of (lat,lon). Returns list of (km, duration_min) from HUB."""
    out = []
    for i in range(0, len(dests), 50):
        chunk = dests[i:i + 50]
        coords = f"{HUB['lon']},{HUB['lat']};" + ";".join(f"{lon},{lat}" for lat, lon in chunk)
        url = f"https://router.project-osrm.org/table/v1/driving/{coords}?sources=0&annotations=distance,duration"
        raw = subprocess.run(["curl", "-s", "--max-time", "60", "-A", UA, url],
                             capture_output=True, text=True).stdout
        d = json.loads(raw)
        assert d.get("code") == "Ok", f"OSRM table failed: {raw[:200]}"
        for dist, dur in zip(d["distances"][0][1:], d["durations"][0][1:]):
            out.append((round(dist / 1000, 2) if dist else None,
                        round(dur / 60, 1) if dur else None))
    return out

# toll plazas for estimate assignment on new routes
toll_data = json.load(open(os.path.join(BASE, "data", "tolls.json")))
plazas = []
def collect_plazas(obj):
    if isinstance(obj, dict):
        if "lat" in obj and "lon" in obj and ("name" in obj or "id" in obj):
            plazas.append(obj)
        for v in obj.values(): collect_plazas(v)
    elif isinstance(obj, list):
        for v in obj: collect_plazas(v)
collect_plazas(toll_data)

def tolls_for(lat, lon):
    """Estimate: a known plaza within 1.2 km of the straight line
    Chichawatni->place (and between them) counts as crossed."""
    hit = []
    for pz in plazas:
        # distance from plaza to segment hub->dest (approx, local plane)
        ax, ay = HUB["lon"], HUB["lat"]; bx, by = lon, lat; px, py = pz["lon"], pz["lat"]
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy
        t = 0 if L2 == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L2))
        cx, cy = ax + t * dx, ay + t * dy
        d = hav({"lat": py, "lon": px}, {"lat": cy, "lon": cx})
        if d < 1.2 and 0.05 < t < 0.98:
            hit.append(pz)
    if not hit:
        return {"plazas": [], "totalOut": 0, "totalBack": 0, "asOf": None, "source": None}
    pls = [{"id": pz.get("id"), "name": pz.get("name"), "fareOut": 100, "fareBack": 100,
            "verified": False, "estimated": True} for pz in hit[:3]]
    return {"plazas": pls, "totalOut": 100 * len(pls), "totalBack": 100 * len(pls),
            "asOf": "2026-07-10", "source": "Rs 100/plaza estimate (audit 2026-12-12)"}

# ---------- 2. coverage additions (OSM + GeoNames, 60 km) ----------
taken = set(byid.keys())
seed_grid = defaultdict(list)
for p in places: seed_grid[(round(p["lat"], 2), round(p["lon"], 2))].append(p)
def in_seed(lat, lon, names):
    cand = []
    for dx in (-0.01, 0, 0.01):
        for dy in (-0.01, 0, 0.01):
            cand += seed_grid.get((round(round(lat, 2) + dx, 2), round(round(lon, 2) + dy, 2)), [])
    nn = {norm(n) for n in names if norm(n)}
    for p in cand:
        d = hav(p, {"lat": lat, "lon": lon})
        if d < 1.5:
            pn = {norm(x) for x in [p["name"]] + (p.get("aliases") or []) if norm(x)}
            if nn & pn: return True
            if d < 0.15: return True
    return False

additions = []  # dicts ready to become places
osm = json.load(open("/tmp/audit/coverage60.json"))
seed_osm = {str(p["osm_id"]) for p in places if p.get("osm_id")}
for e in osm["elements"]:
    t = e.get("tags", {})
    lat = e.get("lat") or e.get("center", {}).get("lat")
    lon = e.get("lon") or e.get("center", {}).get("lon")
    name = t.get("name:en") or t.get("name")
    if lat is None or not name or not is_latin(name): continue
    if str(e["id"]) in seed_osm: continue
    names = [t.get("name"), t.get("name:en"), t.get("alt_name"), t.get("loc_name")]
    if in_seed(lat, lon, names): continue
    ptype = t.get("place") or ("neighbourhood" if t.get("amenity") == "marketplace" else "village")
    if ptype not in RANK: ptype = "village"
    aliases = [a for a in [t.get("alt_name"), t.get("loc_name"), t.get("old_name")] if a and is_latin(a)]
    additions.append({"name": name.strip(), "aliases": aliases, "name_ur": t.get("name:ur"),
                      "type": ptype, "lat": lat, "lon": lon, "source": "Overpass/OSM",
                      "osm_id": str(e["id"])})
report["coverage_osm_added"] = len(additions)

seed_gn = {str(p["geonameid"]) for p in places if p.get("geonameid")}
gn_added = 0
z = zipfile.ZipFile(os.path.join(BASE, "data", "raw", "geonames-PK.zip"))
with z.open("PK.txt") as f:
    for line in io.TextIOWrapper(f, encoding="utf-8"):
        c = line.rstrip("\n").split("\t")
        if len(c) < 19 or c[6] != "P": continue
        lat, lon = float(c[4]), float(c[5])
        if hav({"lat": lat, "lon": lon}, HUB) > 60: continue
        if c[0] in seed_gn: continue
        alts = [a for a in c[3].split(",") if a]
        if in_seed(lat, lon, [c[1], c[2]] + alts): continue
        if any(hav({"lat": lat, "lon": lon}, a) < 0.5 and norm(a["name"]) == norm(c[1]) for a in additions):
            continue
        aliases = [a for a in alts if is_latin(a) and norm(a) != norm(c[1])][:8]
        additions.append({"name": c[1], "aliases": aliases, "name_ur": None,
                          "type": "village", "lat": lat, "lon": lon,
                          "source": "GeoNames", "geonameid": c[0]})
        gn_added += 1
report["coverage_geonames_added"] = gn_added

# Nominatim-verified missing Punjab towns
for name, lat, lon, district, tehsil in [
    ("Noorpur Thal", 31.8800081, 71.9012116, "Khushab", "Noorpur Thal"),
    ("Sahiwal", 31.9729496, 72.3296061, "Sargodha", "Sahiwal"),
]:
    additions.append({"name": name, "aliases": [f"{name} ({district})"] if name == "Sahiwal" else ["Nurpur Thal"],
                      "name_ur": None, "type": "town", "lat": lat, "lon": lon,
                      "source": "Nominatim/OSM", "district": district, "tehsil": tehsil})
report["coverage_nominatim_added"] = 2

# create place records + routes for additions
new_places = []
for a in additions:
    pid = slugify(a["name"], taken)
    district, tehsil = a.get("district"), a.get("tehsil")
    if not district or not tehsil:
        nd, nt = nearest_district_tehsil(a["lat"], a["lon"])
        district = district or nd; tehsil = tehsil or nt
    rec = {"id": pid, "name": a["name"], "aliases": a["aliases"], "name_ur": a.get("name_ur"),
           "type": a["type"], "tehsil": tehsil, "district": district,
           "lat": a["lat"], "lon": a["lon"], "source": a["source"], "fetched_at": TODAY}
    if a.get("osm_id"): rec["osm_id"] = a["osm_id"]
    if a.get("geonameid"): rec["geonameid"] = a["geonameid"]
    new_places.append(rec)
places.extend(new_places)
byid = {p["id"]: p for p in places}

km_dur = osrm_table([(p["lat"], p["lon"]) for p in new_places])
route_ids = {x["id"] for x in routes}
for p, (km, dur) in zip(new_places, km_dur):
    assert km, f"OSRM no route for {p['id']}"
    straight = round(hav(HUB, p), 2)
    routes.append({
        "id": f"chichawatni--{p['id']}", "from": "chichawatni", "to": p["id"],
        "km": km, "duration_min": dur, "straight_km": straight,
        "road_straight_ratio": round(km / straight, 2) if straight else None,
        "source": "OSRM", "engine": "OSRM demo server (router.project-osrm.org)",
        "profile": "driving", "fetched_at": TODAY,
        "tolls": tolls_for(p["lat"], p["lon"]),
    })
report["coverage_routes_added"] = len(new_places)

# ---------- 3. Pakpattan hub anomaly re-route ----------
pak = byid["pakpattan"]
anomalies = [x for x in routes if x["from"] == "pakpattan" and x["to"].startswith("osm-")]
fixed = []
if anomalies:
    coords = f"{pak['lon']},{pak['lat']};" + ";".join(
        f"{byid[x['to']]['lon']},{byid[x['to']]['lat']}" for x in anomalies)
    url = f"https://router.project-osrm.org/table/v1/driving/{coords}?sources=0&annotations=distance,duration"
    raw = subprocess.run(["curl", "-s", "--max-time", "60", "-A", UA, url],
                         capture_output=True, text=True).stdout
    d = json.loads(raw)
    assert d.get("code") == "Ok", raw[:200]
    for x, dist, dur in zip(anomalies, d["distances"][0][1:], d["durations"][0][1:]):
        if not dist: continue
        straight = round(hav(pak, byid[x["to"]]), 2)
        old = x["km"]
        x["km"] = round(dist / 1000, 2)
        x["duration_min"] = round(dur / 60, 1)
        x["straight_km"] = straight
        x["road_straight_ratio"] = round(x["km"] / straight, 2) if straight else None
        x["fetched_at"] = TODAY
        if abs(old - x["km"]) > 0.05: fixed.append((x["id"], old, x["km"]))
report["pakpattan_rerouted"] = fixed

# ---------- 4. district/tehsil backfill ----------
filled_d = filled_t = 0
for p in places:
    if not p.get("district") or not p.get("tehsil"):
        nd, nt = nearest_district_tehsil(p["lat"], p["lon"])
        if not p.get("district") and nd: p["district"] = nd; filled_d += 1
        if not p.get("tehsil") and nt: p["tehsil"] = nt; filled_t += 1
report["backfill"] = {"district_filled": filled_d, "tehsil_filled": filled_t,
                      "district_still_missing": sum(1 for p in places if not p.get("district")),
                      "tehsil_still_missing": sum(1 for p in places if not p.get("tehsil"))}

# ---------- 5. Chak digit aliases + CCW ----------
ONES = {"one":1,"two":2,"three":3,"four":4,"five":5,"six":6,"seven":7,"eight":8,"nine":9,
        "ten":10,"eleven":11,"twelve":12,"thirteen":13,"fourteen":14,"fifteen":15,
        "sixteen":16,"seventeen":17,"eighteen":18,"nineteen":19}
TENS = {"twenty":20,"thirty":30,"forty":40,"fifty":50,"sixty":60,"seventy":70,"eighty":80,"ninety":90}
SUFFIX = {"eastern bar":"EB","western branch":"WB","gugera branch":"GB","jhang branch":"JB",
          "rakh branch":"RB","south branch":"SB","north branch":"NB","eastern bank":"EB",
          "western bank":"WB","left":"L","right":"R"}
def parse_number_words(words):
    total, cur, used = 0, 0, 0
    for w in words:
        if w in ONES: cur += ONES[w]
        elif w in TENS: cur += TENS[w]
        elif w == "hundred": cur = (cur or 1) * 100
        else: break
        used += 1
    return (total + cur, used) if used else (None, 0)

digit_alias_places = 0
for p in places:
    m = re.match(r"^chak\s+(.+)$", p["name"].lower())
    if not m: continue
    rest = m.group(1).replace("-", " ").split()
    num, used = parse_number_words(rest)
    if num is None: continue
    tail = " ".join(rest[used:]).strip()
    tail_title = " ".join(w.capitalize() for w in tail.split())
    cands = [f"Chak {num}" + (f" {tail_title}" if tail_title else "")]
    abbr = SUFFIX.get(tail)
    if abbr:
        cands.append(f"Chak {num} {abbr}")
        cands.append(f"{num} {abbr}")
    existing = {norm(x) for x in [p["name"]] + (p.get("aliases") or [])}
    added = [c for c in cands if norm(c) not in existing]
    if added:
        p["aliases"] = (p.get("aliases") or []) + added
        digit_alias_places += 1
report["chak_digit_alias_places"] = digit_alias_places

chi = byid["chichawatni"]
if "ccw" not in {norm(a) for a in chi.get("aliases") or []}:
    chi["aliases"] = (chi.get("aliases") or []) + ["CCW"]

# ---------- 6. GeoNames alias enrichment (60 km + city/town) ----------
gn_by_id, gn_by_name = {}, defaultdict(list)
with z.open("PK.txt") as f:
    for line in io.TextIOWrapper(f, encoding="utf-8"):
        c = line.rstrip("\n").split("\t")
        if len(c) < 19 or c[6] != "P": continue
        rec = (float(c[4]), float(c[5]), [a for a in c[3].split(",") if a])
        gn_by_id[c[0]] = rec
        gn_by_name[norm(c[1])].append(rec)
enriched = enriched_aliases = 0
for p in places:
    if not (hav(p, HUB) <= 60 or p.get("type") in ("city", "town")): continue
    rec = gn_by_id.get(str(p.get("geonameid"))) if p.get("geonameid") else None
    if rec is None:
        cands = [r for r in gn_by_name.get(norm(p["name"]), [])
                 if hav(p, {"lat": r[0], "lon": r[1]}) < 2.0]
        rec = cands[0] if len(cands) == 1 else None
    if rec is None: continue
    existing = {norm(x) for x in [p["name"]] + (p.get("aliases") or [])}
    add = []
    for a in rec[2]:
        if is_latin(a) and len(a) >= 3 and norm(a) not in existing and len(add) < 8:
            existing.add(norm(a)); add.append(a)
    if add:
        p["aliases"] = (p.get("aliases") or []) + add
        enriched += 1; enriched_aliases += len(add)
report["geonames_enrich"] = {"places": enriched, "aliases_added": enriched_aliases}

# ---------- 7. verify + write ----------
google_after = {x["id"]: (x["km"], json.dumps(x.get("tolls"), sort_keys=True))
                for x in routes if x.get("source") == "Google Maps"}
assert google_before == google_after, "Google Maps hub routes changed!"
route_to = {x["to"] for x in routes if x["from"] == "chichawatni"}
assert all(p["id"] in route_to or p["id"] == "chichawatni" for p in places), "place without route"
ratios = []
for x in routes:
    a, b = byid[x["from"]], byid[x["to"]]
    s = hav(a, b)
    if s > 5: ratios.append(x["km"] / s)
report["after"] = {"places": len(places), "routes": len(routes),
                   "ratio_lt_1": sum(1 for r in ratios if r < 1.0),
                   "ratio_gt_2_2": sum(1 for r in ratios if r > 2.2),
                   "urdu_only": sum(1 for p in places
                                    if not is_latin(p["name"]) and not any(is_latin(a) for a in (p.get("aliases") or [])))}
routes_sorted = sorted(routes, key=lambda x: x["id"])
half = (len(routes_sorted) + 1) // 2
outputs = {
    "places.json": places,
    "routes-seed.json": routes_sorted,
    "routes-seed-part1.json": routes_sorted[:half],
    "routes-seed-part2.json": routes_sorted[half:],
}
for fname, obj in outputs.items():
    path = os.path.join(DATA, fname)
    fd, tmp = tempfile.mkstemp(dir=DATA, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)
    report.setdefault("sizes", {})[fname] = os.path.getsize(path)
json.dump(report, open("/tmp/audit/fix_report.json", "w"), ensure_ascii=False, indent=1)
print(json.dumps(report, ensure_ascii=False, indent=1)[:4000])
