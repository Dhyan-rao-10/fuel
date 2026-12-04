// A small stand-in for Cloudflare D1 backed by Node's built-in SQLite, running the real migrations.
// Covers what the Worker uses: prepare().bind().run()/all()/first() and batch().
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

type Value = string | number | null

class Stmt {
  constructor(private db: DatabaseSync, private sql: string, private params: Value[] = []) {}
  bind(...params: Value[]) {
    return new Stmt(this.db, this.sql, params)
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.params)
    return { success: true, meta: { changes: Number(r.changes) } }
  }
  async all<T>() {
    return { success: true, results: this.db.prepare(this.sql).all(...this.params).map((r) => ({ ...r })) as T[] }
  }
  async first<T>() {
    const r = this.db.prepare(this.sql).get(...this.params)
    return (r ? { ...r } : null) as T | null
  }
  runSync() {
    this.db.prepare(this.sql).run(...this.params)
  }
}

export function fakeD1(): D1Database {
  const db = new DatabaseSync(':memory:')
  const dir = path.join(import.meta.dirname, '../migrations')
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'))
  return {
    prepare: (sql: string) => new Stmt(db, sql),
    batch: async (stmts: Stmt[]) => {
      db.exec('BEGIN')
      try {
        for (const s of stmts) s.runSync()
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
      return stmts.map(() => ({ success: true }))
    },
  } as unknown as D1Database
}
