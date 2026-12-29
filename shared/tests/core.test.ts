import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import {
  gradeQuestion,
  aggregateGrades,
  scheduleReview,
  parseJson,
  parseMarkdown,
  previewSchema,
  examPrompt,
  rewriteImages,
} from '../src/index.js'
const spec = readFileSync('docs/IMPORT_SPEC.md', 'utf8')
const [json, notes, exam] = [...spec.matchAll(/\x60{3}(?:json|markdown)\n([\s\S]*?)\n\x60{3}/g)].map(
  (m) => m[1]!,
)
describe('判分', () => {
  it('单选严格比较，判断不接受字符串', () => {
    expect(gradeQuestion({ type: 'single', answer: 'A' }, 'a').result).toBe('wrong')
    expect(gradeQuestion({ type: 'judge', answer: false }, false).result).toBe('correct')
    expect(gradeQuestion({ type: 'judge', answer: false }, 'false').earnedScore).toBe(0)
  })
  it.each([
    [['A'], 1.5],
    [['B', 'A'], 3],
    [['A', 'C'], 0],
    [[], 0],
    [['A', 'A'], 1.5],
  ] as const)('多选 %j', (a, score) => {
    const q = { type: 'multiple' as const, answer: ['A', 'B'], defaultScore: 3 }
    expect(gradeQuestion(q, a).earnedScore).toBe(score)
    expect(gradeQuestion(q, a, { multipleChoiceScoring: 'strict' }).earnedScore).toBe(
      score === 3 ? 3 : 0,
    )
  })
  it('填空忽略大小写与两端空格，支持逐空或整题纠偏', () => {
    const q = { type: 'fill' as const, answer: [['YES', '是'], '1/2'] }
    expect(gradeQuestion(q, [' yes ', '0.5']).earnedScore).toBe(1)
    expect(gradeQuestion(q, ['是', '0.5'], { corrections: [null, true] }).earnedScore).toBe(2)
    expect(gradeQuestion(q, ['是', '1/2'], { override: false }).earnedScore).toBe(0)
  })
  it('主观题去重、封顶、自评与材料题等待状态', () => {
    const q = {
      type: 'subjective' as const,
      answer: '答',
      defaultScore: 5,
      scoringPoints: [
        { id: 'a', text: '甲', score: 3 },
        { id: 'b', text: '乙', score: 3 },
      ],
    }
    const g = gradeQuestion(q, '', { checkedPoints: ['a', 'a'] })
    expect(g.earnedScore).toBe(3)
    expect(gradeQuestion(q, '', { checkedPoints: ['a', 'b'] }).earnedScore).toBe(5)
    expect(gradeQuestion(q, '', { selfRating: 'partial' }).earnedScore).toBe(2.5)
    expect(gradeQuestion(q, '', { score: 8 }).earnedScore).toBe(5)
    expect(aggregateGrades([g, gradeQuestion(q, '')]).result).toBe('pending')
    expect(gradeQuestion({ type: 'composite', answer: null }, [g, g])).toEqual({
      result: 'partial',
      maxScore: 10,
      earnedScore: 6,
    })
  })
})
describe('排程', () => {
  const now = new Date(2026, 11, 1, 12)
  it('连续掌握，模糊后重学，不会六小时后再见', () => {
    let state = { reviewCount: 0, intervalDays: 0 }
    for (const interval of [2, 4, 7, 12, 12]) {
      state = scheduleReview({ ...state, rating: 'mastered', now })
      expect(state.intervalDays).toBe(interval)
    }
    expect(scheduleReview({ ...state, rating: 'fuzzy', now }).intervalDays).toBe(1)
    expect(scheduleReview({ ...state, rating: 'unknown', now })).toMatchObject({
      reviewCount: 0,
      intervalDays: 0.25,
      nextReviewAt: new Date(+now + 21600000).toISOString(),
    })
  })
  it.each([
    ['2026-12-02', 7],
    ['2026-12-03', 1],
    ['2026-12-08', 4],
    ['2026-12-09', 7],
  ])('考前收束 %s', (examDate, interval) => {
    expect(
      scheduleReview({ reviewCount: 2, intervalDays: 4, now, rating: 'mastered', examDate })
        .intervalDays,
    ).toBe(interval)
  })
})
describe('规范原例与容错', () => {
  it.each([
    ['json', json!],
    ['md', exam!],
  ])('全六题型 %s', (format, doc) => {
    const p = format === 'json' ? parseJson(doc) : parseMarkdown(doc)
    expect(p.errors).toEqual([])
    expect(previewSchema.safeParse(p).success).toBe(true)
    expect(p.questions.map((q) => q.type)).toEqual([
      'single',
      'multiple',
      'judge',
      'fill',
      'subjective',
      'composite',
    ])
    expect(p.questions[2]?.answer).toBe(false)
    expect(p.questions[4]?.scoringPoints).toHaveLength(3)
    expect(p.questions[5]?.defaultScore).toBe(12)
    expect(p.questions[5]?.subQuestions.map((q) => q.type)).toEqual(['single', 'subjective'])
    expect(p.paper).toMatchObject({ title: '2026 期末模拟卷 A', durationMinutes: 120 })
  })
  it('知识点、代码围栏、图片、挖空', () => {
    const p = parseMarkdown(notes! + '\n~~~txt\n## code\n~~~\n![图](images/a.png)', {
      'images/a.png': '/uploads/b.png',
    })
    expect(p.errors).toEqual([])
    expect(p.knowledgePoints).toHaveLength(2)
    expect(p.knowledgePoints[0]).toMatchObject({ importance: 3, tags: ['高频考点', '传输层'] })
    expect(p.knowledgePoints[1]?.content).toContain('{{无连接}}')
    expect(p.knowledgePoints[1]?.content).toContain('/uploads/b.png')
    expect(
      parseJson(json!, { 'images/tcp.png': '/uploads/t.png' }).knowledgePoints[0]?.content,
    ).toContain('/uploads/t.png')
    expect(rewriteImages('https://host/images/tcp.png', { 'images/tcp.png': 'xxx' })).toContain(
      'https://host/',
    )
  })
  it('全角、综合题别名与 paper', () => {
    const p = parseMarkdown(
      exam!.replace('材料题', '综合题').replaceAll('(4分)', '（4分）').replace('paperTitle', 'paper'),
    )
    expect(p.questions[4]?.scoringPoints[0]?.score).toBe(4)
    expect(p.questions[5]?.subQuestions[0]?.defaultScore).toBe(4)
    expect(p.paper?.title).toBe('2026 期末模拟卷 A')
  })
  it('保留合法题，错误定位到答案，提示重复', () => {
    const p = parseMarkdown(
      '### [判断]\n甲\n> 答案: 是的吧\n### [判断]\n乙\n> 答案: 对\n### [判断]\n乙\n> 答案: 错',
    )
    expect(p.errors[0]).toMatchObject({ line: 3, field: 'questions.0.answer' })
    expect(p.questions).toHaveLength(2)
    expect(p.questions[1]?.duplicate).toBe(true)
    const bad = parseJson(
      '{"questions":[\n{"type":"judge","content":"a",\n"answer":"错"},\n{"type":"fill","content":"b","answer":["c"]}]}',
    )
    expect(bad.errors[0]).toMatchObject({ line: 3, field: 'questions.0.answer' })
    expect(bad.questions).toHaveLength(1)
    expect(parseJson('{bad').errors.length).toBeGreaterThan(0)
  })
  it('提示词内示例为合法 JSON', () => {
    const p = parseJson(
      examPrompt.split('\n').find((l) => l.startsWith('{"version"')) +
        '\n' +
        examPrompt
          .split('\n')
          .filter((l) => l.startsWith('{"type"'))
          .join('\n'),
    )
    expect(p.errors).toEqual([])
    expect(p.questions).toHaveLength(6)
  })
})

it('卷面折算后全勾选不会因浮点误差被记为部分得分', () => {
  const result = gradeQuestion(
    {
      type: 'subjective',
      answer: '参考',
      defaultScore: 1,
      scoringPoints: Array.from({ length: 10 }, () => ({ text: '步骤', score: 0.1 })),
    },
    null,
    { checkedPoints: Array.from({ length: 10 }, (_, i) => String(i + 1)) },
  )
  expect(result).toMatchObject({ result: 'correct', earnedScore: 1 })
})
