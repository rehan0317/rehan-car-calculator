// Service-worker update watcher (2026-11-23): the PWA's injected
// registration only checks for a new service worker on load, and the open
// page keeps running the old bundle until it reloads — so the owner had to
// refresh again and again (twice per deploy) and still could not tell the
// builds apart. This watcher checks while the app is OPEN (on mount, every
// 5 minutes, and whenever the app comes back into view) and raises a banner
// the moment a new build is ready, so one tap applies it.
export function watchServiceWorkerUpdate(onUpdateReady: () => void): () => void {
  if (!("serviceWorker" in navigator)) return () => {};
  let stopped = false;
  let reg: ServiceWorkerRegistration | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const check = () => {
    if (stopped || !reg) return;
    // A failed update check just means "not yet" — never throw the app.
    reg.update().catch(() => {});
  };

  const onUpdateFound = () => {
    const worker = reg?.installing;
    if (!worker) return;
    worker.addEventListener("statechange", () => {
      // A new worker is installed and ready — but only an UPDATE if a
      // controller already exists (first install has none).
      if (worker.state === "installed" && navigator.serviceWorker.controller) {
        onUpdateReady();
      }
    });
  };

  const onVisibility = () => {
    if (!document.hidden) check();
  };

  navigator.serviceWorker
    .getRegistration()
    .then((r) => {
      if (stopped || !r) return;
      reg = r;
      reg.addEventListener("updatefound", onUpdateFound);
      check();
      timer = setInterval(check, 5 * 60 * 1000);
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("focus", check);
    })
    .catch(() => {});

  return () => {
    stopped = true;
    if (timer !== null) clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("focus", check);
    if (reg) reg.removeEventListener("updatefound", onUpdateFound);
  };
}

export type UpdateCheckResult = "latest" | "ready" | "downloading" | "timeout" | "unsupported";

/** Force one update check right now — and ALWAYS finish (2026-12-13).
 *
 *  Bug seen on the live app: "Checking for update…" never ended.
 *  reg.update() only resolves after the new worker has finished
 *  INSTALLING, and installing means precaching ~21 MB of seed data; on a
 *  slow connection that takes minutes, or never ends offline. Now the
 *  check races three things and settles on the first:
 *  - a worker already waiting → "ready" (show Reload),
 *  - `updatefound` / an installing worker → "downloading" (the banner
 *    appears by itself once it is installed),
 *  - update() resolved with nothing new → "latest",
 *  - nothing within `timeoutMs` → "timeout" (honest message, retry).
 *  `container` is injectable for unit tests. */
export async function checkForUpdate(
  container: { getRegistration: () => Promise<any> } | undefined = typeof navigator !== "undefined" && "serviceWorker" in navigator ? navigator.serviceWorker : undefined,
  timeoutMs = 12_000,
): Promise<UpdateCheckResult> {
  if (!container) return "unsupported";
  let reg: any;
  try {
    reg = await withTimeout(container.getRegistration(), timeoutMs);
  } catch {
    return "timeout";
  }
  if (!reg) return "unsupported";
  if (reg.waiting) return "ready";
  if (reg.installing) return "downloading";
  return new Promise<UpdateCheckResult>((resolve) => {
    let done = false;
    const finish = (r: UpdateCheckResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { reg.removeEventListener?.("updatefound", onFound); } catch { /* ignore */ }
      resolve(r);
    };
    const onFound = () => finish(reg.waiting ? "ready" : "downloading");
    const timer = setTimeout(() => finish(reg.waiting ? "ready" : reg.installing ? "downloading" : "timeout"), timeoutMs);
    try { reg.addEventListener?.("updatefound", onFound); } catch { /* ignore */ }
    Promise.resolve()
      .then(() => reg.update())
      .then(() => finish(reg.waiting ? "ready" : reg.installing ? "downloading" : "latest"))
      .catch(() => finish(reg.waiting ? "ready" : "timeout"));
  });
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/** Old boolean form, kept for callers: true when a new worker is
 *  installing or waiting. */
export async function forceUpdateCheck(): Promise<boolean> {
  const r = await checkForUpdate();
  return r === "ready" || r === "downloading";
}

/** Tell the waiting worker to take over, then reload once it does. */
export function applyServiceWorkerUpdate(): void {
  if (!("serviceWorker" in navigator)) {
    location.reload();
    return;
  }
  let reloaded = false;
  const reloadOnce = () => {
    if (reloaded) return;
    reloaded = true;
    location.reload();
  };
  navigator.serviceWorker.addEventListener("controllerchange", reloadOnce);
  navigator.serviceWorker
    .getRegistration()
    .then((reg) => {
      // skipWaiting is already in the generated SW, so a waiting worker
      // usually activates on its own; the message is the belt-and-braces
      // path for a worker that is still waiting.
      if (reg?.waiting) reg.waiting.postMessage({ type: "SKIP_WAITING" });
      // No waiting worker (it already activated) — reload now.
      else setTimeout(reloadOnce, 500);
    })
    .catch(reloadOnce);
  // Safety net: never leave the owner staring at a dead button.
  setTimeout(reloadOnce, 5000);
}
