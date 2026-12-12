import type { Db } from "@tickleaf/db"

type DbTask<Result> = (db: Db) => Promise<Result>

export type McpDataAccess = {
  read: <Result>(task: DbTask<Result>) => Promise<Result>
  write: <Result>(task: DbTask<Result>) => Promise<Result>
  now: () => Date
}
