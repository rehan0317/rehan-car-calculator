import { expect, test } from "@playwright/test";
import { gotoClean, pickTo } from "./helpers";

/** 2026-12-12 bug: Chichawatni → Multan One Way showed 1195 km / bill
 *  Rs 51,485. Seed route is 138 km and no seed route is anywhere near
 *  1195 — a stale/accidental km override (quote draft and/or the saved
 *  route override) was silently driving the quote with no warning and
 *  no way to reset it from the Quote screen. */

test("fresh Multan quote is 138 km one way, subtitle names the place", async ({ page }) => {
  await gotoClean(page);
  await pickTo(page, "Multan");
  await page.getByRole("button", { name: /One Way/ }).click();
  await expect(page.getByTestId("total-km-override")).toHaveValue("138", { timeout: 10_000 });
  // Selected-place subtitle: type · district · km, so the owner can see
  // WHICH Multan is selected (not just "Tehsil Multan Saddar, Multan").
  await expect(page.getByTestId("to-input-location")).toHaveText("City · Multan · 138 km");
  await expect(page.getByTestId("km-override-warning")).toHaveCount(0);
});

test("poisoned draft override (1195 km) warns prominently and resets to seed km", async ({ page }) => {
  await gotoClean(page);
  await page.evaluate(() => {
    localStorage.setItem("carapp.quoteDraft", JSON.stringify({
      fromId: "chichawatni", toId: "multan", isReturn: false, totalOverride: "1195", extraCost: "",
    }));
  });
  await page.reload();
  await expect(page.getByTestId("to-input")).toHaveValue("Multan", { timeout: 30_000 });
  await expect(page.getByTestId("total-km-override")).toHaveValue("1195", { timeout: 10_000 });
  // The override must be impossible to miss: warning naming both numbers.
  const warning = page.getByTestId("km-override-warning");
  await expect(warning).toBeVisible();
  await expect(warning).toContainText("1195");
  await expect(warning).toContainText("138");
  // One tap back to the saved route km.
  await page.getByTestId("km-override-reset").click();
  await expect(page.getByTestId("total-km-override")).toHaveValue("138", { timeout: 10_000 });
  await expect(page.getByTestId("km-override-warning")).toHaveCount(0);
  // And it stays fixed after a reload (draft no longer poisoned).
  await page.reload();
  await expect(page.getByTestId("to-input")).toHaveValue("Multan", { timeout: 30_000 });
  await expect(page.getByTestId("total-km-override")).toHaveValue("138", { timeout: 10_000 });
});

test("wild km edit is not saved as the route's permanent override", async ({ page }) => {
  await gotoClean(page);
  await pickTo(page, "Multan");
  await page.getByRole("button", { name: /One Way/ }).click();
  await expect(page.getByTestId("total-km-override")).toHaveValue("138", { timeout: 10_000 });
  // Accidental wild edit + blur (the poisoning path).
  await page.getByTestId("total-km-override").fill("1195");
  await page.getByTestId("total-km-override").blur();
  // Switch away and back: Multan must come back at the seed 138 km,
  // not the accidental 1195.
  await pickTo(page, "Lahore");
  await expect(page.getByTestId("total-km-override")).toHaveValue("241", { timeout: 10_000 });
  await pickTo(page, "Multan");
  await expect(page.getByTestId("total-km-override")).toHaveValue("138", { timeout: 10_000 });
});

test("sane km override still saves per route and shows with a reset", async ({ page }) => {
  await gotoClean(page);
  await pickTo(page, "Multan");
  await page.getByRole("button", { name: /One Way/ }).click();
  await expect(page.getByTestId("total-km-override")).toHaveValue("138", { timeout: 10_000 });
  await page.getByTestId("total-km-override").fill("150");
  await page.getByTestId("total-km-override").blur();
  // Override state is visible with the saved-route km and a reset.
  const line = page.getByTestId("km-override-line");
  await expect(line).toBeVisible();
  await expect(line).toContainText("150");
  await expect(line).toContainText("138");
  await pickTo(page, "Lahore");
  await expect(page.getByTestId("total-km-override")).toHaveValue("241", { timeout: 10_000 });
  await pickTo(page, "Multan");
  await expect(page.getByTestId("total-km-override")).toHaveValue("150", { timeout: 10_000 });
  await page.getByTestId("km-override-reset").click();
  await expect(page.getByTestId("total-km-override")).toHaveValue("138", { timeout: 10_000 });
});

test("typing in the km field replaces the value instead of appending", async ({ page }) => {
  await gotoClean(page);
  await pickTo(page, "Multan");
  await page.getByRole("button", { name: /One Way/ }).click();
  const km = page.getByTestId("total-km-override");
  await expect(km).toHaveValue("138", { timeout: 10_000 });
  await km.click();
  await page.keyboard.type("5");
  // Select-on-focus: "5", never "1385".
  await expect(km).toHaveValue("5");
});

test("misspelt 'multaan' still puts Multan city first in the picker", async ({ page }) => {
  await gotoClean(page);
  await page.getByTestId("to-input").click();
  await page.getByTestId("to-input").fill("multaan");
  const first = page.locator(".picker-main").first();
  await expect(first).toContainText("Multan");
  await expect(first).toContainText("City · Multan · 138 km");
});
