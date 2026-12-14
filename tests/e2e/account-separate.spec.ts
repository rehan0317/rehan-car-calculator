import { test, expect, type Page } from "@playwright/test";
import { gotoClean } from "./helpers";

/** Each email keeps its own data on one phone (2026-12-13, Rehan: "har
 *  email ka data alag alag hona chahiye, sync or save"). No real Firebase
 *  account is used: the test seam fakes a switchable login (kept in
 *  localStorage, like Firebase remembers a login) and records which
 *  account every backup ran for. Cloud separation itself is proven in
 *  src/lib/accounts.test.ts against the real syncNow. */

const REHAN = "rehanch0317@gmail.com";
const SECOND = "second@example.com";
const SHOTS = "/workspace/projects/4ea99318-69e6-4a14-8a84-9ad0488b7fc4/work/car-app-shots";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const uids: Record<string, string> = { "rehanch0317@gmail.com": "uid-rehan", "second@example.com": "uid-second" };
    const listeners = new Set<(u: any) => void>();
    const read = () => { try { return JSON.parse(localStorage.getItem("seamAuth") || "null"); } catch { return null; } };
    const set = (u: any) => { localStorage.setItem("seamAuth", JSON.stringify(u)); for (const f of [...listeners]) f(u); };
    (window as any).__carSyncLog = [];
    (window as any).__carTestSeam = {
      watch: (cb: (u: any) => void) => { listeners.add(cb); setTimeout(() => cb(read()), 0); return () => listeners.delete(cb); },
      login: async (email: string) => set({ uid: uids[email] ?? `uid-${email}`, email }),
      signup: async (email: string) => set({ uid: uids[email] ?? `uid-${email}`, email }),
      logout: async () => set(null),
      sync: async (uid: string) => { (window as any).__carSyncLog.push(uid); return { ok: true, uploaded: 0, downloaded: 0, deleted: 0 }; },
    };
  });
  await gotoClean(page);
});

async function shot(page: Page, name: string, testId: string | null) {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate((id) => {
    const el = id ? document.querySelector(`[data-testid="${id}"]`) : null;
    if (el) { el.scrollIntoView({ block: "start" }); window.scrollBy(0, -72); } else window.scrollTo(0, 0);
  }, testId);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}
async function more(page: Page) {
  await page.getByRole("button", { name: "More", exact: true }).click();
}
async function logIn(page: Page, email: string) {
  await more(page);
  await page.getByTestId("auth-email").fill(email);
  await page.getByTestId("auth-password").fill("123456");
  await page.getByTestId("auth-login").click();
  await expect(page.getByTestId("account-email")).toHaveText(email, { timeout: 15_000 });
}
async function logOut(page: Page) {
  await more(page);
  await page.getByTestId("auth-logout").click();
  // The fake backup does not write a merge state, so the unsynced warning
  // may show — "Log out anyway" (the real flow; nothing is deleted).
  const anyway = page.getByTestId("logout-anyway");
  const out = page.getByTestId("auth-email");
  await expect(anyway.or(out)).toBeVisible({ timeout: 15_000 });
  if (await anyway.isVisible()) await anyway.click();
  await more(page);
  await expect(page.getByTestId("auth-email")).toBeVisible({ timeout: 15_000 });
}
async function addExpense(page: Page, amount: string) {
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await page.getByTestId("expense-amount").fill(amount);
  await page.getByTestId("expense-category-tyre").click();
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.locator(".expense-row .expense-amount", { hasText: amount.replace(/\B(?=(\d{3})+(?!\d))/g, ",") })).toHaveCount(1);
}
async function expenseAmounts(page: Page): Promise<string[]> {
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await page.waitForTimeout(300);
  return (await page.locator(".expense-row .expense-amount").allTextContents()).map((s) => s.replace(/[^\d]/g, "")).sort();
}

test("legacy data goes to the first account; a second email starts empty; switching back and forth keeps each account's own records", async ({ page }, info) => {
  // Data from before this change (no account tag), signed out.
  await addExpense(page, "650");
  await logIn(page, REHAN);
  expect(await expenseAmounts(page)).toEqual(["650"]); // claimed by the first account, nothing lost
  await expect(page.getByTestId("sync-chip")).toContainText("Backed up", { timeout: 15_000 });
  if (info.project.name === "small360") {
    await more(page);
    await shot(page, "acct_signed_in", "more-account");
  }

  await logOut(page);
  expect(await expenseAmounts(page)).toEqual([]); // hidden while signed out, NOT deleted
  await more(page);
  await expect(page.getByTestId("guest-space-note")).toBeVisible();
  await expect(page.getByTestId("known-account")).toHaveText([REHAN]);
  if (info.project.name === "small360") {
    await shot(page, "acct_signed_out_known", "more-account");
  }

  await logIn(page, SECOND);
  expect(await expenseAmounts(page)).toEqual([]); // the second email starts empty on this phone
  await addExpense(page, "900");
  expect(await expenseAmounts(page)).toEqual(["900"]);
  if (info.project.name === "small360") {
    await more(page);
    await shot(page, "acct_second_account", null);
  }

  await logOut(page);
  await more(page);
  await expect(page.getByTestId("known-account")).toHaveText([SECOND, REHAN]);
  await page.getByTestId("known-account").filter({ hasText: REHAN }).click();
  await expect(page.getByTestId("auth-email")).toHaveValue(REHAN);
  await page.getByTestId("auth-password").fill("123456");
  await page.getByTestId("auth-login").click();
  await expect(page.getByTestId("account-email")).toHaveText(REHAN, { timeout: 15_000 });
  expect(await expenseAmounts(page)).toEqual(["650"]); // intact, without the second account's 900

  await logOut(page);
  await logIn(page, SECOND);
  expect(await expenseAmounts(page)).toEqual(["900"]);

  // Every backup ran for the account whose records were open (the guard
  // never had to refuse one: the chip stays green).
  await expect(page.getByTestId("sync-chip")).toContainText("Backed up", { timeout: 15_000 });
  const log: string[] = await page.evaluate(() => (window as any).__carSyncLog);
  expect(new Set(log)).toEqual(new Set(["uid-rehan", "uid-second"]));
});

test("delete in account A does not affect account B", async ({ page }) => {
  await logIn(page, REHAN);
  await addExpense(page, "1200");
  await addExpense(page, "300");
  await logOut(page);
  await logIn(page, SECOND);
  await addExpense(page, "450");
  await logOut(page);
  await logIn(page, REHAN);
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await page.locator(".expense-row", { hasText: "1,200" }).getByTestId("delete-expense").click();
  expect(await expenseAmounts(page)).toEqual(["300"]);
  await logOut(page);
  await logIn(page, SECOND);
  expect(await expenseAmounts(page)).toEqual(["450"]);
  await page.getByTestId("delete-expense").click();
  expect(await expenseAmounts(page)).toEqual([]);
  await logOut(page);
  await logIn(page, REHAN);
  expect(await expenseAmounts(page)).toEqual(["300"]);
});

test("offline: a reload opens the signed-in account's own records; logging out offline keeps them; back online they return", async ({ page, context }) => {
  await logIn(page, REHAN);
  await addExpense(page, "650");
  await logOut(page);
  await logIn(page, SECOND);
  await addExpense(page, "900");
  await logOut(page);
  await logIn(page, REHAN);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1500);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId("from-input")).toBeVisible({ timeout: 30_000 });
  expect(await expenseAmounts(page)).toEqual(["650"]);
  await more(page);
  await expect(page.getByTestId("account-email")).toHaveText(REHAN);
  await logOut(page); // signing out works offline
  expect(await expenseAmounts(page)).toEqual([]);
  await page.reload();
  await expect(page.getByTestId("from-input")).toBeVisible({ timeout: 30_000 });
  expect(await expenseAmounts(page)).toEqual([]);
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await logIn(page, REHAN);
  expect(await expenseAmounts(page)).toEqual(["650"]);
});

test("records added while signed out are added to an account only when asked (Keep separate / Add to this account)", async ({ page }, info) => {
  await logIn(page, REHAN);
  await addExpense(page, "650");
  await logOut(page);
  await addExpense(page, "111");
  await logIn(page, REHAN);
  await expect(page.getByTestId("guest-attach")).toContainText("1 record was added on this phone while signed out");
  await page.getByTestId("guest-attach-no").click();
  await expect(page.getByTestId("guest-attach")).toHaveCount(0);
  expect(await expenseAmounts(page)).toEqual(["650"]);
  await logOut(page);
  expect(await expenseAmounts(page)).toEqual(["111"]); // kept separate, still here
  await addExpense(page, "222");
  await logIn(page, REHAN);
  await expect(page.getByTestId("guest-attach")).toContainText("2 records were added");
  if (info.project.name === "small360") {
    await shot(page, "acct_guest_attach", null);
  }
  await page.getByTestId("guest-attach-yes").click();
  await expect(page.getByTestId("acct-note")).toContainText("2 records added to rehanch0317@gmail.com");
  expect(await expenseAmounts(page)).toEqual(["111", "222", "650"]);
  // A safety copy was taken before adding them
  await more(page);
  await page.getByTestId("more-backup").click();
  await expect(page.getByTestId("safety-copies")).toContainText("Before adding signed-out records");
  await logOut(page);
  expect(await expenseAmounts(page)).toEqual([]); // guest space emptied only after the copy was verified
});
