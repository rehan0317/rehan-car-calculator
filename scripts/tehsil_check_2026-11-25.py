#!/usr/bin/env python3
"""Verify Overpass candidates via Nominatim search: confirm the same place
(coords within 3 km + same osm id where possible) and extract tehsil/district
from the Urdu display_name. Writes /tmp/cands-verified.json.
Usage: python3 scripts/tehsil_check_2026-11-25.py
"""
import json
import math
import subprocess
import time
from urllib.parse import quote

UA = "CarAppBuild/1.0 (offline rent-a-car calculator, Chichawatni; low-volume build script)"
IN = "/tmp/cands-35km.json"
OUT = "/tmp/cands-verified.json"

TEHSIL = {
    "چیچہ وطنی": "Chichawatni", "ساہیوال": "Sahiwal", "کمالیہ": "Kamalia",
    "میاں چنوں": "Mian Channu", "پیر محل": "Pirmahal", "عارف والہ": "Arifwala",
    "دیپالپور": "Depalpur", "ٹوبہ ٹیک سنگھ": "Toba Tek Singh",
    "تاندلیانوالہ": "Tandlianwala", "جڑانوالہ": "Jaranwala",
    "فیصل آباد": "Faisalabad", "کبیروالہ": "Kabirwala", "خانیوال": "Khanewal",
    "اوکاڑہ": "Okara", "پاکپتن": "Pakpattan", "وہاڑی": "Vehari",
    "بورے والا": "Burewala", "رینالہ خورد": "Renala Khurd",
    "حویلی لکھا": "Haveli Lakha", "بنگلہ گوگیرہ": "Bangla Gogera",
}
DISTRICT = {
    "ساہیوال": "Sahiwal", "ٹوبہ ٹیک سنگھ": "Toba Tek Singh",
    "خانیوال": "Khanewal", "فیصل آباد": "Faisalabad", "اوکاڑہ": "Okara",
    "پاکپتن": "Pakpattan", "وہاڑی": "Vehari", "ملتان": "Multan",
    "جھنگ": "Jhang", "لاہور": "Lahore", "قصور": "Kasur",
}


def hav(lat1, lon1, lat2, lon2):
    R = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi, dlmb = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlmb / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def parse_admin(display):
    """display_name is comma-separated, Urdu: 'Name, تحصیل X, ضلع Y, ...'."""
    tehsil = district = None
    for part in (display or "").split(","):
        part = part.strip()
        if part.startswith("تحصیل "):
            tehsil = TEHSIL.get(part[len("تحصیل "):].strip(), "?" + part)
        elif part.startswith("ضلع "):
            district = DISTRICT.get(part[len("ضلع "):].strip(), "?" + part)
    return tehsil, district


def nominatim(q):
    url = ("https://nominatim.openstreetmap.org/search?q=" + quote(q) +
           "&format=json&addressdetails=1&limit=3")
    r = subprocess.run(["curl", "-s", "-m", "30", "-A", UA, url],
                       capture_output=True, text=True, timeout=40)
    if r.returncode != 0:
        raise RuntimeError(f"curl exit {r.returncode}: {r.stderr[:200]}")
    return json.loads(r.stdout)


def main():
    cands = json.load(open(IN, encoding="utf-8"))
    out = []
    for c in cands:
        rec = dict(c)
        try:
            hits = nominatim(c["name"] + ", Punjab, Pakistan")
        except Exception as e:
            rec.update(matched=False, reason=f"nominatim error: {e}")
            out.append(rec)
            print(f"SKIP {c['name']}: nominatim error {e}", flush=True)
            continue
        best = None
        for h in hits:
            d = hav(c["lat"], c["lon"], float(h["lat"]), float(h["lon"]))
            if d <= 3.0:
                best = (h, d)
                break
        if best is None:
            rec.update(matched=False, reason="no Nominatim hit within 3km")
            out.append(rec)
            print(f"SKIP {c['name']}: no Nominatim hit within 3km", flush=True)
            time.sleep(1.2)
            continue
        h, d = best
        tehsil, district = parse_admin(h.get("display_name"))
        rec.update(matched=True, match_km=round(d, 2),
                   nominatim_osm_id=h.get("osm_id"),
                   nominatim_osm_type=h.get("osm_type"),
                   nominatim_lat=float(h["lat"]), nominatim_lon=float(h["lon"]),
                   tehsil=tehsil, district=district,
                   display_name=h.get("display_name"))
        out.append(rec)
        print(f"OK {c['name']}: tehsil={tehsil} district={district} "
              f"match={d:.2f}km osm={h.get('osm_type')}:{h.get('osm_id')} vs cand {c['otype']}:{c['oid']}",
              flush=True)
        time.sleep(1.2)
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"wrote {OUT}: {sum(1 for r in out if r.get('matched'))}/{len(out)} matched")


if __name__ == "__main__":
    main()
