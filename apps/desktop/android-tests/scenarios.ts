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
  readScreen,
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
export type Setup = { apk: string; previousApk: string; invitation: string; deviceLink: string; screenshots: string }

const ADD_TASK = "Add a task"
const PAIRING_QUESTION = "Open this account on this device?"
const ANY_FIELD_OF_THE_TASK = /^Due date/
const REMINDER_DELAY_MINUTES = 5
// Without the "Alarms & reminders" permission, Android may hold an alarm for 75% of the wait, and at most one hour.
const LONGEST_DELAY_SECONDS = REMINDER_DELAY_MINUTES * 60
const LONGEST_EXACT_DELAY_SECONDS = 15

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
  const start = "Start using Tickleaf"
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

async function remindAtTheDueTime(title: string): Promise<void> {
  await tap(startsWith(title))
  await see(ANY_FIELD_OF_THE_TASK)
  await tap(/^Reminder/)
  await tap("At the due time")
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

    await press("BACK")
    await waitUntil(async () => !(await isAppInFront()), "Back on the first page does not leave the app")
    await capture("3-left")
    await launch()
    await see(startsWith(title), 60)
    return undefined
  }

  async function reminderWithTheAppClosed({ exact }: { exact: boolean }) {
    const title = exact ? "Feed the dog" : "Feed the cat"
    await shell(`pm clear ${APP}`)
    await shell(`appops set ${APP} SCHEDULE_EXACT_ALARM ${exact ? "allow" : "default"}`)
    await launchOnToday()
    const due = await minutesFromNow(REMINDER_DELAY_MINUTES)
    await addTask(title, ` ${due.clock}`)
    await remindAtTheDueTime(title)
    await see("Allow")
    await capture("4-permission")
    await tap("Allow")
    await see(/^Reminder At the due time$/)
    await capture("4-reminder-set")
    await waitUntil(async () => (await alarmsOfTheApp()).length > 0, "No alarm is set after the permission")
    console.log((await alarmsOfTheApp()).join("\n"))

    await swipeAway()
    check((await alarmsOfTheApp()).length > 0, "Closing the app removed its alarm")
    check((await deviceSeconds()) < due.epochSeconds, "The test took too long: the app closed after the due time")
    const longestDelay = exact ? LONGEST_EXACT_DELAY_SECONDS : LONGEST_DELAY_SECONDS
    const seconds = due.epochSeconds - (await deviceSeconds()) + longestDelay
    await waitUntil(() => isNotified(title), "The reminder did not ring", { seconds, every: 1 })
    const late = (await deviceSeconds()) - due.epochSeconds
    check(late >= 0, `The reminder rang ${-late} s too early`)

    await shell("cmd statusbar expand-notifications")
    const notification = await see(startsWith(title))
    await capture("4-notification")
    await touch(notification)
    await waitUntil(isAppInFront, "The notification does not open the app", { seconds: 60 })
    await see(startsWith(title), 60)
    return `rang ${late} s after the due time`
  }

  /** How late Android may ring a reminder of tomorrow, by its own account. */
  async function delayAllowedByAndroid() {
    const title = "Call the bank"
    await shell(`pm clear ${APP}`)
    await shell(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`)
    await launchOnToday()
    await openQuickAdd()
    await type(`${title} tomorrow 18:00`)
    await press("ENTER")
    await goBack()
    await tap("More")
    await tap(/^Upcoming/)
    await remindAtTheDueTime(title)
    await waitUntil(async () => (await alarmsOfTheApp()).length > 0, "No alarm is set")
    const alarm = (await alarmsOfTheApp()).join("\n")
    console.log(alarm)
    const window = alarm.match(/\bwindow=(\S+)/)?.[1]
    check(window !== undefined, "Android does not say how late it may ring")
    return `Android may ring up to ${window} late`
  }

  async function pairingLinkAsksFirst() {
    await launchOnToday()
    await openLink(setup.deviceLink)
    await see(PAIRING_QUESTION)
    await capture("5-pairing-question")
    await tap("Cancel")
    await seeNoMore(PAIRING_QUESTION)
    check(await isAppInFront(), "Refusing the link left the app")
    return undefined
  }

  async function joinLinkOpensTheClosedApp() {
    await launchOnToday()
    await swipeAway()
    await openLink(setup.invitation)
    if ((await seeOneOf(["Ana invites you", "Open the lists"], 90)) === "Open the lists") {
      // The first try of this scenario joined before it failed.
      await tap("Open the lists")
    } else {
      await capture("6-invitation")
      await tap("Your first name")
      await waitUntil(async () => (await focusedField()) !== null, "The name has no focused field")
      await type("Ben")
      await tap("Join")
    }
    await see(startsWith("Bread"), 60)
    await capture("6-joined-list")
    return undefined
  }

  async function pairingLinkOpensTheAccount() {
    await launchOnToday()
    await swipeAway()
    await openLink(setup.deviceLink)
    await see(PAIRING_QUESTION, 90)
    await tap("Open this account")
    await see(startsWith("Call the school"), 60)
    await capture("7-paired")
    return undefined
  }

  async function upgradeKeepsTheTasks() {
    const title = "Renew the passport"
    await shell(`pm uninstall ${APP} || true`)
    await adb("install", setup.previousApk)
    await launch()
    await see("Create a key", 120)
    await createAccount("Create a key")
    await addTask(title)
    await capture("8-previous-version")
    await forceStop()
    await adb("install", "-r", setup.apk)
    await launch()
    await see(startsWith(title), 120)
    await tap(startsWith(title))
    await see(ANY_FIELD_OF_THE_TASK)
    await capture("8-after-upgrade")
    return "both packages signed again with a throwaway key"
  }

  return [
    { name: "First start", run: firstStart },
    { name: "Quick add above the keyboard", run: quickAddAboveTheKeyboard },
    { name: "Back button", run: backButton },
    { name: "First reminder, with the app swiped away", run: () => reminderWithTheAppClosed({ exact: false }) },
    { name: "Same reminder, with exact alarms allowed", run: () => reminderWithTheAppClosed({ exact: true }) },
    { name: "Reminder of tomorrow, without exact alarms", run: delayAllowedByAndroid },
    { name: "Pairing link, refused", run: pairingLinkAsksFirst },
    { name: "Join link, with the app closed", run: joinLinkOpensTheClosedApp },
    { name: "Pairing link, accepted with the app closed", run: pairingLinkOpensTheAccount },
    { name: "Upgrade from the last release", run: upgradeKeepsTheTasks },
  ]
}
