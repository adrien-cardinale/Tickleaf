import { Database } from "bun:sqlite"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { backupPathOf } from "./backup"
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

describe("migration d'une base sans fichiers", () => {
  test("sauvegarde la version 1, puis accepte des fichiers sans toucher au journal", () => {
    createOldDatabase()
    openStore(path).close()
    const db = new Database(path)
    db.run("drop table file_chunks")
    db.run("drop table files")
    db.run("alter table users drop column file_bytes")
    db.run("pragma user_version = 1")
    db.close()

    const store = openStore(path)
    expect(store.files.putChunk("alice", { fileId: "fichier", index: 0, total: 1 }, new Uint8Array(5))).toBe("ok")
    expect(store.status("alice")).toMatchObject({ lastSeq: 2, usedBytes: 12 })
    expect(store.files.list("alice", "", 10).usedBytes).toBe(17)
    store.close()
    expect(readdirSync(directory)).toContain("relay.db.backup-v1")
  })
})

describe("sauvegarde avant migration", () => {
  const backups = () => readdirSync(directory).filter((name) => name.includes("backup"))

  function columnsOf(databasePath: string): string[] {
    const db = new Database(databasePath, { readonly: true })
    const columns = db.query<{ name: string }, []>("pragma table_info(users)").all()
    db.close()
    return columns.map((column) => column.name)
  }

  test("garde l'ancienne base complète, journal WAL compris", () => {
    createOldDatabase()
    const writer = new Database(path)
    writer.run("pragma journal_mode = wal")
    writer.run("insert into log values ('bob', 2, 'QUJD', '')")
    openStore(path).close()
    writer.close()
    expect(columnsOf(backupPathOf(path, 0))).toEqual(["id", "secret_hash", "created_at"])
    const backup = new Database(backupPathOf(path, 0), { readonly: true })
    expect(backup.query("select count(*) as total from log").get()).toEqual({ total: 4 })
    backup.close()
    expect(backups()).toEqual(["relay.db.backup-v0"])
  })

  test("ne sauvegarde ni une base neuve ni une base à jour", () => {
    openStore(path).close()
    openStore(path).close()
    expect(backups()).toEqual([])
  })

  test("ne migre pas quand la sauvegarde échoue", () => {
    createOldDatabase()
    mkdirSync(join(backupPathOf(path, 0), "occupé"), { recursive: true })
    expect(() => openStore(path)).toThrow()
    expect(columnsOf(path)).toEqual(["id", "secret_hash", "created_at"])
  })

  test("une sauvegarde restaurée se migre à nouveau", () => {
    createOldDatabase()
    openStore(path).close()
    const restored = openStore(backupPathOf(path, 0))
    expect(restored.status("alice")).toMatchObject({ lastSeq: 2, usedBytes: 12 })
    restored.close()
  })
})
