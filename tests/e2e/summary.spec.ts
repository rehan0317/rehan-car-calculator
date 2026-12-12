import { test, expect } from "@playwright/test";
import { gotoClean, expectNoHorizontalScroll } from "./helpers";

/** Summary (portfolio) tab (2026-11-23): settlements + expenses in one
 *  place. Big number = OWNER KEEPS (driver paid, what stayed with the
 *  owner) minus the expenses ticked. Run:
 *  npx playwright test tests/e2e/summary.spec.ts --project small360 --project small320 */

async function saveManualSettlement(page: any, driver: string) {
  await page.getByRole("button", { name: "Settlement", exact: true }).click();
  await page.getByTestId("total-deal").fill("20000");
  await page.getByTestId("fuel-expense").fill("3000");
  await page.getByTestId("other-expense").fill("2000");
  // Saving auto-fills from total - expenses.
  await expect(page.getByTestId("saving-input")).toHaveValue("15000");
  await page.getByRole("button", { name: "40%", exact: true }).click();
  await page.getByTestId("driver-name").fill(driver);
  await page.getByTestId("save-settlement").click();
  await expect(page.getByText(/Settlement saved/)).toBeVisible();
}

async function addExpense(page: any, amount: string, note: string) {
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await page.getByTestId("expense-amount").fill(amount);
  await page.getByTestId("expense-note").fill(note);
  await page.getByRole("button", { name: "Save expense", exact: true }).click();
  await expect(page.getByText("Expense saved.")).toBeVisible();
}

test("owner-keeps flow: deal 20000, saving 15000, driver 40% -> owner 9000; tick/untick expenses change the net", async ({ page }) => {
  await gotoClean(page);
  await saveManualSettlement(page, "Summary Driver");
  await addExpense(page, "1000", "Oil change");
  await addExpense(page, "500", "Tyre check");
  await page.getByRole("button", { name: "Summary", exact: true }).click();

  const result = page.getByTestId("summary-result");
  await expect(result).toContainText("Rs 20,000"); // total deal
  await expect(result).toContainText("Rs 15,000"); // settlement saving
  await expect(result).toContainText("Rs 6,000"); // driver paid
  // "Owner keeps" (Rs 9,000 = 15000 - 6000) lives ONLY in the hero strip
  // since the 2026-11-23 dedupe (fix round) — the breakdown has no owner
  // row any more. With both expenses ticked the hero shows 9000 - 1500.
  await expect(result).toContainText("Rs 1,500"); // expenses counted (both ticked)
  await expect(result).toContainText("Rs 7,500"); // net: 9000 - 1500
  const hero = page.getByTestId("summary-hero");
  await expect(hero).toContainText("Rs 7,500");
  await expect(page.getByTestId("summary-counts")).toContainText("1 settlement(s) · 2 expense(s) in period");
  await expect(page.getByText("No settlements saved yet.")).toHaveCount(0);
  await expect(page.getByText("No expenses yet.")).toHaveCount(0);
  await expectNoHorizontalScroll(page);

  // Untick the Rs 500 expense -> counted 1000, net 8000.
  const tyreRow = page.locator('article[data-testid="summary-expense"]', { hasText: "Tyre check" });
  await tyreRow.getByTestId("summary-expense-toggle").uncheck();
  await expect(result).toContainText("Rs 1,000");
  await expect(result).toContainText("Rs 8,000");
  await expect(hero).toContainText("Rs 8,000");
  // The other expense stays ticked.
  const oilRow = page.locator('article[data-testid="summary-expense"]', { hasText: "Oil change" });
  await expect(oilRow.getByTestId("summary-expense-toggle")).toBeChecked();

  // Tick it back on -> counted 1500, net 7500.
  await tyreRow.getByTestId("summary-expense-toggle").check();
  await expect(result).toContainText("Rs 1,500");
  await expect(result).toContainText("Rs 7,500");
  await expect(hero).toContainText("Rs 7,500");

  // Untick BOTH expenses -> the hero shows the bare owner-keeps, Rs 9,000.
  await tyreRow.getByTestId("summary-expense-toggle").uncheck();
  await oilRow.getByTestId("summary-expense-toggle").uncheck();
  await expect(result).toContainText("Rs 0"); // expenses counted: none
  await expect(hero).toContainText("Rs 9,000");
  await tyreRow.getByTestId("summary-expense-toggle").check();
  await oilRow.getByTestId("summary-expense-toggle").check();
  await expect(hero).toContainText("Rs 7,500");

  // Period filter: today's settlement + expenses are in Today, this
  // cycle month, this year and the last 5 years, so the numbers stay the
  // same on every pill.
  await page.getByRole("button", { name: "This month", exact: true }).click();
  await expect(result).toContainText("Rs 7,500");
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(result).toContainText("Rs 7,500");
  await page.getByRole("button", { name: "This year", exact: true }).click();
  await expect(result).toContainText("Rs 7,500");
  await page.getByRole("button", { name: "Last 5 years", exact: true }).click();
  await expect(result).toContainText("Rs 7,500");
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(result).toContainText("Rs 7,500");
  await expectNoHorizontalScroll(page);
});

test("period filter excludes old data: an October settlement + expense vanish in This month / Today, return in This year", async ({ page }) => {
  await gotoClean(page);
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const req = indexedDB.open("car-calculator");
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(["settlements", "expenses"], "readwrite");
      tx.objectStore("settlements").put({
        id: "sum-old-s", createdAt: "2026-10-16T10:00:00.000Z", startDate: "2026-10-12", endDate: "2026-10-15",
        carId: null, driverName: "Old Driver", driverPct: 40, income: 10000, tripFuel: 1000, tripToll: 0,
        carExpensesAllowable: 1000, allowableExpenses: 2000, net: 8000, driverShare: 3200, ownerShare: 4800,
        tripIds: [], expenseIds: [],
        snapshot: { income: 10000, tripFuel: 1000, tripToll: 0, carExpensesAllowable: 1000, driverPct: 40, totalDeal: 10000, fuelExpense: 1000, otherExpense: 1000, savingTyped: false, saving: 8000 },
        sourceChangedSinceSaved: false, totalDeal: 10000, savingTyped: false,
      });
      tx.objectStore("expenses").put({
        id: "sum-old-e", date: "2026-10-15", carId: "", carName: "", category: "other", amount: 2000,
        allowable: true, note: "Old expense", createdAt: "2026-10-15T18:00:00.000Z",
      });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  }));
  await page.reload();
  await expect(page.getByTestId("from-input")).toHaveValue("Chichawatni", { timeout: 30_000 });
  await page.getByRole("button", { name: "Summary", exact: true }).click();

  const result = page.getByTestId("summary-result");
  await expect(result).toContainText("Rs 10,000"); // total deal
  await expect(result).toContainText("Rs 8,000"); // settlement saving
  await expect(result).toContainText("Rs 3,200"); // driver paid
  // "Owner keeps" (Rs 4,800 = 8000 - 3200) lives ONLY in the hero strip
  // since the 2026-11-23 dedupe — the breakdown has no owner row any more.
  await expect(result).toContainText("Rs 2,000"); // expenses counted
  await expect(result).toContainText("Rs 2,800"); // net: 4800 - 2000
  await expect(page.getByTestId("summary-hero")).toContainText("Rs 2,800");
  await expect(page.getByTestId("summary-counts")).toContainText("1 settlement(s) · 1 expense(s) in period");

  await page.getByRole("button", { name: "This month", exact: true }).click();
  await expect(page.getByTestId("summary-counts")).toContainText("0 settlement(s) · 0 expense(s) in period");
  await expect(page.getByText("No settlements saved yet.")).toBeVisible();
  await expect(page.getByText("No expenses yet.")).toBeVisible();
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await expect(page.getByTestId("summary-counts")).toContainText("0 settlement(s) · 0 expense(s) in period");
  // The October data IS in this calendar year, so This year brings it back.
  await page.getByRole("button", { name: "This year", exact: true }).click();
  await expect(page.getByTestId("summary-counts")).toContainText("1 settlement(s) · 1 expense(s) in period");
  await expect(page.getByTestId("summary-hero")).toContainText("Rs 2,800");
  await expectNoHorizontalScroll(page);
});

test("empty states on a clean database", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "Summary", exact: true }).click();
  await expect(page.getByText("No settlements saved yet.")).toBeVisible();
  await expect(page.getByText("No expenses yet.")).toBeVisible();
  const result = page.getByTestId("summary-result");
  await expect(result).toContainText("Rs 0");
  await expect(page.getByTestId("summary-counts")).toContainText("0 settlement(s) · 0 expense(s) in period");
  await expectNoHorizontalScroll(page);
});

test("rename: header shows Rehan Car Calculator", async ({ page }) => {
  await gotoClean(page);
  await expect(page.locator("header h1")).toHaveText("Rehan Car Calculator");
  await expect(page).toHaveTitle(/Rehan Car Calculator/);
  await expectNoHorizontalScroll(page);
});
