#!/usr/bin/env python3
"""Routes KM verification pass — 2026-11-11.

Second-source cross-check of stored OSRM km against FRESH OSRM (route API)
and Valhalla demo, for:
  A: all Chichawatni <-> hub routes (10 named hubs) + hub<->hub pairs among
     those 10 present in the seed
  B: the 17 routes flagged >10% deviation (VERIFY WITH ODOMETER)
  C: a stratified sample of 100 Chichawatni -> village routes
     (proportional by district, evenly spaced by straight-line distance)

FIX RULE (owner-locked): a route is WRONG only if fresh OSRM and Valhalla
agree with each other (within 10%) but BOTH disagree with the stored value
by >10%. Then km is set to the fresh OSRM value. If fresh OSRM agrees with
the stored value, the stored value stands and Valhalla alone never overrules
it. Straight-line distance is never used as a value. Nothing is invented.

Writes (resume-safe, progress saved after every route):
  data/raw/routes-v2-crosscheck-2026-11-11.json
Fixes are applied to public/data/routes-seed.json ONLY at the end, only for
FIX verdicts. dist/ and the shards are NOT touched.
"""
import json
import math
import os
import subprocess
import sys
import time
from collections import Counter
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
PUBLIC = os.path.join(ROOT, "public", "data")
RAW = os.path.join(ROOT, "data", "raw")
TODAY = date.today().isoformat()  # 2026-11-11
UA = "car-calculator-v2-verify/1.0 (contact: rehan0317)"

OSRM_ROUTE = "https://router.project-osrm.org/route/v1/driving/"
VALHALLA = "https://valhalla1.openstreetmap.de/route"

HUBS = ["lahore", "lahore-airport", "islamabad", "rawalpindi", "multan",
        "faisalabad", "sargodha", "jhang", "sheikhupura", "arifwala"]
CHI = "chichawatni"
OUT = os.path.join(RAW, "routes-v2-crosscheck-2026-11-11.json")


def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def curl_json(url, method="GET", data=None, timeout=90, attempts=5):
    sleeps = [2, 8, 30, 90]
    last_err = None
    for att in range(attempts):
        cmd = ["curl", "-s", "-m", str(timeout), "-A", UA, url]
        if method == "POST":
            cmd += ["-X", "POST", "-H", "Content-Type: application/json",
                    "--data", data]
        try:
            r = subprocess.run(cmd, capture_output=True, text=True,
                               timeout=timeout + 15)
        except subprocess.TimeoutExpired as e:
            last_err = f"curl timeout: {e}"
            if att < attempts - 1:
                time.sleep(sleeps[min(att, len(sleeps) - 1)])
            continue
        if r.returncode != 0:
            last_err = f"curl exit {r.returncode}: {r.stderr[:200]}"
        else:
            try:
                return json.loads(r.stdout), att + 1, None
            except Exception as e:
                last_err = f"bad JSON ({str(e)[:100]}): {r.stdout[:200]}"
        if att < attempts - 1:
            time.sleep(sleeps[min(att, len(sleeps) - 1)])
    return None, attempts, last_err


def haversine_km(lat1, lon1, lat2, lon2):
    R = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi, dlmb = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlmb / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def osrm_route_km(a, b):
    """Fresh OSRM route API. a, b = (lat, lon). Returns (km, duration_min)."""
    url = (f"{OSRM_ROUTE}{a[1]},{a[0]};{b[1]},{b[0]}?overview=false")
    d, _, err = curl_json(url, timeout=90)
    if err or not d or d.get("code") != "Ok" or not d.get("routes"):
        raise RuntimeError(err or f"osrm bad response: {str(d)[:200]}")
    r0 = d["routes"][0]
    return round(float(r0["distance"]) / 1000.0, 2), round(float(r0["duration"]) / 60.0, 1)


def valhalla_km(a, b):
    payload = json.dumps({"locations": [{"lat": a[0], "lon": a[1]},
                                        {"lat": b[0], "lon": b[1]}],
                          "costing": "auto", "units": "kilometers"})
    d, _, err = curl_json(VALHALLA, method="POST", data=payload, timeout=60)
    if err or not d or "trip" not in d:
        raise RuntimeError(err or f"valhalla bad response: {str(d)[:200]}")
    return round(float(d["trip"]["summary"]["length"]), 2)


def dev(a, b):
    return round(abs(a - b) / b * 100, 2) if b else None


def build_check_list(places_by_id, seed_by_id):
    """Returns list of dicts: route id, from, to, sets (A/B/C), stored_km."""
    checks = {}

    def add(rid, s):
        row = seed_by_id.get(rid)
        if row is None:
            log(f"  !! seed has no route {rid} (skipped)")
            return
        if rid not in checks:
            checks[rid] = {"route": rid, "from": row["from"], "to": row["to"],
                           "stored_km": row["km"], "sets": []}
        if s not in checks[rid]["sets"]:
            checks[rid]["sets"].append(s)

    # --- Set A: Chi <-> 10 hubs + hub<->hub pairs among the 10 ---
    for h in HUBS:
        add(f"{CHI}--{h}", "A")
    hubset = set(HUBS)
    n_pairs = 0
    for rid, row in seed_by_id.items():
        if row["from"] in hubset and row["to"] in hubset:
            add(rid, "A")
            n_pairs += 1
    log(f"set A: 10 Chi<->hub + {n_pairs} hub<->hub pairs in seed")

    # --- Set B: the 17 flagged >10% routes ---
    flagged = sorted(rid for rid, row in seed_by_id.items()
                     if (row.get("deviation_pct") or 0) > 10)
    for rid in flagged:
        add(rid, "B")
    log(f"set B: {len(flagged)} flagged routes")

    # --- Set C: 100 village routes, stratified by district ---
    chi = places_by_id[CHI]
    cands = []
    for p in places_by_id.values():
        if p["type"] != "village":
            continue
        rid = f"{CHI}--{p['id']}"
        if rid not in seed_by_id or rid in checks:
            continue
        cands.append(p)
    by_district = {}
    for p in cands:
        by_district.setdefault(p.get("district") or "unknown", []).append(p)
    total = len(cands)
    # proportional allocation, largest remainder, min 2 where possible
    alloc = {}
    for d, ps in by_district.items():
        alloc[d] = max(2, int(round(100 * len(ps) / total))) if len(ps) >= 2 else 1
    # fix total to exactly 100 by trimming/adding on the largest districts
    while sum(alloc.values()) > 100:
        d = max(alloc, key=lambda k: alloc[k] - 2)
        if alloc[d] <= 2:
            break
        alloc[d] -= 1
    while sum(alloc.values()) < 100:
        d = max(by_district, key=lambda k: len(by_district[k]) - alloc.get(k, 0))
        if alloc.get(d, 0) >= len(by_district[d]):
            break
        alloc[d] = alloc.get(d, 0) + 1
    picked = []
    for d, n in sorted(alloc.items()):
        ps = sorted(by_district[d],
                    key=lambda p: haversine_km(chi["lat"], chi["lon"],
                                               p["lat"], p["lon"]))
        if len(ps) <= n:
            take = ps
        else:
            step = len(ps) / n
            take = [ps[min(int(i * step), len(ps) - 1)] for i in range(n)]
        for p in take:
            picked.append(p)
            add(f"{CHI}--{p['id']}", "C")
    log(f"set C: {len(picked)} village routes across "
        f"{len(by_district)} districts (alloc {alloc})")
    log(f"total check list: {len(checks)} routes "
        f"(A-only/B-only/C-only overlaps deduped)")
    return [checks[k] for k in sorted(checks)]


def main():
    places = json.load(open(os.path.join(PUBLIC, "places.json")))
    places_by_id = {p["id"]: p for p in places}
    seed = json.load(open(os.path.join(PUBLIC, "routes-seed.json")))
    seed_by_id = {r["id"]: r for r in seed}

    # resume
    done = {}
    if os.path.exists(OUT):
        prev = json.load(open(OUT))
        for row in prev.get("rows", []):
            done[row["route"]] = row
        log(f"resuming: {len(done)} rows already done")

    checks = build_check_list(places_by_id, seed_by_id)
    rows = []
    for i, c in enumerate(checks):
        rid = c["route"]
        if rid in done:
            rows.append(done[rid])
            continue
        a = places_by_id[c["from"]]
        b = places_by_id[c["to"]]
        row = dict(c)
        row["type"] = b["type"]
        try:
            okm, dur = osrm_route_km((a["lat"], a["lon"]), (b["lat"], b["lon"]))
            row["fresh_osrm_km"] = okm
            row["fresh_osrm_duration_min"] = dur
        except Exception as e:
            row["fresh_osrm_km"] = None
            row["error_osrm"] = str(e)[:200]
            log(f"  {rid}: OSRM FAILED {str(e)[:120]}")
        time.sleep(0.3)
        try:
            vk = valhalla_km((a["lat"], a["lon"]), (b["lat"], b["lon"]))
            row["valhalla_km"] = vk
        except Exception as e:
            row["valhalla_km"] = None
            row["error_valhalla"] = str(e)[:200]
            log(f"  {rid}: VALHALLA FAILED {str(e)[:120]}")
        time.sleep(0.3)
        s = row["stored_km"]
        f = row.get("fresh_osrm_km")
        v = row.get("valhalla_km")
        row["dev_fresh_vs_stored"] = dev(f, s) if f is not None else None
        row["dev_valhalla_vs_stored"] = dev(v, s) if v is not None else None
        row["dev_osrm_valhalla"] = dev(v, f) if (v is not None and f is not None) else None
        # verdict
        if f is None or v is None:
            row["verdict"] = "FAILED"
        elif (row["dev_osrm_valhalla"] is not None and row["dev_osrm_valhalla"] <= 10
              and row["dev_fresh_vs_stored"] is not None and row["dev_fresh_vs_stored"] > 10
              and row["dev_valhalla_vs_stored"] is not None and row["dev_valhalla_vs_stored"] > 10):
            row["verdict"] = "FIX"
        elif row["dev_fresh_vs_stored"] is not None and row["dev_fresh_vs_stored"] > 10:
            row["verdict"] = "ANOMALY"  # fresh OSRM moved but Valhalla does not agree
        else:
            row["verdict"] = "STANDS"
        rows.append(row)
        done[rid] = row
        log(f"  [{i+1}/{len(checks)}] {rid}: stored {s} fresh-OSRM {f} "
            f"Valhalla {v} -> {row['verdict']}")
        json.dump({"fetched_at": TODAY,
                   "engine": "OSRM demo route API + Valhalla demo",
                   "rows": rows},
                  open(OUT, "w"), indent=2)
    # summary
    cnt = Counter(r["verdict"] for r in rows)
    log(f"DONE: {len(rows)} checked — {dict(cnt)}")
    fixes = [r for r in rows if r["verdict"] == "FIX"]
    for r in fixes:
        log(f"  FIX {r['route']}: {r['stored_km']} -> {r['fresh_osrm_km']} "
            f"(Valhalla {r['valhalla_km']})")
    anom = [r for r in rows if r["verdict"] == "ANOMALY"]
    for r in anom:
        log(f"  ANOMALY {r['route']}: stored {r['stored_km']} fresh-OSRM "
            f"{r['fresh_osrm_km']} Valhalla {r['valhalla_km']}")
    failed = [r for r in rows if r["verdict"] == "FAILED"]
    for r in failed:
        log(f"  FAILED {r['route']}: {r.get('error_osrm') or ''} "
            f"{r.get('error_valhalla') or ''}")


if __name__ == "__main__":
    main()
