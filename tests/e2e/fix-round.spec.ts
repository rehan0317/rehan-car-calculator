import { test, expect } from "@playwright/test";
import { gotoClean, pickTo, setRates, setTotalKm, openTollSheet, expectNoHorizontalScroll } from "./helpers";

/** Fix round (A-Z audit, 2026-11-23) + petrol auto-update. Run:
 *  npx playwright test tests/e2e/fix-round.spec.ts --project small360 --project small320 */

const OIL_PRICES_322 = {
  effectiveDate: "2026-11-21",
  products: [
    { product: "Superior Kerosene Oil (SKO)", pricePkr: 273.22, unit: "litre" },
    // REGRESSION 2026-11-23: LPG sits BEFORE Motor Spirit in the real
    // payload — the old /petrol/i parser read 294.08 (LPG) as the petrol
    // price. This mock must keep the real order, or the test is worthless.
    { product: "Liquefied Petroleum Gas (LPG)", pricePkr: 294.08, unit: "kg" },
    { product: "High Speed Diesel (HSD)", pricePkr: 357, unit: "litre" },
    { product: "Motor Spirit (Petrol)", pricePkr: 322, unit: "litre" },
  ],
};

test("quote survives a tab switch: Lahore receipt still there after Trips and back", async ({ page }) => {
  await gotoClean(page);
  await pickTo(page, "Lahore");
  await setRates(page, "350", "12", "43");
  await expect(page.getByTestId("quote-result")).toContainText("Rs 21,666");
  await page.getByRole("button", { name: "Trips", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
  await page.getByRole("button", { name: "Quote", exact: true }).click();
  await expect(page.getByTestId("to-input")).toHaveValue("Lahore");
  await expect(page.getByTestId("quote-result")).toContainText("Rs 21,666");
  await expect(page.getByTestId("quote-result")).toContainText("482 km");
  await expectNoHorizontalScroll(page);
});

test("manual km override survives a tab switch", async ({ page }) => {
  await gotoClean(page);
  await setRates(page, "270", "12", "60");
  await setTotalKm(page, "100");
  await expect(page.getByTestId("quote-result")).toContainText("100 km");
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await page.getByRole("button", { name: "Quote", exact: true }).click();
  await expect(page.getByTestId("total-km-override")).toHaveValue("100");
  await expect(page.getByTestId("quote-result")).toContainText("100 km");
});

test("petrol auto-update: fresh install fetches the OGRA rate (mocked 322) and applies it", async ({ page }) => {
  await page.route("https://oilprices.pk/api/latest", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(OIL_PRICES_322) }));
  await gotoClean(page);
  await expect(page.getByTestId("petrol-price")).toHaveValue("322", { timeout: 10_000 });
  await expect(page.getByText(/Petrol price updated to Rs 322 \(OGRA, 2026-11-21\)/)).toBeVisible();
  await expect(page.locator("text=OGRA rate").first()).toBeVisible();
  // REGRESSION 2026-11-23 (owner's screenshot): the toast's tick SVG had
  // no size and rendered ~300px wide, covering the screen. It must be a
  // small 20px icon beside the message.
  await expect(page.getByTestId("toast")).toBeVisible();
  const iconBox = await page.getByTestId("toast").locator("svg").boundingBox();
  expect(iconBox).not.toBeNull();
  expect(iconBox!.width).toBeLessThanOrEqual(24);
  expect(iconBox!.height).toBeLessThanOrEqual(24);
});

test("petrol LPG repair: a phone holding auto-applied 294.08 @ 2026-11-23 self-corrects to 322", async ({ page }) => {
  await page.route("https://oilprices.pk/api/latest", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(OIL_PRICES_322) }));
  await gotoClean(page);
  // Let the first auto-check settle (it applies 322 on load) before seeding
  // the corrupted row — otherwise its delayed write can overwrite the seed
  // and the repair never gets a chance to run.
  await expect(page.getByTestId("petrol-price")).toHaveValue("322", { timeout: 10_000 });
  // Seed the owner's exact corrupted state: the bad 294.08 with a
  // re-stamped setOn (2026-11-23) and an auto source — the old date rules
  // alone would keep this wrong price forever.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const req = indexedDB.open("car-calculator");
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(["settings"], "readwrite");
      tx.objectStore("settings").put({
        id: "app", petrolPricePerLitre: 294.08, petrolPriceSetOn: "2026-11-23", petrolStaleDays: 7,
        driverPct: null, defaultCarId: null, lastBackupAt: null, persistenceGranted: null,
        ratePerKm: 43, ratePerKmSetOn: "2026-11-23",
        avgKmpl: 13, avgKmplSetOn: "2026-11-12",
        petrolPriceSource: "oilprices.pk",
      });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  }));
  await page.reload();
  // The toast lives only 2.5s and the auto-check fires on mount — assert
  // it FIRST (Playwright polls, so it catches the toast when it appears),
  // before the slower from-input wait lets it expire.
  await expect(page.getByText(/Petrol price updated to Rs 322 \(OGRA, 2026-11-21\)/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("from-input")).toHaveValue("Chichawatni", { timeout: 30_000 });
  await expect(page.getByTestId("petrol-price")).toHaveValue("322", { timeout: 10_000 });
});

test("petrol auto-update: Lahore saving at the real 322 rate is Rs 7,792 (not the LPG 8,914)", async ({ page }) => {
  await page.route("https://oilprices.pk/api/latest", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(OIL_PRICES_322) }));
  await gotoClean(page);
  await expect(page.getByTestId("petrol-price")).toHaveValue("322", { timeout: 10_000 });
  await pickTo(page, "Lahore");
  await setRates(page, "322", "12", "43");
  await expect(page.getByTestId("quote-result")).toContainText("482 km");
  await expect(page.getByTestId("quote-result")).toContainText("Rs 21,666");
  await expect(page.getByTestId("quote-result")).toContainText("Rs 7,792");
});

test("petrol auto-update: API down changes nothing (no crash, no toast, price stays as typed)", async ({ page }) => {
  await page.route("https://oilprices.pk/api/latest", (route) => route.abort());
  await page.route("https://api2.autoones.com/api/fuel-prices", (route) => route.abort());
  await gotoClean(page);
  await setRates(page, "350", "12", "60");
  await expect(page.getByTestId("petrol-price")).toHaveValue("350");
  await expect(page.getByTestId("toast")).toHaveCount(0);
});

test("petrol manual check: a price typed today is newer than the 21 Nov rate — kept, with a plain message", async ({ page }) => {
  await page.route("https://oilprices.pk/api/latest", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(OIL_PRICES_322) }));
  await gotoClean(page);
  // The auto-check already applied 322 on load — wait for it to settle
  // before typing, or its re-render can land mid-fill and scramble the
  // value (2026-11-25: "322350").
  await expect(page.getByTestId("petrol-price")).toHaveValue("322");
  // ...then type 350 (today's pump price) over it, then check manually.
  await page.getByTestId("petrol-price").fill("350");
  await page.getByTestId("petrol-price").blur();
  // The blur persists async — wait until the typed price is in the database
  // before tapping Check, or the check can read the stale 322 and answer
  // "already latest" instead of "kept yours".
  await expect.poll(() => page.evaluate(() => new Promise<number | null>((resolve) => {
    const req = indexedDB.open("car-calculator");
    req.onsuccess = () => {
      const get = req.result.transaction(["settings"], "readonly").objectStore("settings").get("app");
      get.onsuccess = () => resolve(get.result?.petrolPricePerLitre ?? null);
      get.onerror = () => resolve(null);
    };
    req.onerror = () => resolve(null);
  })), { timeout: 10_000 }).toBe(350);
  await page.getByTestId("check-petrol-price").click();
  await expect(page.getByText(/Your price \(Rs 350, set .*\) is newer than the latest OGRA rate \(Rs 322, 2026-11-21\) — kept yours\./)).toBeVisible();
  await expect(page.getByTestId("petrol-price")).toHaveValue("350");
});

test("expenses tab shows an empty state on a fresh install", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await expect(page.getByText("No expenses yet.")).toBeVisible();
});

test("summary shows Owner keeps exactly once (hero strip only, not the breakdown)", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "Summary", exact: true }).click();
  await expect(page.getByText("Owner keeps")).toHaveCount(1);
});

test("toll sheet: first Lahore plaza is named Kamalia Road Toll Plaza, Chichawatni (not Unnamed)", async ({ page }) => {
  await gotoClean(page);
  await pickTo(page, "Lahore");
  await openTollSheet(page);
  const firstName = page.locator('[data-testid="toll-sheet"] input[placeholder*="Unnamed toll plaza"]').first();
  await expect(firstName).toHaveValue("Kamalia Road Toll Plaza, Chichawatni");
  await expect(page.getByTestId("toll-sheet")).not.toContainText("Unnamed toll plaza");
  // The name is editable: the owner can rename any plaza himself.
  await firstName.fill("Chichawatni Toll Plaza");
  await expect(firstName).toHaveValue("Chichawatni Toll Plaza");
});

test("about no longer says No accounts; saved-routes buttons sit on their own row", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByText("No accounts")).toHaveCount(0);
  await expect(page.getByText(/Works fully offline/)).toBeVisible();
  await expect(page.getByText(/An account is optional/)).toBeVisible();
  // Saved routes section is closed by default — open it first.
  await page.getByTestId("more-routes").click();
  const card = page.locator('[data-testid="saved-routes-list"] article.card').first();
  await expect(card.locator(".row button", { hasText: "Edit km" })).toBeVisible();
  await expect(card.locator(".row button", { hasText: "Delete" })).toBeVisible();
  // The buttons are BELOW the source line, not flowing inside it.
  const sourceBox = await card.locator("small").first().boundingBox();
  const editBox = await card.locator(".row button", { hasText: "Edit km" }).boundingBox();
  expect(sourceBox && editBox && editBox.y >= sourceBox.y + sourceBox.height).toBe(true);
});

test("place sheet offers + popular name; restore text is plain words", async ({ page }) => {
  await gotoClean(page);
  await page.getByTestId("to-input").click();
  await page.getByTestId("to-input").fill("Lahore");
  await page.locator(".picker-main", { hasText: "Lahore" }).first().click();
  await expect(page.getByTestId("place-sheet")).toContainText("+ popular name");
  await page.getByTestId("use-place").click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByText(/file picker in the code/)).toHaveCount(0);
  // Backup section is closed by default — open it first.
  await page.getByTestId("more-backup").click();
  await expect(page.getByText(/Restore replaces this phone's data with the backup file/)).toBeVisible();
});
