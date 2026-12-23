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
  press,
  readScreen,
  reboot,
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

/** What the workflow prepares: the new package and the published one. */
export type Setup = { apk: string; previousApk: string; screenshots: string }

const ADD_TASK = "Add a task"
const ANY_FIELD_OF_THE_TASK = /^Due date/
const REMINDER_DELAY_MINUTES = 5
// Time for three reminders, or for one and a restart of the phone.
const REMINDERS_DELAY_MINUTES = 8
// Time for three reminders in the published app, whose ARM code the emulator translates, and for the upgrade.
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
  const start = "Create a key"
  if ((await seeOneOf([start, ADD_TASK], 90)) === start) await createAccount(start)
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

/** The list "Reminder" does not say its choice to a screen reader in this version: the alarms prove it instead. */
async function closeTask(): Promise<void> {
  await see(ANY_FIELD_OF_THE_TASK)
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
    await see("Create a key", 90)
    await capture("1-first-start")
    await createAccount("Create a key")
    await capture("1-today")
    return undefined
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

    await press("BACK")
    await waitUntil(async () => !(await isAppInFront()), "Back on the first page does not leave the app")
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
    await see(ANY_FIELD_OF_THE_TASK)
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
    await see(ANY_FIELD_OF_THE_TASK)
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

  async function addTasksWithReminders(titles: readonly string[], due: DueTime): Promise<void> {
    for (const title of titles) {
      await addTask(title, ` ${due.clock}`)
      await remindAtTheDueTime(title)
      await closeTask()
    }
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
    await addTasksWithReminders([removed, completed, kept], due)
    await waitForAlarms(3, "The three reminders do not have an alarm each")
    await chooseReminder(removed, "No reminder")
    await closeTask()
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

  /** The published app gave its alarms to Android without storing them: the new one must find them. */
  async function upgradeWithReminders() {
    const [completed, removed, kept] = ["Renew the passport", "Renew the badge", "Renew the lease"] as const
    await shell(`pm uninstall ${APP} || true`)
    await adb("install", setup.previousApk)
    await startWithExactReminders()
    const due = await minutesFromNow(UPGRADE_DELAY_MINUTES)
    await addTasksWithReminders([completed, removed, kept], due)
    await waitForAlarms(3, "The three reminders of the published app do not have an alarm each")
    await tap(`Complete: ${completed}`)
    await seeNoMore(startsWith(completed))
    await Bun.sleep(5000)
    await capture("8-previous-version")
    const before = (await alarmsOfTheApp()).length

    await adb("install", "-r", setup.apk)
    await launch()
    await see(startsWith(kept), 120)
    await waitForAlarms(2, "The task completed before the upgrade keeps its alarm")
    await chooseReminder(removed, "No reminder")
    await closeTask()
    await waitForAlarms(1, "The reminder removed after the upgrade keeps its alarm")
    await capture("8-after-upgrade")

    const result = await onlyThisOneRings(kept, [completed, removed], due)
    return `${before} alarms before the upgrade; the kept one ${result}`
  }

  return [
    { name: "First start", run: firstStart },
    { name: "Back button", run: backButton },
    { name: "First reminder, with the app swiped away", run: firstReminder },
    { name: "Same reminder, once allowed on the page of Android", run: reminderAtTheExactTime },
    { name: "Reminder of tomorrow: allowed, taken back", run: alarmFollowsItsPermission },
    { name: "Removed reminder and completed task", run: onlyTheRemainingReminderRings },
    { name: "Exact reminders in the settings", run: settingsShowThePermission },
    { name: "Reminder after a restart, app not opened", run: reminderAfterARestart },
    { name: "Upgrade from 0.9.0, with reminders set there", run: upgradeWithReminders },
  ]
}
