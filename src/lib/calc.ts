/**
 * calc.ts — ALL money maths for the car calculator lives here, and ONLY here.
 * Pure module: no UI imports, no Dexie, no Date, no network.
 * Money is whole PKR (integer). Litres are kept exact until the final
 * PKR rounding; round half up only at the final display/stored amount.
 * Empty is NOT 0: every numeric input is `number | null`. NaN is rejected.
 */

// ---------- validation ----------

export type ValidationError = { field: string; message: string };

export function isValidNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Parse a text input strictly. "" / whitespace / garbage -> null (empty, not 0). */
export function parseInput(raw: string): number | null {
  const t = raw.trim();
  if (t === "") return null;
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Round half up to whole PKR. JS Math.round is half-up for positives;
 *  for negatives we round the magnitude (symmetric half-up). */
export function roundPKR(n: number): number {
  if (!Number.isFinite(n)) throw new Error("roundPKR: non-finite input");
  return Math.sign(n) * Math.round(Math.abs(n));
}

/** Round half up to 2 decimals (litres display only). */
export function round2(n: number): number {
  if (!Number.isFinite(n)) throw new Error("round2: non-finite input");
  return Math.sign(n) * Math.round(Math.abs(n) * 100) / 100;
}

// ---------- quote ----------

export interface QuoteInput {
  oneWayKm: number | null;
  isReturn: boolean;
  /** User-typed total km override. Null = use computed oneWay x (return?2:1). */
  totalKmOverride: number | null;
  avgKmpl: number | null;
  petrolPricePerLitre: number | null;
  ratePerKm: number | null;
  /** Flat rent override (Rs). Null = use ratePerKm x totalKm. */
  flatRentOverride: number | null;
  toll: number | null;
  other: number | null;
  /** true = toll is billed to the customer (added to quote total, not an expense). */
  billTollToCustomer: boolean;
}

export interface QuoteResult {
  totalKm: number;
  kmWasOverridden: boolean;
  fuelLitres: number; // exact, unrounded (display with round2)
  fuelLitresDisplay: number;
  fuelCost: number; // whole PKR
  customerRent: number; // whole PKR (rate x km, or flat override)
  otherExpenses: number; // whole PKR: toll (if NOT billed) + other
  tollBilledToCustomer: number; // whole PKR, 0 when toggle off
  totalQuote: number; // whole PKR: customerRent + tollBilledToCustomer
  estimatedSaving: number; // whole PKR: customerRent - fuelCost - otherExpenses
}

export function calcQuote(input: QuoteInput): { result: QuoteResult | null; errors: ValidationError[] } {
  // DEPRECATED (v2): kept for back-compat only — the UI agent replaces its
  // usage with calcQuoteV2 below. v1 convention (toll is an expense unless
  // billed) is superseded by the v2 convention: toll is in BOTH the bill and
  // the owner's cost, so it cancels out of saving. Do not extend this.
  const errors: ValidationError[] = [];
  const req = (v: number | null, field: string, label: string): number | null => {
    if (v === null) { errors.push({ field, message: `${label} is required` }); return null; }
    if (v <= 0) { errors.push({ field, message: `${label} must be more than 0` }); return null; }
    return v;
  };
  const opt = (v: number | null, field: string, label: string): number => {
    if (v === null) return 0;
    if (v < 0) { errors.push({ field, message: `${label} cannot be negative` }); return 0; }
    return v;
  };

  const oneWay = req(input.oneWayKm, "oneWayKm", "One-way km");
  const kmpl = req(input.avgKmpl, "avgKmpl", "Average km per litre");
  const price = req(input.petrolPricePerLitre, "petrolPricePerLitre", "Petrol price per litre");
  const rate = input.flatRentOverride === null ? req(input.ratePerKm, "ratePerKm", "Rate per km") : null;
  if (input.totalKmOverride !== null && input.totalKmOverride <= 0)
    errors.push({ field: "totalKmOverride", message: "Total km must be more than 0" });
  if (input.flatRentOverride !== null && input.flatRentOverride < 0)
    errors.push({ field: "flatRentOverride", message: "Flat rent cannot be negative" });
  if (errors.length > 0 || oneWay === null || kmpl === null || price === null) return { result: null, errors };

  const kmWasOverridden = input.totalKmOverride !== null;
  const totalKm = kmWasOverridden ? (input.totalKmOverride as number) : oneWay * (input.isReturn ? 2 : 1);
  const toll = opt(input.toll, "toll", "Toll");
  const other = opt(input.other, "other", "Other expenses");
  if (errors.length > 0) return { result: null, errors };

  // Fuel: keep litres exact, round ONLY the PKR cost at the end.
  // 200 km / 12 km/L = 16.666... L x Rs 270 = Rs 4,500 exactly.
  // Rounding litres to 16.67 first would give Rs 4,501 — wrong by Rs 1.
  const fuelLitres = totalKm / kmpl;
  const fuelCost = roundPKR(fuelLitres * price);
  const customerRent =
    input.flatRentOverride !== null ? roundPKR(input.flatRentOverride) : roundPKR(rate! * totalKm);
  const tollBilledToCustomer = input.billTollToCustomer ? roundPKR(toll) : 0;
  const otherExpenses = roundPKR((input.billTollToCustomer ? 0 : toll) + other);
  const totalQuote = customerRent + tollBilledToCustomer;
  const estimatedSaving = customerRent - fuelCost - otherExpenses;

  return {
    result: {
      totalKm, kmWasOverridden, fuelLitres, fuelLitresDisplay: round2(fuelLitres),
      fuelCost, customerRent, otherExpenses, tollBilledToCustomer, totalQuote, estimatedSaving,
    },
    errors: [],
  };
}

// ---------- quote v2 (spec section B) ----------

export interface QuoteV2Input {
  oneWayKm: number | null;
  isReturn: boolean;
  /** User-typed total km override. Null = use computed oneWay x (return?2:1). */
  totalKmOverride: number | null;
  avgKmpl: number | null;
  petrolPricePerLitre: number | null;
  ratePerKm: number | null;
  /** One-way toll total (sum of plaza fares out), Rs. Null = no plazas / 0. */
  tollOut: number | null;
  /** Return-leg toll total (sum of plaza fares back), Rs. Null = same as out is NOT assumed — null means 0. */
  tollBack: number | null;
  /** false = toll excluded from every total (bill and cost both drop it). */
  tollIncluded: boolean;
  /** Optional extra owner cost (Rs). Default 0. */
  extraCost?: number | null;
  /** Agreed booking amount (Rs) when the deal closed at a price other
   *  than the estimate. Null/undefined = estimate mode (unchanged). */
  manualAmount?: number | null;
}

export interface QuoteV2Result {
  totalKm: number;
  kmWasOverridden: boolean;
  fuelLitres: number; // exact, unrounded (display with round2)
  fuelLitresDisplay: number;
  fuelCost: number; // whole PKR
  toll: number; // whole PKR actually charged (0 when excluded)
  rent: number; // whole PKR: rate x km, or manualAmount - toll when agreed
  totalBill: number; // whole PKR: rent + toll, or the manual amount itself
  myCost: number; // whole PKR: fuel + toll + extraCost
  saving: number; // whole PKR: totalBill - myCost (can be negative)
  extraCost: number; // whole PKR applied
  /** Agreed booking amount applied, whole PKR; null in estimate mode. */
  manualAmount: number | null;
  /** Estimate before any manual adjustment (rate x km / + toll). */
  estimateRent: number;
  estimateBill: number;
  /** manualAmount - estimateBill; null in estimate mode. */
  manualDiff: number | null;
  /** Agreed rent per km; null in estimate mode. */
  effectiveRatePerKm: number | null;
}

/**
 * calcQuoteV2 — v2 quote formula (spec B), pure.
 *   totalKm  = totalKmOverride ?? oneWayKm x (isReturn ? 2 : 1)
 *   fuelLitres = totalKm / avgKmpl (exact; round PKR only at the end)
 *   fuelCost = roundPKR(fuelLitres x petrolPrice)
 *   rent     = roundPKR(ratePerKm x totalKm)
 *   toll     = tollIncluded ? tollOut + (isReturn ? tollBack : 0) : 0
 *   totalBill = rent + toll
 *   myCost   = fuelCost + toll + extraCost
 *   saving   = totalBill - myCost
 * Convention (spec B + README): toll is paid at the plaza by the owner and
 * recovered in the bill, so it appears in BOTH totalBill and myCost and
 * cancels out of saving — saving is toll-invariant. Exclude removes toll
 * from every total.
 * ASSUMPTION (spec is silent on extraCost): extraCost is an OWNER cost, so
 * it adds to myCost and reduces saving; totalBill is unchanged (rent + toll).
 * MANUAL BOOKING (2026-12-12): when manualAmount is given, the deal closed
 * at that total instead of the estimate — totalBill = manualAmount,
 * rent (agreed) = manualAmount - toll, saving = manualAmount - myCost
 * (fuel/toll/extra unchanged; saving can go negative and is shown as-is).
 * The estimate values ride along so the UI can show the difference.
 * Same { result, errors } shape as v1 calcQuote; empty is NOT 0.
 */
export function calcQuoteV2(input: QuoteV2Input): { result: QuoteV2Result | null; errors: ValidationError[] } {
  const errors: ValidationError[] = [];
  const req = (v: number | null, field: string, label: string): number | null => {
    if (v === null) { errors.push({ field, message: `${label} is required` }); return null; }
    if (v <= 0) { errors.push({ field, message: `${label} must be more than 0` }); return null; }
    return v;
  };
  const opt = (v: number | null, field: string, label: string): number => {
    if (v === null) return 0;
    if (v < 0) { errors.push({ field, message: `${label} cannot be negative` }); return 0; }
    return v;
  };

  const oneWay = req(input.oneWayKm, "oneWayKm", "One-way km");
  const kmpl = req(input.avgKmpl, "avgKmpl", "Average km per litre");
  const price = req(input.petrolPricePerLitre, "petrolPricePerLitre", "Petrol price per litre");
  const rate = req(input.ratePerKm, "ratePerKm", "Rate per km");
  if (input.totalKmOverride !== null && input.totalKmOverride <= 0)
    errors.push({ field: "totalKmOverride", message: "Total km must be more than 0" });
  if (errors.length > 0 || oneWay === null || kmpl === null || price === null || rate === null)
    return { result: null, errors };

  const kmWasOverridden = input.totalKmOverride !== null;
  const totalKm = kmWasOverridden ? (input.totalKmOverride as number) : oneWay * (input.isReturn ? 2 : 1);
  const tollOut = opt(input.tollOut, "tollOut", "Toll out");
  const tollBack = opt(input.tollBack, "tollBack", "Toll back");
  const extraCost = opt(input.extraCost ?? null, "extraCost", "Extra cost");
  const manualRaw = input.manualAmount ?? null;
  if (manualRaw !== null && (!Number.isFinite(manualRaw) || manualRaw <= 0))
    errors.push({ field: "manualAmount", message: "Booking amount must be more than 0" });
  if (errors.length > 0) return { result: null, errors };

  // Fuel: keep litres exact, round ONLY the PKR cost at the end (see v1 note).
  const fuelLitres = totalKm / kmpl;
  const fuelCost = roundPKR(fuelLitres * price);
  const estimateRent = roundPKR(rate * totalKm);
  const toll = input.tollIncluded ? tollOut + (input.isReturn ? tollBack : 0) : 0;
  const estimateBill = estimateRent + toll;
  const myCost = fuelCost + toll + extraCost;
  // Manual booking: the agreed total replaces the estimate bill; fuel,
  // toll and extra cost are untouched, so saving absorbs the whole
  // difference (and can go negative — shown honestly, never clamped).
  const manualAmount = manualRaw !== null ? roundPKR(manualRaw) : null;
  const rent = manualAmount !== null ? manualAmount - toll : estimateRent;
  const totalBill = manualAmount !== null ? manualAmount : estimateBill;
  const saving = totalBill - myCost;

  return {
    result: {
      totalKm, kmWasOverridden, fuelLitres, fuelLitresDisplay: round2(fuelLitres),
      fuelCost, toll, rent, totalBill, myCost, saving, extraCost,
      manualAmount, estimateRent, estimateBill,
      manualDiff: manualAmount !== null ? manualAmount - estimateBill : null,
      effectiveRatePerKm: manualAmount !== null && totalKm > 0 ? rent / totalKm : null,
    },
    errors: [],
  };
}

// ---------- settlement ----------

export interface SettlementInput {
  income: number; // sum of rent collected in period (whole PKR)
  tripFuel: number; // sum of trip fuel costs (whole PKR)
  tripToll: number; // sum of trip tolls counted as expense (whole PKR)
  carExpensesAllowable: number; // sum of car expenses flagged allowable (whole PKR)
  driverPct: number; // 0..100
  /** When net < 0, driver share is 0 by default (owner absorbs the loss). */
  shareLossWithDriver?: boolean;
}

export interface SettlementResult {
  allowableExpenses: number;
  net: number;
  driverShare: number;
  ownerShare: number;
  negativeNetWarning: boolean;
}

export function calcSettlement(input: SettlementInput): SettlementResult {
  const allowableExpenses = input.tripFuel + input.tripToll + input.carExpensesAllowable;
  const net = input.income - allowableExpenses;
  let driverShare: number;
  if (net <= 0 && !input.shareLossWithDriver) {
    driverShare = 0;
  } else {
    driverShare = roundPKR((net * input.driverPct) / 100);
  }
  // Owner is ALWAYS the remainder, so driver + owner === net exactly.
  const ownerShare = net - driverShare;
  return { allowableExpenses, net, driverShare, ownerShare, negativeNetWarning: net < 0 };
}

// ---------- manual settlement (owner's bookkeeping, 2026-11-11) ----------

export interface ManualSettlementInput {
  /** Total deal amount (Rs), optional — the owner may type only the saving. */
  total: number | null;
  /** Fuel expense (Rs), optional. */
  fuel: number | null;
  /** Other expenses (Rs), optional — toll + other car expenses. */
  other: number | null;
  /** Saving typed directly (Rs), optional. When given it WINS over the
   *  computed total − expenses (the owner's typed number is authoritative). */
  saving: number | null;
  /** Driver percent, 0..100. */
  driverPct: number;
}

export interface ManualSettlementResult {
  total: number | null;
  expenses: number; // whole PKR: fuel + other
  saving: number; // whole PKR
  savingTyped: boolean; // true when the saving was typed, not computed
  driverShare: number; // whole PKR
  ownerShare: number; // whole PKR; driver + owner === saving exactly
  negativeSavingWarning: boolean;
}

/**
 * calcManualSettlement — the owner's hisaab.
 *   expenses = (fuel ?? 0) + (other ?? 0)
 *   saving   = typed saving ?? (total !== null ? total − expenses : null)
 *   driver   = saving <= 0 ? 0 : floor(saving × pct / 100)
 *   owner    = saving − driver   (owner is ALWAYS the remainder, so the
 *   two sum to the saving exactly — no rounding gap of even Rs 1)
 * Returns null when there is nothing to compute from (an expense but no
 * total and no typed saving), when any money input is negative, or when
 * pct is outside 0..100. All inputs empty = an empty period = Rs 0 (not
 * null — the old screen showed Rs 0 for an empty period too; H7).
 * Negative saving: driver 0 by default, owner absorbs the loss
 * (same convention as calcSettlement).
 */
export function calcManualSettlement(input: ManualSettlementInput): ManualSettlementResult | null {
  const { total, fuel, other, saving, driverPct } = input;
  if (driverPct < 0 || driverPct > 100) return null;
  for (const v of [total, fuel, other, saving]) {
    if (v !== null && (v < 0 || !Number.isFinite(v))) return null;
  }
  const expenses = roundPKR((fuel ?? 0) + (other ?? 0));
  const savingTyped = saving !== null;
  const computed = total !== null ? roundPKR(total - expenses) : null;
  const finalSaving = savingTyped ? roundPKR(saving as number) : computed;
  if (finalSaving === null) {
    // Empty period (nothing typed at all): Rs 0, not "unknown" — an empty
    // period genuinely settles to zero (the old screen showed Rs 0 here
    // too; H7). Partial input (an expense but no total/saving) stays null:
    // expenses without a deal mean nothing.
    if (total === null && fuel === null && other === null) {
      return { total: null, expenses: 0, saving: 0, savingTyped: false, driverShare: 0, ownerShare: 0, negativeSavingWarning: false };
    }
    return null;
  }
  const driverShare = finalSaving <= 0 ? 0 : Math.floor((finalSaving * driverPct) / 100);
  const ownerShare = finalSaving - driverShare;
  return {
    total, expenses, saving: finalSaving, savingTyped,
    driverShare, ownerShare, negativeSavingWarning: finalSaving < 0,
  };
}

/** Settlement prefill (2026-12-03): what the Settlement screen fills
 *  Total / Fuel / Other from, for the period's unsettled trips and
 *  expenses. Petrol fills are ACTUAL fuel (Fuelio/Drivvo rule: real
 *  fill-ups beat the trip estimate), so when any unsettled petrol
 *  expense exists in the period, Fuel is the sum of the fills, not the
 *  sum of the trip fuel estimates. And a petrol fill is fuel, never
 *  "Other" — it must not also land in Other or the same fuel is
 *  counted twice. The Fuel field stays editable: a typed value always
 *  wins over this prefill (the screen's manualDirty guard). */
export interface SettlementPrefillInput {
  trips: Array<{ totalQuote: number; fuelCost: number; toll: number }>;
  expenses: Array<{ amount: number; allowable: boolean; category: string }>;
}

export interface SettlementPrefill {
  income: number;
  fuel: number;
  other: number;
  /** Sum of the unsettled petrol fills (0 when there are none). */
  petrolFuel: number;
}

export function settlementPrefill(trips: SettlementPrefillInput["trips"], expenses: SettlementPrefillInput["expenses"]): SettlementPrefill {
  const income = trips.reduce((s, t) => s + t.totalQuote, 0);
  const tripFuel = trips.reduce((s, t) => s + t.fuelCost, 0);
  const petrolFuel = expenses
    .filter((x) => x.allowable && x.category === "petrol")
    .reduce((s, x) => s + x.amount, 0);
  const fuel = petrolFuel > 0 ? petrolFuel : tripFuel;
  const other = trips.reduce((s, t) => s + t.toll, 0) +
    expenses.filter((x) => x.allowable && x.category !== "petrol").reduce((s, x) => s + x.amount, 0);
  return { income, fuel, other, petrolFuel };
}

/** Double-count guard: every source row may appear in at most one settlement.
 *  Returns the duplicated IDs (empty = clean). Trip fuel/toll live ONLY on the
 *  trip; car expenses live ONLY in the car-expense table. */
export function findDoubleCountedIds(settlements: Array<{ tripIds: string[]; expenseIds: string[] }>): string[] {
  const seen = new Map<string, number>();
  const dupes: string[] = [];
  for (const s of settlements) {
    for (const id of [...s.tripIds, ...s.expenseIds]) {
      const n = (seen.get(id) ?? 0) + 1;
      seen.set(id, n);
      if (n === 2) dupes.push(id);
    }
  }
  return dupes;
}

/** Haversine (straight-line) distance — SANITY CHECK ONLY, never a quote value.
 *  Road km must be >= straight-line km; flag road/straight ratio above 2.0. */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const p1 = (lat1 * Math.PI) / 180, p2 = (lat2 * Math.PI) / 180;
  const dphi = ((lat2 - lat1) * Math.PI) / 180, dlmb = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dphi / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dlmb / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function roadStraightRatio(roadKm: number, straightKm: number): number | null {
  if (!isValidNumber(roadKm) || !isValidNumber(straightKm) || straightKm <= 0) return null;
  return roadKm / straightKm;
}

/** Week Mon–Sun containing the given date (local), as YYYY-MM-DD strings. */
export function weekRangeMonSun(d: Date): { start: string; end: string } {
  const day = (d.getDay() + 6) % 7; // Mon=0
  const start = new Date(d); start.setDate(d.getDate() - day);
  const end = new Date(start); end.setDate(start.getDate() + 6);
  const fmt = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  return { start: fmt(start), end: fmt(end) };
}
