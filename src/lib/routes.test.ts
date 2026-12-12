import { describe, expect, it } from "vitest";

/** Routes seed shards (GitHub web upload refuses files over 25 MB, so the
 *  seed ships as part1 + part2). The merged shards must equal the single
 *  source file exactly — same routes, same content.
 *  Reduced dataset (owner order 2026-11-11): 176 places, 175
 *  Chichawatni-origin routes — far places removed, full set in git
 *  history (bc1ed7a/c6767e6). Expanded 2026-11-25 (owner order: add
 *  missing nearby, do NOT shorten): 206 places, 205 routes (+30
 *  villages within 35 km, OSRM-verified). Expanded 2026-12-06 (owner
 *  order: Punjab cities all, nearby villages all): 22,496 places,
 *  24,688 routes. The expansion regenerated the 10 Google-Maps hub
 *  routes with OSRM values and nulled their tolls — restored
 *  2026-12-06 (scripts/restore_hub_routes_2026-12-06.py): the old 205
 *  records overlay the new seed by id, so Lahore stays 241 km /
 *  Rs 470 toll (owner-verified). */
describe("routes seed shards", () => {
  it("part1 + part2 merge to the full routes-seed.json", async () => {
    const [orig, p1, p2] = await Promise.all([
      import("../../public/data/routes-seed.json").then((m) => m.default as any[]),
      import("../../public/data/routes-seed-part1.json").then((m) => m.default as any[]),
      import("../../public/data/routes-seed-part2.json").then((m) => m.default as any[]),
    ]);
    expect(p1.length).toBe(11777);
    expect(p2.length).toBe(11777);
    const merged = [...p1, ...p2];
    expect(merged.length).toBe(orig.length);
    const byId = new Map<string, any>(merged.map((r) => [r.id, r]));
    expect(byId.size).toBe(23554);
    for (const r of orig) {
      expect(byId.get(r.id)).toEqual(r);
    }
    // v1's 202 routes: 122 survived in the 2026-11-11 reduced set; the
    // 2026-12-06 expansion restored v1 routes from the full set, so 197
    // carry a v1 fetch date now (187 x 2026-11-09 + 10 x 2026-11-11
    // Google Maps hub routes, restored by
    // scripts/restore_hub_routes_2026-12-06.py). The 10 hub routes were
    // re-set to Google Maps distances on 2026-11-11 (commit bc1ed7a,
    // owner's order) and carry fetched_at 2026-11-11 with source
    // "Google Maps".
    const v1 = merged.filter((r) => String(r.fetched_at ?? "").startsWith("2026-11-09")
      || (String(r.fetched_at ?? "").startsWith("2026-11-11") && r.source === "Google Maps"));
    expect(v1.length).toBe(138); // audit 2026-12-12 duplicate merge absorbed 59 v1 duplicate records
    // Spot check: the route the E2E suite quotes — Google Maps km now.
    const lahore = byId.get("chichawatni--lahore");
    expect(lahore.km).toBe(241);
    expect(lahore.source).toBe("Google Maps");
    expect(lahore.tolls.plazas.length).toBe(5);
    // 4 plazas estimated Rs 100 + 1 Lahore Ring Road entry Rs 70 (owner
    // rule 2026-11-11; LRR is Rs 70 per ENTRY, charged once per route).
    const lrr = lahore.tolls.plazas.filter((p: any) => (p.name ?? "").includes("Lahore Ring Road"));
    expect(lrr.length).toBe(1);
    expect(lrr[0].fareOut).toBe(70);
    expect(lrr[0].fareBack).toBe(70);
    expect(lrr[0].estimated).toBe(true);
    for (const p of lahore.tolls.plazas.filter((p: any) => !(p.name ?? "").includes("Lahore Ring Road"))) {
      expect(p.fareOut).toBe(100);
      expect(p.fareBack).toBe(100);
      expect(p.verified).toBe(false);
      expect(p.estimated).toBe(true);
    }
    expect(lahore.tolls.totalOut).toBe(470);
    expect(lahore.tolls.totalBack).toBe(470);
    // 21 MB monolith + two shards: Vite's JSON import transform needs
    // more than the 5 s default on this throttled VM.
  }, 60000);

  it("Lahore Ring Road entry is charged at most once per route (Rs 70)", async () => {
    const orig = await import("../../public/data/routes-seed.json").then((m) => m.default as any[]);
    let lrrRoutes = 0;
    for (const r of orig) {
      const lrr = (r.tolls?.plazas ?? []).filter((p: any) => (p.name ?? "").includes("Lahore Ring Road"));
      if (lrr.length === 0) continue;
      lrrRoutes++;
      const sub = lrr.reduce((s: number, p: any) => s + (p.fareOut ?? 0), 0);
      expect(sub).toBe(70);
    }
    expect(lrrRoutes).toBeGreaterThan(0);
  });
});
