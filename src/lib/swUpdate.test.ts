import { describe, expect, it } from "vitest";
import { checkForUpdate } from "./swUpdate";

/** "Check for update" must always finish (2026-12-13 bug: it hung on
 *  "Checking for update…" because reg.update() waits for the whole
 *  ~21 MB precache install). */
function fakeReg(o: { waiting?: boolean; installing?: boolean; update: () => Promise<void>; fireFound?: number }) {
  const listeners: Array<() => void> = [];
  const reg: any = {
    waiting: o.waiting ? {} : null,
    installing: o.installing ? {} : null,
    addEventListener: (_: string, fn: () => void) => { listeners.push(fn); },
    removeEventListener: () => {},
    update: () => {
      if (o.fireFound !== undefined) setTimeout(() => { reg.installing = {}; listeners.forEach((f) => f()); }, o.fireFound);
      return o.update();
    },
  };
  return { getRegistration: async () => reg };
}

describe("checkForUpdate always settles", () => {
  it("nothing new → latest", async () => {
    expect(await checkForUpdate(fakeReg({ update: async () => {} }), 200)).toBe("latest");
  });
  it("a worker already waiting → ready", async () => {
    expect(await checkForUpdate(fakeReg({ waiting: true, update: async () => {} }), 200)).toBe("ready");
  });
  it("update() hangs while the new build downloads → 'downloading' as soon as updatefound fires", async () => {
    expect(await checkForUpdate(fakeReg({ update: () => new Promise(() => {}), fireFound: 10 }), 500)).toBe("downloading");
  });
  it("update() hangs with no news (offline / very slow) → timeout, never stuck", async () => {
    expect(await checkForUpdate(fakeReg({ update: () => new Promise(() => {}) }), 50)).toBe("timeout");
  });
  it("update() fails → timeout message", async () => {
    expect(await checkForUpdate(fakeReg({ update: async () => { throw new Error("net"); } }), 200)).toBe("timeout");
  });
  it("no service worker / no registration → unsupported", async () => {
    expect(await checkForUpdate(undefined, 50)).toBe("unsupported");
    expect(await checkForUpdate({ getRegistration: async () => undefined }, 50)).toBe("unsupported");
  });
});
