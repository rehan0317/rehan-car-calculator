import { describe, expect, it } from "vitest";
import { AutoSync, DEBOUNCE_MS, RETRY_STEPS_MS, SYNC_TIMEOUT_MS, VISIBLE_RESYNC_MS, retryDelay, statusView, timeAgo, type SyncState } from "./autoSync";

/** Fake clock + timers so every trigger runs deterministically. */
function harness(opts: { online?: boolean; fail?: number; hang?: boolean; firstSync?: boolean } = {}) {
  let now = Date.parse("2026-12-13T10:00:00.000Z");
  let online = opts.online ?? true;
  let failLeft = opts.fail ?? 0;
  const timers: Array<{ at: number; fn: () => void; id: number }> = [];
  let nextId = 1;
  const calls: string[] = [];
  const states: SyncState[] = [];
  const snapshots: string[] = [];
  let synced = new Set<string>(opts.firstSync ? [] : ["u1"]);
  let resolveHang: (() => void) | null = null;
  const c = new AutoSync({
    sync: async (uid) => {
      calls.push(uid);
      if (opts.hang) return new Promise((r) => { resolveHang = () => r({ ok: true, uploaded: 0, downloaded: 0, deleted: 0 }); });
      if (failLeft > 0) { failLeft--; throw new Error("network"); }
      synced.add(uid);
      return { ok: true, uploaded: 1, downloaded: 0, deleted: 0 };
    },
    isOnline: () => online,
    now: () => now,
    setTimer: (fn, ms) => { const id = nextId++; timers.push({ at: now + ms, fn, id }); return id; },
    clearTimer: (h) => { const i = timers.findIndex((t) => t.id === h); if (i >= 0) timers.splice(i, 1); },
    onState: (s) => states.push(s),
    hasSyncedBefore: async (uid) => synced.has(uid),
    beforeFirstSync: async (uid) => { snapshots.push(uid); },
  });
  const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  const advance = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > end) break;
      timers.shift();
      now = t.at;
      t.fn();
      await flush();
    }
    now = end;
    await flush();
  };
  return { c, calls, states, snapshots, flush, advance, setOnline: (v: boolean) => { online = v; }, release: () => resolveHang?.(), get now() { return now; } };
}

describe("automatic backup triggers (2026-12-13)", () => {
  it("syncs on sign-in / app open with a remembered login", async () => {
    const h = harness();
    h.c.setUser({ uid: "u1", email: "r@x.com" });
    await h.flush();
    expect(h.calls).toEqual(["u1"]);
    expect(h.c.current.phase).toBe("ok");
    expect(h.c.current.lastSyncAt).toBeTruthy();
  });

  it("debounces changes: several quick edits → ONE sync, DEBOUNCE_MS after the last", async () => {
    const h = harness();
    h.c.setUser({ uid: "u1", email: null });
    await h.flush();
    h.c.notifyChange();
    await h.advance(1000);
    h.c.notifyChange();
    await h.advance(1000);
    h.c.notifyChange();
    expect(h.c.current.pending).toBe(true);
    await h.advance(DEBOUNCE_MS - 1);
    expect(h.calls.length).toBe(1);
    await h.advance(1);
    expect(h.calls.length).toBe(2);
    expect(h.c.current.pending).toBe(false);
    expect(DEBOUNCE_MS).toBeGreaterThanOrEqual(3000);
    expect(DEBOUNCE_MS).toBeLessThanOrEqual(5000);
  });

  it("signed out: changes never sync", async () => {
    const h = harness();
    h.c.setUser(null);
    h.c.notifyChange();
    await h.advance(60_000);
    expect(h.calls).toEqual([]);
    expect(h.c.current.phase).toBe("signedOut");
  });

  it("offline: no attempt, status offline; coming back online syncs at once", async () => {
    const h = harness({ online: false });
    h.c.setUser({ uid: "u1", email: null });
    await h.flush();
    expect(h.calls).toEqual([]);
    expect(h.c.current.phase).toBe("offline");
    h.c.notifyChange();
    await h.advance(DEBOUNCE_MS);
    expect(h.calls).toEqual([]);
    h.setOnline(true);
    h.c.goOnline();
    await h.flush();
    expect(h.calls).toEqual(["u1"]);
    expect(h.c.current.phase).toBe("ok");
  });

  it("failure retries with backoff (5 s, 15 s, …) and recovers; never throws", async () => {
    const h = harness({ fail: 2 });
    h.c.setUser({ uid: "u1", email: null });
    await h.flush();
    expect(h.c.current.phase).toBe("error");
    expect(h.c.current.nextRetryAt).toBe(h.now + RETRY_STEPS_MS[0]);
    await h.advance(RETRY_STEPS_MS[0]);
    expect(h.calls.length).toBe(2);
    expect(h.c.current.failures).toBe(2);
    await h.advance(RETRY_STEPS_MS[1]);
    expect(h.calls.length).toBe(3);
    expect(h.c.current.phase).toBe("ok");
    expect(h.c.current.failures).toBe(0);
    expect(retryDelay(99)).toBe(RETRY_STEPS_MS[RETRY_STEPS_MS.length - 1]);
  });

  it("manual retry runs at once even while a backoff timer waits", async () => {
    const h = harness({ fail: 1 });
    h.c.setUser({ uid: "u1", email: null });
    await h.flush();
    expect(h.c.current.phase).toBe("error");
    await h.c.syncNowManual();
    expect(h.calls.length).toBe(2);
    expect(h.c.current.phase).toBe("ok");
  });

  it("only one sync at a time; a trigger during a sync queues ONE re-run", async () => {
    const h = harness({ hang: true });
    h.c.setUser({ uid: "u1", email: null });
    await h.flush();
    void h.c.syncNowManual();
    void h.c.syncNowManual();
    await h.flush();
    expect(h.calls.length).toBe(1);
  });

  it("a hung sync is released after SYNC_TIMEOUT_MS as a failure, then retried", async () => {
    const h = harness({ hang: true });
    h.c.setUser({ uid: "u1", email: null });
    await h.flush();
    await h.advance(SYNC_TIMEOUT_MS);
    expect(h.c.current.phase).toBe("error");
    expect(h.c.current.error).toMatch(/timed out/);
  });

  it("undo hold: a delete's change-sync waits until the undo window ends", async () => {
    const h = harness();
    h.c.setUser({ uid: "u1", email: null });
    await h.flush();
    h.c.hold(h.now + 15_000);
    h.c.notifyChange();
    await h.advance(DEBOUNCE_MS + 1000);
    expect(h.calls.length).toBe(1);
    await h.advance(15_000);
    expect(h.calls.length).toBe(2);
  });

  it("undo hold released early (Undo tapped) → normal debounce", async () => {
    const h = harness();
    h.c.setUser({ uid: "u1", email: null });
    await h.flush();
    h.c.hold(h.now + 15_000);
    h.c.notifyChange();
    h.c.release();
    await h.advance(DEBOUNCE_MS);
    expect(h.calls.length).toBe(2);
  });

  it("coming back to the app re-syncs only after VISIBLE_RESYNC_MS (or when something waits)", async () => {
    const h = harness();
    h.c.setUser({ uid: "u1", email: null });
    await h.flush();
    h.c.appVisible();
    await h.flush();
    expect(h.calls.length).toBe(1);
    await h.advance(VISIBLE_RESYNC_MS);
    h.c.appVisible();
    await h.flush();
    expect(h.calls.length).toBe(2);
  });

  it("first sync of an account on this phone takes a safety snapshot first", async () => {
    const h = harness({ firstSync: true });
    h.c.setUser({ uid: "u1", email: null });
    await h.flush();
    expect(h.snapshots).toEqual(["u1"]);
    await h.c.syncNowManual();
    expect(h.snapshots).toEqual(["u1"]); // only the first time
  });

  it("signing out cancels pending timers", async () => {
    const h = harness();
    h.c.setUser({ uid: "u1", email: null });
    await h.flush();
    h.c.notifyChange();
    h.c.setUser(null);
    await h.advance(DEBOUNCE_MS * 2);
    expect(h.calls.length).toBe(1);
  });
});

describe("backup status wording", () => {
  const base: SyncState = { phase: "ok", email: "r@x.com", lastSyncAt: "2026-12-13T09:58:00.000Z", pending: false, failures: 0, nextRetryAt: null, lastResult: null, error: null };
  const now = Date.parse("2026-12-13T10:00:00.000Z");
  it("every state reads in plain English", () => {
    expect(statusView(base, now).text).toBe("Backed up · 2 min ago");
    expect(statusView(base, now).chip).toBe("Backed up · 2m");
    expect(statusView({ ...base, lastSyncAt: "2026-12-13T09:59:50.000Z" }, now).chip).toBe("Backed up");
    expect(statusView({ ...base, phase: "syncing" }, now).text).toBe("Syncing…");
    expect(statusView({ ...base, phase: "offline" }, now).text).toMatch(/^Offline — will back up when online/);
    expect(statusView({ ...base, phase: "error" }, now).text).toMatch(/^Backup failed — tap to retry/);
    expect(statusView({ ...base, phase: "error" }, now).action).toBe("retry");
    expect(statusView({ ...base, phase: "signedOut" }, now).text).toMatch(/^Not signed in — sign in to back up/);
    expect(statusView({ ...base, phase: "signedOut" }, now, { hasData: true }).tone).toBe("warn");
    expect(statusView({ ...base, pending: true }, now).chip).toBe("Syncing…");
    expect(statusView({ ...base, phase: "error" }, now).chip).toBe("Retry backup");
  });
  it("timeAgo", () => {
    expect(timeAgo(null, now)).toBe("never");
    expect(timeAgo("2026-12-13T09:59:50.000Z", now)).toBe("just now");
    expect(timeAgo("2026-12-13T07:00:00.000Z", now)).toBe("3 h ago");
    expect(timeAgo("2026-12-10T10:00:00.000Z", now)).toBe("3 d ago");
  });
});
