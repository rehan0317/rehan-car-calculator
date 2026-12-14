#!/usr/bin/env python3
"""Places v3 fetch (2026-12-13): raw OSM data for the places expansion.

Stage 1 only — downloads raw Overpass JSON into data/raw/places-v3/ with a
per-tile resume (a tile file that already parses is skipped). Nothing in
public/data is touched here; build_places_v3_2026-12-13.py does the merge.

Sources (free, ODbL): Overpass API mirror maps.mail.ru (overpass-api.de and
other mirrors were down / timing out on 2026-12-13). Polite: one request at
a time, 2 s pause, small tiles.

A) Settlements within ~80 km of Chichawatni (30.5355N 72.6903E):
   place=city/town/village/hamlet/suburb/neighbourhood/quarter, nodes + ways
   (ways as centre point), tiled 0.25 deg.
B) Big-city areas + landmarks inside city bboxes: place=suburb/
   neighbourhood/quarter, plus airports (aeroway=aerodrome with IATA/ICAO),
   hospitals, universities, malls, marketplaces, railway stations,
   bus stations (named only).
"""
import json
import os
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "places-v3")
URL = "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
UA = "CarAppBuild/1.0 (offline rent-a-car calculator, Chichawatni; low-volume build script)"

# lat_min, lon_min, lat_max, lon_max
NEAR_BBOX = (29.80, 71.85, 31.27, 73.53)
STEP = 0.25

CITIES = {
    "lahore": (31.33, 74.13, 31.70, 74.53),
    "faisalabad": (31.33, 72.95, 31.52, 73.20),
    "multan": (30.10, 71.36, 30.30, 71.58),
    "sahiwal": (30.62, 73.06, 30.72, 73.16),
    "okara": (30.77, 73.40, 30.85, 73.50),
    "islamabad": (33.55, 72.80, 33.77, 73.20),
    "rawalpindi": (33.48, 72.95, 33.68, 73.15),
    "pakpattan": (30.31, 73.35, 30.38, 73.42),
    "arifwala": (30.26, 73.03, 30.32, 73.10),
    "burewala": (30.13, 72.63, 30.19, 72.71),
    "vehari": (29.99, 72.31, 30.06, 72.38),
    "khanewal": (30.27, 71.90, 30.33, 71.96),
    "jhang": (31.24, 72.28, 31.31, 72.36),
    "toba-tek-singh": (30.94, 72.45, 31.00, 72.51),
    "kamalia": (30.70, 72.62, 30.75, 72.67),
    "mian-channu": (30.42, 72.33, 30.46, 72.38),
    "bahawalpur": (29.33, 71.62, 29.45, 71.75),
    "gujranwala": (32.10, 74.10, 32.25, 74.25),
}

PLACE_RE = "^(city|town|village|hamlet|suburb|neighbourhood|quarter)$"
AREA_RE = "^(suburb|neighbourhood|quarter)$"


def q_near(b):
    bb = f"{b[0]},{b[1]},{b[2]},{b[3]}"
    return (f'[out:json][timeout:90];(node["place"~"{PLACE_RE}"]({bb});'
            f'way["place"~"{PLACE_RE}"]({bb}););out center tags;')


def q_city(b):
    bb = f"{b[0]},{b[1]},{b[2]},{b[3]}"
    sel = [
        f'node["place"~"{AREA_RE}"]({bb})', f'way["place"~"{AREA_RE}"]({bb})',
        f'nwr["aeroway"="aerodrome"]["iata"]({bb})',
        f'nwr["amenity"="hospital"]["name"]({bb})',
        f'nwr["amenity"="university"]["name"]({bb})',
        f'nwr["shop"="mall"]["name"]({bb})',
        f'nwr["amenity"="marketplace"]["name"]({bb})',
        f'nwr["railway"="station"]["name"]({bb})',
        f'nwr["amenity"="bus_station"]["name"]({bb})',
    ]
    return "[out:json][timeout:120];(" + ";".join(sel) + ";);out center tags;"


SOC_CITIES = ["lahore", "islamabad", "rawalpindi", "faisalabad", "multan", "sahiwal"]


def q_soc(b):
    """Named housing phases/sectors (DHA, Defence, Bahria, Askari, '... Phase N')
    that OSM maps as landuse=residential areas rather than place nodes."""
    bb = f"{b[0]},{b[1]},{b[2]},{b[3]}"
    rx = "(DHA|D[.]H[.]A|Defen[cs]e|Bahria|Askari|Phase)"
    return (f'[out:json][timeout:120];(way["landuse"="residential"]["name"~"{rx}",i]({bb});'
            f'relation["landuse"="residential"]["name"~"{rx}",i]({bb}););out center tags;')


def fetch(path, query):
    if os.path.exists(path):
        try:
            json.load(open(path))["elements"]
            return "cached"
        except Exception:
            pass
    for attempt in range(3):
        tmp = path + ".part"
        r = subprocess.run(["curl", "-s", "-m", "150", "-A", UA, "-o", tmp,
                            "-w", "%{http_code}", "--data-urlencode", "data@-", URL],
                           input=query, capture_output=True, text=True)
        try:
            json.load(open(tmp))["elements"]
            os.replace(tmp, path)
            return "ok"
        except Exception:
            time.sleep(10 * (attempt + 1))
    return "FAILED"


def main():
    os.makedirs(RAW, exist_ok=True)
    which = sys.argv[1] if len(sys.argv) > 1 else "all"
    jobs = []
    if which in ("all", "near"):
        lat = NEAR_BBOX[0]
        while lat < NEAR_BBOX[2] - 1e-9:
            lon = NEAR_BBOX[1]
            while lon < NEAR_BBOX[3] - 1e-9:
                b = (round(lat, 2), round(lon, 2), round(min(lat + STEP, NEAR_BBOX[2]), 2),
                     round(min(lon + STEP, NEAR_BBOX[3]), 2))
                jobs.append((os.path.join(RAW, f"near-{b[0]}-{b[1]}.json"), q_near(b)))
                lon += STEP
            lat += STEP
    if which in ("all", "cities"):
        for name, b in CITIES.items():
            jobs.append((os.path.join(RAW, f"city-{name}.json"), q_city(b)))
    if which in ("all", "soc"):
        for name in SOC_CITIES:
            jobs.append((os.path.join(RAW, f"soc-{name}.json"), q_soc(CITIES[name])))
    if which in ("all", "split"):
        # Tiles that kept timing out on the mirror, split in four.
        for prefix, b, qf in [("near-30.55-73.1", (30.55, 73.1, 30.8, 73.35), q_near),
                              ("soc-lahore", CITIES["lahore"], q_soc)]:
            if os.path.exists(os.path.join(RAW, prefix + ".json")):
                continue
            mlat, mlon = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
            for i, sb in enumerate([(b[0], b[1], mlat, mlon), (b[0], mlon, mlat, b[3]),
                                    (mlat, b[1], b[2], mlon), (mlat, mlon, b[2], b[3])]):
                sb = tuple(round(x, 3) for x in sb)
                jobs.append((os.path.join(RAW, f"{prefix}-q{i}.json"), qf(sb)))
    for path, q in jobs:
        st = fetch(path, q)
        n = len(json.load(open(path))["elements"]) if st != "FAILED" else -1
        print(f"{os.path.basename(path)} {st} {n}", flush=True)
        if st != "cached":
            time.sleep(2)


if __name__ == "__main__":
    main()
