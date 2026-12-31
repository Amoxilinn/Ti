import type { Hono } from 'hono'
import { readFileSync, existsSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { createHash } from 'node:crypto'
import { inflateRawSync, crc32 } from 'node:zlib'
import Zip from 'adm-zip'
import { HTTPException } from 'hono/http-exception'
import { ensure, Store } from '../db/connection.js'

export const MB = 1024 * 1024
export const mime: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
}
export function safeName(name: string) {
  return !!name && !/[\\/\x00-\x1f:]/.test(name) && !name.includes('..') && !name.startsWith('.')
}
export function imageName(name: string, data: Buffer, type?: string) {
  ensure(safeName(name), '图片文件名无效')
  ensure(data.length <= 8 * MB, '图片不能超过 8 MiB', 413)
  const ext = extname(name).toLowerCase()
  ensure(mime[ext] && (!type || mime[ext] === type), '图片类型与扩展名不匹配', 415)
  const head = data.subarray(0, 16).toString('latin1')
  const valid =
    ext === '.png'
      ? head.startsWith('\x89PNG\r\n\x1a\n')
      : ext === '.gif'
        ? /^GIF8[79]a/.test(head)
        : ext === '.webp'
          ? head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP'
          : ext === '.svg'
            ? /^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(data.toString('utf8'))
            : head.startsWith('\xff\xd8\xff')
  ensure(valid, '图片内容与扩展名不一致', 415)
  return createHash('sha256').update(data).digest('hex') + ext
}
export async function fileData(file: unknown, limit: number) {
  ensure(file instanceof File && safeName(file.name), '请上传有效文件')
  ensure(file.size <= limit, '文件过大', 413)
  return { name: file.name, data: Buffer.from(await file.arrayBuffer()), type: file.type }
}
export function unzip(data: Buffer, limit: number) {
  try {
    const entries = new Zip(data).getEntries()
    ensure(entries.length > 0 && entries.length <= 5000, 'ZIP 条目数量无效')
    const files = new Map<string, Buffer>()
    for (const entry of entries) {
      const path = entry.entryName.replace(/^\.\//, '')
      ensure(
        !/[\\:\0]/.test(path) && !path.startsWith('/') && !path.split('/').includes('..'),
        'ZIP 内路径无效',
      )
      const base = path.split('/').at(-1) ?? ''
      if (
        entry.isDirectory ||
        path.startsWith('__MACOSX/') ||
        base.startsWith('._') ||
        base === '.DS_Store' ||
        base === 'Thumbs.db'
      )
        continue
      const { size, method, crc } = entry.header
      ensure(!files.has(path) && [0, 8].includes(method), 'ZIP 条目重复或压缩方式不支持')
      limit -= size
      ensure(limit >= 0, 'ZIP 解包后过大', 413)
      const compressed = entry.getCompressedData()
      const bytes =
        method === 0 ? compressed : inflateRawSync(compressed, { maxOutputLength: Math.max(1, size) })
      ensure(bytes.length === size && crc32(bytes) === crc, 'ZIP 校验失败')
      files.set(path, bytes)
    }
    return files
  } catch (err) {
    if (err instanceof HTTPException) throw err
    throw new HTTPException(400, { message: 'ZIP 文件损坏' })
  }
}
export function uploads(app: Hono, s: Store) {
  app.post('/api/uploads/image', async (c) => {
    const body = await c.req.parseBody()
    const { name, data, type } = await fileData(body.file ?? body.image, 8 * MB)
    ensure(type, '缺少图片 MIME 类型', 415)
    const filename = imageName(name, data, type)
    writeFileSync(join(s.uploads, filename), data)
    return c.json({ url: '/uploads/' + filename, filename }, 201)
  })
  app.get('/uploads/:filename', (c) => {
    const name = c.req.param('filename'),
      type = mime[extname(name).toLowerCase()]
    ensure(safeName(name) && type && existsSync(join(s.uploads, name)), '未找到图片', 404)
    c.header('Content-Type', type)
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'")
    return c.body(new Uint8Array(readFileSync(join(s.uploads, name))))
  })
}
