import { describe, expect, it } from "vitest";

/** Places v3 data guard (2026-12-13): the extra files only ADD. */
describe("places v3 extra data", () => {
  async function load() {
    const places = (await import("../../public/data/places.json")).default as any[];
    const extra = (await import("../../public/data/places-extra.json")).default as any[];
    const p1 = (await import("../../public/data/routes-seed-part1.json")).default as any[];
    const p2 = (await import("../../public/data/routes-seed-part2.json")).default as any[];
    const p3 = (await import("../../public/data/routes-seed-part3.json")).default as any[];
    return { places, extra, seed: [...p1, ...p2], p3 };
  }

  it("existing seed untouched: 21,610 places, 23,554 routes", async () => {
    const { places, seed } = await load();
    expect(places.length).toBe(21610);
    expect(seed.length).toBe(23554);
  });

  it("owner-verified hub routes are exactly as before", async () => {
    const { seed, p3 } = await load();
    const get = (to: string) => seed.find((r) => r.id === `chichawatni--${to}`);
    expect(get("lahore").km).toBe(241);
    expect(get("lahore").tolls.totalOut).toBe(470);
    expect(get("lahore-airport").km).toBe(260);
    expect(get("islamabad").km).toBe(448);
    expect(get("islamabad").tolls.totalOut).toBe(1100);
    expect(get("multan").km).toBe(138);
    expect(get("multan").tolls.totalOut).toBe(100);
    expect(get("faisalabad").km).toBe(143);
    expect(get("arifwala").km).toBe(62.6);
    const hubIds = ["lahore", "lahore-airport", "islamabad", "multan", "faisalabad", "arifwala"].map((h) => `chichawatni--${h}`);
    expect(p3.some((r) => hubIds.includes(r.id))).toBe(false);
  });

  it("extra places: unique ids, no clash with the seed, Latin names, same fields", async () => {
    const { places, extra } = await load();
    const seedIds = new Set(places.map((p) => p.id));
    const ids = new Set<string>();
    for (const p of extra) {
      expect(seedIds.has(p.id), p.id).toBe(false);
      expect(ids.has(p.id), p.id).toBe(false);
      ids.add(p.id);
      expect(p.name).toMatch(/^[\x20-\x7E]+$/);
      for (const k of ["id", "name", "aliases", "type", "tehsil", "district", "lat", "lon", "source", "fetched_at"]) {
        expect(k in p, `${p.id} ${k}`).toBe(true);
      }
      expect(typeof p.lat).toBe("number");
      expect(typeof p.lon).toBe("number");
    }
  });

  it("every extra place has exactly one approximate route from Chichawatni, and nothing else", async () => {
    const { extra, seed, p3 } = await load();
    const seedRouteIds = new Set(seed.map((r) => r.id));
    expect(p3.length).toBe(extra.length);
    const extraIds = new Set(extra.map((p) => p.id));
    for (const r of p3) {
      expect(seedRouteIds.has(r.id), r.id).toBe(false);
      expect(r.from).toBe("chichawatni");
      expect(extraIds.has(r.to), r.to).toBe(true);
      expect(r.km).toBeGreaterThan(0);
      expect(r.flag).toMatch(/^APPROXIMATE/);
      expect(r.verified_km).toBeNull();
      // Tolls only from known plazas: never a fare without a plaza.
      const sum = (r.tolls?.plazas ?? []).reduce((s: number, p: any) => s + (p.fareOut ?? 0), 0);
      expect(r.tolls.totalOut).toBe(sum);
    }
  });

  it("added data stays compact (< 2 MB together)", async () => {
    const fs = await import("node:fs");
    const a = fs.statSync("public/data/places-extra.json").size;
    const b = fs.statSync("public/data/routes-seed-part3.json").size;
    expect(a + b).toBeLessThan(2 * 1024 * 1024);
  });
});
