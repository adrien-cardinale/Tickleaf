import type { Database } from "bun:sqlite"
import { renameSync, rmSync } from "node:fs"

export function backupPathOf(databasePath: string, version: number): string {
  return `${databasePath}.backup-v${version}`
}

export function backupDatabase(db: Database, backupPath: string): void {
  const partialPath = `${backupPath}.partial`
  rmSync(partialPath, { force: true })
  db.run("vacuum into ?", [partialPath])
  renameSync(partialPath, backupPath)
}
