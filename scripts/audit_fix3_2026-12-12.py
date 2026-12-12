#!/usr/bin/env python3
"""Audit fix part 3 (2026-12-12): merge spelled/digit Chak twins
(same digit-alias, <0.5 km), drop wrong-number Chak aliases
(GeoNames alternates like '112 R' on Chak 105/7R)."""
import json, math, os, re, tempfile, unicodedata
from collections import defaultdict

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(BASE, "public", "data")
places = json.load(open(os.path.join(DATA, "places.json")))
routes = json.load(open(os.path.join(DATA, "routes-seed.json")))
report = {}

def hav(a, b):
    R = 6371
    p1, p2 = math.radians(a["lat"]), math.radians(b["lat"])
    dp = math.radians(b["lat"] - a["lat"]); dl = math.radians(b["lon"] - a["lon"])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))
def norm(s):
    if not s: return ""
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)
def is_latin(s): return bool(re.search(r"[A-Za-z]", s or ""))
RANK = {"city": 0, "town": 1, "village": 2, "suburb": 3, "neighbourhood": 4, "hamlet": 5, "airport": 6}
ONES = {"one":1,"two":2,"three":3,"four":4,"five":5,"six":6,"seven":7,"eight":8,"nine":9,
        "ten":10,"eleven":11,"twelve":12,"thirteen":13,"fourteen":14,"fifteen":15,
        "sixteen":16,"seventeen":17,"eighteen":18,"nineteen":19}
TENS = {"twenty":20,"thirty":30,"forty":40,"fifty":50,"sixty":60,"seventy":70,"eighty":80,"ninety":90}
def parse_one_number(words):
    if not words: return None, 0
    if words[0] in ONES and ONES[words[0]] < 10 and len(words) > 1 and words[1] == "hundred":
        val, i = ONES[words[0]] * 100, 2
        if i < len(words) and words[i] in TENS:
            val += TENS[words[i]]; i += 1
            if i < len(words) and words[i] in ONES and ONES[words[i]] < 10:
                val += ONES[words[i]]; i += 1
        elif i < len(words) and words[i] in ONES:
            val += ONES[words[i]]; i += 1
        return val, i
    if words[0] in TENS:
        val, i = TENS[words[0]], 1
        if i < len(words) and words[i] in ONES and ONES[words[i]] < 10:
            val += ONES[words[i]]; i += 1
        return val, i
    if words[0] in ONES: return ONES[words[0]], 1
    return None, 0

def own_numbers(p):
    nums = set(int(n) for n in re.findall(r"\d+", p["name"]))
    m = re.match(r"^chak\s+(.+)$", p["name"].lower())
    if m:
        rest = m.group(1).replace("-", " ").split()
        n1, u1 = parse_one_number(rest)
        if n1 is not None:
            nums.add(n1)
            n2, _ = parse_one_number(rest[u1:])
            if n2 is not None: nums.add(n2)
    return nums

# drop wrong-number digit aliases
dropped_aliases = 0
for p in places:
    own = own_numbers(p)
    if not own: continue
    kept = []
    for a in (p.get("aliases") or []):
        nums = [int(n) for n in re.findall(r"\d+", a)]
        if nums and re.match(r"^(chak\s*)?\d", a.lower()) and nums[0] not in own:
            dropped_aliases += 1
            continue
        kept.append(a)
    p["aliases"] = kept
report["wrong_number_aliases_dropped"] = dropped_aliases

# R6 merge twins: shared digit-alias norm + <0.5 km
byid = {p["id"]: p for p in places}
parent = {p["id"]: p["id"] for p in places}
def find(x):
    while parent[x] != x:
        parent[x] = parent[parent[x]]; x = parent[x]
    return x
def union(a, b):
    ra, rb = find(a), find(b)
    if ra != rb: parent[rb] = ra
CELL = 0.02
grid = defaultdict(list)
for p in places: grid[(math.floor(p["lat"] / CELL), math.floor(p["lon"] / CELL))].append(p)
pairs = set()
for (gx, gy), grp in grid.items():
    cand = []
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            cand += grid.get((gx + dx, gy + dy), [])
    for a in grp:
        for b in cand:
            if a["id"] < b["id"]: pairs.add((a["id"], b["id"]))
def digit_keys(p):
    keys = set()
    for cand in [p["name"]] + (p.get("aliases") or []):
        n = norm(cand)
        if re.search(r"\d", n):
            keys.add(n)
            keys.add(re.sub(r"^chak(no)?", "", n))
    return keys
merged_pairs = 0
for aid, bid in pairs:
    a, b = byid[aid], byid[bid]
    if hav(a, b) >= 0.5: continue
    if digit_keys(a) & digit_keys(b):
        union(aid, bid); merged_pairs += 1
report["r6_pairs"] = merged_pairs

hub_ids = {x["from"] for x in routes}
def keep_score(p):
    return (RANK.get(p.get("type"), 7), 0 if is_latin(p["name"]) else 1,
            0 if p["id"] in hub_ids else 1,
            1 if re.search(r"-\d+$", p["id"]) else 0,
            0 if p.get("source") != "GeoNames" else 1,
            -len(p.get("aliases") or []))
clusters = defaultdict(list)
for p in places: clusters[find(p["id"])].append(p["id"])
remap, out_places = {}, []
for root, ids in clusters.items():
    if len(ids) == 1:
        out_places.append(byid[ids[0]]); continue
    keep_id = sorted(ids, key=lambda i: keep_score(byid[i]))[0]
    keep = dict(byid[keep_id])
    aliases, seen = [], set()
    for i in ids:
        for cand in [byid[i]["name"]] + (byid[i].get("aliases") or []):
            if cand == keep["name"] or not is_latin(cand): continue
            n = norm(cand)
            if not n or n in seen: continue
            seen.add(n); aliases.append(cand)
    keep["aliases"] = aliases[:24]
    if not keep.get("name_ur"):
        for i in ids:
            if byid[i].get("name_ur"): keep["name_ur"] = byid[i]["name_ur"]; break
    out_places.append(keep)
    for i in ids:
        if i != keep_id: remap[i] = keep_id
places = out_places
report["r6_absorbed"] = len(remap)
report["r6_examples"] = list(remap.items())[:10]

new_routes, seen_route = [], set()
for x in routes:
    f, t = remap.get(x["from"], x["from"]), remap.get(x["to"], x["to"])
    if f == t: continue
    nid = f"{f}--{t}"
    if nid in seen_route: continue
    seen_route.add(nid)
    y = dict(x); y["id"], y["from"], y["to"] = nid, f, t
    new_routes.append(y)
routes = new_routes
report["after"] = {"places": len(places), "routes": len(routes)}

routes_sorted = sorted(routes, key=lambda x: x["id"])
half = (len(routes_sorted) + 1) // 2
for fname, obj in {"places.json": places, "routes-seed.json": routes_sorted,
                   "routes-seed-part1.json": routes_sorted[:half],
                   "routes-seed-part2.json": routes_sorted[half:]}.items():
    path = os.path.join(DATA, fname)
    fd, tmp = tempfile.mkstemp(dir=DATA, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)
print(json.dumps(report, ensure_ascii=False, indent=1))
