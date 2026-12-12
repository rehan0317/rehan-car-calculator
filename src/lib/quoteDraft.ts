/** Quote draft: the From/To/km the owner had on the Quote screen.
 *  QuoteScreen unmounts when another tab opens (App renders it only while
 *  tab === "quote"), so the draft lives in localStorage — not in component
 *  state — and the quote survives tab switches AND app restarts. Same
 *  pattern as carapp.routeOpen. Pure module, no UI imports. */

export interface QuoteDraft {
  fromId: string | null;
  toId: string | null;
  isReturn: boolean;
  totalOverride: string;
  extraCost: string;
}

export const QUOTE_DRAFT_KEY = "carapp.quoteDraft";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function isStr(v: unknown): v is string { return typeof v === "string"; }

/** Read the draft; null when absent, unreadable, or the wrong shape.
 *  Never throws — a corrupt draft is a missing draft, not a crash. */
export function loadQuoteDraft(storage: Store): QuoteDraft | null {
  try {
    const raw = storage.getItem(QUOTE_DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Record<string, unknown>;
    if (typeof d !== "object" || d === null) return null;
    return {
      fromId: isStr(d.fromId) ? d.fromId : null,
      toId: isStr(d.toId) ? d.toId : null,
      isReturn: d.isReturn !== false,
      totalOverride: isStr(d.totalOverride) ? d.totalOverride : "",
      extraCost: isStr(d.extraCost) ? d.extraCost : "",
    };
  } catch {
    return null;
  }
}

/** Write the draft. Never throws (private-mode / full storage = no-op). */
export function saveQuoteDraft(draft: QuoteDraft, storage: Store): void {
  try {
    storage.setItem(QUOTE_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* storage unavailable — the quote just won't survive a tab switch */
  }
}

/** Drop the draft (used when the owner clears the quote). Never throws. */
export function clearQuoteDraft(storage: Store): void {
  try {
    storage.removeItem(QUOTE_DRAFT_KEY);
  } catch {
    /* ignore */
  }
}
