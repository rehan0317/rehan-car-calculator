// Screenshots of the recovered quick-settle feature (360x800 viewport).
// Needs `npm run preview` on 127.0.0.1:4173. Usage: node scripts/shot-settled.mjs <outDir>
import { chromium } from "@playwright/test";
const out = process.argv[2] ?? ".";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
await page.goto("http://127.0.0.1:4173/");
await page.evaluate(() => { indexedDB.deleteDatabase("car-calculator"); localStorage.setItem("carapp.trips.formOpen", "0"); });
await page.goto("http://127.0.0.1:4173/");
await page.getByTestId("from-input").waitFor();
await page.waitForFunction(() => (document.querySelector('[data-testid="from-input"]') || {}).value === "Chichawatni", null, { timeout: 30000 });
await page.evaluate(() => new Promise((resolve, reject) => {
  const req = indexedDB.open("car-calculator");
  req.onsuccess = () => {
    const db = req.result;
    const tx = db.transaction(["settings", "trips", "settlements"], "readwrite");
    tx.objectStore("settings").put({ id: "app", petrolPricePerLitre: 322, petrolPriceSetOn: "2026-12-10", petrolStaleDays: 7, driverPct: 40, defaultCarId: null, lastBackupAt: null, persistenceGranted: null, ratePerKm: 43, ratePerKmSetOn: "2026-12-01", avgKmpl: 12, avgKmplSetOn: "2026-12-01", carGivenOn: "2026-10-24", drivingMode: "driver", selfModeSince: null });
    const trip = (id, to, km, bill, saving, date) => ({ id, date, carId: "", carName: "", fromId: "chichawatni", fromName: "Chichawatni", toId: `manual-${to.toLowerCase()}`, toName: to, oneWayKm: km, isReturn: false, totalKm: km, kmOverridden: true, routeSource: "Manual entry", avgKmpl: 12, petrolPricePerLitre: 322, ratePerKm: 43, flatRent: null, toll: 0, other: 0, billTollToCustomer: true, fuelLitres: km / 12, fuelCost: bill - saving, customerRent: bill, totalQuote: bill, estimatedSaving: saving, note: "", createdAt: `${date}T10:00:00.000Z`, updatedAt: `${date}T10:00:00.000Z`, tollPlazas: [], tollIncluded: true, extraCost: 0 });
    tx.objectStore("trips").put(trip("t3", "Arifwala", 126, 5500, 1800, "2026-12-12"));
    tx.objectStore("trips").put(trip("t2", "Multan", 276, 12000, 4000, "2026-12-11"));
    tx.objectStore("trips").put(trip("t1", "Lahore", 482, 21666, 7792, "2026-12-05"));
    tx.objectStore("settlements").put({ id: "s1", createdAt: "2026-12-06T10:00:00.000Z", carId: null, startDate: "2026-12-01", endDate: "2026-12-06", driverName: "Hamza", driverPct: 40, income: 21666, tripFuel: 13874, tripToll: 0, carExpensesAllowable: 0, allowableExpenses: 13874, net: 7792, driverShare: 3116, ownerShare: 4676, totalDeal: 21666, savingTyped: false, updatedAt: "2026-12-06T10:00:00.000Z", snapshot: { income: 21666, tripFuel: 13874, tripToll: 0, carExpensesAllowable: 0, driverPct: 40, totalDeal: 21666, fuelExpense: 13874, otherExpense: 0, savingTyped: false, saving: 7792 }, sourceChangedSinceSaved: false, tripIds: ["t1"], expenseIds: [] });
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => reject(tx.error);
  };
  req.onerror = () => reject(req.error);
}));
await page.reload();
await page.waitForFunction(() => (document.querySelector('[data-testid="from-input"]') || {}).value === "Chichawatni", null, { timeout: 30000 });
await page.getByRole("button", { name: "Trips", exact: true }).click();
await page.locator(".trip-card").first().waitFor();
await page.waitForTimeout(700);
await page.screenshot({ path: `${out}/settled_trips_before.png` });
await page.locator(".trip-card", { hasText: "Multan" }).getByTestId("trip-mark-settled").click();
await page.getByTestId("toast").waitFor();
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/settled_trips_after_tap.png` });
await page.getByTestId("toast").waitFor({ state: "detached", timeout: 6000 });
await page.waitForTimeout(300);
// Arifwala (unsettled, Mark settled button) above Multan (quick-settled, Undo).
await page.locator(".trip-card", { hasText: "Arifwala" }).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 12));
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/settled_trips_mixed.png` });
// Multan (quick-settled) above Lahore (settled inside a full settlement).
await page.locator(".trip-card", { hasText: "Multan" }).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 12));
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/settled_trips_settled.png` });
await page.getByRole("button", { name: "Summary", exact: true }).click();
await page.getByTestId("summary-pending").scrollIntoViewIfNeeded();
await page.waitForTimeout(600);
await page.screenshot({ path: `${out}/settled_summary_strip.png` });
await page.getByRole("button", { name: "Trips", exact: true }).click();
await page.locator(".trip-card", { hasText: "Multan" }).getByTestId("trip-mark-unsettled").click();
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/settled_undo.png` });
await browser.close();
console.log("done");
