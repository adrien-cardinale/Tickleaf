import { Database } from "bun:sqlite"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openStore } from "./store"

const OLD_SCHEMA = `
  create table users (id text primary key, secret_hash text not null, created_at text not null);
  create table log (
    user_id text not null references users(id) on delete cascade,
    seq integer not null,
    data text not null,
    created_at text not null,
    primary key (user_id, seq)
  );
`

let directory: string
let path: string

function createOldDatabase(): void {
  const db = new Database(path, { create: true })
  db.run(OLD_SCHEMA)
  for (const userId of ["alice", "bob", "vide"]) db.run("insert into users values (?, 'hash', '')", [userId])
  db.run("insert into log values ('alice', 1, 'QUJD', ''), ('alice', 2, 'QUJDREVG', ''), ('bob', 1, 'QUJD', '')")
  db.close()
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "tickleaf-relay-"))
  path = join(directory, "relay.db")
})
afterEach(() => rmSync(directory, { recursive: true, force: true }))

describe("migration d'une ancienne base", () => {
  test("attribue un identifiant de journal et compte les octets", () => {
    createOldDatabase()
    const store = openStore(path)
    const alice = store.status("alice")
    const bob = store.status("bob")
    expect(alice).toMatchObject({ lastSeq: 2, usedBytes: 12 })
    expect(bob).toMatchObject({ lastSeq: 1, usedBytes: 4 })
    expect(store.status("vide")).toMatchObject({ lastSeq: 0, usedBytes: 0 })
    expect(alice.logId).toMatch(/^[0-9a-f]{32}$/)
    expect(bob.logId).not.toBe(alice.logId)
    store.close()
  })

  test("ne change rien à la réouverture", () => {
    createOldDatabase()
    const first = openStore(path)
    first.append("alice", "hash", "QUJD")
    const before = first.status("alice")
    first.close()
    const second = openStore(path)
    expect(second.status("alice")).toEqual(before)
    expect(before).toMatchObject({ lastSeq: 3, usedBytes: 16 })
    second.close()
  })
})
