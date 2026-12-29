import { parse } from 'yaml'
import type { ImportIssue } from '../types.js'
type Fields = Record<string, unknown>
const types: Record<string, string> = {
  单选: 'single',
  多选: 'multiple',
  判断: 'judge',
  填空: 'fill',
  主观: 'subjective',
  材料: 'composite',
  综合: 'composite',
}
const list = (s: string) =>
  s
    .split(/[,，、]/)
    .map((v) => v.trim())
    .filter(Boolean)
function metadata(line: string, target: Fields) {
  const parts = line.replace(/^>\s*/, '').split('|')
  if (!/^(chapter|tags|importance|knowledge|difficulty|source)\s*[:：]/.test(parts[0]!)) return false
  for (const part of parts) {
    const match = part.trim().match(/^(\w+)\s*[:：]\s*(.*)$/)
    if (!match) continue
    const key = match[1]!,
      value = match[2]!.trim()
    if (key === 'tags' || key === 'knowledge')
      target[key === 'tags' ? key : 'knowledgeTitles'] = list(value)
    else if (key === 'importance' || key === 'difficulty') target[key] = Number(value)
    else if (key === 'source' || key === 'chapter') target[key] = value
  }
  return true
}
function answer(type: unknown, value: string) {
  switch (type) {
    case 'multiple':
      return list(value)
    case 'judge':
      return /^(对|正确|是|true|√)$/i.test(value)
        ? true
        : /^(错|错误|否|false|×)$/i.test(value)
          ? false
          : value
    case 'fill':
      return value.split('|').map((v) => v.trim())
    default:
      return value
  }
}
export function readMarkdown(
  source: string,
  lines: Map<string, number>,
  errors: ImportIssue[],
  warnings: ImportIssue[],
) {
  const all = source.split(/\r?\n/)
  let meta: Fields = {},
    start = 0
  if (all[0]?.trim() === '---') {
    const end = all.findIndex((l, i) => i > 0 && l.trim() === '---')
    if (end < 0) throw new Error('缺少 frontmatter 结束标记 ---')
    meta = parse(all.slice(1, end).join('\n'), { maxAliasCount: 0 }) ?? {}
    for (let i = 1; i < end; i++) {
      const key = all[i]!.split(':')[0]!.trim()
      const path =
        key === 'examDate'
          ? 'subject.examDate'
          : key === 'durationMinutes'
            ? 'paper.durationMinutes'
            : key === 'paperTitle'
              ? 'paper.title'
              : key
      lines.set(path, i + 1)
    }
    start = end + 1
  }
  const knowledge =
    meta.kind === 'knowledge' || (!meta.kind && all.slice(start).some((l) => /^##\s/.test(l)))
  if (meta.kind && !['knowledge', 'questions'].includes(String(meta.kind)))
    errors.push({ field: 'kind', line: lines.get('kind'), message: 'kind 应为 knowledge 或 questions' })
  const roots: Fields[] = [],
    children: Fields[] = []
  let current: Fields | undefined,
    field = '',
    mode = 'content',
    fence = '',
    body: string[] = [],
    opts: Fields[] = [],
    points: Fields[] = []
  function finish() {
    if (!current) return
    current.content = body.join('\n').trim()
    if (!knowledge) {
      current.options = opts
      current.scoringPoints = points
      if (typeof current.answer === 'string')
        current.answer = answer(current.type, current.answer.trim())
    }
    body = []
    opts = []
    points = []
    mode = 'content'
  }
  for (let i = start; i < all.length; i++) {
    const raw = all[i]!,
      l = raw.trim(),
      line = i + 1
    const marker = l.match(/^(\x60{3,}|~{3,})/)?.[1]
    const code = !!(marker || fence)
    if (marker) {
      if (!fence) fence = marker
      else if (l.startsWith(fence)) fence = ''
    }
    const h = !code && (knowledge ? l.match(/^##\s+(.+)/) : l.match(/^(#{3,4})\s+(.*)$/))
    if (h) {
      finish()
      current = { chapter: meta.chapter }
      if (knowledge) {
        field = 'knowledgePoints.' + roots.length
        roots.push(current)
        current.title = h[1]
      } else {
        const sub = h[1] === '####'
        if (sub) {
          const root = roots.at(-1)
          if (!root || root.type !== 'composite') {
            errors.push({ field: 'questions', line, message: '子题必须位于材料题下' })
            current = undefined
            continue
          }
          field = 'questions.' + (roots.length - 1) + '.subQuestions.' + children.length
          children.push(current)
          root.subQuestions = [...children]
          current.chapter = root.chapter
          current.source = root.source
        } else {
          children.length = 0
          field = 'questions.' + roots.length
          roots.push(current)
          current.source = meta.source
        }
        const heading = h[2]!.match(
          /^(?:[(（](\d+)[)）]\s*)?\[([^\]]+)\]\s*(?:[(（]([\d.]+)\s*分[)）])?\s*(.*)$/,
        )
        current.type = types[heading?.[2]?.replace(/题$/, '') ?? ''] ?? 'invalid'
        if (heading?.[1] && Number(heading[1]) !== children.length)
          warnings.push({ line, field, message: '子题编号不连续，将按出现顺序排列' })
        if (heading?.[3]) current.score = Number(heading[3])
        if (heading?.[4]) {
          if (/^[（(].*分/.test(heading[4]))
            errors.push({ line, field: field + '.score', message: '分值格式错误' })
          else body.push(heading[4])
        }
      }
      lines.set(field, line)
      continue
    }
    if (!current) continue
    if (!code && l.startsWith('>') && metadata(l, current)) {
      for (const key of ['importance', 'difficulty', 'tags', 'chapter'])
        lines.set(field + '.' + key, line)
      continue
    }
    if (l && !lines.has(field + '.content')) lines.set(field + '.content', line)
    if (knowledge) {
      body.push(raw)
      continue
    }
    if (!code) {
      if (l === '---' && mode !== 'content') continue
      const label = l.match(/^>\s*(答案|解析|得分点|踩分点)\s*[:：]\s*(.*)$/)
      if (label) {
        mode = label[1] === '答案' ? 'answer' : label[1] === '解析' ? 'explanation' : 'scoringPoints'
        lines.set(field + '.' + mode, line)
        if (mode !== 'scoringPoints') current[mode] = label[2]
        continue
      }
      const opt = l.match(/^[-*]\s+([A-Za-z0-9]+)[.、．]\s*(.+)$/)
      if (opt && mode === 'content' && ['single', 'multiple'].includes(String(current.type))) {
        opts.push({ key: opt[1], content: opt[2] })
        lines.set(field + '.options', line)
        continue
      }
      if (mode === 'scoringPoints' && l) {
        const p = l.match(/^(?:>\s*)?[-*]\s*(.+?)\s*[(（]([\d.]+)\s*分[）)]$/)
        if (!p)
          errors.push({ line, field: field + '.scoringPoints', message: '请使用 - 要点文本 (4分)' })
        else {
          lines.set(field + '.scoringPoints.' + points.length, line)
          points.push({ text: p[1], score: Number(p[2]) })
        }
        continue
      }
    }
    if (mode === 'content') body.push(raw)
    else if (mode !== 'scoringPoints')
      current[mode] = String(current[mode]) + '\n' + raw.replace(/^> ?/, '')
  }
  finish()
  if (!roots.length)
    errors.push({ field: 'markdown', line: start + 1, message: '未找到知识点或题目标题' })
  return {
    subject: meta.subject
      ? { name: meta.subject, examDate: meta.examDate, description: meta.description }
      : undefined,
    paper: meta.paper ?? meta.paperTitle,
    durationMinutes: meta.durationMinutes,
    partialMultipleCredit: meta.partialMultipleCredit,
    [knowledge ? 'knowledgePoints' : 'questions']: roots,
  }
}
