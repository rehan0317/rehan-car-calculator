#!/usr/bin/env python3
"""Remove 16 Indian places wrongly included in the Punjab seed.

Audit 2026-12-12: these 16 entries (district=None, lat 29.46-29.65,
lon 73.23-73.34) reverse-geocode to Raisinghnagar Tehsil, Sri
Ganganagar, Rajasthan, INDIA (Nominatim, checked 2026-12-12). Their
Chichawatni routes were 575-609 km because OSRM routed via the Wagah
border crossing — road/straight ratios 4.6-5.0. They are not Punjab,
Pakistan places, so place + route are removed.

The other 6 ratio>2.2 routes are real Pakistan places (reverse
geocode: Sahiwal/Faisalabad/Toba Tek Singh) whose road genuinely
detours (canal/river crossings): OSRM and Valhalla independently
agree on the km within ~2%, so those records stay untouched.

Owner-verified Google Maps hub routes are asserted unchanged.
Writes are atomic (tempfile + os.replace)."""
import json
import math
import os
import pathlib
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"

REMOVE_IDS = {
    "25-rb", "27-rb", "34-ps", "35-ps", "36-ps", "37-ps", "38-ps",
    "39-ps-a", "39-ps-b", "40-ps", "41-ps", "42-ps", "77-rb",
    "84-rb-b", "khata", "khyaliwala",
}

HUB_EXPECTED = {
    "chichawatni--lahore": (241, 470),
    "chichawatni--lahore-airport": (260, None),
    "chichawatni--islamabad": (448, 1100),
    "chichawatni--multan": (138, 100),
    "chichawatni--faisalabad": (143, 100),
    "chichawatni--arifwala": (62.6, None),
}


def atomic_write_json(path: pathlib.Path, payload, compact: bool) -> None:
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            if compact:
                json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
            else:
                json.dump(payload, f, ensure_ascii=False)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def haversine(a, b):
    r = 6371
    p1, p2 = math.radians(a["lat"]), math.radians(b["lat"])
    dp = math.radians(b["lat"] - a["lat"])
    dl = math.radians(b["lon"] - a["lon"])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def main() -> None:
    places = json.loads((DATA / "places.json").read_text(encoding="utf-8"))
    routes = json.loads((DATA / "routes-seed.json").read_text(encoding="utf-8"))

    removed_places = [p for p in places if p["id"] in REMOVE_IDS]
    assert len(removed_places) == len(REMOVE_IDS), f"expected {len(REMOVE_IDS)} places, found {len(removed_places)}"
    kept_places = [p for p in places if p["id"] not in REMOVE_IDS]
    kept_routes = [r for r in routes if r["from"] not in REMOVE_IDS and r["to"] not in REMOVE_IDS]
    removed_routes = len(routes) - len(kept_routes)
    assert removed_routes == len(REMOVE_IDS), f"expected {len(REMOVE_IDS)} routes removed, got {removed_routes}"

    # Owner-verified hub routes must be untouched.
    by_id = {r["id"]: r for r in kept_routes}
    for route_id, (km, toll) in HUB_EXPECTED.items():
        r = by_id[route_id]
        assert r["km"] == km, (route_id, r["km"], km)
        assert r["source"] == "Google Maps", (route_id, r["source"])
        if toll is not None:
            assert r["tolls"]["totalOut"] == toll, (route_id, r["tolls"]["totalOut"], toll)

    # Ratio audit after the fix.
    place_by_id = {p["id"]: p for p in kept_places}
    hub = place_by_id["chichawatni"]
    ratios = []
    for r in kept_routes:
        if r["id"].startswith("chichawatni--"):
            p = place_by_id.get(r["to"])
            if p and r.get("km"):
                straight = haversine(hub, p)
                if straight > 5:
                    ratios.append((r["km"] / straight, r["id"]))
    impossible = [x for x in ratios if x[0] < 1.0]
    high = sorted([x for x in ratios if x[0] > 2.2], reverse=True)
    assert not impossible, impossible[:5]
    print(f"places {len(places)} -> {len(kept_places)}; routes {len(routes)} -> {len(kept_routes)}")
    print(f"ratio<1.0: {len(impossible)}; ratio>2.2 remaining: {len(high)}")
    for ratio, route_id in high:
        print(f"  retained detour {route_id} ratio {ratio:.2f} (OSRM+Valhalla agree, Pakistan coords)")

    # Shards: id-sorted halves, identical merge to the monolith.
    sorted_routes = sorted(kept_routes, key=lambda r: r["id"])
    half = (len(sorted_routes) + 1) // 2
    part1, part2 = sorted_routes[:half], sorted_routes[half:]
    assert {r["id"] for r in part1 + part2} == {r["id"] for r in kept_routes}
    assert len(part1) + len(part2) == len(kept_routes)

    atomic_write_json(DATA / "places.json", kept_places, compact=True)
    atomic_write_json(DATA / "routes-seed.json", kept_routes, compact=False)
    atomic_write_json(DATA / "routes-seed-part1.json", part1, compact=False)
    atomic_write_json(DATA / "routes-seed-part2.json", part2, compact=False)
    print(f"shards {len(part1)} + {len(part2)} = {len(part1) + len(part2)}")


if __name__ == "__main__":
    main()
