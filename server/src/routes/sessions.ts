import type { Hono } from 'hono'
import { z } from 'zod'
import {
  aggregateGrades,
  answerInput,
  subjectiveInput,
  gradeQuestion,
  scheduleReview,
  sessionInput,
  type Assessment,
  type ExamReport,
  type Weakness,
  type Attempt,
  type Grade,
  type KnowledgePoint,
  type Session,
  type Question,
  type SubQuestion,
  type Settings,
  type Subject,
} from '@yanti/shared'
import { Store, ensure, now } from '../db/connection.js'
import { bank, knowledgeList, paper } from '../db/catalog.js'
import { due, dueKnowledge, unlearnedKnowledge } from './review.js'
type Item = Question | SubQuestion
type Config = {
  knowledgePoints?: KnowledgePoint[]
  questions: Question[]
  multipleChoiceScoring: Settings['multipleChoiceScoring']
  durationMinutes?: number
  report?: ExamReport
  flaggedQuestionIds: string[]
}
type Exam = Omit<Session, 'config'> & { config: Config }
const leaves = (q: Question): Item[] => (q.type === 'composite' ? q.subQuestions : [q])
function attempts(s: Store, id: string) {
  return s.all<Attempt>('SELECT * FROM attempts WHERE session_id=? ORDER BY created_at', id)
}
function create(s: Store, input: z.infer<typeof sessionInput>) {
  const { config, mode, paperId, questionIds } = input
  const preset = paperId ? paper(s, paperId) : undefined
  ensure(!preset || !input.subjectId || preset.subjectId === input.subjectId, '试卷科目不一致')
  const subjectId = input.subjectId ?? preset?.subjectId ?? null
  if (subjectId) s.get('subjects', subjectId)
  const pool = bank(s, subjectId ?? undefined)
  const byId = new Map(pool.map((q) => [q.id, q]))
  const ids = preset?.questions.map((v) => v.questionId) ?? questionIds
  let questions = ids
    ? ids.map((id) => {
        const q = byId.get(id)
        ensure(q, '题目不存在或科目不匹配')
        return q
      })
    : pool.filter(
        (q) =>
          (mode !== 'wrong' || [q, ...q.subQuestions].some((v) => v.inWrongBook)) &&
          (mode !== 'review' || [q, ...q.subQuestions].some((v) => due(v))) &&
          (!config.chapterId || q.chapterId === config.chapterId) &&
          (!config.type || config.type === q.type) &&
          (!config.difficulty || config.difficulty === q.difficulty) &&
          (!config.knowledgeId ||
            [q, ...q.subQuestions].some((v) => v.knowledgeIds.includes(config.knowledgeId!))) &&
          (!config.tag || q.tags.includes(config.tag)) &&
          (config.favorite === undefined || q.isFavorite === config.favorite),
      )
  if (!ids && config.random) {
    for (let i = questions.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[questions[i], questions[j]] = [questions[j]!, questions[i]!]
    }
  }
  if (!ids && config.limit) questions = questions.slice(0, config.limit)
  const points = mode === 'review' && !ids ? knowledgeList(s, subjectId ?? undefined) : undefined
  const knowledgePoints = points
    ? [...dueKnowledge(points), ...(config.includeUnlearned ? unlearnedKnowledge(points) : [])].filter(
        (k) =>
          (!config.chapterId || config.chapterId === k.chapterId) &&
          (!config.tag || k.tags.includes(config.tag)) &&
          (!config.knowledgeId || config.knowledgeId === k.id),
      )
    : undefined
  ensure(questions.length || knowledgePoints?.length, '没有符合条件的题目或知识点')
  ensure(new Set(questions).size === questions.length, '题目不能重复')
  // Freeze paper weights, including proportional child weights.
  preset?.questions.forEach(({ score }, i) => {
    const q = questions[i]!
    const ratio = score / q.defaultScore
    for (const child of q.subQuestions) child.defaultScore *= ratio
    for (const item of leaves(q)) for (const point of item.scoringPoints) point.score *= ratio
    q.defaultScore = score
  })
  const id = crypto.randomUUID()
  const multipleChoiceScoring = preset
    ? preset.partialMultipleCredit
      ? 'partial'
      : 'strict'
    : (config.multipleChoiceScoring ?? s.settings().multipleChoiceScoring)
  s.write('exam_sessions', {
    id,
    subjectId,
    paperId: paperId ?? null,
    mode,
    title:
      input.title ??
      preset?.title ??
      {
        practice: '专项练习',
        wrong: '错题重刷',
        review: '今日复习',
        recite: '背题速览',
        exam: '模拟考试',
      }[mode],
    startedAt: now(),
    totalScore: questions.reduce((sum, q) => sum + q.defaultScore, 0),
    config: {
      ...config,
      flaggedQuestionIds: [],
      questions,
      knowledgePoints,
      durationMinutes: preset?.durationMinutes ?? config.durationMinutes,
      multipleChoiceScoring,
    },
  })
  return id
}
function view(s: Store, id: string) {
  const e = s.get<Exam>('exam_sessions', id)
  const { questions, knowledgePoints, report, ...config } = e.config
  const records = attempts(s, id)
  const byId = new Map(records.map((a) => [a.questionId, a]))
  const blind = e.mode === 'exam' && e.status === 'in_progress'
  const grades = questions.flatMap((q) => {
    // Once practice ends, skipped items have neither a grade nor a weight.
    const items = leaves(q).filter(
      (v) => e.status === 'in_progress' || e.mode === 'exam' || byId.has(v.id),
    )
    if (!items.length) return []
    return [
      {
        questionId: q.id,
        ...aggregateGrades(
          items.map(
            (item) =>
              byId.get(item.id) ?? { result: 'pending', earnedScore: 0, maxScore: item.defaultScore },
          ),
        ),
      },
    ]
  })
  function visible(item: Item) {
    if (
      !blind &&
      (e.mode === 'recite' ||
        e.status !== 'in_progress' ||
        ('subQuestions' in item ? leaves(item) : [item]).every((v) => byId.has(v.id)))
    )
      return item
    return {
      ...item,
      blankCount: item.type === 'fill' && Array.isArray(item.answer) ? item.answer.length : undefined,
      answer: undefined,
      scoringPoints: undefined,
      explanation: undefined,
      personalNote: undefined,
    }
  }
  return {
    ...e,
    serverTime: blind ? now() : undefined,
    config,
    knowledgePoints,
    questions: questions.map((q) => ({ ...visible(q), subQuestions: q.subQuestions.map(visible) })),
    attempts: records,
    grades: blind ? undefined : grades,
    report,
  }
}
function record(
  s: Store,
  e: Exam,
  q: Item,
  answer: Attempt['userAnswer'],
  grade: Grade,
  assessment?: Assessment,
) {
  const old = s.one<Attempt>('SELECT * FROM attempts WHERE session_id=? AND question_id=?', e.id, q.id)
  const values = {
    sessionId: e.id,
    questionId: q.id,
    userAnswer: answer,
    result: grade.result,
    earnedScore: grade.earnedScore,
    maxScore: grade.maxScore,
    selfRating: assessment?.selfRating ?? null,
    checkedPoints: assessment?.checkedPoints ?? [],
    createdAt: now(),
  }
  s.write('attempts', old ? values : { ...values, id: crypto.randomUUID() }, old?.id)
}
function updateProgress(s: Store, item: Item, g: Grade, threshold: number) {
  const q = s.get<Question>('questions', item.id)
  const correct = g.result === 'correct'
  const streak = correct ? q.consecutiveCorrect + 1 : 0
  const { examDate } = s.get<Subject>('subjects', q.subjectId)
  const next = scheduleReview({
    ...q,
    examDate,
    rating: correct ? 'mastered' : g.result === 'partial' ? 'fuzzy' : 'unknown',
  })
  s.save(
    'questions',
    {
      ...next,
      wrongCount: q.wrongCount + (correct ? 0 : 1),
      consecutiveCorrect: streak,
      inWrongBook: !correct || (q.inWrongBook && streak < threshold),
    },
    item.id,
  )
}
function settle(s: Store, e: Exam) {
  const records = attempts(s, e.id)
  const byId = new Map(records.map((a) => [a.questionId, a]))
  const earnedScore = records.reduce((sum, a) => sum + a.earnedScore, 0)
  if (records.some((a) => a.result === 'pending')) {
    s.write('exam_sessions', { status: 'grading', earnedScore }, e.id)
    return
  }
  const chapters = new Map<string, Weakness>(),
    knowledge = new Map<string, Weakness>()
  function add(group: Map<string, Weakness>, id: string, g: Grade) {
    const title = s.one<{ title: string }>(
      'SELECT title FROM ' + (group === chapters ? 'chapters' : 'knowledge_points') + ' WHERE id=?',
      id,
    )?.title
    if (!title) return
    const v = group.get(id) ?? { id, title, maxScore: 0, earnedScore: 0, lostScore: 0 }
    v.maxScore += g.maxScore
    v.earnedScore += g.earnedScore
    v.lostScore = v.maxScore - v.earnedScore
    group.set(id, v)
  }
  const threshold = s.settings().wrongBookAutoRemoveStreak
  for (const root of e.config.questions) {
    const answered = leaves(root).filter((q) => e.mode === 'exam' || byId.has(q.id))
    if (!answered.length) continue
    const grades = answered.map((q) => {
      const g = byId.get(q.id)
      ensure(g, '会话题目已删除，请重新创建会话', 409)
      updateProgress(s, q, g, threshold)
      const chapter = q.chapterId ?? root.chapterId
      if (chapter) add(chapters, chapter, g)
      for (const id of new Set([...root.knowledgeIds, ...q.knowledgeIds])) add(knowledge, id, g)
      return g
    })
    // A correct subset cannot advance the whole material's mastery streak.
    if (root.type === 'composite' && grades.length === root.subQuestions.length)
      updateProgress(s, root, aggregateGrades(grades), threshold)
  }
  const weak = (m: Map<string, Weakness>) =>
    [...m.values()].filter((v) => v.lostScore > 1e-8).sort((a, b) => b.lostScore - a.lostScore)
  const report = { weakChapters: weak(chapters), weakKnowledgePoints: weak(knowledge) }
  s.write('exam_sessions', { status: 'submitted', earnedScore, config: { ...e.config, report } }, e.id)
}
function submit(s: Store, e: Exam, assessOnPaper: boolean) {
  ensure(e.status === 'in_progress', '已经交卷', 409)
  const elapsed = Math.max(0, Math.floor((Date.now() - Date.parse(e.startedAt)) / 1000))
  const durationSeconds =
    e.mode === 'exam' && e.config.durationMinutes
      ? Math.min(elapsed, e.config.durationMinutes * 60)
      : elapsed
  s.write('exam_sessions', { submittedAt: now(), durationSeconds }, e.id)
  if (e.mode === 'recite') {
    s.write('exam_sessions', { status: 'submitted' }, e.id)
    return
  }
  const records = attempts(s, e.id)
  if (e.mode === 'exam') {
    const byId = new Map(records.map((a) => [a.questionId, a]))
    for (const q of e.config.questions.flatMap(leaves)) {
      const answer = byId.get(q.id)?.userAnswer ?? null
      const grade =
        !(assessOnPaper && q.type === 'subjective') &&
        (answer === null || (typeof answer === 'string' && !answer.trim()))
          ? { result: 'wrong' as const, earnedScore: 0, maxScore: q.defaultScore }
          : gradeQuestion(q, answer, e.config)
      record(s, e, q, answer, grade)
    }
  } else {
    s.write('exam_sessions', { totalScore: records.reduce((sum, a) => sum + a.maxScore, 0) }, e.id)
  }
  settle(s, e)
}
export function sessions(app: Hono, s: Store) {
  app.get('/api/sessions', (c) => {
    const { mode, subjectId } = c.req.query()
    return c.json(
      s
        .all<Exam>('SELECT * FROM exam_sessions ORDER BY started_at DESC')
        .filter((e) => (!mode || mode === e.mode) && (!subjectId || subjectId === e.subjectId))
        .map(({ config: { questions, knowledgePoints, ...config }, ...e }) => ({
          ...e,
          config,
          questionIds: questions.map((q) => q.id),
          knowledgeIds: knowledgePoints?.map((k) => k.id),
        })),
    )
  })
  app.get('/api/sessions/:id', (c) => c.json(view(s, c.req.param('id'))))
  app.post('/api/sessions', async (c) => {
    const input = sessionInput.parse(await c.req.json())
    return c.json(
      view(
        s,
        s.transaction(() => create(s, input)),
      ),
      201,
    )
  })
  app.post('/api/sessions/:id/answer', async (c) => {
    const body = answerInput.parse(await c.req.json())
    const e = s.get<Exam>('exam_sessions', c.req.param('id'))
    ensure(e.status === 'in_progress' && e.mode !== 'recite', '当前状态不能作答', 409)
    if (e.mode === 'exam' && e.config.durationMinutes)
      ensure(
        Date.now() - Date.parse(e.startedAt) < e.config.durationMinutes * 60000,
        '考试时间已到，请交卷',
        409,
      )
    const flagOnly = body.flagged !== undefined && Object.keys(body).length === 2
    const q =
      e.config.questions.flatMap(leaves).find((q) => q.id === body.questionId) ??
      (flagOnly ? e.config.questions.find((q) => q.id === body.questionId) : undefined)
    ensure(q, '请提交本会话内的独立题或子题')
    const correcting = body.override !== undefined || body.corrections !== undefined
    ensure(!correcting || (q.type === 'fill' && e.mode !== 'exam'), '仅练习填空题允许纠偏')
    const old = attempts(s, e.id).find((a) => a.questionId === q.id)
    ensure(!correcting || old, '请先作答再纠偏')
    const answer =
      body.answer !== undefined
        ? body.answer
        : body.userAnswer !== undefined
          ? body.userAnswer
          : correcting
            ? old?.userAnswer
            : undefined
    ensure(answer !== undefined || body.flagged !== undefined, '缺少答案')
    s.transaction(() => {
      if (body.flagged !== undefined) {
        const flags = new Set(e.config.flaggedQuestionIds)
        if (body.flagged) flags.add(q.id)
        else flags.delete(q.id)
        s.write('exam_sessions', { config: { ...e.config, flaggedQuestionIds: [...flags] } }, e.id)
      }
      if (answer === undefined) return
      const grade: Grade =
        e.mode === 'exam'
          ? { result: 'pending', earnedScore: 0, maxScore: q.defaultScore }
          : gradeQuestion(q, answer, { ...body, multipleChoiceScoring: e.config.multipleChoiceScoring })
      record(s, e, q, answer, grade)
    })
    return c.json(view(s, e.id))
  })
  app.post('/api/sessions/:id/submit', async (c) => {
    const { assessOnPaper } = z
      .object({ assessOnPaper: z.boolean().default(false) })
      .parse(JSON.parse((await c.req.text()) || '{}'))
    const e = s.get<Exam>('exam_sessions', c.req.param('id'))
    s.transaction(() => submit(s, e, assessOnPaper))
    return c.json(view(s, e.id))
  })
  app.post('/api/sessions/:id/grade-subjective', async (c) => {
    const body = subjectiveInput.parse(await c.req.json())
    const e = s.get<Exam>('exam_sessions', c.req.param('id'))
    ensure(
      e.status === 'grading' || (e.status === 'in_progress' && e.mode !== 'exam' && e.mode !== 'recite'),
      '当前状态不能自评',
      409,
    )
    const q = e.config.questions.flatMap(leaves).find((v) => v.id === body.questionId)
    const old = attempts(s, e.id).find((a) => a.questionId === body.questionId)
    ensure(q?.type === 'subjective' && old, '请先提交主观题答案')
    ensure(
      !body.checkedPoints || body.checkedPoints.every((id) => q.scoringPoints.some((p) => p.id === id)),
      '踩分点不存在',
    )
    const grade = gradeQuestion(q, old.userAnswer, body)
    ensure(grade.result !== 'pending', '请提供踩分点、自评等级或分值')
    s.transaction(() => {
      record(s, e, q, old.userAnswer, grade, body)
      if (e.status === 'grading') settle(s, e)
    })
    return c.json(view(s, e.id))
  })
}
