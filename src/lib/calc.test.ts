import { describe, expect, it } from "vitest";
import {
  calcQuote, calcQuoteV2, calcSettlement, calcManualSettlement, findDoubleCountedIds, haversineKm, parseInput,
  roadStraightRatio, round2, roundPKR, settlementPrefill, weekRangeMonSun, type QuoteInput, type QuoteV2Input,
} from "./calc";

const base: QuoteInput = {
  oneWayKm: 100, isReturn: true, totalKmOverride: null,
  avgKmpl: 12, petrolPricePerLitre: 270, ratePerKm: 60, flatRentOverride: null,
  toll: 500, other: 0, billTollToCustomer: false,
};

describe("quote test vector (spec)", () => {
  it("100 km one-way, return, 12 km/L, Rs 270/L, Rs 60/km, toll Rs 500", () => {
    const { result, errors } = calcQuote(base);
    expect(errors).toEqual([]);
    expect(result!.totalKm).toBe(200);
    expect(result!.fuelLitresDisplay).toBe(16.67);
    expect(result!.fuelCost).toBe(4500);
    expect(result!.customerRent).toBe(12000);
    expect(result!.otherExpenses).toBe(500);
    expect(result!.estimatedSaving).toBe(7000);
    expect(result!.totalQuote).toBe(12000);
  });

  it("toll billed to customer: toll moves from expenses to quote total", () => {
    const { result } = calcQuote({ ...base, billTollToCustomer: true });
    expect(result!.otherExpenses).toBe(0);
    expect(result!.tollBilledToCustomer).toBe(500);
    expect(result!.totalQuote).toBe(12500);
    expect(result!.estimatedSaving).toBe(7500); // rent - fuel - 0 other
  });

  it("one-way does not double the km; toll/other are NOT doubled on return", () => {
    const { result } = calcQuote({ ...base, isReturn: false });
    expect(result!.totalKm).toBe(100);
    expect(result!.fuelCost).toBe(2250);
    expect(result!.otherExpenses).toBe(500); // toll counted once
  });

  it("km override is flagged and used", () => {
    const { result } = calcQuote({ ...base, totalKmOverride: 180 });
    expect(result!.totalKm).toBe(180);
    expect(result!.kmWasOverridden).toBe(true);
  });

  it("flat rent override replaces rate x km", () => {
    const { result } = calcQuote({ ...base, flatRentOverride: 10000 });
    expect(result!.customerRent).toBe(10000);
  });
});

describe("quote v2 test vectors (spec B — TEST-ONLY values, never defaults)", () => {
  // 100 km one-way, 12 km/L, Rs 270/L, Rs 60/km, 2 plazas Rs 100 + Rs 150.
  const v2base: QuoteV2Input = {
    oneWayKm: 100, isReturn: false, totalKmOverride: null,
    avgKmpl: 12, petrolPricePerLitre: 270, ratePerKm: 60,
    tollOut: 250, tollBack: 250, tollIncluded: true, extraCost: 0,
  };

  it("one-way, toll included: fuel 2250, rent 6000, toll 250, bill 6250, saving 3750", () => {
    const { result, errors } = calcQuoteV2(v2base);
    expect(errors).toEqual([]);
    expect(result!.totalKm).toBe(100);
    expect(result!.fuelLitresDisplay).toBe(8.33);
    expect(result!.fuelCost).toBe(2250);
    expect(result!.rent).toBe(6000);
    expect(result!.toll).toBe(250);
    expect(result!.totalBill).toBe(6250);
    expect(result!.myCost).toBe(2500); // fuel 2250 + toll 250
    expect(result!.saving).toBe(3750);
    expect(result!.extraCost).toBe(0);
  });

  it("two-way, toll included: 200 km, fuel 4500, rent 12000, toll 500, bill 12500, saving 7500", () => {
    const { result } = calcQuoteV2({ ...v2base, isReturn: true });
    expect(result!.totalKm).toBe(200);
    expect(result!.fuelLitresDisplay).toBe(16.67);
    expect(result!.fuelCost).toBe(4500);
    expect(result!.rent).toBe(12000);
    expect(result!.toll).toBe(500); // out 250 + back 250
    expect(result!.totalBill).toBe(12500);
    expect(result!.myCost).toBe(5000);
    expect(result!.saving).toBe(7500);
  });

  it("toll excluded one-way: toll 0, bill 6000, saving 3750 (unchanged)", () => {
    const { result } = calcQuoteV2({ ...v2base, tollIncluded: false });
    expect(result!.toll).toBe(0);
    expect(result!.totalBill).toBe(6000);
    expect(result!.myCost).toBe(2250); // fuel only
    expect(result!.saving).toBe(3750);
  });

  it("toll excluded two-way: toll 0, bill 12000, saving 7500 (unchanged)", () => {
    const { result } = calcQuoteV2({ ...v2base, isReturn: true, tollIncluded: false });
    expect(result!.toll).toBe(0);
    expect(result!.totalBill).toBe(12000);
    expect(result!.myCost).toBe(4500);
    expect(result!.saving).toBe(7500);
  });

  it("saving is toll-invariant: include/exclude toggle never changes saving", () => {
    for (const isReturn of [false, true]) {
      const inc = calcQuoteV2({ ...v2base, isReturn, tollIncluded: true }).result!;
      const exc = calcQuoteV2({ ...v2base, isReturn, tollIncluded: false }).result!;
      expect(inc.saving).toBe(exc.saving);
    }
  });

  it("total-km override is flagged and used (150 km one-way)", () => {
    const { result } = calcQuoteV2({ ...v2base, totalKmOverride: 150 });
    expect(result!.totalKm).toBe(150);
    expect(result!.kmWasOverridden).toBe(true);
    expect(result!.fuelCost).toBe(3375); // 150/12 x 270
    expect(result!.rent).toBe(9000);
    expect(result!.toll).toBe(250);
    expect(result!.totalBill).toBe(9250);
    expect(result!.saving).toBe(5625); // 9250 - (3375 + 250)
  });

  it("extra cost adds to myCost and reduces saving; total bill unchanged", () => {
    const { result } = calcQuoteV2({ ...v2base, extraCost: 500 });
    expect(result!.totalBill).toBe(6250);
    expect(result!.myCost).toBe(3000); // 2250 + 250 + 500
    expect(result!.saving).toBe(3250);
    expect(result!.extraCost).toBe(500);
  });

  it("manual booking amount replaces the bill; rent/saving adjust, fuel untouched", () => {
    // Estimate: rent 6000 + toll 250 = bill 6250, saving 3750.
    // Agreed at Rs 5,750: rent (agreed) 5500, saving 5750 - 2500 = 3250.
    const { result, errors } = calcQuoteV2({ ...v2base, manualAmount: 5750 });
    expect(errors).toEqual([]);
    expect(result!.manualAmount).toBe(5750);
    expect(result!.totalBill).toBe(5750);
    expect(result!.rent).toBe(5500);
    expect(result!.fuelCost).toBe(2250); // km-based: unchanged
    expect(result!.toll).toBe(250);
    expect(result!.myCost).toBe(2500);
    expect(result!.saving).toBe(3250);
    expect(result!.estimateRent).toBe(6000);
    expect(result!.estimateBill).toBe(6250);
    expect(result!.manualDiff).toBe(-500); // Rs 500 less than estimate
    expect(result!.effectiveRatePerKm).toBe(55); // 5500 / 100 km
  });

  it("manual amount above estimate: diff positive, saving grows by the diff", () => {
    const { result } = calcQuoteV2({ ...v2base, manualAmount: 7000 });
    expect(result!.totalBill).toBe(7000);
    expect(result!.rent).toBe(6750);
    expect(result!.saving).toBe(4500); // 3750 + 750
    expect(result!.manualDiff).toBe(750);
  });

  it("manual amount with toll excluded: rent = manual, toll stays out of saving", () => {
    const { result } = calcQuoteV2({ ...v2base, tollIncluded: false, manualAmount: 5500 });
    expect(result!.toll).toBe(0);
    expect(result!.rent).toBe(5500);
    expect(result!.totalBill).toBe(5500);
    expect(result!.saving).toBe(3250); // 5500 - fuel 2250 (no toll either side)
    expect(result!.estimateBill).toBe(6000);
    expect(result!.manualDiff).toBe(-500);
  });

  it("manual amount with extra cost: extra still lowers saving, not the bill", () => {
    const { result } = calcQuoteV2({ ...v2base, extraCost: 500, manualAmount: 5750 });
    expect(result!.totalBill).toBe(5750);
    expect(result!.myCost).toBe(3000); // fuel 2250 + toll 250 + extra 500
    expect(result!.saving).toBe(2750);
  });

  it("manual amount below fuel + toll: saving goes negative, never clamped", () => {
    const { result } = calcQuoteV2({ ...v2base, manualAmount: 2000 });
    expect(result!.totalBill).toBe(2000);
    expect(result!.rent).toBe(1750);
    expect(result!.saving).toBe(-500); // 2000 - (2250 + 250)
    expect(result!.manualDiff).toBe(-4250);
  });

  it("owner screenshot vector: 266 km estimate 11538, agreed 11038 -> saving 3369", () => {
    // 266 km, avg 11, petrol ~313, rate 43, toll 100:
    // fuel 24.18L / Rs 7,569, rent 11,438, bill 11,538, saving 3,869.
    const est = calcQuoteV2({
      oneWayKm: 133, isReturn: true, totalKmOverride: 266,
      avgKmpl: 11, petrolPricePerLitre: 313, ratePerKm: 43,
      tollOut: 50, tollBack: 50, tollIncluded: true, extraCost: 0,
    }).result!;
    expect(est.fuelLitresDisplay).toBe(24.18);
    expect(est.fuelCost).toBe(7569);
    expect(est.rent).toBe(11438);
    expect(est.totalBill).toBe(11538);
    expect(est.saving).toBe(3869);
    const man = calcQuoteV2({
      oneWayKm: 133, isReturn: true, totalKmOverride: 266,
      avgKmpl: 11, petrolPricePerLitre: 313, ratePerKm: 43,
      tollOut: 50, tollBack: 50, tollIncluded: true, extraCost: 0,
      manualAmount: 11038,
    }).result!;
    expect(man.totalBill).toBe(11038);
    expect(man.rent).toBe(10938); // 11038 - toll 100
    expect(man.fuelCost).toBe(7569); // unchanged
    expect(man.saving).toBe(3369); // 11038 - 7569 - 100
    expect(man.manualDiff).toBe(-500);
    expect(man.effectiveRatePerKm).toBeCloseTo(41.12, 2);
  });

  // Manual trip form (Trips tab, detailing 2026-12-12): the typed km
  // IS the total km (oneWayKm, isReturn false) and toll is the whole
  // trip's toll. Same calcQuoteV2 — these pin the form's hisaab.
  it("manual trip with agreed total + toll + extra: bill=manual, saving absorbs all", () => {
    const { result, errors } = calcQuoteV2({
      oneWayKm: 482, isReturn: false, totalKmOverride: null,
      avgKmpl: 12, petrolPricePerLitre: 350, ratePerKm: 43,
      tollOut: 940, tollBack: 0, tollIncluded: true,
      extraCost: 500, manualAmount: 21000,
    });
    expect(errors).toEqual([]);
    expect(result!.totalKm).toBe(482);
    expect(result!.fuelCost).toBe(14058); // 482/12 x 350
    expect(result!.estimateBill).toBe(21666); // 20726 + 940
    expect(result!.totalBill).toBe(21000); // the agreed total itself
    expect(result!.rent).toBe(20060); // 21000 - toll 940
    expect(result!.toll).toBe(940);
    expect(result!.extraCost).toBe(500);
    expect(result!.saving).toBe(5502); // 21000 - 14058 - 940 - 500
    expect(result!.manualDiff).toBe(-666);
  });

  it("manual trip without agreed total: estimate bill, toll+extra hit saving only", () => {
    const { result } = calcQuoteV2({
      oneWayKm: 482, isReturn: false, totalKmOverride: null,
      avgKmpl: 12, petrolPricePerLitre: 350, ratePerKm: 43,
      tollOut: 940, tollBack: 0, tollIncluded: true, extraCost: 500,
    });
    expect(result!.manualAmount).toBeNull();
    expect(result!.rent).toBe(20726); // 482 x 43
    expect(result!.totalBill).toBe(21666); // rent + toll; extra never bills
    expect(result!.saving).toBe(6168); // 21666 - 14058 - 940 - 500
  });

  it("manual trip, agreed total only (no toll/extra): rent = manual", () => {
    const { result } = calcQuoteV2({
      oneWayKm: 100, isReturn: false, totalKmOverride: null,
      avgKmpl: 12, petrolPricePerLitre: 350, ratePerKm: 43,
      tollOut: 0, tollBack: 0, tollIncluded: true, extraCost: 0,
      manualAmount: 4000,
    });
    expect(result!.totalBill).toBe(4000);
    expect(result!.rent).toBe(4000);
    expect(result!.fuelCost).toBe(2917); // 100/12 x 350
    expect(result!.saving).toBe(1083); // 4000 - 2917
    expect(result!.estimateBill).toBe(4300);
    expect(result!.manualDiff).toBe(-300);
  });

  it("no manual amount = estimate mode, manual fields null", () => {
    const { result } = calcQuoteV2(v2base);
    expect(result!.manualAmount).toBeNull();
    expect(result!.manualDiff).toBeNull();
    expect(result!.effectiveRatePerKm).toBeNull();
    expect(result!.estimateBill).toBe(result!.totalBill);
    expect(result!.estimateRent).toBe(result!.rent);
  });

  it("manual amount must be more than 0", () => {
    expect(calcQuoteV2({ ...v2base, manualAmount: 0 }).result).toBeNull();
    expect(calcQuoteV2({ ...v2base, manualAmount: -5000 }).result).toBeNull();
    expect(calcQuoteV2({ ...v2base, manualAmount: 0 }).errors[0].field).toBe("manualAmount");
  });

  it("no plazas: tollOut/tollBack null -> toll 0, bill is rent alone", () => {
    const { result } = calcQuoteV2({ ...v2base, tollOut: null, tollBack: null });
    expect(result!.toll).toBe(0);
    expect(result!.totalBill).toBe(6000);
    expect(result!.saving).toBe(3750);
  });

  it("tollBack null on return: only tollOut is doubled in km, toll charged once", () => {
    const { result } = calcQuoteV2({ ...v2base, isReturn: true, tollBack: null });
    expect(result!.toll).toBe(250);
    expect(result!.totalBill).toBe(12250);
  });

  // Owner vector (2026-11-11): Chichawatni -> Lahore, rate 43/km, petrol
  // 350/L, avg 12 km/L, 5 plazas x Rs 100 estimate. NOTE on km: the task
  // brief's 472.7 km was the OSRM value; the seed now carries Google Maps
  // 241 km one-way (commit bc1ed7a — owner's order: Google Maps is the most
  // accurate source). These vectors assert the Google Maps numbers.
  it("owner vector, Lahore two-way (Google Maps 241 km): toll 1000, bill 21726, saving 6668", () => {
    const { result, errors } = calcQuoteV2({
      oneWayKm: 241, isReturn: true, totalKmOverride: null,
      avgKmpl: 12, petrolPricePerLitre: 350, ratePerKm: 43,
      tollOut: 500, tollBack: 500, tollIncluded: true, extraCost: 0,
    });
    expect(errors).toEqual([]);
    expect(result!.totalKm).toBe(482);
    expect(result!.fuelLitresDisplay).toBe(40.17);
    expect(result!.fuelCost).toBe(14058);
    expect(result!.rent).toBe(20726);
    expect(result!.toll).toBe(1000);
    expect(result!.totalBill).toBe(21726);
    expect(result!.myCost).toBe(15058); // fuel 14058 + toll 1000
    expect(result!.saving).toBe(6668);
  });

  it("owner vector, Lahore one-way (Google Maps 241 km): toll 500, bill 10863, saving 3334", () => {
    const { result } = calcQuoteV2({
      oneWayKm: 241, isReturn: false, totalKmOverride: null,
      avgKmpl: 12, petrolPricePerLitre: 350, ratePerKm: 43,
      tollOut: 500, tollBack: 500, tollIncluded: true, extraCost: 0,
    });
    expect(result!.totalKm).toBe(241);
    expect(result!.fuelLitresDisplay).toBe(20.08);
    expect(result!.fuelCost).toBe(7029);
    expect(result!.rent).toBe(10363);
    expect(result!.toll).toBe(500);
    expect(result!.totalBill).toBe(10863);
    expect(result!.myCost).toBe(7529); // fuel 7029 + toll 500
    expect(result!.saving).toBe(3334);
  });

  it("validation: missing rate / kmpl / price -> errors, no result; negative toll rejected", () => {
    expect(calcQuoteV2({ ...v2base, ratePerKm: null }).result).toBeNull();
    expect(calcQuoteV2({ ...v2base, avgKmpl: null }).errors.length).toBeGreaterThan(0);
    expect(calcQuoteV2({ ...v2base, petrolPricePerLitre: null }).result).toBeNull();
    expect(calcQuoteV2({ ...v2base, tollOut: -100 }).result).toBeNull();
    expect(calcQuoteV2({ ...v2base, extraCost: -50 }).result).toBeNull();
    expect(calcQuoteV2({ ...v2base, totalKmOverride: 0 }).result).toBeNull();
  });
});

describe("rounding — the Rs 1 trap", () => {
  it("does NOT round litres first: 200/12 x 270 = 4500, not 4501", () => {
    // 16.67 (rounded litres) x 270 = 4500.9 -> 4501. Exact litres give 4500.
    expect(round2(200 / 12)).toBe(16.67);
    expect(calcQuote(base).result!.fuelCost).toBe(4500);
  });
  it("roundPKR is half-up: 0.5 -> 1, 2.5 -> 3", () => {
    expect(roundPKR(0.5)).toBe(1);
    expect(roundPKR(2.5)).toBe(3);
    expect(roundPKR(4500.4)).toBe(4500);
  });
});

describe("validation: empty is not 0", () => {
  it("parseInput: '' -> null, 'abc' -> null, '0' -> 0, ' 270 ' -> 270", () => {
    expect(parseInput("")).toBeNull();
    expect(parseInput("   ")).toBeNull();
    expect(parseInput("abc")).toBeNull();
    expect(parseInput("12a")).toBeNull();
    expect(parseInput("0")).toBe(0);
    expect(parseInput(" 270 ")).toBe(270);
  });
  it("missing km / kmpl / price / rate -> errors, no result", () => {
    expect(calcQuote({ ...base, oneWayKm: null }).result).toBeNull();
    expect(calcQuote({ ...base, avgKmpl: null }).errors.length).toBeGreaterThan(0);
    expect(calcQuote({ ...base, petrolPricePerLitre: null }).result).toBeNull();
  });
  it("zero / negative inputs are rejected, never silently used", () => {
    expect(calcQuote({ ...base, oneWayKm: 0 }).result).toBeNull();
    expect(calcQuote({ ...base, avgKmpl: -5 }).result).toBeNull();
    expect(calcQuote({ ...base, petrolPricePerLitre: 0 }).result).toBeNull();
    expect(calcQuote({ ...base, toll: -100 }).result).toBeNull();
  });
  it("huge inputs do not crash and stay finite", () => {
    const { result } = calcQuote({ ...base, oneWayKm: 100000, ratePerKm: 100000 });
    expect(Number.isFinite(result!.customerRent)).toBe(true);
    expect(result!.customerRent).toBe(100000 * 200000);
  });
});

describe("settlement test vector (spec)", () => {
  it("income 50000, fuel 12000, other 3000 -> net 35000; 30% -> driver 10500, owner 24500", () => {
    const r = calcSettlement({ income: 50000, tripFuel: 12000, tripToll: 0, carExpensesAllowable: 3000, driverPct: 30 });
    expect(r.allowableExpenses).toBe(15000);
    expect(r.net).toBe(35000);
    expect(r.driverShare).toBe(10500);
    expect(r.ownerShare).toBe(24500);
  });
  it("percent applies to NET, never gross: 30% of 50000 would be 15000 (wrong)", () => {
    const r = calcSettlement({ income: 50000, tripFuel: 12000, tripToll: 3000, carExpensesAllowable: 0, driverPct: 30 });
    expect(r.driverShare).toBe(10500); // 30% of 35000 net, not 15000
  });
  it("driver + owner === net exactly (property test, 200 random nets/pcts)", () => {
    for (let i = 0; i < 200; i++) {
      const net = Math.floor(Math.random() * 200001) - 50000;
      const pct = Math.floor(Math.random() * 101);
      const r = calcSettlement({ income: Math.max(net, 0) + 10000, tripFuel: 10000, tripToll: 0, carExpensesAllowable: 0, driverPct: pct });
      // rebuild the same net via income-fuel: net = income-10000
      expect(r.driverShare + r.ownerShare).toBe(r.net);
    }
  });
  it("negative net: warning, driver share 0 by default, owner absorbs loss", () => {
    const r = calcSettlement({ income: 5000, tripFuel: 12000, tripToll: 0, carExpensesAllowable: 0, driverPct: 30 });
    expect(r.net).toBe(-7000);
    expect(r.negativeNetWarning).toBe(true);
    expect(r.driverShare).toBe(0);
    expect(r.ownerShare).toBe(-7000);
  });
  it("odd-rupee split never leaks 1 PKR: net 35001 at 30% -> 10500 + 24501", () => {
    const r = calcSettlement({ income: 45001, tripFuel: 10000, tripToll: 0, carExpensesAllowable: 0, driverPct: 30 });
    expect(r.net).toBe(35001);
    expect(r.driverShare).toBe(10500); // round(10500.3)
    expect(r.ownerShare).toBe(24501);
    expect(r.driverShare + r.ownerShare).toBe(35001);
  });
});

describe("manual settlement (owner's hisaab, 2026-11-11)", () => {
  it("(a) owner example: total 20000, fuel 5000 -> saving 15000; 40% -> driver 6000, owner 9000", () => {
    const r = calcManualSettlement({ total: 20000, fuel: 5000, other: null, saving: null, driverPct: 40 });
    expect(r!.saving).toBe(15000);
    expect(r!.savingTyped).toBe(false);
    expect(r!.driverShare).toBe(6000);
    expect(r!.ownerShare).toBe(9000);
    expect(r!.driverShare + r!.ownerShare).toBe(15000);
  });
  it("(b) saving typed directly, no total: saving 15000, 40% -> driver 6000, owner 9000", () => {
    const r = calcManualSettlement({ total: null, fuel: null, other: null, saving: 15000, driverPct: 40 });
    expect(r!.saving).toBe(15000);
    expect(r!.savingTyped).toBe(true);
    expect(r!.driverShare).toBe(6000);
    expect(r!.ownerShare).toBe(9000);
  });
  it("(c) spec vector: total 50000, fuel 12000, other 3000 -> saving 35000; 30% -> driver 10500, owner 24500", () => {
    const r = calcManualSettlement({ total: 50000, fuel: 12000, other: 3000, saving: null, driverPct: 30 });
    expect(r!.expenses).toBe(15000);
    expect(r!.saving).toBe(35000);
    expect(r!.driverShare).toBe(10500);
    expect(r!.ownerShare).toBe(24500);
  });
  it("(d) % change re-computes: same saving 15000 at 30% -> driver 4500, owner 10500", () => {
    const r = calcManualSettlement({ total: null, fuel: null, other: null, saving: 15000, driverPct: 30 });
    expect(r!.driverShare).toBe(4500);
    expect(r!.ownerShare).toBe(10500);
  });
  it("typed saving wins over computed: total 20000, fuel 5000, saving typed 14000 -> saving 14000", () => {
    const r = calcManualSettlement({ total: 20000, fuel: 5000, other: null, saving: 14000, driverPct: 40 });
    expect(r!.saving).toBe(14000);
    expect(r!.savingTyped).toBe(true);
    expect(r!.driverShare).toBe(5600);
    expect(r!.ownerShare).toBe(8400);
  });
  it("floor split never leaks 1 PKR: saving 10001 at 30% -> driver 3000, owner 7001", () => {
    const r = calcManualSettlement({ total: null, fuel: null, other: null, saving: 10001, driverPct: 30 });
    expect(r!.driverShare).toBe(3000); // floor(3000.3), owner is the remainder
    expect(r!.ownerShare).toBe(7001);
    expect(r!.driverShare + r!.ownerShare).toBe(10001);
  });
  it("driver + owner === saving exactly (property test, 200 random savings/pcts)", () => {
    for (let i = 0; i < 200; i++) {
      const saving = Math.floor(Math.random() * 100001);
      const pct = Math.floor(Math.random() * 101);
      const r = calcManualSettlement({ total: null, fuel: null, other: null, saving, driverPct: pct });
      expect(r!.driverShare + r!.ownerShare).toBe(saving);
    }
  });
  it("negative saving: warning, driver 0, owner absorbs the loss", () => {
    const r = calcManualSettlement({ total: 5000, fuel: 12000, other: null, saving: null, driverPct: 30 });
    expect(r!.saving).toBe(-7000);
    expect(r!.negativeSavingWarning).toBe(true);
    expect(r!.driverShare).toBe(0);
    expect(r!.ownerShare).toBe(-7000);
  });
  it("no total and no typed saving -> null (nothing to compute from)", () => {
    expect(calcManualSettlement({ total: null, fuel: 5000, other: null, saving: null, driverPct: 40 })).toBeNull();
  });
  it("empty period (nothing typed at all) -> Rs 0, not null (H7)", () => {
    const r = calcManualSettlement({ total: null, fuel: null, other: null, saving: null, driverPct: 30 });
    expect(r!.saving).toBe(0);
    expect(r!.driverShare).toBe(0);
    expect(r!.ownerShare).toBe(0);
    expect(r!.expenses).toBe(0);
  });
  it("negative money or pct outside 0..100 -> null", () => {
    expect(calcManualSettlement({ total: -100, fuel: null, other: null, saving: null, driverPct: 40 })).toBeNull();
    expect(calcManualSettlement({ total: null, fuel: null, other: null, saving: 15000, driverPct: 101 })).toBeNull();
  });
});

describe("settlement prefill — petrol fills are fuel (2026-12-03)", () => {
  // Sahiwal return trip (the E2E seed): bill Rs 5,668, trip fuel estimate Rs 2,125.
  const sahiwal = [{ totalQuote: 5668, fuelCost: 2125, toll: 0 }];
  it("petrol fills replace the trip estimate as Fuel, and never land in Other", () => {
    const p = settlementPrefill(sahiwal, [
      { category: "petrol", amount: 5000, allowable: true },
      { category: "oil", amount: 1000, allowable: true },
    ]);
    expect(p.income).toBe(5668);
    expect(p.fuel).toBe(5000); // actual fill, not the 2125 estimate
    expect(p.petrolFuel).toBe(5000);
    expect(p.other).toBe(1000); // oil only — the petrol 5000 is NOT in Other
  });
  it("no petrol fill: Fuel falls back to the trip fuel estimate", () => {
    const p = settlementPrefill(sahiwal, [{ category: "oil", amount: 1000, allowable: true }]);
    expect(p.fuel).toBe(2125);
    expect(p.petrolFuel).toBe(0);
    expect(p.other).toBe(1000);
  });
  it("a non-allowable petrol fill does not count as fuel", () => {
    const p = settlementPrefill(sahiwal, [{ category: "petrol", amount: 5000, allowable: false }]);
    expect(p.fuel).toBe(2125);
    expect(p.petrolFuel).toBe(0);
    expect(p.other).toBe(0);
  });
  it("toll stays in Other; multiple fills add up", () => {
    const p = settlementPrefill(
      [{ totalQuote: 10000, fuelCost: 3000, toll: 940 }],
      [
        { category: "petrol", amount: 4000, allowable: true },
        { category: "petrol", amount: 2000, allowable: true },
      ],
    );
    expect(p.fuel).toBe(6000);
    expect(p.other).toBe(940); // toll only
  });
});

describe("self-drive settlement (2026-12-03)", () => {
  it("pct 0: driverShare 0, ownerShare the full saving — same formula, no second one", () => {
    const r = calcManualSettlement({ total: 20000, fuel: 5000, other: null, saving: null, driverPct: 0 });
    expect(r!.saving).toBe(15000);
    expect(r!.driverShare).toBe(0);
    expect(r!.ownerShare).toBe(15000);
  });
  it("typed saving at pct 0: driver 0, owner the typed saving", () => {
    const r = calcManualSettlement({ total: null, fuel: null, other: null, saving: 15000, driverPct: 0 });
    expect(r!.driverShare).toBe(0);
    expect(r!.ownerShare).toBe(15000);
  });
});

describe("double-count guard", () => {
  it("same trip in two settlements is flagged", () => {
    const dupes = findDoubleCountedIds([
      { tripIds: ["t1", "t2"], expenseIds: ["e1"] },
      { tripIds: ["t2", "t3"], expenseIds: ["e2"] },
    ]);
    expect(dupes).toEqual(["t2"]);
  });
  it("clean settlements return no dupes", () => {
    expect(findDoubleCountedIds([
      { tripIds: ["t1"], expenseIds: ["e1"] },
      { tripIds: ["t2"], expenseIds: ["e2"] },
    ])).toEqual([]);
  });
});

describe("haversine sanity check (never a quote value)", () => {
  it("Chichawatni -> Lahore straight line is ~192 km (OSRM road 236 km)", () => {
    const s = haversineKm(30.5354804, 72.6903375, 31.5656822, 74.3141829);
    expect(s).toBeGreaterThan(185);
    expect(s).toBeLessThan(200);
    expect(roadStraightRatio(236.35, s)).toBeGreaterThan(1);
    expect(roadStraightRatio(236.35, s)).toBeLessThan(2);
  });
  it("road km below straight-line km is impossible (ratio < 1)", () => {
    expect(roadStraightRatio(100, 192.48)).toBeLessThan(1);
  });
});

describe("week range Mon-Sun", () => {
  it("2026-11-09 is a Monday -> week is 2026-11-09..2026-11-15", () => {
    const w = weekRangeMonSun(new Date(2026, 10, 9));
    expect(w).toEqual({ start: "2026-11-09", end: "2026-11-15" });
  });
  it("2026-11-15 is a Sunday -> same week", () => {
    const w = weekRangeMonSun(new Date(2026, 10, 15));
    expect(w).toEqual({ start: "2026-11-09", end: "2026-11-15" });
  });
});
