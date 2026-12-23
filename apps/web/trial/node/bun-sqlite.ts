import initSqlJs, { type Database as SqlJsDatabase, type SqlJsStatic, type SqlValue, type Statement } from "sql.js"
import wasmUrl from "sql.js/dist/sql-wasm-browser.wasm?url"

let engine: SqlJsStatic | null = null

export async function loadSqlite(): Promise<void> {
  engine ??= await initSqlJs({ locateFile: () => wasmUrl })
}

type Row = Record<string, SqlValue>

class Query {
  constructor(private readonly statement: Statement) {}

  all(...values: SqlValue[]): Row[] {
    this.statement.bind(values)
    const rows: Row[] = []
    while (this.statement.step()) rows.push(this.statement.getAsObject())
    this.statement.reset()
    return rows
  }

  get(...values: SqlValue[]): Row | null {
    return this.all(...values)[0] ?? null
  }

  run(...values: SqlValue[]): void {
    this.statement.run(values)
  }
}

/** The part of bun:sqlite that the relay uses, on SQLite compiled for browsers and always in memory. */
export class Database {
  /** The page looks into it to show what the relay holds. */
  static latest: Database | null = null
  private readonly database: SqlJsDatabase
  private readonly queries = new Map<string, Query>()

  constructor() {
    if (!engine) throw new Error("loadSqlite() must come first")
    this.database = new engine.Database()
    Database.latest = this
  }

  /** Without values, the text can hold several statements. */
  run(sql: string, values?: SqlValue[]): void {
    this.database.run(sql, values)
  }

  /** Prepared once for each text, as in Bun. */
  query(sql: string): Query {
    const query = this.queries.get(sql) ?? new Query(this.database.prepare(sql))
    this.queries.set(sql, query)
    return query
  }

  transaction<Values extends unknown[], Result>(work: (...values: Values) => Result): (...values: Values) => Result {
    return (...values) => {
      this.run("begin")
      try {
        const result = work(...values)
        this.run("commit")
        return result
      } catch (error) {
        this.run("rollback")
        throw error
      }
    }
  }

  close(): void {
    this.database.close()
  }
}
