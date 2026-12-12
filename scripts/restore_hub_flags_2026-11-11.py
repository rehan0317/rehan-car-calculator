#!/usr/bin/env python3
"""Restore the Valhalla cross-check fields bc1ed7a wiped (2026-11-11).

bc1ed7a set 10 hub km to Google Maps values (intended) but ALSO nulled
verified_km / verified_source / deviation_pct / flag on all 10 — wiping 7
"VERIFY WITH ODOMETER" flags (Islamabad, Multan, Rawalpindi, Sargodha,
Arifwala, Jhang, Sheikhupura) and the cross-check data on Lahore +
Faisalabad. The E2E flag test (Sargodha) caught it.

Fix: restore verified_km + verified_source from the pre-bc1ed7a seed,
recompute deviation_pct against the CURRENT Google Maps km, and restore
the flag text naming Google Maps (not OSRM) as the stored source.
Lahore Airport keeps bc1ed7a's new motorway/N-5 note flag (its Valhalla
deviation vs Google Maps is only 1.23% — no Valhalla flag needed).
Lahore (-1.85%) and Faisalabad (0.04%) stay unflagged.
Arifwala keeps its flag: the stored km changed source (OSRM 57.62 ->
Google Maps 62.6) and Valhalla says 66.61 — the km is still unverified
by odometer, which is what the flag means. The flag text states the
recomputed 6.41% honestly; the owner can drop it if he odometer-checks it.

Then rebuild the shards from the seed (sorted-id halves, compact JSON)
so merged shards == seed exactly. Idempotent.
"""
import json
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEED = os.path.join(ROOT, "public", "data", "routes-seed.json")
SHARD1 = os.path.join(ROOT, "public", "data", "routes-seed-part1.json")
SHARD2 = os.path.join(ROOT, "public", "data", "routes-seed-part2.json")

HUBS = [
    "chichawatni--lahore",
    "chichawatni--lahore-airport",
    "chichawatni--islamabad",
    "chichawatni--multan",
    "chichawatni--faisalabad",
    "chichawatni--rawalpindi",
    "chichawatni--sargodha",
    "chichawatni--arifwala",
    "chichawatni--jhang",
    "chichawatni--sheikhupura",
]
# Routes whose Valhalla flag bc1ed7a wiped and must come back.
RESTORE_FLAG = {
    "chichawatni--islamabad",
    "chichawatni--multan",
    "chichawatni--rawalpindi",
    "chichawatni--sargodha",
    "chichawatni--arifwala",
    "chichawatni--jhang",
    "chichawatni--sheikhupura",
}


def main():
    old_raw = subprocess.run(
        ["git", "show", "bc1ed7a^:public/data/routes-seed.json"],
        capture_output=True, text=True, cwd=ROOT, check=True,
    ).stdout
    old = {r["id"]: r for r in json.loads(old_raw)}
    with open(SEED, encoding="utf-8") as f:
        seed = json.load(f)
    by_id = {r["id"]: r for r in seed}

    for rid in HUBS:
        o = old[rid]
        n = by_id[rid]
        vkm = o["verified_km"]
        assert vkm is not None, rid
        n["verified_km"] = vkm
        n["verified_source"] = o["verified_source"]
        dev = round((vkm - n["km"]) / n["km"] * 100, 2)
        n["deviation_pct"] = dev
        if rid in RESTORE_FLAG:
            n["flag"] = (
                "VERIFY WITH ODOMETER: second source (Valhalla) says "
                f"{vkm} km, {dev}% different from Google Maps {n['km']} km"
            )
        print(f"{rid}: km {n['km']} verified_km {vkm} dev {dev}% flag={'YES' if n.get('flag') else 'no'}")

    with open(SEED, "w", encoding="utf-8") as f:
        json.dump(seed, f, ensure_ascii=False, separators=(",", ":"))
    # Rebuild shards: sorted-id halves, compact JSON (same split as 500203d).
    ordered = sorted(seed, key=lambda r: r["id"])
    half = len(ordered) // 2
    part1, part2 = ordered[:half], ordered[half:]
    with open(SHARD1, "w", encoding="utf-8") as f:
        json.dump(part1, f, ensure_ascii=False, separators=(",", ":"))
    with open(SHARD2, "w", encoding="utf-8") as f:
        json.dump(part2, f, ensure_ascii=False, separators=(",", ":"))
    print("shards:", len(part1), "+", len(part2))
    # Verify: merged shards == seed, and flags present.
    with open(SHARD1, encoding="utf-8") as f:
        check1 = json.load(f)
    with open(SHARD2, encoding="utf-8") as f:
        check2 = json.load(f)
    merged = sorted(check1 + check2, key=lambda r: r["id"])
    assert merged == sorted(seed, key=lambda r: r["id"]), "shards != seed"
    flagged = [r for r in seed if r.get("flag")]
    print("flagged routes in seed:", len(flagged))
    assert any(r["id"] == "chichawatni--sargodha" and "339.28 km" in (r["flag"] or "")
               for r in seed), "Sargodha flag missing 339.28 km"
    print("OK — flags restored, shards == seed.")


if __name__ == "__main__":
    main()
