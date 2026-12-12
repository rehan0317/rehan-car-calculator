import { describe, expect, it } from "vitest";
import {
  fetchLatestPetrolPrice, isSanePetrolPrice, parseAutoonesPayload, parseOilPricesPayload,
  shouldApplyPetrolPrice, type FetchedPetrolPrice,
} from "./petrol";

// Payloads as verified live 2026-11-23 (petrol Rs 322, effective 2026-11-21).
// Order is the REAL live order — LPG sits BEFORE Motor Spirit, which is
// exactly how the 2026-11-23 bug slipped in: /petrol/i matched
// "Petroleum" (LPG, 294.08) first. Any change to the parser must keep
// this order in the mock, or the regression test is worthless.
const oilPrices = {
  effectiveDate: "2026-11-21",
  products: [
    { product: "Superior Kerosene Oil (SKO)", pricePkr: 273.22, unit: "litre" },
    { product: "Liquefied Petroleum Gas (LPG)", pricePkr: 294.08, unit: "kg" },
    { product: "High Speed Diesel (HSD)", pricePkr: 357, unit: "litre" },
    { product: "Motor Spirit (Petrol)", pricePkr: 322, unit: "litre" },
  ],
};

const autoones = {
  source: "OGRA notified prices, Government of Pakistan",
  prices: [
    { fuel: "Petrol", slug: "petrol", price_pkr: 322, effective_date: "2026-11-23" },
    { fuel: "Diesel", slug: "diesel", price_pkr: 357, effective_date: "2026-11-23" },
  ],
};

const fetched: FetchedPetrolPrice = { price: 322, effectiveDate: "2026-11-21", source: "oilprices.pk" };

describe("petrol payload parsing", () => {
  it("parses the oilprices.pk latest payload", () => {
    expect(parseOilPricesPayload(oilPrices)).toEqual(fetched);
  });

  it("parses the autoones payload", () => {
    expect(parseAutoonesPayload(autoones)).toEqual({ price: 322, effectiveDate: "2026-11-23", source: "autoones.com" });
  });

  it("returns null when petrol is missing or the payload is junk", () => {
    expect(parseOilPricesPayload({ effectiveDate: "2026-11-21", products: [] })).toBeNull();
    expect(parseOilPricesPayload(null)).toBeNull();
    expect(parseAutoonesPayload({ prices: [{ slug: "diesel", price_pkr: 357 }] })).toBeNull();
    expect(parseAutoonesPayload("nope")).toBeNull();
  });

  it("REGRESSION 2026-11-23: LPG ('Petroleum', 294.08) must NOT be read as petrol", () => {
    // The live payload lists LPG before Motor Spirit; the old /petrol/i
    // match returned 294.08. The parser must skip it and find 322.
    expect(parseOilPricesPayload(oilPrices)).toEqual(fetched);
    expect(parseOilPricesPayload({
      effectiveDate: "2026-11-21",
      products: [{ product: "Liquefied Petroleum Gas (LPG)", pricePkr: 294.08, unit: "kg" }],
    })).toBeNull();
  });
});

describe("petrol sanity gate", () => {
  it("accepts the live 2026-11-21 rate", () => {
    expect(isSanePetrolPrice(fetched, "2026-11-23")).toBe(true);
  });

  it("rejects prices outside the band", () => {
    expect(isSanePetrolPrice({ ...fetched, price: 50 }, "2026-11-23")).toBe(false);
    expect(isSanePetrolPrice({ ...fetched, price: 900 }, "2026-11-23")).toBe(false);
    expect(isSanePetrolPrice({ ...fetched, price: NaN }, "2026-11-23")).toBe(false);
  });

  it("rejects a future effective date and a bad date", () => {
    expect(isSanePetrolPrice({ ...fetched, effectiveDate: "2026-12-01" }, "2026-11-23")).toBe(false);
    expect(isSanePetrolPrice({ ...fetched, effectiveDate: "yesterday" }, "2026-11-23")).toBe(false);
  });
});

describe("shouldApplyPetrolPrice", () => {
  it("applies a newer rate that differs (the owner's case: 350 @ 2026-11-13 -> 322 @ 2026-11-21)", () => {
    expect(shouldApplyPetrolPrice(fetched, 350, "2026-11-13")).toBe(true);
  });

  it("does not apply an older-or-equal date, or the same price", () => {
    expect(shouldApplyPetrolPrice(fetched, 350, "2026-11-21")).toBe(false);
    expect(shouldApplyPetrolPrice(fetched, 350, "2026-11-22")).toBe(false);
    expect(shouldApplyPetrolPrice(fetched, 322, null)).toBe(false);
  });

  it("SELF-HEAL 2026-11-23: same date + auto-applied bad price (294.08) re-applies the correct rate", () => {
    expect(shouldApplyPetrolPrice(fetched, 294.08, "2026-11-21", "oilprices.pk")).toBe(true);
  });

  it("LPG REPAIR 2026-11-23: auto-applied 294.08 with a LATER (re-stamped) setOn is still repaired", () => {
    // The owner's exact phone state: 294.08, set 2026-11-23, source auto —
    // the old persist re-stamped the date, so the date rules alone would
    // keep the wrong price forever (fetched 2026-11-21 looks "older").
    expect(shouldApplyPetrolPrice(fetched, 294.08, "2026-11-23", "oilprices.pk")).toBe(true);
  });

  it("LPG repair never touches a MANUAL 294.08 (source null)", () => {
    expect(shouldApplyPetrolPrice(fetched, 294.08, "2026-11-23", null)).toBe(false);
  });

  it("LPG repair does nothing when the fetched price is also 294.08", () => {
    expect(shouldApplyPetrolPrice({ price: 294.08, effectiveDate: "2026-11-21", source: "oilprices.pk" }, 294.08, "2026-11-23", "oilprices.pk")).toBe(false);
  });

  it("same date + manual price is never overwritten, even when it differs", () => {
    expect(shouldApplyPetrolPrice(fetched, 350, "2026-11-21", null)).toBe(false);
  });

  it("same date + auto-applied price that already matches does nothing", () => {
    expect(shouldApplyPetrolPrice(fetched, 322, "2026-11-21", "oilprices.pk")).toBe(false);
  });

  it("applies when no price was ever set", () => {
    expect(shouldApplyPetrolPrice(fetched, null, null)).toBe(true);
  });
});

describe("fetchLatestPetrolPrice (mocked fetch)", () => {
  const ok = (body: unknown) => async () => new Response(JSON.stringify(body), { status: 200 });
  const failing = async () => { throw new Error("offline"); };

  it("uses the primary endpoint", async () => {
    const r = await fetchLatestPetrolPrice(ok(oilPrices) as unknown as typeof fetch, 5000, "2026-11-23");
    expect(r).toEqual(fetched);
  });

  it("falls back to autoones when the primary fails", async () => {
    let calls = 0;
    const f = (async () => {
      calls += 1;
      if (calls === 1) throw new Error("down");
      return new Response(JSON.stringify(autoones), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await fetchLatestPetrolPrice(f, 5000, "2026-11-23");
    expect(r).toEqual({ price: 322, effectiveDate: "2026-11-23", source: "autoones.com" });
  });

  it("returns null when both endpoints fail — never throws", async () => {
    const r = await fetchLatestPetrolPrice(failing as unknown as typeof fetch, 5000, "2026-11-23");
    expect(r).toBeNull();
  });

  it("returns null when the payload is insane (price outside the band)", async () => {
    const bad = { effectiveDate: "2026-11-21", products: [{ product: "Motor Spirit (Petrol)", pricePkr: 5 }] };
    const r = await fetchLatestPetrolPrice(ok(bad) as unknown as typeof fetch, 5000, "2026-11-23");
    expect(r).toBeNull();
  });
});
