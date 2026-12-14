/** Place hierarchy + display metadata for the search list (places v3,
 *  2026-12-13). Pure module: no Dexie, no fetch — App.tsx passes in the
 *  places array and whatever route km it already has.
 *
 *  Hierarchy, Maps-style: area/landmark -> parent city -> district.
 *  Places v3 rows carry `parent` (parent city id) from the build script;
 *  older seed suburbs/neighbourhoods do not, so their parent is inferred
 *  here as the nearest city/town within PARENT_RADIUS_KM in the same
 *  district (never invented across districts). */
import { haversineKm } from "./calc";
import { placeGroup, placeTypeLabel, secondaryLine, type PlaceGroup } from "./search";

export interface HierPlace {
  id: string;
  name: string;
  category?: string;
  type?: string;
  district?: string | null;
  lat?: number;
  lon?: number;
  parentId?: string | null;
  kind?: string | null;
}

const AREA_TYPES = new Set(["suburb", "neighbourhood", "quarter", "airport", "landmark"]);
export const PARENT_RADIUS_KM = 25;

function cat(p: HierPlace): string {
  return (p.category ?? p.type ?? "").toLowerCase();
}

/** Parent-city map for every area/landmark: explicit `parentId` first,
 *  else nearest city (then town) within 25 km, same district when both
 *  carry one. Cached per places array. */
const parentCache = new WeakMap<object, Map<string, string>>();

export function parentMap<T extends HierPlace>(places: T[]): Map<string, string> {
  const hit = parentCache.get(places);
  if (hit) return hit;
  const byId = new Map(places.map((p) => [p.id, p]));
  const cities = places.filter((p) => (cat(p) === "city" || cat(p) === "town") && p.lat && p.lon);
  const out = new Map<string, string>();
  for (const p of places) {
    if (!AREA_TYPES.has(cat(p))) continue;
    if (p.parentId && byId.has(p.parentId)) { out.set(p.id, p.parentId); continue; }
    if (!p.lat || !p.lon) continue;
    let best: { id: string; d: number; rank: number } | null = null;
    for (const c of cities) {
      if (p.district && c.district && p.district !== c.district) continue;
      const d = haversineKm(p.lat, p.lon, c.lat!, c.lon!);
      if (d > PARENT_RADIUS_KM) continue;
      const rank = cat(c) === "city" ? 0 : 1;
      // A city beats a nearer town unless the town is much nearer
      // (Mian Mir Cantonment must not swallow Gulberg; Lahore wins).
      const eff = d + rank * 8;
      if (!best || eff < best.d + best.rank * 8) best = { id: c.id, d, rank };
    }
    if (best) out.set(p.id, best.id);
  }
  parentCache.set(places, out);
  return out;
}

export interface PlaceMeta {
  primary: string;
  /** "City", "Town", "Area", "Village", "Hospital", "Airport"... */
  typeLabel: string;
  group: PlaceGroup;
  parentId: string | null;
  parentName: string | null;
  district: string | null;
  /** Road km from the hub (seed km), or straight-line when no route. */
  km: number | null;
  /** True when km is straight-line or the route is unverified/approx. */
  kmApprox: boolean;
  /** Ready-made secondary line: "Area in Lahore · 207 km". */
  secondary: string;
}

/** Everything a result row needs. `route` = the hub->place seed route
 *  when known: km plus `approx` (routeConfidence(...) === "approx"). */
export function placeMeta<T extends HierPlace>(
  place: T,
  places: T[],
  route: { km: number; approx: boolean } | null,
  hub?: { lat: number; lon: number } | null,
): PlaceMeta {
  const parents = parentMap(places);
  const parentId = parents.get(place.id) ?? null;
  const parent = parentId ? places.find((p) => p.id === parentId) ?? null : null;
  let km: number | null = route ? route.km : null;
  let kmApprox = route ? route.approx : false;
  if (km === null && hub && place.lat && place.lon) {
    km = haversineKm(hub.lat, hub.lon, place.lat, place.lon);
    kmApprox = true;
  }
  const typeLabel = placeTypeLabel(place);
  const district = place.district ?? null;
  return {
    primary: place.name,
    typeLabel,
    group: placeGroup(cat(place)),
    parentId,
    parentName: parent?.name ?? null,
    district,
    km,
    kmApprox,
    secondary: secondaryLine({ typeLabel, parentName: parent?.name ?? null, district, km, kmApprox }),
  };
}
