import { test, expect, type Page } from "@playwright/test";
import { gotoClean, setRates, expectNoHorizontalScroll } from "./helpers";

/** Odometer round (2026-11-24): meter readings → total km / deal / rate
 *  in Summary; pending trips ("Not settled yet") in Trips + Summary;
 *  per-trip and per-settlement rates. */

async function seed(page: Page, withPending: boolean) {
  await page.evaluate((withPending: boolean) => new Promise<void>((resolve, reject) => {
    const req = indexedDB.open("car-calculator");
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(["settings", "trips", "settlements"], "readwrite");
      tx.objectStore("settings").put({
        id: "app", petrolPricePerLitre: 322, petrolPriceSetOn: "2026-11-21", petrolStaleDays: 7,
        driverPct: 40, defaultCarId: null, lastBackupAt: null, persistenceGranted: null,
        ratePerKm: 43, ratePerKmSetOn: "2026-11-13",
        avgKmpl: 12, avgKmplSetOn: "2026-11-13",
        carGivenOn: "2026-10-24",
        odoGivenKm: 100000, odoLatestKm: 100482, odoLatestSetOn: "2026-11-23",
      });
      const trip = (id: string, to: string, km: number, bill: number, saving: number) => ({
        id, date: "2026-11-22", carId: "", carName: "",
        fromId: "chichawatni", fromName: "Chichawatni", toId: `manual-${to.toLowerCase()}`, toName: to,
        oneWayKm: km, isReturn: false, totalKm: km, kmOverridden: true, routeSource: "Manual entry",
        avgKmpl: 12, petrolPricePerLitre: 322, ratePerKm: 43, flatRent: null,
        toll: 0, other: 0, billTollToCustomer: true,
        fuelLitres: 40.17, fuelCost: 12934, customerRent: bill, totalQuote: bill,
        estimatedSaving: saving, note: "",
        createdAt: "2026-11-22T10:00:00.000Z", updatedAt: "2026-11-22T10:00:00.000Z",
        tollPlazas: [], tollIncluded: true, extraCost: 0,
      });
      tx.objectStore("trips").put(trip("t1", "Lahore", 482, 21666, 7792));
      if (withPending) tx.objectStore("trips").put(trip("t2", "Multan", 276, 12000, 4000));
      tx.objectStore("settlements").put({
        id: "s1", createdAt: "2026-11-23T10:00:00.000Z", carId: null,
        startDate: "2026-11-21", endDate: "2026-11-23",
        driverName: "Hamza", driverPct: 40, income: 21666, tripFuel: 12934, tripToll: 0,
        carExpensesAllowable: 0, allowableExpenses: 0, net: 10000, driverShare: 4000, ownerShare: 6000,
        totalDeal: 21666, savingTyped: false, updatedAt: "2026-11-23T10:00:00.000Z",
        snapshot: { income: 21666, tripFuel: 12934, tripToll: 0, carExpensesAllowable: 0, driverPct: 40, totalDeal: 21666, fuelExpense: 12934, otherExpense: 0, savingTyped: false, saving: 10000 },
        sourceChangedSinceSaved: false, tripIds: ["t1"], expenseIds: [],
      });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  }), withPending);
  await page.reload();
  await expect(page.getByTestId("from-input")).toHaveValue("Chichawatni", { timeout: 30_000 });
}

test("odometer card: 482 km, actual rate Rs 45/km, deal Rs 940 more than intended, saving Rs 6,000 vs Rs 5,436", async ({ page }) => {
  await gotoClean(page);
  await seed(page, false);
  await page.getByRole("button", { name: "Summary", exact: true }).click();
  const card = page.getByTestId("summary-odometer");
  await expect(card).toContainText("482 km");
  await expect(card).toContainText("100,000 → 100,482 km");
  await expect(card).toContainText("Rs 21,666");
  await expect(card).toContainText("Rs 45/km");
  await expect(card).toContainText("Rs 43/km");
  await expect(card).toContainText("Rs 20,726");
  await expect(card).toContainText("Rs 940 more");
  await expect(card).toContainText("Rs 6,000 vs Rs 5,436");
  await expectNoHorizontalScroll(page);
});

test("pending trips: Trips badges Settled / Not settled, Summary pending section, settlement rate", async ({ page }) => {
  await gotoClean(page);
  await seed(page, true);
  await page.getByRole("button", { name: "Trips", exact: true }).click();
  const lahore = page.locator(".trip-card", { hasText: "Lahore" }).first();
  await expect(lahore).toContainText("Settled");
  await expect(lahore).toContainText("Rs 45/km");
  const multan = page.locator(".trip-card", { hasText: "Multan" }).first();
  await expect(multan).toContainText("Not settled");
  await expect(multan).toContainText("Rs 43.5/km");
  await page.getByRole("button", { name: "Summary", exact: true }).click();
  const pend = page.getByTestId("summary-pending");
  await expect(pend).toContainText("Not settled yet (1 trip)");
  await expect(pend).toContainText("Rs 4,000");
  // Live layout since 12 Dec 2026 (unsettled strip): count · bill, then km.
  await expect(pend).toContainText("1 · Rs 12,000");
  await expect(pend).toContainText("276 km");
  await page.getByRole("button", { name: "Settlement", exact: true }).click();
  await expect(page.locator(".settlement-card", { hasText: "Hamza" }).first()).toContainText("Rate Rs 45/km (482 km)");
  await expectNoHorizontalScroll(page);
});

test("odometer readings typed in More land in the Summary card", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByTestId("odo-given").fill("100000");
  await page.getByTestId("odo-given").blur();
  await page.getByTestId("odo-latest").fill("100482");
  await page.getByTestId("odo-latest").blur();
  await page.getByRole("button", { name: "Summary", exact: true }).click();
  const card = page.getByTestId("summary-odometer");
  await expect(card).toContainText("482 km");
  await expect(card).toContainText("100,000 → 100,482 km");
  await expectNoHorizontalScroll(page);
});

test("odometer card without readings shows the plain hint, no numbers", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "Summary", exact: true }).click();
  const card = page.getByTestId("summary-odometer");
  await expect(card).toContainText("Add the meter readings");
  await expect(page.getByTestId("summary-pending")).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test("manual trip saved from Trips shows its rate and Not settled badge", async ({ page }) => {
  await gotoClean(page);
  await setRates(page, "322", "12", "43");
  await page.getByRole("button", { name: "Trips", exact: true }).click();
  await page.getByTestId("manual-trip-to").fill("Jhang");
  await page.getByTestId("manual-trip-km").fill("100");
  await page.getByTestId("manual-trip-save").click();
  const card = page.locator(".trip-card", { hasText: "Jhang" }).first();
  await expect(card).toContainText("Rs 43/km");
  await expect(card).toContainText("Not settled");
  await expectNoHorizontalScroll(page);
});
