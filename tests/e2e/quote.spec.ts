import { test, expect } from "@playwright/test";
import { gotoClean, pickTo, setRates, setTotalKm, openTollSheet, expectNoHorizontalScroll, expectMiniBillVisible } from "./helpers";

/** E2E v2: cold start -> quote -> save trip -> reload persistence -> settlement.
 *  Runs on Pixel 5, 360x640 and 320x568. No car-settings screen exists in v2:
 *  rates live on the Quote screen; toll lives in the toll row + sheet. */

test.beforeEach(async ({ page }) => {
  await gotoClean(page);
});

test("cold start opens on Quote, From is Chichawatni, Lahore quote fills km + toll row", async ({ page }) => {
  await expect(page.getByTestId("from-input")).toHaveValue("Chichawatni");
  await pickTo(page, "Lahore");
  await setRates(page);
  const result = page.getByTestId("quote-result");
  await expect(result).toContainText("482 km"); // Google Maps 241 one-way x 2 (bc1ed7a — owner: Google Maps is most accurate)
  await expect(result).toContainText("Rs 28,920"); // rent 482 x 60
  await expect(result).toContainText("Rs 10,845"); // fuel 482/12 x 270
  await expect(result).toContainText("Rs 940"); // toll estimate: 4 x Rs 100 + LRR entry Rs 70, return x2
  await expect(result).toContainText("Toll (estimate)"); // the label says estimate, never verified
  // The bill INCLUDES the estimated toll (owner rule 2026-11-11): rent +
  // toll. Saving is toll-invariant, so it is unchanged by the estimate.
  await expect(result).toContainText("Rs 29,860"); // total bill (rent 28920 + toll 940)
  await expect(result).toContainText("Rs 18,075"); // saving 29860 - (fuel 10845 + toll 940)
  await expect(page.getByTestId("route-source")).toContainText("Source: Google Maps, checked 2026-11-11");
  await expect(page.getByTestId("toll-row")).toContainText("5 plazas - Rs 470 (estimate)");
  await expectMiniBillVisible(page);
  await expectNoHorizontalScroll(page);
});

test("route select fills km instantly (timed, cache warm)", async ({ page }) => {
  // Warm the route cache with one selection first.
  await pickTo(page, "Lahore");
  await expect(page.getByTestId("total-km-override")).toHaveValue("482", { timeout: 10_000 });
  // Now measure a second selection: click -> total km value appears.
  const t0 = Date.now();
  await pickTo(page, "Sahiwal");
  await expect(page.getByTestId("total-km-override")).toHaveValue("94.46", { timeout: 10_000 });
  const ms = Date.now() - t0;
  test.info().annotations.push({ type: "route-select-ms", description: `${ms} ms (click -> 94.46 km shown)` });
  console.log(`route-select Sahiwal: ${ms} ms`);
  expect(ms).toBeLessThan(2000);
});

test("spec vector B via the toll sheet: 100 km, 2 plazas Rs 100 + Rs 150", async ({ page }) => {
  await pickTo(page, "Sahiwal"); // 0 plazas: clean slate for the vector
  await setRates(page);
  await page.getByText("One Way", { exact: true }).click();
  await setTotalKm(page, "100");
  // Add the two vector plazas through the toll sheet.
  await openTollSheet(page);
  const addBox = page.locator(".sheet .plaza").last();
  await addBox.getByPlaceholder("e.g. Sahiwal Toll Plaza").fill("Plaza A");
  await addBox.locator('input[inputmode="decimal"]').nth(0).fill("100");
  await addBox.getByRole("button", { name: "Add plaza" }).click();
  await addBox.getByPlaceholder("e.g. Sahiwal Toll Plaza").fill("Plaza B");
  await addBox.locator('input[inputmode="decimal"]').nth(0).fill("150");
  await addBox.getByRole("button", { name: "Add plaza" }).click();
  await expect(page.getByTestId("toll-sheet-total")).toContainText("Rs 250");
  await page.getByTestId("save-tolls").click();
  await expect(page.getByTestId("toll-row")).toContainText("2 plazas - Rs 250");

  // One way: fuel 2250, rent 6000, toll 250, bill 6250, saving 3750.
  const result = page.getByTestId("quote-result");
  await expect(result).toContainText("100 km");
  await expect(result).toContainText("Rs 2,250");
  await expect(result).toContainText("Rs 6,000");
  await expect(result).toContainText("Rs 250");
  await expect(result).toContainText("Rs 6,250");
  await expect(result).toContainText("Rs 3,750");

  // Two way (override 200): fuel 4500, rent 12000, toll 500, bill 12500, saving 7500.
  await page.getByText("Two Way", { exact: true }).click();
  await setTotalKm(page, "200");
  await expect(result).toContainText("200 km");
  await expect(result).toContainText("Rs 4,500");
  await expect(result).toContainText("Rs 12,000");
  await expect(result).toContainText("Rs 500");
  await expect(result).toContainText("Rs 12,500");
  await expect(result).toContainText("Rs 7,500");

  // Toll excluded, one way: toll 0, bill 6000, saving 3750.
  await page.getByText("One Way", { exact: true }).click();
  await setTotalKm(page, "100");
  await page.getByTestId("toll-include").uncheck();
  await expect(result).toContainText("Rs 0");
  await expect(result).toContainText("Rs 6,000");
  await expect(result).toContainText("Rs 3,750");
  await expect(page.getByTestId("toll-row")).toContainText("Excluded");
});

test("km override is used and flagged; one-way/return toggle changes total", async ({ page }) => {
  await pickTo(page, "Sahiwal");
  await setRates(page);
  await expect(page.getByTestId("quote-result")).toContainText("94.46 km");
  await page.getByText("One Way", { exact: true }).click();
  await expect(page.getByTestId("quote-result")).toContainText("47.23 km");
  await setTotalKm(page, "80");
  await expect(page.getByTestId("quote-result")).toContainText("80 km (overridden)");
});

test("save trip, reload, trip persists and rates are remembered; settlement sums it", async ({ page }) => {
  await pickTo(page, "Sahiwal");
  await setRates(page);
  await page.getByTestId("save-trip").click();
  await expect(page.getByText(/Trip saved/)).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("from-input")).toHaveValue("Chichawatni", { timeout: 30_000 });
  // Rates remembered after reload (persisted on blur).
  await expect(page.getByTestId("petrol-price")).toHaveValue("270");
  await expect(page.getByTestId("kmpl")).toHaveValue("12");
  await expect(page.getByTestId("rate-per-km")).toHaveValue("60");
  await page.getByRole("button", { name: "Trips", exact: true }).click();
  await expect(page.getByText("Chichawatni → Sahiwal")).toBeVisible();
  await expect(page.getByText("Rs 5,668", { exact: true })).toBeVisible(); // 94.46 km return x 60 = 5667.6 -> 5668
  // Settlement: this week, driver 30%
  await page.getByRole("button", { name: "Settlement", exact: true }).click();
  await page.getByTestId("driver-name").fill("Test Driver");
  await page.getByTestId("driver-pct").fill("30");
  const s = page.getByTestId("settlement-result");
  await expect(s).toContainText("Rs 5,668"); // income (return trip)
  await expect(s).toContainText("Rs 2,125"); // fuel 94.46/12*270 = 2125.35 -> 2125
  await page.getByTestId("save-settlement").click();
  await expect(page.getByText(/Settlement saved/)).toBeVisible();
});

test("offline after first load: app still opens and quotes from seed data", async ({ page, context }) => {
  await pickTo(page, "Sahiwal");
  await setRates(page);
  await expect(page.getByTestId("quote-result")).toContainText("94.46 km");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1500);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId("from-input")).toHaveValue("Chichawatni", { timeout: 30_000 });
  await pickTo(page, "Sahiwal");
  await setRates(page);
  await expect(page.getByTestId("quote-result")).toContainText("94.46 km");
  await context.setOffline(false);
});

test("quote screen never shows driver % or a car name", async ({ page }) => {
  await expect(page.locator("main")).not.toContainText("Driver %");
  await expect(page.locator("main")).not.toContainText("driver share", { ignoreCase: true });
  await expect(page.locator("body")).not.toContainText("GLI");
});

test("owner vector: Lahore two-way, 43/km, 350/L, 12 km/L — toll estimate 940, bill 21666, saving 6668", async ({ page }) => {
  await pickTo(page, "Lahore");
  await setRates(page, "350", "12", "43");
  const result = page.getByTestId("quote-result");
  // Google Maps 241 km one-way x 2 = 482.
  await expect(result).toContainText("482 km");
  await expect(result).toContainText("40.17 L");
  await expect(result).toContainText("Rs 14,058"); // fuel 482/12 x 350
  await expect(result).toContainText("Rs 20,726"); // rent 482 x 43
  await expect(result).toContainText("Rs 940"); // toll estimate (4 x 100 + LRR 70) x 2
  await expect(result).toContainText("Toll (estimate)");
  await expect(result).toContainText("Rs 21,666"); // bill 20726 + 940
  await expect(result).toContainText("Rs 6,668"); // saving 21666 - (14058 + 940)
  await expect(page.getByTestId("toll-row")).toContainText("5 plazas - Rs 470 (estimate)");
  // One way: the override keeps the two-way value until edited (same
  // behaviour as the spec-vector test) — type 241 for the one-way km.
  await page.getByText("One Way", { exact: true }).click();
  await setTotalKm(page, "241");
  await expect(result).toContainText("241 km");
  await expect(result).toContainText("20.08 L");
  await expect(result).toContainText("Rs 7,029");
  await expect(result).toContainText("Rs 10,363");
  await expect(result).toContainText("Rs 470");
  await expect(result).toContainText("Rs 10,833");
  await expect(result).toContainText("Rs 3,334");
  // Toll sheet shows Estimate badges, never "Fare not verified".
  await openTollSheet(page);
  await expect(page.getByTestId("toll-sheet")).toContainText("Estimate");
  await expect(page.getByTestId("toll-sheet")).not.toContainText("Fare not verified");
  await expect(page.getByTestId("toll-sheet-total")).toContainText("Rs 470 (estimate)");
  await expectNoHorizontalScroll(page);
});

test("route section collapses: pickers hide, Total km stays, manual-km quote works, state persists", async ({ page }) => {
  // Default expanded: pickers visible.
  await expect(page.getByTestId("from-input")).toBeVisible();
  await page.getByTestId("route-section-toggle").click();
  await expect(page.getByTestId("from-input")).toBeHidden();
  await expect(page.getByTestId("to-input")).toBeHidden();
  await expect(page.getByTestId("route-section-toggle")).toContainText("Route");
  // Manual km with no destination picked — the quote still works.
  await setRates(page);
  await setTotalKm(page, "100");
  const result = page.getByTestId("quote-result");
  await expect(result).toContainText("100 km");
  await expect(result).toContainText("Rs 2,250"); // fuel 100/12 x 270
  await expect(result).toContainText("Rs 6,000"); // rent 100 x 60
  await expect(result).toContainText("Rs 0"); // no route, no plazas: toll Rs 0, not "not verified"
  // Collapsed state persists across reload.
  await page.reload();
  await expect(page.getByTestId("route-section-toggle")).toBeVisible();
  await expect(page.getByTestId("from-input")).toBeHidden();
  // Expand again: pickers work as before.
  await page.getByTestId("route-section-toggle").click();
  await expect(page.getByTestId("from-input")).toBeVisible();
  await expect(page.getByTestId("from-input")).toHaveValue("Chichawatni");
  await expectNoHorizontalScroll(page);
});
