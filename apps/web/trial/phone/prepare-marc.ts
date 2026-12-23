import { ADDED_BY_MARC, MARC_READ_HOURS_AGO } from "./family"
import type { FakeMicrosoft } from "./microsoft"

const HOUR_MS = 3_600_000
const GROCERIES = "Courses"

/**
 * Marc moved to Tickleaf yesterday, alone. His account is made here by the code that the screens call: the real import,
 * the real database and the real keys. Must run once the language is loaded. Gives back the list that his phone opens on.
 */
export async function prepareMarc(microsoft: FakeMicrosoft): Promise<string> {
  const [accounts, database, files, imports, projects, tasks] = await Promise.all([
    import("@/lib/crypto/onboarding"),
    import("@/lib/local-db/open-local-db"),
    import("@/lib/files"),
    import("@/lib/import"),
    import("@/lib/services/projects"),
    import("@/lib/services/tasks"),
  ])
  await accounts.openEmptyAccount(null)
  const { account, vault } = await accounts.openActiveAccount()
  const { run, flush } = await database.openLocalDb(account.id, vault)
  const token = await microsoft.answer(new URL("https://login.microsoftonline.com/token"), {})?.then((it) => it.json())
  await imports.importMicrosoftAccount({
    graphUrl: imports.GRAPH_URL,
    fetch: (url, init) => window.fetch(url, init),
    getAccessToken: async () => token.access_token,
    access: run,
    files: files.openFileStore(account.id, vault),
    now: new Date(Date.now() - MARC_READ_HOURS_AGO * HOUR_MS),
  })
  const groceriesId = await run(async (db) => {
    const groceries = (await projects.listProjects(db)).find(({ name }) => name.includes(GROCERIES))
    if (!groceries) throw new Error("Marc has no groceries")
    await tasks.createTask(db, { title: ADDED_BY_MARC, due: null, projectId: groceries.id })
    return groceries.id
  })
  await flush()
  return groceriesId
}
