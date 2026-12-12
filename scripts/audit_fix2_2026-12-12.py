#!/usr/bin/env python3
"""Audit fix part 2 (2026-12-12): correct Chak digit aliases (two-number
names like Chak 105/7R were misparsed), Urdu-name -> Latin-alias name
swap for readable picker rows, rename reused sahiwal-2 id."""
import json, os, re, tempfile, unicodedata

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(BASE, "public", "data")
places = json.load(open(os.path.join(DATA, "places.json")))
routes = json.load(open(os.path.join(DATA, "routes-seed.json")))
report = {}

def norm(s):
    if not s: return ""
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)
def is_latin(s): return bool(re.search(r"[A-Za-z]", s or ""))

# 1. sahiwal-2 id reuse -> sahiwal-sargodha
for p in places:
    if p["id"] == "sahiwal-2" and p.get("district") == "Sargodha":
        p["id"] = "sahiwal-sargodha"
        report["renamed"] = "sahiwal-2 -> sahiwal-sargodha"
for x in routes:
    if x["to"] == "sahiwal-2":
        x["to"] = "sahiwal-sargodha"; x["id"] = f"{x['from']}--sahiwal-sargodha"
    if x["from"] == "sahiwal-2":
        x["from"] = "sahiwal-sargodha"; x["id"] = f"sahiwal-sargodha--{x['to']}"

# 2. Chak digit aliases, correct parsing
ONES = {"one":1,"two":2,"three":3,"four":4,"five":5,"six":6,"seven":7,"eight":8,"nine":9,
        "ten":10,"eleven":11,"twelve":12,"thirteen":13,"fourteen":14,"fifteen":15,
        "sixteen":16,"seventeen":17,"eighteen":18,"nineteen":19}
TENS = {"twenty":20,"thirty":30,"forty":40,"fifty":50,"sixty":60,"seventy":70,"eighty":80,"ninety":90}
SUFFIX = {"eastern bar":"EB","western branch":"WB","gugera branch":"GB","jhang branch":"JB",
          "rakh branch":"RB","south branch":"SB","north branch":"NB","eastern bank":"EB",
          "western bank":"WB","left":"L","right":"R"}

def parse_one_number(words):
    """Parse ONE English number: [ones hundred] [tens] [ones] | tens [ones] | ones/teens.
    Stops before a second number (Chak 105/7R = 'one hundred five seven right')."""
    if not words: return None, 0
    i, val = 0, 0
    if words[0] in ONES and ONES[words[0]] < 10 and len(words) > 1 and words[1] == "hundred":
        val = ONES[words[0]] * 100; i = 2
        if i < len(words) and words[i] in TENS:
            val += TENS[words[i]]; i += 1
            if i < len(words) and words[i] in ONES and ONES[words[i]] < 10:
                val += ONES[words[i]]; i += 1
        elif i < len(words) and words[i] in ONES:
            val += ONES[words[i]]; i += 1
        return val, i
    if words[0] in TENS:
        val = TENS[words[0]]; i = 1
        if i < len(words) and words[i] in ONES and ONES[words[i]] < 10:
            val += ONES[words[i]]; i += 1
        return val, i
    if words[0] in ONES:
        return ONES[words[0]], 1
    return None, 0

fixed = 0
for p in places:
    m = re.match(r"^chak\s+(.+)$", p["name"].lower())
    if not m: continue
    rest = m.group(1).replace("-", " ").split()
    n1, u1 = parse_one_number(rest)
    if n1 is None: continue
    tail = rest[u1:]
    n2, u2 = parse_one_number(tail)
    suffix_words = tail[u2:] if n2 is not None else tail
    suffix = " ".join(suffix_words).strip()
    suffix_title = " ".join(w.capitalize() for w in suffix.split())
    mid = f" {n2}" if n2 is not None else ""
    cands = [f"Chak {n1}{mid}" + (f" {suffix_title}" if suffix_title else "")]
    abbr = SUFFIX.get(suffix)
    if abbr:
        cands.append(f"Chak {n1}{mid} {abbr}" if n2 is None else f"Chak {n1}/{n2}{abbr}")
        cands.append(f"{n1} {abbr}" if n2 is None else f"{n1}/{n2}{abbr}")
    elif n2 is not None:
        cands.append(f"Chak {n1}/{n2}")
        cands.append(f"{n1}/{n2}")
    # drop previously generated digit aliases, keep everything else
    kept = [a for a in (p.get("aliases") or [])
            if not re.match(r"^(chak \d|\d+ (EB|WB|GB|JB|RB|SB|NB|L|R)$|\d+/\d)", a.lower())]
    existing = {norm(x) for x in [p["name"]] + kept}
    added = [c for c in cands if norm(c) not in existing]
    new_aliases = kept + added
    if new_aliases != (p.get("aliases") or []):
        p["aliases"] = new_aliases
        fixed += 1
report["chak_alias_fixed_places"] = fixed

# 3. Urdu name -> Latin alias swap (readable rows; Urdu kept in name_ur)
swapped = 0
for p in places:
    if is_latin(p["name"]): continue
    latin_aliases = [a for a in (p.get("aliases") or []) if is_latin(a) and 3 <= len(a) <= 40]
    if not latin_aliases: continue
    # prefer the fullest name (Dera Ghazi Khan over DG Khan), Title-ish
    best = max(latin_aliases, key=lambda a: (len(a.split()), len(a)))
    if not p.get("name_ur"):
        p["name_ur"] = p["name"]
    p["aliases"] = [a for a in (p.get("aliases") or []) if a != best]
    p["name"] = best
    swapped += 1
report["name_swapped"] = swapped
report["urdu_only_remaining"] = sum(
    1 for p in places if not is_latin(p["name"]) and not any(is_latin(a) for a in (p.get("aliases") or [])))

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
