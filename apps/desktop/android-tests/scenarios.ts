import { BACKUP_DONE, BACKUP_REFUSED, backUp, restoreBackup, stopBackups, useLocalBackups } from "./backup"
import {
  APP,
  adb,
  check,
  deviceSeconds,
  find,
  forceStop,
  isAppInFront,
  launch,
  minutesFromNow,
  openLink,
  press,
  processOfTheApp,
  readScreen,
  reboot,
  removeFromRecents,
  reveal,
  saveScreenshot,
  see,
  seeNoMore,
  seeOneOf,
  shell,
  swipeAway,
  tap,
  topOfKeyboard,
  touch,
  type,
  waitUntil,
} from "./device"
import type { ScreenNode } from "./screen"

export type Scenario = { name: string; run: () => Promise<string | undefined> }

/** What the workflow prepares: the packages, and links made on a real server. */
export type Setup = {
  apk: string
  previousApk: string
  /** 0.9.0 gave its reminders to Android without storing them. It also let Google back everything up. */
  unstoredApk: string
  invitation: string
  deviceLink: string
  screenshots: string
}

/** `cancels`: it takes back the alarm of a completed task, which 0.9.0 did not. */
type PublishedApp = { apk: string; cancels: boolean; screenshot: string }

const ADD_TASK = "Add a task"
const PAIRING_QUESTION = "Open this account on this device?"
const LOCAL_SERVER_QUESTION = "Contact this device?"
const ANY_FIELD_OF_THE_TASK = /^Due date/
// Android destroys a closed page once the next one is still, up to ten seconds later: a launch can fall at any point.
const SECONDS_BEFORE_REOPENING = [0, 0.5, 1, 2, 4, 12]
const REMINDER_DELAY_MINUTES = 5
// Time for three reminders, or for one and a restart of the phone.
const REMINDERS_DELAY_MINUTES = 8
// Time for three reminders in a published version, whose ARM code the emulator translates, and for the upgrade.
const UPGRADE_DELAY_MINUTES = 14
// Without the "Alarms & reminders" permission, Android may hold an alarm for 75% of the wait, and at most one hour.
const LONGEST_DELAY_SECONDS = REMINDER_DELAY_MINUTES * 60
const LONGEST_EXACT_DELAY_SECONDS = 15
// The words of Android, on its page "Alarms & reminders".
const EXACT_ALARM_SWITCH = "Allow setting alarms and reminders"
const EXACT_ALARM_OFFER = "Reminders at the exact time"

type DueTime = Awaited<ReturnType<typeof minutesFromNow>>

const startsWith = (title: string) => new RegExp(`^${title}`)

async function createAccount(startLabel: string): Promise<void> {
  await tap(startLabel)
  await tap("I wrote down my key")
  await tap("Continue")
  await see(ADD_TASK, 60)
}

async function launchOnToday(): Promise<void> {
  await forceStop()
  await launch()
  const start = await seeOneOf(["Start using Tickleaf", "Create a key", ADD_TASK], 120)
  if (typeof start === "string" && start !== ADD_TASK) await createAccount(start)
}

async function focusedField(): Promise<ScreenNode | null> {
  return (await readScreen()).find((node) => node.focused && node.className.endsWith("EditText")) ?? null
}

/** Android gives the first "back" to the keyboard. */
async function goBack(): Promise<void> {
  if ((await topOfKeyboard()) !== null) {
    await press("BACK")
    await waitUntil(async () => (await topOfKeyboard()) === null, "The keyboard stays open")
  }
  await press("BACK")
}

/** From the first page. */
async function leaveWithBack(): Promise<void> {
  await seeNoMore("Supported syntax")
  await press("BACK")
  await waitUntil(async () => !(await isAppInFront()), "Back on the first page does not leave the app", { every: 0.1 })
}

async function openQuickAdd(): Promise<void> {
  await tap(ADD_TASK)
  await waitUntil(async () => (await focusedField()) !== null, "The new task has no focused field")
  await waitUntil(async () => (await topOfKeyboard()) !== null, "The keyboard does not open with the field")
}

async function addTask(title: string, details = ""): Promise<void> {
  await openQuickAdd()
  await type(`${title}${details}`)
  await press("ENTER")
  await goBack()
  await see(startsWith(title))
}

async function chooseReminder(title: string, choice: string): Promise<void> {
  await tap(startsWith(title))
  await see(ANY_FIELD_OF_THE_TASK)
  await tap(/^Reminder/)
  await tap(choice)
}

const remindAtTheDueTime = (title: string) => chooseReminder(title, "At the due time")

/** A new account with both permissions given: nothing is asked. */
async function startWithExactReminders(): Promise<void> {
  await shell(`pm clear ${APP}`)
  await shell(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`)
  await setExactAlarms("allow")
  await launchOnToday()
}

async function closeTask(choice = ANY_FIELD_OF_THE_TASK): Promise<void> {
  await see(choice)
  await goBack()
  await seeNoMore(ANY_FIELD_OF_THE_TASK)
}

async function isNotified(title: string): Promise<boolean> {
  return (await shell("dumpsys notification --noredact")).includes(`android.title=String (${title})`)
}

async function alarmsOfTheApp(): Promise<string[]> {
  const lines = (await shell("dumpsys alarm")).split("\n").map((line) => line.trim())
  const starts = lines.flatMap((line, index) => (/(RTC|ELAPSED)\S* #\d+: Alarm\{/.test(line) ? [index] : []))
  return starts
    .map((start) => lines.slice(start, start + 6).join("\n"))
    .filter((alarm) => alarm.split("\n")[0]?.includes(APP))
}

/** How late Android may ring, `0` for an exact alarm. */
function windowOf(alarm: string): string | undefined {
  return alarm.match(/\bwindow=\+?(\w+)/)?.[1]
}

async function installedVersion(): Promise<string> {
  const details = await shell(`dumpsys package ${APP}`)
  const [name, code] = [/versionName=(\S+)/, /versionCode=(\d+)/].map((pattern) => details.match(pattern)?.[1])
  return `${name} (code ${code})`
}

async function hasExactAlarm(): Promise<boolean> {
  return (await alarmsOfTheApp()).some((alarm) => /^0(ms)?$/.test(windowOf(alarm) ?? ""))
}

async function hasInexactAlarm(): Promise<boolean> {
  return (await alarmsOfTheApp()).some((alarm) => /[1-9]/.test(windowOf(alarm) ?? ""))
}

async function waitForAlarms(count: number, message: string): Promise<void> {
  await waitUntil(async () => (await alarmsOfTheApp()).length === count, message)
}

async function waitForTheRing(title: string, due: DueTime, longestDelay: number): Promise<string> {
  const seconds = due.epochSeconds - (await deviceSeconds()) + longestDelay
  await waitUntil(() => isNotified(title), "The reminder did not ring", { seconds, every: 1 })
  const late = (await deviceSeconds()) - due.epochSeconds
  check(late >= 0, `The reminder rang ${-late} s too early`)
  return `rang ${late} s after the due time`
}

/** As the page of Android does: for the whole app (`--uid`). A mode set on the package alone would not replace it. */
async function setExactAlarms(mode: "allow" | "deny" | "default"): Promise<void> {
  await shell(`appops set --uid ${APP} SCHEDULE_EXACT_ALARM ${mode}`)
}

async function areExactAlarmsAllowed(): Promise<boolean> {
  return (await shell(`appops get ${APP} SCHEDULE_EXACT_ALARM`)).includes("SCHEDULE_EXACT_ALARM: allow")
}

export function scenariosFor(setup: Setup): Scenario[] {
  const capture = (name: string) => saveScreenshot(`${setup.screenshots}/${name}.png`)

  async function firstStart() {
    await shell(`pm clear ${APP}`)
    await launch()
    await see("Start using Tickleaf", 90)
    await capture("1-first-start")
    await createAccount("Start using Tickleaf")
    await capture("1-today")
    return undefined
  }

  async function quickAddAboveTheKeyboard() {
    await launchOnToday()
    await openQuickAdd()
    await type("Water the plants")
    await Bun.sleep(1000)
    await capture("2-quick-add")
    const [field, keyboard] = [await focusedField(), await topOfKeyboard()]
    check(field !== null && keyboard !== null, "The field or the keyboard closed while typing")
    check(field.bounds.bottom <= keyboard, `The keyboard (${keyboard}) covers the field (${field.bounds.bottom})`)
    await press("ENTER")
    await goBack()
    await seeNoMore("Supported syntax")
    await see(startsWith("Water the plants"))
    return `field ends at ${field.bounds.bottom} px, keyboard starts at ${keyboard} px`
  }

  async function backButton() {
    const title = "Fold the laundry"
    await launchOnToday()
    if ((await find(startsWith(title))) === null) await addTask(title)

    await tap(startsWith(title))
    await see(ANY_FIELD_OF_THE_TASK)
    await capture("3-task")
    await goBack()
    await seeNoMore(ANY_FIELD_OF_THE_TASK)
    await see(startsWith(title))
    check(await isAppInFront(), "Closing a task with back left the app")

    await tap(/^Focus/)
    await see(/^Pick 3 to 5 tasks/)
    await press("BACK")
    await seeNoMore(/^Pick 3 to 5 tasks/)
    await see(startsWith(title))
    check(await isAppInFront(), "Going back to the first page left the app")

    await leaveWithBack()
    await capture("3-left")
    await launch()
    await see(startsWith(title), 60)
    return undefined
  }

  /** A new account whose first reminder is set, up to the explanation of the exact alarms. */
  async function setFirstReminder(title: string): Promise<DueTime> {
    await shell(`pm clear ${APP}`)
    await setExactAlarms("default")
    await launchOnToday()
    const due = await minutesFromNow(REMINDER_DELAY_MINUTES)
    await addTask(title, ` ${due.clock}`)
    await remindAtTheDueTime(title)
    await see("Allow")
    await capture("4-permission")
    await tap("Allow")
    await see(EXACT_ALARM_OFFER)
    await capture("4-exact-alarms")
    return due
  }

  async function ringWithTheAppClosed(title: string, due: DueTime, longestDelay: number): Promise<string> {
    console.log((await alarmsOfTheApp()).join("\n"))
    await swipeAway()
    check((await alarmsOfTheApp()).length > 0, "Closing the app removed its alarm")
    check((await deviceSeconds()) < due.epochSeconds, "The test took too long: the app closed after the due time")
    return waitForTheRing(title, due, longestDelay)
  }

  async function firstReminder() {
    const title = "Feed the cat"
    const due = await setFirstReminder(title)
    await tap("Later")
    await see(/^Reminder At the due time$/)
    await capture("4-reminder-set")
    await waitUntil(async () => (await alarmsOfTheApp()).length > 0, "No alarm is set after the permission")
    const result = await ringWithTheAppClosed(title, due, LONGEST_DELAY_SECONDS)

    await shell("cmd statusbar expand-notifications")
    const notification = await see(startsWith(title))
    await capture("4-notification")
    await touch(notification)
    await waitUntil(isAppInFront, "The notification does not open the app", { seconds: 60 })
    await see(startsWith(title), 60)
    return result
  }

  async function allowOnThePageOfAndroid(): Promise<void> {
    await tap("Open Android settings")
    await see(EXACT_ALARM_SWITCH)
    await capture("5-android-page")
    await tap(EXACT_ALARM_SWITCH)
    await waitUntil(areExactAlarmsAllowed, "The switch of Android stays off")
    await press("BACK")
    await waitUntil(isAppInFront, "Back does not return to the app")
  }

  async function reminderAtTheExactTime() {
    const title = "Feed the dog"
    const due = await setFirstReminder(title)
    await allowOnThePageOfAndroid()
    await see(/^Reminder At the due time$/)
    await waitUntil(hasExactAlarm, "The alarm is not set again as an exact one")
    return ringWithTheAppClosed(title, due, LONGEST_EXACT_DELAY_SECONDS)
  }

  async function openTaskOfTomorrow(title: string): Promise<void> {
    await tap("More")
    await tap(/^Upcoming/)
    await see(startsWith(title))
  }

  /** How late Android may ring a reminder of tomorrow, by its own account, and what each change does to its alarm. */
  async function alarmFollowsItsPermission() {
    const title = "Call the bank"
    await shell(`pm clear ${APP}`)
    await setExactAlarms("default")
    await shell(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`)
    await launchOnToday()
    await openQuickAdd()
    await type(`${title} tomorrow 18:00`)
    await press("ENTER")
    await goBack()
    await openTaskOfTomorrow(title)
    await remindAtTheDueTime(title)
    await tap("Later")
    await waitUntil(hasInexactAlarm, "No inexact alarm is set")
    const alarm = (await alarmsOfTheApp()).join("\n")
    console.log(alarm)

    await swipeAway()
    await setExactAlarms("allow")
    await waitUntil(hasExactAlarm, "Allowed with the app closed: the alarm is not set again", { seconds: 60 })
    await setExactAlarms("deny")
    await waitForAlarms(0, "Android keeps an exact alarm it refuses")
    await launch()
    await see(ADD_TASK, 60)
    await waitUntil(hasInexactAlarm, "Taken back: opening the app does not set the alarm again")

    return `Android may ring up to ${windowOf(alarm)} late`
  }

  async function onlyThisOneRings(kept: string, silent: readonly string[], due: DueTime): Promise<string> {
    const result = await ringWithTheAppClosed(kept, due, LONGEST_EXACT_DELAY_SECONDS)
    await Bun.sleep(LONGEST_EXACT_DELAY_SECONDS * 1000)
    for (const title of silent) check(!(await isNotified(title)), `“${title}” rang`)
    await waitForAlarms(0, "An alarm is left: the reminder could ring twice")
    return result
  }

  async function onlyTheRemainingReminderRings() {
    const [removed, completed, kept] = ["Feed the fish", "Feed the hens", "Feed the horse"] as const
    await startWithExactReminders()
    const due = await minutesFromNow(REMINDERS_DELAY_MINUTES)
    for (const title of [removed, completed, kept]) {
      await addTask(title, ` ${due.clock}`)
      await remindAtTheDueTime(title)
      await closeTask(/^Reminder At the due time$/)
    }
    await waitForAlarms(3, "The three reminders do not have an alarm each")
    await chooseReminder(removed, "No reminder")
    await closeTask(/^Reminder No reminder$/)
    await waitForAlarms(2, "The removed reminder keeps its alarm")
    await tap(`Complete: ${completed}`)
    await waitForAlarms(1, "The completed task keeps its alarm")
    return `the third one ${await onlyThisOneRings(kept, [removed, completed], due)}`
  }

  async function settingsShowThePermission() {
    await setExactAlarms("default")
    await launchOnToday()
    await tap("More")
    await tap("Settings")
    await reveal("Open Android settings")
    await see(/^To ring at the exact time/)
    await capture("6-settings-off")
    await allowOnThePageOfAndroid()
    await see("Your reminders ring at the exact time.")
    await capture("6-settings-on")
    return undefined
  }

  async function reminderAfterARestart() {
    const title = "Feed the rabbit"
    await startWithExactReminders()
    const due = await minutesFromNow(REMINDERS_DELAY_MINUTES)
    await addTask(title, ` ${due.clock}`)
    await remindAtTheDueTime(title)
    await waitUntil(hasExactAlarm, "No exact alarm is set")
    await reboot()
    await waitUntil(hasExactAlarm, "The restart lost the alarm", { seconds: 120 })
    check((await deviceSeconds()) < due.epochSeconds, "The test took too long: the alarm came back after the due time")
    const result = await waitForTheRing(title, due, LONGEST_EXACT_DELAY_SECONDS)
    await capture("11-after-restart")
    return `${result}, without opening the app`
  }

  async function pairingLinkAsksFirst() {
    await launchOnToday()
    await openLink(setup.deviceLink)
    await see(PAIRING_QUESTION)
    await capture("7-pairing-question")
    await tap("Cancel")
    await seeNoMore(PAIRING_QUESTION)
    check(await isAppInFront(), "Refusing the link left the app")
    return undefined
  }

  async function joinLinkOpensTheClosedApp() {
    await launchOnToday()
    await swipeAway()
    await openLink(setup.invitation)
    // The server of the test runs on this computer: the app asks before it contacts it.
    const asked = await seeOneOf([LOCAL_SERVER_QUESTION, "Open the lists"], 90)
    if (asked === LOCAL_SERVER_QUESTION) await tap("Continue")
    if ((await seeOneOf(["Ana invites you", "Open the lists"], 90)) === "Open the lists") {
      // The first try of this scenario joined before it failed.
      await tap("Open the lists")
    } else {
      await capture("8-invitation")
      await tap("Your first name")
      await waitUntil(async () => (await focusedField()) !== null, "The name has no focused field")
      await type("Ben")
      await tap("Join")
    }
    await see(startsWith("Bread"), 60)
    await capture("8-joined-list")
    return undefined
  }

  async function pairingLinkOpensTheAccount() {
    await launchOnToday()
    await swipeAway()
    await openLink(setup.deviceLink)
    await see(PAIRING_QUESTION, 90)
    await tap("Open this account")
    await see(startsWith("Call the school"), 60)
    await capture("9-paired")
    return undefined
  }

  /** Android refuses a package whose version code is lower than the installed one. */
  async function upgrade(): Promise<string> {
    const before = await installedVersion()
    await adb("install", "-r", setup.apk)
    const after = await installedVersion()
    await launch()
    return `${before} → ${after}`
  }

  async function upgradeKeepsTheTasks() {
    const title = "Renew the passport"
    await shell(`pm uninstall ${APP} || true`)
    await adb("install", setup.previousApk)
    await launch()
    await see("Create a key", 120)
    await createAccount("Create a key")
    await addTask(title)
    await capture("10-previous-version")
    await forceStop()
    const versions = await upgrade()
    await see(startsWith(title), 120)
    await tap(startsWith(title))
    await see(ANY_FIELD_OF_THE_TASK)
    await capture("10-after-upgrade")
    return `${versions}; both packages signed again with a throwaway key`
  }

  /** The new app must find the alarms that 0.9.0 left without a list. */
  async function upgradeWithReminders({ apk, cancels, screenshot }: PublishedApp) {
    const [completed, removed, kept] = ["Renew the visa", "Renew the badge", "Renew the lease"] as const
    await shell(`pm uninstall ${APP} || true`)
    await adb("install", apk)
    await startWithExactReminders()
    const due = await minutesFromNow(UPGRADE_DELAY_MINUTES)
    for (const title of [completed, removed, kept]) {
      await addTask(title, ` ${due.clock}`)
      await remindAtTheDueTime(title)
      await closeTask()
    }
    await waitForAlarms(3, "The three reminders of the published version do not have an alarm each")
    await tap(`Complete: ${completed}`)
    await seeNoMore(startsWith(completed))
    if (cancels) await waitForAlarms(2, "The published version keeps the alarm of a completed task")
    else await Bun.sleep(5000)
    const before = (await alarmsOfTheApp()).length

    const versions = await upgrade()
    await see(startsWith(kept), 120)
    await waitForAlarms(2, "The task completed before the upgrade keeps its alarm")
    await chooseReminder(removed, "No reminder")
    await closeTask()
    await waitForAlarms(1, "The reminder removed after the upgrade keeps its alarm")
    await capture(screenshot)

    const result = await onlyThisOneRings(kept, [completed, removed], due)
    return `${versions}; ${before} alarms before the upgrade; the kept one ${result}`
  }

  /** The backup reads what is written on the disk: the app must have left the screen. */
  async function leaveTheApp(): Promise<void> {
    await press("HOME")
    await Bun.sleep(5000)
  }

  async function nothingReachesTheCloudBackup() {
    const title = "Hide the presents"
    await shell(`pm uninstall ${APP} || true`)
    await adb("install", setup.unstoredApk)
    await launchOnToday()
    await addTask(title)
    await useLocalBackups("cloud")
    await leaveTheApp()
    const old = await backUp()
    check(old === BACKUP_DONE, `0.9.0 is not backed up, so this test would prove nothing: ${old}`)

    const versions = await upgrade()
    await see(startsWith(title), 120)
    await leaveTheApp()
    const result = await backUp()
    check(result === BACKUP_REFUSED, `Android backs the app up: ${result}`)
    await stopBackups()
    return `${versions}; 0.9.0: “${old}”, then “${result}”`
  }

  async function directTransferKeepsTheTasks() {
    const title = "Wrap the presents"
    await shell(`pm uninstall ${APP} || true`)
    await adb("install", setup.apk)
    await launchOnToday()
    await addTask(title)
    await useLocalBackups("other phone")
    await leaveTheApp()
    const result = await backUp()
    check(result === BACKUP_DONE, `Android does not transfer the app: ${result}`)

    await shell(`pm uninstall ${APP}`)
    await adb("install", setup.apk)
    await restoreBackup()
    await launch()
    await see(startsWith(title), 120)
    await capture("17-after-transfer")
    await stopBackups()
    return "simulated on one phone, with the local transport of Android"
  }

  async function backThenReopened() {
    const title = "Sweep the terrace"
    await shell(`pm clear ${APP}`)
    await launchOnToday()
    await addTask(title)

    const appProcess = await processOfTheApp()
    for (const seconds of SECONDS_BEFORE_REOPENING) {
      await leaveWithBack()
      await Bun.sleep(seconds * 1000)
      await launch()
      await see(startsWith(title), 60)
      check(await isAppInFront(), `The app closed again when reopened ${seconds} s after Back`)
      check((await processOfTheApp()) === appProcess, `Back ended the app, reopened after ${seconds} s`)
    }

    const lastTitle = "Oil the hinges"
    await addTask(lastTitle)
    await leaveWithBack()
    await Bun.sleep(3000)
    await forceStop()
    await launch()
    await see(startsWith(lastTitle), 60)

    await leaveWithBack()
    await press("APP_SWITCH")
    await swipeAway()
    return `reopened ${SECONDS_BEFORE_REOPENING.join(", ")} s after Back, in the same process`
  }

  async function swipedAwayThenReopened() {
    const title = "Sweep the terrace"
    await launchOnToday()
    if ((await find(startsWith(title))) === null) await addTask(title)

    for (let round = 1; round <= 3; round++) {
      const closedProcess = await processOfTheApp()
      await removeFromRecents()
      await launch()
      await see(startsWith(title), 60)
      check((await processOfTheApp()) !== closedProcess, "The swipe did not end the app")
    }
    return undefined
  }

  return [
    { name: "First start", run: firstStart },
    { name: "Quick add above the keyboard", run: quickAddAboveTheKeyboard },
    { name: "Back button", run: backButton },
    { name: "First reminder, with the app swiped away", run: firstReminder },
    { name: "Same reminder, once allowed on the page of Android", run: reminderAtTheExactTime },
    { name: "Reminder of tomorrow: allowed, taken back", run: alarmFollowsItsPermission },
    { name: "Removed reminder and completed task", run: onlyTheRemainingReminderRings },
    { name: "Exact reminders in the settings", run: settingsShowThePermission },
    { name: "Pairing link, refused", run: pairingLinkAsksFirst },
    { name: "Join link, with the app closed", run: joinLinkOpensTheClosedApp },
    { name: "Pairing link, accepted with the app closed", run: pairingLinkOpensTheAccount },
    { name: "Upgrade from the last release", run: upgradeKeepsTheTasks },
    { name: "Reminder after a restart, app not opened", run: reminderAfterARestart },
    {
      name: "Upgrade from 0.9.0, with reminders set there",
      run: () =>
        upgradeWithReminders({ apk: setup.unstoredApk, cancels: false, screenshot: "14-reminders-after-upgrade" }),
    },
    {
      name: "Upgrade from the last release, with reminders set there",
      run: () =>
        upgradeWithReminders({ apk: setup.previousApk, cancels: true, screenshot: "15-reminders-after-upgrade" }),
    },
    { name: "Nothing in the backup of Google, tasks kept by the upgrade", run: nothingReachesTheCloudBackup },
    { name: "Direct transfer to a new phone", run: directTransferKeepsTheTasks },
    { name: "Back on the first page, then reopened at once", run: backThenReopened },
    { name: "Swiped away, then reopened at once", run: swipedAwayThenReopened },
  ]
}
