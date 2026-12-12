import { test, expect } from "@playwright/test";
import { gotoClean, pickTo, setRates, setTotalKm, expectNoHorizontalScroll } from "./helpers";

/** UI polish round (2026-11-12, Gemini suggestions applied smartly):
 *  backup banner -> header pill, Quote result hidden before a destination
 *  is picked, Trips empty state with CTA + disabled export, input affixes
 *  (Rs/km/L), bottom-bar icons. Run: npx playwright test
 *  tests/e2e/ui-polish.spec.ts --project small360 --project small320 */

test.beforeEach(async ({ page }) => {
  await gotoClean(page);
});

test("Quote: no result card before a destination is picked", async ({ page }) => {
  await expect(page.getByTestId("quote-result")).toHaveCount(0);
  await expect(page.getByText("Pick a destination to see the quote.")).toBeVisible();
  await expectNoHorizontalScroll(page);
  await pickTo(page, "Sahiwal");
  await expect(page.getByTestId("quote-result")).toBeVisible();
});

test("Trips: empty state with CTA, export disabled with 0 trips", async ({ page }) => {
  await page.getByRole("button", { name: "Trips", exact: true }).click();
  await expect(page.getByText("No trips yet")).toBeVisible();
  await expect(page.getByText("Save your first trip from the Quote screen")).toBeVisible();
  await expect(page.getByRole("button", { name: "Export trips CSV" })).toBeDisabled();
  await page.getByTestId("empty-trips-cta").click();
  await expect(page.getByTestId("from-input")).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test("Backup pill: shows when never backed up, one tap backs up and hides it", async ({ page }) => {
  const pill = page.getByTestId("backup-pill");
  await expect(pill).toBeVisible();
  await expect(pill).toContainText("Backup now");
  await pill.click();
  await expect(pill).toHaveCount(0);
});

test("Bottom bar has an icon per tab; money fields show the Rs affix", async ({ page }) => {
  await expect(page.locator(".bottombar button svg")).toHaveCount(6);
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  const affix = page.locator(".affix", { hasText: "Rs" }).first();
  await expect(affix).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test("Manual km without a destination computes the quote", async ({ page }) => {
  await setRates(page);
  // No destination picked at all — type the km and the quote starts from it.
  await setTotalKm(page, "100");
  const result = page.getByTestId("quote-result");
  await expect(result).toBeVisible();
  await expect(result).toContainText("100 km");
  await expect(result).toContainText("Rs 6,000");
  await expect(result).toContainText("Rs 3,750");
  await expect(page.getByTestId("route-source")).toContainText("Manual km — entered by you.");
  await expect(page.getByText("Pick a destination to see the quote.")).toHaveCount(0);
  // A quote is not a trip: saving still needs a destination.
  await expect(page.getByTestId("save-trip")).toBeDisabled();
  await expectNoHorizontalScroll(page);
});

test("Total km can be fully deleted; route km returns on blur", async ({ page }) => {
  await setRates(page);
  await pickTo(page, "Multan");
  const km = page.getByTestId("total-km-override");
  await expect(km).toHaveValue("276");
  await km.fill("");
  // While focused the field stays empty — no snap-back to 276.
  await expect(km).toHaveValue("");
  // Empty means "auto": the quote still shows the route's 276 km.
  await expect(page.getByTestId("quote-result")).toContainText("276 km");
  // Leaving the field restores the route km in the box.
  await page.getByTestId("rate-per-km").click();
  await expect(km).toHaveValue("276");
});

test("Changing the destination drops the previous pair's manual km", async ({ page }) => {
  await setRates(page);
  await pickTo(page, "Multan");
  await setTotalKm(page, "55");
  await expect(page.getByTestId("total-km-override")).toHaveValue("55");
  await expect(page.getByTestId("quote-result")).toContainText("55 km");
  await pickTo(page, "Lahore");
  await expect(page.getByTestId("total-km-override")).toHaveValue("482");
  await expect(page.getByTestId("quote-result")).toContainText("482 km");
});
