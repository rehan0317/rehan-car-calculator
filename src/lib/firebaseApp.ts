/** Firebase setup for the Rehan Car Calculator sync (2026-11-23).
 *
 *  Project: "Rehan Car Calculator" (rehan-car-calculator), free Spark
 *  plan, Email/Password auth enabled, Firestore production mode in
 *  asia-south1. Created under the user's Google account (usaaccj98).
 *
 *  The apiKey below is a PUBLIC client identifier, not a secret: every
 *  Firebase web app ships it in its bundle, and access is governed by
 *  the Firestore security rules (each user only sees users/{own uid}/**),
 *  not by this key. It must never be treated as a password, and no
 *  password is ever stored here — the user types his own password into
 *  the app's sign-up screen.
 *
 *  Init is lazy (firebaseApp() on first use) so the app starts instantly
 *  offline and never blocks on the network when the user is signed out.
 *
 *  2026-12-12: the app config lives here on its own, so Auth and
 *  Firestore can each be loaded on demand without pulling in the other
 *  (lib/auth.ts, lib/sync.ts). firebase.ts re-exports it unchanged.
 */
import { initializeApp, type FirebaseApp } from "firebase/app";

const firebaseConfig = {
  apiKey: "AIzaSyA78WBK1-fkY2SfOmNncQy2L5Etl_Zj_Rw",
  authDomain: "rehan-car-calculator.firebaseapp.com",
  projectId: "rehan-car-calculator",
  storageBucket: "rehan-car-calculator.firebasestorage.app",
  messagingSenderId: "746771596993",
  appId: "1:746771596993:web:3a74963d40676b32a8b640",
};

export const FIREBASE_PROJECT_ID = "rehan-car-calculator";

let app: FirebaseApp | null = null;

export function firebaseApp(): FirebaseApp {
  if (!app) app = initializeApp(firebaseConfig);
  return app;
}
