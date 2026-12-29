import { readJson } from './json.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { z } from 'zod'
import { importChapter, importKnowledge, importQuestion, paperMeta, subjectInput } from '../schemas.js'
import type { QuestionInput, ImportPreview } from '../types.js'
import { readMarkdown } from './markdown.js'

export function contentHash(q: Pick<QuestionInput, 'type' | 'content' | 'options' | 'subQuestions'>) {
  const normalize = (s: string) => s.normalize('NFKC').trim().replace(/\s+/gu, ' ')
  const key = (v: Pick<QuestionInput, 'type' | 'content' | 'options'>) => [
    v.type,
    normalize(v.content),
    v.options.map((o) => [o.key, normalize(o.content)]),
  ]
  return bytesToHex(sha256(new TextEncoder().encode(JSON.stringify([key(q), q.subQuestions.map(key)]))))
}
export type Images = Record<string, string>
export function rewriteImages(text: string, images: Images, missing?: (name: string) => void) {
  return text.replace(
    /(?<![\w./-])(?:\.\/)?(images\/[^\n)"'<>]+?\.(?:png|jpe?g|gif|webp|svg))(?=$|[\s)"'<>?#])/gi,
    (full, name: string) => {
      if (Object.hasOwn(images, name)) return images[name]!
      missing?.(name)
      return full
    },
  )
}
const record = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === 'object' && !Array.isArray(x)
export function parseImport(
  source: string,
  format: 'json' | 'markdown',
  images: Images = {},
): ImportPreview {
  const out: ImportPreview = {
    chapters: [],
    knowledgePoints: [],
    questions: [],
    errors: [],
    warnings: [],
  }
  const lines = new Map<string, number>()
  function lineOf(path: string): number {
    while (path) {
      if (lines.has(path)) return lines.get(path)!
      path = path.split('.').slice(0, -1).join('.')
    }
    return 1
  }
  function check<T>(schema: z.ZodType<T>, value: unknown, path: string) {
    const result = schema.safeParse(value)
    if (result.success) return result.data
    for (const issue of result.error.issues) {
      const field = [path, ...issue.path].join('.')
      out.errors.push({ field, line: lineOf(field), message: issue.message })
    }
  }
  function rewrite(x: unknown, path: string): unknown {
    if (typeof x === 'string')
      return rewriteImages(x, images, (name) =>
        out.warnings.push({ line: lineOf(path), field: path, message: '未找到图片 ' + name }),
      )
    if (Array.isArray(x)) return x.map((v, i) => rewrite(v, path + '.' + i))
    if (record(x))
      return Object.fromEntries(
        Object.entries(x).map(([k, v]) => [k, rewrite(v, path ? path + '.' + k : k)]),
      )
    return x
  }
  try {
    source = source.replace(/^\uFEFF/, '')
    let raw: unknown
    if (format === 'json') {
      raw = readJson(source, lines)
    } else raw = readMarkdown(source, lines, out.errors, out.warnings)
    const doc = rewrite(raw, '')
    if (!record(doc)) throw new Error('根节点必须为对象')
    if (
      !['subject', 'questions', 'knowledgePoints', 'chapters', 'paper', 'paperTitle'].some(
        (key) => doc[key] !== undefined,
      )
    )
      out.errors.push({ field: 'document', line: 1, message: '没有找到可导入的内容' })
    if (doc.version !== undefined && doc.version !== '1.0')
      out.warnings.push({ field: 'version', line: lineOf('version'), message: '按 1.0 格式尝试解析' })
    if (doc.subject !== undefined)
      out.subject = check(
        subjectInput,
        typeof doc.subject === 'string' ? { name: doc.subject, examDate: doc.examDate } : doc.subject,
        'subject',
      )
    const paper = doc.paper ?? doc.paperTitle
    if (paper !== undefined)
      out.paper = check(
        paperMeta,
        {
          durationMinutes: doc.durationMinutes,
          partialMultipleCredit: doc.partialMultipleCredit,
          ...(record(paper) ? paper : { title: paper }),
        },
        'paper',
      )
    function each<T>(name: string, schema: z.ZodType<T>, add: (x: T, path: string) => void) {
      const array = docAsRecord[name]
      if (array === undefined) return
      if (!Array.isArray(array)) {
        out.errors.push({ field: name, line: lineOf(name), message: '必须为数组' })
        return
      }
      array.forEach((v, i) => {
        const path = name + '.' + i
        const x = check(schema, v, path)
        if (x) add(x, path)
      })
    }
    const docAsRecord = doc
    each('chapters', importChapter, (c) =>
      out.chapters.push({ ...c, sortOrder: c.order ?? c.sortOrder }),
    )
    each('knowledgePoints', importKnowledge, (k) => out.knowledgePoints.push(k))
    const seen = new Set<string>()
    each('questions', importQuestion, (q, path) => {
      for (const [i, item] of [q, ...q.subQuestions].entries()) {
        item.defaultScore = item.score ?? item.defaultScore
        if (
          item.scoringPoints.length &&
          Math.abs(item.scoringPoints.reduce((s, p) => s + p.score, 0) - item.defaultScore) > 1e-8
        ) {
          const field = path + (i ? '.subQuestions.' + (i - 1) : '') + '.scoringPoints'
          out.warnings.push({ field, line: lineOf(field), message: '踩分点合计与题目分值不一致' })
        }
      }
      if (q.type === 'composite') {
        const total = q.subQuestions.reduce((s, v) => s + v.defaultScore, 0)
        if (q.score !== undefined && q.score !== total)
          out.warnings.push({
            field: path + '.score',
            line: lineOf(path),
            message: '按子题合计分值入库',
          })
        q.defaultScore = total
      }
      const hash = contentHash(q),
        duplicate = seen.has(hash)
      if (duplicate) out.warnings.push({ field: path, line: lineOf(path), message: '文档内题目重复' })
      seen.add(hash)
      out.questions.push({ ...q, contentHash: hash, duplicate })
    })
    if (!out.subject && !out.errors.length)
      out.warnings.push({ field: 'subject', message: '提交时请选择目标科目' })
  } catch (e) {
    const message = e instanceof Error ? e.message : '格式错误'
    const pos = message.match(/position (\d+)/)?.[1]
    out.errors.push({
      field: format,
      line: pos
        ? source.slice(0, Number(pos)).split('\n').length
        : Number(message.match(/line (\d+)/)?.[1] ?? 1),
      message,
    })
  }
  return out
}
export const parseJson = (source: string, images?: Images) => parseImport(source, 'json', images)
export const parseMarkdown = (source: string, images?: Images) => parseImport(source, 'markdown', images)
