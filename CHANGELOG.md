# Changelog

All notable changes to Tickleaf are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [semantic versioning](https://semver.org).

The section matching the released version is attached automatically as the GitHub release notes.

## [0.10.0] - 2026-12-24

### Before you update

- Update the relay first, then all your devices, the same day if you can. Once a device runs 0.10.0, those on an older version stop syncing and ask for the update. Their tasks stay on them, and what you add there is sent once they are updated.
- Until every device is updated, avoid changing the same task on two of them. An older version replaces the whole task, so the other change can be lost.
- Install the new version over the old one. Do not uninstall the app or clear its data first: that erases the tasks that are not synced.
- In a browser, reload the page twice to get the new version, and close the other Tickleaf tabs.
- The first start needs some free space, because a copy of your tasks is kept for the older version. 50 MB is enough for 20,000 tasks.
- If you go back to 0.9.1, you find your tasks as they were before the update. What you change there is added when you return to 0.10.0. On Android, going back means uninstalling the app, which erases its tasks.

### Added

- Share lists. Open a project, tap **Share**, name the group and send the invitation link, or show its QR code. Whoever opens it gives a first name and joins, with no email address or password. A group can share several lists, and everyone sees a change within seconds. The relay only sees encrypted data. Sharing needs a relay, and creating a group needs a connection.
- In a shared list, a task can be assigned to someone, and it says who added it and who completed it. Your reminders, your focus and your places stay yours alone.
- Someone who already had their own copy of a shared list can bring the two together in one tap, without duplicates, then undo it. Tickleaf asks when it is not sure that two tasks are the same.
- **Settings › Shared lists** shows your groups. You can remove a person, turn off a link, stop sharing a list or leave the group.
- Attach files to a task, up to 100 MB each. They are encrypted before they leave the device. Images show a preview.
- Labels: type `@label` or `@"two words"` in quick add, or use the **Labels** field. Each label has its view in the sidebar.
- Links on a task. The real address shows next to a title that looks like another one.
- More repeats: several days of the week, the first Monday or the last Friday of the month, an end date or a number of times. Quick add understands them, for example `every monday and thursday until 3 march`.
- 38 new languages, 40 with English and French. Arabic, Hebrew, Persian and Urdu read from right to left. **No native speaker has reviewed these translations yet**, so expect mistakes. In the new languages, quick add understands English words, and dates in numbers such as `24/12`.
- The page of an invitation can open the installed app.

### Changed

- Android: your tasks and keys no longer go to the Google backup. If you do not synchronize, export your tasks before you change phones. A backup made by an earlier version can stay in your Google account until you delete it there.
- Two devices that change different fields of the same task keep both changes. Before, the last change replaced the whole task.
- Changes from your other devices arrive within seconds while the app is on the screen, instead of at the next synchronization.
- The first screen is simpler: **Start using Tickleaf** or **I already have a key**.
- The CSV export has three more columns: labels, links and the person a task is assigned to.
- The MCP server can set the labels and the links of a new task.
- Android shows the real version number of the app. Every earlier version said 1.0.
- Relay: files count in `MAX_USER_BYTES`. With `ALLOW_SIGNUP=false`, existing accounts can still share lists and invite. A reverse proxy must let a request stay silent for 25 seconds. The database is copied to `relay.db.backup-v1` before the migration, which needs as much free space as the database.

### Fixed

- Android: removing an account from the device or switching accounts also clears its arrival alerts.
- Android: opening the app again right after leaving it with Back could close it at once. Back on the first page now leaves the app in the background, on every version of Android.

### Security

- A title that starts like a formula is no longer run by the spreadsheet that opens the CSV export.

## [0.9.1] - 2026-12-24

This release only changes the Android app, mostly its reminders.

### Added

- Since Android 12, ringing at the exact time needs the **Alarms & reminders** permission, which recent versions leave off. Without it, a reminder can come up to an hour late. The app explains it once, with the first reminder, and **Settings › Reminders at the exact time** shows whether it is on and opens the Android settings.

### Fixed

- A reminder that was removed no longer rings, nor does the one of a completed or deleted task. This includes reminders set with an earlier version, once their account has been opened after the update.
- Reminders still ring after the phone restarts.
- The first reminder is set as soon as the notification permission is given.
- **Settings › This account › Remove from this device** also cancels the reminders of the account, and switching accounts cancels those of the previous one.
- Closing the app from the recent apps could now and then be reported by Android as a crash. The app now leaves in a way that avoids it.

## [0.9.0] - 2026-12-23

### Added

- A local MCP server in the desktop app. **Settings › MCP server** lets an AI assistant such as Claude Code read and change the tasks of the open account. It is off by default, listens on this computer only and requires a token.
- A relay whose database was lost or restored is detected, and the devices send back what is missing. This needs an up-to-date relay.
- The synchronization log shrinks on its own once it passes half of the account quota, so a full account can sync again. This needs an up-to-date relay.
- Relay: `MAX_TOTAL_BYTES` limits the size of the whole database (10 GiB by default), and `TRUST_PROXY` reads the client address behind a reverse proxy. With Docker Compose, the limits and `ALLOW_SIGNUP` can be set in a `.env` file.
- Relay: the database is copied to `relay.db.backup-v0` before the migration of this version. The copy needs as much free space as the database.

### Changed

- Only one browser tab opens an account at a time. Another tab shows a message and opens on its own when the first one closes.
- Relay: the rate limit counts requests per IP address. Behind a reverse proxy, set `TRUST_PROXY=true`, otherwise all clients share one limit.
- An account deleted from the relay can no longer be used there with the same key. Other devices keep their local tasks, show a message and stop syncing.
- The app asks the browser to keep its data, to lower the risk of an automatic cleanup.

### Fixed

- Two open tabs no longer erase each other's changes.
- Devices whose clocks differ no longer end up with different versions of a task.
- Changing the relay address during a synchronization no longer skips tasks.
- A monthly task on the 29th, 30th or 31st returns to its day after a shorter month. Tasks that already moved to an earlier day need their date set again.
- A task added to a project that another device deleted or archived shows in the Inbox instead of disappearing.
- In **Focus**, tasks from different projects can always be reordered.
- Quick add keeps web addresses intact, and `#` creates a project only at the start of a word.
- A task repeated every weekday no longer starts on a weekend, and 29 February is understood in any year.
- Synchronization no longer gives up on large transfers over a slow connection.

### Security

- The web app served by the relay, the desktop app and the Android app only run their own scripts, through a Content Security Policy.
- Changing the credentials of a request no longer bypasses the rate limit of the relay.

## [0.8.0] - 2026-12-12

### Added

- English. The app now exists in French and in English. **Settings › Language** switches between **Français** and **English**; the app restarts in the chosen language and keeps the choice on this device. By default it follows the language of the system.
- Quick add understands English when the app is in English: `tomorrow`, `at 2pm`, `in 3 days`, `next saturday`, `december 24`, `every monday`, `every weekday`. The chips under the field show the syntax of the active language.
- Dates, distances, the address search of the map and the column names of the CSV export follow the language of the app.
- The website and its documentation exist in English and in French, with a language switch at the top of each page.

### Changed

- The app reads the position only while a task zone is armed. **Near me** stays hidden until then, and the Android app no longer reads the position when Android already watches the zones. This saves battery.
- Every app icon uses the green brand mark.

### Fixed

- On mobile, the quick add sheet stays above the keyboard.

## [0.7.0] - 2026-12-04

### Added

- Reminders relative to the due time. In the task detail, **Rappel** offers the due time itself or a delay before it, in minutes, hours or days, and the reminder follows the task when its due date or time moves.
- A distribution bar under the project title shows how the open tasks of a project spread across its sections.
- On mobile, a tab bar at the bottom gives access to **Aujourd’hui**, **Focus**, **Projets** and **Plus**, and a floating **+** button opens quick add for the current view.

### Changed

- A new look, in light and dark themes. The sidebar sits on a soft background and the content opens in a raised panel with rounded corners. Every view, dialog and menu follows it.
- The interface uses the DM Sans font, bundled with the app so it also works offline.
- An account block at the bottom of the sidebar replaces the former footer lines. It shows the open account and the synchronization status, and its menu holds the account switcher, **Synchroniser** and the theme.
- Task groups become cards with a count of their tasks, in projects and in every list view.
- The breadcrumb moves to the bar at the top of the content panel, next to the search field, and names every view. On the desktop, the content scrolls inside the panel.
- Quick add shows its syntax as chips under the field: `demain`, `à 14h`, `chaque lundi`, `!focus`, `p1…p4`, `#Projet`.

### Fixed

- The task detail scrolls when the desktop window is too short to show it whole.
- A reminder stays when the due date or time is cleared, "1 day before" keeps the same clock time across a daylight saving change, and a reminder already in the past is flagged.

## [0.6.0] - 2026-11-07

### Added

- Multi-selection. `Ctrl`/`⌘`+click, `Shift`+click or `s` on a task row selects it, and a checkbox appears on each row while a selection exists. On touch screens, **Sélectionner** in the long-press menu starts the selection. `Esc` or leaving the view clears it.
- A toolbar at the bottom of the screen acts on the whole selection: complete or reopen, set the due date, the priority or the project, put in focus, or delete, each with undo. The right-click menu applies to the whole selection when the clicked task belongs to it.
- Focus. A new **Focus** view, between **Aujourd’hui** and **À venir**, lists the tasks you chose for today in your own order. Its description counts them against the limit of five and warns past it. The sidebar shows their count, and `g` then `f` opens the view.
- A star on each task row puts the task in focus for today or takes it out. **Mettre en focus** and **Retirer du focus** in the right-click menu and the selection bar do the same for one task or the whole selection, with undo. The task detail gains a **Focus aujourd’hui** checkbox.
- Quick add understands `@focus` and `!focus` to put the new task in focus today.
- When nothing is in focus, the view suggests the urgent and important tasks of the matrix, with **Tout ajouter au focus**.
- **Démarrer** opens a full-screen session with one task at a time and a 15, 25 or 45 minute timer that stays accurate in a background tab. **Terminer**, **Passer** and **Retirer du focus** move to the next task, and `Space`, `x`, `n` and `Esc` pause the timer, complete, skip and quit.
- The CSV export gains a **Focus** column with the focus date.

### Changed

- The focus date is synchronized. Update every device: an older version cannot read the changes a newer one sends.
- Completing a repeating task takes its next occurrence out of focus.
- An empty section of a project no longer shows a message, only the add field.

### Fixed

- Closing the desktop app no longer loses the last changes: the window waits for the local save, up to 3 seconds.
- The web app also saves on `beforeunload`, and a failed local save now shows an error and retries every 2 seconds instead of waiting for the next change.
- Pending changes go to the relay as soon as the app moves to the background, instead of 5 seconds after the last write.

## [0.5.0] - 2026-11-07

### Added

- Places. The **Lieu** field in the task detail attaches a place to a task: coordinates, a radius from 50 m to 1 km and an optional name. **Utiliser ma position** fills in the current position on Android and in the browser. **Choisir sur la carte** opens an OpenStreetMap map: search an address, tap the map or drag the marker, and the circle shows the radius.
- **Près de moi** at the top of **Aujourd’hui** lists open tasks with a place nearby. Tasks whose zone contains you come first, marked **Sur place**, then the others sorted by distance.
- The Android app shows a notification when it opens or comes back to the foreground inside the zone of a task. A task notifies again only after you leave its zone and come back.
- Task rows show the place name next to the due date.
- The Android app notifies you when you enter the zone of a task, even when it is closed. Android watches the zones itself and wakes Tickleaf on arrival, and the zones come back after a restart of the phone.
- The Android app asks for background location, shown as **Toujours autoriser** in the system settings, the first time a task has a place. Without it, arrivals only notify while the app is open. **Paramètres** › **Lieux** shows whether the alert works with the app closed, asks for the permission again and counts the zones Android watches.
- Favorite places. **Paramètres** › **Lieux favoris** lists named places: add one on the map, rename it, change its radius or delete it. In the **Lieu** field, the star button applies a favorite to the task in one click, and the star next to the radius saves the task place as a favorite. Favorites are synchronized.
- Due time. Once a task has a due date, the task detail shows an **Heure** field for an optional time, with a button to clear it. Task rows show the time after the date, tasks of the same day are sorted by time, and a repeating task keeps its time on the next occurrence. The CSV export gains an **Heure** column. Clearing the due date clears the time. The time is saved with the time zone of the device that sets it, and each device shows it in its own time zone, so synced devices agree on the deadline.
- Quick add understands a time: `14h`, `14h30`, `14:30` or `à 14h`. The time fills the **Heure** field, and a time without a date puts the task on today.

### Changed

- Places are synchronized. Update every device: an older version cannot read the changes a newer one sends.
- The CSV export gains a **Lieu** column with the place name, or its coordinates when it has no name.
- The zone of a task with a due date is armed one hour before its due time, or from 23:00 the day before when the task has no time. Until then, the task neither notifies on arrival nor appears in **Près de moi**. A task without due date stays armed, and an overdue task stays armed until it is completed.
- On Android, a zone is armed at its time even when the app is closed, give or take a few minutes. Before, it waited for the next opening of the app.
- A task due today with a time turns overdue once that time has passed, instead of at midnight. It then appears under **En retard** in **Aujourd’hui**, and **Reporter à aujourd’hui** keeps its time only when the time is still to come.

### Fixed

- Dropping a reordered task no longer crashes the app with a React update-depth error.
- The section board no longer loops when a dragged task sits on the boundary between two columns.

## [0.4.0] - 2026-10-24

### Added

- Right-click a task to open it, complete or reopen it, set its due date to today, tomorrow or none, change its priority, move it to another project or the inbox, or delete it.
- Right-click a project in the sidebar to rename it, add a subproject, change its color, move it or archive it.

### Changed

- A new project gets a random color. The color picker no longer appears when you create a project: change the color later with **Couleur** in the project menu.
- The desktop and Android apps no longer show the browser menu on right-click outside text fields.

### Fixed

- Drag a task from one section of a project to another, or to the list without a section.
- **Copier** copies the recovery key on a self-hosted instance served over plain HTTP.

## [0.3.0] - 2026-10-17

### Added

- Recurring tasks. The **Répétition** field in the task detail repeats a task every day, weekday, week, month or year, with an interval. Quick add understands `tous les jours`, `chaque lundi` or `toutes les 2 semaines`. Completing a recurring task moves its due date to the next occurrence instead of closing it, and **Annuler** in the notification puts the previous date back.
- Subtasks. The **Sous-tâches** field in the task detail splits a task into steps to tick one by one. The task list shows the progress, for example 2/5. Completing the task completes its open subtasks.
- Reorder tasks by drag and drop in the inbox and in projects, in the list without a section and inside each section. Drag the handle at the left of a task, or focus it and use the keyboard. Today and Upcoming stay sorted by priority and date.
- Keyboard shortcuts on the computer: `g` then a letter to change view, `j` and `k` to move between tasks, `x` to complete the focused task, `Ctrl+K` (`⌘K` on a Mac) to search. Press `?` or open **Settings › Raccourcis clavier** to list them all.
- Subprojects: a project can hold subprojects, up to four levels deep. **Ajouter un sous-projet** in the project menu creates one, and **Déplacer vers…** moves a project under another project or back to the root. The sidebar indents subprojects under their parent and folds them with a chevron. Archiving a project archives its subprojects too.
- Project colors: pick one of ten colors below the name when you create a project, or later with **Couleur** in the project menu. The dot next to the project name takes that color in the sidebar, on task rows and in the breadcrumb.
- **Matrice** view: the Eisenhower matrix splits open tasks into four quadrants. A task is important with priority P1 or P2, and urgent when it is overdue or due within two days. The sidebar counts the urgent and important tasks. Press `g` then `m` to open it.

### Changed

- Repetitions, subtasks, the parent and the color of a project are synchronized. Update every device to 0.3.0: an older version ignores them and can drop them when it edits a task or a project.
- The CSV export gains a **Répétition** column and a **Tâche parente** column, and lists subtasks under the title of their parent task.

## [0.2.0] - 2026-10-17

### Added

- Sections inside projects: create, rename and delete them, and add tasks directly into a section. The task detail lets you move a task to another section.
- Task reminders. Set a **Rappel** date and time in the task detail. The desktop and Android apps show a notification at that time. On the desktop, the reminder only rings while the app is open.
- Several accounts per device. **Settings › Accounts** adds, renames and opens accounts, and a switcher appears in the sidebar with two accounts or more.
- **Delete on the server** erases the account on the relay for every device. **Remove from this device** erases only the local copy.
- **Settings › Export** downloads every task as a CSV file.
- Pair the Android app with a QR code. **Settings** shows a QR code holding the recovery key and the server address. On first launch, the Android app scans it instead of typing the key.

### Changed

- The task delete button is now a trash icon in the task detail header, and the detail has a confirm button.
- Sections and reminders are synchronized. Update every device to 0.2.0: an older version ignores them and can drop them when it edits a task.

## [0.1.0] - 2026-10-17

### Added

- Desktop application for Windows, macOS and Linux, built with Tauri. It checks GitHub releases and installs updates in one click.
- Android application (APK). **Settings** shows when a newer version is published and downloads its APK.
- The desktop and Android applications ask for the relay address, like the static build.
