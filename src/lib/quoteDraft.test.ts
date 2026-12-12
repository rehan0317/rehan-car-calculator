import { describe, expect, it } from "vitest";
import {
  clearQuoteDraft, loadQuoteDraft, QUOTE_DRAFT_KEY, saveQuoteDraft, type QuoteDraft,
} from "./quoteDraft";

function memStore(initial?: string): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  let value: string | null = initial ?? null;
  return {
    getItem: () => value,
    setItem: (_k: string, v: string) => { value = v; },
    removeItem: () => { value = null; },
  };
}

const draft: QuoteDraft = { fromId: "chichawatni", toId: "lahore", isReturn: true, totalOverride: "500", extraCost: "200" };

describe("quoteDraft", () => {
  it("round-trips a draft", () => {
    const s = memStore();
    saveQuoteDraft(draft, s);
    expect(loadQuoteDraft(s)).toEqual(draft);
  });

  it("returns null when nothing is stored", () => {
    expect(loadQuoteDraft(memStore())).toBeNull();
  });

  it("returns null on corrupt JSON, never throws", () => {
    expect(loadQuoteDraft(memStore("{not json"))).toBeNull();
  });

  it("fills missing fields with defaults", () => {
    const s = memStore(JSON.stringify({ toId: "lahore" }));
    expect(loadQuoteDraft(s)).toEqual({ fromId: null, toId: "lahore", isReturn: true, totalOverride: "", extraCost: "" });
  });

  it("clear removes the draft", () => {
    const s = memStore();
    saveQuoteDraft(draft, s);
    clearQuoteDraft(s);
    expect(loadQuoteDraft(s)).toBeNull();
    expect(s.getItem(QUOTE_DRAFT_KEY)).toBeNull();
  });

  it("a one-way draft restores isReturn false", () => {
    const s = memStore();
    saveQuoteDraft({ ...draft, isReturn: false }, s);
    expect(loadQuoteDraft(s)?.isReturn).toBe(false);
  });
});
