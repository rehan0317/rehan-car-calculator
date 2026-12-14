# One phone, several emails — each account's data is separate (2026-12-13)

Rehan's decision: "har email ka data alag alag hona chahiye, sync or save".

## How it works

Every account has its **own Dexie database** on the phone. The schema is the same
everywhere (SCHEMA_VERSION 7, unchanged — no migration). Code: `src/lib/accounts.ts`.

| Database | Whose | When it is open |
|---|---|---|
| `car-calculator` (the one every phone already had) | ONE account, tagged in its meta as `account:owner` | That account is signed in |
| `car-calculator-u-<uid>` | Any other account | That account is signed in |
| `car-calculator-guest` | Nobody (signed-out space) | Signed out, after the legacy database has an owner |

- **Old data on a phone (no tag)** belongs to the account it already synced with
  (`sync:uid` — on Rehan's phone that is his own account), otherwise to the **first
  account that signs in**. It is never copied or merged into a second account.
- **A second email** starts empty on the phone; its own cloud data downloads into
  its own database on the first sync, and its changes go only to its own cloud.
- **Switching back** opens the first account's database again — intact, offline too
  (the last open database is remembered in `localStorage` `carapp.activeDb` and
  opened before the login is known, so the right records show at once).
- **Sync guard:** before every backup the app checks the open database belongs to the
  signed-in uid (`activeDbOwnedBy`); a sync that is already running when the account
  switches keeps using the database it started on (`syncNow` pins it).
- **Re-mount on switch:** the whole app re-mounts on the new database (`main.tsx`),
  so no screen, undo snackbar or timer from the previous account survives the switch.
  The open tab is kept.

## Signed out (decision)

Safest option chosen:

- Before anybody has signed in on a phone, signed-out use is the (untagged) legacy
  database — it becomes the first account's, as above.
- After that (e.g. after Log out), signed-out use opens a **separate guest space**.
  The account's records are hidden while signed out — never deleted — and come back
  on the next login.
- If anything was added in the guest space, the next login **asks**:
  "N records were added on this phone while signed out. Add them to <email>?"
  **[Add to this account]** takes a safety copy of the account first, copies every
  guest record in (a row the account already has with the same id keeps the newer
  copy; a copied row the account had deleted earlier is marked restored so it is not
  deleted again), verifies every row, and only then empties the guest space.
  **[Keep separate]** moves nothing; it is asked again only if the guest space changes.

## Always true

- Log out never deletes a database or a row.
- Tombstones (`deleted:*`/`restored:*`), safety copies (`snapshot:*`), merge state
  (`sync:*`), the file-backup date (`settings.lastBackupAt`) and the backup chip are
  stored inside each database, so they are per account. A delete in one account can
  never remove or resurrect a row in another.
- Restoring a backup file never takes the file's `account:*` / `sync:*` meta.
- Cloud data is per account: every Firestore path is `users/{uid}/…` with the
  signed-in uid. Firestore rules / Firebase settings were not changed.

## Known limits

- Firebase login needs the internet, so switching to a *different* account needs
  internet; reopening the signed-in account and logging out work offline.
- A phone whose legacy database was last synced (old build) with a second/test
  account counts that account as the owner (`sync:uid`). Nothing is lost — the
  other account's cloud copy downloads into its own database on login — but its
  local rows live under that account.
- Restoring a backup file made in account A while signed into B copies A's rows into
  B (it is an explicit owner action, same as before).
