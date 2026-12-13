import { test, expect } from "@playwright/test";
import { gotoClean, expectNoHorizontalScroll } from "./helpers";

/** Manual settlement (owner's hisaab, 2026-11-11): total deal / fuel /
 *  other / saving are typed by the owner, the driver/owner split
 *  auto-calculates live as he types. Run: npx playwright test
 *  tests/e2e/settlement-manual.spec.ts --project small360 --project small320 */

test.beforeEach(async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "Settlement", exact: true }).click();
});

test("(a) owner example: total 20000, fuel 5000 -> saving 15000 auto; 40% -> driver 6000, owner 9000; save + history", async ({ page }) => {
  await page.getByTestId("total-deal").fill("20000");
  await page.getByTestId("fuel-expense").fill("5000");
  // Saving auto-fills from total - expenses.
  await expect(page.getByTestId("saving-input")).toHaveValue("15000");
  await page.getByRole("button", { name: "40%", exact: true }).click();
  const s = page.getByTestId("settlement-result");
  await expect(s).toContainText("Rs 20,000"); // total deal
  await expect(s).toContainText("Rs 15,000"); // saving
  await expect(s).toContainText("Rs 6,000"); // driver gets
  await expect(s).toContainText("Rs 9,000"); // owner keeps
  await expectNoHorizontalScroll(page);
  await page.getByTestId("driver-name").fill("Manual Driver");
  await page.getByTestId("save-settlement").click();
  await expect(page.getByText(/Settlement saved/)).toBeVisible();
  await page.getByText("History").click();
  const main = page.locator("main");
  await expect(main).toContainText("Manual Driver");
  await expect(main).toContainText("Rs 6,000");
  await expect(main).toContainText("Rs 9,000");
  // History shows the period (week range) of the saved settlement.
  await expect(main).toContainText(" to ");
});

test("(b) saving typed directly, no total: saving 15000, 40% -> driver 6000, owner 9000", async ({ page }) => {
  await page.getByTestId("saving-input").fill("15000");
  await page.getByRole("button", { name: "40%", exact: true }).click();
  const s = page.getByTestId("settlement-result");
  await expect(s).toContainText("Rs 15,000");
  await expect(s).toContainText("Rs 6,000");
  await expect(s).toContainText("Rs 9,000");
  // Typed saving stays as typed (not overwritten by the auto-fill).
  await expect(page.getByTestId("saving-input")).toHaveValue("15000");
});

test("(d) % change re-computes live: same saving 15000 at 30% -> driver 4500, owner 10500", async ({ page }) => {
  await page.getByTestId("saving-input").fill("15000");
  await page.getByRole("button", { name: "40%", exact: true }).click();
  const s = page.getByTestId("settlement-result");
  await expect(s).toContainText("Rs 6,000");
  await page.getByRole("button", { name: "30%", exact: true }).click();
  await expect(s).toContainText("Rs 4,500");
  await expect(s).toContainText("Rs 10,500");
});

test("typed saving beats computed: total 20000, fuel 5000, saving typed 14000 -> driver 5600, owner 8400", async ({ page }) => {
  await page.getByTestId("total-deal").fill("20000");
  await page.getByTestId("fuel-expense").fill("5000");
  await expect(page.getByTestId("saving-input")).toHaveValue("15000");
  await page.getByTestId("saving-input").fill("14000");
  await page.getByRole("button", { name: "40%", exact: true }).click();
  const s = page.getByTestId("settlement-result");
  await expect(s).toContainText("Rs 14,000");
  await expect(s).toContainText("Rs 5,600");
  await expect(s).toContainText("Rs 8,400");
  // The mismatch with the computed saving is flagged, not hidden.
  await expect(page.locator("main")).toContainText("Total − expenses = Rs 15,000");
});

test("(e) edit: save, then edit the saving — same row updated, no duplicate", async ({ page }) => {
  await page.getByTestId("total-deal").fill("20000");
  await page.getByTestId("fuel-expense").fill("5000");
  await page.getByRole("button", { name: "40%", exact: true }).click();
  await page.getByTestId("driver-name").fill("Edit Driver");
  await page.getByTestId("save-settlement").click();
  await expect(page.getByText(/Settlement saved/)).toBeVisible();
  await page.getByText("History").click();
  const card = page.locator("details article.card").first();
  await expect(card).toContainText("Edit Driver");
  await card.getByTestId("edit-settlement").click();
  // The form now shows the saved values; the button becomes Save changes.
  await expect(page.getByTestId("total-deal")).toHaveValue("20000");
  await expect(page.getByTestId("saving-input")).toHaveValue("15000");
  await expect(page.getByTestId("save-settlement")).toHaveText("Save changes");
  // Change the saving to 14000 -> driver 5600, owner 8400.
  await page.getByTestId("saving-input").fill("14000");
  await page.getByTestId("save-settlement").click();
  await expect(page.getByText(/Settlement updated/)).toBeVisible();
  // Still exactly one history entry, with the new numbers.
  await expect(page.locator("details article.card")).toHaveCount(1);
  const updated = page.locator("details article.card").first();
  await expect(updated).toContainText("Rs 5,600");
  await expect(updated).toContainText("Rs 8,400");
});

test("(f) delete: save, delete from History — entry gone", async ({ page }) => {
  await page.getByTestId("total-deal").fill("20000");
  await page.getByTestId("fuel-expense").fill("5000");
  await page.getByRole("button", { name: "40%", exact: true }).click();
  await page.getByTestId("driver-name").fill("Delete Driver");
  await page.getByTestId("save-settlement").click();
  await expect(page.getByText(/Settlement saved/)).toBeVisible();
  await page.getByText("History").click();
  const card = page.locator("details article.card").first();
  await expect(card).toContainText("Delete Driver");
  // 2026-12-13: one tap deletes, with an Undo snackbar (no confirm step).
  await card.getByTestId("delete-settlement").click();
  await expect(page.getByText(/Settlement deleted\. Its trips/)).toBeVisible();
  await expect(page.getByTestId("undo-snackbar")).toContainText("Settlement deleted");
  await expect(page.locator("details article.card")).toHaveCount(0);
  await expect(page.getByText("No settlements saved yet.")).toBeVisible();
});
