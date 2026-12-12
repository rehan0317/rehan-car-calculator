import { test, expect } from "@playwright/test";
import { gotoClean, expectNoHorizontalScroll } from "./helpers";

/** UI simplify (2026-11-24): the More tab folds into sections — same
 *  features, nothing removed, just shorter. Account + Car open by
 *  default; Backup + Saved routes closed; the choice is remembered. */

test("More sections: Account + Car open, Backup + Saved routes closed by default", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Account & sync" })).toBeVisible();
  await expect(page.getByTestId("auth-email")).toBeVisible();
  await expect(page.getByTestId("car-given-on")).toBeVisible();
  await expect(page.getByTestId("odo-given")).toBeVisible();
  // Closed sections: their bodies are not in the page at all.
  await expect(page.getByText("Download backup (JSON)")).toHaveCount(0);
  await expect(page.getByTestId("saved-routes-list")).toHaveCount(0);
  // The build stamp (About) stays visible — it is not a folded section.
  await expect(page.getByTestId("build-stamp")).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test("More sections: tapping a toggle opens and closes it, and the choice survives a reload", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByTestId("more-backup").click();
  await expect(page.getByText("Download backup (JSON)")).toBeVisible();
  await expect(page.getByText("Restore replaces this phone's data with the backup file.")).toBeVisible();
  await page.getByTestId("more-routes").click();
  await expect(page.getByTestId("saved-routes-list")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("from-input")).toHaveValue("Chichawatni", { timeout: 30_000 });
  await page.getByRole("button", { name: "More", exact: true }).click();
  // Both choices remembered: still open after the reload.
  await expect(page.getByText("Download backup (JSON)")).toBeVisible();
  await expect(page.getByTestId("saved-routes-list")).toBeVisible();
  // Closing one sticks too.
  await page.getByTestId("more-backup").click();
  await expect(page.getByText("Download backup (JSON)")).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test("More sections: Car folds shut and the odometer fields hide with it", async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByTestId("car-given-on")).toBeVisible();
  await page.getByTestId("more-car").click();
  await expect(page.getByTestId("car-given-on")).toHaveCount(0);
  await expect(page.getByTestId("odo-latest")).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});
