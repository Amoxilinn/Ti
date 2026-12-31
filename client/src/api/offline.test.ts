// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { offlineApi, resetOfflineCache } from './offline'
import { resolveAssetUrl, setTransportConfig } from './transport'

describe('offline dual-mode engine', () => {
  beforeEach(() => {
    resetOfflineCache()
    localStorage.clear()
    setTransportConfig({ mode: 'offline', remoteUrl: '' })
  })

  it('auto-seeds sample subject, composite question, paper, and SVG diagram', async () => {
    const summary = await offlineApi.dashboard()
    expect(summary.subjects).toHaveLength(1)
    expect(summary.subjects[0]!.name).toBe('计算机网络')
    expect(summary.subjects[0]!.questionCount).toBe(6)
    expect(summary.subjects[0]!.knowledgeCount).toBe(4)

    const diagramUrl = resolveAssetUrl('/uploads/network-v1.svg')
    expect(diagramUrl).toMatch(/^data:image\/svg\+xml/)

    const papers = await offlineApi.papers.list(summary.subjects[0]!.id)
    expect(papers).toHaveLength(1)
    expect(papers[0]!.totalScore).toBe(100)
  })

  it('runs complete mock exam, checklist self-grading, wrong book, and backup restore offline', async () => {
    const [subject] = await offlineApi.subjects.list()
    const [paper] = await offlineApi.papers.list(subject!.id)
    const exam = await offlineApi.sessions.create({ mode: 'exam', paperId: paper!.id })
    expect(exam.questions).toHaveLength(6)
    expect(exam.questions[0]!.answer).toBeUndefined()

    // Answer single choice wrong, submit exam -> enters grading for subjective items
    await offlineApi.sessions.answer(exam.id, { questionId: exam.questions[0]!.id, answer: 'B' })
    const grading = await offlineApi.sessions.submit(exam.id)
    expect(grading.status).toBe('grading')

    // Grade all pending subjective leaves
    for (const a of grading.attempts.filter((x) => x.result === 'pending')) {
      await offlineApi.sessions.grade(exam.id, { questionId: a.questionId, selfRating: 'partial' })
    }
    const done = await offlineApi.sessions.get(exam.id)
    expect(done.status).toBe('submitted')
    expect(done.report?.weakChapters.length).toBeGreaterThan(0)

    const wrongs = await offlineApi.questions.list({ subjectId: subject!.id, inWrongBook: true })
    expect(wrongs.length).toBeGreaterThan(0)

    // Backup ZIP & restore into clean cache
    const blob = await offlineApi.backup()
    expect(blob.size).toBeGreaterThan(200)
    const backupFile = new File([blob], 'backup.zip', { type: 'application/zip' })
    resetOfflineCache()
    await offlineApi.restore(backupFile)
    const afterRestore = await offlineApi.sessions.list(subject!.id, 'exam')
    expect(afterRestore.some((s) => s.id === exam.id && s.status === 'submitted')).toBe(true)
  })

  it('imports Markdown + images ZIP in offline mode and resolves uploaded image', async () => {
    const md = `---
subject: 高等数学
chapter: 第一章 极限
kind: knowledge
---

## 两个重要极限
> importance: 3 | tags: 极限

$$\\lim_{x \\to 0} \\frac{\\sin x}{x} = {{1}}$$

![图示](./images/limit.svg)
`
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'
    const zipped = zipSync({
      'notes.md': strToU8(md),
      'images/limit.svg': strToU8(svg),
    })
    const copy = new Uint8Array(zipped.byteLength)
    copy.set(zipped)
    const file = new File([copy.buffer], 'notes.zip', { type: 'application/zip' })
    const form = new FormData()
    form.set('file', file)

    const preview = await offlineApi.preview(form)
    expect(preview.errors).toHaveLength(0)
    expect(preview.knowledgePoints).toHaveLength(1)
    expect(Object.keys(preview.images ?? {})).toHaveLength(1)

    const committed = await offlineApi.commit(form)
    expect(committed.addedKnowledge).toBe(1)
    const [kp] = await offlineApi.knowledge.list({ subjectId: committed.subjectId })
    const match = kp!.content.match(/\/uploads\/[^)]+/)
    expect(match).toBeTruthy()
    expect(resolveAssetUrl(match![0])).toMatch(/^data:image\/svg\+xml/)
  })

  it('imports unified multi-doc ZIP with arbitrary image folders and ignores macOS metadata offline', async () => {
    const md = `---
subject: 线性代数
chapter: 第一章 矩阵
kind: knowledge
---

## 矩阵乘法
> importance: 3 | tags: 矩阵

见图示 ![矩阵](./assets/mat.svg)
`
    const exam = JSON.stringify({
      subject: { name: '线性代数' },
      paper: { title: '线代模拟卷', durationMinutes: 90 },
      questions: [
        {
          type: 'judge',
          chapter: '第一章 矩阵',
          content: '矩阵乘法满足交换律 ![图](mat.svg)',
          answer: false,
          score: 5,
          knowledgeTitles: ['矩阵乘法'],
        },
      ],
    })
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"></svg>'
    const zipped = zipSync({
      'linear/notes.md': strToU8(md),
      'linear/exam.json': strToU8(exam),
      'linear/assets/mat.svg': strToU8(svg),
      '__MACOSX/linear/._notes.md': strToU8('junk'),
    })
    const copy = new Uint8Array(zipped.byteLength)
    copy.set(zipped)
    const file = new File([copy.buffer], 'linear.zip', { type: 'application/zip' })
    const form = new FormData()
    form.set('file', file)

    const preview = await offlineApi.preview(form)
    expect(preview.errors).toEqual([])
    expect(preview.docsCount).toBe(2)
    expect(preview.imageCount).toBe(1)
    expect(preview.knowledgePoints).toHaveLength(1)
    expect(preview.questions).toHaveLength(1)

    const res = await offlineApi.commit(form)
    expect(res.addedKnowledge).toBe(1)
    expect(res.inserted).toBe(1)
    expect(res.paperIds).toHaveLength(1)
  })
})
