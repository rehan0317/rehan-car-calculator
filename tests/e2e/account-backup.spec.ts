import { test, expect } from "@playwright/test";
import { gotoClean, expectNoHorizontalScroll, quoteSahiwal } from "./helpers";

/** Account + automatic backup + undo (2026-12-13). No real Firebase call
 *  is made: signed-out states, offline, local validation, undo and the
 *  backup chip are all checked without the network. */

test.beforeEach(async ({ page }) => {
  await gotoClean(page);
});

test("signed out, no data: Account shows 'Not signed in — sign in to back up', Log in / Create account tabs, Forgot password", async ({ page }) => {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByTestId("signed-out-status")).toContainText("Not signed in — sign in to back up");
  await expect(page.getByTestId("auth-tab-login")).toBeVisible();
  await expect(page.getByTestId("auth-tab-signup")).toBeVisible();
  await page.getByTestId("auth-forgot").click();
  await expect(page.getByTestId("auth-reset-send")).toBeVisible();
  await expect(page.getByTestId("auth-password")).toHaveCount(0);
  await page.getByTestId("auth-reset-send").click();
  await expect(page.getByTestId("auth-error")).toContainText("Type the email you signed up with first");
  await page.getByTestId("auth-reset-back").click();
  await expect(page.getByTestId("auth-password")).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test("password show/hide toggle", async ({ page }) => {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByTestId("auth-password").fill("secret1");
  await expect(page.getByTestId("auth-password")).toHaveAttribute("type", "password");
  await page.getByTestId("auth-show-password").click();
  await expect(page.getByTestId("auth-password")).toHaveAttribute("type", "text");
});

test("offline: Account says so, and Log in gives a friendly no-internet error (no network call)", async ({ page, context }) => {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await page.getByTestId("auth-email").fill("rehan@example.com");
  await page.getByTestId("auth-password").fill("123456");
  await page.getByTestId("auth-login").click();
  await expect(page.getByTestId("auth-error")).toContainText("No internet");
  await page.getByTestId("auth-tab-signup").click();
  await expect(page.getByTestId("signed-out-status")).toContainText("Offline");
  await context.setOffline(false);
});

test("signed out with data: a 'Not backed up' chip nudges to the account", async ({ page }) => {
  await quoteSahiwal(page);
  await page.getByTestId("save-trip").click();
  // A fresh file backup hides the old file-backup pill, so the cloud nudge shows.
  await page.getByTestId("backup-pill").click();
  const chip = page.getByTestId("sync-chip");
  await expect(chip).toContainText("Not backed up");
  await expectNoHorizontalScroll(page);
  await chip.click();
  await expect(page.getByTestId("signed-out-status")).toContainText("Your records are only on this phone");
});

test("trip delete: no browser popup, Undo snackbar with a countdown restores it", async ({ page }) => {
  let dialogs = 0;
  page.on("dialog", (d) => { dialogs++; d.dismiss(); });
  await quoteSahiwal(page);
  await page.getByTestId("save-trip").click();
  await page.getByRole("button", { name: "Trips", exact: true }).click();
  await expect(page.locator(".trip-card")).toHaveCount(1);
  await page.getByTestId("delete-trip").click();
  expect(dialogs).toBe(0);
  const snack = page.getByTestId("undo-snackbar");
  await expect(snack).toContainText("Trip deleted");
  await expect(page.getByTestId("undo-countdown")).toHaveText(/^1[0-5]s$/);
  await expect(page.locator(".trip-card")).toHaveCount(0);
  await page.getByTestId("undo-btn").click();
  await expect(page.locator(".trip-card")).toHaveCount(1);
  // It stays after a reload (the undo cleared the tombstone locally).
  await page.reload();
  await page.getByRole("button", { name: "Trips", exact: true }).click();
  await expect(page.locator(".trip-card")).toHaveCount(1);
});

test("several quick deletes stack, each with its own Undo; a delete survives reload", async ({ page }) => {
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  for (const amt of ["1100", "2200", "3300"]) {
    await page.getByTestId("expense-amount").fill(amt);
    await page.getByTestId("expense-category-tyre").click();
    await page.getByRole("button", { name: "Save expense" }).click();
    await expect(page.locator("main")).toContainText(`Rs ${amt.slice(0, 1)},${amt.slice(1)}`);
  }
  await page.getByTestId("delete-expense").first().click();
  await page.getByTestId("delete-expense").first().click();
  await expect(page.getByTestId("undo-snackbar")).toHaveCount(2);
  // Undo the FIRST delete only (the older snackbar).
  await page.getByTestId("undo-btn").first().click();
  await expect(page.getByTestId("undo-snackbar")).toHaveCount(1);
  await expect(page.locator(".expense-row")).toHaveCount(2);
  await page.reload();
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await expect(page.locator(".expense-row")).toHaveCount(2);
});

test("snackbar expires by itself after the undo window", async ({ page }) => {
  test.setTimeout(60_000);
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await page.getByTestId("expense-amount").fill("900");
  await page.getByTestId("expense-category-tyre").click();
  await page.getByRole("button", { name: "Save expense" }).click();
  await page.getByTestId("delete-expense").click();
  await expect(page.getByTestId("undo-snackbar")).toBeVisible();
  await expect(page.getByTestId("undo-snackbar")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator(".expense-row")).toHaveCount(0);
});

test("Backup & restore shows safety copies area; Check for update always finishes", async ({ page }) => {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByTestId("more-backup").click();
  await expect(page.getByTestId("safety-copies-empty")).toBeVisible();
  await page.getByTestId("check-update").click();
  await expect(page.getByTestId("check-update-status")).not.toHaveText(/Checking/, { timeout: 15_000 });
});

/** Signed-in states through the test seam (window.__carTestSeam): a fake
 *  user + a fake sync function, so no real Firebase account is touched. */
test.describe("signed in (test seam, no real Firebase)", () => {
  test("Backed up chip after the automatic sync; a change backs up again by itself", async ({ page }) => {
    await page.addInitScript(() => {
      (window as any).__carSyncCalls = 0;
      (window as any).__carTestSeam = {
        user: { uid: "seam-uid", email: "rehan@example.com" },
        sync: async () => { (window as any).__carSyncCalls++; await new Promise((r) => setTimeout(r, 300)); return { ok: true, uploaded: 0, downloaded: 0, deleted: 0 }; },
        logout: async () => {},
      };
    });
    await page.goto("/");
    const chip = page.getByTestId("sync-chip");
    // First load may chain one quick follow-up backup (settings touched on open).
    await expect(chip).toContainText("Backed up", { timeout: 15_000 });
    await expect(chip).toHaveAttribute("data-tone", "ok");
    const before = await page.evaluate(() => (window as any).__carSyncCalls);
    expect(before).toBeGreaterThanOrEqual(1);
    await page.getByRole("button", { name: "Expenses", exact: true }).click();
    await page.getByTestId("expense-amount").fill("700");
    await page.getByTestId("expense-category-tyre").click();
    await page.getByRole("button", { name: "Save expense" }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__carSyncCalls), { timeout: 10_000 }).toBeGreaterThan(before);
    await page.getByRole("button", { name: "More", exact: true }).click();
    await expect(page.getByTestId("account-email")).toHaveText("rehan@example.com");
    await expect(page.getByTestId("auth-status")).toContainText("Backed up", { timeout: 15_000 });
    await page.getByTestId("more-backup").click();
    await expect(page.getByTestId("cloud-backup-line")).toContainText("Cloud backup: Backed up");
  });

  test("Backup failed chip → tap to retry succeeds", async ({ page }) => {
    await page.addInitScript(() => {
      let n = 0;
      (window as any).__carTestSeam = {
        user: { uid: "seam-uid", email: "rehan@example.com" },
        sync: async () => { n++; if (n === 1) throw new Error("network"); return { ok: true, uploaded: 0, downloaded: 0, deleted: 0 }; },
      };
    });
    await page.goto("/");
    const chip = page.getByTestId("sync-chip");
    await expect(chip).toContainText("Backup failed");
    await chip.click();
    await expect(chip).toContainText("Backed up", { timeout: 15_000 });
  });

  test("offline while signed in: chip says Offline; back online backs up", async ({ page, context }) => {
    await page.addInitScript(() => {
      (window as any).__carTestSeam = { user: { uid: "seam-uid", email: "rehan@example.com" }, sync: async () => ({ ok: true, uploaded: 0, downloaded: 0, deleted: 0 }) };
    });
    await page.goto("/");
    const chip = page.getByTestId("sync-chip");
    await expect(chip).toContainText("Backed up", { timeout: 15_000 });
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(chip).toContainText("Offline");
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(chip).toContainText("Backed up", { timeout: 15_000 });
  });

  test("Log out with unsynced changes warns first and never deletes local data", async ({ page }) => {
    await page.addInitScript(() => {
      (window as any).__carTestSeam = {
        user: { uid: "seam-uid", email: "rehan@example.com" },
        sync: async () => { throw new Error("network"); },
        logout: async () => { (window as any).__loggedOut = true; },
      };
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Expenses", exact: true }).click();
    await page.getByTestId("expense-amount").fill("650");
    await page.getByTestId("expense-category-tyre").click();
    await page.getByRole("button", { name: "Save expense" }).click();
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByTestId("auth-logout").click();
    await expect(page.getByTestId("logout-warn")).toContainText("not reached your account yet");
    await page.getByTestId("logout-cancel").click();
    await expect(page.getByTestId("logout-warn")).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__loggedOut ?? false)).toBe(false);
    await page.getByRole("button", { name: "Expenses", exact: true }).click();
    await expect(page.locator(".expense-row")).toHaveCount(1);
  });
});
