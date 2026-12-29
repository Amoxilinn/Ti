import Database from 'better-sqlite3'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { HTTPException } from 'hono/http-exception'
import { settingsSchema } from '@yanti/shared'
import { migrate, tables } from './migrations.js'
type Table = (typeof tables)[number]
export const now = () => new Date().toISOString()
export function ensure(
  condition: unknown,
  message: string,
  status: 400 | 401 | 404 | 409 | 413 | 415 = 400,
): asserts condition {
  if (!condition) throw new HTTPException(status, { message })
}
const jsonKeys = new Set([
  'tags',
  'options',
  'answer',
  'scoringPoints',
  'config',
  'userAnswer',
  'checkedPoints',
  'value',
])
const flags = new Set(['isFavorite', 'inWrongBook', 'partialMultipleCredit'])
type Row = Record<string, unknown>
function unpack(row: Row) {
  return Object.fromEntries(
    Object.entries(row).map(([name, v]) => {
      const json = name.endsWith('_json')
      const key = name.replace(/_json$/, '').replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
      return [key, json && typeof v === 'string' ? JSON.parse(v) : flags.has(key) ? Boolean(v) : v]
    }),
  )
}
export class Store {
  readonly db: Database.Database
  readonly dir: string
  readonly uploads: string
  private memory: boolean
  constructor(dataDir = process.env.DATA_DIR || './data') {
    this.memory = dataDir === ':memory:'
    this.dir = this.memory ? mkdtempSync(join(tmpdir(), 'yanti-')) : resolve(dataDir)
    this.uploads = join(this.dir, 'uploads')
    mkdirSync(this.uploads, { recursive: true })
    this.db = new Database(this.memory ? ':memory:' : join(this.dir, 'exam.db'))
    this.db.pragma('foreign_keys = ON')
    this.db.pragma('journal_mode = WAL')
    migrate(this.db)
  }
  close() {
    this.db.close()
    if (this.memory) rmSync(this.dir, { recursive: true, force: true })
  }
  all<T>(sql: string, ...params: unknown[]): T[] {
    return (this.db.prepare(sql).all(...params) as Row[]).map(unpack) as T[]
  }
  one<T>(sql: string, ...params: unknown[]): T | undefined {
    const row = this.db.prepare(sql).get(...params) as Row | undefined
    return row ? (unpack(row) as T) : undefined
  }
  get<T>(table: Table, id: string) {
    const row = this.one<T>('SELECT * FROM ' + table + ' WHERE id=?', id)
    ensure(row, '记录不存在', 404)
    return row
  }
  run(sql: string, ...params: unknown[]) {
    return this.db.prepare(sql).run(...params)
  }
  transaction<T>(fn: () => T) {
    return this.db.transaction(fn)()
  }
  // Only pass schema-stripped records or keys defined by the repository.
  write(table: Table, data: Row, updateId?: string) {
    const columns: string[] = [],
      values: unknown[] = []
    for (const [key, val] of Object.entries(data)) {
      if (val === undefined) continue
      ensure(/^[a-zA-Z]+$/.test(key), '字段名无效')
      const json = jsonKeys.has(key)
      columns.push(key.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase()) + (json ? '_json' : ''))
      values.push(json ? JSON.stringify(val) : typeof val === 'boolean' ? +val : val)
    }
    if (updateId)
      this.run(
        'UPDATE ' + table + ' SET ' + columns.map((c) => c + '=?').join(',') + ' WHERE id=?',
        ...values,
        updateId,
      )
    else
      this.run(
        'INSERT INTO ' +
          table +
          ' (' +
          columns.join(',') +
          ') VALUES (' +
          columns.map(() => '?').join(',') +
          ')',
        ...values,
      )
  }
  save(table: Table, data: Row, id?: string) {
    const key = id ?? crypto.randomUUID()
    this.write(table, { ...data, ...(!id && { id: key, createdAt: now() }), updatedAt: now() }, id)
    return key
  }
  remove(table: Table, id: string) {
    ensure(this.run('DELETE FROM ' + table + ' WHERE id=?', id).changes, '记录不存在', 404)
  }
  settings() {
    return settingsSchema.parse(
      Object.fromEntries(
        this.all<{ key: string; value: unknown }>('SELECT * FROM app_settings').map((r) => [
          r.key,
          r.value,
        ]),
      ),
    )
  }
}
