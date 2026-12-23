import type { Database } from "bun:sqlite"
import { backupDatabase, backupPathOf } from "./backup"

export const SCHEMA_VERSION = 3

const SCHEMA = `
  create table if not exists users (
    id text primary key,
    secret_hash text not null,
    created_at text not null
  );
  create table if not exists log (
    user_id text not null references users(id) on delete cascade,
    seq integer not null,
    data text not null,
    created_at text not null,
    primary key (user_id, seq)
  );
  create table if not exists deleted_accounts (
    id text primary key,
    secret_hash text not null,
    deleted_at text not null
  );
  create table if not exists files (
    user_id text not null references users(id) on delete cascade,
    id text not null,
    chunks integer not null,
    created_at text not null,
    primary key (user_id, id)
  );
  create table if not exists file_chunks (
    user_id text not null,
    file_id text not null,
    idx integer not null,
    data blob not null,
    primary key (user_id, file_id, idx),
    foreign key (user_id, file_id) references files(user_id, id) on delete cascade
  );
  create table if not exists invitations (
    id text primary key,
    owner_hash text not null,
    expires_at text not null,
    key text,
    readers text not null default '[]',
    state text not null default 'open'
  );
`

const BACKFILL_LOG_ID = "update users set log_id = lower(hex(randomblob(16))) where log_id is null"
const BACKFILL_USED_BYTES = `
  update users set used_bytes = (select coalesce(sum(length(data)), 0) from log where log.user_id = users.id)
`

function userColumns(db: Database): Set<string> {
  const columns = db.query<{ name: string }, []>("pragma table_info(users)").all()
  return new Set(columns.map((column) => column.name))
}

function schemaVersion(db: Database): number {
  return db.query<{ user_version: number }, []>("pragma user_version").get()?.user_version ?? 0
}

function migrate(db: Database): void {
  db.transaction(() => {
    db.run(SCHEMA)
    db.run(`pragma user_version = ${SCHEMA_VERSION}`)
    const columns = userColumns(db)
    if (!columns.has("log_id")) db.run("alter table users add column log_id text")
    db.run(BACKFILL_LOG_ID)
    if (!columns.has("sponsored")) db.run("alter table users add column sponsored integer not null default 0")
    if (!columns.has("file_bytes")) db.run("alter table users add column file_bytes integer not null default 0")
    if (columns.has("used_bytes")) return
    db.run("alter table users add column used_bytes integer not null default 0")
    db.run(BACKFILL_USED_BYTES)
  })()
}

export function prepareSchema(db: Database, path: string): void {
  const version = schemaVersion(db)
  if (version >= SCHEMA_VERSION) return
  const holdsAccounts = userColumns(db).size > 0
  if (holdsAccounts) {
    const backupPath = backupPathOf(path, version)
    backupDatabase(db, backupPath)
    console.log(`Base sauvegardée avant migration : ${backupPath}`)
  }
  migrate(db)
}
