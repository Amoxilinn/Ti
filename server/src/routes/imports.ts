import type { Context, Hono } from 'hono'
import { existsSync, writeFileSync, unlinkSync } from 'node:fs'
import { extname, join } from 'node:path'
import { z } from 'zod'
import {
  parseImport,
  type ImportPreview,
  type Images,
  type ImportQuestion,
  type Subject,
} from '@yanti/shared'
import { Store, ensure } from '../db/connection.js'
import { question, saveKnowledge, savePaper, saveQuestion } from '../db/catalog.js'
import { fileData, imageName, MB, mime, unzip } from './uploads.js'
const options = z.object({
  subjectId: z.string().min(1).optional(),
  duplicateStrategy: z.enum(['skip', 'overwrite']).default('skip'),
  format: z.enum(['json', 'markdown', 'md']).optional(),
})
async function read(c: Context) {
  const multipart = c.req.header('content-type')?.includes('multipart/form-data')
  const text = multipart ? '' : await c.req.text()
  // Preserve line numbers for unwrapped files as well as pasted text.
  let raw: Record<string, unknown>
  if (multipart) raw = await c.req.parseBody()
  else {
    let parsed: unknown
    if (text.trimStart().startsWith('{')) {
      try {
        parsed = JSON.parse(text)
      } catch {
        /* The parser reports syntax errors in the preview. */
      }
    }
    raw =
      parsed && typeof parsed === 'object' && ('content' in parsed || 'text' in parsed)
        ? (parsed as Record<string, unknown>)
        : { content: text }
  }
  const opts = options.parse({ ...c.req.query(), ...raw })
  const images: Images = {},
    files = new Map<string, Buffer>()
  let content = raw.content ?? raw.text,
    format = opts.format
  if (multipart) {
    let { name, data }: { name: string; data: Buffer } = await fileData(raw.file, 32 * MB)
    if (extname(name).toLowerCase() === '.zip') {
      const entries = unzip(data, 64 * MB)
      const docs = [...entries].filter(([path]) => /\.(md|json)$/i.test(path))
      ensure(docs.length === 1, 'ZIP 中应有一个 .json 或 .md 文档')
      ;[name, data] = docs[0]!
      const prefix = name.slice(0, name.lastIndexOf('/') + 1)
      for (const [path, bytes] of entries) {
        if (!path.startsWith(prefix + 'images/')) continue
        const relative = path.slice(prefix.length)
        const filename = imageName(relative.split('/').at(-1)!, bytes)
        images[relative] = '/uploads/' + filename
        files.set(filename, bytes)
      }
    }
    ensure(/\.(md|json)$/i.test(name), '仅支持 .md、.json 和 .zip')
    format = /\.md$/i.test(name) ? 'markdown' : 'json'
    content = data.toString('utf8')
  }
  if (typeof content === 'object' && content !== null) content = JSON.stringify(content)
  ensure(typeof content === 'string' && content.trim(), '请提供导入内容')
  format ??= content.trim().startsWith('{') ? 'json' : 'markdown'
  const preview = parseImport(content, format === 'json' ? 'json' : 'markdown', images)
  return { preview, files, ...opts }
}
function target(s: Store, p: ImportPreview, subjectId?: string) {
  const subject = subjectId
    ? s.get<Subject>('subjects', subjectId)
    : s.one<Subject>('SELECT * FROM subjects WHERE name=?', p.subject?.name ?? '')
  if (subjectId) p.warnings = p.warnings.filter((w) => w.field !== 'subject')
  if (!subject && !p.subject) p.errors.push({ field: 'subject', message: '需要科目名称或目标科目 ID' })
  const titles = new Set(p.knowledgePoints.map((k) => k.title))
  for (const k of s.all<{ title: string }>(
    'SELECT title FROM knowledge_points WHERE subject_id=?',
    subject?.id ?? null,
  ))
    titles.add(k.title)
  p.questions.forEach((q, i) => {
    const existing = s.one<{ id: string }>(
      'SELECT id FROM questions WHERE subject_id=? AND parent_id IS NULL AND content_hash=?',
      subject?.id ?? null,
      q.contentHash,
    )
    if (existing) {
      q.existingId = existing.id
      q.duplicate = true
      p.warnings.push({ field: 'questions.' + i, message: '科目内已有相同题目' })
    }
    for (const [j, item] of [q, ...q.subQuestions].entries())
      for (const title of item.knowledgeTitles)
        if (!titles.has(title))
          p.warnings.push({
            field: 'questions.' + i + (j ? '.subQuestions.' + (j - 1) : '') + '.knowledgeTitles',
            message: '未匹配知识点 ' + title,
          })
  })
  return subject?.id
}
export function commit(
  s: Store,
  p: ImportPreview,
  existing?: string,
  strategy: 'skip' | 'overwrite' = 'skip',
) {
  ensure(!p.errors.length, '导入内容校验失败')
  const subjectId = existing ?? s.save('subjects', p.subject!)
  const chapters = new Map<string, string>(),
    knowledge = new Map<string, string>()
  for (const row of s.all<{ title: string; id: string }>(
    'SELECT id,title FROM chapters WHERE subject_id=?',
    subjectId,
  ))
    chapters.set(row.title, row.id)
  for (const row of s.all<{ title: string; id: string }>(
    'SELECT id,title FROM knowledge_points WHERE subject_id=?',
    subjectId,
  ))
    knowledge.set(row.title, row.id)
  const beforeChapters = chapters.size,
    beforeKnowledge = knowledge.size
  function chapter(title?: string, sortOrder = chapters.size, description = '') {
    if (!title) return null
    if (!chapters.has(title))
      chapters.set(title, s.save('chapters', { title, subjectId, sortOrder, description }))
    return chapters.get(title)!
  }
  for (const ch of p.chapters) chapter(ch.title, ch.sortOrder, ch.description)
  for (const k of p.knowledgePoints) {
    if (!knowledge.has(k.title))
      knowledge.set(
        k.title,
        saveKnowledge(s, subjectId, { ...k, chapterId: chapter(k.chapter), questionIds: [] }).id,
      )
  }
  function resolve(item: ImportQuestion | ImportQuestion['subQuestions'][number]) {
    return {
      ...item,
      id: undefined,
      chapterId: chapter(item.chapter),
      knowledgeIds: item.knowledgeTitles.flatMap((title) => knowledge.get(title) ?? []),
    }
  }
  let skipped = 0,
    overwritten = 0,
    inserted = 0
  const unique = new Map<string, { questionId: string; score: number }>()
  for (const q of p.questions) {
    const prior = q.existingId ?? unique.get(q.contentHash)?.questionId
    let questionId = prior
    if (prior && strategy === 'skip') skipped++
    else {
      const before = prior ? question(s, prior) : undefined
      const subQuestions = q.subQuestions.map((v, i) => {
        const old = before?.subQuestions[i]
        return {
          ...resolve(v),
          id: old?.id,
          personalNote: old?.personalNote ?? '',
          isFavorite: old?.isFavorite ?? false,
        }
      })
      questionId = saveQuestion(
        s,
        subjectId,
        {
          ...resolve(q),
          personalNote: before?.personalNote ?? '',
          isFavorite: before?.isFavorite ?? false,
          subQuestions,
        },
        prior,
      ).id
      if (prior) overwritten++
      else inserted++
    }
    unique.set(q.contentHash, { questionId: questionId!, score: q.defaultScore })
  }
  const paper = p.paper
    ? savePaper(s, subjectId, { ...p.paper, questions: [...unique.values()] })
    : undefined
  return {
    subjectId,
    inserted,
    addedChapters: chapters.size - beforeChapters,
    addedKnowledge: knowledge.size - beforeKnowledge,
    skipped,
    overwritten,
    questionIds: [...unique.values()].map((v) => v.questionId),
    paperId: paper?.id,
    warnings: p.warnings,
  }
}
export function imports(app: Hono, s: Store) {
  for (const action of ['preview', 'commit']) {
    app.post('/api/import/' + action, async (c) => {
      const { preview, files, subjectId, duplicateStrategy } = await read(c)
      const id = target(s, preview, subjectId)
      if (action === 'preview') {
        // Keep the canonical paths for hashing. Preview image bytes never touch disk.
        const images = Object.fromEntries(
          [...files].map(([name, bytes]) => [
            '/uploads/' + name,
            'data:' + mime[extname(name)] + ';base64,' + bytes.toString('base64'),
          ]),
        )
        return c.json({ ...preview, images })
      }
      if (preview.errors.length) return c.json(preview, 400)
      const created: string[] = []
      try {
        const result = s.transaction(() => {
          const result = commit(s, preview, id, duplicateStrategy)
          for (const [name, data] of files) {
            const path = join(s.uploads, name)
            if (!existsSync(path)) {
              created.push(path)
              writeFileSync(path, data)
            }
          }
          return result
        })
        return c.json(result)
      } catch (e) {
        for (const file of created) if (existsSync(file)) unlinkSync(file)
        throw e
      }
    })
  }
}
