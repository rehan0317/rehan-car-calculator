import { describe, expect, it } from "vitest";
import {
  groupHits, normalise, tokenise, placeGroup, placeTypeLabel, searchPlaces, searchWithFallback,
  secondaryLine, suggestPlaces,
} from "./search";
import { parentMap, placeMeta } from "./places";
import { mergeExtraRoutes, routeConfidence, type SeedRoute } from "./routes";

const hub = { lat: 30.5354804, lon: 72.6903375 }; // Chichawatni

async function realSeed() {
  const raw = (await import("../../public/data/places.json")).default as any[];
  let extra: any[] = [];
  try {
    extra = (await import("../../public/data/places-extra.json")).default as any[];
  } catch {
    extra = [];
  }
  return [...raw, ...extra].map((p) => ({
    id: p.id, name: p.name, aliases: p.aliases ?? [], category: p.type ?? "place",
    district: p.district ?? null, tehsil: p.tehsil ?? null, lat: p.lat, lon: p.lon,
    parentId: p.parent ?? null, kind: p.kind ?? null,
  }));
}

describe("normalise: Roman Urdu chak forms (places v3)", () => {
  it("drops 'No'/'Number' before a chak number", () => {
    expect(normalise("Chak No 12/11-L")).toBe(normalise("Chak 12/11L").replace("11l", "11 l"));
    expect(normalise("Chak No. 33/12-L")).toBe("chak 33 12 l");
    expect(normalise("chak number 33")).toBe("chak 33");
  });
  it("chuk / chk / chakk / chaak all mean chak, glued or spaced", () => {
    for (const q of ["chuk 33", "chk 33", "chakk 33", "chaak 33", "chak33", "chk33"]) {
      expect(normalise(q), q).toBe("chak 33");
    }
  });
  it("Left/Right suffix = L/R", () => {
    expect(normalise("12/11 Left")).toBe("12 11 l");
    expect(normalise("9/11 right")).toBe("9 11 r");
  });
  it("Roman phase numbers and 'Ph' = Phase", () => {
    expect(normalise("DHA Phase VI")).toBe(normalise("DHA Phase 6"));
    expect(normalise("dha ph 6")).toBe(normalise("DHA Phase 6"));
    expect(normalise("Sector IV")).toBe(normalise("sector 4"));
  });
  it("keeps 'no' when it is a word, not a chak-number prefix", () => {
    expect(normalise("Noor Masjid")).toBe("nur masjid");
  });
});

describe("misspellings still find the place automatically (Rehan, 2026-12-13)", () => {
  const cases: Array<[string, string]> = [
    ["lahor", "lahore"],
    ["lahre", "lahore"],
    ["faslabad", "faisalabad"],
    ["fasalabad", "faisalabad"],
    ["faisl", "faisalabad"],
    ["sahwal", "sahiwal"],
    ["chichawtni", "chichawatni"],
    ["islambad", "islamabad"],
    ["rawlpindi", "rawalpindi"],
    ["multn", "multan"],
    ["okra", "okara"],
    ["pakptan", "pakpattan"],
    ["arifwla", "arifwala"],
    ["kamalya", "kamalia"],
    ["bureywala", "burewala"],
    ["jhung", "jhang"],
    ["harapa", "harappa"],
  ];
  for (const [q, id] of cases) {
    it(`'${q}' -> ${id} first`, async () => {
      const seed = await realSeed();
      const r = searchWithFallback(q, seed, 5, { origin: hub });
      expect(r.hits[0]?.item.id, q).toBe(id);
    });
  }
  it("a typo gets a Did-you-mean banner; a clean match does not", async () => {
    const seed = await realSeed();
    const typo = searchWithFallback("faslabad", seed, 5, { origin: hub });
    expect(typo.didYouMean?.item.id).toBe("faisalabad");
    expect(typo.hits[0].tier).toBe("fuzzy");
    const clean = searchWithFallback("faisalabad", seed, 5, { origin: hub });
    expect(clean.didYouMean).toBeNull();
    expect(clean.hits[0].item.id).toBe("faisalabad");
  });
  it("space slips: 'toba teksingh', 'chicha watni', 'iqbal nagar'", async () => {
    const seed = await realSeed();
    expect(searchPlaces("toba teksingh", seed, 3, { origin: hub })[0].item.id).toBe("toba-tek-singh");
    expect(searchPlaces("chicha watni", seed, 3, { origin: hub })[0].item.id).toBe("chichawatni");
    expect(searchPlaces("iqbal nagar", seed, 3, { origin: hub })[0].item.name.replace(" ", "").toLowerCase()).toBe("iqbalnagar");
  });
  it("gibberish returns nothing: caller keeps 'Not found — add as custom place'", async () => {
    const seed = await realSeed();
    const r = searchWithFallback("xqzt", seed, 5, { origin: hub });
    expect(r.hits).toEqual([]);
    expect(r.didYouMean).toBeNull();
  });
  it("chak numbers are never 'corrected' to another number", async () => {
    const seed = await realSeed();
    expect(suggestPlaces("chak 999999", seed, 3, { origin: hub })).toEqual([]);
  });
});

describe("Did-you-mean fallback when nothing matches closely", () => {
  const small = [
    { id: "faisalabad", name: "Faisalabad", aliases: [], category: "city" },
    { id: "sahiwal", name: "Sahiwal", aliases: [], category: "city" },
    { id: "kot-x", name: "Kot Faiz", aliases: [], category: "village" },
  ];
  it("heavily misspelt -> suggestion rows + banner", () => {
    const r = searchWithFallback("faiysaalaabaadd", small, 5);
    // Phonetic fold rescues this one as a normal fuzzy match.
    expect(r.hits[0].item.id).toBe("faisalabad");
    const r2 = searchWithFallback("fsalbd", small, 5);
    expect(r2.didYouMean?.item.id).toBe("faisalabad");
    expect(r2.corrected).toBe(true);
  });
});

describe("chak forms (owner's typing)", () => {
  it("'chak 12 l' lists nearby x/12L chaks, not Chak 129", async () => {
    const seed = await realSeed();
    const hits = searchPlaces("chak 12 l", seed, 5, { origin: hub });
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) {
      expect(tokenise(normalise(h.matchedText)), h.item.name).toContain("12");
    }
    expect(hits[0].distanceKm!).toBeLessThan(15);
  });
  it("'Chak No 12/11-L', '12/11 left', 'chk 12/11l' find Chak 12/11L", async () => {
    const seed = await realSeed();
    for (const q of ["Chak No 12/11-L", "12/11 left", "chk 12/11l", "chuk 12 11 l"]) {
      expect(searchPlaces(q, seed, 3, { origin: hub })[0].item.name, q).toBe("Chak 12/11L");
    }
  });
  it("'Chak No. 33/12-L' finds Chak 33/12L", async () => {
    const seed = await realSeed();
    expect(searchPlaces("Chak No. 33/12-L", seed, 3, { origin: hub })[0].item.id).toBe("chak-thirty-three-twelve-left");
  });
});

describe("area + city context (Maps-style 'Gulberg Lahore')", () => {
  it("'gulberg lahore' finds Gulberg in Lahore; 'harappa sahiwal' finds Harappa", async () => {
    const seed = await realSeed();
    const g = searchPlaces("gulberg lahore", seed, 3, { origin: hub })[0];
    expect(g.item.name).toBe("Gulberg");
    expect(g.item.district).toBe("Lahore");
    expect(g.matchedText).toBe("Gulberg");
    const h = searchPlaces("harappa sahiwal", seed, 3, { origin: hub })[0];
    expect(h.item.name).toBe("Harappa");
  });
  it("'model town lahore' picks the Lahore one, not Gujranwala's", async () => {
    const seed = await realSeed();
    expect(searchPlaces("model town lahore", seed, 3, { origin: hub })[0].item.district).toBe("Lahore");
  });
});

describe("places v3 additions are findable", () => {
  it("DHA phases by every common form", async () => {
    const seed = await realSeed();
    for (const q of ["dha phase 6", "DHA 6", "defence phase 6", "dha phase vi", "dha ph 6"]) {
      const top = searchPlaces(q, seed, 3, { origin: hub })[0];
      expect(top?.item.name, q).toMatch(/^DHA Phase (6|VI)/);
    }
    expect(searchPlaces("dha phase 1 lahore", seed, 3, { origin: hub })[0].item.name).toBe("DHA Phase 1");
  });
  it("hospitals, airports, markets inside cities", async () => {
    const seed = await realSeed();
    expect(searchPlaces("shaukat khanum", seed, 3, { origin: hub })[0].item.name).toMatch(/^Shaukat Khanum/);
    expect(searchPlaces("mayo hospital", seed, 3, { origin: hub })[0].item.name).toBe("Mayo Hospital");
    expect(searchPlaces("allied hospital", seed, 3, { origin: hub })[0].item.district).toBe("Faisalabad");
    expect(searchPlaces("liberty market", seed, 3, { origin: hub })[0].item.name).toBe("Liberty Market");
    expect(searchPlaces("islamabad airport", seed, 3, { origin: hub })[0].item.name).toBe("Islamabad International Airport");
  });
  it("new areas show 'Area/Hospital in <city>'", async () => {
    const seed = await realSeed();
    const mayo = searchPlaces("mayo hospital", seed, 1, { origin: hub })[0].item;
    expect(placeMeta(mayo, seed, { km: 237.19, approx: true }, hub).secondary).toBe("Hospital in Lahore · ~237 km");
  });
});

describe("ranking: recency, usage, proximity", () => {
  const places = [
    { id: "a", name: "Islampura", aliases: [], category: "village", lat: 31.5, lon: 74.3 }, // far
    { id: "b", name: "Islampura", aliases: [], category: "village", lat: 30.55, lon: 72.70 }, // near
    { id: "c", name: "Islampura", aliases: [], category: "village", lat: 30.9, lon: 73.1 },
  ];
  it("same name: nearer first", () => {
    expect(searchPlaces("islampura", places, 3, { origin: hub })[0].item.id).toBe("b");
  });
  it("recently picked place lifts above a nearer twin", () => {
    const now = Date.parse("2026-12-13T12:00:00Z");
    const hits = searchPlaces("islampura", places, 3, {
      origin: hub, usage: new Map([["c", 4]]), lastUsed: new Map([["c", "2026-12-10T10:00:00Z"]]), now,
    });
    expect(hits[0].item.id).toBe("c");
  });
  it("old use (> 30 days) gives no recency boost", () => {
    const now = Date.parse("2026-12-13T12:00:00Z");
    const hits = searchPlaces("islampura", places, 3, {
      origin: hub, lastUsed: { c: "2026-10-01T10:00:00Z" }, now,
    });
    expect(hits[0].item.id).toBe("b");
  });
  it("usage never lifts a weak match over an exact city", async () => {
    const seed = await realSeed();
    const hits = searchPlaces("sahiwal", seed, 5, { origin: hub, usage: new Map([["sahiwal-sargodha", 50]]) });
    expect(hits[0].item.id).toBe("sahiwal");
  });
});

describe("grouping + row metadata", () => {
  it("placeGroup / placeTypeLabel", () => {
    expect(placeGroup("city")).toBe("city");
    expect(placeGroup("town")).toBe("city");
    expect(placeGroup("suburb")).toBe("area");
    expect(placeGroup("landmark")).toBe("area");
    expect(placeGroup("hamlet")).toBe("village");
    expect(placeTypeLabel({ category: "landmark", kind: "hospital" })).toBe("Hospital");
    expect(placeTypeLabel({ category: "neighbourhood" })).toBe("Area");
  });
  it("secondaryLine collapses repeats and marks approx km", () => {
    expect(secondaryLine({ typeLabel: "City", district: "Sahiwal", km: 43.2 })).toBe("City · Sahiwal · 43 km");
    expect(secondaryLine({ typeLabel: "Area", parentName: "Lahore", district: "Lahore", km: 207, kmApprox: true }))
      .toBe("Area in Lahore · ~207 km");
    expect(secondaryLine({ typeLabel: "Village", district: null, km: null })).toBe("Village");
  });
  it("groupHits keeps order and puts the top hit's group first", () => {
    const hits = searchPlaces("gulberg", [
      { id: "v", name: "Gulberg", aliases: [], category: "village" },
      { id: "s", name: "Gulberg", aliases: [], category: "suburb" },
      { id: "c", name: "Gulberg City", aliases: [], category: "town" },
    ], 5);
    const groups = groupHits(hits);
    expect(groups[0].hits[0].item.id).toBe(hits[0].item.id);
    expect(groups.map((g) => g.group).sort()).toEqual(["area", "city", "village"]);
  });
  it("real seed: Gulberg (Lahore) is an area whose parent is Lahore", async () => {
    const seed = await realSeed();
    // Faisalabad also has a Gulberg (places v3) and is nearer, so both
    // show; each row says which city it is in.
    const hits = searchPlaces("gulberg", seed, 5, { origin: hub });
    const g = hits.slice(0, 3).map((h) => h.item).find((p) => p.district === "Lahore")!;
    expect(g).toBeTruthy();
    expect(parentMap(seed).get(g.id)).toBe("lahore");
    const meta = placeMeta(g, seed, { km: 211.39, approx: false }, hub);
    expect(meta.secondary).toBe("Area in Lahore · 211 km");
    expect(meta.group).toBe("area");
  });
  it("placeMeta falls back to straight-line km marked approximate", async () => {
    const seed = await realSeed();
    const sahiwal = seed.find((p) => p.id === "sahiwal")!;
    const meta = placeMeta(sahiwal, seed, null, hub);
    expect(meta.kmApprox).toBe(true);
    expect(meta.secondary).toMatch(/^City · Sahiwal · ~\d+ km$/);
  });
});

describe("routes: extra shard only adds; confidence", () => {
  const base = (id: string, km: number, source = "OSRM", flag?: string): SeedRoute => ({
    id, from: id.split("--")[0], to: id.split("--")[1], km, duration_min: 1, straight_km: 1,
    road_straight_ratio: 1, source, engine: "x", profile: "driving", fetched_at: "2026-12-13",
    verified_km: null, verified_source: null, deviation_pct: null, ...(flag ? { flag } : {}),
  });
  it("part3 can never replace an existing route (owner hubs safe)", () => {
    const seed = [base("chichawatni--lahore", 241, "Google Maps")];
    const merged = mergeExtraRoutes(seed, [base("chichawatni--lahore", 236), base("chichawatni--osm-1", 12)]);
    expect(merged.find((r) => r.id === "chichawatni--lahore")!.km).toBe(241);
    expect(merged.length).toBe(2);
  });
  it("routeConfidence", () => {
    expect(routeConfidence(base("a--b", 241, "Google Maps", "VERIFY WITH ODOMETER: x"))).toBe("owner");
    expect(routeConfidence(base("a--b", 20))).toBe("checked");
    expect(routeConfidence(base("a--b", 20, "OSRM", "APPROXIMATE: OSM/OSRM, verify with odometer"))).toBe("approx");
    expect(routeConfidence(base("a--b", 20), true)).toBe("owner");
    expect(routeConfidence(null)).toBeNull();
  });
});
