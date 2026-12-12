import { test, expect, type Page } from "@playwright/test";
import { gotoClean, expectNoHorizontalScroll } from "./helpers";

/** Smart offline helper v2 (2026-11-25): the screenshot cases — the
 *  helper understands Roman Urdu spelling variants, computes a bill
 *  for any place from the seed routes (no saved trip needed), and
 *  remembers the last bill for follow-ups. All offline. */

async function seedNoTrips(page: Page) {
  const today = new Date().toISOString().slice(0, 10);
  await page.evaluate((setOn) => new Promise<void>((resolve, reject) => {
    const req = indexedDB.open("car-calculator");
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(["settings"], "readwrite");
      tx.objectStore("settings").put({
        id: "app", petrolPricePerLitre: 322, petrolPriceSetOn: setOn, petrolStaleDays: 7,
        driverPct: 40, defaultCarId: null, lastBackupAt: null, persistenceGranted: null,
        ratePerKm: 43, ratePerKmSetOn: "2026-11-13",
        avgKmpl: 12, avgKmplSetOn: "2026-11-13",
        carGivenOn: "2026-10-24",
      });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  }), today);
  await page.reload();
  await expect(page.getByTestId("from-input")).toHaveValue("Chichawatni", { timeout: 30_000 });
}

async function openHelper(page: Page) {
  await page.getByTestId("helper-fab").click();
  await expect(page.getByTestId("helper-sheet")).toBeVisible();
  // The seed routes load (from cache) when the chat opens — give the
  // state one beat to land before asking, or the first bill would be
  // computed with no routes.
  await page.waitForTimeout(1000);
}

async function ask(page: Page, text: string) {
  await page.getByTestId("helper-input").fill(text);
  await page.getByTestId("helper-send").click();
}

test("screenshot cases: kasa ho + the three bill phrasings, no saved trips", async ({ page }) => {
  await gotoClean(page);
  // The live petrol check must not move the seeded 322 mid-test.
  await page.route("https://oilprices.pk/api/latest", (route) => route.abort());
  await seedNoTrips(page);
  await openHelper(page);

  await ask(page, "kasa ho");
  await expect(page.getByTestId("helper-msg").last()).toContainText("Main theek hoon");

  await ask(page, "lahore k bil");
  let answer = page.getByTestId("helper-msg").last();
  await expect(answer).toContainText("482 km");
  await expect(answer).toContainText("Rs 21,666");
  await expect(answer).toContainText("Rs 7,792");

  await ask(page, "Lahore ka bill kitna");
  answer = page.getByTestId("helper-msg").last();
  await expect(answer).toContainText("Rs 21,666");
  await expect(answer).toContainText("Rs 7,792");

  await ask(page, "lahore ka bill bnao rs43 k hisab sa");
  answer = page.getByTestId("helper-msg").last();
  await expect(answer).toContainText("Rs 21,666");
  await expectNoHorizontalScroll(page);
});

test("follow-up: fuel and saving after the bill mean Lahore's", async ({ page }) => {
  await gotoClean(page);
  await page.route("https://oilprices.pk/api/latest", (route) => route.abort());
  await seedNoTrips(page);
  await openHelper(page);

  await ask(page, "Lahore ka bill kitna");
  await expect(page.getByTestId("helper-msg").last()).toContainText("Rs 21,666");

  await ask(page, "fuel kitna");
  let answer = page.getByTestId("helper-msg").last();
  await expect(answer).toContainText("40.17 L");
  await expect(answer).toContainText("Rs 12,934");

  await ask(page, "saving kitni");
  answer = page.getByTestId("helper-msg").last();
  await expect(answer).toContainText("Lahore ki saving Rs 7,792 hai");
  await expectNoHorizontalScroll(page);
});

test("one-way bill halves the km and the toll", async ({ page }) => {
  await gotoClean(page);
  await page.route("https://oilprices.pk/api/latest", (route) => route.abort());
  await seedNoTrips(page);
  await openHelper(page);

  await ask(page, "Lahore ka bill one way");
  const answer = page.getByTestId("helper-msg").last();
  await expect(answer).toContainText("241 km");
  await expect(answer).toContainText("Rs 10,833");
  await expectNoHorizontalScroll(page);
});
