import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Zip from 'adm-zip'
import { it, expect, afterEach } from 'vitest'
import { createApp } from '../src/app.js'
import { migrate } from '../src/db/migrations.js'
import { seed, loadExample, resetExample } from '../src/db/seed.js'
import {
  questionSchema,
  knowledgeSchema,
  paperSchema,
  attemptSchema,
  sessionDetailSchema,
  type Question,
  type Attempt,
} from '@yanti/shared'
let app: ReturnType<typeof createApp>, dir: string
function setup(seed = false, password = '') {
  dir = mkdtempSync(join(tmpdir(), 'yanti-test-'))
  app = createApp({ dataDir: dir, disableSeed: !seed, password })
}
afterEach(() => {
  app.close()
  rmSync(dir, { recursive: true, force: true })
})
async function api(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  status?: number,
) {
  const form = body instanceof FormData
  const res = await app.request('/api/' + path, {
    method,
    headers: form ? {} : { 'Content-Type': 'application/json' },
    body: form ? body : JSON.stringify(body),
  })
  const data = await res.json()
  expect(
    status ? res.status === status : res.ok,
    path + ' ' + res.status + ' ' + JSON.stringify(data).slice(0, 400),
  ).toBe(true)
  return data
}
function file(name: string, bytes: Buffer, type = 'application/octet-stream') {
  const form = new FormData()
  form.set('file', new File([new Uint8Array(bytes)], name, { type }))
  return form
}
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=',
  'base64',
)
const judge = { type: 'judge', content: '判断命题', answer: true }
const markdown =
  '---\nsubject: 网络\nkind: questions\nchapter: 概述\npaper: 小测\ndurationMinutes: 45\n---\n### [判断] (3分)\n判断命题\n> 答案: 对'
it('重复迁移、自动种子、重载示例与 SQLite pragma', async () => {
  setup(true)
  const db = app.store.db
  expect(db.pragma('journal_mode', { simple: true })).toBe('wal')
  expect(db.pragma('foreign_keys', { simple: true })).toBe(1)
  migrate(db)
  seed(app.store)
  const [subject] = await api('subjects')
  expect(await api('subjects')).toHaveLength(1)
  expect(await api('subjects/' + subject.id + '/chapters')).toHaveLength(3)
  const points = knowledgeSchema.array().parse(await api('knowledge'))
  expect(points).toHaveLength(4)
  expect(points.every((v) => v.questionIds.length)).toBe(true)
  const qs = questionSchema.array().parse(await api('questions'))
  expect(qs).toHaveLength(6)
  expect(qs[5]?.subQuestions).toHaveLength(3)
  expect(paperSchema.array().parse(await api('papers'))[0]?.totalScore).toBe(100)
  expect((await api('dashboard/summary')).subjects[0].daysUntilExam).toBe(14)
  expect((await app.request('/uploads/network-v1.svg')).headers.get('content-type')).toContain('svg')
  resetExample(app.store, subject.id)
  expect(await api('subjects')).toHaveLength(1)
})
it('科目、章节排序、知识点、综合题和试卷增删改查及双向关系', async () => {
  setup()
  const { id: subjectId } = await api('subjects', { name: '数学' })
  expect((await api('subjects/' + subjectId, { description: '考前' }, 'PATCH')).description).toBe('考前')
  const chapters = 'subjects/' + subjectId + '/chapters'
  const { id: chapterId } = await api(chapters, { title: '一' })
  const extra = await api(chapters, { title: '二' })
  await api('chapters/' + chapterId, { title: '甲' }, 'PATCH')
  expect((await api(chapters + '/reorder', { chapterIds: [extra.id, chapterId] }, 'PUT'))[1].title).toBe(
    '甲',
  )
  const k = await api('knowledge', { subjectId, chapterId, title: '定义', content: '{{重点}}' })
  const q = await api('questions', {
    subjectId,
    chapterId,
    type: 'composite',
    content: '材料',
    subQuestions: [judge, { ...judge, content: '第二题' }],
    knowledgeIds: [k.id],
  })
  expect(q.defaultScore).toBe(4)
  expect((await api('knowledge/' + k.id)).questionIds).toEqual([q.id])
  const edit = await api(
    'questions/' + q.id,
    { subQuestions: [{ ...q.subQuestions[1], answer: false }, q.subQuestions[0]] },
    'PATCH',
  )
  expect(edit.subQuestions[0]).toMatchObject({ subOrder: 1, id: q.subQuestions[1].id, answer: false })
  await api(
    'knowledge/' + k.id,
    { personalNote: '备注', questionIds: [edit.subQuestions[0].id] },
    'PATCH',
  )
  expect((await api('questions/' + q.id)).knowledgeIds).toEqual([])
  expect((await api('questions?knowledgeId=' + k.id))[0].subQuestions[0].knowledgeIds).toEqual([k.id])
  expect((await api('questions/' + q.id + '/favorite', {})).isFavorite).toBe(true)
  expect((await api('questions/' + q.id + '/wrong-book', { inWrongBook: true })).inWrongBook).toBe(true)
  const { id } = await api('papers', {
    subjectId,
    title: '卷',
    questions: [{ questionId: q.id, score: 8 }],
  })
  expect((await api('papers/' + id, { title: '新版' }, 'PATCH')).totalScore).toBe(8)
  const other = await api('subjects', { name: '另一科' })
  await api('questions', { ...judge, subjectId: other.id, knowledgeIds: [k.id] }, 'POST', 400)
  expect(await api('questions?subjectId=' + other.id)).toHaveLength(0)
  await api('chapters/' + chapterId, undefined, 'DELETE')
  expect((await api('knowledge/' + k.id)).chapterId).toBeNull()
  await api('knowledge/' + k.id, undefined, 'DELETE')
  expect((await api('questions/' + q.id)).subQuestions[0].knowledgeIds).toEqual([])
  await api('questions/' + q.id, undefined, 'DELETE')
  expect((await api('papers/' + id)).totalScore).toBe(0)
  await api('papers/' + id, undefined, 'DELETE')
  await api('subjects/' + subjectId, undefined, 'DELETE')
  await api('subjects/' + subjectId, undefined, 'GET', 404)
  expect(app.store.db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
})
it('JSON 和 Markdown 跨格式去重、跳过、覆盖、无效导入回滚', async () => {
  setup()
  const content = { subject: { name: '网络' }, questions: [judge] }
  expect((await api('import/preview', { content })).questions[0].duplicate).toBe(false)
  const { questionIds } = await api('import/commit', {
    format: 'json',
    content: JSON.stringify(content),
  })
  const md = { format: 'markdown', content: markdown }
  expect((await api('import/preview', md)).questions[0].existingId).toBe(questionIds[0])
  expect((await api('import/commit', md)).skipped).toBe(1)
  expect((await api('papers'))[0]).toMatchObject({ title: '小测', totalScore: 3, durationMinutes: 45 })
  expect(
    (
      await api('import/commit', {
        ...md,
        content: markdown.replace('对', '错'),
        duplicateStrategy: 'overwrite',
      })
    ).overwritten,
  ).toBe(1)
  expect((await api('questions'))[0]).toMatchObject({ id: questionIds[0], answer: false })
  const invalid = { content: { subject: { name: '坏数据' }, questions: [judge, {}] } }
  expect((await api('import/preview', invalid)).errors.length).toBeGreaterThan(0)
  await api('import/commit', invalid, 'POST', 400)
  expect(await api('subjects')).toHaveLength(1)
})
it.each(['json', 'md'])('上传文档与带图 ZIP %s，预览无写入，入库后可读取图片', async (ext) => {
  setup()
  const doc = Buffer.from(
    ext === 'md'
      ? markdown.replace('判断命题', '![图](./images/a.png)')
      : JSON.stringify({
          subject: { name: '网络' },
          questions: [{ ...judge, content: '![图](images/a.png)' }],
        }),
  )
  const name = 'test.' + ext
  expect((await api('import/preview', file(name, doc))).warnings.length).toBeGreaterThan(0)
  const zip = new Zip()
  zip.addFile('folder/' + name, doc)
  zip.addFile('folder/images/a.png', png)
  const upload = () => file('test.zip', zip.toBuffer())
  const p = await api('import/preview', upload())
  expect(p.errors).toEqual([])
  expect(Object.values(p.images)).toEqual(['data:image/png;base64,' + png.toString('base64')])
  expect(readdirSync(app.store.uploads)).toEqual([])
  expect(await api('subjects')).toEqual([])
  expect((await api('import/commit', upload())).inserted).toBe(1)
  const [q] = await api('questions')
  expect(q.content).toMatch(/\/uploads\/\w+\.png/)
  expect(q.contentHash).toBe(p.questions[0].contentHash)
  expect((await api('import/preview', upload())).questions[0].duplicate).toBe(true)
  const image = await app.request(q.content.split('(')[1].slice(0, -1))
  expect(Buffer.from(await image.arrayBuffer())).toEqual(png)
})
it('统一 ZIP 包支持多文档、任意图片目录、跳过 macOS 隐藏文件并生成多套试卷', async () => {
  setup()
  const zip = new Zip()
  zip.addFile(
    '期末包/notes.md',
    Buffer.from(
      '---\nsubject: 操作系统\nchapter: 第一章 进程\nkind: knowledge\n---\n## 进程状态\n> importance: 3 | tags: 核心\n\n状态转换见 ![状态图](./notes.assets/state.png)。',
    ),
  )
  zip.addFile(
    '期末包/exam-a.json',
    Buffer.from(
      JSON.stringify({
        subject: { name: '操作系统' },
        paper: { title: '模拟卷 A', durationMinutes: 90 },
        questions: [
          {
            type: 'judge',
            chapter: '第一章 进程',
            content: '看图判断 ![图](./assets/q1.png)',
            answer: true,
            score: 5,
            knowledgeTitles: ['进程状态'],
          },
        ],
      }),
    ),
  )
  zip.addFile(
    '期末包/exam-b.json',
    Buffer.from(
      JSON.stringify({
        subject: { name: '操作系统' },
        paper: { title: '模拟卷 B', durationMinutes: 60 },
        questions: [
          {
            type: 'judge',
            chapter: '第一章 进程',
            content: '调度题 ![图](state.png)',
            answer: false,
            score: 5,
          },
        ],
      }),
    ),
  )
  zip.addFile('期末包/notes.assets/state.png', png)
  zip.addFile('期末包/assets/q1.png', png)
  zip.addFile('__MACOSX/期末包/._notes.md', Buffer.from('mac metadata'))
  zip.addFile('期末包/.DS_Store', Buffer.from('dsstore'))

  const upload = () => file('bundle.zip', zip.toBuffer())
  const preview = await api('import/preview', upload())
  expect(preview.errors).toEqual([])
  expect(preview.docsCount).toBe(3)
  expect(preview.imageCount).toBe(2)
  expect(preview.knowledgePoints).toHaveLength(1)
  expect(preview.questions).toHaveLength(2)
  expect(preview.papers).toHaveLength(2)

  const committed = await api('import/commit', upload())
  expect(committed.addedKnowledge).toBe(1)
  expect(committed.inserted).toBe(2)
  expect(committed.paperIds).toHaveLength(2)
  const [kp] = await api('knowledge')
  const imgPath = kp.content.match(/\/uploads\/[^)]+/)![0]
  expect((await app.request(imgPath)).status).toBe(200)
})
it('按规范原文导入含子题、知识点、整卷的 JSON 和 Markdown 笔记', async () => {
  setup()
  const spec = readFileSync('docs/IMPORT_SPEC.md', 'utf8')
  const [content, notes] = [...spec.matchAll(/\x60{3}(?:json|markdown)\n([\s\S]*?)\n\x60{3}/g)].map(
    (m) => m[1],
  )
  const result = await api('import/commit', { content })
  expect(result.inserted).toBe(6)
  expect((await api('papers/' + result.paperId)).questions).toHaveLength(6)
  expect((await api('questions'))[5].subQuestions[1].scoringPoints).toHaveLength(3)
  expect((await api('import/commit', { format: 'markdown', content: notes })).addedKnowledge).toBe(1)
  expect(await api('knowledge')).toHaveLength(2)
})
it('模拟考暂存、交卷、两次自评、薄弱分析、错题连续答对退出与成绩趋势', async () => {
  setup(true)
  const [p] = await api('papers')
  const qs = await api('questions')
  const [one, multi, bool, fill, subjective, root] = qs
  const [a, b, d] = root.subQuestions
  const session = await api('sessions', { mode: 'exam', paperId: p.id })
  const path = 'sessions/' + session.id
  expect(sessionDetailSchema.parse(session).questions[0]?.answer).toBeUndefined()
  const flagged = await api(path + '/answer', { questionId: a.id, flagged: true })
  expect(flagged.config.flaggedQuestionIds).toEqual([a.id])
  expect(flagged.attempts).toEqual([])
  expect(session.questions[5].subQuestions[0].answer).toBeUndefined()
  for (const [questionId, answer] of [
    [one.id, 'B'],
    [multi.id, ['A']],
    [bool.id, false],
    [fill.id, ['64', '62']],
    [subjective.id, '握手'],
    [a.id, 'A'],
    [b.id, ['192.168.10.128', '192.168.10.191']],
    [d.id, 'C'],
  ]) {
    const draft = await api(path + '/answer', { questionId, answer })
    expect(draft.attempts.at(-1).result).toBe('pending')
  }
  const result = await api(path + '/submit', {})
  expect(result).toMatchObject({ status: 'grading', totalScore: 100, earnedScore: 45 })
  expect(attemptSchema.array().parse(result.attempts)).toHaveLength(8)
  expect(result.grades.at(-1).result).toBe('pending')
  expect(await api('questions?inWrongBook=true')).toHaveLength(0)
  await api(path + '/grade-subjective', { questionId: d.id, checkedPoints: ['bogus'] }, 'POST', 400)
  const step = await api(path + '/grade-subjective', { questionId: d.id, checkedPoints: ['1', '2'] })
  expect(step.status).toBe('grading')
  expect(step.grades.at(-1)).toMatchObject({ earnedScore: 30, maxScore: 40, result: 'partial' })
  const final = await api(path + '/grade-subjective', {
    questionId: subjective.id,
    checkedPoints: ['1', '2', '3', '4'],
  })
  expect(sessionDetailSchema.parse(final)).toMatchObject({ earnedScore: 75, status: 'submitted' })
  expect(final.report.weakChapters).toHaveLength(3)
  expect(final.report.weakKnowledgePoints).toHaveLength(3)
  expect(final.report.weakKnowledgePoints[0].lostScore).toBe(10)
  await api(path + '/submit', {}, 'POST', 409)
  await api(path + '/grade-subjective', { questionId: d.id, score: 20 }, 'POST', 409)
  expect((await api('questions/' + one.id)).wrongCount).toBe(1)
  const dash = await api('dashboard/summary')
  expect(dash.today.questions).toHaveLength(3)
  expect(dash.subjects[0].accuracy).toBe(5 / 8)
  expect(dash.trend[0].earnedScore).toBe(75)
  for (let streak = 1; streak <= 2; streak++) {
    const retry = await api('sessions', { mode: 'wrong', subjectId: p.subjectId })
    expect(retry.questions).toHaveLength(3)
    const path = 'sessions/' + retry.id
    for (const [questionId, answer] of [
      [one.id, 'A'],
      [multi.id, ['A', 'B', 'D']],
      [a.id, 'A'],
      [b.id, b.answer],
      [d.id, '解答'],
    ])
      await api(path + '/answer', { questionId, answer })
    await api(path + '/submit', {})
    await api(path + '/grade-subjective', { questionId: d.id, selfRating: 'mastered' })
    const current = await api('questions/' + root.id)
    expect(current.inWrongBook).toBe(streak < 2)
    expect(current.subQuestions[2].inWrongBook).toBe(streak < 2)
    expect(current.consecutiveCorrect).toBe(streak)
  }
  expect(await api('questions?inWrongBook=true')).toEqual([])
  expect(await api('sessions?mode=exam')).toHaveLength(1)
})
it('练习即时判分、纠偏、背题、复习到期、掌握率、设置及网络地址', async () => {
  setup(true)
  expect(
    (await api('settings', { multipleChoiceScoring: 'strict', theme: 'dark' }, 'PATCH')).theme,
  ).toBe('dark')
  await api('settings', { wrongBookAutoRemoveStreak: 0 }, 'PATCH', 400)
  expect((await api('system/network-info')).urls).toBeInstanceOf(Array)
  const qs: Question[] = await api('questions')
  const [multi, fill] = [qs[1]!, qs[3]!]
  const practice = await api('sessions', { mode: 'practice', questionIds: [multi.id, fill.id] })
  const path = 'sessions/' + practice.id
  const wrong = await api(path + '/answer', { questionId: multi.id, answer: ['A'] })
  expect(wrong.attempts[0].result).toBe('wrong')
  await api(path + '/answer', { questionId: fill.id, answer: ['64', '等价式'] })
  const fixed = await api(path + '/answer', { questionId: fill.id, corrections: [null, true] })
  expect(fixed.attempts.find((a: Attempt) => a.questionId === fill.id).result).toBe('correct')
  expect((await api(path + '/submit', {})).earnedScore).toBe(10)
  const recite = await api('sessions', { mode: 'recite', config: { type: 'fill' } })
  expect(recite.questions[0].answer).toEqual(fill.answer)
  await api('sessions/' + recite.id + '/submit', {})
  const [k] = await api('knowledge')
  const reviewed = await api('knowledge/' + k.id + '/review', { rating: 'mastered' })
  expect(reviewed.intervalDays).toBe(2)
  app.store.run("UPDATE knowledge_points SET next_review_at='2000' WHERE id=?", k.id)
  app.store.run("UPDATE questions SET next_review_at='2000' WHERE id=?", fill.id)
  const summary = await api('dashboard/summary')
  expect(summary.subjects[0].masteryRate).toBe(0.25)
  expect(summary.today.knowledgePoints[0].id).toBe(k.id)
  expect(summary.today.questions).toHaveLength(2)
  expect((await api('sessions', { mode: 'review' })).questions).toHaveLength(2)
})
it('可选密码，签名 HttpOnly cookie，篡改与注销', async () => {
  setup(false, 'secret')
  expect((await api('health')).passwordRequired).toBe(true)
  await api('subjects', undefined, 'GET', 401)
  await api('auth/login', { password: 'bad' }, 'POST', 401)
  const login = await app.request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password: 'secret' }),
  })
  const cookie = login.headers.get('set-cookie')!
  expect(cookie).toMatch(/HttpOnly/)
  const headers = { cookie: cookie.split(';')[0]! }
  expect((await app.request('/api/subjects', { headers })).status).toBe(200)
  expect(
    (await app.request('/api/subjects', { headers: { cookie: headers.cookie + 'x' } })).status,
  ).toBe(401)
  expect((await app.request('/api/auth/status', { headers })).status).toBe(200)
  expect(
    (await app.request('/api/auth/logout', { method: 'POST', headers })).headers.get('set-cookie'),
  ).toContain('Max-Age=0')
})
it('图片校验、路径与大小限制以及 API 404', async () => {
  setup()
  await api('uploads/image', file('x.png', png, 'image/jpeg'), 'POST', 415)
  await api('uploads/image', file('x.png', Buffer.from('fake'), 'image/png'), 'POST', 415)
  await api('uploads/image', file('x.png', Buffer.alloc(8 * 1024 * 1024 + 1), 'image/png'), 'POST', 413)
  expect((await app.request('/uploads/..%2Fexam.db')).status).toBe(404)
  await api('missing', undefined, 'GET', 404)
})
it('ZIP 快照恢复 WAL 内数据、关系、设置和图片，损坏备份不能破坏当前状态', async () => {
  setup()
  const { subjectId } = loadExample(app.store)
  const { url } = await api('uploads/image', file('ok.png', png, 'image/png'))
  await api('settings', { theme: 'dark' }, 'PATCH')
  const backup = await app.request('/api/backup/export')
  expect(backup.headers.get('content-type')).toBe('application/zip')
  const bytes = Buffer.from(await backup.arrayBuffer())
  await api('subjects/' + subjectId, undefined, 'DELETE')
  await api('settings', { theme: 'light' }, 'PATCH')
  rmSync(join(app.store.uploads, url.split('/').at(-1)))
  await api('backup/restore', file('snapshot.zip', bytes))
  expect(await api('questions')).toHaveLength(6)
  expect((await api('knowledge'))[0].questionIds).toHaveLength(1)
  expect((await api('settings')).theme).toBe('dark')
  expect((await app.request(url)).status).toBe(200)
  const bad = new Zip()
  bad.addFile('exam.db', Buffer.from('invalid'))
  await api('backup/restore', file('bad.zip', bad.toBuffer()), 'POST', 400)
  expect(await api('questions')).toHaveLength(6)
  expect((await app.request(url)).status).toBe(200)
})
it('原始 Markdown、JSON 文本和损坏 JSON 都可预览', async () => {
  setup()
  const raw = async (body: string, type: string) => {
    const res = await app.request('/api/import/preview', {
      method: 'POST',
      body,
      headers: { 'Content-Type': type },
    })
    expect(res.status).toBe(200)
    return res.json()
  }
  expect((await raw(markdown, 'text/markdown')).questions[0].answer).toBe(true)
  expect(
    (await raw('{"subject":{"name":"示例"},\n"questions":[\n{}]}', 'application/json')).errors[0].line,
  ).toBe(3)
  expect((await raw('{"questions":', 'application/json')).errors[0].field).toBe('json')
})
it('题库修改不影响开考快照，超时拒绝改答，缺答得零分', async () => {
  setup(true)
  const [first, second] = await api('questions')
  const session = await api('sessions', {
    mode: 'exam',
    questionIds: [first.id, second.id],
    config: { durationMinutes: 1 },
  })
  const path = 'sessions/' + session.id
  await api(path + '/answer', { questionId: first.id, answer: 'A' })
  await api('questions/' + first.id, { answer: 'B' }, 'PATCH')
  app.store.run(
    'UPDATE exam_sessions SET started_at=? WHERE id=?',
    new Date(Date.now() - 70000).toISOString(),
    session.id,
  )
  await api(path + '/answer', { questionId: second.id, answer: ['A'] }, 'POST', 409)
  expect(await api(path + '/submit', {})).toMatchObject({
    earnedScore: 10,
    totalScore: 20,
    durationSeconds: 60,
    status: 'submitted',
  })
})
it('手动移出材料错题包含其子题，背题不会产生错次', async () => {
  setup(true)
  const [q] = await api('questions?type=composite')
  await api('questions/' + q.subQuestions[0].id + '/wrong-book', { inWrongBook: true })
  expect(await api('questions?inWrongBook=true')).toHaveLength(1)
  await api('questions/' + q.id + '/wrong-book', { inWrongBook: false })
  expect(await api('questions?inWrongBook=true')).toHaveLength(0)
})
it('仅知识点到期时可创建、查询并完成今日复习', async () => {
  setup(true)
  const [k] = await api('knowledge')
  app.store.run("UPDATE knowledge_points SET next_review_at='2000' WHERE id=?", k.id)
  const session = await api('sessions', { mode: 'review', subjectId: k.subjectId })
  expect(session.questions).toHaveLength(0)
  expect((await api('sessions/' + session.id)).knowledgePoints[0].id).toBe(k.id)
  await api('knowledge/' + k.id + '/review', { rating: 'fuzzy' })
  expect((await api('sessions/' + session.id + '/submit', {})).status).toBe('submitted')
  expect((await api('dashboard/summary')).today.knowledgePoints).toHaveLength(0)
})
it.each(['practice', 'wrong', 'review'])(
  '%s 提前结束只结算已答子题，不影响未答题或父题',
  async (mode) => {
    setup(true)
    const qs: Question[] = await api('questions')
    const root = qs.at(-1)!,
      first = root.subQuestions[0]!
    const { id } = await api('sessions', { mode, questionIds: qs.map((q) => q.id) })
    const path = 'sessions/' + id
    await api(path + '/answer', { questionId: first.id, answer: 'B' })
    const done = sessionDetailSchema.parse(await api(path + '/submit', {}))
    expect(done).toMatchObject({ status: 'submitted', totalScore: first.defaultScore, earnedScore: 0 })
    expect(done.attempts).toHaveLength(1)
    expect(done.grades).toEqual([
      { questionId: root.id, maxScore: first.defaultScore, earnedScore: 0, result: 'wrong' },
    ])
    expect(done.report?.weakKnowledgePoints[0]?.lostScore).toBe(first.defaultScore)
    const after: Question[] = await api('questions')
    expect(after.slice(0, -1)).toEqual(qs.slice(0, -1))
    expect(after.at(-1)).toMatchObject({ wrongCount: 0, lastReviewedAt: null })
    expect(after.at(-1)?.subQuestions[0]).toMatchObject({ inWrongBook: true, wrongCount: 1 })
    expect(after.at(-1)?.subQuestions.slice(1)).toEqual(root.subQuestions.slice(1))
  },
)
it('只标记材料父题不写入作答，交卷时未答主客观题均记零分', async () => {
  setup(true)
  const [root] = await api('questions?type=composite')
  const { id } = await api('sessions', { mode: 'exam', questionIds: [root.id] })
  const path = 'sessions/' + id
  for (const flagged of [true, false]) {
    const state = await api(path + '/answer', { questionId: root.id, flagged })
    expect(state.config.flaggedQuestionIds).toEqual(flagged ? [root.id] : [])
    expect(state.attempts).toEqual([])
  }
  for (const extra of [{ answer: null }, { userAnswer: 'A' }, { override: true }])
    await api(path + '/answer', { questionId: root.id, flagged: true, ...extra }, 'POST', 400)
  const done = sessionDetailSchema.parse(await api(path + '/submit', {}))
  expect(done.status).toBe('submitted')
  expect(done.attempts.map((a) => a.result)).toEqual(['wrong', 'wrong', 'wrong'])
  expect((await api('questions/' + root.id)).inWrongBook).toBe(true)
})
it('未学项单列，首次复习可显式包含未学知识点，空交练习不产生错题', async () => {
  setup(true)
  const { today } = await api('dashboard/summary')
  expect(today.knowledgePoints).toEqual([])
  expect(today.unlearnedKnowledgePoints).toHaveLength(4)
  const review = await api('sessions', { mode: 'review', config: { includeUnlearned: true } })
  expect(review.knowledgePoints).toEqual(today.unlearnedKnowledgePoints)
  await api('knowledge/' + review.knowledgePoints[0].id + '/review', { rating: 'unknown' })
  expect((await api('dashboard/summary')).today.unlearnedKnowledgePoints).toHaveLength(3)
  const session = await api('sessions', { mode: 'practice' })
  expect(session.questions[3].blankCount).toBe(2)
  expect(session.questions[3].answer).toBeUndefined()
  expect((await api('sessions/' + session.id + '/submit', {})).attempts).toEqual([])
  expect(await api('questions?inWrongBook=true')).toEqual([])
})
it('练习提前结束后自评只结算已答主观题，独立题和整道材料题保持原状', async () => {
  setup(true)
  const qs: Question[] = await api('questions')
  const q = qs.find((v) => v.type === 'subjective')!
  const { id } = await api('sessions', { mode: 'practice' })
  const path = 'sessions/' + id
  await api(path + '/answer', { questionId: q.id, answer: '' })
  expect((await api(path + '/submit', {})).status).toBe('grading')
  const done = await api(path + '/grade-subjective', { questionId: q.id, selfRating: 'mastered' })
  expect(done).toMatchObject({
    status: 'submitted',
    totalScore: q.defaultScore,
    earnedScore: q.defaultScore,
  })
  const after: Question[] = await api('questions')
  expect(after.filter((v) => v.id !== q.id)).toEqual(qs.filter((v) => v.id !== q.id))
  expect((await api('dashboard/summary')).subjects[0].attemptCount).toBe(1)
})
it('纸上作答进入自评，试卷改分等比例换算独立和材料子题的踩分点', async () => {
  setup(true)
  const [p] = await api('papers')
  const qs = questionSchema.array().parse(await api('questions'))
  const solo = qs.find((q) => q.type === 'subjective')!,
    root = qs.find((q) => q.type === 'composite')!
  await api(
    'papers/' + p.id,
    {
      title: '改分试卷',
      durationMinutes: 30,
      partialMultipleCredit: false,
      questions: [
        { questionId: solo.id, score: 10 },
        { questionId: root.id, score: 20 },
      ],
    },
    'PATCH',
  )
  const s = await api('sessions', { mode: 'exam', paperId: p.id })
  expect(s.config).toMatchObject({ durationMinutes: 30, multipleChoiceScoring: 'strict' })
  expect(JSON.stringify(s.questions)).not.toMatch(/"(answer|scoringPoints|explanation|personalNote)":/)
  const path = 'sessions/' + s.id
  const result = await api(path + '/submit', { assessOnPaper: true })
  expect(result.status).toBe('grading')
  expect(result.questions[0].scoringPoints[0].score).toBe(2)
  expect(result.questions[1].subQuestions[2].scoringPoints[0].score).toBe(3)
  await api(path + '/grade-subjective', { questionId: solo.id, checkedPoints: ['1', '2', '3', '4'] })
  const done = await api(path + '/grade-subjective', { questionId: root.subQuestions[2]!.id, score: 7 })
  expect(done).toMatchObject({ status: 'submitted', earnedScore: 17, totalScore: 30 })
  expect((await api('questions/' + solo.id)).scoringPoints[0].score).toBe(4)
})
it('自动移出阈值限制在 1 到 5，拒绝无效设置且不影响已保存值', async () => {
  setup()
  await api('settings', { wrongBookAutoRemoveStreak: 5 }, 'PATCH')
  await api('settings', { wrongBookAutoRemoveStreak: 6 }, 'PATCH', 400)
  expect((await api('settings')).wrongBookAutoRemoveStreak).toBe(5)
})
