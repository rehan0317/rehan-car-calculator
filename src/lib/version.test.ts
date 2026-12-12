import { describe, expect, it } from "vitest";
import { formatBuildStamp } from "./version";

describe("formatBuildStamp", () => {
  it("converts UTC to PKT (UTC+5)", () => {
    // 2026-11-23 15:47 UTC = 20:47 PKT.
    expect(formatBuildStamp("2026-11-23T15:47:00.000Z")).toBe("23 Nov 2026 · 20:47 PKT");
  });

  it("rolls the day over past midnight PKT", () => {
    // 2026-11-23 20:00 UTC = 2026-11-24 01:00 PKT.
    expect(formatBuildStamp("2026-11-23T20:00:00.000Z")).toBe("24 Nov 2026 · 01:00 PKT");
  });

  it("returns 'Build time unknown' for empty or invalid input", () => {
    expect(formatBuildStamp("")).toBe("Build time unknown");
    expect(formatBuildStamp("not-a-date")).toBe("Build time unknown");
  });
});
