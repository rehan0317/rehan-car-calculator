import { test, expect } from "@playwright/test";
import { gotoClean, expectNoHorizontalScroll } from "./helpers";

/** Account & sync (2026-11-23, email+password + Firebase): the More tab
 *  gains an "Account & sync" section. These tests pin the signed-out UI
 *  and the LOCAL validation only — no real Firebase call is ever made
 *  (invalid inputs fail before any network), so they run offline. */

test.beforeEach(async ({ page }) => {
  await gotoClean(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
});

test("Account & sync section shows email/password + Create account / Log in", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "Account & sync" })).toBeVisible();
  await expect(page.getByTestId("auth-email")).toBeVisible();
  await expect(page.getByTestId("auth-password")).toBeVisible();
  await expect(page.getByTestId("auth-signup")).toBeVisible();
  await expect(page.getByTestId("auth-login")).toBeVisible();
  await expect(page.getByTestId("auth-status")).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test("invalid email shows an error and never signs in", async ({ page }) => {
  await page.getByTestId("auth-email").fill("notanemail");
  await page.getByTestId("auth-password").fill("123456");
  await page.getByTestId("auth-login").click();
  await expect(page.getByTestId("auth-error")).toContainText("doesn't look right");
  await expect(page.getByTestId("auth-status")).toHaveCount(0);
});

test("short password shows an error", async ({ page }) => {
  await page.getByTestId("auth-email").fill("rehan@example.com");
  await page.getByTestId("auth-password").fill("123");
  await page.getByTestId("auth-signup").click();
  await expect(page.getByTestId("auth-error")).toContainText("at least 6 characters");
});
