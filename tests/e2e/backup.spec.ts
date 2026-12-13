import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { validateBackup } from "../../src/lib/backup";
import { SCHEMA_VERSION } from "../../src/lib/db";
import { gotoClean, pickTo, setRates } from "./helpers";

/** H11/H12 + backup -> wipe -> restore round-trip, end to end (v2: no car
 *  setup needed — rates live on the Quote screen). */

test("backup downloads as valid JSON, wipe, restore brings the trip back", async ({ page }) => {
  await gotoClean(page);

  // One trip, straight from the Quote screen.
  await pickTo(page, "Sahiwal");
  await setRates(page);
  await page.getByTestId("save-trip").click();
  await expect(page.getByText(/Trip saved/)).toBeVisible();

  // Download the backup and validate it in Node.
  await page.getByRole("button", { name: "More", exact: true }).click();
  // Backup section is closed by default — open it first.
  await page.getByTestId("more-backup").click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByText("Download backup (JSON)", { exact: true }).click();
  const download = await downloadPromise;
  const path = await download.path();
  const parsed = JSON.parse(await readFile(path!, "utf-8"));
  const v = validateBackup(parsed);
  expect(v.ok).toBe(true);
  expect(v.counts?.trips).toBe(1);
  expect(parsed.schemaVersion).toBe(SCHEMA_VERSION);

  // Wipe: delete the trip, then restore from the downloaded file (Replace).
  // 2026-12-13: delete is one tap (Undo snackbar, no popup).
  await page.getByRole("button", { name: "Trips", exact: true }).click();
  await page.getByText("Delete", { exact: true }).click();
  await expect(page.getByText("No trips yet")).toBeVisible();
  await page.getByRole("button", { name: "More", exact: true }).click();
  // Two confirms now: (1) restore this backup, (2) the backup holds a trip
  // deleted after it was made — bring it back? (deletes stick unless the
  // owner explicitly says yes). Accept both.
  const seen: string[] = [];
  page.on("dialog", (d) => { seen.push(d.message()); void d.accept(); });
  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles(path!);
  await expect(page.getByText("Restore done")).toBeVisible();
  expect(seen.length).toBe(2);
  expect(seen[1]).toContain("you deleted later");
  await page.getByRole("button", { name: "Trips", exact: true }).click();
  await expect(page.getByText("Chichawatni → Sahiwal")).toBeVisible();
  await expect(page.getByText("Rs 5,668", { exact: true })).toBeVisible();
});
