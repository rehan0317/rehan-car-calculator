/** Firebase Auth, loaded on demand (2026-12-12, slow-net round).
 *
 *  The app is offline-first and an account is optional, so Firebase no
 *  longer sits in the first JavaScript download: this module pulls
 *  firebase/auth (and the shared app config in ./firebase) in its own
 *  chunk the first time it is needed — right after the first paint, to
 *  restore a remembered login. Same calls as before, same behaviour;
 *  only WHEN the code loads changed.
 */
export interface AuthUserInfo { uid: string; email: string | null }

let currentUid: string | null = null;
/** The signed-in uid as last reported by Firebase (null = signed out or
 *  not known yet) — the same value `firebaseAuth().currentUser?.uid` gave. */
export function currentAuthUid(): string | null { return currentUid; }

// Each function destructures exactly what it uses from the dynamic
// import, so the bundler keeps only those parts of firebase/auth.
const fbAuth = async () => {
  const { getAuth } = await import("firebase/auth");
  const { firebaseApp } = await import("./firebaseApp");
  return getAuth(firebaseApp());
};

export async function watchAuth(cb: (u: AuthUserInfo | null) => void): Promise<() => void> {
  const { onAuthStateChanged } = await import("firebase/auth");
  return onAuthStateChanged(await fbAuth(), (u) => {
    currentUid = u?.uid ?? null;
    cb(u ? { uid: u.uid, email: u.email } : null);
  });
}

export async function signUpWithEmail(email: string, password: string): Promise<void> {
  const { createUserWithEmailAndPassword } = await import("firebase/auth");
  await createUserWithEmailAndPassword(await fbAuth(), email, password);
}

export async function logInWithEmail(email: string, password: string): Promise<void> {
  const { signInWithEmailAndPassword } = await import("firebase/auth");
  await signInWithEmailAndPassword(await fbAuth(), email, password);
}

export async function logOut(): Promise<void> {
  const { signOut } = await import("firebase/auth");
  await signOut(await fbAuth());
}

/** Forgot password (2026-12-13): Firebase emails a reset link. */
export async function sendPasswordReset(email: string): Promise<void> {
  const { sendPasswordResetEmail } = await import("firebase/auth");
  await sendPasswordResetEmail(await fbAuth(), email);
}
