/** Automatic cloud backup controller (2026-12-13).
 *
 *  Owns WHEN a sync runs; ./sync owns HOW. Pure logic with injected
 *  clock/timers/network, so every trigger is unit-tested without
 *  Firebase. Rules:
 *  - Signed in → sync on sign-in / app open (setUser), when the phone
 *    comes back online (goOnline), when the app returns to view after a
 *    while (appVisible), and DEBOUNCE_MS after any local change
 *    (notifyChange). Undo windows can HOLD the change-sync (hold()) so a
 *    delete's tombstone waits until its undo window ends.
 *  - Only one sync at a time; a trigger during a sync queues ONE re-run.
 *  - A failed sync retries with backoff (5 s, 15 s, 45 s, 2 min, 5 min…).
 *  - Offline → no attempt; status says it will back up when online.
 *  - A sync that hangs (Firestore waits for the network forever) is
 *    released after SYNC_TIMEOUT_MS and counted as a failure.
 *  - Never throws into the UI; status is reported through onState.
 */
import type { SyncResult } from "./sync";

export const DEBOUNCE_MS = 4_000;
export const RETRY_STEPS_MS = [5_000, 15_000, 45_000, 120_000, 300_000];
export const SYNC_TIMEOUT_MS = 90_000;
/** Coming back to the app re-syncs only if the last sync is older than this. */
export const VISIBLE_RESYNC_MS = 60_000;

export type SyncPhase = "signedOut" | "idle" | "syncing" | "ok" | "offline" | "error";

export interface SyncState {
  phase: SyncPhase;
  email: string | null;
  lastSyncAt: string | null; // ISO
  /** local change waiting for its debounced sync (or the undo hold) */
  pending: boolean;
  /** failed attempts in a row */
  failures: number;
  nextRetryAt: number | null; // epoch ms
  lastResult: SyncResult | null;
  error: string | null;
}

export interface Deps {
  sync: (uid: string) => Promise<SyncResult>;
  isOnline: () => boolean;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (h: unknown) => void;
  onState: (s: SyncState) => void;
  /** after a successful sync (the App reloads its lists) */
  onSynced?: (r: SyncResult) => void;
  /** before the FIRST sync of an account on this phone (snapshot hook) */
  beforeFirstSync?: (uid: string) => Promise<void>;
  /** true when this uid already synced on this phone before */
  hasSyncedBefore?: (uid: string) => Promise<boolean>;
}

export function retryDelay(failures: number): number {
  return RETRY_STEPS_MS[Math.min(Math.max(failures, 1), RETRY_STEPS_MS.length) - 1];
}

export class AutoSync {
  private uid: string | null = null;
  private running = false;
  private rerun = false;
  private debounceH: unknown = null;
  private retryH: unknown = null;
  private holdUntil = 0;
  private state: SyncState = { phase: "signedOut", email: null, lastSyncAt: null, pending: false, failures: 0, nextRetryAt: null, lastResult: null, error: null };

  constructor(private d: Deps) {}

  get current(): SyncState { return this.state; }

  private set(p: Partial<SyncState>) {
    this.state = { ...this.state, ...p };
    this.d.onState(this.state);
  }

  /** Sign-in / sign-out / remembered login on app open. */
  setUser(u: { uid: string; email: string | null } | null, lastSyncAt: string | null = null): void {
    this.clearTimers();
    if (!u) {
      this.uid = null;
      this.set({ phase: "signedOut", email: null, pending: false, failures: 0, nextRetryAt: null, error: null, lastSyncAt });
      return;
    }
    this.uid = u.uid;
    this.set({ email: u.email, lastSyncAt, failures: 0, nextRetryAt: null, error: null, phase: this.d.isOnline() ? "idle" : "offline" });
    void this.trigger("login");
  }

  /** Any local data change (save, edit, delete, undo). */
  notifyChange(): void {
    if (!this.uid) return;
    this.set({ pending: true });
    this.scheduleDebounce();
  }

  /** Hold change-syncs until `untilMs` (undo window). */
  hold(untilMs: number): void {
    this.holdUntil = Math.max(this.holdUntil, untilMs);
    if (this.state.pending) this.scheduleDebounce();
  }

  /** End the hold early (undo tapped / snackbar dismissed). */
  release(): void {
    this.holdUntil = 0;
    if (this.state.pending) this.scheduleDebounce();
  }

  goOnline(): void {
    if (!this.uid) return;
    if (this.state.phase === "offline") this.set({ phase: "idle" });
    void this.trigger("online");
  }

  goOffline(): void {
    if (!this.uid) return;
    if (!this.running) this.set({ phase: "offline" });
  }

  appVisible(): void {
    if (!this.uid) return;
    const last = this.state.lastSyncAt ? Date.parse(this.state.lastSyncAt) : 0;
    if (this.state.pending || this.state.phase === "error" || this.d.now() - last >= VISIBLE_RESYNC_MS) void this.trigger("visible");
  }

  /** Manual "Back up now" / "tap to retry". */
  syncNowManual(): Promise<void> { return this.trigger("manual"); }

  private scheduleDebounce() {
    if (this.debounceH) this.d.clearTimer(this.debounceH);
    const wait = Math.max(DEBOUNCE_MS, this.holdUntil - this.d.now());
    this.debounceH = this.d.setTimer(() => { this.debounceH = null; void this.trigger("change"); }, wait);
  }

  private clearTimers() {
    if (this.debounceH) { this.d.clearTimer(this.debounceH); this.debounceH = null; }
    if (this.retryH) { this.d.clearTimer(this.retryH); this.retryH = null; }
  }

  async trigger(_reason: string): Promise<void> {
    const uid = this.uid;
    if (!uid) return;
    if (!this.d.isOnline()) { this.set({ phase: "offline" }); return; }
    if (this.running) { this.rerun = true; return; }
    this.running = true;
    if (this.retryH) { this.d.clearTimer(this.retryH); this.retryH = null; }
    if (this.debounceH) { this.d.clearTimer(this.debounceH); this.debounceH = null; }
    const wasPending = this.state.pending;
    this.set({ phase: "syncing", pending: false, nextRetryAt: null });
    try {
      if (this.d.beforeFirstSync && this.d.hasSyncedBefore && !(await this.d.hasSyncedBefore(uid))) {
        await this.d.beforeFirstSync(uid);
      }
      const r = await withTimeout(this.d.sync(uid), SYNC_TIMEOUT_MS, this.d);
      if (this.uid !== uid) return; // signed out / switched meanwhile
      this.set({ phase: "ok", lastSyncAt: new Date(this.d.now()).toISOString(), failures: 0, error: null, lastResult: r });
      this.d.onSynced?.(r);
    } catch (e: any) {
      if (this.uid !== uid) return;
      const failures = this.state.failures + 1;
      const offline = !this.d.isOnline();
      const delay = retryDelay(failures);
      this.set({ phase: offline ? "offline" : "error", failures, pending: this.state.pending || wasPending, error: String(e?.message ?? e ?? "failed"), nextRetryAt: offline ? null : this.d.now() + delay });
      if (!offline) this.retryH = this.d.setTimer(() => { this.retryH = null; void this.trigger("retry"); }, delay);
    } finally {
      this.running = false;
      if (this.rerun && this.uid === uid) {
        this.rerun = false;
        if (this.state.phase === "ok") void this.trigger("rerun");
      } else {
        this.rerun = false;
      }
    }
  }

  dispose(): void { this.clearTimers(); this.uid = null; }
}

function withTimeout<T>(p: Promise<T>, ms: number, d: Pick<Deps, "setTimer" | "clearTimer">): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const h = d.setTimer(() => reject(new Error("Backup timed out")), ms);
    p.then((v) => { d.clearTimer(h); resolve(v); }, (e) => { d.clearTimer(h); reject(e); });
  });
}

// ---- What the owner sees ---------------------------------------------------

export function timeAgo(iso: string | null, nowMs: number): string {
  if (!iso) return "never";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "never";
  const s = Math.max(0, Math.round((nowMs - t) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  return `${days} d ago`;
}

/** Chip-sized "Backed up" label: fits 320 px ("Backed up", "Backed up · 2m"). */
export function chipAgo(iso: string | null, nowMs: number): string {
  const t = timeAgo(iso, nowMs);
  if (t === "just now" || t === "never") return "Backed up";
  return `Backed up · ${t.replace(" min ago", "m").replace(" h ago", "h").replace(" d ago", "d")}`;
}

export type Tone = "ok" | "busy" | "warn" | "error" | "muted";

export interface StatusView {
  /** full sentence (More > Account) */
  text: string;
  /** short chip label (app bar, fits 320 px) */
  chip: string;
  tone: Tone;
  /** what tapping the chip does */
  action: "retry" | "signin" | "none";
}

export function statusView(s: SyncState, nowMs: number, opts: { hasData?: boolean } = {}): StatusView {
  switch (s.phase) {
    case "signedOut":
      return opts.hasData
        ? { text: "Not signed in — sign in to back up. Your data is only on this phone.", chip: "Not backed up", tone: "warn", action: "signin" }
        : { text: "Not signed in — sign in to back up.", chip: "Sign in", tone: "muted", action: "signin" };
    case "syncing":
      return { text: "Syncing…", chip: "Syncing…", tone: "busy", action: "none" };
    case "offline":
      return { text: s.lastSyncAt ? `Offline — will back up when online. Last backup ${timeAgo(s.lastSyncAt, nowMs)}.` : "Offline — will back up when online.", chip: "Offline", tone: "muted", action: "none" };
    case "error":
      return { text: `Backup failed — tap to retry.${s.nextRetryAt ? ` Trying again by itself in ${Math.max(1, Math.round((s.nextRetryAt - nowMs) / 1000))} s.` : ""}`, chip: "Retry backup", tone: "error", action: "retry" };
    case "ok":
    case "idle":
    default:
      if (!s.lastSyncAt) return { text: "Waiting for the first backup…", chip: "Syncing…", tone: "busy", action: "none" };
      if (s.pending) return { text: `Changes waiting to back up · last backup ${timeAgo(s.lastSyncAt, nowMs)}`, chip: "Syncing…", tone: "busy", action: "none" };
      return { text: `Backed up · ${timeAgo(s.lastSyncAt, nowMs)}`, chip: chipAgo(s.lastSyncAt, nowMs), tone: "ok", action: "none" };
  }
}
