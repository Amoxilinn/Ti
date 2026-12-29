import { join } from 'node:path'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import Database from 'better-sqlite3'
import Zip from 'adm-zip'
import type { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { ensure, Store } from '../db/connection.js'
import { tables } from '../db/migrations.js'
import { fileData, imageName, MB, unzip, safeName } from './uploads.js'

// Copy only known tables into the existing connection. Never execute archived DDL.
function copyRows(s: Store, source: Database.Database) {
  source.pragma('trusted_schema = OFF')
  ensure(
    source.pragma('user_version', { simple: true }) === 1 &&
      source.pragma('integrity_check', { simple: true }) === 'ok',
    '备份数据库版本或完整性无效',
  )
  ensure(source.prepare('PRAGMA foreign_key_check').all().length === 0, '备份存在无效外键')
  for (const table of tables) {
    const sql = "SELECT sql FROM sqlite_master WHERE type='table' AND name=?"
    const ddl = (db: Database.Database) =>
      (db.prepare(sql).get(table) as { sql: string } | undefined)?.sql
    ensure(ddl(s.db) === ddl(source), '备份表结构不兼容 ' + table)
  }
  s.db.pragma('defer_foreign_keys = ON')
  for (const name of [...tables].reverse()) s.run('DELETE FROM ' + name)
  for (const name of tables) {
    const rows = source.prepare('SELECT * FROM ' + name).raw()
    const insert = s.db.prepare(
      'INSERT INTO ' +
        name +
        ' VALUES (' +
        rows
          .columns()
          .map(() => '?')
          .join(',') +
        ')',
    )
    for (const row of rows.iterate()) insert.run(row as unknown[])
  }
  s.settings()
  ensure(s.db.prepare('PRAGMA foreign_key_check').all().length === 0, '备份外键检查失败')
}
function restore(s: Store, files: Map<string, Buffer>) {
  const data = files.get('exam.db')
  ensure(data, '缺少 exam.db')
  const tmp = mkdtempSync(join(s.dir, '.restore-')),
    stage = join(tmp, 'uploads'),
    old = join(tmp, 'previous')
  let source: Database.Database | undefined,
    swapped = false
  try {
    mkdirSync(stage)
    for (const [path, bytes] of files) {
      if (path === 'exam.db') continue
      const name = path.slice('uploads/'.length)
      ensure(path.startsWith('uploads/') && safeName(name), '备份内图片路径无效')
      imageName(name, bytes)
      writeFileSync(join(stage, name), bytes)
    }
    const path = join(tmp, 'exam.db')
    writeFileSync(path, data)
    source = new Database(path, { readonly: true, fileMustExist: true })
    s.transaction(() => {
      copyRows(s, source!)
      renameSync(s.uploads, old)
      swapped = true
      renameSync(stage, s.uploads)
    })
  } catch (e) {
    if (swapped) {
      rmSync(s.uploads, { force: true, recursive: true })
      renameSync(old, s.uploads)
    }
    if (e instanceof HTTPException) throw e
    throw new HTTPException(400, { message: '无法恢复，请检查备份文件' })
  } finally {
    source?.close()
    rmSync(tmp, { recursive: true, force: true })
  }
}
export function backup(app: Hono, s: Store) {
  app.get('/api/backup/export', (c) => {
    const zip = new Zip()
    zip.addFile('exam.db', s.db.serialize())
    for (const name of readdirSync(s.uploads))
      if (safeName(name)) zip.addFile('uploads/' + name, readFileSync(join(s.uploads, name)))
    c.header('Content-Type', 'application/zip')
    c.header('Content-Disposition', 'attachment; filename="yanti-backup.zip"')
    return c.body(new Uint8Array(zip.toBuffer()))
  })
  app.post('/api/backup/restore', async (c) => {
    const data = c.req.header('content-type')?.includes('multipart/form-data')
      ? (await fileData((await c.req.parseBody()).file, 256 * MB)).data
      : Buffer.from(await c.req.arrayBuffer())
    restore(s, unzip(data, 512 * MB))
    return c.json({ ok: true })
  })
}
