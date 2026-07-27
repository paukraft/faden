import { DatabaseSync } from "node:sqlite"
import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { migrations } from "./migrations.ts"

export type Db = DatabaseSync

/**
 * Opens the database and brings it up to date.
 *
 * `node:sqlite` is synchronous, which suits a local single-user server: no
 * connection pool, no async ceremony, and transactions are ordinary function
 * calls.
 */
export function openDb(file: string): Db {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true })

  const db = new DatabaseSync(file)
  // WAL lets the artifact server and CLI read while a turn is streaming.
  if (file !== ":memory:") db.exec("PRAGMA journal_mode = WAL")
  db.exec("PRAGMA foreign_keys = ON")
  db.exec("PRAGMA busy_timeout = 5000")
  migrate(db)
  return db
}

function migrate(db: Db): void {
  const row = db.prepare("PRAGMA user_version").get() as
    { user_version: number } | undefined
  const applied = row?.user_version ?? 0

  for (let i = applied; i < migrations.length; i++) {
    const migration = migrations[i]
    if (!migration) continue
    db.exec("BEGIN")
    try {
      db.exec(migration.sql)
      // user_version cannot be parameterised.
      db.exec(`PRAGMA user_version = ${i + 1}`)
      db.exec("COMMIT")
    } catch (error) {
      db.exec("ROLLBACK")
      throw new Error(`Migration ${migration.name} failed: ${String(error)}`)
    }
  }
}

/**
 * Runs `fn` in a transaction. Nested calls join the outer transaction rather
 * than failing, so stores can compose freely.
 */
export function transact<T>(db: Db, fn: () => T): T {
  if (db.isTransaction) return fn()
  db.exec("BEGIN")
  try {
    const result = fn()
    db.exec("COMMIT")
    return result
  } catch (error) {
    db.exec("ROLLBACK")
    throw error
  }
}
