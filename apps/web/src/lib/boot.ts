import type { QueryClient } from "@tanstack/react-query"
import { todayIso } from "@tickleaf/core"
import { changeAccount, eraseRemovedAccounts } from "@/lib/account/accounts"
import { openActiveAccount } from "@/lib/crypto/onboarding"
import { startFileSync } from "@/lib/files/file-sync-store"
import { guardWindowClose } from "@/lib/local-db/close-guard"
import { setLocalDatabase } from "@/lib/local-db/current-database"
import { openLocalDb } from "@/lib/local-db/open-local-db"
import { restoreMcpServer } from "@/lib/mcp/mcp-server"
import { seedUpdateClock } from "@/lib/services/clock"
import { seedStarterData } from "@/lib/services/seed"
import { startSyncScheduler } from "@/lib/sync/sync-store"
import { latestUpdatedAt } from "@/lib/sync/sync-tables"

let booted: Promise<void> | null = null

async function openDatabase(): Promise<void> {
  void eraseRemovedAccounts().catch((error: unknown) => console.warn("Restes de comptes retirés non effacés", error))
  const { account, vault } = await openActiveAccount()
  const database = await openLocalDb(account.id, vault)
  seedUpdateClock(await database.run(latestUpdatedAt))
  if (account.seedPending) {
    if (database.isNew) await database.run((db) => seedStarterData(db, todayIso()))
    await changeAccount(account.id, { seedPending: false })
  }
  setLocalDatabase(database)
  guardWindowClose()
}

export function bootApp(queryClient: QueryClient): Promise<void> {
  booted ??= openDatabase()
    .then(() => {
      startSyncScheduler(queryClient)
      startFileSync()
      restoreMcpServer(queryClient)
    })
    .catch((error: unknown) => {
      booted = null
      throw error
    })
  return booted
}
