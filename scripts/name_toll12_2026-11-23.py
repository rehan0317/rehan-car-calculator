#!/usr/bin/env python3
"""Fix round 2026-11-23, fix 4a: name the unnamed toll-12 plaza.
toll-12 (OSM node/8070084321, lat 30.5750421 lon 72.6766425) has NO name
tag in OSM and no published proper name anywhere — Nominatim reverse
geocode (zoom 16) places it on Kamalia-Chichawati Road, Chichawatni,
Tehsil Chichawatni, District Sahiwal. So the name is a DESCRIPTIVE label
from the verified road + town, not a claimed official NHA name.
Patched everywhere the seed carries it (all three seed files must stay
identical — routes.test.ts checks part1+part2 merge to routes-seed.json)
and in data/tolls.json (source of truth for future regenerations).
Atomic writes only (tempfile + os.replace) — never open(path, "w")."""
import json, os, sys, tempfile

NAME = "Kamalia Road Toll Plaza, Chichawatni"
NOTE_ADD = (
    " Naming (2026-11-23): the plaza has no name tag in OSM and no published"
    " proper name; labelled descriptively from the verified location —"
    " Kamalia-Chichawati Road, Chichawatni (Nominatim reverse-geocode,"
    " zoom 16) — NOT a claimed official NHA name."
)

def atomic_write_json(path, data):
    d = os.path.dirname(path)
    fd, tmp = tempfile.mkstemp(dir=d, prefix=".tmp-", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)
        os.replace(tmp, path)
    except BaseException:
        try: os.unlink(tmp)
        except OSError: pass
        raise

def patch_seed(path):
    data = json.load(open(path, encoding="utf-8"))
    routes = data if isinstance(data, list) else data.get("routes", data)
    n = 0
    for r in routes:
        for p in (r.get("tolls") or {}).get("plazas", []):
            if p.get("id") == "toll-12" and not p.get("name"):
                p["name"] = NAME
                n += 1
    atomic_write_json(path, data)
    return n

def main():
    total = 0
    for path in ("public/data/routes-seed-part1.json",
                 "public/data/routes-seed-part2.json",
                 "public/data/routes-seed.json"):
        n = patch_seed(path)
        print(f"{path}: named {n} toll-12 plazas")
        total += n
    tolls = json.load(open("data/tolls.json", encoding="utf-8"))
    for p in tolls["plazas"]:
        if p.get("id") == "toll-12":
            p["name"] = NAME
            p["reported_note"] = (p.get("reported_note") or "") + NOTE_ADD
            print("data/tolls.json: toll-12 named")
    atomic_write_json("data/tolls.json", tolls)
    print(f"TOTAL toll-12 entries named: {total}")
    # Verify: no unnamed toll-12 remains anywhere, and part1+part2 still
    # merge to routes-seed.json.
    for path in ("public/data/routes-seed-part1.json",
                 "public/data/routes-seed-part2.json",
                 "public/data/routes-seed.json"):
        data = json.load(open(path, encoding="utf-8"))
        routes = data if isinstance(data, list) else data.get("routes", data)
        bad = sum(1 for r in routes for p in (r.get("tolls") or {}).get("plazas", [])
                  if p.get("id") == "toll-12" and not p.get("name"))
        assert bad == 0, f"{path}: {bad} unnamed toll-12 left"
    p1 = json.load(open("public/data/routes-seed-part1.json", encoding="utf-8"))
    p2 = json.load(open("public/data/routes-seed-part2.json", encoding="utf-8"))
    full = json.load(open("public/data/routes-seed.json", encoding="utf-8"))
    merged = (p1 if isinstance(p1, list) else p1.get("routes", p1)) + \
             (p2 if isinstance(p2, list) else p2.get("routes", p2))
    full_routes = full if isinstance(full, list) else full.get("routes", full)
    assert len(merged) == len(full_routes), "part1+part2 count != routes-seed.json"
    print(f"VERIFY OK: {len(merged)} routes in part1+part2 == routes-seed.json, 0 unnamed toll-12")

if __name__ == "__main__":
    sys.exit(main())
