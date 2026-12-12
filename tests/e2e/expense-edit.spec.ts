import { test, expect } from "@playwright/test";
import { gotoClean } from "./helpers";

/** Expense Edit (2026-11-23, owner's request): every expense row gets an
 *  Edit button next to Delete; editing loads the row into the form and
 *  Save becomes "Save changes". Run:
 *  npx playwright test tests/e2e/expense-edit.spec.ts --project small360 --project small320 */

async function addExpense(page: any, amount: string, note: string) {
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  await page.getByTestId("expense-amount").fill(amount);
  await page.getByTestId("expense-note").fill(note);
  await page.getByRole("button", { name: "Save expense", exact: true }).click();
  await expect(page.getByText("Expense saved.")).toBeVisible();
}

test("edit an expense: amount + note change, total updates, no duplicate row", async ({ page }) => {
  await gotoClean(page);
  await addExpense(page, "1000", "Oil change");
  const row = page.locator("article.expense-row", { hasText: "Oil change" });
  await expect(row).toContainText("Rs 1,000");
  await row.getByTestId("edit-expense").click();
  await expect(page.getByRole("heading", { name: "Edit expense" })).toBeVisible();
  await expect(page.getByTestId("expense-amount")).toHaveValue("1000");
  await expect(page.getByTestId("expense-note")).toHaveValue("Oil change");
  await page.getByTestId("expense-amount").fill("1500");
  await page.getByTestId("expense-note").fill("Oil + filter");
  await page.getByTestId("save-expense").click();
  await expect(page.getByText("Expense updated.")).toBeVisible();
  await expect(page.locator("article.expense-row", { hasText: "Oil + filter" })).toContainText("Rs 1,500");
  await expect(page.locator("article.expense-row")).toHaveCount(1);
  await expect(page.getByText("Total (all expenses):")).toContainText("Rs 1,500");
  await expect(page.getByRole("heading", { name: "Add car expense" })).toBeVisible();
});

test("cancel edit leaves the expense unchanged", async ({ page }) => {
  await gotoClean(page);
  await addExpense(page, "1000", "Oil change");
  const row = page.locator("article.expense-row", { hasText: "Oil change" });
  await row.getByTestId("edit-expense").click();
  await page.getByTestId("expense-amount").fill("9999");
  await page.getByTestId("cancel-edit-expense").click();
  await expect(page.locator("article.expense-row", { hasText: "Oil change" })).toContainText("Rs 1,000");
  await expect(page.getByTestId("expense-amount")).toHaveValue("");
});

test("edit keeps the Summary tick (countInSummary survives the update)", async ({ page }) => {
  await gotoClean(page);
  await addExpense(page, "1000", "Oil change");
  // Tick state lives on the Summary tab; the row starts ticked.
  await page.getByRole("button", { name: "Summary", exact: true }).click();
  const sumRow = page.locator('article[data-testid="summary-expense"]', { hasText: "Oil change" });
  await expect(sumRow.getByTestId("summary-expense-toggle")).toBeChecked();
  // Untick it, then edit the expense — the unticked state must survive.
  await sumRow.getByTestId("summary-expense-toggle").uncheck();
  await page.getByRole("button", { name: "Expenses", exact: true }).click();
  const row = page.locator("article.expense-row", { hasText: "Oil change" });
  await row.getByTestId("edit-expense").click();
  await page.getByTestId("expense-amount").fill("1200");
  await page.getByTestId("save-expense").click();
  await expect(page.getByText("Expense updated.")).toBeVisible();
  await page.getByRole("button", { name: "Summary", exact: true }).click();
  const sumRow2 = page.locator('article[data-testid="summary-expense"]', { hasText: "Oil change" });
  await expect(sumRow2.getByTestId("summary-expense-toggle")).not.toBeChecked();
  await expect(sumRow2).toContainText("Rs 1,200");
});
