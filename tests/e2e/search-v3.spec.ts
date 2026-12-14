import { test, expect } from "@playwright/test";
import { gotoClean, expectNoHorizontalScroll } from "./helpers";

/** Search v3 UI (release-1, 2026-12-14): Did-you-mean for misspelled
 *  places, result grouping (2+ groups and 6+ rows), no duplicate rows,
 *  "Not found — add as custom place" still offered. */

test.beforeEach(async ({ page }) => {
  await gotoClean(page);
});

test("'faslabad' shows Did you mean Faisalabad; tapping it picks the place", async ({ page }) => {
  await page.getByTestId("to-input").click();
  await page.getByTestId("to-input").fill("faslabad");
  const dym = page.getByTestId("did-you-mean");
  await expect(dym).toHaveText("Faisalabad");
  await expect(page.locator(".picker-main").first()).toContainText("Faisalabad");
  // The owner may really mean a new place: the custom-place hint stays.
  await expect(page.getByTestId("to-input-not-found-hint")).toBeVisible();
  await expectNoHorizontalScroll(page);
  await dym.click();
  await expect(page.getByTestId("to-input")).toHaveValue("Faisalabad");
  await expect(page.getByTestId("to-input-location")).toContainText("City");
});

test("clean match shows no Did-you-mean line", async ({ page }) => {
  await page.getByTestId("to-input").click();
  await page.getByTestId("to-input").fill("multan");
  await expect(page.locator(".picker-main").first()).toContainText("City · Multan · 138 km");
  await expect(page.getByTestId("did-you-mean")).toHaveCount(0);
});

test("'gulberg' is grouped into sections and lists no duplicate rows", async ({ page }) => {
  await page.getByTestId("to-input").click();
  await page.getByTestId("to-input").fill("gulberg");
  await expect(page.locator(".picker-section").first()).toHaveText(/Areas in cities/i);
  await expect(page.locator(".picker-section", { hasText: /Villages/i })).toHaveCount(1);
  await expect(page.locator(".picker-main", { hasText: "Area in Lahore" }).first()).toBeVisible();
  const rows = await page.locator(".picker-main").allInnerTexts();
  expect(rows.length).toBeGreaterThanOrEqual(6);
  expect(new Set(rows.map((r) => r.replace(/\s+/g, " ").trim())).size).toBe(rows.length);
  await expectNoHorizontalScroll(page);
});

test("gibberish gives no rows and offers the custom place", async ({ page }) => {
  await page.getByTestId("to-input").click();
  await page.getByTestId("to-input").fill("xqzt");
  await expect(page.locator(".picker-empty")).toHaveText("Not found — add it as a custom place below.");
  await expect(page.getByTestId("did-you-mean")).toHaveCount(0);
  await expect(page.locator(".picker-main")).toHaveCount(0);
});
