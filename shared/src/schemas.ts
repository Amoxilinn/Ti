import { z } from 'zod'
z.config(z.locales.zhCN())
const text = z.string().trim().min(1)
const ids = z.array(text).default([])
const level = z.int().min(1).max(3).default(2)
const positive = z.number().positive()
const entity = { id: text, createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() }
const description = z.string().default('')
export const subjectInput = z.object({
  name: text,
  description,
  examDate: z.iso.date().nullish().default(null),
  sortOrder: z.int().default(0),
})
export const subjectSchema = subjectInput.extend(entity)
export const chapterInput = z.object({ title: text, description, sortOrder: z.int().default(0) })
export const chapterSchema = chapterInput.extend({ ...entity, subjectId: text })
export const ratingSchema = z.enum(['unknown', 'fuzzy', 'mastered'])
export const masterySchema = z.enum(['unlearned', 'fuzzy', 'mastered'])
const progress = {
  mastery: masterySchema,
  reviewCount: z.int().nonnegative(),
  intervalDays: z.number().nonnegative(),
  nextReviewAt: z.iso.datetime().nullable(),
  lastReviewedAt: z.iso.datetime().nullable(),
}
const contentFields = {
  chapterId: text.nullable().default(null),
  content: text,
  tags: ids,
  personalNote: description,
}
export const knowledgeInput = z.object({
  ...contentFields,
  title: text,
  importance: level,
  questionIds: ids,
})
export const knowledgeSchema = knowledgeInput.extend({ ...entity, ...progress, subjectId: text })
export const questionType = z.enum(['single', 'multiple', 'judge', 'fill', 'subjective', 'composite'])
export const pointSchema = z.object({ id: text.optional(), text, score: positive })
const answerSchema = z.union([
  text,
  z.boolean(),
  z.array(z.union([text, z.array(text).min(1)])).min(1),
  z.null(),
])
const item = z.object({
  ...contentFields,
  id: text.optional(),
  type: questionType,
  options: z.array(z.object({ key: text, content: text })).default([]),
  answer: answerSchema.default(null),
  scoringPoints: z.array(pointSchema).default([]),
  explanation: description,
  difficulty: level,
  defaultScore: positive.default(2),
  source: description,
  knowledgeIds: ids,
  isFavorite: z.boolean().default(false),
})
function validate(q: z.infer<typeof item>, ctx: z.RefinementCtx) {
  const fail = (key: string, message: string) => ctx.addIssue({ code: 'custom', path: [key], message })
  const a = q.answer
  if (q.type === 'single' || q.type === 'multiple') {
    const keys = new Set(q.options.map((o) => o.key))
    if (keys.size < 2 || keys.size !== q.options.length)
      fail('options', '至少需要两个选项，选项键不能重复')
    if (
      q.type === 'single'
        ? typeof a !== 'string' || !keys.has(a)
        : !Array.isArray(a) ||
          new Set(a).size !== a.length ||
          !a.every((k) => typeof k === 'string' && keys.has(k))
    )
      fail('answer', '答案须匹配选项键，单选用字符串，多选用无重复数组')
  } else if (q.type === 'judge' && typeof a !== 'boolean') fail('answer', '判断题答案须为布尔值')
  else if (q.type === 'fill' && !Array.isArray(a)) fail('answer', '填空题答案须为按空排列的数组')
  else if (q.type === 'subjective' && typeof a !== 'string') fail('answer', '请提供参考答案')
  else if (q.type === 'composite' && a !== null) fail('answer', '材料题答案应填写在各子题')
  if (q.scoringPoints.length && q.type !== 'subjective') fail('scoringPoints', '仅主观题允许设置踩分点')
  const names = q.scoringPoints.map((p, i) => p.id ?? String(i + 1))
  if (new Set(names).size !== names.length) fail('scoringPoints', '踩分点 ID 重复')
}
function validateRoot(q: z.infer<typeof item> & { subQuestions: unknown[] }, ctx: z.RefinementCtx) {
  validate(q, ctx)
  if ((q.type === 'composite') !== Boolean(q.subQuestions.length))
    ctx.addIssue({
      code: 'custom',
      path: ['subQuestions'],
      message: '材料题必须有子题，其他题型不得包含子题',
    })
}
const leaf = item
  .extend({
    type: questionType.exclude(['composite']),
    subQuestions: z.array(z.never()).max(0).optional(),
  })
  .superRefine(validate)
export const questionInput = item
  .extend({ subQuestions: z.array(leaf).default([]) })
  .superRefine(validateRoot)
const stats = {
  ...entity,
  ...progress,
  subjectId: text,
  parentId: text.nullable(),
  subOrder: z.int(),
  wrongCount: z.int(),
  consecutiveCorrect: z.int(),
  inWrongBook: z.boolean(),
  contentHash: text,
  scoringPoints: z.array(pointSchema.required()),
}
export const questionSchema = item
  .extend({
    ...stats,
    subQuestions: z.array(
      item.extend({ ...stats, type: questionType.exclude(['composite']) }).superRefine(validate),
    ),
  })
  .superRefine(validateRoot)
export const paperMeta = z.object({
  title: text,
  description,
  durationMinutes: z.int().positive().default(120),
  partialMultipleCredit: z.boolean().default(true),
})
export const paperInput = paperMeta.extend({
  questions: z.array(z.object({ questionId: text, score: positive.optional() })).default([]),
})
export const paperSchema = paperMeta.extend({
  ...entity,
  subjectId: text,
  totalScore: z.number(),
  questions: z.array(z.object({ id: text, questionId: text, score: positive, sortOrder: z.int() })),
})
export const settingsSchema = z.strictObject({
  multipleChoiceScoring: z.enum(['partial', 'strict']).default('partial'),
  wrongBookAutoRemoveStreak: z.int().positive().default(2),
  theme: z.enum(['light', 'dark', 'system']).default('light'),
})
export const sessionInput = z.object({
  mode: z.enum(['practice', 'exam', 'wrong', 'review', 'recite']),
  subjectId: text.nullish(),
  paperId: text.nullish(),
  title: text.optional(),
  questionIds: z.array(text).optional(),
  config: z
    .object({
      chapterId: text.optional(),
      type: questionType.optional(),
      difficulty: z.int().min(1).max(3).optional(),
      favorite: z.boolean().optional(),
      tag: text.optional(),
      knowledgeId: text.optional(),
      random: z.boolean().optional(),
      includeUnlearned: z.boolean().optional(),
      limit: z.int().positive().optional(),
      durationMinutes: z.int().positive().optional(),
      multipleChoiceScoring: z.enum(['partial', 'strict']).optional(),
    })
    .default({}),
})
export const sessionSchema = sessionInput.extend({
  id: text,
  title: text,
  status: z.enum(['in_progress', 'grading', 'submitted']),
  startedAt: z.iso.datetime(),
  submittedAt: z.iso.datetime().nullable(),
  durationSeconds: z.int(),
  totalScore: z.number(),
  earnedScore: z.number(),
  config: sessionInput.shape.config.unwrap().extend({ flaggedQuestionIds: ids }),
})
export const assessmentSchema = z.object({
  checkedPoints: z.array(text).optional(),
  score: z.number().nonnegative().optional(),
  selfRating: z.enum(['unknown', 'partial', 'mastered']).optional(),
})
export const responseSchema = z.union([z.string(), z.boolean(), z.array(z.string()), z.null()])
export const attemptSchema = z.object({
  id: text,
  sessionId: text.nullable(),
  questionId: text,
  userAnswer: responseSchema,
  result: z.enum(['correct', 'partial', 'wrong', 'pending']),
  selfRating: assessmentSchema.shape.selfRating.nullable(),
  checkedPoints: ids,
  earnedScore: z.number(),
  maxScore: positive,
  createdAt: z.iso.datetime(),
})
const importFields = { chapter: text.optional(), knowledgeTitles: ids, score: positive.optional() }
export const importKnowledge = knowledgeInput.extend({ chapter: text.optional() })
export const importChapter = chapterInput.extend({ order: z.int().optional() })
export const importQuestion = item
  .extend({ ...importFields, subQuestions: z.array(leaf.safeExtend(importFields)).default([]) })
  .superRefine(validateRoot)
export const issueSchema = z.object({ line: z.int().positive().optional(), field: text, message: text })
export const previewSchema = z.object({
  subject: subjectInput.optional(),
  chapters: z.array(importChapter),
  knowledgePoints: z.array(importKnowledge),
  paper: paperMeta.optional(),
  papers: z.array(paperMeta.extend({ questionHashes: z.array(text) })).optional(),
  docsCount: z.int().positive().optional(),
  imageCount: z.int().nonnegative().optional(),
  questions: z.array(
    importQuestion.safeExtend({
      contentHash: text,
      duplicate: z.boolean(),
      existingId: text.optional(),
    }),
  ),
  errors: z.array(issueSchema),
  warnings: z.array(issueSchema),
})

export const answerInput = z.object({
  questionId: text,
  answer: responseSchema.optional(),
  userAnswer: responseSchema.optional(),
  override: z.boolean().optional(),
  corrections: z.array(z.boolean().nullable()).optional(),
  flagged: z.boolean().optional(),
})
export const subjectiveInput = assessmentSchema
  .extend({ questionId: text })
  .refine(
    (v) => [v.checkedPoints, v.score, v.selfRating].filter((value) => value !== undefined).length === 1,
    '请选择一种自评方式',
  )
export const weaknessSchema = z.object({
  id: text,
  title: text,
  earnedScore: z.number(),
  maxScore: positive,
  lostScore: positive,
})
export const reportSchema = z.object({
  weakChapters: z.array(weaknessSchema),
  weakKnowledgePoints: z.array(weaknessSchema),
})
const visibleItem = item.extend({
  blankCount: z.int().positive().optional(),
  ...stats,
  answer: answerSchema.optional(),
  explanation: z.string().optional(),
  personalNote: z.string().optional(),
  scoringPoints: z.array(pointSchema.required()).optional(),
})
export const sessionDetailSchema = sessionSchema.extend({
  serverTime: z.iso.datetime().optional(),
  questions: z.array(visibleItem.extend({ subQuestions: z.array(visibleItem) })),
  knowledgePoints: z.array(knowledgeSchema).optional(),
  attempts: z.array(attemptSchema),
  grades: z
    .array(attemptSchema.pick({ questionId: true, result: true, maxScore: true, earnedScore: true }))
    .optional(),
  report: reportSchema.optional(),
})
