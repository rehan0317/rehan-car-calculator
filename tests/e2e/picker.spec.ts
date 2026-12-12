import { test, expect } from "@playwright/test";
import { gotoClean, expectNoHorizontalScroll } from "./helpers";

/** Place picker disambiguation (2026-11-11): every picker row shows the
 *  place's tehsil + district, and the selected From/To shows it too, so
 *  same-named villages can be told apart. Run: npx playwright test
 *  tests/e2e/picker.spec.ts --project small360 --project small320 */

test.beforeEach(async ({ page }) => {
  await gotoClean(page);
});

test("selected From shows its type/district on the Quote screen", async ({ page }) => {
  // Maps-style selected line (2026-12-12): type · district · km from
  // the other endpoint; no destination yet, so no km part.
  await expect(page.getByTestId("from-input-location")).toHaveText("City · Sahiwal");
  await expectNoHorizontalScroll(page);
});

test("search '22': two same-numbered villages are distinguishable by tehsil/district", async ({ page }) => {
  await page.getByTestId("to-input").click();
  await page.getByTestId("to-input").fill("22");
  const picker = page.locator(".picker");
  // Audit 2026-12-12: numeric queries get a proximity boost (Maps-style),
  // so the owner's own Chak 22/11L (Sahiwal, ~17 km) ranks first for a
  // bare "22" again; the far same-numbered چک 22 (Sheikhupura) is still
  // in the list and distinguishable by its district line.
  await expect(picker).toContainText("Chak 22/11L");
  await expect(picker).toContainText("چک 22");
  // The two rows carry DIFFERENT Maps-style lines (type · district ·
  // km from Chichawatni) — that is the point.
  await expect(picker).toContainText("· Sahiwal ·");
  await expect(picker).toContainText("· Sheikhupura ·");
  await expectNoHorizontalScroll(page);
  // Picking the nearby one (row -> place sheet -> Use) shows its
  // location under the To field.
  await page.locator(".picker-main", { hasText: "Chak 22/11L" }).first().click();
  await page.getByTestId("use-place").click();
  await expect(page.getByTestId("to-input")).toHaveValue("Chak 22/11L");
  await expect(page.getByTestId("to-input-location")).toHaveText("Village · Sahiwal · 17 km");
  await expectNoHorizontalScroll(page);
});
