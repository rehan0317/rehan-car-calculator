import { test, expect } from "@playwright/test";
import { gotoClean, pickTo, setRates, expectNoHorizontalScroll } from "./helpers";

/** UI redesign (2026-11-23, Sample 3 Sunset Coral + Sample 4 Royal
 *  Navy/Gold blend): mini-bill bar, expense chip grid + inline delete
 *  confirm, More screen backup card first. Numbers, labels and testIds
 *  are unchanged — these tests pin the new structure only. */

test.beforeEach(async ({ page }) => {
  await gotoClean(page);
});

test("mini-bill appears when the card is out of view; View scrolls to it", async ({ page }) => {
  await pickTo(page, "Lahore");
  await setRates(page);
  const result = page.getByTestId("quote-result");
  await expect(result).toContainText("Rs 29,860"); // setRates = 270/12/60: rent 28,920 + toll 940
  // Scrolled to the top the card is below the fold: the coral bar shows.
  await page.evaluate(() => window.scrollTo(0, 0));
  const bar = page.getByTestId("mini-bill");
  await expect(bar).toBeVisible();
  await expect(bar).toContainText("Rs 29,860");
  await expect(bar).toContainText("Rs 18,075");
  // View scrolls the card into view and the bar hides itself.
  await bar.getByRole("button", { name: /View/ }).click();
  await expect(result).toBeInViewport();
  await expect(bar).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test("expense chips: Oil chip saves the expense; Petrol + Food chips exist, no Toll chip", async ({ page }) => {
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  const labels = await page.locator(".chip-grid .chip span").allTextContents();
  expect(labels).toEqual(["Maintenance", "Repair", "Oil", "Petrol", "Tyre", "Insurance", "Food", "Other"]);
  await page.getByTestId("expense-amount").fill("4500");
  await page.getByTestId("expense-category-oil").click();
  await expect(page.getByTestId("expense-category-oil")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByText("Expense saved.")).toBeVisible();
  await expect(page.locator("main")).toContainText("Rs 4,500");
  await expectNoHorizontalScroll(page);
});

test("expense delete: one tap deletes, UNDO brings it back, delete again sticks (2026-12-13)", async ({ page }) => {
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await page.getByTestId("expense-amount").fill("2000");
  await page.getByTestId("expense-category-tyre").click();
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByText("Expense saved.")).toBeVisible();
  await expect(page.locator("main")).toContainText("Rs 2,000");

  await page.getByTestId("delete-expense").click();
  await expect(page.getByTestId("undo-snackbar")).toContainText("Expense deleted");
  await expect(page.locator("main")).not.toContainText("Rs 2,000");
  await page.getByTestId("undo-btn").click();
  await expect(page.locator("main")).toContainText("Rs 2,000");
  await expect(page.getByTestId("undo-snackbar")).toHaveCount(0);

  await page.getByTestId("delete-expense").click();
  await expect(page.locator("main")).not.toContainText("Rs 2,000");
  await expectNoHorizontalScroll(page);
});

test("More screen: backup card comes before Saved routes", async ({ page }) => {
  await page.getByRole("button", { name: "More", exact: true }).click();
  // Backup section is closed by default — open it first (its content is
  // what this test asserts; the headers stay in order either way).
  await page.getByTestId("more-backup").click();
  const main = page.locator("main");
  await expect(main).toContainText("Backup & restore");
  await expect(main).toContainText("Last backup: never");
  await expect(main).toContainText("Download backup (JSON)");
  const backupPos = await main.getByText("Backup & restore", { exact: true }).evaluate((el) => el.getBoundingClientRect().top);
  const routesPos = await main.getByText("Saved routes", { exact: true }).evaluate((el) => el.getBoundingClientRect().top);
  expect(backupPos).toBeLessThan(routesPos);
  await expectNoHorizontalScroll(page);
});

test("settlement cycle pill shows the week range; result is a scoreboard", async ({ page }) => {
  await page.getByRole("button", { name: "Settlement", exact: true }).click();
  await page.getByTestId("total-deal").fill("20000");
  await page.getByTestId("fuel-expense").fill("5000");
  await page.getByTestId("other-expense").fill("0");
  await page.getByTestId("driver-name").fill("Cycle Driver");
  await page.getByTestId("driver-pct").fill("40");
  const result = page.getByTestId("settlement-result");
  await expect(result).toContainText("Rs 20,000");
  await expect(result).toContainText("Rs 15,000");
  await expect(result).toContainText("Rs 6,000");
  await expect(result).toContainText("Rs 9,000");
  // The cycle pill shows the current range (en-GB short dates).
  await expect(page.locator(".cycle-pill")).toBeVisible();
  await expect(page.locator(".cycle-pill")).toContainText("→");
  await expectNoHorizontalScroll(page);
});
