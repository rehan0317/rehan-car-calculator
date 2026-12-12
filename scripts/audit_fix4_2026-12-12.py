#!/usr/bin/env python3
"""Audit fix part 4 (2026-12-12): rename Old City->Sialkot,
Campbellpore->Attock; add missing Punjab cities Bahawalnagar, Murree,
Kot Addu (Nominatim-verified) + OSRM routes; remove 9 Indian-Jammu
places (district names Jammu/Akhnoor/Bishnah/Ranbir Singh Pora)."""
import json, math, os, subprocess, tempfile
from datetime import date

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(BASE, "public", "data")
TODAY = date.today().isoformat()
HUB = {"lat": 30.5354804, "lon": 72.6903375}
UA = "CarAppBuild/1.0 (offline rent-a-car calculator, Chichawatni; low-volume build script)"
places = json.load(open(os.path.join(DATA, "places.json")))
routes = json.load(open(os.path.join(DATA, "routes-seed.json")))
report = {}

def hav(a, b):
    R = 6371
    p1, p2 = math.radians(a["lat"]), math.radians(b["lat"])
    dp = math.radians(b["lat"] - a["lat"]); dl = math.radians(b["lon"] - a["lon"])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))

# renames: current name is an old/alt name, district-matching alias is the city
renamed = []
for p in places:
    if p.get("type") in ("city", "town") and p.get("district"):
        match = [a for a in (p.get("aliases") or []) if a.lower() == p["district"].lower()]
        if match and p["name"].lower() != p["district"].lower():
            old = p["name"]
            p["aliases"] = [a for a in p["aliases"] if a != match[0]] + [old]
            p["name"] = match[0]
            renamed.append((p["id"], old, match[0]))
report["renamed"] = renamed

# remove Indian Jammu places
india_districts = {"Jammu", "Akhnoor", "Bishnah", "Ranbir Singh Pora"}
india_ids = {p["id"] for p in places if p.get("district") in india_districts}
report["india_removed"] = sorted(india_ids)
places = [p for p in places if p["id"] not in india_ids]
routes = [x for x in routes if x["from"] not in india_ids and x["to"] not in india_ids]

# add missing Punjab cities
additions = [
    ("bahawalnagar-city", "Bahawalnagar", "city", 29.9935922, 73.2527621, "Bahawalnagar", "Bahawalnagar"),
    ("murree", "Murree", "town", 33.9056829, 73.3926740, "Murree", "Murree"),
    ("kot-addu", "Kot Addu", "city", 30.4692602, 70.9678776, "Kot Addu", "Kot Addu"),
]
taken = {p["id"] for p in places}
new_places = []
for pid, name, ptype, lat, lon, district, tehsil in additions:
    assert pid not in taken, pid
    rec = {"id": pid, "name": name, "aliases": [], "name_ur": None, "type": ptype,
           "tehsil": tehsil, "district": district, "lat": lat, "lon": lon,
           "source": "Nominatim/OSM", "fetched_at": TODAY}
    places.append(rec); new_places.append(rec)
coords = f"{HUB['lon']},{HUB['lat']};" + ";".join(f"{p['lon']},{p['lat']}" for p in new_places)
url = f"https://router.project-osrm.org/table/v1/driving/{coords}?sources=0&annotations=distance,duration"
raw = subprocess.run(["curl", "-s", "--max-time", "60", "-A", UA, url],
                     capture_output=True, text=True).stdout
d = json.loads(raw)
assert d.get("code") == "Ok", raw[:200]
for p, dist, dur in zip(new_places, d["distances"][0][1:], d["durations"][0][1:]):
    km = round(dist / 1000, 2)
    straight = round(hav(HUB, p), 2)
    routes.append({
        "id": f"chichawatni--{p['id']}", "from": "chichawatni", "to": p["id"],
        "km": km, "duration_min": round(dur / 60, 1), "straight_km": straight,
        "road_straight_ratio": round(km / straight, 2),
        "source": "OSRM", "engine": "OSRM demo server (router.project-osrm.org)",
        "profile": "driving", "fetched_at": TODAY,
        "tolls": {"plazas": [], "totalOut": 0, "totalBack": 0, "asOf": None, "source": None},
    })
    report.setdefault("added_routes", []).append((p["id"], km))
report["after"] = {"places": len(places), "routes": len(routes)}

routes_sorted = sorted(routes, key=lambda x: x["id"])
half = (len(routes_sorted) + 1) // 2
for fname, obj in {"places.json": places, "routes-seed.json": routes_sorted,
                   "routes-seed-part1.json": routes_sorted[:half],
                   "routes-seed-part2.json": routes_sorted[half:]}.items():
    path = os.path.join(DATA, fname)
    fd, tmp = tempfile.mkstemp(dir=DATA, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)
print(json.dumps(report, ensure_ascii=False, indent=1))
