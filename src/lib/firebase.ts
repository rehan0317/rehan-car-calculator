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
 */
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";
import { firebaseApp } from "./firebaseApp";

export { firebaseApp, FIREBASE_PROJECT_ID } from "./firebaseApp";

export function firebaseAuth(): Auth {
  return getAuth(firebaseApp());
}

export function firebaseDb(): Firestore {
  return getFirestore(firebaseApp());
}
