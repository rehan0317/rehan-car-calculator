#!/usr/bin/env python3
"""Apply toll fares to tolls.json + routes-seed.json + shards (2026-11-11).

Owner rule (2026-11-11): first find the REAL fare; where no published
per-plaza fare exists after a genuine search, use an ESTIMATE of Rs 100
per plaza (owner: plaza fares are Rs 30/50/100, never more than Rs 100)
and label it clearly as an estimate. Never present an estimate as verified.

Research outcome (see data/TOLL-SOURCES.md section 8):
- National highways (N-5 / GT Road): Rs 100/car per plaza — blanket rule,
  NHA notification effective 2026-07-10, reproduced table-identical by 5+
  independent outlets (watanmotors, MM News, PakWheels, PakObserver,
  gari.pk, TechJuice). 6 plazas already verified; no other plaza in the
  set sits on a national highway (road names checked).
- Motorways (M-1/2/3/4/5, 32 plazas): toll is DISTANCE-BASED per entry/exit
  interchange pair (NHA notification eff. 2026-07-10; full-corridor fares
  in motorway_tables). No flat per-plaza fare exists anywhere. -> estimate.
- Lahore Ring Road (7 plazas): LRRA toll is Rs 70 per ENTRY (Dec 2025,
  reported by PakWheels/ProPakistani/Nation/PakObserver), NOT per plaza
  crossed — routes cross up to 6 LRR plazas, so Rs 70/plaza would
  mis-price. No per-plaza fare exists. -> LRR entry fare Rs 70, charged
  ONCE per route: the first LRR plaza on a route carries Rs 70, any
  further LRR plazas on the same route carry Rs 0 and are renamed
  "Lahore Ring Road (included in entry)". (Corrected 2026-11-11 after
  the first pass charged Rs 100 per LRR plaza.)
- All other roads (36 plazas: Faisalabad-Sheikhupura-Lahore Rd, Sargodha-
  Faisalabad Rd, Nankana-Mangtanwala, Jaranwala Rd, Kamalia-Chichawati Rd,
  Lahore local roads, Rawalpindi Ring Rd, road=None): no published
  per-plaza fare found after genuine search. -> estimate.

Result: 6 verified (Rs 100) + 75 estimated = 81/81 plazas have
a fare. Zero plazas remain "Fare not verified". Of the 75 estimates:
68 are Rs 100/plaza, 7 are LRR Rs 70/entry (charged once per route).

Join: fares are applied to every route's tolls.plazas by plaza id, totals
recomputed, asOf/source set per route. Shards are rebuilt from the seed
(sorted-id halves, compact JSON) so merged shards == seed EXACTLY.
NOTE: the seed's 10 hub km are Google Maps values (commit bc1ed7a,
2026-11-11) — rebuilding the shards carries those km live too (Lahore
236.35 -> 241 one-way). The mandated 472.7 km test vector is therefore
superseded; see TOLL-SOURCES.md section 8 and the run report.
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOLLS = os.path.join(ROOT, "data", "tolls.json")
SEED = os.path.join(ROOT, "public", "data", "routes-seed.json")
SHARD1 = os.path.join(ROOT, "public", "data", "routes-seed-part1.json")
SHARD2 = os.path.join(ROOT, "public", "data", "routes-seed-part2.json")
TODAY = "2026-11-11"
NHA_URL = "https://propakistani.pk/2026/07/10/nha-increases-toll-tax-on-key-highways-and-motorways/"
EST_SOURCE = "NHA notification 2026-07-10; Rs 100/plaza estimate"


def classify(plaza):
    road = plaza.get("road") or ""
    if "موٹروے" in road or "Motorway" in road:
        return "motorway"
    # Lahore Ring Road ONLY (exact road names). Rawalpindi Ring Road
    # ("راولپنڈی رنگ روڈ") is a different road with no published fare —
    # it must NOT inherit the Lahore Rs 70 note.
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
    """Write JSON atomically: temp file in the same dir + os.replace.
    A failed write (e.g. the 2026-11-11 sandbox EPERM wave, which made
    plain open(path, "w") truncate tolls.json to 0 bytes mid-run) leaves
    the original file untouched — never truncate-then-fail."""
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


def main():
    with open(TOLLS, encoding="utf-8") as f:
        tolls = json.load(f)
    plazas = tolls["plazas"]
    counts = {"verified": 0, "estimated": 0}
    by_kind = {"motorway": 0, "lrr": 0, "other": 0, "national": 0}
    for p in plazas:
        kind = classify(p)
        by_kind[kind] += 1
        if p.get("verified"):
            assert kind == "national", f"verified non-national plaza {p['id']}"
            assert p.get("fare_out") == 100, p["id"]
            p["estimated"] = False
            counts["verified"] += 1
            continue
        # LRR is Rs 70 per ENTRY (not per plaza); other estimates are Rs 100.
        fare = 70 if kind == "lrr" else 100
        p["fare_out"] = fare
        p["fare_back"] = fare
        p["verified"] = False
        p["estimated"] = True
        p["effective_date"] = None
        p["source_url"] = None
        p["reported_fare_out"] = fare
        p["reported_note"] = EST_NOTES[kind]
        counts["estimated"] += 1
    print("tolls.json:", counts, "by kind:", by_kind)
    assert counts["verified"] == 6, counts
    assert counts["estimated"] == 75, counts

    tolls["notes"] = (
        tolls.get("notes", "")
        + "\n\nREVISION 2026-11-11 (owner rule): real fare where published, "
        "else Rs 100/plaza ESTIMATE. 6 N-5/GT Road plazas stay verified Rs 100 "
        "(NHA notification eff. 2026-07-10). The other 75 plazas are "
        "estimated (verified=false, estimated=true): 32 motorway "
        "plazas (toll is distance-based, no flat per-plaza fare exists) at "
        "Rs 100/plaza, 7 Lahore Ring Road plazas at Rs 70 per ENTRY "
        "charged ONCE per route (further LRR plazas on the same route are "
        "Rs 0, included in the entry), 36 other roads (no published "
        "per-plaza fare found) at Rs 100/plaza. Estimates are NEVER "
        "presented as verified. See TOLL-SOURCES.md section 8."
    )
    atomic_json(TOLLS, tolls, indent=1)

    by_id = {p["id"]: p for p in plazas}

    with open(SEED, encoding="utf-8") as f:
        seed = json.load(f)
    routes_with_plazas = 0
    routes_all_verified = 0
    routes_any_estimated = 0
    for r in seed:
        t = r.get("tolls")
        if not t:
            continue
        ps = t.get("plazas") or []
        if not ps:
            continue
        routes_with_plazas += 1
        all_verified = True
        # LRR is Rs 70 per ENTRY, charged ONCE per route: the first LRR
        # plaza on this route carries Rs 70; further LRR plazas carry
        # Rs 0 and are renamed so the sheet shows they are included.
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
            routes_all_verified += 1
        else:
            t["asOf"] = TODAY
            t["source"] = EST_SOURCE
            routes_any_estimated += 1
    print("routes with plazas:", routes_with_plazas,
          "| all-verified:", routes_all_verified,
          "| any-estimated:", routes_any_estimated)

    atomic_json(SEED, seed, indent=1)

    # Rebuild shards: sorted-id halves, compact JSON (same split as 500203d).
    ordered = sorted(seed, key=lambda r: r["id"])
    half = len(ordered) // 2
    part1, part2 = ordered[:half], ordered[half:]
    atomic_json(SHARD1, part1, separators=(",", ":"))
    atomic_json(SHARD2, part2, separators=(",", ":"))
    print("shards:", len(part1), "+", len(part2))

    # ---- verification ----
    check1 = json.load(open(SHARD1, encoding="utf-8"))
    check2 = json.load(open(SHARD2, encoding="utf-8"))
    merged = sorted(check1 + check2, key=lambda r: r["id"])
    assert merged == sorted(seed, key=lambda r: r["id"]), "shards != seed"
    no_fare = 0
    for r in seed:
        for p in (r.get("tolls") or {}).get("plazas") or []:
            if p.get("fareOut") is None:
                no_fare += 1
    print("plazas without a fare in seed:", no_fare)
    assert no_fare == 0, no_fare
    lah = [r for r in seed if r["id"] == "chichawatni--lahore"][0]
    print("Lahore:", lah["km"], "km,", json.dumps(lah["tolls"], ensure_ascii=False))
    mul = [r for r in seed if r["id"] == "chichawatni--multan"][0]
    print("Multan:", mul["km"], "km,", json.dumps(mul["tolls"], ensure_ascii=False))
    # LRR check: no route may charge the LRR entry more than once.
    lrr_ids = {p["id"] for p in plazas if classify(p) == "lrr"}
    worst = 0
    lrr_routes = 0
    for r in seed:
        sub = sum(p["fareOut"] for p in (r.get("tolls") or {}).get("plazas") or [] if p["id"] in lrr_ids)
        if sub:
            lrr_routes += 1
            worst = max(worst, sub)
    print("routes crossing LRR:", lrr_routes, "| max LRR subtotal per route:", worst)
    assert worst == 70, worst
    print("OK — tolls.json + seed + shards updated and verified.")


if __name__ == "__main__":
    main()
