#!/usr/bin/env python3
"""Places v3 build (2026-12-13): GAP-ONLY additions on top of the existing
seed. Existing files (places.json, routes-seed*.json) are never modified.

Stages (run in order, each resumable):
  gaps    raw OSM (data/raw/places-v3/*.json, from fetch_places_v3) ->
          dedupe against EVERY existing place name + alias + coords ->
          data/raw/places-v3/candidates.json + gap-report.json
  routes  OSRM demo server, Chichawatni -> each candidate (1 req/s,
          cached in data/raw/places-v3/osrm-cache.jsonl; km, minutes and
          crossed toll plazas only, geometry not stored)
  write   public/data/places-extra.json (compact) +
          public/data/routes-seed-part3.json

Rules (owner, 2026-12-13):
- ONLY ADD. A candidate is dropped when an existing place has the same
  normalised name/alias within 2 km (chak signature within 3 km), or a
  one-letter variant within 1 km, or any same-type place within 150 m.
- Names: Latin only (name:en, else name if Latin). Aliases: Latin
  alt_name/old_name/loc_name/official_name/short_name. No Urdu script.
- District/tehsil: for settlements, copied from the nearest existing
  seed place within 6 km (inferred, not admin-boundary checked); for city
  areas/landmarks, the parent city's district/tehsil.
- Routes: OSRM km/duration; tolls only from data/tolls.json plazas the
  OSRM geometry crosses, priced by the same rules as
  build_seed_expansion_2026-11-25.py (verified fare, else Rs 100/plaza
  estimate marked estimated, LRR Rs 70 once). Every route carries
  flag "APPROXIMATE: ..." (verify with odometer). No Valhalla check.
"""
import json
import math
import os
import re
import sys
import time
import importlib.util
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "places-v3")
DATA = os.path.join(ROOT, "public", "data")
TODAY = "2026-12-13"
CHI = (30.5354804, 72.6903375)
CHI_ID = "chichawatni"
NEAR_KM = 80.0
FLAG = "APPROXIMATE: auto-added from OpenStreetMap + OSRM (2026-12-13), not owner-checked - verify with odometer"

spec = importlib.util.spec_from_file_location(
    "exp", os.path.join(ROOT, "scripts", "build_seed_expansion_2026-11-25.py"))
exp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(exp)
hav = exp.hav

CITY_PARENT = {  # raw city file key -> existing place id
    "lahore": "lahore", "faisalabad": "faisalabad", "multan": "multan",
    "sahiwal": "sahiwal", "okara": "okara", "islamabad": "islamabad",
    "rawalpindi": "rawalpindi", "pakpattan": "pakpattan", "arifwala": "arifwala",
    "burewala": "burewala", "vehari": "vehari", "khanewal": "khanewal",
    "jhang": "jhang", "toba-tek-singh": "toba-tek-singh", "kamalia": "kamalia",
    "mian-channu": "mian-channu", "bahawalpur": "bahawalpur", "gujranwala": "gujranwala",
}
SETTLEMENT = {"city", "town", "village", "hamlet", "suburb", "neighbourhood", "quarter"}
LATIN = re.compile(r"^[A-Za-z0-9 .,'()/&\-#:]+$")


def latin(s):
    return bool(s) and bool(LATIN.match(s.strip()))


def norm_key(s):
    s = s.lower()
    s = re.sub(r"[^a-z0-9]+", " ", s)
    s = re.sub(r"\b(chak|chuk|chk|no|number|nmbr|mouza|mauza)\b", " ", s)
    s = re.sub(r"(\d)\s*left\b", r"\1 l", s)
    s = re.sub(r"(\d)\s*right\b", r"\1 r", s)
    s = s.replace("ph", "f").replace("q", "k").replace("z", "j").replace("v", "w")
    s = re.sub(r"c(?!h)", "k", s)
    s = s.replace("aa", "a").replace("ee", "i").replace("oo", "u")
    s = re.sub(r"([a-z])\1+", r"\1", s)
    return re.sub(r"\s+", "", s)


def chak_sig(s):
    """Digits+series signature: 'Chak No 43/12-L' -> '43/12l'; None if no number."""
    m = re.search(r"(\d+)\s*[/\- ]\s*(\d+)\s*[-. ]?\s*([a-z]{1,3})?\b", s.lower())
    if m:
        return f"{m.group(1)}/{m.group(2)}{(m.group(3) or '')[:1]}"
    m = re.search(r"\b(\d+)\s*[-. ]?\s*(gb|eb|rb|jb|wb|tda|ml|tdl)?\b", s.lower())
    return f"{m.group(1)}{m.group(2) or ''}" if m else None


def lev1(a, b):
    if abs(len(a) - len(b)) > 1:
        return False
    if a == b:
        return True
    i = 0
    while i < min(len(a), len(b)) and a[i] == b[i]:
        i += 1
    return a[i + 1:] == b[i + 1:] or a[i:] == b[i + 1:] or a[i + 1:] == b[i:]


def cell(lat, lon):
    return (int(lat * 20), int(lon * 20))  # ~5 km cells


class Index:
    def __init__(self):
        self.grid = defaultdict(list)

    def add(self, rec):
        self.grid[cell(rec["lat"], rec["lon"])].append(rec)

    def near(self, lat, lon):
        cy, cx = cell(lat, lon)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                yield from self.grid.get((cy + dy, cx + dx), ())


def element_rows(path, scope, parent_key):
    d = json.load(open(path, encoding="utf-8"))
    for e in d["elements"]:
        t = e.get("tags") or {}
        lat = e.get("lat") or (e.get("center") or {}).get("lat")
        lon = e.get("lon") or (e.get("center") or {}).get("lon")
        if lat is None or lon is None:
            continue
        name = t.get("name:en") if latin(t.get("name:en")) else (t.get("name") if latin(t.get("name")) else None)
        place = t.get("place")
        kind = None
        if t.get("aeroway") == "aerodrome":
            typ, kind = "airport", "airport"
        elif t.get("amenity") == "hospital":
            typ, kind = "landmark", "hospital"
        elif t.get("amenity") == "university":
            typ, kind = "landmark", "university"
        elif t.get("shop") == "mall":
            typ, kind = "landmark", "mall"
        elif t.get("amenity") == "marketplace":
            typ, kind = "landmark", "market"
        elif t.get("railway") == "station":
            typ, kind = "landmark", "railway station"
        elif t.get("amenity") == "bus_station":
            typ, kind = "landmark", "bus station"
        elif place in SETTLEMENT:
            typ = "neighbourhood" if place == "quarter" else place
        else:
            continue
        aliases = []
        for k in ("name", "alt_name", "old_name", "loc_name", "official_name", "short_name", "alt_name:en", "iata"):
            for v in (t.get(k) or "").split(";"):
                v = v.strip()
                if v and latin(v) and v != name and v not in aliases:
                    aliases.append(v)
        yield {"osm": f"{e['type'][0]}{e['id']}", "name": (name or "").strip(), "aliases": aliases[:4],
               "type": typ, "kind": kind, "lat": round(lat, 7), "lon": round(lon, 7),
               "scope": scope, "parent_key": parent_key, "has_latin": bool(name),
               "raw_name": t.get("name")}


def stage_gaps():
    places = json.load(open(os.path.join(DATA, "places.json"), encoding="utf-8"))
    by_id = {p["id"]: p for p in places}
    idx = Index()
    for p in places:
        keys = {norm_key(n) for n in [p["name"]] + [a for a in p.get("aliases") or [] if latin(a)]}
        keys.discard("")
        sigs = {chak_sig(n) for n in [p["name"]] + (p.get("aliases") or []) if latin(n)} - {None}
        idx.add({"id": p["id"], "lat": p["lat"], "lon": p["lon"], "keys": keys, "sigs": sigs,
                 "type": p["type"], "existing": True})
    files = sorted(f for f in os.listdir(RAW) if f.endswith(".json") and (f.startswith("near-") or f.startswith("city-")))
    stats = Counter()
    reasons = defaultdict(list)
    cands = []
    for f in files:
        scope = "near" if f.startswith("near-") else "city"
        pkey = None if scope == "near" else f[5:-5]
        for r in element_rows(os.path.join(RAW, f), scope, pkey):
            stats["raw"] += 1
            if not r["has_latin"]:
                stats["skip_no_latin_name"] += 1
                reasons["no_latin_name"].append(r["raw_name"])
                continue
            dchi = hav(CHI[0], CHI[1], r["lat"], r["lon"])
            if scope == "near" and dchi > NEAR_KM:
                stats["skip_beyond_80km"] += 1
                continue
            if scope == "city" and r["type"] in ("village", "hamlet", "town", "city"):
                continue
            keys = {norm_key(n) for n in [r["name"]] + r["aliases"]} - {""}
            sig = chak_sig(r["name"])
            dup = None
            for o in idx.near(r["lat"], r["lon"]):
                d = hav(r["lat"], r["lon"], o["lat"], o["lon"])
                if d <= 2.0 and keys & o["keys"]:
                    dup = ("same_name_2km", o["id"], round(d, 2)); break
                if sig and d <= 3.0 and sig in o["sigs"] and any(ch.isdigit() for ch in sig):
                    dup = ("same_chak_number_3km", o["id"], round(d, 2)); break
                if d <= 1.0 and any(len(k) >= 6 and lev1(k, ok) for k in keys for ok in o["keys"]):
                    dup = ("one_letter_variant_1km", o["id"], round(d, 2)); break
                if d <= 0.15 and o["type"] == r["type"]:
                    dup = ("same_type_150m", o["id"], round(d, 2)); break
            if dup:
                stats["dup_" + dup[0]] += 1
                stats["dup_vs_existing" if o.get("existing") else "dup_within_new"] += 1
                if len(reasons[dup[0]]) < 40:
                    reasons[dup[0]].append([r["name"], dup[1], dup[2]])
                continue
            # district / tehsil
            if scope == "city":
                parent = by_id[CITY_PARENT[pkey]]
                district, tehsil, parent_id = parent.get("district"), parent.get("tehsil"), parent["id"]
            else:
                best = None
                for o in idx.near(r["lat"], r["lon"]):
                    if not o.get("existing"):
                        continue
                    d = hav(r["lat"], r["lon"], o["lat"], o["lon"])
                    if d <= 6 and (best is None or d < best[0]):
                        best = (d, o["id"])
                src = by_id[best[1]] if best else None
                district = src.get("district") if src else None
                tehsil = src.get("tehsil") if src else None
                parent_id = None
            pid = f"osm-{r['osm']}"
            assert pid not in by_id
            rec = {"id": pid, "name": r["name"], "aliases": r["aliases"], "name_ur": None,
                   "type": r["type"], "tehsil": tehsil, "district": district,
                   "lat": r["lat"], "lon": r["lon"], "source": "Overpass/OSM",
                   "fetched_at": TODAY, "osm_id": r["osm"]}
            if parent_id:
                rec["parent"] = parent_id
            if r["kind"]:
                rec["kind"] = r["kind"]
            cands.append(rec)
            stats["added_" + scope] += 1
            idx.add({"id": pid, "lat": r["lat"], "lon": r["lon"], "keys": keys,
                     "sigs": {sig} - {None}, "type": r["type"], "existing": False})
    json.dump(cands, open(os.path.join(RAW, "candidates.json"), "w"), ensure_ascii=False, indent=0)
    rep = {"stats": stats, "by_type": Counter(c["type"] for c in cands),
           "by_kind": Counter(c.get("kind") for c in cands if c.get("kind")),
           "by_parent": Counter(c.get("parent") for c in cands if c.get("parent")),
           "near_by_district": Counter(c["district"] for c in cands if not c.get("parent")),
           "dup_examples": reasons, "files": files}
    json.dump(rep, open(os.path.join(RAW, "gap-report.json"), "w"), ensure_ascii=False, indent=1)
    print(json.dumps({k: v for k, v in rep.items() if k not in ("dup_examples", "files")}, indent=1))


def load_cache():
    cache = {}
    path = os.path.join(RAW, "osrm-cache.jsonl")
    if os.path.exists(path):
        for line in open(path, encoding="utf-8"):
            try:
                r = json.loads(line)
                cache[r["id"]] = r
            except Exception:
                pass
    return cache


def stage_routes(limit=None):
    cands = json.load(open(os.path.join(RAW, "candidates.json"), encoding="utf-8"))
    tolls = json.load(open(os.path.join(ROOT, "data", "tolls.json"), encoding="utf-8"))["plazas"]
    cache = load_cache()
    out = open(os.path.join(RAW, "osrm-cache.jsonl"), "a", encoding="utf-8")
    done = 0
    t0 = time.time()
    for c in cands:
        if c["id"] in cache:
            continue
        if limit and done >= limit:
            break
        try:
            km, mins, coords = exp.osrm_route(CHI, (c["lat"], c["lon"]))
            crossed = [x["id"] for x in exp.crossed_plazas(CHI, (c["lat"], c["lon"]), coords, tolls)]
            rec = {"id": c["id"], "km": km, "min": mins, "crossed": crossed}
        except Exception as e:  # noqa: BLE001
            rec = {"id": c["id"], "error": str(e)[:200]}
        out.write(json.dumps(rec) + "\n")
        out.flush()
        done += 1
        time.sleep(1.0)
    print(f"routes: fetched {done} in {time.time() - t0:.0f}s; cached {len(cache) + done}/{len(cands)}")


def stage_write():
    cands = json.load(open(os.path.join(RAW, "candidates.json"), encoding="utf-8"))
    cache = load_cache()
    tolls = json.load(open(os.path.join(ROOT, "data", "tolls.json"), encoding="utf-8"))["plazas"]
    by_tid = {p["id"]: p for p in tolls}
    for p in tolls:  # same fare rules as the 2026-11-25 expansion (in memory only)
        if p.get("verified"):
            p["estimated"] = False
            continue
        p["fare_out"] = 70 if exp.classify(p) == "lrr" else 100
        p["fare_back"] = p["fare_out"]
        p["estimated"] = True
    existing = json.load(open(os.path.join(DATA, "routes-seed.json"), encoding="utf-8"))
    existing_ids = {r["id"] for r in existing}
    seed_place_ids = {p["id"] for p in json.load(open(os.path.join(DATA, "places.json"), encoding="utf-8"))}
    places_out, routes_out, missing = [], [], []
    for c in cands:
        r = cache.get(c["id"])
        if not r or "km" not in r or r["km"] <= 0:
            missing.append(c["id"])
            continue
        assert c["id"] not in seed_place_ids
        rid = f"{CHI_ID}--{c['id']}"
        assert rid not in existing_ids
        straight = round(hav(CHI[0], CHI[1], c["lat"], c["lon"]), 2)
        ratio = round(r["km"] / straight, 2) if straight else None
        flag = FLAG + (f"; road/straight ratio {ratio} needs review" if ratio and ratio > 2.0 else "")
        plazas, all_verified, lrr_seen = [], True, False
        for tid in r["crossed"]:
            src = by_tid[tid]
            if exp.classify(src) == "lrr":
                fare = 0 if lrr_seen else 70
                lrr_seen = True
            else:
                fare = src["fare_out"]
            plazas.append({"id": tid, "name": src.get("name"), "fareOut": fare, "fareBack": fare,
                           "verified": bool(src["verified"]), "estimated": bool(src.get("estimated"))})
            all_verified = all_verified and bool(src["verified"])
        if plazas:
            tol = {"plazas": plazas, "totalOut": sum(p["fareOut"] for p in plazas),
                   "totalBack": sum(p["fareBack"] for p in plazas),
                   "asOf": "2026-07-10" if all_verified else TODAY,
                   "source": exp.NHA_URL if all_verified else exp.EST_SOURCE}
        else:
            tol = {"plazas": [], "totalOut": 0, "totalBack": 0, "asOf": None, "source": None}
        routes_out.append({"id": rid, "from": CHI_ID, "to": c["id"], "km": r["km"],
                           "duration_min": r["min"], "straight_km": straight,
                           "road_straight_ratio": ratio, "source": "OSRM",
                           "engine": "OSRM demo server (router.project-osrm.org)",
                           "profile": "driving", "fetched_at": TODAY, "verified_km": None,
                           "verified_source": None, "deviation_pct": None, "flag": flag,
                           "tolls": tol})
        places_out.append(c)
    routes_out.sort(key=lambda r: r["id"])
    assert len({p["id"] for p in places_out}) == len(places_out)
    assert {r["to"] for r in routes_out} == {p["id"] for p in places_out}
    with open(os.path.join(DATA, "places-extra.json"), "w", encoding="utf-8") as f:
        json.dump(places_out, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(DATA, "routes-seed-part3.json"), "w", encoding="utf-8") as f:
        json.dump(routes_out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"wrote places-extra.json {len(places_out)} rows "
          f"{os.path.getsize(os.path.join(DATA, 'places-extra.json'))} B; routes-seed-part3.json "
          f"{len(routes_out)} rows {os.path.getsize(os.path.join(DATA, 'routes-seed-part3.json'))} B; "
          f"no route (skipped): {len(missing)}")


if __name__ == "__main__":
    st = sys.argv[1]
    if st == "gaps":
        stage_gaps()
    elif st == "routes":
        stage_routes(int(sys.argv[2]) if len(sys.argv) > 2 else None)
    elif st == "write":
        stage_write()
