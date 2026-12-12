#!/usr/bin/env python3
"""Restore owner-verified hub routes (2026-12-06).

The routes expansion (22,512 places / 24,704 routes) was supposed to be
ADDITIVE, but it regenerated the 10 Google-Maps hub routes with OSRM values
and nulled their toll fares — e.g. Lahore 241 km -> 236.35 km, toll Rs 470
(4x100 + Lahore Ring Road entry 70) -> null. Those numbers are owner-verified
(Google Maps most accurate, owner order bc1ed7a) and the E2E suite quotes
them (482 km two-way, Rs 940 toll, Rs 21,666 bill at 43/km).

Fix: overlay the 205 old route records (git HEAD) onto the new seed by id,
full record replacement. Routes whose old destination id was deduped away
(74, renamed in the new seed) are NOT re-added — their canonical equivalents
already carry the same km (verified below); only ids present in the new seed
are overlaid. Shards are regenerated with the same rule the expansion used:
id-sorted monolith, first half -> part1, second half -> part2.

Writes are atomic (tempfile in same dir + os.replace). No commits.
"""
import json, os, re, sys, tempfile

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(BASE, "public", "data")
OLD = "/tmp/old-routes.json"  # git show HEAD:public/data/routes-seed.json

def norm(s):
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())

def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)

def atomic_write(path, obj):
    d = os.path.dirname(path)
    fd, tmp = tempfile.mkstemp(dir=d, prefix=".tmp-", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise

def main():
    old = load(OLD)
    new = load(os.path.join(DATA, "routes-seed.json"))
    newp = load(os.path.join(DATA, "places.json"))
    by_id = {r["id"]: i for i, r in enumerate(new)}
    overlaid = 0
    changed_km = 0
    for o in old:
        i = by_id.get(o["id"])
        if i is None:
            continue
        if new[i] != o:
            if new[i].get("km") != o.get("km"):
                changed_km += 1
            new[i] = o
            overlaid += 1
    print(f"old routes: {len(old)}; overlaid (differed): {overlaid}; of those km changed: {changed_km}")

    # Canonical-equivalent check for the 74 old routes whose id is gone:
    # find a new place with the same normalized name and a chi route to it
    # with km within 5% of the old km.
    new_by_name = {}
    for p in newp:
        new_by_name.setdefault(norm(p["name"]), []).append(p["id"])
        for a in (p.get("aliases") or []):
            new_by_name.setdefault(norm(a), []).append(p["id"])
    chi_km = {r["to"]: r["km"] for r in new if r["from"] == "chichawatni"}
    old_places = {p["id"]: p for p in load("/tmp/old-places.json")}
    gaps = []
    ok = 0
    for o in old:
        if o["id"] in by_id:
            continue
        dest = old_places.get(o["to"])
        cands = new_by_name.get(norm(dest["name"]) if dest else "", [])
        good = [c for c in cands if c in chi_km and abs(chi_km[c] - o["km"]) <= max(1.0, 0.05 * o["km"])]
        if good:
            ok += 1
        else:
            gaps.append((o["id"], dest["name"] if dest else "?", o["km"], cands[:3]))
    print(f"missing old routes with canonical equivalent: {ok}; gaps: {len(gaps)}")
    for g in gaps:
        print("  GAP:", g)

    # Regenerate shards: id-sorted, first half -> part1.
    srt = sorted(new, key=lambda r: r["id"])
    half = len(srt) // 2
    p1, p2 = srt[:half], srt[half:]
    atomic_write(os.path.join(DATA, "routes-seed.json"), new)
    atomic_write(os.path.join(DATA, "routes-seed-part1.json"), p1)
    atomic_write(os.path.join(DATA, "routes-seed-part2.json"), p2)
    # Verify: shards reassemble to monolith by id and content.
    merged = {r["id"]: r for r in p1 + p2}
    assert len(merged) == len(new) == len(p1) + len(p2), "shard count mismatch"
    for r in new:
        assert merged[r["id"]] == r, f"shard mismatch {r['id']}"
    print(f"wrote monolith {len(new)}, part1 {len(p1)}, part2 {len(p2)} — shards verified")
    lah = next(r for r in new if r["id"] == "chichawatni--lahore")
    print(f"Lahore restored: km={lah['km']} src={lah['source']} tollOut={lah['tolls']['totalOut']} plazas={len(lah['tolls']['plazas'])}")

if __name__ == "__main__":
    main()
