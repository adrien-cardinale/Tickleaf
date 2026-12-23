import {
  type Bounds,
  centerOf,
  hasLabel,
  isVisible,
  keyboardTop,
  type Label,
  parseScreen,
  quoteForShell,
  type ScreenNode,
} from "./screen"

export const APP = "ch.tickleaf.app"

const DUMP_PATH = "/sdcard/tickleaf-screen.xml"
const COMMAND_TIMEOUT_MS = 120_000

export class TestFailure extends Error {}

export function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new TestFailure(message)
}

export async function adb(...args: string[]): Promise<string> {
  const child = Bun.spawn(["adb", ...args], { stdout: "pipe", stderr: "pipe", timeout: COMMAND_TIMEOUT_MS })
  const [output, errors, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  if (code !== 0) throw new Error(`adb ${args.join(" ")} (${code}): ${errors || output}`)
  return output
}

export function shell(command: string): Promise<string> {
  return adb("shell", command)
}

export async function saveScreenshot(path: string): Promise<void> {
  const child = Bun.spawn(["adb", "exec-out", "screencap", "-p"], { stdout: "pipe", timeout: COMMAND_TIMEOUT_MS })
  await Bun.write(path, await new Response(child.stdout).arrayBuffer())
}

export async function waitUntil(
  condition: () => Promise<boolean>,
  message: string,
  { seconds = 20, every = 0.5 } = {},
): Promise<void> {
  const end = Date.now() + seconds * 1000
  while (!(await condition())) {
    check(Date.now() < end, `${message} (after ${seconds} s)`)
    await Bun.sleep(every * 1000)
  }
}

/** Empty while the screen moves: `uiautomator` only reads a still one. */
export async function readScreen(): Promise<ScreenNode[]> {
  const xml = await shell(`rm -f ${DUMP_PATH}; uiautomator dump ${DUMP_PATH} >/dev/null 2>&1; cat ${DUMP_PATH} || true`)
  return parseScreen(xml).filter(isVisible)
}

export async function find(label: Label): Promise<ScreenNode | null> {
  return (await readScreen()).find((node) => hasLabel(node, label)) ?? null
}

export async function see(label: Label, seconds = 20): Promise<ScreenNode> {
  let found: ScreenNode | null = null
  const isThere = async () => {
    found = await find(label)
    return found !== null
  }
  await waitUntil(isThere, `Missing on the screen: ${label}`, { seconds })
  check(found !== null, `Missing on the screen: ${label}`)
  return found
}

/** Which of these labels shows up first. */
export async function seeOneOf(labels: readonly Label[], seconds: number): Promise<Label> {
  let seen: Label | undefined
  const isThere = async () => {
    const nodes = await readScreen()
    seen = labels.find((label) => nodes.some((node) => hasLabel(node, label)))
    return seen !== undefined
  }
  await waitUntil(isThere, `None of these on the screen: ${labels.join(", ")}`, { seconds })
  check(seen !== undefined, `None of these on the screen: ${labels.join(", ")}`)
  return seen
}

export async function seeNoMore(label: Label, seconds = 15): Promise<void> {
  const isGone = async () => {
    const nodes = await readScreen()
    return nodes.length > 0 && !nodes.some((node) => hasLabel(node, label))
  }
  await waitUntil(isGone, `Still on the screen: ${label}`, { seconds })
}

async function screenBounds(): Promise<Bounds> {
  const [width = 0, height = 0] = ((await shell("wm size")).match(/\d+/g) ?? []).slice(-2).map(Number)
  check(width > 0 && height > 0, "Unknown screen size")
  return { left: 0, top: 0, right: width, bottom: height }
}

export async function swipeUp(from: number, to: number, durationMs: number): Promise<void> {
  const { right, bottom } = await screenBounds()
  const x = Math.round(right / 2)
  await shell(`input swipe ${x} ${Math.round(bottom * from)} ${x} ${Math.round(bottom * to)} ${durationMs}`)
}

export async function touch(node: ScreenNode): Promise<void> {
  const { x, y } = centerOf(node)
  await shell(`input tap ${x} ${y}`)
}

function isSamePlace(one: ScreenNode, other: ScreenNode | null): boolean {
  return other !== null && JSON.stringify(one.bounds) === JSON.stringify(other.bounds)
}

/** Taps an element once it stands still, after scrolling down to it if needed. */
export async function tap(label: Label, seconds = 30): Promise<void> {
  const end = Date.now() + seconds * 1000
  let previous = await find(label)
  for (let read = 1; ; read++) {
    if (previous === null && read % 3 === 0) await swipeUp(0.7, 0.4, 400)
    await Bun.sleep(300)
    const target = await find(label)
    if (target !== null && isSamePlace(target, previous)) return touch(target)
    check(Date.now() < end, `Nothing to tap: ${label} (after ${seconds} s)`)
    previous = target
  }
}

export async function type(text: string): Promise<void> {
  await shell(`input text ${quoteForShell(text.replaceAll(" ", "%s"))}`)
}

export async function press(key: "BACK" | "HOME" | "ENTER" | "APP_SWITCH"): Promise<void> {
  await shell(`input keyevent KEYCODE_${key}`)
}

export async function topOfKeyboard(): Promise<number | null> {
  return keyboardTop(await shell("dumpsys window"))
}

export async function isAppInFront(): Promise<boolean> {
  return new RegExp(`mCurrentFocus=.*${APP}`).test(await shell("dumpsys window"))
}

export async function isAppRunning(): Promise<boolean> {
  return (await shell(`pidof ${APP} || true`)).trim() !== ""
}

async function isInRecents(): Promise<boolean> {
  return new RegExp(`Recent #\\d+: .*${APP}`).test(await shell("dumpsys activity recents"))
}

export async function openLink(url: string): Promise<void> {
  await shell(`am start -W -a android.intent.action.VIEW -d ${quoteForShell(url)}`)
}

export async function launch(): Promise<void> {
  await shell(`am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${APP}/.MainActivity`)
}

/** The shortcut of the tests between two scenarios. It cancels alarms: never use it while a reminder is awaited. */
export async function forceStop(): Promise<void> {
  await shell(`am force-stop ${APP}`)
}

/** Closes the app as people do: a swipe in the list of recent apps. */
export async function swipeAway(): Promise<void> {
  for (let attempt = 0; attempt < 3 && (await isInRecents()); attempt++) {
    await press("APP_SWITCH")
    await Bun.sleep(3000)
    await swipeUp(0.5, 0.05, 200)
    await Bun.sleep(3000)
  }
  check(!(await isInRecents()), "Tickleaf is still in the recent apps")
  await press("HOME")
  await waitUntil(async () => !(await isAppRunning()), "Tickleaf still runs once swiped away", {
    seconds: 60,
    every: 2,
  })
  const isStopped = /User 0:.* stopped=true/.test(await shell(`dumpsys package ${APP}`))
  check(!isStopped, "Android holds the app as force-stopped: no reminder could ring")
}

export async function minutesFromNow(minutes: number): Promise<{ epochSeconds: number; clock: string }> {
  const [now = "", zone = ""] = (await shell("date '+%s %z'")).trim().split(" ")
  const epochSeconds = Math.floor(Number(now) / 60 + minutes) * 60
  const offsetMinutes = Number(`${zone[0]}1`) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(3, 5)))
  const local = new Date((epochSeconds + offsetMinutes * 60) * 1000)
  return { epochSeconds, clock: local.toISOString().slice(11, 16) }
}

export async function deviceSeconds(): Promise<number> {
  return Number(await shell("date +%s"))
}
