# Tickleaf

Task app inspired by Todoist. Local-first: data lives in the browser, the app installs as a PWA and works offline. An optional encrypted relay synchronizes several devices: the server never sees the data in clear text.

## Stack

- Bun (workspaces), TypeScript.
- `packages/core`: domain types, quick-add parser (French and English vocabularies), dates and due times, sorting, recurrence, reminder offsets, and the matrix, focus and place rules. No dependency.
- `packages/db`: Drizzle SQLite schema, bundled migrations.
- `apps/web`: React 19, Vite, TanStack Router and Query, Tailwind 4, shadcn/ui, sql.js, vite-plugin-pwa, Leaflet for the map, DM Sans bundled through Fontsource. Encryption lives in `src/lib/crypto`, synchronization in `src/lib/sync`, the interface strings in `src/lib/i18n` (`fr.ts`, `en.ts`, the other languages in `translations/`; rules in [`TRANSLATING.md`](apps/web/src/lib/i18n/TRANSLATING.md)).
- `apps/desktop`: Tauri 2 shell for Windows, macOS, Linux, Android and iOS. It packages the `apps/web` build made with `--mode desktop`. The `src-tauri/plugins/geofence` plugin registers place zones with Android and opens its “Alarms & reminders” page, and `src-tauri/plugins/ios-native` holds what iOS needs in Swift (reminders, share sheet, keyboard).
- `apps/server`: Hono relay on `bun:sqlite`. It stores a log of encrypted blobs and serves the web build. No business logic.

## Languages

The interface exists in 40 languages, right-to-left ones included. No native speaker has reviewed the 38 translations other than French and English yet. **Settings › Language** switches between them, and the app reloads in the chosen language. The choice is stored per device. Without a choice, the app takes the first language of the system that it knows, English otherwise. Only the texts of that language are downloaded and kept offline. Dates, times, numbers and the first day of the week follow the region of the device.

Quick add reads French in the French interface (`demain à 14h`) and English in the others (`tomorrow at 2pm`). All of them but English also read dates in numbers, in the usual order of the language (`24/12 14:30`). The CSV export uses the column names of the active language.

The public site under `site/` comes in both languages too: English at the root, French under `site/fr/`, with a language switch in the header.

## Commands

| Command | Purpose |
|---|---|
| `bun install` | Installs dependencies. |
| `bun run dev` | Starts the relay on port 3000 and Vite on port 5173 (proxies `/api`). |
| `bun run build` | Type-checks `core` and `db`, then builds `apps/web/dist`. |
| `bun run start` | Starts the relay, which serves `apps/web/dist`. |
| `bun run build:static` | Builds for GitHub Pages into `apps/web/dist-static`. Prefix with `BASE_PATH=/tickleaf/`. |
| `bun run desktop:dev` | Starts the desktop app with Vite on port 5174. |
| `bun run desktop:build` | Builds the desktop installers into `apps/desktop/src-tauri/target/release/bundle`. |
| `bun run android:dev` | Starts the app on a connected Android device or emulator. |
| `bun run android:build` | Builds the Android APK and AAB. |
| `bun run ios:init` | Generates the Xcode project, on a Mac with Xcode. |
| `bun run ios:dev` | Starts the app in the iOS simulator. |
| `bun run ios:build` | Builds the iOS app. |
| `bun run desktop:check-version` | Checks that `package.json`, `Cargo.toml` and `Cargo.lock` of `apps/desktop` carry the same version. |
| `bun run typecheck` | Type-checks every package. |
| `bun run test` | Runs the unit tests of `core`, `web`, `server` and `desktop`. |
| `bun run i18n:check` | Checks every translation for missing texts and errors. |
| `bun run i18n:register` | Registers the languages after a file is added to or removed from `translations/`. |
| `bun run lint` | Runs Biome. |
| `bun run format` | Formats the code with Biome. |
| `bun run db:generate` | Generates a migration after a schema change, then bundles it. |
| `bun run db:bundle` | Bundles the migrations into `migrations.generated.ts`. |
| `bun run icons` | Regenerates the PWA icons. |

## Running with Docker

```sh
docker compose up -d --build
```

Open `http://localhost:3002`. The image builds the web UI, then starts the relay with the server dependencies only. The relay database lives in the `tickleaf-data` volume, mounted on `/app/data`.

Without Compose:

```sh
docker build -t tickleaf .
docker run -d -p 3000:3000 -v tickleaf-data:/app/data tickleaf
```

Encryption also works over plain HTTP, thanks to a JavaScript fallback when Web Crypto is unavailable. Only the service worker (PWA install, offline mode) requires HTTPS or `localhost`. Put a TLS reverse proxy in front of port 3000 for remote access.

## Desktop, Android and iOS apps

The version lives in `apps/desktop/package.json`, `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`. The web build displays it too.

Building needs Rust, plus the Android SDK, NDK and a JDK for Android. The apps ask for the relay address, like the static build. Requests go through the Tauri HTTP plugin, so `ALLOWED_ORIGINS` is not needed.

`tickleaf://link` (device pairing, always confirmed by the user) and `tickleaf://join` open the installed app on every system.

### Android

The `android.yml` workflow builds the app unsigned, signs it with a throwaway key and drives it on an Android 16 emulator with `apps/desktop/android-tests`. It also installs it over the last release and over 0.9.0, signed again with the same key, to check that an upgrade keeps the tasks and their reminders, and that nothing reaches the Google backup.

The app keeps its data out of the Google backup: `android:allowBackup` is off, and `data_extraction_rules.xml` excludes everything from the cloud. Since Android 12, the direct transfer from an old phone to a new one ignores the first setting and copies the app. Before Android 12, that setting stops the direct transfer too. Someone who does not synchronize must therefore export their tasks before changing phones. The CSV export is for reading: Tickleaf does not import it.

### iOS

The app needs iOS or iPadOS 16.4. It is not published yet: the `ios.yml` workflow builds it unsigned for the simulator, drives it with the tests of `apps/desktop/ios-tests` on an iPhone and an iPad, and uploads the app and the screenshots.

The Xcode project is generated, not versioned: run `bun run ios:init` once, and again after a change of the Tauri version or of the app identifier. Settings go in `tauri.conf.json` and `src-tauri/Info.ios.plist`. Only the app icon, the privacy manifest and the translated permission texts are versioned in `src-tauri/gen/apple`.

With the four `APPLE_*` secrets below, running the workflow by hand with **testflight** checked also signs the app and sends it to TestFlight.

### Releasing

1. Bump the version in the three files above, then run `bun run desktop:check-version`.
2. Add a `## [x.y.z]` section to `CHANGELOG.md`. It becomes the release notes.
3. Push a `vx.y.z` tag. The `desktop.yml` workflow builds Windows, macOS, Linux and Android, then publishes the GitHub release with `latest.json`.

The desktop app installs updates from **Settings** through the Tauri updater. The Android app shows the new version and downloads its APK.

### Signing

| Secret | Content |
|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | Content of `tickleaf-updater.key` (not versioned). |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Password of that key. |
| `ANDROID_KEYSTORE` | Base64 of the release keystore. |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore and key password. |
| `ANDROID_KEY_ALIAS` | Key alias (`tickleaf`). |
| `APPLE_API_ISSUER` | Issuer ID of the App Store Connect API keys. |
| `APPLE_API_KEY` | ID of an API key with the Admin role. |
| `APPLE_API_KEY_P8` | Content of the `.p8` file of that key. |
| `APPLE_DEVELOPMENT_TEAM` | Team ID of the Apple developer account. |

The updater public key sits in `tauri.conf.json`. Losing the private key stops updates for installed apps. Losing the keystore prevents installing a new APK over the old one.

For a local signed APK, create `apps/desktop/src-tauri/gen/android/keystore.properties` (not versioned):

```properties
keyAlias=tickleaf
password=<password>
storeFile=C:/path/to/tickleaf-release.jks
```

## Relay configuration

Every variable has a default. Copy `.env.example` to `.env` to change them in development.

| Variable | Default | Role |
|---|---|---|
| `PORT` | `3000` | Listening port. |
| `DATABASE_PATH` | `./data/relay.db` | Relay SQLite database (`/app/data/relay.db` in the image). |
| `ALLOW_SIGNUP` | `true` | `false` refuses any new account. Existing accounts can still share lists and invite. Set it to `false` once your devices are connected. |
| `STATIC_DIR` | `apps/web/dist` | Web build folder to serve. |
| `MAX_USER_BYTES` | 512 MiB | Quota per key, for the log and the files together. Files can use up to 90% of it. `0` disables the quota. |
| `MAX_TOTAL_BYTES` | 10 GiB | Database size limit for all keys together. `0` disables it. |
| `RATE_LIMIT_PER_MINUTE` | `300` | Requests per minute and per client IP address. IPv6 clients are counted per /64 network. `0` disables the limit. |
| `TRUST_PROXY` | `false` | `true` reads the client address from the last `X-Forwarded-For` entry. |
| `ALLOWED_ORIGINS` | empty | Allowed CORS origins, comma-separated. Needed for a static build hosted elsewhere. |

### Closing signups

Signups are open by default, because the first device creates its account on its first synchronization. While they are open, anyone who can reach the relay can create an account and use disk space.

With Docker Compose, close them once your devices are connected:

1. Create a `.env` file next to `docker-compose.yml` with the line `ALLOW_SIGNUP=false`.
2. Run `docker compose up -d`.

Existing accounts keep working, and new devices can still join them with the recovery key. Compose reads `MAX_USER_BYTES`, `MAX_TOTAL_BYTES`, `RATE_LIMIT_PER_MINUTE`, `TRUST_PROXY` and `ALLOWED_ORIGINS` from the same file.

### Behind a reverse proxy

Set `TRUST_PROXY=true` when a single reverse proxy sits in front of the relay and adds the client address to `X-Forwarded-For`. Without it, all clients share the proxy address and one rate limit. Keep it `false` when clients can reach the relay directly: they could forge the header.

### Full relay

`MAX_TOTAL_BYTES` counts the used pages of the database, indexes included. Past the limit, writes get a 413. Snapshots from existing accounts can exceed it by up to `MAX_USER_BYTES` (never more than twice `MAX_TOTAL_BYTES`), so that accounts can still compact their log. If the relay stays full, raise the limit or delete accounts. The files on disk can be slightly larger, because of the SQLite write-ahead log.

## Encryption model

Each device keeps its own SQLite database with all the data. The server never sees it in clear text.

- **Master key**: 32 random bytes generated on the device. It is shown as a recovery key in Crockford base32, in groups of four characters, with a 2-byte checksum that detects typos (`I`, `L` and `O` are accepted for `1`, `1` and `0`). Anyone holding this key can read the data. Losing it makes the data unrecoverable.
- **Derived values** (HKDF-SHA-256, salt `tickleaf/v1`): a public **user id** (32 hex characters), an **auth secret** and an **AES-256-GCM key**. The master key never leaves the device.
- **Sealed blobs**: each entry is encrypted with a random 12-byte IV, prefixed by a format version byte, with the user id bound as additional authenticated data.
- **Authentication**: `Authorization: Bearer <userId>.<secret>`. The server stores only the SHA-256 hash of the secret and compares it in constant time. No password, no session.

The local database saved in IndexedDB is encrypted with the same key. A plain database from an earlier version is read once and re-encrypted on the next save.

## Relay API

All routes live under `/api`. `data` is the base64 of a sealed blob (8 MiB max per entry, 9 MiB max per request). Errors are JSON: `{ "error": "…" }`.

| Route | Description |
|---|---|
| `GET /api/health` | Returns `{ "status": "ok" }`. |
| `POST /api/log` | Appends `{ "data", "snapshot"?, "sponsor"? }` to the log and returns `{ "seq", "logId" }` (201). The first append from an unknown user id creates the account (403 if signups are closed); later appends need the matching secret (401 otherwise). 413 when the account quota or the relay limit is reached. `"snapshot": true` doubles the account quota, so that a full account can still compact its log. `"sponsor"`, in the form `<user id>.<secret>`, lets an existing account open a new log while signups are closed. `"invitation": { "owner", "expiresIn", "key" }` makes a new log an invitation (409 when the log exists): `owner` is the secret that will withdraw it, `expiresIn` a number of seconds, 90 days at most, and `key` a sealed blob. The answer then has `"invitation": { "expiresAt" }`; a relay from before this feature answers without it. |
| `GET /api/log?since=<seq>&limit=<n>&wait=<s>` | Returns `{ entries: [{ seq, data }], cursor, hasMore, logId, lastSeq, usedBytes, maxBytes }` for entries after `since`. `limit` defaults to 200 and is capped at 500; a page is also capped at 8 MiB. Call again with `cursor` while `hasMore` is `true`. An unknown user id gets an empty list and a `null` `logId`. With `wait`, the relay holds the request until the log grows, for 50 seconds at most, and adds `wait` to its answer: the seconds it accepted, `0` when it did not hold the request. |
| `DELETE /api/log?through=<seq>` | Deletes the entries up to and including `through` (204). `through` must be lower than `lastSeq` (400 otherwise): the last entry always stays. |
| `POST /api/invitation/key` | With the credentials of an invitation and `{ "reader" }` (32 hex characters), returns `{ "key" }` and notes the reader. 404 when the log is not an invitation. |
| `DELETE /api/invitation` | With `Bearer <user id>.<owner>`, deletes the invitation and returns `{ "readers" }`, those who took the key. It can be asked again, also after the expiry. With `?expired=true`, whoever opens the link afterwards reads `expired` instead of `deleted`. After 200 readers, an empty one stands for all the others. |
| `GET /api/files?after=<id>&limit=<n>` | Returns `{ files: [{ id, chunks, missing }], next, usedBytes, maxBytes }`, where `missing` lists the chunks still to upload. `usedBytes` counts the log and the files, `maxBytes` is what files may fill. Call again with `after=<next>` until `next` is `null`. |
| `PUT /api/files/<id>/chunks/<index>?total=<n>` | Stores one sealed chunk, sent as raw bytes (4 MiB max). Sending a chunk again replaces it. 204, 409 when the log has no entry yet, 413 when files have no room left. |
| `GET /api/files/<id>/chunks/<index>` | Returns the sealed chunk, or 404. |
| `DELETE /api/files/<id>` | Deletes a file and its chunks (204, even when it does not exist). |
| `DELETE /api/account` | Deletes the account, its whole log and its files (204). The relay keeps only the user id and the secret hash. Any later read or write with this key gets a 410, so another device cannot upload the data again. |

- `seq` numbers the entries of each account. It always increases and is never reused. After a compaction, the log can start above 1.
- `logId` is a random identifier created with the account. A different value means that the relay lost or replaced the log.
- `lastSeq` is the highest `seq` of the log, `0` when it is empty.
- A log opened with a sponsor cannot sponsor another one. The relay stores that a log was sponsored, not by whom.
- An invitation takes no other entry and no file, and its own credentials cannot delete it (409). Once it is withdrawn or expired, its content is erased and it answers 410 with a `reason`, `deleted` or `expired`. It cannot sponsor a log.
- A reverse proxy must let a request stay silent for 25 seconds. The relay holds up to 20,000 requests, 200 per log.
- `usedBytes` is the size of the stored `data`. In `GET /api/log`, `maxBytes` is the account quota minus the size of its files, `0` when the quota is disabled.

The log lives in SQLite in WAL mode. A relay updated from an earlier version migrates its database on startup.

Files live in the same database, so the backups made before a migration contain them too.

Before a migration, the relay copies the database next to it, as `relay.db.backup-v<n>`, where `<n>` is the previous schema version. If the copy fails, for example on a full disk, the relay does not start and leaves the database unchanged. The copy needs as much free space as the database. The relay never deletes it: remove it once the new version works. To restore it, stop the relay, delete `relay.db`, `relay.db-wal` and `relay.db-shm`, then rename the copy to `relay.db`.

## Repeats, labels and links

A task repeats every N days, weeks, months or years, on chosen weekdays (`every monday and thursday`, `chaque lundi et jeudi`), or on a named day of the month or year (`every last friday`, `chaque dernier vendredi`). A repeat can end on a date (`until 3 march`, `jusqu'au 3 mars`) or after a number of times. Occurrences missed while the task was overdue are skipped and count in that number. Completing the last occurrence completes the task for good.

Labels are typed in quick add as `@label` or `@"two words"`; `@focus` keeps its own meaning. Each label used by an open task has its view in the sidebar, and `@label` in the search field filters the current view.

Links open only with `http`, `https`, `mailto`, `tel` and the schemes of a few known apps, listed in `apps/web/src/lib/links/safe-link.ts`. Any other link is shown but cannot be opened.

## Attached files

Only the description of a file (name, type, size, SHA-256) goes through the log. Its content is stored apart, both on the device, in an encrypted IndexedDB database, and on the relay.

- A file is cut into chunks of 2 MiB, each sealed with the key of the account. The file id and the chunk number are written inside the encrypted part, and the SHA-256 is checked after the download, so a chunk that was altered, swapped or cut is refused.
- The relay sees a random id, the number of chunks and a size rounded up to 4 KiB. It never sees the name, the type or the hash.
- An interrupted upload resumes at the first missing chunk. Files over 1 MiB are downloaded when they are opened. The limit is 100 MB per file.
- The content of a deleted file, or of a file whose task was deleted, is kept for a week, then erased from the devices and the relay. When the relay has no room left for a new file, this delay drops to one hour.
- A relay from before this feature keeps working: the files then stay on the device where they were added.

## Content Security Policy

The relay sends a Content Security Policy with the web app, and `tauri.conf.json` declares one for the desktop and mobile apps. Scripts come from the app only. The external hosts are `tile.openstreetmap.org` (map tiles) and `nominatim.openstreetmap.org` (place search). The relay also allows `login.microsoftonline.com` and `graph.microsoft.com`, for an import from Microsoft To Do that stays hidden unless the build sets `VITE_MICROSOFT_CLIENT_ID`. A new external host must be added to `apps/server/src/security-headers.ts` and to `tauri.conf.json`.

## Synchronization

The server is a blind, ordered log; clients do the merging. Each account has its personal log, and each shared space has its own, with its own key, cursor and compaction. A log that fails does not stop the others.

1. **Pull**: the client reads the log from its cursor, page by page, decrypts each entry and applies its rows. In the personal log, an unreadable entry aborts the sync without moving the cursor: the key does not match, or the data is corrupted. In a space, it is skipped, so that no member can block the others with it.
2. **Push**: local rows not yet sent (`sync_version` is `NULL`) go out in batches of 200 rows and 2 MiB at most, each sealed and appended to the log. A row over 6 MiB stays on the device, with a message, and the others go out. Accepted rows get their sequence number as `sync_version`.
3. **Conflicts**: each field of a row carries the time of its last change (`clocks`), and the most recent change of each field wins. Two devices that change the title and the due date of the same task keep both changes. SQLite triggers write these clocks, so no code has to think about them. Deletions are a field like any other (`deleted_at`): they propagate, and restoring a task brings back the changes made meanwhile. A change always moves past the latest time seen on any device, so it wins over the version it replaces even when a clock is wrong. Rows written before the clocks existed count as changed as a whole at their `updatedAt`.
4. **Compaction**: once the log passes half of the account quota and at least half of it is obsolete, a client uploads a snapshot of every row of that log, deletions included, then deletes the entries the snapshot replaces. The old entries go only after the relay has accepted the whole snapshot, and an interrupted compaction resumes at the next sync. A push refused for lack of space triggers the same compaction when the data fits in 90% of the quota.

Each log has an identifier. When it changes, or when the log ends before the client's cursor, the relay has lost data: the client reads the log again from the start and sends back what is missing. When the account was deleted from the relay, the client stops with a message and sends nothing. Changing the relay address stops the running sync first, then starts over on the new relay.

**Versions**: a payload says which versions can read it (`compatibleFrom`). An older app that can read it ignores the fields and tables it does not know, never compacts that log, which would erase them for the others, and reads the log again once it is updated. When it cannot read it, it stops and asks for an update.

**Live updates**: while the app is visible, it keeps a request open on each log, four at most, and reads a log as soon as it grows. Beyond four logs, they take turns of 5 seconds. A relay from before this feature is asked every 15 seconds instead. After a failure, the pause grows from 5 seconds to 5 minutes.

Synchronization also runs at startup, every 5 minutes, 5 seconds after a personal change, less than a second after a change to a shared list, as soon as the tab goes to the background, when it comes back to the foreground, when the network comes back, and on demand from the account menu at the bottom of the sidebar.

## Shared lists

A **space** is a group of people who share one or more lists. It has its own random key and its own log on a relay, separate from everyone's personal log. The master key of an account is never shared.

### How it works

- **Sharing a list** moves it, with its active subprojects, sections, tasks, subtasks and files, from the personal log to the log of the space. Rows get new ids there and the old ones are deleted. Archived subprojects stay personal. A list filed under another project becomes a top-level one.
- **Moving things**: a task moved into or out of a shared list is re-created the same way. A project filed under a shared list becomes shared. A shared list cannot be filed under a personal project: stop sharing it first. **Stop sharing** leaves a personal copy to the person who does it and removes the list for the others.
- **Archiving a shared list** archives it for everyone and moves its open tasks to the Inbox of the person who archives it.
- **Reminders, focus and places** on a shared task stay personal. They travel in the personal log only. When someone moves the due date of a shared task, for instance by completing one that repeats, everyone's reminder moves with it.
- **Invitation**: a link such as `https://<relay>/join#1.<secret>`. The part after `#` never reaches a server. The secret opens a small encrypted log that says who invites, to which space and lists, and until when (7 days by default, 90 at most). The space key, encrypted with the same secret, is handed out apart, only once the person agrees to join. The relay accepts this log once: whoever has the link can neither change nor delete it. It erases it at the expiry date, by its own clock. A link works for several people until it expires, is revoked, or the key of the space changes.
- **Revoking a link** also changes the key of the space when someone took it with this link and is not among the members. The other links of the space then stop working too. Opening a link just to see who invites does not count.
- **Joining** needs no account on a relay: the space keeps its own address. The same person can join from several devices and appears once. Opening the link contacts the relay it names, to say who invites. When that relay is on the local network, the desktop and mobile apps ask first, and a web app served from a public address refuses.
- **Removing a member** creates a new key and a new log. The new key is sealed for each remaining member with X25519, HKDF-SHA-256 and AES-256-GCM, and announced in the old log. The others follow at their next sync and keep the changes they made offline. When the old log has no room left for this, the device deletes entries that the new log carries anyway. An announcement that does not come from a member is ignored.
- **Leaving** erases the space from your devices. The others keep everything. The first of their devices to see it changes the key, so the links of the space stop working. The row you leave in the group carries a proof that only your keys can make: your other devices then know that you left, and ask nothing. If your last changes cannot be sent, for instance because the log is full, the app asks before leaving without them.
- **Being left out** of a change of key takes the space off your lists at once. Each device sets aside what it held, sends none of it, and asks whether to keep a copy, as personal lists, or to erase it. One answer is enough for all your devices: the copies have the same ids on each of them, derived from your master key, and what a device had not sent yet joins the copy. When the lists were erased, a device that has changes it never sent says so and asks once more.

On a relay with closed signups, an existing account vouches for the logs it opens: spaces, invitations and changes of key. The app tells the relay which account vouches only after a first refusal, and never tells the relay of someone else. A person without an account there can join and take part, but cannot create a space, invite or remove anyone, and their devices cannot change the key when someone leaves.

The web app served by a relay reaches that relay only, because of its Content Security Policy. To join a space on another relay, use the web app of that relay, a desktop or mobile app, or the static build, whose origin the relay must list in `ALLOWED_ORIGINS`.

### What the relay learns

The relay cannot read names, lists, tasks, members or keys. It can see:

- one log per space, one per invitation, one per person who invites, and one per remaining member when the key changes;
- which logs are invitations, when they expire, and how many people took the key with each one. It knows them by a number that is different for every link, and gives these numbers to the author of the link;
- on a relay with closed signups, which account vouched for a new log, at the moment it is created (it is not stored);
- the IP address, time and size of each request, and so roughly how many devices use a space, when they are active and how much they write;
- which logs are used from the same address, and so which accounts probably belong to the same group.

A relay that lies can withhold entries, serve old ones, keep an invitation alive after it was revoked until the date written in it, or hide that someone took the key. It cannot forge or change an entry without the key.

### What a member can do

All the members have the same rights. A member, or anyone who gets their key, can:

- read everything in the space, including what was written before they joined;
- add, change or delete any list, task or file of the space, and pretend to be another member of it;
- invite and remove people, and delete the log of the space from the relay. The devices keep their copy, and removing the culprit starts a new log from it;
- leave you out of a change of key. Your devices then set aside what they held and ask what to do with it.

A member cannot reach your personal tasks, your master key, your reminders or your other spaces. Nor your other files: a device sends a file to a space only when it was added there from one of your devices, or came from there, even if a member adds a row that names it. Entries that make no sense are ignored, and a space that fails does not stop the others or the app.

### Limits to know

- Someone who was removed keeps what they had already received. They read nothing written afterwards, except a change sent by a device that was already syncing at the very moment of the removal.
- Someone who leaves on their own could still read the space with a modified app until a device of another member synchronizes and changes the key.
- An invitation that expires does not change the key. Someone who took it with a modified app and never joined can still read the space: revoke the link before it expires, or remove a member, to change the key.
- Someone who was away when a member was removed can find the space stopped if the removed member, with a modified app, deleted its old log and their messages from the relay in the meantime. They need a new invitation.
- Someone who joins during the second or two that a removal takes may need a new invitation.
- A member with a modified app can put a false key on another member's row. That person is then left out of the next change of key, and needs a new invitation, but nobody else receives the key in their place.
- On a relay with closed signups, the logs opened while signups were still open keep the right to vouch for new ones. Whoever holds the key of such a space, a removed member included, can open logs there. Invitations never have this right.
- A relay that is completely full (`MAX_TOTAL_BYTES`) refuses new logs, so nobody can be removed there until it has room again. The app says so and changes nothing.
- A relay older than the app refuses nothing but does not know these invitations: creating a link fails with a message that asks to update the server, and nothing is left behind. The rest of sharing works.

## Connecting a device

1. On first launch, choose **Start using Tickleaf** and write down the displayed recovery key, or **I already have a key** to join your data.
   The Android and iOS apps can also **Scan a QR code**: on a device already set up, **Settings** shows a QR code holding the recovery key and the relay address.
2. In the browser, the server is the one that served the page: synchronization starts on its own. The static build (GitHub Pages) and the desktop and mobile apps ask for the relay address. For the static build, the relay must list its origin in `ALLOWED_ORIGINS`. Without an address, the app stays local.
3. The **Settings** page (`/settings`) shows the synchronization status, reveals the recovery key behind a warning, exports the tasks and checks for updates.

A device that already had data before this version goes through **Start using Tickleaf** and keeps its data; it is then sent to the relay.

## Accounts

A device can hold several accounts. Each account has its own key, its own encrypted database and its own relay address.

- **Settings › Accounts** lists the accounts, renames them, opens another one (the app reloads) and adds one with the same create, restore or scan steps as the first launch.
- With two accounts or more, the account menu at the bottom of the sidebar lists them and switches between them.
- **Settings › This account** offers **Remove from this device**: it erases the key and the local database of the open account, then opens the next account or the welcome screen. Server data stays available to other devices.
- With a relay, **Delete from the server** also calls `DELETE /api/account`. Other devices keep their local copy but stop syncing, and the key can no longer be used on this relay.

Account names and relay addresses are stored in clear text in IndexedDB.

## Export

**Settings › Export** downloads every task of the open account as CSV: `;` separator, UTF-8 with BOM, one row per task, subtasks included with the title of their parent task. Columns, named in the active language: Title, Description, Project, Parent task, Due date, Time (in the exporting device's time zone), Repeat, Place (name, or coordinates without one), Priority, Focus (focus date), Status, Completed on, Created on, Labels, Links, Assigned to. A text that a spreadsheet would run as a formula (it starts with `=`, `+`, `-` or `@`) gets a `'` in front. The Android app saves the file in its Download folder and shows the path. The iOS app opens the share sheet.

## Due time

A task with a due date can carry an optional time, set in the task detail under the date or typed in quick add (`at 2pm`, `2:30 pm`, `at 14:00` in English, `14h`, `14h30`, `à 14h` in French; a time without a date puts the task on today). Tasks of the same day are sorted by time, and a task turns overdue once its time has passed. The time is stored with the time zone of the device that set it and shown in the time zone of the device that reads it, with the original zone mentioned when they differ.

## Selecting tasks

`Ctrl`/`⌘`+click, `Shift`+click or `s` on a focused row selects a task, and a checkbox appears on every row while a selection exists. On touch screens, **Select** in the long-press menu starts the selection. A toolbar at the bottom completes, reschedules, reprioritises, moves, puts in focus or deletes the selection, with undo. `Esc` or leaving the view clears it.

Right-clicking a task opens a menu to open, complete, focus, reschedule, reprioritise, move or delete it; it applies to the whole selection when the task belongs to it. Right-clicking a project in the sidebar renames it, adds a subproject, changes its color, moves or archives it. A new project gets a random color. The desktop and mobile apps block the browser menu outside text fields.

## Focus

Each task can be put in focus for the current day, from the star on its row, the right-click menu, the selection bar, the task detail or quick add with `@focus` or `!focus`. The **Focus** view lists the tasks in focus today in your own order and warns past five, the recommended limit. When nothing is in focus, it suggests the urgent and important tasks of the matrix. **Start** opens a full-screen session that shows one task at a time with a 15, 25 or 45 minute timer: `Space` starts or pauses, `x` or `e` completes, `n` skips and `Esc` quits. A focus lasts one day, and the next occurrence of a repeating task starts out of focus. Press `g` then `f` to open the view.

## Reminders

The task detail sets a reminder at the due time or a delay before it, so it needs a due time. The reminder is still stored as an instant (`reminderAt`); `packages/core/src/reminders.ts` derives the delay from it and moves it when the due date or time moves. Clearing the due date or time keeps the reminder where it is. The desktop and mobile apps show a notification at that time; the web build stores the reminder but never rings. On the desktop, the reminder only rings while the app is open. On Android and iOS, the system schedules it, so it rings with the app closed, even after a restart of the phone. Since Android 12, ringing at the exact time needs the “Alarms & reminders” permission, off by default on recent versions: without it, Android can ring up to an hour late. The app explains it once, with the first reminder, and keeps the switch in its settings. iOS keeps 64 scheduled notifications per app: Tickleaf gives it the next 64 reminders and refreshes them each time it opens.

## Places

The **Place** field in the task detail attaches a place to a task: latitude, longitude, a radius from 50 m to 1 km, and an optional name. **Use my location** fills in the current position. **Choose on the map** opens an OpenStreetMap map (Leaflet): type an address and press Enter to search it through Nominatim, tap the map or drag the marker, and the circle shows the radius. The search runs only on demand, as the Nominatim usage policy forbids autocomplete.

- A task with a due date arms its zone one hour before its due time, or from 23:00 the day before when it has no time. Before that, it neither notifies nor appears in **Near me**. A task without due date is always armed, and an overdue task stays armed. The due time is saved with the time zone of the device that sets it, so every synced device arms the zone at the same instant. On Android, the zone is armed at that time even when the app is closed, give or take a few minutes.
- The app reads the position only while a zone is armed, when it opens and each time it comes back to the foreground. The Android app skips this reading when Android already watches the zones. It asks for the location permission the first time a task has a place.
- **Near me** at the top of **Today** lists open tasks with a place within 5 km. Tasks whose zone contains you come first, marked **On site**. The others are sorted by distance.
- When you enter the zone of a task, the Android app shows a notification, even when it is closed. Android watches the zones itself (geofencing through Google Play services) and wakes Tickleaf on arrival. A task notifies on entry only, so it notifies again only after you leave its zone and come back.
- Background alerts need the location permission set to **Allow all the time**. The app asks for it the first time a task has a place, after the regular location permission: Android requires that order, and from Android 11 it opens the system settings for this choice. Without it, the app notifies only while it is open, when it reads the position.
- **Settings › Favorite places** keeps named places, on every platform. The star button in the **Place** field applies a favorite to a task, and the star next to the radius saves the task place as a favorite.
- On iOS, the app notifies only while it is open.
- **Settings › Places**, on Android only, shows whether the alert works with the app closed, asks for the permission again, and counts the zones Android watches.
- Android watches at most 100 zones per app. Tickleaf registers the first 100 armed tasks with a place and ignores the rest. The zones are registered again after a restart of the phone.
- With the app closed, the phone only knows the tasks of its last synchronization, as synchronization runs in the app. A place added or changed on another device is registered the next time the Android app opens.
- The browser reads the position too, if it allows geolocation, and shows **Near me**. It never notifies.
- The desktop app stores and shows places but does not read the position.
- Publishing the APK on the Play Store requires a background location declaration in the Play Console, with a video of the feature. The APK from the GitHub releases needs nothing more.

## MCP server

The desktop app can expose your tasks to an AI assistant through the [Model Context Protocol](https://modelcontextprotocol.io). The server is off by default.

1. Open **Settings › MCP server** in the desktop app and turn it on.
2. Copy the command shown under the switch and run it:

   ```sh
   claude mcp add --transport http tickleaf http://127.0.0.1:47821/mcp --header "Authorization: Bearer <token>"
   ```

The server speaks Streamable HTTP, protocol versions `2026-07-28` (stateless) and `2025-11-25`, `2025-06-18`, `2025-03-26` (with `initialize`). It works on the account open in the app.

| Tool | Role |
|---|---|
| `list_projects` | Active projects with their sections. |
| `list_tasks` | Top-level tasks of a view (`all`, `inbox`, `today`, `upcoming`), filtered by project or text. |
| `get_task` | One task with its subtasks. |
| `create_task` | New task: title, description, due date and time, priority, project, section, parent, repeat, reminder, focus, labels, links. |
| `update_task` | Changes fields of a task; `null` clears a field. |
| `complete_task`, `reopen_task` | Completes or reopens a task. A repeating task moves to its next occurrence. |
| `delete_task` | Deletes a task and its subtasks (soft delete, synced). |

Changes go through the same code as the interface, so they show up at once and sync to the other devices.

- Desktop only: the mobile apps and the web build have no MCP server.
- The app must stay open; the server stops with it.
- The server listens on `127.0.0.1` only and requires the token. Any app that holds the token reads and changes your tasks. **Regenerate the token** revokes the old one. The port (default `47821`) and the token are stored on this device only, in `localStorage` (`tickleaf.mcp`), and never synced.

## Where the data lives

The SQLite database runs in memory with sql.js. It is saved encrypted in IndexedDB (database `tickleaf`, entry `database-v2:<id>`, key in the entry `master-key:<id>`) 500 ms after the last write. `<id>` is the public user id derived from the key. The entry `accounts` lists the accounts and the open one. The `database` and `master-key` entries of an earlier version move under the new names on the next launch. The entry `database:<id>` belongs to the versions up to 0.9.1, which open whatever they find there: it stays as they left it, and what they change in it later is taken at the next start, by comparison with the entry `database-taken:<id>`.

Only one tab opens an account at a time, through a Web Lock. Another tab waits and opens when the first one closes. Over plain HTTP, browsers hide Web Locks: a weaker `BroadcastChannel` check replaces them.

The page also saves when it is hidden or closed, and pushes pending changes to the relay without waiting. The desktop app holds the window open until the save ends, up to 3 seconds. A failed save shows an error and retries every 2 seconds until it succeeds.

The browser may clear this storage: site data cleanup, private browsing, storage pressure, or long inactivity on Safari. Tickleaf asks for persistent storage, which the browser may refuse. With a relay configured, the data comes back on another device with the recovery key. Without a relay, do not trust Tickleaf with data you cannot afford to lose.
