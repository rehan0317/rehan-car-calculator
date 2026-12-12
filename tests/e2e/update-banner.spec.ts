// Update banner + build stamp (2026-11-23): the owner kept refreshing and
// could not feel updates — the old build never said a new one was ready,
// and the static "1.0.1" never changed between deploys. The banner itself
// only appears when a real service-worker update lands (a second build),
// so it cannot be triggered in a single-build E2E run; what IS asserted
// here is the build stamp that lets the owner tell builds apart. The
// banner code path (watchServiceWorkerUpdate / applyServiceWorkerUpdate)
// is verified by tsc + by the live check after the next deploy.
import { test, expect } from "@playwright/test";
import { gotoClean } from "./helpers";

test("More > About shows the build stamp (date + time, PKT)", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  const stamp = page.getByTestId("build-stamp");
  await expect(stamp).toBeVisible();
  await expect(stamp).toHaveText(/\d{1,2} [A-Z][a-z]{2} \d{4} · \d{2}:\d{2} PKT/);
});

test("no update banner on a fresh install (nothing newer exists yet)", async ({ page }) => {
  await gotoClean(page);
  await expect(page.getByTestId("update-banner")).toHaveCount(0);
});

// "Check for update" (2026-11-25): the owner found no update option
// anywhere — the banner only appears when the phone itself detects a new
// build. This button forces one check on demand. In a single-build run
// there is nothing newer, so the "latest" status is expected; "found" is
// accepted too (a stale worker in the profile would be a real update).
test("More > About has a Check for update button that reports a status", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  const btn = page.getByTestId("check-update");
  await expect(btn).toBeVisible();
  await btn.click();
  const status = page.getByTestId("check-update-status");
  await expect(status).toBeVisible();
  await expect(status).toHaveText(/latest version|new version is ready/);
});
