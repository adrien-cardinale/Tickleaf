import { appendFileSync, mkdirSync } from "node:fs"
import { APP, adb, readScreen, saveScreenshot, shell } from "./device"
import { type Scenario, type Setup, scenariosFor } from "./scenarios"

// An emulator of a runner can miss a tap: each scenario has a second chance, and the summary says when it was used.
const TRIES = 2

type Outcome = { passed: boolean; line: string }

function setting(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing environment variable: ${name}`)
  return value
}

async function explain(error: unknown, screenshot: string): Promise<void> {
  console.log(error instanceof Error ? error.message : String(error))
  try {
    await saveScreenshot(screenshot)
    console.log((await shell("dumpsys window | grep -E 'mCurrentFocus|type=ime' || true")).trim())
    for (const { labels, className, focused, bounds } of await readScreen()) {
      if (labels.length > 0 || focused)
        console.log(JSON.stringify({ labels, className, focused, bounds }).slice(0, 300))
    }
    console.log(
      await shell("logcat -d -t 400 | grep -iE 'tauri|tickleaf|chromium|E AndroidRuntime' | tail -60 || true"),
    )
    console.log(await shell(`logcat -b events -d | grep -E ' [aw]m_[a-z_]+: .*${APP}' | tail -60 || true`))
    console.log(await shell(`dumpsys activity exit-info ${APP} | head -40`))
  } catch (failure) {
    console.log(`No more details: ${failure}`)
  }
}

async function play({ name, run }: Scenario, number: number, setup: Setup): Promise<Outcome> {
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    const start = Date.now()
    console.log(`::group::${number}. ${name}, try ${attempt}`)
    try {
      const detail = await run()
      const notes = [detail, attempt > 1 ? "second try" : undefined, `${Math.round((Date.now() - start) / 1000)} s`]
      return { passed: true, line: `✅ ${name} (${notes.filter((note) => note !== undefined).join("; ")})` }
    } catch (error) {
      await explain(error, `${setup.screenshots}/${number}-failure-${attempt}.png`)
    } finally {
      console.log("::endgroup::")
    }
  }
  return { passed: false, line: `❌ ${name}` }
}

async function crashes(): Promise<string> {
  const log = await adb("logcat", "-b", "crash", "-d")
  // Read after each scenario: a restart of the phone empties this log.
  await adb("logcat", "-b", "crash", "-c")
  return log.includes(APP) ? log : ""
}

const setup: Setup = {
  apk: setting("APK"),
  previousApk: setting("PREVIOUS_APK"),
  unstoredApk: setting("UNSTORED_APK"),
  invitation: setting("INVITATION"),
  deviceLink: setting("DEVICE_LINK"),
  screenshots: setting("SCREENSHOTS"),
}
mkdirSync(setup.screenshots, { recursive: true })

const outcomes: Outcome[] = []
for (const [index, scenario] of scenariosFor(setup).entries()) {
  const outcome = await play(scenario, index + 1, setup)
  console.log(outcome.line)
  outcomes.push(outcome)
  const crashLog = await crashes()
  if (crashLog !== "") {
    console.log(crashLog)
    outcomes.push({ passed: false, line: `❌ The app crashed during “${scenario.name}”: see the log` })
  }
}

const summary = outcomes.map(({ line }) => `- ${line}`).join("\n")
console.log(summary)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`)
process.exit(outcomes.every(({ passed }) => passed) ? 0 : 1)
