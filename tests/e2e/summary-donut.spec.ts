import { test, expect, type Page } from "@playwright/test";
import { gotoClean, expectNoHorizontalScroll } from "./helpers";

/** Summary donut, iteration 2 (2026-12-06) — ALIVE, not static.
 *  Every category is its own slice (no "Other" bucket); hover (PC) or tap
 *  (mobile) a slice and the centre shows that category's name + amount +
 *  %; tap again / tap the centre / "Back to total" returns to the period
 *  total. Periods are Today / This month / This year / Last 5 years / All.
 *  Run: npx playwright test tests/e2e/summary-donut.spec.ts */

const CATS = [
  { cat: "maintenance", note: "Maint work", amount: 1000 },
  { cat: "repair", note: "Repair work", amount: 2000 },
  { cat: "oil", note: "Oil change", amount: 300 },
  { cat: "petrol", note: "Petrol fill", amount: 500 },
  { cat: "tyre", note: "Tyre check", amount: 700 },
  { cat: "insurance", note: "Insurance", amount: 400 },
  { cat: "food", note: "Food", amount: 250 },
  { cat: "other", note: "Misc", amount: 150 },
] as const;
const COUNTED_TOTAL = CATS.reduce((s, c) => s + c.amount, 0);
const OWNER_KEEPS = 9000; // deal 20000, saving 15000, driver 40%
const HERO_NET = OWNER_KEEPS - COUNTED_TOTAL;
const rs = (n: number) => `Rs ${n.toLocaleString("en-PK")}`;
const pctOf = (n: number) => `${Math.round((n / COUNTED_TOTAL) * 100)}%`;
// Rank order (counted desc) is what the donut/list use; the middle of a
// slice, as a fraction around the ring (0 = top, clockwise).
const RANKED = [...CATS].sort((a, b) => b.amount - a.amount);
function midFraction(cat: string): number {
  let acc = 0;
  for (const c of RANKED) {
    if (c.cat === cat) return (acc + c.amount / 2) / COUNTED_TOTAL;
    acc += c.amount;
  }
  throw new Error(`unknown category ${cat}`);
}

async function seedEightCategories(page: Page) {
  await gotoClean(page);
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  await page.evaluate(({ cats, today, nowISO }) => new Promise<void>((resolve, reject) => {
    const req = indexedDB.open("car-calculator");
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(["settlements", "expenses"], "readwrite");
      tx.objectStore("settlements").put({
        id: "donut-s", createdAt: nowISO, startDate: today, endDate: today,
        carId: null, driverName: "Donut Driver", driverPct: 40, income: 20000, tripFuel: 3000, tripToll: 0,
        carExpensesAllowable: 2000, allowableExpenses: 5000, net: 15000, driverShare: 6000, ownerShare: 9000,
        tripIds: [], expenseIds: [],
        snapshot: { income: 20000, tripFuel: 3000, tripToll: 0, carExpensesAllowable: 2000, driverPct: 40, totalDeal: 20000, fuelExpense: 3000, otherExpense: 2000, savingTyped: false, saving: 15000 },
        sourceChangedSinceSaved: false, totalDeal: 20000, savingTyped: false,
      });
      for (const c of cats) {
        tx.objectStore("expenses").put({
          id: `donut-e-${c.cat}`, date: today, carId: "", carName: "", category: c.cat, amount: c.amount,
          allowable: true, note: c.note, createdAt: nowISO,
        });
      }
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  }), { cats: CATS, today, nowISO: now.toISOString() });
  await page.reload();
  await expect(page.getByTestId("from-input")).toHaveValue("Chichawatni", { timeout: 30_000 });
  await page.getByRole("button", { name: "Summary", exact: true }).click();
  await expect(page.getByTestId("summary-hero")).toContainText(rs(HERO_NET));
}

/** Real pointer point on the ring for a slice whose middle sits at
 *  `midFraction` of the circle (0 = top, clockwise). Clicking the SVG
 *  circle element itself would hit the centre hole (bbox middle), so the
 *  test taps the ring the way a real finger/mouse does. */
async function ringPoint(page: Page, mid: number) {
  // The donut sits below the fold: mouse.click/move never scroll, so the
  // ring must be in the viewport before its box means anything.
  await page.getByTestId("summary-donut").scrollIntoViewIfNeeded();
  const box = await page.getByTestId("summary-donut").boundingBox();
  if (!box) throw new Error("donut not found");
  const angle = -Math.PI / 2 + mid * 2 * Math.PI;
  const r = 70 / 180; // ring centreline radius in viewBox units
  return {
    x: box.x + box.width * (0.5 + r * Math.cos(angle)),
    y: box.y + box.height * (0.5 + r * Math.sin(angle)),
  };
}

test("all 8 categories are separate slices and rows — no Other bucket", async ({ page }) => {
  await seedEightCategories(page);
  for (const c of CATS) {
    await expect(page.getByTestId(`summary-category-${c.cat}`)).toBeVisible();
  }
  await expect(page.getByTestId("summary-category-rest")).toHaveCount(0);
  await expect(page.locator('[data-testid^="summary-donut-slice-"]')).toHaveCount(8);
  // First paint selects the top-ranked category (Repair), so the centre
  // shows it — the period total lives in the hero strip + breakdown.
  const centre = page.locator(".summary-donut-center");
  await expect(centre).toContainText("Repair");
  await expect(centre).toContainText(rs(2000));
  await expect(centre).toContainText(pctOf(2000));
  await expect(page.getByTestId("summary-hero")).toContainText(rs(HERO_NET));
  await expectNoHorizontalScroll(page);
});

test("tap a slice shows that category; tap again / centre / reset returns to total", async ({ page }) => {
  await seedEightCategories(page);
  const centre = page.locator(".summary-donut-center");
  const p = await ringPoint(page, midFraction("petrol"));
  await page.mouse.click(p.x, p.y);
  await expect(centre).toContainText("Petrol");
  await expect(centre).toContainText(rs(500));
  await expect(centre).toContainText(pctOf(500));
  await expect(page.getByTestId("summary-donut-reset")).toBeVisible();
  // The petrol rows expand with the selection.
  await expect(page.locator('article[data-testid="summary-expense"]', { hasText: "Petrol fill" })).toBeVisible();

  // Tap the same slice again -> back to the period total.
  await page.mouse.click(p.x, p.y);
  await expect(centre).toContainText("Expenses counted");
  await expect(centre).toContainText(rs(COUNTED_TOTAL));
  await expect(page.getByTestId("summary-donut-reset")).toHaveCount(0);

  // Tap a slice, then tap the centre hole -> back to total.
  await page.mouse.click(p.x, p.y);
  await expect(centre).toContainText("Petrol");
  await page.getByRole("button", { name: "Show total" }).click();
  await expect(centre).toContainText("Expenses counted");

  // Tap a slice, then the reset button -> back to total.
  await page.mouse.click(p.x, p.y);
  await expect(centre).toContainText("Petrol");
  await page.getByTestId("summary-donut-reset").click();
  await expect(centre).toContainText(rs(COUNTED_TOTAL));
  await expectNoHorizontalScroll(page);
});

test("hover previews a category without pinning it", async ({ page }) => {
  await seedEightCategories(page);
  const centre = page.locator(".summary-donut-center");
  const p = await ringPoint(page, midFraction("oil"));
  await page.mouse.move(p.x, p.y);
  await expect(centre).toContainText("Oil");
  await expect(centre).toContainText(rs(300));
  await expect(centre).toContainText(pctOf(300));
  // Move away: back to the pinned selection (Repair, the top-ranked).
  await page.mouse.move(10, 10);
  await expect(centre).toContainText("Repair");
  await expect(centre).toContainText(rs(2000));
  await expectNoHorizontalScroll(page);
});

test("tapping a list row selects its slice; unticking updates donut + hero at once", async ({ page }) => {
  await seedEightCategories(page);
  const centre = page.locator(".summary-donut-center");
  const hero = page.getByTestId("summary-hero");
  // Tap the Food row: centre shows Food, its row expands.
  await page.getByTestId("summary-category-food").click();
  await expect(centre).toContainText("Food");
  await expect(centre).toContainText(rs(250));
  await expect(page.locator('article[data-testid="summary-expense"]', { hasText: "Food" })).toBeVisible();
  // Untick the only Food expense: counted drops by 250, hero rises by 250.
  const foodRow = page.locator('article[data-testid="summary-expense"]', { hasText: "Food" });
  await foodRow.getByTestId("summary-expense-toggle").uncheck();
  await expect(centre).toContainText("Rs 0"); // Food now counts 0
  await expect(hero).toContainText(rs(HERO_NET + 250));
  await expect(page.getByTestId("summary-result")).toContainText(rs(COUNTED_TOTAL - 250));
  // The Food slice is gone (zero counted); 7 slices remain.
  await expect(page.locator('[data-testid^="summary-donut-slice-"]')).toHaveCount(7);
  // Tick it back on: everything returns.
  await foodRow.getByTestId("summary-expense-toggle").check();
  await expect(centre).toContainText(rs(250));
  await expect(hero).toContainText(rs(HERO_NET));
  await expect(page.locator('[data-testid^="summary-donut-slice-"]')).toHaveCount(8);
  await expectNoHorizontalScroll(page);
});

test("period pills are Today / This month / This year / Last 5 years / All — no This week", async ({ page }) => {
  await seedEightCategories(page);
  for (const name of ["Today", "This month", "This year", "Last 5 years", "All"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "This week", exact: true })).toHaveCount(0);
  // Today's data is in every new period (seeded today, this year).
  for (const name of ["Today", "This month", "This year", "Last 5 years", "All"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.getByTestId("summary-counts")).toContainText("1 settlement(s) · 8 expense(s) in period");
    await expect(page.getByTestId("summary-hero")).toContainText(rs(HERO_NET));
  }
  // Today shows just the date in the cycle line, not a "6 – 6 Dec" range.
  await page.getByRole("button", { name: "Today", exact: true }).click();
  const now = new Date();
  const todayLabel = `${now.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][now.getMonth()]} ${now.getFullYear()}`;
  await expect(page.getByTestId("summary-cycle-line")).toContainText(todayLabel);
  await expectNoHorizontalScroll(page);
});
