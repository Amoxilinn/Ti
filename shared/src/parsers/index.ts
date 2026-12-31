import { readJson } from './json.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { z } from 'zod'
import { importChapter, importKnowledge, importQuestion, paperMeta, subjectInput } from '../schemas.js'
import type { QuestionInput, ImportPreview } from '../types.js'
import { readMarkdown } from './markdown.js'

const IMAGE_EXT = /\.(?:png|jpe?g|gif|webp|svg)$/i
const REMOTE_OR_UPLOAD = /^(?:https?:|data:|\/uploads\/)/i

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

export function isImageFile(path: string) {
  return IMAGE_EXT.test(path)
}

function normalizePath(path: string) {
  const cleaned = path.trim().replace(/\\/g, '/').replace(/^\.\//, '')
  const parts: string[] = []
  for (const seg of cleaned.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..' && parts.length && parts[parts.length - 1] !== '..') parts.pop()
    else parts.push(seg)
  }
  return parts.join('/')
}

function safeDecode(path: string) {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

function relativeFrom(fromDir: string, targetPath: string) {
  const from = fromDir ? fromDir.split('/').filter(Boolean) : []
  const to = targetPath.split('/').filter(Boolean)
  let shared = 0
  while (shared < from.length && shared < to.length && from[shared] === to[shared]) shared++
  return [...Array(from.length - shared).fill('..'), ...to.slice(shared)].join('/')
}

/**
 * Build a lookup map of image references for a specific document inside a ZIP package.
 * Supports relative paths (./assets/a.png, ../images/b.png, a.png), root-relative paths,
 * URL-encoded paths, and unambiguous basename matching.
 */
export function buildDocImageMap(docPath: string, zipImages: Images): Images {
  const map: Images = {}
  const docDir = docPath.includes('/') ? docPath.slice(0, docPath.lastIndexOf('/')) : ''
  const basenameCounts = new Map<string, number>()
  const entries = Object.entries(zipImages).map(([rawPath, url]) => {
    const norm = normalizePath(rawPath)
    const base = norm.split('/').at(-1) ?? norm
    basenameCounts.set(base, (basenameCounts.get(base) ?? 0) + 1)
    return { norm, base, url }
  })

  for (const { norm, base, url } of entries) {
    const rel = relativeFrom(docDir, norm)
    for (const candidate of [rel, './' + rel, norm, './' + norm]) {
      if (candidate && !Object.hasOwn(map, candidate)) map[candidate] = url
    }
    if (basenameCounts.get(base) === 1) {
      if (!Object.hasOwn(map, base)) map[base] = url
      if (!Object.hasOwn(map, 'images/' + base)) map['images/' + base] = url
    }
  }
  return map
}

function lookupImage(rawPath: string, images: Images): { found?: string; clean: string } {
  const stripped = rawPath.trim().replace(/^<|>$/g, '')
  const withoutQuery = stripped.split(/[?#]/)[0] ?? stripped
  const decoded = safeDecode(withoutQuery)
  const candidates = [
    withoutQuery,
    normalizePath(withoutQuery),
    decoded,
    normalizePath(decoded),
  ]
  for (const key of candidates) {
    if (Object.hasOwn(images, key)) return { found: images[key], clean: normalizePath(decoded) }
  }
  const lowerTarget = normalizePath(decoded).toLowerCase()
  for (const [k, v] of Object.entries(images)) {
    if (normalizePath(k).toLowerCase() === lowerTarget) return { found: v, clean: normalizePath(decoded) }
  }
  return { clean: normalizePath(decoded) }
}

export function rewriteImages(text: string, images: Images, missing?: (name: string) => void) {
  // 1. Markdown image syntax: ![alt](<path with spaces>) or ![alt](path "optional title")
  let out = text.replace(
    /!\[([^\]]*)\]\(\s*(<[^>\n]+>|[^\s)"']+)(?:\s+("[^"\n]*"|'[^'\n]*'))?\s*\)/g,
    (full, alt: string, rawTarget: string, title?: string) => {
      const inner = rawTarget.replace(/^<|>$/g, '').trim()
      if (REMOTE_OR_UPLOAD.test(inner) || !IMAGE_EXT.test(inner.split(/[?#]/)[0] ?? inner)) return full
      const { found, clean } = lookupImage(inner, images)
      if (found) return `![${alt}](${found}${title ? ' ' + title : ''})`
      missing?.(clean)
      return full
    },
  )

  // 2. HTML <img src="..."> tags with local relative image paths
  out = out.replace(
    /(<img\b[^>]*?\bsrc=["'])([^"'\n]+)(["'])/gi,
    (full, pre: string, rawTarget: string, post: string) => {
      const inner = rawTarget.trim()
      if (REMOTE_OR_UPLOAD.test(inner) || !IMAGE_EXT.test(inner.split(/[?#]/)[0] ?? inner)) return full
      const { found, clean } = lookupImage(inner, images)
      if (found) return pre + found + post
      missing?.(clean)
      return full
    },
  )

  // 3. Bare relative images/... paths (backwards compatibility outside markdown image tags)
  out = out.replace(
    /(?<![\w./-])(?:\.\/)?(images\/[^\n)"'<>]+?\.(?:png|jpe?g|gif|webp|svg))(?=$|[\s)"'<>?#])/gi,
    (full, name: string) => {
      const { found, clean } = lookupImage(name, images)
      if (found) return found
      missing?.(clean)
      return full
    },
  )

  return out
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
    docsCount: 1,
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
    if (out.paper) {
      out.papers = [{ ...out.paper, questionHashes: [...seen] }]
    }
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

export function mergeImportPreviews(
  parts: Array<{ name: string; preview: ImportPreview }>,
  imageCount = 0,
): ImportPreview {
  if (parts.length === 1) {
    const single = parts[0]!.preview
    return { ...single, docsCount: 1, imageCount }
  }
  const out: ImportPreview = {
    chapters: [],
    knowledgePoints: [],
    questions: [],
    papers: [],
    errors: [],
    warnings: [],
    docsCount: parts.length,
    imageCount,
  }
  const chapterSeen = new Set<string>()
  const kpSeen = new Set<string>()
  const qSeen = new Set<string>()
  const subjectNames = new Set<string>()

  for (const { name, preview } of parts) {
    const prefix = (field: string) => `${name} · ${field}`
    if (preview.subject) {
      subjectNames.add(preview.subject.name)
      if (!out.subject) out.subject = preview.subject
      else {
        if (!out.subject.examDate && preview.subject.examDate) out.subject.examDate = preview.subject.examDate
        if (!out.subject.description && preview.subject.description)
          out.subject.description = preview.subject.description
      }
    }
    for (const err of preview.errors) {
      out.errors.push({ ...err, field: prefix(err.field) })
    }
    for (const warn of preview.warnings) {
      if (warn.field === 'subject' && parts.some((p) => p.preview.subject)) continue
      out.warnings.push({ ...warn, field: prefix(warn.field) })
    }
    for (const ch of preview.chapters) {
      if (!chapterSeen.has(ch.title)) {
        chapterSeen.add(ch.title)
        out.chapters.push(ch)
      }
    }
    for (const kp of preview.knowledgePoints) {
      if (!kpSeen.has(kp.title)) {
        kpSeen.add(kp.title)
        out.knowledgePoints.push(kp)
      } else {
        out.warnings.push({ field: prefix('knowledgePoints'), message: '压缩包内知识点重名已合并：' + kp.title })
      }
    }
    const docHashes: string[] = []
    for (const q of preview.questions) {
      const dup = q.duplicate || qSeen.has(q.contentHash)
      if (!q.duplicate && qSeen.has(q.contentHash)) {
        out.warnings.push({ field: prefix('questions'), message: '压缩包内跨文档题目重复' })
      }
      qSeen.add(q.contentHash)
      if (!docHashes.includes(q.contentHash)) docHashes.push(q.contentHash)
      out.questions.push({ ...q, duplicate: dup })
    }
    if (preview.paper) {
      out.papers!.push({ ...preview.paper, questionHashes: docHashes })
    }
  }
  if (out.papers!.length) out.paper = out.papers![0]
  else delete out.papers
  if (subjectNames.size > 1) {
    out.warnings.push({
      field: 'subject',
      message: `压缩包内包含多个科目名（${[...subjectNames].join('、')}），将统一导入「${out.subject!.name}」或上方选定的目标科目`,
    })
  }
  if (!out.subject && !out.errors.length) {
    out.warnings.push({ field: 'subject', message: '提交时请选择目标科目' })
  }
  return out
}

export const parseJson = (source: string, images?: Images) => parseImport(source, 'json', images)
export const parseMarkdown = (source: string, images?: Images) => parseImport(source, 'markdown', images)
