#!/usr/bin/env python3
"""Seed expansion 2026-11-25 (owner order): add missing nearby villages
around Chichawatni. Scope decided from OSM data, NOT invented:
- Villages within 35 km straight-line of Chichawatni, verified present in
  OSM (Overpass place=village/hamlet) AND confirmed by Nominatim search
  (coords within 3 km, same osm object) with tehsil/district from the
  Nominatim display_name (reverse zoom=10 where the search display had
  no tehsil part).
- Skipped, with reasons (see SKIPPED below): pul gharat (a bridge, not a
  village), Chak 667/8 GB node (duplicate of the same village's way),
  Chak 124/15 L node (duplicate name 1.8 km from Chak 124/15L),
  15L/16L chaks at 35-45 km (beyond the nearby cut), Basirpur / Hujra Shah
  Muqeem (~110 km, beyond nearby), Noor Shah (~59 km, beyond nearby),
  Mandi Ahmadabad (no Nominatim result), Kassowal (already present as
  Chak No 4/14.L).
- Towns within 60 km: NONE missing (Overpass town/city sweep 2026-11-25:
  all 31 already in places.json).

Route format follows scripts/fetch_routes.py exactly: OSRM demo server for
km/duration, Valhalla cross-check, toll geometry per
scripts/fetch_distances_v2.py (25 km corridor pre-filter, 60 m crossing),
fares per data/tolls.json + the 2026-11-11 owner rules (Rs 100/plaza
estimate, LRR Rs 70 once — no LRR plaza is near these routes).
Writes ONLY public/data/ (places.json compact, routes files default
separators, no trailing newline — matching the files on disk).
dist/ is build output and is NOT touched here.
"""
import json
import math
import os
import subprocess
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "public", "data")
TOLLS = os.path.join(ROOT, "data", "tolls.json")
TODAY = "2026-11-25"
CHI = (30.5354804, 72.6903375)
CHI_ID = "chichawatni"
UA = "CarAppBuild/1.0 (offline rent-a-car calculator, Chichawatni; low-volume build script)"
NHA_URL = "https://propakistani.pk/2026/07/10/nha-increases-toll-tax-on-key-highways-and-motorways/"
EST_SOURCE = "NHA notification 2026-07-10; Rs 100/plaza estimate"
OSRM = "https://router.project-osrm.org/route/v1/driving/"
VALHALLA = "https://valhalla1.openstreetmap.de/route"
CORRIDOR_KM = 25.0
CROSS_M = 60.0

# (osm_id, display name, type, tehsil, district, lat, lon)
# lat/lon are the OSM object coords (Overpass). Names normalised only for
# case/double-space; the words are exactly OSM's.
FINAL = [
    ("310092341", "Chak 713 GB", "village", "Kamalia", "Toba Tek Singh", 30.7126752, 72.6166627),
    ("864663236", "Chak No 28", "village", "Kamalia", "Toba Tek Singh", 30.6488624, 72.5118189),
    ("310092348", "Chak 708 GB", "village", "Kamalia", "Toba Tek Singh", 30.7249014, 72.6068612),
    ("943128036", "Nalkian Wali 5", "village", "Kamalia", "Toba Tek Singh", 30.7250967, 72.5857669),
    ("943128035", "Chak 667/18 GB", "village", "Kamalia", "Toba Tek Singh", 30.7383357, 72.5607318),
    ("2936475749", "Chak 141/9L", "village", "Sahiwal", "Sahiwal", 30.5159462, 72.9641875),
    ("4028481102", "Chak 20/8BR", "village", "Mian Channu", "Khanewal", 30.5163743, 72.3962726),
    ("9736214602", "Jungle Imam Shah", "village", "Pirmahal", "Toba Tek Singh", 30.6071479, 72.4066774),
    ("943128033", "Chak 661/2 GB", "village", "Kamalia", "Toba Tek Singh", 30.7463655, 72.5229279),
    ("943128032", "Chak 669/10 GB", "village", "Pirmahal", "Toba Tek Singh", 30.7361742, 72.5057618),
    ("2936476275", "Chak 143/9L", "village", "Sahiwal", "Sahiwal", 30.4980505, 72.9849585),
    ("4028481101", "Chak 19/8BR", "village", "Mian Channu", "Khanewal", 30.5032227, 72.3756077),
    ("2510080709", "Chak 128/9L", "village", "Sahiwal", "Sahiwal", 30.5078698, 73.0106764),
    ("4028481100", "Chak 18/8BR", "village", "Mian Channu", "Khanewal", 30.5083042, 72.3682687),
    ("4028481096", "Chak 128/15L", "village", "Mian Channu", "Khanewal", 30.4672127, 72.3765605),
    ("11737423260", "Chak 367 EB", "village", "Burewala", "Vehari", 30.2761048, 72.8186657),
    ("288142110", "Chak 667/8 GB", "village", "Pirmahal", "Toba Tek Singh", 30.7487929, 72.4629396),
    ("4028481099", "Chak 17/8BR", "village", "Mian Channu", "Khanewal", 30.4968869, 72.3538933),
    ("2510078633", "Chak 126/9L", "village", "Sahiwal", "Sahiwal", 30.5362736, 73.0308126),
    ("4028481097", "Chak 129/15L", "village", "Mian Channu", "Khanewal", 30.4631613, 72.3601191),
    ("4028481095", "Chak 124/15L", "village", "Mian Channu", "Khanewal", 30.4098137, 72.3824443),
    ("4439572954", "Chak 126/15L", "village", "Mian Channu", "Khanewal", 30.4258604, 72.3726942),
    ("2541971042", "Mamunkanjan", "village", "Tandlianwala", "Faisalabad", 30.8130274, 72.8093247),
    ("943128031", "Chak 668/9 GB", "village", "Pirmahal", "Toba Tek Singh", 30.7519932, 72.4559862),
    ("4028481091", "Chak 120/15L", "village", "Mian Channu", "Khanewal", 30.3693273, 72.4038716),
    ("2510078632", "Chak 105/9L", "village", "Sahiwal", "Sahiwal", 30.5505777, 73.0359538),
    ("4028481098", "Chak 15/8R", "village", "Mian Channu", "Khanewal", 30.4831876, 72.3444206),
    ("4439577085", "Chak 48/14L", "village", "Mian Channu", "Khanewal", 30.3530624, 72.4046232),
    ("2789636120", "Chak 674/15 GB", "village", "Pirmahal", "Toba Tek Singh", 30.7134695, 72.3954238),
    ("4028481092", "Chak 121/15L", "village", "Mian Channu", "Khanewal", 30.3764067, 72.3756238),
]


def curl_json(url, method="GET", data=None, timeout=60):
    cmd = ["curl", "-s", "-m", str(timeout), "-A", UA, url]
    if method == "POST":
        cmd += ["-X", "POST", "-H", "Content-Type: application/json", "--data", data]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout + 10)
    if r.returncode != 0:
        raise RuntimeError(f"curl exit {r.returncode} for {url}: {r.stderr[:300]}")
    return json.loads(r.stdout)


def hav(lat1, lon1, lat2, lon2):
    R = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi, dlmb = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlmb / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def _xy(lat, lon, lat0_rad):
    R = 6371.0
    return (math.radians(lon) * math.cos(lat0_rad) * R * 1000,
            math.radians(lat) * R * 1000)


def pt_seg_dist_m(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    if L2 == 0:
        return math.hypot(px - ax, py - ay)
    t = ((px - ax) * dx + (py - ay) * dy) / L2
    t = 0.0 if t < 0 else (1.0 if t > 1 else t)
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def classify(plaza):
    road = plaza.get("road") or ""
    if "موٹروے" in road or "Motorway" in road:
        return "motorway"
    if road in ("لاہور رنگ روڈ", "Lahore Ring Road"):
        return "lrr"
    if road in ("قومی شاہراہ", "گرینڈ ٹرنک روڈ"):
        return "national"
    return "other"


def osrm_route(a, b):
    """One call returns km, duration AND full geometry for toll mapping."""
    url = (f"{OSRM}{a[1]},{a[0]};{b[1]},{b[0]}"
           f"?overview=full&geometries=geojson")
    d = curl_json(url, timeout=120)
    if d.get("code") != "Ok" or not d.get("routes"):
        raise RuntimeError(f"OSRM failed: {d}")
    r = d["routes"][0]
    return (round(r["distance"] / 1000, 2), round(r["duration"] / 60, 1),
            r["geometry"]["coordinates"])


def valhalla_km(a, b):
    payload = json.dumps({"locations": [{"lat": a[0], "lon": a[1]},
                                        {"lat": b[0], "lon": b[1]}],
                          "costing": "auto", "units": "kilometers"})
    d = curl_json(VALHALLA, method="POST", data=payload)
    return round(float(d["trip"]["summary"]["length"]), 2)


def crossed_plazas(a, b, coords, plazas):
    """Same logic as fetch_distances_v2.crossed_plazas_for_route."""
    lat0 = math.radians((a[0] + b[0]) / 2)
    ax, ay = _xy(a[0], a[1], lat0)
    bx, by = _xy(b[0], b[1], lat0)
    cand = [pl for pl in plazas
            if pt_seg_dist_m(*_xy(pl["lat"], pl["lon"], lat0), ax, ay, bx, by)
            <= CORRIDOR_KM * 1000]
    segs = []
    for (lon1, lat1), (lon2, lat2) in zip(coords, coords[1:]):
        x1, y1 = _xy(lat1, lon1, lat0)
        x2, y2 = _xy(lat2, lon2, lat0)
        segs.append((x1, y1, x2, y2, min(x1, x2) - CROSS_M, max(x1, x2) + CROSS_M,
                     min(y1, y2) - CROSS_M, max(y1, y2) + CROSS_M))
    crossed = []
    for pl in cand:
        px, py = _xy(pl["lat"], pl["lon"], lat0)
        best = None
        for (x1, y1, x2, y2, xmin, xmax, ymin, ymax) in segs:
            if px < xmin or px > xmax or py < ymin or py > ymax:
                continue
            dist = pt_seg_dist_m(px, py, x1, y1, x2, y2)
            if best is None or dist < best:
                best = dist
        if best is not None and best <= CROSS_M:
            crossed.append({"id": pl["id"], "name": pl.get("name"),
                            "min_dist_m": round(best, 1)})
    return crossed


def atomic_json(path, obj, **kw):
    d = os.path.dirname(path)
    fd, tmp = tempfile.mkstemp(prefix=".tmp-", dir=d)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, **kw)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def main():
    verified = {str(r["oid"]): r for r in
                json.load(open("/tmp/cands-verified.json", encoding="utf-8"))}
    places = json.load(open(os.path.join(DATA, "places.json"), encoding="utf-8"))
    seed = json.load(open(os.path.join(DATA, "routes-seed.json"), encoding="utf-8"))
    tolls = json.load(open(TOLLS, encoding="utf-8"))["plazas"]
    by_id = {p["id"]: p for p in tolls}
    existing_ids = {p["id"] for p in places}
    existing_routes = {r["id"] for r in seed}

    # fares, same rules as build_reduced_seed_2026-11-11.py (in memory only)
    for p in tolls:
        if p.get("verified"):
            assert p.get("fare_out") == 100, p["id"]
            p["estimated"] = False
            continue
        p["fare_out"] = 70 if classify(p) == "lrr" else 100
        p["fare_back"] = p["fare_out"]
        p["verified"] = False
        p["estimated"] = True

    new_places, new_routes = [], []
    for oid, name, typ, tehsil, district, lat, lon in FINAL:
        pid = f"osm-{oid}"
        assert pid not in existing_ids, f"already present: {pid}"
        assert f"{CHI_ID}--{pid}" not in existing_routes, pid
        v = verified.get(oid)
        assert v and v.get("matched"), f"not Nominatim-verified: {name}"
        assert v["dist"] <= 35.0, f"beyond 35km cut: {name} {v['dist']}"
        assert v["tehsil"] == tehsil or (tehsil == "Mian Channu"
                                         and v["tehsil"] is None
                                         and v["district"] == "Khanewal"), \
            f"tehsil mismatch {name}: script={tehsil} verified={v['tehsil']}"
        new_places.append({"id": pid, "name": name, "aliases": [],
                           "name_ur": None, "type": typ, "tehsil": tehsil,
                           "district": district, "lat": lat, "lon": lon,
                           "source": "Overpass/OSM", "fetched_at": TODAY})
        a, b = CHI, (lat, lon)
        km, mins, coords = osrm_route(a, b)
        straight = round(hav(a[0], a[1], b[0], b[1]), 2)
        ratio = round(km / straight, 2) if straight else None
        try:
            vk = valhalla_km(a, b)
        except Exception as e:
            print(f"  valhalla failed for {name}: {e}", flush=True)
            vk = None
        time.sleep(0.3)
        rec = {"id": f"{CHI_ID}--{pid}", "from": CHI_ID, "to": pid,
               "km": km, "duration_min": mins, "straight_km": straight,
               "road_straight_ratio": ratio, "source": "OSRM",
               "engine": "OSRM demo server (router.project-osrm.org)",
               "profile": "driving", "fetched_at": TODAY,
               "verified_km": vk,
               "verified_source": ("Valhalla demo (valhalla1.openstreetmap.de)"
                                   if vk is not None else None),
               "deviation_pct": (round(abs(vk - km) / km * 100, 2)
                                 if vk is not None else None)}
        if vk is not None and rec["deviation_pct"] > 10:
            rec["flag"] = (f"VERIFY WITH ODOMETER: second source (Valhalla) says "
                           f"{vk} km, {rec['deviation_pct']}% different from "
                           f"OSRM {km} km")
        elif ratio and ratio > 2.0:
            rec["flag"] = "ratio>2.0 needs review"
        crossed = crossed_plazas(a, b, coords, tolls)
        plazas = []
        all_verified = True
        lrr_seen = False
        for c in crossed:
            src = by_id[c["id"]]
            kind = classify(src)
            if kind == "lrr":
                fare = 70 if not lrr_seen else 0
                lrr_seen = True
            else:
                fare = src["fare_out"]
            plazas.append({"id": c["id"], "name": src.get("name"),
                           "fareOut": fare, "fareBack": fare,
                           "verified": bool(src["verified"]),
                           "estimated": bool(src.get("estimated", False))})
            if not src["verified"]:
                all_verified = False
        if plazas:
            rec["tolls"] = {"plazas": plazas,
                            "totalOut": sum(p["fareOut"] for p in plazas),
                            "totalBack": sum(p["fareBack"] for p in plazas),
                            "asOf": "2026-07-10" if all_verified else TODAY,
                            "source": NHA_URL if all_verified else EST_SOURCE}
        else:
            rec["tolls"] = {"plazas": [], "totalOut": 0, "totalBack": 0,
                            "asOf": None, "source": None}
        new_routes.append(rec)
        print(f"route {CHI_ID}->{pid}: OSRM {km} km ({mins} min) straight "
              f"{straight} ratio {ratio} verified {vk} "
              f"dev {rec['deviation_pct']}% tolls "
              f"{[p['id'] for p in plazas] or 'none'}", flush=True)
        time.sleep(0.2)

    all_places = places + new_places
    ordered = sorted(seed + new_routes, key=lambda r: r["id"])
    half = len(ordered) // 2
    part1, part2 = ordered[:half], ordered[half:]

    # ---- verification (before any write) ----
    assert len(new_places) == len(FINAL) == 30, len(new_places)
    assert len({p["id"] for p in all_places}) == len(all_places), "dup place id"
    assert len({r["id"] for r in ordered}) == len(ordered), "dup route id"
    assert sorted(part1 + part2, key=lambda r: r["id"]) == ordered, "shards != seed"
    assert all(r["km"] > 0 and r["duration_min"] > 0 for r in new_routes)
    assert all(p.get("fareOut") is not None
               for r in ordered for p in (r.get("tolls") or {}).get("plazas") or []), \
        "route with fareOut None"
    lah = [r for r in ordered if r["id"] == "chichawatni--lahore"][0]
    assert lah["km"] == 241 and lah["tolls"]["totalOut"] == 470 \
        and lah["tolls"]["totalBack"] == 470, lah
    lrr_ids = {p["id"] for p in tolls if classify(p) == "lrr"}
    worst = max((sum(p["fareOut"] for p in (r.get("tolls") or {}).get("plazas") or []
                     if p["id"] in lrr_ids) for r in ordered), default=0)
    assert worst == 70, worst
    # every place (except chichawatni) has exactly one route, and vice versa
    tos = {r["to"] for r in ordered}
    assert tos == {p["id"] for p in all_places} - {CHI_ID}, "place/route mismatch"
    print(f"OK verified in memory: places {len(places)}->{len(all_places)}, "
          f"routes {len(seed)}->{len(ordered)} (part1 {len(part1)}, part2 {len(part2)}), "
          f"Lahore {lah['km']} km toll {lah['tolls']['totalOut']}, max LRR {worst}")

    # ---- /tmp copies first, then atomic workspace writes (public/data only) ----
    tmpdir = "/tmp/seed-expansion-2026-11-25"
    os.makedirs(tmpdir, exist_ok=True)
    files = {"places.json": (all_places, {"separators": (",", ":")}),
             "routes-seed.json": (ordered, {}),
             "routes-seed-part1.json": (part1, {}),
             "routes-seed-part2.json": (part2, {})}
    for name, (obj, kw) in files.items():
        with open(os.path.join(tmpdir, name), "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, **kw)
        print(f"/tmp copy: {name} {os.path.getsize(os.path.join(tmpdir, name))} bytes")
    for name, (obj, kw) in files.items():
        atomic_json(os.path.join(DATA, name), obj, **kw)
        print(f"wrote: {os.path.join(DATA, name)}")
    print("OK — seed expansion written to public/data only (dist untouched).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
