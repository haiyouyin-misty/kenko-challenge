/**
 * テストと開発用: Node に入っている SQLite（node:sqlite）を、D1 と同じ形で使う。
 *
 * D1 は中身が SQLite なので、**本番と同じ SQL（migrations/0001_init.sql）を
 * そのまま流して**確かめられる。新しい依存は足していない。
 *
 * ⚠️ 本番の Worker には入らない（テストと開発用サーバーだけが読む）。
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import type { D1Like, D1StatementLike } from '../src/env.ts'

type SqlValue = string | number | null

function toSqlValue(value: unknown): SqlValue {
  if (value === undefined || value === null) return null
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'number' || typeof value === 'string') return value
  throw new TypeError('unsupported value')
}

class Statement implements D1StatementLike {
  private readonly db: DatabaseSync
  private readonly sql: string
  private readonly values: SqlValue[]

  constructor(db: DatabaseSync, sql: string, values: SqlValue[] = []) {
    this.db = db
    this.sql = sql
    this.values = values
  }

  bind(...values: unknown[]): D1StatementLike {
    return new Statement(this.db, this.sql, values.map(toSqlValue))
  }

  async first<T>(): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.values)
    return (row as T | undefined) ?? null
  }

  async all<T>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.values) as T[] }
  }

  async run(): Promise<{ meta: { changes: number } }> {
    const result = this.db.prepare(this.sql).run(...this.values)
    return { meta: { changes: Number(result.changes) } }
  }
}

export interface SqliteD1 extends D1Like {
  /** テスト・開発で中身を直接のぞくため */
  raw: DatabaseSync
}

export function createSqliteD1(): SqliteD1 {
  const db = new DatabaseSync(':memory:')
  /* ブラウザ風のテスト環境（jsdom）では URL が別物に差し替わるので、
     文字列のパスで読む */
  const here = dirname(fileURLToPath(import.meta.url))
  const schema = readFileSync(join(here, '..', 'migrations', '0001_init.sql'), 'utf8')
  db.exec(schema)
  return {
    raw: db,
    prepare(sql: string) {
      return new Statement(db, sql)
    },
  }
}
