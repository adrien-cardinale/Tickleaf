import { clearMasterKey, loadMasterKey } from "@/lib/crypto/key-store"
import { eraseFileStore } from "@/lib/files/idb-file-store"
import { accountsWithDatabase, eraseDatabaseCopies } from "@/lib/local-db/database-copies"
import { createSerialQueue } from "@/lib/local-db/serial-queue"
import {
  type AccountIndex,
  activeAccount,
  type DeviceAccount,
  EMPTY_ACCOUNT_INDEX,
  type NewDeviceAccount,
  withAccountChange,
  withActive,
  withNewAccount,
  withoutAccount,
} from "./account-index"
import { loadStoredIndex, saveStoredIndex } from "./index-storage"
import { migrateLegacyAccount } from "./legacy-migration"

const queue = createSerialQueue()
let migration: Promise<void> | null = null

function ensureMigrated(): Promise<void> {
  migration ??= migrateLegacyAccount().catch((error: unknown) => {
    migration = null
    throw error
  })
  return migration
}

export async function readAccountIndex(): Promise<AccountIndex> {
  await ensureMigrated()
  return (await loadStoredIndex()) ?? EMPTY_ACCOUNT_INDEX
}

function updateAccountIndex(change: (index: AccountIndex) => AccountIndex): Promise<AccountIndex> {
  return queue(async () => {
    const next = change(await readAccountIndex())
    await saveStoredIndex(next)
    return next
  })
}

export async function getActiveAccount(): Promise<DeviceAccount | null> {
  return activeAccount(await readAccountIndex())
}

export async function setActiveAccount(id: string): Promise<void> {
  await updateAccountIndex((index) => withActive(index, id))
}

export async function addAndActivateAccount(account: NewDeviceAccount): Promise<void> {
  await updateAccountIndex((index) => withActive(withNewAccount(index, account), account.id))
}

export async function changeAccount(id: string, change: Partial<Omit<DeviceAccount, "id">>): Promise<void> {
  await updateAccountIndex((index) => withAccountChange(index, id, change))
}

export async function removeAccount(id: string): Promise<void> {
  await clearMasterKey(id)
  await eraseDatabaseCopies([id])
  await eraseFileStore(id)
  await updateAccountIndex((index) => withoutAccount(index, id))
}

/** An older version that removes an account leaves behind what it does not know. Without the key, nobody can read it. */
export async function eraseRemovedAccounts(): Promise<void> {
  const { accounts } = await readAccountIndex()
  const present = new Set(accounts.map(({ id }) => id))
  for (const id of await accountsWithDatabase()) {
    if (present.has(id) || (await loadMasterKey(id)) !== null) continue
    await eraseDatabaseCopies([id])
    await eraseFileStore(id)
  }
}
