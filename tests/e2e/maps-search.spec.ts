import { test, expect } from "@playwright/test";
import { gotoClean, expectNoHorizontalScroll } from "./helpers";

/** Google-Maps-style offline search (2026-12-12): relevance + prominence
 *  + proximity ranking, suggestion rows with type · district · km,
 *  category chips, recent/favourite, place sheet, voice search. */

test.beforeEach(async ({ page }) => {
  await gotoClean(page);
});

test("'multan' puts Multan city first with district + km on the row", async ({ page }) => {
  await page.getByTestId("to-input").click();
  await page.getByTestId("to-input").fill("multan");
  const first = page.locator(".picker-main").first();
  await expect(first).toContainText("Multan");
  await expect(first).toContainText("City · Multan · 138 km");
  await expectNoHorizontalScroll(page);
});

test("typo 'multna' still surfaces Multan city", async ({ page }) => {
  await page.getByTestId("to-input").click();
  await page.getByTestId("to-input").fill("multna");
  await expect(page.locator(".picker-main", { hasText: "City · Multan · 138 km" }).first()).toBeVisible();
});

test("place sheet shows km, toll, bill preview, time and direction; Use selects", async ({ page }) => {
  await page.getByTestId("rate-per-km").fill("43");
  await page.getByTestId("to-input").click();
  await page.getByTestId("to-input").fill("multan");
  await page.locator(".picker-main").first().click();
  const sheet = page.getByTestId("place-sheet");
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Multan");
  await expect(sheet).toContainText("276 km"); // 138 x 2 return
  await expect(sheet).toContainText("Rs 200"); // toll return 100 + 100
  await expect(sheet).toContainText("Rs 12,068"); // 43 x 276 + 200
  await expect(sheet).toContainText("West of Chichawatni");
  await expectNoHorizontalScroll(page);
  await page.getByTestId("use-place").click();
  await expect(page.getByTestId("to-input")).toHaveValue("Multan");
  await expect(page.getByTestId("total-km-override")).toHaveValue("276", { timeout: 10_000 });
});

test("chips: Cities filters, Nearby stays within 75 km, Recent remembers picks", async ({ page }) => {
  await page.getByTestId("to-input").click();
  await page.getByTestId("picker-chip-cities").click();
  await page.getByTestId("to-input").fill("multan");
  await expect(page.locator(".picker-main").first()).toContainText("City · Multan · 138 km");
  await expect(page.locator(".picker")).not.toContainText("Multaniwala");

  await page.getByTestId("to-input").fill("");
  await page.getByTestId("picker-chip-nearby").click();
  const nearbyFirst = page.locator(".picker-main").first();
  await expect(nearbyFirst).toBeVisible();
  const nearbyText = await page.locator(".picker").innerText();
  expect(nearbyText).not.toContain("138 km");

  // Pick Multan, reopen: Recent chip + empty-query Recent section.
  await page.getByTestId("picker-chip-all").click();
  await page.getByTestId("to-input").fill("multan");
  await page.locator(".picker-main").first().click();
  await page.getByTestId("use-place").click();
  await expect(page.getByTestId("to-input")).toHaveValue("Multan");
  await page.getByTestId("to-input").click();
  await expect(page.locator(".picker")).toContainText("Recent");
  await expect(page.locator(".picker-main").first()).toContainText("Multan");
  await page.getByTestId("picker-chip-recent").click();
  await expect(page.locator(".picker-main").first()).toContainText("City · Multan · 138 km");
  await expectNoHorizontalScroll(page);
});

test("favourite star saves the place and empty search shows Saved first", async ({ page }) => {
  await page.getByTestId("to-input").click();
  await page.getByTestId("to-input").fill("multan");
  await page.getByLabel("Save Multan as favourite").first().click();
  await expect(page.getByLabel("Remove Multan from favourites").first()).toBeVisible();
  await page.getByTestId("to-input-clear").click();
  await expect(page.locator(".picker")).toContainText("Saved");
  await expect(page.locator(".picker-main").first()).toContainText("City · Multan · 138 km");
  await expectNoHorizontalScroll(page);
});

test("mic button is hidden when speech recognition is unsupported", async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as any).SpeechRecognition;
    delete (window as any).webkitSpeechRecognition;
  });
  await gotoClean(page);
  await expect(page.getByTestId("to-input-mic")).toHaveCount(0);
  await expect(page.getByTestId("from-input-mic")).toHaveCount(0);
});

test("voice search fills the query from the transcript", async ({ page }) => {
  await page.addInitScript(() => {
    const FakeRecognition = class {
      lang = "";
      interimResults = false;
      maxAlternatives = 1;
      onresult: any = null;
      onend: any = null;
      onerror: any = null;
      start() {
        setTimeout(() => {
          this.onresult?.({ results: [[{ transcript: "Multan" }]] });
          this.onend?.();
        }, 10);
      }
      abort() {}
    };
    (window as any).SpeechRecognition = FakeRecognition;
    (window as any).webkitSpeechRecognition = FakeRecognition;
  });
  await gotoClean(page);
  await page.getByTestId("to-input-mic").click();
  await expect(page.getByTestId("to-input")).toHaveValue("Multan");
  await expect(page.locator(".picker-main").first()).toContainText("City · Multan · 138 km");
});
