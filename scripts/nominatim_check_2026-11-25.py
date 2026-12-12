#!/usr/bin/env python3
"""Nominatim-verify a list of place-name queries (curl via subprocess,
1.2s between requests per Nominatim policy). Prints lat/lon + address parts.
Usage: python3 scripts/nominatim_check_2026-11-25.py "Query 1" "Query 2" ...
"""
import json
import subprocess
import sys
import time
from urllib.parse import quote

UA = "CarAppBuild/1.0 (offline rent-a-car calculator, Chichawatni; low-volume build script)"


def nominatim(q):
    url = ("https://nominatim.openstreetmap.org/search?q=" + quote(q) +
           "&format=json&addressdetails=1&limit=3")
    cmd = ["curl", "-s", "-m", "30", "-A", UA, url]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=40)
    if r.returncode != 0:
        raise RuntimeError(f"curl exit {r.returncode}: {r.stderr[:200]}")
    return json.loads(r.stdout)


def main():
    for q in sys.argv[1:]:
        try:
            d = nominatim(q)
        except Exception as e:
            print(f"QUERY {q!r}: ERROR {e}", flush=True)
            continue
        if not d:
            print(f"QUERY {q!r}: NO RESULT", flush=True)
        for hit in d[:2]:
            addr = hit.get("address", {})
            print(f"QUERY {q!r}: {hit.get('lat')},{hit.get('lon')} "
                  f"class={hit.get('class')} type={hit.get('type')} "
                  f"display={hit.get('display_name')!r}", flush=True)
            print(f"    address: village={addr.get('village')} town={addr.get('town')} "
                  f"city={addr.get('city')} county={addr.get('county')} "
                  f"state_district={addr.get('state_district')} state={addr.get('state')} "
                  f"osm_id={hit.get('osm_id')} osm_type={hit.get('osm_type')}", flush=True)
        time.sleep(1.2)


if __name__ == "__main__":
    main()
