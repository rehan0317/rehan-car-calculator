import { test, expect } from "@playwright/test";
import { gotoClean, setRates, expectNoHorizontalScroll } from "./helpers";
import {
  cycleMonthRange,
  cyclePosition,
  cycleWeekRange,
  formatRangeShort,
  DEFAULT_CAR_GIVEN_ON,
} from "../../src/lib/cycle";

/** Follow-up round (cycle dates + manual trip entry, 2026-11-23).
 *  His month/week run from the day the car was given (2026-10-24), not
 *  the calendar 1st/Monday. Ranges are computed from the same lib the app
 *  uses, so the assertions hold whatever day the suite runs. */

test("settlement presets use cycle dates: default week + month ranges, cycle line shows Month/Week", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "Settlement", exact: true }).click();
  const now = new Date();
  const w = cycleWeekRange(DEFAULT_CAR_GIVEN_ON, now);
  const m = cycleMonthRange(DEFAULT_CAR_GIVEN_ON, now);
  const pos = cyclePosition(DEFAULT_CAR_GIVEN_ON, now);
  await expect(page.getByTestId("settlement-cycle-line")).toContainText(
    `Month ${pos.monthN} · Week ${pos.weekM} since the car was given`,
  );
  const from = page.locator('input[type="date"]').first();
  const to = page.locator('input[type="date"]').nth(1);
  await expect(from).toHaveValue(w.start);
  // The form's period ends TODAY (you settle trips that happened; the
  // week's remaining days haven't happened yet) — not the week's end.
  const dd = new Date();
  const today = `${dd.getFullYear()}-${String(dd.getMonth() + 1).padStart(2, "0")}-${String(dd.getDate()).padStart(2, "0")}`;
  await expect(to).toHaveValue(today);
  await page.getByRole("button", { name: "This month", exact: true }).click();
  await expect(from).toHaveValue(m.start);
  await expect(to).toHaveValue(m.end);
  await expectNoHorizontalScroll(page);
});

test("summary cycle line shows Month/Week + the period range", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "Summary", exact: true }).click();
  const now = new Date();
  const pos = cyclePosition(DEFAULT_CAR_GIVEN_ON, now);
  const line = page.getByTestId("summary-cycle-line");
  await expect(line).toContainText(`Month ${pos.monthN} · Week ${pos.weekM} since the car was given`);
  await page.getByRole("button", { name: "Today", exact: true }).click();
  const todayISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  await expect(line).toContainText(formatRangeShort({ start: todayISO, end: todayISO }));
  await page.getByRole("button", { name: "This month", exact: true }).click();
  await expect(line).toContainText(formatRangeShort(cycleMonthRange(DEFAULT_CAR_GIVEN_ON, now)));
  await expectNoHorizontalScroll(page);
});

test("manual trip entry: bill + saving use Quote maths, trip appears in the list", async ({ page }) => {
  await gotoClean(page);
  // Settings first: petrol 350, avg 12, rate 43 (Quote screen persists them).
  await setRates(page, "350", "12", "43");
  await page.getByRole("button", { name: "Trips", exact: true }).click();
  await page.getByTestId("manual-trip-to").fill("Jhang");
  await page.getByTestId("manual-trip-km").fill("100");
  // Rate is prefilled from the Quote screen's remembered value.
  await expect(page.getByTestId("manual-trip-rate")).toHaveValue("43");
  await page.getByTestId("manual-trip-save").click();
  // 100 km × Rs 43 = Rs 4,300 bill; fuel 100/12 × 350 = Rs 2,917; saving Rs 1,383.
  await expect(page.getByText("Trip saved: Chichawatni → Jhang, Rs 4,300.")).toBeVisible();
  const card = page.locator(".trip-card", { hasText: "Jhang" }).first();
  await expect(card).toContainText("Rs 4,300");
  await expect(card).toContainText("Saving Rs 1,383");
  await expectNoHorizontalScroll(page);
});

test("manual trip entry: missing average/petrol says where to set them", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "Trips", exact: true }).click();
  await page.getByTestId("manual-trip-to").fill("Jhang");
  await page.getByTestId("manual-trip-km").fill("100");
  await page.getByTestId("manual-trip-rate").fill("43");
  await page.getByTestId("manual-trip-save").click();
  await expect(page.getByText("Average km/L or petrol price is not set yet")).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test("car given on: changing the date in More updates the cycle line", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByTestId("car-given-on")).toHaveValue("2026-10-24");
  await page.getByTestId("car-given-on").fill("2026-10-20");
  await page.getByRole("button", { name: "Summary", exact: true }).click();
  const pos = cyclePosition("2026-10-20", new Date());
  await expect(page.getByTestId("summary-cycle-line")).toContainText(
    `Month ${pos.monthN} · Week ${pos.weekM} since the car was given`,
  );
  await expectNoHorizontalScroll(page);
});
