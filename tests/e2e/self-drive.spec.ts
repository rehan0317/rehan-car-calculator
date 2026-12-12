import { test, expect } from "@playwright/test";
import { gotoClean, quoteSahiwal, expectNoHorizontalScroll } from "./helpers";

/** Self-drive + petrol + food (2026-12-03): the car is with the owner now,
 *  not the driver. Petrol and Food are expense categories; petrol fills
 *  count as settlement Fuel; the Settlement screen has a Driver/Khud
 *  switch and the form collapses. Run:
 *  npx playwright test tests/e2e/self-drive.spec.ts --project small360 --project small320 */

async function addExpenseViaChip(page: any, chip: string, amount: string, note: string) {
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await page.getByTestId(`expense-category-${chip}`).click();
  await page.getByTestId("expense-amount").fill(amount);
  await page.getByTestId("expense-note").fill(note);
  await page.getByRole("button", { name: "Save expense", exact: true }).click();
  await expect(page.getByText("Expense saved.")).toBeVisible();
}

test("petrol chip: expense row shows the derived litres (≈ amount ÷ petrol price)", async ({ page }) => {
  await gotoClean(page);
  await quoteSahiwal(page); // sets petrol 270, kmpl 12, rate 60 (persisted on blur)
  await addExpenseViaChip(page, "petrol", "5000", "Petrol fill");
  const row = page.locator("article.expense-row", { hasText: "Petrol fill" });
  await expect(row).toContainText("petrol");
  await expect(row).toContainText("Rs 5,000");
  // 5000 ÷ 270 = 18.52 L — display-only, prefixed ≈.
  await expect(row).toContainText("≈ 18.52 L");
  await expectNoHorizontalScroll(page);
});

test("food chip: daily stand meal is its own category", async ({ page }) => {
  await gotoClean(page);
  await addExpenseViaChip(page, "food", "200", "Khana");
  const row = page.locator("article.expense-row", { hasText: "Khana" });
  await expect(row).toContainText("food");
  await expect(row).toContainText("Rs 200");
  await expectNoHorizontalScroll(page);
});

test("mode switch driver→self hides the driver fields and saves a Khud settlement (whole saving to owner)", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "Settlement", exact: true }).click();
  // Driver mode by default: driver fields visible, form expanded.
  await expect(page.getByTestId("driver-name")).toBeVisible();
  await expect(page.getByTestId("driver-pct")).toBeVisible();
  await page.getByRole("button", { name: "Khud hisab", exact: true }).click();
  // Khud mode: driver fields gone, form collapsed to its one-line summary.
  await expect(page.getByTestId("driver-name")).toHaveCount(0);
  await expect(page.getByTestId("driver-pct")).toHaveCount(0);
  await expect(page.getByTestId("total-deal")).toHaveCount(0);
  await expect(page.getByTestId("settlement-form-toggle")).toContainText("▸");
  // Expand and settle: total 20000, fuel 5000 -> saving 15000, all owner's.
  await page.getByTestId("settlement-form-toggle").click();
  await expect(page.getByTestId("total-deal")).toBeVisible();
  await page.getByTestId("total-deal").fill("20000");
  await page.getByTestId("fuel-expense").fill("5000");
  await expect(page.getByTestId("saving-input")).toHaveValue("15000");
  const s = page.getByTestId("settlement-result");
  await expect(s).toContainText("Rs 15,000"); // saving
  await expect(s).toContainText("Rs 0"); // driver gets nothing
  await expect(page.getByTestId("save-settlement")).toBeEnabled();
  await page.getByTestId("save-settlement").click();
  await expect(page.getByText(/Settlement saved/)).toBeVisible();
  await page.getByText("History").click();
  const main = page.locator("main");
  await expect(main).toContainText("Khud");
  await expect(main).toContainText("Rs 15,000");
  await expectNoHorizontalScroll(page);
});

test("minimise toggle collapses the form to one line and expands it again", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "Settlement", exact: true }).click();
  const toggle = page.getByTestId("settlement-form-toggle");
  await expect(toggle).toContainText("▾"); // driver mode defaults expanded
  await expect(page.getByTestId("total-deal")).toBeVisible();
  await toggle.click();
  await expect(toggle).toContainText("▸");
  await expect(page.getByTestId("total-deal")).toHaveCount(0);
  // The collapsed line still says what the form holds.
  await expect(toggle).toContainText("Settlement form");
  await toggle.click();
  await expect(toggle).toContainText("▾");
  await expect(page.getByTestId("total-deal")).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test("petrol fill changes the settlement Fuel prefill (actual fill, not the trip estimate)", async ({ page }) => {
  await gotoClean(page);
  await quoteSahiwal(page); // Sahiwal return: bill Rs 5,668, trip fuel estimate Rs 2,125
  await page.getByTestId("save-trip").click();
  await expect(page.getByText(/Trip saved/)).toBeVisible();
  await addExpenseViaChip(page, "petrol", "5000", "Petrol fill");
  await page.getByRole("button", { name: "Settlement", exact: true }).click();
  // Fuel prefill is the actual fill (5000), not the 2125 estimate;
  // Other stays empty — the petrol is never counted as Other.
  await expect(page.getByTestId("total-deal")).toHaveValue("5668");
  await expect(page.getByTestId("fuel-expense")).toHaveValue("5000");
  await expect(page.getByTestId("other-expense")).toHaveValue("");
  // Saving auto-fills 5668 − 5000 = 668; at 30% driver 200, owner 468.
  await expect(page.getByTestId("saving-input")).toHaveValue("668");
  await expect(page.locator("main")).toContainText("Fuel is from your petrol fills (actual)");
  await page.getByRole("button", { name: "30%", exact: true }).click();
  const s = page.getByTestId("settlement-result");
  await expect(s).toContainText("Rs 668");
  await expect(s).toContainText("Rs 200"); // driver gets
  await expect(s).toContainText("Rs 468"); // owner keeps
  await expectNoHorizontalScroll(page);
});
