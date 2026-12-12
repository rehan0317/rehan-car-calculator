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

/** Force one update check right now. True when a new worker is already
 * installing/waiting; the watcher still raises the banner when it finishes
 * installing, so a "false" here only means "nothing found yet". */
export async function forceUpdateCheck(): Promise<boolean> {
  if (!("serviceWorker" in navigator)) return false;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return false;
    await reg.update();
    return !!(reg.waiting || reg.installing);
  } catch {
    return false;
  }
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
