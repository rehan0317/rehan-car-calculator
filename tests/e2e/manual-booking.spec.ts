import { test, expect } from "@playwright/test";
import { gotoClean, pickTo, setRates, expectNoHorizontalScroll } from "./helpers";

/** Manual booking amount (2026-12-12): the estimate stays the default,
 *  but when the deal closed at another price the owner types that total
 *  and the receipt adjusts — bill = agreed amount, rent = agreed − toll,
 *  saving = agreed − fuel − toll − extra. Lahore owner vector:
 *  482 km, fuel Rs 14,058, toll Rs 940, rent Rs 20,726,
 *  estimate bill Rs 21,666, estimate saving Rs 6,668. */

test.beforeEach(async ({ page }) => {
  await gotoClean(page);
  await pickTo(page, "Lahore");
  await setRates(page, "350", "12", "43");
});

test("manual amount adjusts receipt; clear returns to estimate", async ({ page }) => {
  const result = page.getByTestId("quote-result");
  // Estimate mode first — unchanged behaviour, no manual UI noise.
  await expect(result).toContainText("Rs 21,666");
  await expect(result).toContainText("Rs 6,668");
  await expect(page.getByTestId("manual-diff")).toHaveCount(0);

  await page.getByTestId("manual-amount").fill("21000");
  await expect(result).toContainText("Rent (agreed)");
  await expect(result).toContainText("Rs 20,060"); // 21000 - toll 940
  await expect(result).toContainText("Total bill (manual)");
  await expect(result).toContainText("Rs 21,000");
  await expect(result).toContainText("Rs 6,002"); // 21000 - 14058 - 940
  await expect(result).toContainText("Rs 14,058"); // fuel unchanged
  await expect(page.getByTestId("manual-diff")).toContainText("Rs 666 less than estimate");
  await expect(page.getByTestId("manual-diff")).toContainText("≈ Rs 41.6/km"); // 20060 / 482
  await expectNoHorizontalScroll(page);

  // Clear (✕) -> estimate mode again, exactly as before.
  await page.getByTestId("manual-amount-clear").click();
  await expect(page.getByTestId("manual-amount")).toHaveValue("");
  await expect(result).toContainText("Rs 20,726");
  await expect(result).toContainText("Rs 21,666");
  await expect(result).toContainText("Rs 6,668");
  await expect(result).not.toContainText("(agreed)");
  await expect(result).not.toContainText("(manual)");
  await expect(page.getByTestId("manual-diff")).toHaveCount(0);
});

test("manual amount below fuel + toll: saving shows negative in red", async ({ page }) => {
  await page.getByTestId("manual-amount").fill("10000");
  const result = page.getByTestId("quote-result");
  await expect(result).toContainText("Rs 10,000");
  await expect(result).toContainText("Rs 9,060"); // rent agreed 10000 - 940
  await expect(result).toContainText("Rs -4,998"); // 10000 - 14058 - 940
  await expect(result.locator(".saving.negative")).toBeVisible();
  await expect(page.getByTestId("manual-diff")).toContainText("Rs 11,666 less than estimate");
  await expectNoHorizontalScroll(page);
});

test("saved manual trip: Trips shows agreed bill + manual tag; settlement income uses it", async ({ page }) => {
  await page.getByTestId("manual-amount").fill("21000");
  await page.getByTestId("save-trip").click();
  await expect(page.getByText(/Trip saved: Chichawatni → Lahore, Rs 21,000/)).toBeVisible();

  await page.getByRole("button", { name: "Trips", exact: true }).click();
  const card = page.locator(".trip-card").first();
  await expect(card).toContainText("Chichawatni → Lahore");
  await expect(card.locator(".trip-bill")).toHaveText("Rs 21,000");
  await expect(card).toContainText("Saving Rs 6,002");
  await expect(card).toContainText("Rent Rs 20,060");
  await expect(card.getByTestId("trip-manual-tag")).toHaveText("manual");

  // Settlement prefill income is the agreed amount, not the estimate.
  await page.getByRole("button", { name: "Settlement", exact: true }).click();
  await expect(page.getByTestId("total-deal")).toHaveValue("21000");
  await expect(page.getByTestId("settlement-result")).toContainText("Rs 21,000");
  await expectNoHorizontalScroll(page);
});

test("total bill (manual) is the FIRST Trip details field, clearly labelled", async ({ page }) => {
  // Owner report 2026-12-12: the manual khana was the 7th field, below
  // the fold — he never found it. It now sits at the top of Trip
  // details, labelled as the whole agreed bill.
  await expect(page.getByText("Total bill (manual) — agreed amount")).toBeVisible();
  const manualBox = await page.getByTestId("manual-amount").boundingBox();
  const kmBox = await page.getByTestId("total-km-override").boundingBox();
  const rateBox = await page.getByTestId("rate-per-km").boundingBox();
  expect(manualBox).not.toBeNull();
  expect(kmBox).not.toBeNull();
  expect(rateBox).not.toBeNull();
  expect(manualBox!.y).toBeLessThan(kmBox!.y);
  expect(manualBox!.y).toBeLessThan(rateBox!.y);
  // Typing the agreed total still drives bill + saving (same behaviour).
  await page.getByTestId("manual-amount").fill("21000");
  const result = page.getByTestId("quote-result");
  await expect(result).toContainText("Total bill (manual)");
  await expect(result).toContainText("Rs 21,000");
  await expect(result).toContainText("Rs 6,002");
  await expectNoHorizontalScroll(page);
});

test("Trips form detailing: agreed total + toll + extra, live preview, saved like a Quote trip", async ({ page }) => {
  // beforeEach already persisted petrol 350 / avg 12 / rate 43.
  await page.getByRole("button", { name: "Trips", exact: true }).click();
  const form = page.getByTestId("manual-trip-form");
  await expect(form.getByText("Total bill (manual) — agreed amount")).toBeVisible();
  // Petrol + average prefill from settings; rate too.
  await expect(page.getByTestId("manual-trip-petrol")).toHaveValue("350");
  await expect(page.getByTestId("manual-trip-avg")).toHaveValue("12");
  await expect(page.getByTestId("manual-trip-rate")).toHaveValue("43");

  await page.getByTestId("manual-trip-to").fill("Lahore");
  await page.getByTestId("manual-trip-km").fill("482");
  await page.getByTestId("manual-trip-manual").fill("21000");
  await page.getByTestId("manual-trip-toll").fill("940");
  await page.getByTestId("manual-trip-extra").fill("500");

  // Live hisaab before saving — same numbers as the Quote screen.
  const preview = page.getByTestId("manual-trip-preview");
  await expect(preview).toContainText("Rent (agreed)");
  await expect(preview).toContainText("Rs 20,060"); // 21000 - toll 940
  await expect(preview).toContainText("40.17 L");
  await expect(preview).toContainText("Rs 14,058"); // fuel 482/12 x 350
  await expect(preview).toContainText("Rs 940"); // toll
  await expect(preview).toContainText("Rs 500"); // extra cost
  await expect(preview).toContainText("Total bill (manual)");
  await expect(preview).toContainText("Rs 21,000");
  await expect(page.getByTestId("manual-trip-diff")).toContainText("Rs 666 less than estimate");
  await expect(preview).toContainText("Rs 5,502"); // 21000 - 14058 - 940 - 500
  await expectNoHorizontalScroll(page);

  await page.getByTestId("manual-trip-save").click();
  await expect(page.getByText("Trip saved: Chichawatni → Lahore, Rs 21,000.")).toBeVisible();
  const card = page.locator(".trip-card", { hasText: "Lahore" }).first();
  await expect(card.locator(".trip-bill")).toHaveText("Rs 21,000");
  await expect(card).toContainText("Saving Rs 5,502");
  await expect(card).toContainText("Rent Rs 20,060");
  await expect(card).toContainText("Fuel Rs 14,058");
  await expect(card).toContainText("Toll Rs 940");
  await expect(card).toContainText("Extra cost Rs 500");
  await expect(card.getByTestId("trip-manual-tag")).toHaveText("manual");
  await expectNoHorizontalScroll(page);
});

test("Trips form without manual total: estimate bill with toll + extra", async ({ page }) => {
  await page.getByRole("button", { name: "Trips", exact: true }).click();
  await page.getByTestId("manual-trip-to").fill("Jhang");
  await page.getByTestId("manual-trip-km").fill("100");
  await page.getByTestId("manual-trip-toll").fill("200");
  await page.getByTestId("manual-trip-extra").fill("300");
  const preview = page.getByTestId("manual-trip-preview");
  await expect(preview).toContainText("Rent");
  await expect(preview).toContainText("Rs 4,300"); // 100 x 43
  await expect(preview).toContainText("Total bill");
  await expect(preview).toContainText("Rs 4,500"); // 4300 + toll 200
  await expect(preview).toContainText("Rs 1,083"); // 4500 - 2917 - 200 - 300
  await expect(preview).not.toContainText("(manual)");
  await expect(preview).not.toContainText("(agreed)");

  await page.getByTestId("manual-trip-save").click();
  await expect(page.getByText("Trip saved: Chichawatni → Jhang, Rs 4,500.")).toBeVisible();
  const card = page.locator(".trip-card", { hasText: "Jhang" }).first();
  await expect(card.locator(".trip-bill")).toHaveText("Rs 4,500");
  await expect(card).toContainText("Saving Rs 1,083");
  await expect(card).toContainText("Toll Rs 200");
  await expect(card.getByTestId("trip-manual-tag")).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});
