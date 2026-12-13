import { test, expect } from "@playwright/test";
import { gotoClean } from "./helpers";

/** Routes list shows real place names (not osm- IDs), seed routes can be
 *  hidden/restored from More, and custom places can be deleted from the
 *  Quote screen. Run: npx playwright test tests/e2e/routes-manage.spec.ts
 *  --project small360 --project small320 */

test.beforeEach(async ({ page }) => {
  await gotoClean(page);
});

test("More: routes show place names, no osm- IDs", async ({ page }) => {
  await page.getByRole("button", { name: "More", exact: true }).click();
  // Saved routes section is closed by default — open it first.
  await page.getByTestId("more-routes").click();
  const list = page.getByTestId("saved-routes-list");
  // "Jawad Avenue" is a seed route whose destination id is osm-11004212900 —
  // the list must show the name, never the raw id.
  await page.getByPlaceholder("Search routes…").fill("Jawad");
  await expect(list).toContainText("Chichawatni → Jawad Avenue");
  await expect(list).not.toContainText("osm-");
  await page.getByPlaceholder("Search routes…").fill("Lahore");
  await expect(list).toContainText("Chichawatni → Lahore");
});

test("More: delete (hide) a route, restore it from Hidden routes", async ({ page }) => {
  await page.getByRole("button", { name: "More", exact: true }).click();
  // Saved routes section is closed by default — open it first.
  await page.getByTestId("more-routes").click();
  const list = page.getByTestId("saved-routes-list");
  await page.getByPlaceholder("Search routes…").fill("Chichawatni Arifwala");
  // 22,512-place seed has mesh routes too, and the list caps at 30 rows:
  // a bare "Arifwala" shows 30 other-hub Arifwala routes first and the
  // Chichawatni one never renders. The full "Chichawatni Arifwala"
  // narrows it to exactly that route.
  await expect(list).toContainText("Arifwala");
  // Three routes share the display name (the city + two villages also
  // called Arifwala) — pin the real one by its km, 62.6 (Google Maps).
  const card = list.locator("article.card", { hasText: "Chichawatni → Arifwala · 62.6 km" }).first();
  await expect(card).toContainText("Chichawatni → Arifwala");
  // 2026-12-13: one tap hides it, with an Undo snackbar (no confirm step).
  await card.getByTestId("delete-route").click();
  await expect(page.getByText(/Route hidden\. You can restore/)).toBeVisible();
  await expect(page.getByTestId("undo-snackbar")).toContainText("Route hidden");
  await expect(list).not.toContainText("Chichawatni → Arifwala · 62.6 km");
  const hidden = page.getByTestId("hidden-routes");
  await hidden.getByText("Hidden routes").click();
  await expect(hidden).toContainText("Chichawatni → Arifwala");
  await hidden.getByTestId("restore-route").click();
  await expect(page.getByText(/Route restored/)).toBeVisible();
  await expect(list).toContainText("Chichawatni → Arifwala · 62.6 km");
});

test("Quote: add a custom place, delete it from Your added places", async ({ page }) => {
  await page.getByText("Not found — add as custom place").click();
  await page.getByPlaceholder("Place name, e.g. Chak 112/12-L").fill("Test Chak 99");
  await page.getByPlaceholder("Km from Chichawatni").fill("25");
  await page.getByRole("button", { name: "Add place", exact: true }).click();
  await expect(page.getByText(/Place added/)).toBeVisible();
  await expect(page.getByText("Your added places:")).toBeVisible();
  await expect(page.locator("text=Test Chak 99")).toBeVisible();
  await page.getByTestId("delete-custom-place").click();
  await expect(page.getByText(/"Test Chak 99" deleted/)).toBeVisible();
  // The list row is gone (the name still appears in the confirmation
  // message above, so the row is checked via its Delete button, not the name).
  await expect(page.getByTestId("delete-custom-place")).toHaveCount(0);
  await expect(page.getByText("Your added places:")).toHaveCount(0);
});
