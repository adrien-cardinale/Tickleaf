import { Database } from "bun:sqlite"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createApi } from "./app"
import { openStore, type Store } from "./store"

const OWNER = "a".repeat(32)
const SPACE = "b".repeat(32)
const INVITATION = "c".repeat(32)
const SECRET = "s".repeat(43)
const WRONG_SECRET = "t".repeat(43)

let directory: string
let store: Store
let api: ReturnType<typeof createApi>

function open(allowSignup: boolean): void {
  store = openStore(join(directory, "relay.db"), { allowSignup })
  api = createApi({ store })
}

async function append(userId: string, sponsor?: string): Promise<number> {
  const response = await api.request("/api/log", {
    method: "POST",
    headers: { Authorization: `Bearer ${userId}.${SECRET}` },
    body: JSON.stringify({ data: "QUJD", sponsor }),
  })
  return response.status
}

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "tickleaf-sponsor-"))
  open(true)
  await append(OWNER)
  store.close()
  open(false)
})
afterEach(() => {
  store.close()
  rmSync(directory, { recursive: true, force: true })
})

describe("inscriptions fermées", () => {
  test("un compte existant ouvre un journal d'espace, qui vit ensuite seul", async () => {
    expect(await append(SPACE)).toBe(403)
    expect(await append(SPACE, `${OWNER}.${SECRET}`)).toBe(201)
    expect(await append(SPACE)).toBe(201)
  })

  test("un inconnu, un mauvais secret ou un texte quelconque n'ouvrent rien", async () => {
    for (const sponsor of [`${INVITATION}.${SECRET}`, `${OWNER}.${WRONG_SECRET}`, `${SPACE}.${SECRET}`, "abc", ""])
      expect(await append(SPACE, sponsor)).toBe(403)
    expect(store.check(SPACE, "x")).toBe("unknown")
  })

  test("un compte supprimé ne parraine plus", async () => {
    store.deleteUser(OWNER)
    expect(await append(SPACE, `${OWNER}.${SECRET}`)).toBe(403)
  })

  test("un journal parrainé ne parraine pas à son tour", async () => {
    await append(SPACE, `${OWNER}.${SECRET}`)
    expect(await append(INVITATION, `${SPACE}.${SECRET}`)).toBe(403)
    expect(await append(INVITATION, `${OWNER}.${SECRET}`)).toBe(201)
  })

  test("le relais ne garde pas qui a parrainé qui", async () => {
    await append(SPACE, `${OWNER}.${SECRET}`)
    const db = new Database(join(directory, "relay.db"), { readonly: true })
    const row = db.query("select * from users where id = ?").get(SPACE)
    db.close()
    expect(JSON.stringify(row)).not.toContain(OWNER)
  })
})
