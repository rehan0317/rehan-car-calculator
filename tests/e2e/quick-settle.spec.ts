import { test, expect, type Page } from "@playwright/test";
import { gotoClean, expectNoHorizontalScroll } from "./helpers";

/** Quick settle on the Trips card — "Mark settled — hisab ho gaya" /
 *  "Undo — mark not settled" — and the period-aware Summary unsettled
 *  strip. Live since 12 Dec 2026 (gh-pages 416e3bb); source recovered
 *  13 Dec 2026. */

interface SeedOpts { selfMode?: boolean; withSettlement?: boolean; pendingDate?: string; drivers?: Array<{ name: string; pct: number }> }

async function seed(page: Page, o: SeedOpts = {}) {
  await page.evaluate((o: SeedOpts) => new Promise<void>((resolve, reject) => {
    const req = indexedDB.open("car-calculator");
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(["settings", "trips", "settlements", "drivers"], "readwrite");
      tx.objectStore("settings").put({
        id: "app", petrolPricePerLitre: 322, petrolPriceSetOn: "2026-11-21", petrolStaleDays: 7,
        driverPct: 40, defaultCarId: null, lastBackupAt: null, persistenceGranted: null,
        ratePerKm: 43, ratePerKmSetOn: "2026-11-13", avgKmpl: 12, avgKmplSetOn: "2026-11-13",
        carGivenOn: "2026-10-24", drivingMode: o.selfMode ? "self" : "driver", selfModeSince: o.selfMode ? "2026-11-01" : null,
      });
      const trip = (id: string, to: string, km: number, bill: number, saving: number, date: string) => ({
        id, date, carId: "", carName: "",
        fromId: "chichawatni", fromName: "Chichawatni", toId: `manual-${to.toLowerCase()}`, toName: to,
        oneWayKm: km, isReturn: false, totalKm: km, kmOverridden: true, routeSource: "Manual entry",
        avgKmpl: 12, petrolPricePerLitre: 322, ratePerKm: 43, flatRent: null,
        toll: 0, other: 0, billTollToCustomer: true,
        fuelLitres: 23, fuelCost: bill - saving, customerRent: bill, totalQuote: bill,
        estimatedSaving: saving, note: "",
        createdAt: "2026-11-22T10:00:00.000Z", updatedAt: "2026-11-22T10:00:00.000Z",
        tollPlazas: [], tollIncluded: true, extraCost: 0,
      });
      tx.objectStore("trips").put(trip("t1", "Lahore", 482, 21666, 7792, "2026-11-22"));
      tx.objectStore("trips").put(trip("t2", "Multan", 276, 12000, 4000, o.pendingDate ?? "2026-11-22"));
      if (o.withSettlement !== false) {
        tx.objectStore("settlements").put({
          id: "s1", createdAt: "2026-11-23T10:00:00.000Z", carId: null,
          startDate: "2026-11-21", endDate: "2026-11-23",
          driverName: "Hamza", driverPct: 40, income: 21666, tripFuel: 13874, tripToll: 0,
          carExpensesAllowable: 0, allowableExpenses: 13874, net: 7792, driverShare: 3116, ownerShare: 4676,
          totalDeal: 21666, savingTyped: false, updatedAt: "2026-11-23T10:00:00.000Z",
          snapshot: { income: 21666, tripFuel: 13874, tripToll: 0, carExpensesAllowable: 0, driverPct: 40, totalDeal: 21666, fuelExpense: 13874, otherExpense: 0, savingTyped: false, saving: 7792 },
          sourceChangedSinceSaved: false, tripIds: ["t1"], expenseIds: [],
        });
      }
      for (const d of o.drivers ?? []) tx.objectStore("drivers").put({ id: `d-${d.name}`, name: d.name, defaultPct: d.pct, createdAt: "2026-11-01T00:00:00.000Z" });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  }), o);
  await page.reload();
  await expect(page.getByTestId("from-input")).toHaveValue("Chichawatni", { timeout: 30_000 });
}

const tab = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

test("Mark settled splits with the driver, Summary picks it up; Undo — mark not settled takes it back", async ({ page }) => {
  await gotoClean(page);
  await seed(page);
  await tab(page, "Trips");
  const multan = page.locator(".trip-card", { hasText: "Multan" }).first();
  const lahore = page.locator(".trip-card", { hasText: "Lahore" }).first();
  // Trip settled inside a full settlement: no button, says how to undo.
  await expect(lahore.getByTestId("trip-mark-settled")).toHaveCount(0);
  await expect(lahore.getByTestId("trip-mark-unsettled")).toHaveCount(0);
  await expect(lahore).toContainText("Settled in a settlement — to undo, delete that settlement in Settlement → History.");
  // Pending trip: the big button with its saving line.
  const btn = multan.getByTestId("trip-mark-settled");
  await expect(btn).toContainText("Mark settled — hisab ho gaya");
  await expect(btn).toContainText("Saving Rs 4,000 splits with the driver, owner share joins Summary");
  await expectNoHorizontalScroll(page);
  await btn.click();
  await expect(page.getByTestId("toast")).toContainText("Hisab ho gaya — settled with Hamza (40%). Owner keeps Rs 2,400, driver Rs 1,600 — now in Summary.");
  await expect(multan.locator(".badge-ok")).toHaveText("Settled");
  await expect(multan.getByTestId("trip-mark-settled")).toHaveCount(0);
  await expect(multan.getByTestId("trip-mark-unsettled")).toHaveText("Undo — mark not settled");

  // Survives a reload (stored in Dexie as a settlement).
  await page.reload();
  await tab(page, "Trips");
  await expect(page.locator(".trip-card", { hasText: "Multan" }).first().getByTestId("trip-mark-unsettled")).toBeVisible();

  // Summary: nothing pending, owner share added to Owner keeps.
  await tab(page, "Summary");
  await expect(page.getByTestId("summary-pending")).toHaveCount(0);
  // Driver paid = 3,116 (full settlement) + 1,600 (quick settle).
  await expect(page.getByTestId("summary-result")).toContainText("Rs 4,716");
  await expect(page.getByTestId("summary-hero")).toContainText("Owner keeps Rs 7,076");
  // It is a real settlement in History.
  await tab(page, "Settlement");
  await expect(page.locator(".settlement-card", { hasText: "Rs 2,400" }).first()).toBeAttached(); // inside the History fold

  // Undo — mark not settled.
  await tab(page, "Trips");
  const m2 = page.locator(".trip-card", { hasText: "Multan" }).first();
  await m2.getByTestId("trip-mark-unsettled").click();
  await expect(page.getByTestId("undo-snackbar")).toContainText("Marked not settled · Multan");
  await expect(m2.locator(".badge")).toHaveText("Not settled");
  await expect(m2.getByTestId("trip-mark-settled")).toBeVisible();
  await tab(page, "Summary");
  const pend = page.getByTestId("summary-pending");
  await expect(pend).toContainText("Not settled yet (1 trip)");
  await expect(pend).toContainText("Rs 4,000");
  await expect(page.getByTestId("summary-hero")).toContainText("Owner keeps Rs 4,676");
});

test("Snackbar UNDO after mark-not-settled puts the quick settlement back", async ({ page }) => {
  await gotoClean(page);
  await seed(page);
  await tab(page, "Trips");
  const multan = page.locator(".trip-card", { hasText: "Multan" }).first();
  await multan.getByTestId("trip-mark-settled").click();
  await multan.getByTestId("trip-mark-unsettled").click();
  await page.getByTestId("undo-btn").click();
  await expect(multan.getByTestId("trip-mark-unsettled")).toBeVisible({ timeout: 10_000 });
  await expect(multan.locator(".badge-ok")).toHaveText("Settled");
});

test("No driver known yet: asks to name the driver on the Settlement screen", async ({ page }) => {
  await gotoClean(page);
  await seed(page, { withSettlement: false });
  await tab(page, "Trips");
  await page.locator(".trip-card", { hasText: "Multan" }).first().getByTestId("trip-mark-settled").click();
  await expect(page.getByTestId("toast")).toContainText("Driver hisab: name the driver once on the Settlement screen first — then Mark settled can split the saving.");
  await expect(page.locator(".trip-card", { hasText: "Multan" }).first().getByTestId("trip-mark-settled")).toBeVisible();
});

test("Saved driver with his default % is used when no settlement names one", async ({ page }) => {
  await gotoClean(page);
  await seed(page, { withSettlement: false, drivers: [{ name: "Bilal", pct: 25 }] });
  await tab(page, "Trips");
  await page.locator(".trip-card", { hasText: "Multan" }).first().getByTestId("trip-mark-settled").click();
  await expect(page.getByTestId("toast")).toContainText("settled with Bilal (25%). Owner keeps Rs 3,000, driver Rs 1,000");
});

test("Khud hisab (self-drive): whole saving joins Summary", async ({ page }) => {
  await gotoClean(page);
  await seed(page, { selfMode: true });
  await tab(page, "Trips");
  const multan = page.locator(".trip-card", { hasText: "Multan" }).first();
  await expect(multan.getByTestId("trip-mark-settled")).toContainText("Saving Rs 4,000 joins Summary");
  await multan.getByTestId("trip-mark-settled").click();
  await expect(page.getByTestId("toast")).toContainText("Hisab ho gaya — settled. Saving Rs 4,000 is now in Summary.");
  await expect(multan.getByTestId("trip-mark-unsettled")).toBeVisible();
});

test("Summary unsettled strip is period-aware: Rs 0 in this period + how many sit outside", async ({ page }) => {
  await gotoClean(page);
  await seed(page, { pendingDate: "2025-01-05" });
  await tab(page, "Summary");
  const pend = page.getByTestId("summary-pending");
  await expect(pend).toContainText("Not settled yet (1 trip)");
  await expect(pend).toContainText("Unsettled trips · Bill");
  await expect(pend).toContainText("1 · Rs 12,000");
  await expect(pend).toContainText("276 km");
  await expect(pend).toContainText("Trips tab → Mark settled, or the Settlement screen");
  await page.getByTestId("summary-period").getByRole("button", { name: "This month" }).click();
  await expect(pend).toContainText("Not settled yet");
  await expect(pend).toContainText("Rs 0 in this period");
  await expect(page.getByTestId("summary-pending-outside")).toHaveText("+ 1 more unsettled trip outside this period — pick All to see it.");
  await expectNoHorizontalScroll(page);
});
