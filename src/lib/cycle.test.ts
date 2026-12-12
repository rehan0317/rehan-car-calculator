import { describe, expect, it } from "vitest";
import {
  cycleMonthRange,
  cyclePosition,
  cycleWeekRange,
  DEFAULT_CAR_GIVEN_ON,
  formatRangeShort,
} from "./cycle";

// Anchor is the day the car was given: 2026-10-24 (owner's words).
// Verified by hand: 2026-11-23 is Month 1's LAST day, Week 5 (21–27 Nov).
const A = DEFAULT_CAR_GIVEN_ON;

describe("cycleMonthRange", () => {
  it("2026-11-23 is Month 1, 24 Oct – 23 Nov", () => {
    expect(cycleMonthRange(A, new Date("2026-11-23T12:00:00"))).toEqual({
      start: "2026-10-24",
      end: "2026-11-23",
      n: 1,
    });
  });
  it("2026-11-24 starts Month 2, 24 Nov – 23 Dec", () => {
    expect(cycleMonthRange(A, new Date("2026-11-24T12:00:00"))).toEqual({
      start: "2026-11-24",
      end: "2026-12-23",
      n: 2,
    });
  });
  it("anchor day itself is Month 1", () => {
    expect(cycleMonthRange(A, new Date("2026-10-24T12:00:00"))).toEqual({
      start: "2026-10-24",
      end: "2026-11-23",
      n: 1,
    });
  });
  it("before the anchor is month 0 with the first month's range", () => {
    expect(cycleMonthRange(A, new Date("2026-10-23T12:00:00"))).toEqual({
      start: "2026-10-24",
      end: "2026-11-23",
      n: 0,
    });
  });
  it("anchor day 31 clamps to the short month's last day", () => {
    expect(cycleMonthRange("2026-01-31", new Date("2026-03-15T12:00:00"))).toEqual({
      start: "2026-02-28",
      end: "2026-03-30",
      n: 2,
    });
  });
});

describe("cycleWeekRange", () => {
  it("2026-11-23 is Week 5, 21–27 Nov", () => {
    expect(cycleWeekRange(A, new Date("2026-11-23T12:00:00"))).toEqual({
      start: "2026-11-21",
      end: "2026-11-27",
      n: 5,
    });
  });
  it("week boundaries: 30 Oct is still Week 1, 31 Oct is Week 2", () => {
    expect(cycleWeekRange(A, new Date("2026-10-30T12:00:00"))).toEqual({
      start: "2026-10-24",
      end: "2026-10-30",
      n: 1,
    });
    expect(cycleWeekRange(A, new Date("2026-10-31T12:00:00"))).toEqual({
      start: "2026-10-31",
      end: "2026-11-06",
      n: 2,
    });
  });
  it("2026-11-28 is Week 6, 28 Nov – 4 Dec (24 Nov is still Week 5)", () => {
    expect(cycleWeekRange(A, new Date("2026-11-24T12:00:00"))).toEqual({
      start: "2026-11-21",
      end: "2026-11-27",
      n: 5,
    });
    expect(cycleWeekRange(A, new Date("2026-11-28T12:00:00"))).toEqual({
      start: "2026-11-28",
      end: "2026-12-04",
      n: 6,
    });
  });
  it("before the anchor is week 0 with the first week's range", () => {
    expect(cycleWeekRange(A, new Date("2026-10-23T12:00:00"))).toEqual({
      start: "2026-10-24",
      end: "2026-10-30",
      n: 0,
    });
  });
});

describe("cyclePosition", () => {
  it("2026-11-23: Month 1, Week 5", () => {
    const p = cyclePosition(A, new Date("2026-11-23T12:00:00"));
    expect(p.monthN).toBe(1);
    expect(p.weekM).toBe(5);
    expect(p.month).toEqual({ start: "2026-10-24", end: "2026-11-23", n: 1 });
    expect(p.week).toEqual({ start: "2026-11-21", end: "2026-11-27", n: 5 });
  });
});

describe("formatRangeShort", () => {
  it("spans months with both month names", () => {
    expect(formatRangeShort({ start: "2026-10-24", end: "2026-11-23" })).toBe("24 Oct – 23 Nov 2026");
  });
  it("same month shows the range once", () => {
    expect(formatRangeShort({ start: "2026-11-21", end: "2026-11-27" })).toBe("21 – 27 Nov 2026");
  });
  it("a single day (Today) shows just the date", () => {
    expect(formatRangeShort({ start: "2026-12-06", end: "2026-12-06" })).toBe("6 Dec 2026");
  });
});
