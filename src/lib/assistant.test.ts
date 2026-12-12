import { describe, expect, it } from "vitest";
import { handleHelperMessage, resolveHelperAction, createHelperContext, HELPER_CHIPS, type HelperData } from "./assistant";
import type { ExpenseRow, SettlementRow, SettingsRow, TripRow } from "./db";
import type { Place, SeedRoute } from "./routes";
import benchMock from "../../scripts/bench/mock-data.json";
import realPlaces from "../../public/data/places.json";
import realRoutes from "../../public/data/routes-seed.json";

function place(over: Partial<Place> = {}): Place {
  return {
    id: "lahore", name: "Lahore", aliases: [], category: "city",
    lat: 31.5, lon: 74.35, source: "seed", fetched_at: "2026-11-09", ...over,
  } as Place;
}

function seedRoute(over: Partial<SeedRoute> = {}): SeedRoute {
  return {
    id: "chichawatni--lahore", from: "chichawatni", to: "lahore", km: 241,
    duration_min: 180, straight_km: 200, road_straight_ratio: 1.2, source: "OSRM",
    engine: "osrm", profile: "car", fetched_at: "2026-11-09", verified_km: null,
    verified_source: null, deviation_pct: null,
    tolls: { plazas: [], totalOut: 470, totalBack: 470, asOf: "2026-07-10", source: "NHA" },
    ...over,
  } as SeedRoute;
}

/** Seed data for the smart offline helper: 4 places, 2 routes. */
function seed(): Pick<HelperData, "places" | "routes"> {
  return {
    places: [
      place({ id: "chichawatni", name: "Chichawatni", lat: 30.53, lon: 72.7 }),
      place({ id: "lahore", name: "Lahore" }),
      place({ id: "multan", name: "Multan", lat: 30.18, lon: 71.47 }),
      place({ id: "sahiwal", name: "Sahiwal", lat: 30.67, lon: 73.1 }),
      place({ id: "faisalabad", name: "Faisalabad", lat: 31.42, lon: 73.08 }),
    ],
    routes: [
      seedRoute(),
      seedRoute({ id: "chichawatni--multan", from: "chichawatni", to: "multan", km: 138, tolls: { plazas: [], totalOut: null, totalBack: null, asOf: null, source: null } }),
    ],
  };
}

function settlement(over: Partial<SettlementRow> = {}): SettlementRow {
  return {
    id: "s1", createdAt: "2026-11-23T10:00:00.000Z", startDate: "2026-11-21", endDate: "2026-11-23",
    carId: null, driverName: "Hamza", driverPct: 40, income: 21666, tripFuel: 12934, tripToll: 940,
    carExpensesAllowable: 0, allowableExpenses: 0, net: 10000, driverShare: 4000, ownerShare: 6000,
    tripIds: ["t1"], expenseIds: [],
    snapshot: { income: 21666, tripFuel: 12934, tripToll: 0, carExpensesAllowable: 0, driverPct: 40 },
    sourceChangedSinceSaved: false, totalDeal: 21666, ...over,
  } as SettlementRow;
}

function trip(over: Partial<TripRow> = {}): TripRow {
  return {
    id: "t1", date: "2026-11-22", carId: "", carName: "", fromId: "chichawatni", fromName: "Chichawatni",
    toId: "lahore", toName: "Lahore", oneWayKm: 241, isReturn: true, totalKm: 482, kmOverridden: false,
    routeSource: "OSRM", avgKmpl: 12, petrolPricePerLitre: 322, ratePerKm: 43, flatRent: null,
    toll: 940, other: 0, billTollToCustomer: true, fuelLitres: 40.17, fuelCost: 12934,
    customerRent: 20726, totalQuote: 21666, estimatedSaving: 7792, note: "",
    createdAt: "2026-11-22T10:00:00.000Z", updatedAt: "2026-11-22T10:00:00.000Z", ...over,
  } as TripRow;
}

function settings(over: Partial<SettingsRow> = {}): SettingsRow {
  return {
    id: "app", petrolPricePerLitre: 322, petrolPriceSetOn: "2026-11-21", petrolStaleDays: 7,
    driverPct: 40, defaultCarId: null, lastBackupAt: null, persistenceGranted: null,
    ratePerKm: 43, ratePerKmSetOn: "2026-11-13", avgKmpl: 12, avgKmplSetOn: "2026-11-13",
    carGivenOn: "2026-10-24",
    odoGivenKm: 100000, odoLatestKm: 100482, odoLatestSetOn: "2026-11-23", ...over,
  } as SettingsRow;
}

function expense(over: Partial<ExpenseRow> = {}): ExpenseRow {
  return {
    id: "x1", date: "2026-11-22", carId: "", carName: "", category: "oil", amount: 500,
    allowable: true, note: "Oil", createdAt: "2026-11-22T10:00:00.000Z", ...over,
  } as ExpenseRow;
}

function data(over: Partial<HelperData> = {}): HelperData {
  return {
    trips: [trip(), trip({ id: "t2", toId: "multan", toName: "Multan", totalKm: 276, totalQuote: 12000, estimatedSaving: 4000 })],
    expenses: [] as ExpenseRow[],
    settlements: [settlement()],
    settings: settings(),
    syncStatus: "",
    ...over,
  };
}

describe("helper questions (2026-11-24)", () => {
  it("summary chip question answers from live data", () => {
    const a = handleHelperMessage("saving summary batao", data());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Rs 6,000");
    expect(a.text).toContain("Rs 21,666");
    expect(a.text).toContain("Rs 4,000");
  });

  it("driver question: paid + pending (un-split)", () => {
    const a = handleHelperMessage("driver ko kitna dena hai", data());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Driver paid so far: Rs 4,000");
    expect(a.text).toContain("Rs 4,000");
  });

  it("pending question lists the open trip", () => {
    const a = handleHelperMessage("pending trips kitni hain", data());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Not settled yet: 1 trip(s)");
    expect(a.text).toContain("Multan");
    expect(a.text).toContain("Rs 12,000");
  });

  it("rate question uses the odometer when readings exist", () => {
    const a = handleHelperMessage("rate kitna laga", data());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Rs 45/km");
    expect(a.text).toContain("Rs 43/km");
  });

  it("rate question falls back to the latest trip without readings", () => {
    const d = data({ settings: settings({ odoGivenKm: null, odoLatestKm: null }) });
    const a = handleHelperMessage("rate kitna laga", d);
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Latest trip's rate: Rs 45/km");
  });

  it("petrol question shows price + date + OGRA label", () => {
    const a = handleHelperMessage("petrol price kya hai", data({ settings: settings({ petrolPriceSource: "oilprices.pk" }) }));
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Rs 322/L");
    expect(a.text).toContain("2026-11-21");
    expect(a.text).toContain("OGRA rate");
  });

  it("bill question answers from the last trip to that place", () => {
    const a = handleHelperMessage("Lahore ka bill kitna", data());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Rs 21,666");
    expect(a.text).toContain("Rs 7,792");
  });

  it("unknown question offers the 3 closest things it can answer", () => {
    const a = handleHelperMessage("kuch ajeeb sawal xyz", data());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Samajh nahi aaya");
    expect(a.text).toContain('"saving summary batao"');
    expect(a.text).toContain('"driver ko kitna dena hai"');
    expect(a.text).toContain('"Lahore ka bill kitna"');
    expect(handleHelperMessage("", data()).type).toBe("unknown");
  });

  it("chips cover the main questions", () => {
    const keys = HELPER_CHIPS.map((c) => c.key);
    for (const k of ["summary", "driver", "pending", "rate", "petrol"]) expect(keys).toContain(k);
  });
});

describe("helper commands (2026-11-24)", () => {
  it("trip add parses from/to/km/rate", () => {
    const a = handleHelperMessage("trip add karo Chichawatni se Jhang 100 km rate 43", data());
    expect(a).toEqual({ type: "addTrip", from: "Chichawatni", to: "Jhang", km: 100, rate: 43 });
  });

  it("trip add without a rate uses the remembered rate", () => {
    const a = handleHelperMessage("trip add karo Chichawatni se Jhang 100 km", data());
    expect(a).toEqual({ type: "addTrip", from: "Chichawatni", to: "Jhang", km: 100, rate: 43 });
  });

  it("trip add without km or a place asks plainly", () => {
    expect(handleHelperMessage("trip add karo rate 43", data()).type).toBe("answer");
    expect(handleHelperMessage("trip add karo 100 km rate 43", data()).type).toBe("answer");
  });

  it("trip add with no average/petrol set points at the Quote screen", () => {
    const d = data({ settings: settings({ avgKmpl: null, petrolPricePerLitre: null }) });
    const a = handleHelperMessage("trip add karo Chichawatni se Jhang 100 km rate 43", d);
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Quote screen");
  });

  it("expense add parses amount + category", () => {
    const a = handleHelperMessage("expense 500 oil", data());
    expect(a).toEqual({ type: "addExpense", amount: 500, category: "oil", note: "Oil" });
  });

  it("delete trip: one match returns the action, none says so, two ask which", () => {
    const one = handleHelperMessage("Lahore wali trip delete karo", data({ trips: [trip()] }));
    expect(one.type).toBe("deleteTrip");
    if (one.type === "deleteTrip") expect(one.describe).toContain("Rs 21,666");
    const none = handleHelperMessage("Quetta wali trip delete karo", data());
    expect(none.type).toBe("answer");
    const two = handleHelperMessage("Multan wali trip delete karo", data({ trips: [trip({ id: "t2", toName: "Multan" }), trip({ id: "t3", toName: "Multan", date: "2026-11-23" })] }));
    expect(two.type).toBe("askWhich");
    if (two.type !== "askWhich") return;
    expect(two.matches).toHaveLength(2);
    const resolved = resolveHelperAction(two.pending, "t3", data({ trips: [trip({ id: "t2", toName: "Multan" }), trip({ id: "t3", toName: "Multan", date: "2026-11-23" })] }));
    expect(resolved.type).toBe("deleteTrip");
    if (resolved.type === "deleteTrip") expect(resolved.id).toBe("t3");
  });

  it("edit trip parses the place + field", () => {
    const a = handleHelperMessage("Lahore wali trip edit karo rate 45", data({ trips: [trip()] }));
    expect(a).toEqual({ type: "editTrip", id: "t1", patch: { ratePerKm: 45 }, describe: "Chichawatni → Lahore: rate 43 → 45" });
  });
});

describe("helper questions, expanded (2026-11-25)", () => {
  it("trip count: settled vs pending, Roman Urdu + English", () => {
    for (const q of ["kitni trips hain", "how many trips are there"]) {
      const a = handleHelperMessage(q, data());
      expect(a.type).toBe("answer");
      if (a.type !== "answer") continue;
      expect(a.text).toContain("Total trips: 2. Settled: 1, pending: 1.");
    }
  });

  it("longest and shortest trip", () => {
    const long = handleHelperMessage("sab se lambi trip konsi hai", data());
    expect(long.type).toBe("answer");
    if (long.type === "answer") {
      expect(long.text).toContain("Sab se lambi trip: Chichawatni → Lahore, 482 km");
      expect(long.text).toContain("Rs 21,666");
    }
    const short = handleHelperMessage("sab se chhoti trip batao", data());
    expect(short.type).toBe("answer");
    if (short.type === "answer") {
      expect(short.text).toContain("Sab se chhoti trip: Chichawatni → Multan, 276 km");
    }
  });

  it("latest trip, with settled status", () => {
    const d = data({ trips: [trip(), trip({ id: "t2", toId: "multan", toName: "Multan", totalKm: 276, totalQuote: 12000, estimatedSaving: 4000, createdAt: "2026-11-23T10:00:00.000Z" })] });
    const a = handleHelperMessage("aakhri trip batao", d);
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Aakhri trip: Chichawatni → Multan");
    expect(a.text).toContain("Hisab baaki hai");
    const eng = handleHelperMessage("last trip", d);
    expect(eng.type).toBe("answer");
    if (eng.type === "answer") expect(eng.text).toContain("Aakhri trip: Chichawatni → Multan");
  });

  it("trip search by place name, and bare place name", () => {
    const a = handleHelperMessage("Lahore ki trip", data());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Latest trip: Chichawatni → Lahore");
    expect(a.text).toContain("Rs 21,666");
    expect(a.text).toContain("Hisab ho gaya");
    const b = handleHelperMessage("Multan trip", data());
    expect(b.type).toBe("answer");
    if (b.type === "answer") expect(b.text).toContain("Hisab baaki hai");
    const c = handleHelperMessage("Multan", data());
    expect(c.type).toBe("answer");
    if (c.type === "answer") expect(c.text).toContain("Latest trip: Chichawatni → Multan");
  });

  it("petrol last-updated question", () => {
    const a = handleHelperMessage("petrol kab update hua", data());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("21 Nov 2026");
    expect(a.text).toContain("Rs 322/L");
  });

  it("settlement lookup by driver name, by date, and count", () => {
    const byName = handleHelperMessage("Hamza ki settlement batao", data());
    expect(byName.type).toBe("answer");
    if (byName.type === "answer") {
      expect(byName.text).toContain("Hamza");
      expect(byName.text).toContain("Rs 21,666");
      expect(byName.text).toContain("Rs 4,000");
    }
    const byDate = handleHelperMessage("settlement 2026-11-22", data());
    expect(byDate.type).toBe("answer");
    if (byDate.type === "answer") expect(byDate.text).toContain("Hamza");
    const byDate2 = handleHelperMessage("settlement 22 Nov 2026", data());
    expect(byDate2.type).toBe("answer");
    if (byDate2.type === "answer") expect(byDate2.text).toContain("Hamza");
    const none = handleHelperMessage("settlement 2026-11-10", data());
    expect(none.type).toBe("answer");
    if (none.type === "answer") expect(none.text).toContain("koi settlement nahi hai");
    const count = handleHelperMessage("kitni settlements hain", data());
    expect(count.type).toBe("answer");
    if (count.type === "answer") expect(count.text).toContain("Settlements: 1.");
  });

  it("expense totals: all, by category, biggest, none", () => {
    const exps = [
      expense({ id: "x1", category: "oil", amount: 500, note: "Oil", date: "2026-11-22" }),
      expense({ id: "x2", category: "maintenance", amount: 1000, note: "Servicing", date: "2026-11-22" }),
      expense({ id: "x3", category: "oil", amount: 300, note: "Oil top up", date: "2026-11-23" }),
    ];
    const d = data({ expenses: exps });
    const total = handleHelperMessage("total kharcha kitna hai", d);
    expect(total.type).toBe("answer");
    if (total.type === "answer") {
      expect(total.text).toContain("Total kharcha: Rs 1,800 (3 expense(s))");
      expect(total.text).toContain("Maintenance Rs 1,000");
      expect(total.text).toContain("Oil Rs 800");
    }
    const cat = handleHelperMessage("oil par kitna kharcha", d);
    expect(cat.type).toBe("answer");
    if (cat.type === "answer") expect(cat.text).toContain("Oil par kharcha: Rs 800 (2 expense(s))");
    const big = handleHelperMessage("sab se bara kharcha konsa hai", d);
    expect(big.type).toBe("answer");
    if (big.type === "answer") {
      expect(big.text).toContain("Sab se bara kharcha: Maintenance");
      expect(big.text).toContain("Rs 1,000");
    }
    const none = handleHelperMessage("total kharcha kitna hai", data({ expenses: [] }));
    expect(none.type).toBe("answer");
    if (none.type === "answer") expect(none.text).toContain("Abhi koi kharcha nahi hai");
  });

  it("total deal vs intended rate: better and worse", () => {
    const better = handleHelperMessage("total deal kitni hui", data());
    expect(better.type).toBe("answer");
    if (better.type !== "answer") return;
    expect(better.text).toContain("Total deal: Rs 21,666 on 482 km");
    expect(better.text).toContain("Rs 45/km");
    expect(better.text).toContain("Rs 940 better than intended");
    const worse = handleHelperMessage(
      "total deal kitni hui",
      data({ settlements: [settlement({ totalDeal: 19280, income: 19280, net: 8000, driverShare: 3200, ownerShare: 4800 })] }),
    );
    expect(worse.type).toBe("answer");
    if (worse.type === "answer") {
      expect(worse.text).toContain("Rs 40/km");
      expect(worse.text).toContain("Rs 1,446 less than intended");
    }
  });

  it("driver baaki: estimate from pending saving, chip still answers paid", () => {
    const a = handleHelperMessage("driver ko kitna dena baaki hai", data());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Rs 4,000");
    expect(a.text).toContain("Rs 1,600");
    const chip = handleHelperMessage("driver ko kitna dena hai", data());
    expect(chip.type).toBe("answer");
    if (chip.type === "answer") expect(chip.text).toContain("Driver paid so far: Rs 4,000");
  });

  it("owner keeps and car-given date", () => {
    const owner = handleHelperMessage("mera hissa kitna hai", data());
    expect(owner.type).toBe("answer");
    if (owner.type === "answer") {
      expect(owner.text).toContain("Owner keeps (aapka hissa): Rs 6,000");
      expect(owner.text).toContain("Rs 21,666");
    }
    const car = handleHelperMessage("gari kab mili thi", data());
    expect(car.type).toBe("answer");
    if (car.type === "answer") expect(car.text).toContain("24 Oct 2026");
  });

  it("average km/L, and average rate goes to the rate answer", () => {
    const avg = handleHelperMessage("average kitna hai", data());
    expect(avg.type).toBe("answer");
    if (avg.type === "answer") expect(avg.text).toContain("Average: 12 km/L");
    const rate = handleHelperMessage("average rate kitna hai", data());
    expect(rate.type).toBe("answer");
    if (rate.type === "answer") expect(rate.text).toContain("Actual rate Rs 45/km");
  });

  it("fuel and toll on a trip", () => {
    const fuel = handleHelperMessage("Lahore trip ka fuel kitna laga", data());
    expect(fuel.type).toBe("answer");
    if (fuel.type === "answer") {
      expect(fuel.text).toContain("40.17 L");
      expect(fuel.text).toContain("Rs 12,934");
    }
    const toll = handleHelperMessage("Lahore ka toll kitna hai", data());
    expect(toll.type).toBe("answer");
    if (toll.type === "answer") {
      expect(toll.text).toContain("Toll — Chichawatni → Lahore");
      expect(toll.text).toContain("Rs 940");
    }
  });

  it("greeting alone, and greeting + question falls through", () => {
    const g = handleHelperMessage("salam", data());
    expect(g.type).toBe("answer");
    if (g.type === "answer") expect(g.text).toContain("Walaikum salam");
    const gq = handleHelperMessage("salam, saving batao", data());
    expect(gq.type).toBe("answer");
    if (gq.type === "answer") expect(gq.text).toContain("Saving so far");
  });

  it("help question lists what it can do", () => {
    for (const q of ["tum kya kar sakte ho", "help"]) {
      const a = handleHelperMessage(q, data());
      expect(a.type).toBe("answer");
      if (a.type !== "answer") continue;
      expect(a.text).toContain("saving");
      expect(a.text).toContain("trip");
    }
  });

  it("bill synonyms: kiraya and bare bill", () => {
    for (const q of ["Lahore ka kiraya kitna", "Lahore bill"]) {
      const a = handleHelperMessage(q, data());
      expect(a.type).toBe("answer");
      if (a.type !== "answer") continue;
      expect(a.text).toContain("Rs 21,666");
    }
  });

  it("fallback picks nearest intents by keyword overlap", () => {
    const a = handleHelperMessage("hamza", data());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Samajh nahi aaya");
    expect(a.text).toContain('"driver ko kitna dena hai"');
    const b = handleHelperMessage("hisab aur kuch", data());
    expect(b.type).toBe("answer");
    if (b.type === "answer") expect(b.text).toContain('"saving summary batao"');
  });
});

describe("helper commands, expanded (2026-11-25)", () => {
  it("comma and Rs/rupay numbers parse", () => {
    const a = handleHelperMessage("expense 5,000 oil", data());
    expect(a).toEqual({ type: "addExpense", amount: 5000, category: "oil", note: "Oil" });
    const b = handleHelperMessage("expense Rs 500 oil", data());
    expect(b).toEqual({ type: "addExpense", amount: 500, category: "oil", note: "Oil" });
    const c = handleHelperMessage("trip add karo Chichawatni se Jhang 1,000 km rate 43", data());
    expect(c).toEqual({ type: "addTrip", from: "Chichawatni", to: "Jhang", km: 1000, rate: 43 });
  });

  it("delete and edit synonyms: khatam karo, update karo", () => {
    const del = handleHelperMessage("Lahore wali trip khatam karo", data({ trips: [trip()] }));
    expect(del.type).toBe("deleteTrip");
    const edit = handleHelperMessage("trip update karo Lahore rate 45", data({ trips: [trip()] }));
    expect(edit).toEqual({ type: "editTrip", id: "t1", patch: { ratePerKm: 45 }, describe: "Chichawatni → Lahore: rate 43 → 45" });
  });

  it("bare new-trip phrasing is an add, a past-tense statement is not", () => {
    const add = handleHelperMessage("nayi trip Jhang 100 km rate 43", data());
    expect(add).toEqual({ type: "addTrip", from: "Chichawatni", to: "Jhang", km: 100, rate: 43 });
    const stmt = handleHelperMessage("Lahore trip 482 km thi", data());
    expect(stmt.type).toBe("answer");
    if (stmt.type === "answer") expect(stmt.text).toContain("Rs 21,666");
  });
});

describe("helper, smart offline v2 (2026-11-25) — the screenshot cases", () => {
  const noTrips = () => data({ trips: [], ...seed() });

  it("greeting variants: kasa ho / kaise ho / kya haal hai, and shukriya", () => {
    for (const q of ["kasa ho", "kaise ho", "kya haal hai", "kese ho"]) {
      const a = handleHelperMessage(q, data());
      expect(a.type).toBe("answer");
      if (a.type === "answer") expect(a.text).toContain("Main theek hoon");
    }
    const t = handleHelperMessage("shukriya", data());
    expect(t.type).toBe("answer");
    if (t.type === "answer") expect(t.text).toContain("Koi baat nahi");
  });

  it("screenshot case: 'lahore k bil' computes the bill with no saved trip", () => {
    const a = handleHelperMessage("lahore k bil", noTrips());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("482 km");
    expect(a.text).toContain("Rs 21,666");
    expect(a.text).toContain("Rs 7,792");
  });

  it("screenshot case: 'Lahore ka bill kitna' computes the bill with no saved trip", () => {
    const a = handleHelperMessage("Lahore ka bill kitna", noTrips());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Rs 21,666");
    expect(a.text).toContain("Rs 7,792");
  });

  it("screenshot case: 'lahore ka bill bnao rs43 k hisab sa' parses the rate", () => {
    const a = handleHelperMessage("lahore ka bill bnao rs43 k hisab sa", noTrips());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Rs 21,666");
    const other = handleHelperMessage("Lahore ka bill bnao rate 45", noTrips());
    expect(other.type).toBe("answer");
    if (other.type === "answer") {
      expect(other.text).toContain("Rs 22,630");
      expect(other.text).toContain("Rs 45/km");
    }
  });

  it("one-way vs return: 'one way' halves the km and the toll", () => {
    const a = handleHelperMessage("Lahore ka bill one way", noTrips());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("241 km");
    expect(a.text).toContain("Rs 10,833");
  });

  it("fuzzy place: 'Lahor' still finds Lahore", () => {
    const a = handleHelperMessage("Lahor ka bill kitna", noTrips());
    expect(a.type).toBe("answer");
    if (a.type === "answer") expect(a.text).toContain("Rs 21,666");
  });

  it("bare place with no saved trip gets its computed bill", () => {
    const a = handleHelperMessage("Lahore", noTrips());
    expect(a.type).toBe("answer");
    if (a.type === "answer") expect(a.text).toContain("Rs 21,666");
  });

  it("place with no route says so; near-miss place asks if it was meant", () => {
    const a = handleHelperMessage("Sahiwal ka bill kitna", noTrips());
    expect(a.type).toBe("answer");
    if (a.type === "answer") expect(a.text).toContain("Sahiwal ki road km mere paas nahi hai");
    const b = handleHelperMessage("Faislabad ka bill kitna", noTrips());
    expect(b.type).toBe("answer");
    if (b.type === "answer") expect(b.text).toContain("kya tumhara matlab Faisalabad tha");
  });

  it("follow-ups remember the last bill: fuel, saving, toll", () => {
    const ctx = createHelperContext();
    const bill = handleHelperMessage("Lahore ka bill kitna", noTrips(), ctx);
    expect(bill.type).toBe("answer");
    const fuel = handleHelperMessage("fuel kitna", noTrips(), ctx);
    expect(fuel.type).toBe("answer");
    if (fuel.type === "answer") {
      expect(fuel.text).toContain("40.17 L");
      expect(fuel.text).toContain("Rs 12,934");
    }
    const saving = handleHelperMessage("saving kitni", noTrips(), ctx);
    expect(saving.type).toBe("answer");
    if (saving.type === "answer") expect(saving.text).toContain("Lahore ki saving Rs 7,792 hai");
    const toll = handleHelperMessage("toll kitna", noTrips(), ctx);
    expect(toll.type).toBe("answer");
    if (toll.type === "answer") expect(toll.text).toContain("Toll — Lahore: Rs 940");
  });

  it("rate from the message when no rate is remembered; asks when none exists", () => {
    const d = data({ trips: [], settings: settings({ ratePerKm: null }), ...seed() });
    const a = handleHelperMessage("Lahore ka bill rate 45", d);
    expect(a.type).toBe("answer");
    if (a.type === "answer") expect(a.text).toContain("Rs 22,630");
    const b = handleHelperMessage("Lahore ka bill kitna", d);
    expect(b.type).toBe("answer");
    if (b.type === "answer") expect(b.text).toContain("Rate pata nahi");
  });

  it("user route override wins over the seed km (tolls stay from the seed)", () => {
    const d = data({
      trips: [], ...seed(),
      routeOverrides: [{ routeId: "chichawatni--lahore", fromId: "chichawatni", fromName: "Chichawatni", toId: "lahore", toName: "Lahore", km: 250, source: "User override", deleted: false, updatedAt: "2026-11-25T00:00:00.000Z" }],
    });
    const a = handleHelperMessage("Lahore ka bill kitna", d);
    expect(a.type).toBe("answer");
    if (a.type === "answer") {
      expect(a.text).toContain("500 km");
      expect(a.text).toContain("Rs 22,440");
    }
  });

  it("bill without average/petrol still gives rent + toll", () => {
    const d = data({ trips: [], settings: settings({ avgKmpl: null, petrolPricePerLitre: null }), ...seed() });
    const a = handleHelperMessage("Lahore ka bill kitna", d);
    expect(a.type).toBe("answer");
    if (a.type === "answer") {
      expect(a.text).toContain("Rs 21,666");
      expect(a.text).toContain("Fuel aur saving ke liye");
    }
  });

  it("regression: 'kuch ajeeb sawal xyz' is not a place — 'sawal' must not match Jawad", () => {
    const a = handleHelperMessage("kuch ajeeb sawal xyz", noTrips());
    expect(a.type).toBe("answer");
    if (a.type === "answer") expect(a.text).toContain("Samajh nahi aaya");
  });

  it("Multan computes too (toll unknown is said plainly)", () => {
    const a = handleHelperMessage("Multan ka bill kitna", noTrips());
    expect(a.type).toBe("answer");
    if (a.type === "answer") {
      expect(a.text).toContain("276 km");
      expect(a.text).toContain("Rs 11,868");
      expect(a.text).toContain("Toll ka fare abhi verify nahi");
    }
  });
});

describe("helper v3 (2026-11-27) — benchmark fixes + teach mode", () => {
  const noTrips = () => data({ trips: [], ...seed() });

  it("benchmark #04: 'Sumry btao' answers the summary (fuzzy length guard fix)", () => {
    const a = handleHelperMessage("Sumry btao", data());
    expect(a.type).toBe("answer");
    if (a.type === "answer") expect(a.text).toContain("Saving so far");
    const b = handleHelperMessage("sumry batao", data());
    expect(b.type).toBe("answer");
    if (b.type === "answer") expect(b.text).toContain("Saving so far");
  });

  it("benchmark #07: 'hamza ka hisab kitna bacha' answers driver-owed, not the summary", () => {
    const a = handleHelperMessage("hamza ka hisab kitna bacha", data());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Driver ko baaki");
    expect(a.text).toContain("Rs 4,000");
    expect(a.text).not.toContain("Saving so far");
  });

  it("benchmark #19: 'Lahore ka bill nahi kitna' is not a bill — Roman Urdu unknown", () => {
    const a = handleHelperMessage("Lahore ka bill nahi kitna", data());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Samajh nahi aaya");
    expect(a.text).not.toContain("Rs 21,666");
    const b = handleHelperMessage("Lahore ka bill nhi kitna", data());
    expect(b.type).toBe("answer");
    if (b.type === "answer") expect(b.text).toContain("Samajh nahi aaya");
  });

  it("real 'bachat' questions still reach the summary", () => {
    for (const q of ["bachat kitni hai", "saving kitni", "bachat batao"]) {
      const a = handleHelperMessage(q, data());
      expect(a.type).toBe("answer");
      if (a.type === "answer") expect(a.text).toContain("Saving so far");
    }
    // "mera hissa kitna bacha" has no driver name, so it is not
    // driver-owed — it still reaches the summary, which carries the
    // owner-keeps figure.
    const owner = handleHelperMessage("mera hissa kitna bacha", data());
    expect(owner.type).toBe("answer");
    if (owner.type === "answer") {
      expect(owner.text).toContain("Saving so far");
      expect(owner.text).not.toContain("Driver ko baaki");
    }
  });

  it("unknown answer is Roman Urdu and carries the teach question", () => {
    const a = handleHelperMessage("kuch ajeeb sawal xyz", data());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Samajh nahi aaya");
    expect(a.text).toContain('"saving summary batao"');
    expect(a.teach).toBe("kuch ajeeb sawal xyz");
    expect(a.text).not.toContain("I didn't understand");
  });

  it("'Kea?' repeats the last answer; with no last answer it is unknown", () => {
    const ctx = createHelperContext();
    ctx.lastAnswer = "Lahore (ana-jana): 482 km, bill Rs 21,666.";
    for (const q of ["Kea?", "kya?", "kia?"]) {
      const a = handleHelperMessage(q, data(), ctx);
      expect(a.type).toBe("answer");
      if (a.type === "answer") expect(a.text).toBe("Lahore (ana-jana): 482 km, bill Rs 21,666.");
    }
    const fresh = handleHelperMessage("Kea?", data(), createHelperContext());
    expect(fresh.type).toBe("answer");
    if (fresh.type === "answer") expect(fresh.text).toContain("Samajh nahi aaya");
  });

  it("teach mode: a taught answer is returned for the same and a close phrasing", () => {
    const taught = [{
      id: "ta1", question: "train kr skta ho khud ko", answer: "Nahi — main seekh nahi sakta, sirf yaad rakhta hoon.",
      createdAt: "2026-11-27T10:00:00.000Z", updatedAt: "2026-11-27T10:00:00.000Z",
    }];
    const d = data({ taughtAnswers: taught });
    const exact = handleHelperMessage("Train kr skta ho khud ko?", d);
    expect(exact.type).toBe("answer");
    if (exact.type === "answer") expect(exact.text).toBe("Nahi — main seekh nahi sakta, sirf yaad rakhta hoon.");
    // Close phrasing, different spelling ("kar sakta" vs "kr skta").
    const close = handleHelperMessage("train kar sakta ho khud ko", d);
    expect(close.type).toBe("answer");
    if (close.type === "answer") expect(close.text).toBe("Nahi — main seekh nahi sakta, sirf yaad rakhta hoon.");
    // An unrelated question is NOT hijacked by the taught row.
    const other = handleHelperMessage("saving kitni", d);
    expect(other.type).toBe("answer");
    if (other.type === "answer") expect(other.text).toContain("Saving so far");
    // A taught answer wins over negation for that same question.
    const neg = handleHelperMessage("Lahore ka bill nahi kitna", data({
      taughtAnswers: [{
        id: "ta2", question: "lahore ka bill nahi kitna", answer: "Bill nahi poochna — seedha 'Lahore ka bill kitna' likho.",
        createdAt: "2026-11-27T10:00:00.000Z", updatedAt: "2026-11-27T10:00:00.000Z",
      }],
    }));
    expect(neg.type).toBe("answer");
    if (neg.type === "answer") expect(neg.text).toContain("seedha 'Lahore ka bill kitna' likho");
  });

  it("regression: 'kuch ajeeb sawal xyz' is still not a place (v2 rule holds)", () => {
    const a = handleHelperMessage("kuch ajeeb sawal xyz", noTrips());
    expect(a.type).toBe("answer");
    if (a.type === "answer") expect(a.text).toContain("Samajh nahi aaya");
  });
});

describe("helper v4 (2026-12-03) — petrol + food categories, self-drive mode", () => {
  const selfData = (over: Partial<HelperData> = {}) =>
    data({ settings: settings({ drivingMode: "self", selfModeSince: "2026-12-03" }), ...over });

  it("add expense parses petrol and food (khana/food)", () => {
    expect(handleHelperMessage("expense 5000 petrol", data())).toEqual({ type: "addExpense", amount: 5000, category: "petrol", note: "Petrol" });
    expect(handleHelperMessage("expense 200 khana", data())).toEqual({ type: "addExpense", amount: 200, category: "food", note: "Food" });
    expect(handleHelperMessage("expense 300 food", data())).toEqual({ type: "addExpense", amount: 300, category: "food", note: "Food" });
  });

  it("category questions: petrol / khana / food totals, and the total breakdown lists them", () => {
    const d = data({
      expenses: [
        expense({ id: "x1", category: "petrol", amount: 5000, note: "Petrol", date: "2026-11-22" }),
        expense({ id: "x2", category: "food", amount: 200, note: "Khana", date: "2026-11-22" }),
        expense({ id: "x3", category: "oil", amount: 800, note: "Oil", date: "2026-11-22" }),
      ],
    });
    const petrol = handleHelperMessage("petrol par kitna kharcha", d);
    expect(petrol.type).toBe("answer");
    if (petrol.type === "answer") expect(petrol.text).toContain("Petrol par kharcha: Rs 5,000 (1 expense(s))");
    const khana = handleHelperMessage("khana par kitna kharcha", d);
    expect(khana.type).toBe("answer");
    if (khana.type === "answer") expect(khana.text).toContain("Food par kharcha: Rs 200 (1 expense(s))");
    const food = handleHelperMessage("food par kitna kharcha", d);
    expect(food.type).toBe("answer");
    if (food.type === "answer") expect(food.text).toContain("Food par kharcha: Rs 200 (1 expense(s))");
    const total = handleHelperMessage("total kharcha kitna hai", d);
    expect(total.type).toBe("answer");
    if (total.type === "answer") {
      expect(total.text).toContain("Total kharcha: Rs 6,000 (3 expense(s))");
      expect(total.text).toContain("Petrol Rs 5,000");
      expect(total.text).toContain("Food Rs 200");
    }
  });

  it("self mode: 'driver ko kitna dena hai' never claims self-era trips are owed", () => {
    const a = handleHelperMessage("driver ko kitna dena hai", selfData());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("Driver paid so far: Rs 4,000");
    expect(a.text).toContain("khud hisab hai");
  });

  it("self mode: driver-era pending trips still report the old pending amount", () => {
    // t2 (Multan, 2026-11-22) is before selfModeSince 2026-12-03 — driver era.
    const a = handleHelperMessage("driver ko kitna dena baaki hai", selfData());
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("purana hisab");
    expect(a.text).toContain("Rs 1,600"); // 40% of the pending Rs 4,000 saving
  });

  it("self mode: no driver-era pending trips — plainly says no driver is owed", () => {
    // t2 moved to the self era (after the switch date).
    const d = selfData({ trips: [trip(), trip({ id: "t2", toId: "multan", toName: "Multan", totalKm: 276, totalQuote: 12000, estimatedSaving: 4000, date: "2026-12-05" })] });
    const a = handleHelperMessage("driver ko kitna dena baaki hai", d);
    expect(a.type).toBe("answer");
    if (a.type !== "answer") return;
    expect(a.text).toContain("kisi driver ko kuch dena baaki nahi hai");
    const b = handleHelperMessage("hamza ka hisab kitna bacha", d);
    expect(b.type).toBe("answer");
    if (b.type === "answer") expect(b.text).toContain("kisi driver ko kuch dena baaki nahi hai");
  });

  it("regression: 'train kr skta ho khud ko' is unknown — 'kar' must not fuzzy-match 'car'/'kab'", () => {
    // "kar" is the Roman Urdu verb "do" (in nearly every imperative) and
    // one edit from both "car" and "kab" — without the FUZZY_STOP entry
    // it answered the car-given date. The real car question still works.
    const a = handleHelperMessage("train kr skta ho khud ko", data());
    expect(a.type).toBe("answer");
    if (a.type === "answer") expect(a.text).toContain("Samajh nahi aaya");
    const car = handleHelperMessage("gari kab mili thi", data());
    expect(car.type).toBe("answer");
    if (car.type === "answer") expect(car.text).toContain("24 Oct 2026");
  });
});

describe("helper vs expanded seed (22,512 places, 2026-12-06)", () => {
  // Same data the bench runner uses: mock trips/settlements/settings +
  // the REAL seed places/routes. The mock-only seed above cannot see
  // these regressions — with 5 places no ordinary word collides with
  // a village name; with 22,512 places every ordinary word does.
  const realData = (): HelperData => ({
    ...(benchMock as any),
    places: realPlaces as any,
    routes: realRoutes as any,
    routeOverrides: [],
  }) as HelperData;

  it("ordinary sentences suggest no place: the 5 reported cases are unknown + teachable", () => {
    for (const q of ["Nahi, seekh nahi sakta", "hoon", "bas", "sawal", "train kr skta ho khud ko"]) {
      const a = handleHelperMessage(q, realData(), createHelperContext());
      expect(a.type).toBe("answer");
      if (a.type !== "answer") continue;
      expect(a.text).toContain("Samajh nahi aaya");
      expect(a.text).not.toContain("ana-jana");
      expect(a.text).not.toContain("kya tumhara matlab");
      expect(a.teach).toBeTruthy();
    }
  });
  it("gibberish unknowns still trigger teach mode", () => {
    for (const q of ["kuch ajeeb sawal xyz", "zxqv jklm"]) {
      const a = handleHelperMessage(q, realData(), createHelperContext());
      expect(a.type).toBe("answer");
      if (a.type !== "answer") continue;
      expect(a.text).toContain("Samajh nahi aaya");
      expect(a.teach).toBeTruthy();
    }
  });
  it("real bill questions still work: fuzzy city, exact place, expense and car-given", () => {
    const d = realData();
    const ctx = createHelperContext();
    const lahore = handleHelperMessage("Lahor ka bill kitna", d, ctx);
    expect(lahore.type).toBe("answer");
    if (lahore.type === "answer") expect(lahore.text).toContain("Rs 21,666");
    const faisalabad = handleHelperMessage("Faislabad ka bill kitna", d, createHelperContext());
    expect(faisalabad.type).toBe("answer");
    if (faisalabad.type === "answer") {
      expect(faisalabad.text).toContain("Faisalabad");
      expect(faisalabad.text).not.toContain("Bilal");
    }
    const bare = handleHelperMessage("Lahore", d, createHelperContext());
    expect(bare.type).toBe("answer");
    if (bare.type === "answer") expect(bare.text).toContain("Latest trip");
    const kharcha = handleHelperMessage("total kharcha kitna hai", d, createHelperContext());
    expect(kharcha.type).toBe("answer");
    if (kharcha.type === "answer") expect(kharcha.text).toContain("Total kharcha: Rs 5,500");
    const bara = handleHelperMessage("sab se bara kharcha konsa hai", d, createHelperContext());
    expect(bara.type).toBe("answer");
    if (bara.type === "answer") expect(bara.text).toContain("Sab se bara kharcha: Tyre");
    const car = handleHelperMessage("gari kab mili thi", d, createHelperContext());
    expect(car.type).toBe("answer");
    if (car.type === "answer") expect(car.text).toContain("24 Oct 2026");
  });
  it("a typo'd village still answers when the question shows place intent", () => {
    const a = handleHelperMessage("Saml ka bill kitna", realData(), createHelperContext());
    expect(a.type).toBe("answer");
    if (a.type === "answer") expect(a.text).toContain("Samal");
  });
  it("a bare typo'd village with no intent is unknown, not a random bill", () => {
    const a = handleHelperMessage("Saml", realData(), createHelperContext());
    expect(a.type).toBe("answer");
    if (a.type === "answer") expect(a.text).toContain("Samajh nahi aaya");
  });
});
