import { it, expect } from "vitest";
import { searchWithFallback } from "./search";
it("search over seed + places v3 (23k) stays fast per keystroke", async () => {
  const raw = [...((await import("../../public/data/places.json")).default as any[]), ...((await import("../../public/data/places-extra.json")).default as any[])];
  const seed = raw.map((p) => ({ id: p.id, name: p.name, aliases: p.aliases ?? [], category: p.type, district: p.district, lat: p.lat, lon: p.lon }));
  searchWithFallback("x", seed, 12);
  const o = { origin: { lat: 30.5354804, lon: 72.6903375 } };
  let worst = 0;
  for (const q of ["l","la","lah","lahor","faslabad","fsalbd","chak 12 l","dha 6","sahwal","xqzt","multn","gulberg lahore","shaukat"]) {
    const t = performance.now(); searchWithFallback(q, seed, 12, o); const d = performance.now() - t; worst = Math.max(worst, d); console.log(q, d.toFixed(0));
  }
  console.log("places", seed.length, "worst", worst.toFixed(0));
  expect(worst).toBeLessThan(400);
});
