import { readFileSync } from "node:fs"

export type ApkVersion = { name: string; code: number }

/** The code Tauri derives from the version. Android refuses to install a lower one over a higher one. */
export function expectedVersion(version: string): ApkVersion {
  const [major, minor, patch] = (version.split(/[-+]/)[0] ?? "").split(".").map(Number)
  if (major === undefined || minor === undefined || patch === undefined) throw new Error(`Not a version: ${version}`)
  return { name: version, code: major * 1_000_000 + minor * 1_000 + patch }
}

/** Reads what `aapt2 dump badging` writes. */
export function parseBadging(badging: string): ApkVersion {
  const [, code, name] = badging.match(/^package: .*?\bversionCode='(\d+)' versionName='([^']*)'/m) ?? []
  if (code === undefined || name === undefined) throw new Error("No version in the description of the APK")
  return { name, code: Number(code) }
}

if (import.meta.main) {
  const [aapt, apk] = process.argv.slice(2)
  if (!aapt || !apk) throw new Error("Usage: check-apk-version.ts <aapt2> <apk>")
  const { stdout, stderr, success } = Bun.spawnSync([aapt, "dump", "badging", apk])
  if (!success) throw new Error(stderr.toString())
  const found = parseBadging(stdout.toString())
  const expected = expectedVersion(
    JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version,
  )
  const describe = ({ name, code }: ApkVersion) => `${name} (code ${code})`
  if (found.name !== expected.name || found.code !== expected.code) {
    console.error(`The APK declares version ${describe(found)}, expected ${describe(expected)}`)
    process.exit(1)
  }
  console.log(`The APK declares version ${describe(found)}`)
}
