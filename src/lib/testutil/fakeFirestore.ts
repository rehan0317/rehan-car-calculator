/** In-memory stand-in for the few firebase/firestore calls sync.ts uses
 *  (collection, doc, getDocs, writeBatch, getFirestore). Tests only. */
export const cloud = new Map<string, any>(); // full doc path -> data
export const net = { offline: false };

export function resetCloud() { cloud.clear(); net.offline = false; }

const fail = () => { const e: any = new Error("offline"); e.code = "unavailable"; throw e; };

export const fakeFirestoreModule = {
  getFirestore: () => ({}),
  collection: (_fs: any, path: string) => ({ path }),
  doc: (_fs: any, path: string) => ({ path }),
  getDocs: async (ref: { path: string }) => {
    if (net.offline) fail();
    const prefix = ref.path + "/";
    const docs = [...cloud.entries()]
      .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes("/"))
      .map(([k, v]) => ({ id: k.slice(prefix.length), data: () => JSON.parse(JSON.stringify(v)) }));
    return { docs };
  },
  writeBatch: () => {
    const ops: Array<() => void> = [];
    return {
      set: (ref: { path: string }, data: any) => { ops.push(() => cloud.set(ref.path, JSON.parse(JSON.stringify(data)))); },
      delete: (ref: { path: string }) => { ops.push(() => cloud.delete(ref.path)); },
      commit: async () => { if (net.offline) fail(); for (const op of ops) op(); },
    };
  },
};
