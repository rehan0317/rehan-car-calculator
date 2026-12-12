import { describe, expect, it } from "vitest";
import { normalise, searchPlaces, tokenise } from "./search";

const places = [
  { id: "chichawatni", name: "Chichawatni", aliases: ["Chicha Watni"], category: "town" },
  { id: "chak-112-12l", name: "Chak 112/12-L", aliases: ["Chak 112 12L"], category: "village" },
  { id: "chak-123-9l", name: "Chak 123/9-L", aliases: [], category: "village" },
  { id: "lahore", name: "Lahore", aliases: [], category: "city" },
  { id: "sahiwal", name: "Sahiwal", aliases: [], category: "city" },
  { id: "rawalpindi", name: "Rawalpindi", aliases: ["Pindi"], category: "city" },
  { id: "pindi-village", name: "Pindi", aliases: [], category: "village" },
];

describe("normalise", () => {
  it("handles chak spellings", () => {
    expect(normalise("Chak 123 9L")).toBe("chak 123 9l");
    expect(normalise("123/9-L")).toBe("123 9 l");
    expect(normalise("Chicha Watni")).toBe("chicha watni");
  });
  it("tokenise splits digit/letter runs", () => {
    expect(tokenise("123 9l")).toEqual(["123", "9", "l"]);
    expect(tokenise("chak 123 9 l")).toEqual(["chak", "123", "9", "l"]);
  });
});

describe("searchPlaces", () => {
  it("prefix: 'lah' finds Lahore first", () => {
    const hits = searchPlaces("lah", places);
    expect(hits[0].item.id).toBe("lahore");
  });
  it("'chak 123 9L' finds Chak 123/9-L", () => {
    const hits = searchPlaces("chak 123 9L", places);
    expect(hits[0].item.id).toBe("chak-123-9l");
  });
  it("'123/9-L' (different spelling) finds the same place", () => {
    const hits = searchPlaces("123/9-L", places);
    expect(hits[0].item.id).toBe("chak-123-9l");
  });
  it("alias 'Chicha Watni' finds Chichawatni", () => {
    const hits = searchPlaces("chicha watni", places);
    expect(hits[0].item.id).toBe("chichawatni");
  });
  it("fuzzy typo 'lahor' still finds Lahore", () => {
    const hits = searchPlaces("lahor", places);
    expect(hits[0].item.id).toBe("lahore");
  });
  it("unknown place returns nothing (caller offers manual add)", () => {
    expect(searchPlaces("zzzzqqq", places)).toEqual([]);
  });
  it("city beats village on an exact-alias tie: 'pindi' finds Rawalpindi first", () => {
    const hits = searchPlaces("pindi", places);
    expect(hits[0].item.id).toBe("rawalpindi");
    expect(hits[1].item.id).toBe("pindi-village");
  });
  it("fast over the expanded seed: 21,610 places, '112' finds Chak 112/12L", async () => {
    const raw = (await import("../../public/data/places.json")).default as any[];
    expect(raw.length).toBe(21610);
    const seed = raw.map((p) => ({ id: p.id, name: p.name, aliases: p.aliases ?? [], category: p.type ?? "place" }));
    // One-time index build over the full seed (measured, not guessed).
    const tBuild = performance.now();
    searchPlaces("chak", seed);
    const buildMs = performance.now() - tBuild;
    console.log(`search index build over 21,610 places: ${buildMs.toFixed(1)} ms`);
    expect(buildMs).toBeLessThan(2000);
    // Per-keystroke after the index is built: <100 ms (spec C).
    const t0 = performance.now();
    const hits = searchPlaces("112", seed, 40);
    const dt = performance.now() - t0;
    console.log(`search "112" over 21,610 places: ${dt.toFixed(1)} ms, ${hits.length} hits`);
    expect(dt).toBeLessThan(100);
    expect(hits.some((h) => h.item.id === "chak-one-hundred-twelve-twelve-left")).toBe(true); // Chak 112/12L
    expect(hits[0].item.name).toContain("112");
  });
  it("fast over 5,000 places (<100 ms per keystroke once the index is built)", () => {
    const big = Array.from({ length: 5000 }, (_, i) => ({ id: `p${i}`, name: `Chak ${i}/7-L`, aliases: [], category: "village" }));
    // First keystroke builds the index (one-time cost, ~90-165 ms on this
    // throttled sandbox VM); every keystroke after that reuses it.
    const tWarm = performance.now();
    searchPlaces("chak", big);
    const warmMs = performance.now() - tWarm;
    expect(warmMs).toBeLessThan(300);
    const t0 = performance.now();
    const hits = searchPlaces("chak 4321 7l", big);
    const dt = performance.now() - t0;
    expect(hits[0].item.id).toBe("p4321");
    expect(dt).toBeLessThan(100);
  });
});

describe("famous places rank first (routes expansion, 21,610 places)", () => {
  async function realSeed() {
    const raw = (await import("../../public/data/places.json")).default as any[];
    return raw.map((p) => ({
      id: p.id, name: p.name, aliases: p.aliases ?? [], category: p.type ?? "place",
      district: p.district ?? null, tehsil: p.tehsil ?? null, lat: p.lat, lon: p.lon,
    }));
  }
  const hub = { lat: 30.5354804, lon: 72.6903375 }; // Chichawatni

  it("'pindi' finds Rawalpindi first, not the villages literally called Pindi", async () => {
    const hits = searchPlaces("pindi", await realSeed(), 6);
    expect(hits[0].item.id).toBe("rawalpindi");
    expect(hits[0].item.category).toBe("city");
  });
  it("'lhe' finds Lahore first", async () => {
    const hits = searchPlaces("lhe", await realSeed(), 3);
    expect(hits[0].item.name).toBe("Lahore");
  });
  it("'toba' finds Toba Tek Singh first", async () => {
    const hits = searchPlaces("toba", await realSeed(), 3);
    expect(hits[0].item.id).toBe("toba-tek-singh");
  });
  it("'noor masjid' finds Noor Masjid Bazaar", async () => {
    const hits = searchPlaces("noor masjid", await realSeed(), 3);
    expect(hits[0].item.id).toBe("noor-masjid-bazaar");
  });
  it("'kamoke' and 'raiwind' find the cities first", async () => {
    const seed = await realSeed();
    expect(searchPlaces("kamoke", seed, 3)[0].item.id).toBe("kamoke");
    expect(searchPlaces("raiwind", seed, 3)[0].item.id).toBe("raiwind");
  });
  it("'multan' finds Multan city first, not Cantt/New/Industrial Estate", async () => {
    const hits = searchPlaces("multan", await realSeed(), 8, { origin: hub });
    expect(hits[0].item.id).toBe("multan");
    expect(hits[0].item.category).toBe("city");
    expect(hits[0].item.district).toBe("Multan");
  });
  it("typo 'multna' (swapped letters) still finds Multan in the top 3", async () => {
    const hits = searchPlaces("multna", await realSeed(), 8, { origin: hub });
    expect(hits.slice(0, 3).map((h) => h.item.id)).toContain("multan");
  });
  it("owner spellings of Multan all find Multan city in the top 3", async () => {
    const seed = await realSeed();
    for (const q of ["multaan", "multn", "mulltan", "moltan", "multann", "mltan"]) {
      const hits = searchPlaces(q, seed, 8, { origin: hub });
      expect(hits.slice(0, 3).map((h) => h.item.id), q).toContain("multan");
    }
    // Phonetic-fold spellings are exact-tier, not fuzzy leftovers.
    for (const q of ["multaan", "mulltan", "multann"]) {
      expect(searchPlaces(q, seed, 3, { origin: hub })[0].item.id, q).toBe("multan");
    }
  });
  it("Roman Urdu phonetic variants find the city first", async () => {
    const seed = await realSeed();
    expect(searchPlaces("qasur", seed, 3, { origin: hub })[0].item.id).toBe("kasur");
    expect(searchPlaces("khanewall", seed, 3, { origin: hub })[0].item.id).toBe("khanewal");
    expect(searchPlaces("wehari", seed, 3, { origin: hub })[0].item.id).toBe("vehari");
    expect(searchPlaces("umltan", seed, 8, { origin: hub }).slice(0, 3).map((h) => h.item.id)).toContain("multan");
  });
  it("proximity breaks same-tier ties before usage", async () => {
    const seed = await realSeed();
    const hits = searchPlaces("multan", seed, 12, { origin: hub, usage: new Map([["multani-muhallah", 99]]) });
    // Multani Muhallah (Rawalpindi, 441 km) is heavily used but must not
    // jump above the exact city match.
    expect(hits[0].item.id).toBe("multan");
  });
  it("recent/favourite boost makes a user popular name findable by short form", async () => {
    const seed = await realSeed();
    const chak = seed.find((p) => p.id === "chak-one-hundred-twelve-twelve-left")!;
    chak.aliases = [...chak.aliases, "Bara Chak"];
    const hits = searchPlaces("Bara", seed, 12, { origin: hub, boostIds: [chak.id] });
    expect(hits.map((h) => h.item.id)).toContain(chak.id);
  });
  it("Cities filter returns only city/town; Recent keeps stored order", async () => {
    const seed = await realSeed();
    const cities = searchPlaces("multan", seed, 12, { origin: hub, categories: ["city", "town"] });
    expect(cities.length).toBeGreaterThan(0);
    expect(cities.every((h) => h.item.category === "city" || h.item.category === "town")).toBe(true);
    const recent = searchPlaces("", seed, 12, { ids: ["multan", "lahore"] });
    expect(recent.map((h) => h.item.id)).toEqual(["multan", "lahore"]);
  });
  it("audit 2026-12-12: chak number forms all find Chak 112/12L first", async () => {
    const seed = await realSeed();
    for (const q of ["112", "chak 112", "112/12l", "112 12l", "11212l", "chak112", "112/12"]) {
      expect(searchPlaces(q, seed, 5, { origin: hub })[0].item.id, q)
        .toBe("chak-one-hundred-twelve-twelve-left");
    }
  });
  it("audit 2026-12-12: formerly-duplicate/missing cities rank first", async () => {
    const seed = await realSeed();
    expect(searchPlaces("sialkot", seed, 3, { origin: hub })[0].item.name).toBe("Sialkot");
    expect(searchPlaces("attock", seed, 3, { origin: hub })[0].item.name).toBe("Attock");
    expect(searchPlaces("bahawalnagar", seed, 3, { origin: hub })[0].item.category).toBe("city");
    expect(searchPlaces("noorpur thal", seed, 3, { origin: hub })[0].item.name).toBe("Noorpur Thal");
    expect(searchPlaces("lahor", seed, 3, { origin: hub })[0].item.id).toBe("lahore");
    expect(searchPlaces("pakpatan", seed, 3, { origin: hub })[0].item.id).toBe("pakpattan");
  });
  it("audit 2026-12-12: '33' forms find nearby Chak 33/12L first (owner report)", async () => {
    const seed = await realSeed();
    for (const q of ["33", "33 1", "33/12", "33 12l", "chak 33", "33/12l", "3312l"]) {
      expect(searchPlaces(q, seed, 5, { origin: hub })[0].item.id, q)
        .toBe("chak-thirty-three-twelve-left");
    }
  });
});
