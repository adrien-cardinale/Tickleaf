import { describe, expect, test } from "bun:test"
import { BACKUP_DONE, BACKUP_REFUSED, backupResult } from "./backup"

const output = (result: string) => `Running incremental backup for 1 requested packages.
Package ch.tickleaf.app with progress: 512/1024
Package ch.tickleaf.app with result: ${result}
Backup finished with result: Success
`

describe("réponse de bmgr", () => {
  test("une app refusée n’est pas une sauvegarde réussie", () => {
    expect(backupResult(output("Backup is not allowed"), "ch.tickleaf.app")).toBe(BACKUP_REFUSED)
    expect(backupResult(output("Success"), "ch.tickleaf.app")).toBe(BACKUP_DONE)
  })

  test("la fin de l’opération ne dit rien de l’app", () => {
    expect(backupResult("Backup finished with result: Success\n", "ch.tickleaf.app")).toBeUndefined()
  })
})
