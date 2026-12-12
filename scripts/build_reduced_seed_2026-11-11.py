#!/usr/bin/env python3
"""Build REDUCED car-app dataset (2026-11-11, owner order).

Owner: remove far-away cities from the list; keep nearby/regular places.
Kept places = v1 123 (his curated regulars) + 10 Google-checked hubs
+ Sahiwal-district city/town + city/town within 100 km of Chichawatni.
Kept routes = Chichawatni-origin only (v1 behaviour; any other From
falls back to manual km / live OSRM lookup, by design in routes.ts —
resolveRoute returns null and the caller offers manual km).

Fares: same rules as apply_toll_fares_2026-11-11.py (Rs 100/plaza
estimate, LRR Rs 70/entry charged ONCE per route, 6 verified Rs 100).

Writes reduced places.json + routes-seed.json + 2 shards (compact JSON)
to public/data/ AND dist/data/ (atomic temp+replace, so a failed write
during the 2026-11-11 sandbox EPERM wave leaves originals intact).
/tmp copies are always written first (they work even during the wave)
so the files can be transferred by hand if the workspace writes fail.

Full dataset stays in git history (HEAD seed bc1ed7a, places c6767e6)
and is restorable by re-running the full apply script + rebuild once
the sandbox write wave lifts. This reduction is the owner's decision
and is reversible.
"""
import json
import math
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOLLS = os.path.join(ROOT, "data", "tolls.json")
PLACES = os.path.join(ROOT, "public", "data", "places.json")
SEED = os.path.join(ROOT, "public", "data", "routes-seed.json")
DIST_DATA = os.path.join(ROOT, "dist", "data")
TMPDIR = "/tmp/reduced-car-app"
TODAY = "2026-11-11"
NHA_URL = "https://propakistani.pk/2026/07/10/nha-increases-toll-tax-on-key-highways-and-motorways/"
EST_SOURCE = "NHA notification 2026-07-10; Rs 100/plaza estimate"
CHI = (30.5354804, 72.6903375)
HUBS = ["lahore", "lahore-airport", "islamabad", "rawalpindi", "multan",
        "faisalabad", "sargodha", "jhang", "sheikhupura", "arifwala"]
V1_COMMIT = "76c5599"


def classify(plaza):
    road = plaza.get("road") or ""
    if "موٹروے" in road or "Motorway" in road:
        return "motorway"
    if road in ("لاہور رنگ روڈ", "Lahore Ring Road"):
        return "lrr"
    if road in ("قومی شاہراہ", "گرینڈ ٹرنک روڈ"):
        return "national"
    return "other"


EST_NOTES = {
    "motorway": (
        "ESTIMATE (owner rule 2026-11-11): motorway plaza — toll is "
        "distance-based per entry/exit interchange pair (NHA notification "
        "effective 2026-07-10; full-corridor fares in motorway_tables). No "
        "flat per-plaza fare exists anywhere. Estimate Rs 100/plaza "
        "(owner: plaza fares are Rs 30/50/100, never more than Rs 100)."
    ),
    "lrr": (
        "ESTIMATE (owner rule 2026-11-11): Lahore Ring Road plaza — LRRA "
        "toll is Rs 70 per ENTRY (Dec 2025, reported by PakWheels / "
        "ProPakistani / Nation / PakObserver), NOT per plaza crossed; "
        "routes cross up to 6 LRR plazas. Charged ONCE per route: the "
        "first LRR plaza carries Rs 70, further LRR plazas on the same "
        "route carry Rs 0 (included in the entry). No per-plaza fare exists."
    ),
    "other": (
        "ESTIMATE (owner rule 2026-11-11): no published per-plaza fare "
        "found after genuine search (NHA Jul 2026 notification, PakWheels, "
        "ProPakistani, watanmotors, 2026-11-11). Estimate Rs 100/plaza "
        "(owner: plaza fares are Rs 30/50/100, never more than Rs 100)."
    ),
}


def atomic_json(path, obj, **kw):
    """Write JSON atomically: temp file in the same dir + os.replace."""
    import tempfile
    d = os.path.dirname(path)
    fd, tmp = tempfile.mkstemp(prefix=".tmp-", dir=d)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, **kw)
            if kw.get("indent") is not None:
                f.write("\n")
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def hav(lat1, lon1, lat2, lon2):
    R = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def main():
    places = json.load(open(PLACES, encoding="utf-8"))
    v1 = json.loads(subprocess.run(
        ["git", "show", f"{V1_COMMIT}:public/data/places.json"],
        capture_output=True, text=True, cwd=ROOT).stdout)
    keep = {p["id"] for p in v1} | set(HUBS)
    keep |= {p["id"] for p in places
             if (p.get("district") or "") == "Sahiwal"
             and p.get("type") in ("city", "town")}
    keep |= {p["id"] for p in places
             if p.get("type") in ("city", "town") and p.get("lat") is not None
             and hav(CHI[0], CHI[1], p["lat"], p["lon"]) <= 100}
    keep.add("chichawatni")
    kept_places = [p for p in places if p["id"] in keep]
    print(f"places: {len(places)} -> {len(kept_places)} kept")

    # Fares (same rules as apply_toll_fares_2026-11-11.py, in memory only).
    tolls = json.load(open(TOLLS, encoding="utf-8"))
    plazas = tolls["plazas"]
    counts = {"verified": 0, "estimated": 0}
    for p in plazas:
        kind = classify(p)
        if p.get("verified"):
            assert kind == "national", p["id"]
            assert p.get("fare_out") == 100, p["id"]
            p["estimated"] = False
            counts["verified"] += 1
            continue
        fare = 70 if kind == "lrr" else 100
        p["fare_out"] = fare
        p["fare_back"] = fare
        p["verified"] = False
        p["estimated"] = True
        p["reported_fare_out"] = fare
        p["reported_note"] = EST_NOTES[kind]
        counts["estimated"] += 1
    print("tolls.json:", counts)
    assert counts == {"verified": 6, "estimated": 75}, counts
    by_id = {p["id"]: p for p in plazas}

    seed = json.load(open(SEED, encoding="utf-8"))
    kept_routes = [r for r in seed
                   if r["from"] == "chichawatni" and r["to"] in keep]
    print(f"routes: {len(seed)} -> {len(kept_routes)} kept (Chichawatni-origin)")
    for r in kept_routes:
        t = r.get("tolls")
        if not t:
            continue
        ps = t.get("plazas") or []
        if not ps:
            continue
        all_verified = True
        lrr_seen = False
        for p in ps:
            src = by_id[p["id"]]
            kind = classify(src)
            if kind == "lrr":
                if not lrr_seen:
                    p["fareOut"] = 70
                    p["fareBack"] = 70
                    if not p.get("name"):
                        p["name"] = "Lahore Ring Road (entry)"
                    lrr_seen = True
                else:
                    p["fareOut"] = 0
                    p["fareBack"] = 0
                    if not p.get("name"):
                        p["name"] = "Lahore Ring Road (included in entry)"
            else:
                p["fareOut"] = src["fare_out"]
                p["fareBack"] = src["fare_back"]
            p["verified"] = bool(src["verified"])
            p["estimated"] = bool(src.get("estimated", False))
            if not p["verified"]:
                all_verified = False
        t["totalOut"] = sum(p["fareOut"] for p in ps)
        t["totalBack"] = sum(p["fareBack"] for p in ps)
        if all_verified:
            t["asOf"] = "2026-07-10"
            t["source"] = NHA_URL
        else:
            t["asOf"] = TODAY
            t["source"] = EST_SOURCE

    ordered = sorted(kept_routes, key=lambda r: r["id"])
    half = len(ordered) // 2
    part1, part2 = ordered[:half], ordered[half:]

    # ---- verification (before any workspace write) ----
    merged = sorted(part1 + part2, key=lambda r: r["id"])
    assert merged == ordered, "shards != seed"
    no_fare = sum(1 for r in ordered
                  for p in (r.get("tolls") or {}).get("plazas") or []
                  if p.get("fareOut") is None)
    assert no_fare == 0, no_fare
    lah = [r for r in ordered if r["id"] == "chichawatni--lahore"][0]
    assert lah["km"] == 241, lah["km"]
    assert lah["tolls"]["totalOut"] == 470, lah["tolls"]
    assert lah["tolls"]["totalBack"] == 470, lah["tolls"]
    lrr_ids = {p["id"] for p in plazas if classify(p) == "lrr"}
    worst = 0
    for r in ordered:
        sub = sum(p["fareOut"] for p in (r.get("tolls") or {}).get("plazas") or []
                  if p["id"] in lrr_ids)
        worst = max(worst, sub)
    assert worst == 70, worst
    print("Lahore:", lah["km"], "km, toll",
          lah["tolls"]["totalOut"], "/", lah["tolls"]["totalBack"],
          "| max LRR subtotal:", worst)
    print("OK — reduced data verified in memory.")

    # ---- write /tmp copies first (always works, even during the wave) ----
    os.makedirs(TMPDIR, exist_ok=True)
    files = {
        "places.json": kept_places,
        "routes-seed.json": ordered,
        "routes-seed-part1.json": part1,
        "routes-seed-part2.json": part2,
    }
    for name, obj in files.items():
        with open(os.path.join(TMPDIR, name), "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
        print(f"/tmp copy: {name} "
              f"{os.path.getsize(os.path.join(TMPDIR, name))} bytes")

    # ---- try atomic writes to the workspace (may fail during EPERM wave) ----
    dests = [(os.path.join(ROOT, "public", "data", n), o) for n, o in files.items()]
    dests += [(os.path.join(DIST_DATA, n), o) for n, o in files.items()]
    failed = []
    for path, obj in dests:
        try:
            atomic_json(path, obj, separators=(",", ":"))
            print(f"wrote: {path}")
        except OSError as e:
            print(f"WRITE BLOCKED: {path}: {e}")
            failed.append(path)
    if failed:
        print(f"{len(failed)}/{len(dests)} workspace writes blocked "
              f"(EPERM wave) — /tmp copies in {TMPDIR} are ready for "
              f"manual transfer.")
        return 1
    print("OK — reduced dataset written to public/data + dist/data.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
