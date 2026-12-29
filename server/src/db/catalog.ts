import {
  contentHash,
  questionInput,
  knowledgeInput,
  paperInput,
  type Question,
  type KnowledgePoint,
  type Paper,
  type SubQuestion,
} from '@yanti/shared'
import { ensure, Store } from './connection.js'
export function belongs(
  s: Store,
  table: 'chapters' | 'knowledge_points' | 'questions' | 'papers',
  id: string,
  subjectId: string,
) {
  ensure(s.get<{ subjectId: string }>(table, id).subjectId === subjectId, '关联记录不属于此科目')
}
export function knowledge(s: Store, id: string): KnowledgePoint {
  return {
    ...s.get<KnowledgePoint>('knowledge_points', id),
    questionIds: s
      .all<{ questionId: string }>('SELECT question_id FROM question_knowledge WHERE knowledge_id=?', id)
      .map((r) => r.questionId),
  }
}
export function saveKnowledge(s: Store, subjectId: string, input: unknown, id?: string) {
  s.get('subjects', subjectId)
  const { questionIds, ...k } = knowledgeInput.parse(input)
  if (k.chapterId) belongs(s, 'chapters', k.chapterId, subjectId)
  const key = s.save('knowledge_points', { ...k, subjectId }, id)
  s.run('DELETE FROM question_knowledge WHERE knowledge_id=?', key)
  for (const q of new Set(questionIds)) {
    belongs(s, 'questions', q, subjectId)
    s.write('question_knowledge', { questionId: q, knowledgeId: key })
  }
  return knowledge(s, key)
}
// List queries load all relations in two statements, independent of the number of items.
export function bank(s: Store, subjectId?: string) {
  const rows = s.all<Question>(
    'SELECT * FROM questions WHERE ? IS NULL OR subject_id=? ORDER BY created_at,sub_order',
    subjectId ?? null,
    subjectId ?? null,
  )
  const edges = s.all<{ questionId: string; knowledgeId: string }>(
    'SELECT qk.* FROM question_knowledge qk JOIN questions q ON q.id=qk.question_id WHERE ? IS NULL OR q.subject_id=?',
    subjectId ?? null,
    subjectId ?? null,
  )
  const parents = new Map<string, Question>()
  const children: SubQuestion[] = []
  const links = new Map<string, string[]>()
  for (const edge of edges) {
    if (!links.has(edge.questionId)) links.set(edge.questionId, [])
    links.get(edge.questionId)!.push(edge.knowledgeId)
  }
  for (const row of rows) {
    row.knowledgeIds = links.get(row.id) ?? []
    if (!row.parentId) {
      row.subQuestions = []
      parents.set(row.id, row)
    } else {
      ensure(row.type !== 'composite', '材料子题类型无效')
      children.push({ ...row, type: row.type })
    }
  }
  for (const child of children) parents.get(child.parentId!)?.subQuestions.push(child)
  for (const parent of parents.values()) parent.subQuestions.sort((a, b) => a.subOrder - b.subOrder)
  return [...parents.values()]
}
export function knowledgeList(s: Store, subjectId?: string) {
  const rows = s.all<KnowledgePoint>(
    `SELECT k.*,COALESCE(json_group_array(e.question_id) FILTER (WHERE e.question_id IS NOT NULL),'[]') AS question_ids_json
 FROM knowledge_points k LEFT JOIN question_knowledge e ON e.knowledge_id=k.id
 WHERE ? IS NULL OR k.subject_id=? GROUP BY k.id ORDER BY k.created_at,k.rowid`,
    subjectId ?? null,
    subjectId ?? null,
  )
  return rows
}
function links(s: Store, id: string) {
  return s
    .all<{ knowledgeId: string }>('SELECT knowledge_id FROM question_knowledge WHERE question_id=?', id)
    .map((k) => k.knowledgeId)
}
export function question(s: Store, id: string): Question {
  const row = s.get<Question>('questions', id)
  const subQuestions =
    row.type === 'composite'
      ? s
          .all<SubQuestion>('SELECT * FROM questions WHERE parent_id=? ORDER BY sub_order', id)
          .map((q) => ({ ...q, knowledgeIds: links(s, q.id) }))
      : []
  return { ...row, knowledgeIds: links(s, id), subQuestions }
}
export function saveQuestion(s: Store, subjectId: string, input: unknown, id?: string) {
  s.get('subjects', subjectId)
  const root = questionInput.parse(input)
  const existing = id ? question(s, id) : undefined
  ensure(!existing?.parentId, '请通过父题编辑子题')
  if (root.subQuestions.length)
    root.defaultScore = root.subQuestions.reduce((sum, q) => sum + q.defaultScore, 0)
  function put(q: typeof root, key?: string, parentId: string | null = null, subOrder = 0) {
    const { id: _id, subQuestions: _children, knowledgeIds, ...rest } = q
    if (q.chapterId) belongs(s, 'chapters', q.chapterId, subjectId)
    const scoringPoints = q.scoringPoints.map((p, i) => ({ ...p, id: p.id ?? String(i + 1) }))
    const saved = s.save(
      'questions',
      { ...rest, scoringPoints, subjectId, parentId, subOrder, contentHash: contentHash(q) },
      key,
    )
    s.run('DELETE FROM question_knowledge WHERE question_id=?', saved)
    for (const knowledgeId of new Set(knowledgeIds)) {
      belongs(s, 'knowledge_points', knowledgeId, subjectId)
      s.write('question_knowledge', { questionId: saved, knowledgeId })
    }
    return saved
  }
  const key = put(root, id)
  const old = new Set(existing?.subQuestions.map((q) => q.id))
  root.subQuestions.forEach((v, i) => {
    if (v.id) ensure(old.delete(v.id), '子题 ID 不属于此材料题或已重复')
    put(
      {
        ...v,
        subQuestions: [],
        chapterId: v.chapterId ?? root.chapterId,
        source: v.source || root.source,
      },
      v.id,
      key,
      i + 1,
    )
  })
  for (const unused of old) s.remove('questions', unused)
  return question(s, key)
}
export function paper(s: Store, id: string): Paper {
  return {
    ...s.get<Paper>('papers', id),
    questions: s.all<Paper['questions'][number]>(
      'SELECT * FROM paper_questions WHERE paper_id=? ORDER BY sort_order',
      id,
    ),
  }
}
export function savePaper(s: Store, subjectId: string, input: unknown, id?: string) {
  s.get('subjects', subjectId)
  const { questions, ...meta } = paperInput.parse(input)
  ensure(new Set(questions.map((q) => q.questionId)).size === questions.length, '试卷题目不能重复')
  const items = questions.map(({ questionId, score }, sortOrder) => {
    const q = question(s, questionId)
    ensure(!q.parentId && q.subjectId === subjectId, '试卷只能包含同一科目的顶层题目')
    return { id: crypto.randomUUID(), questionId, score: score ?? q.defaultScore, sortOrder }
  })
  if (id) s.run('DELETE FROM paper_questions WHERE paper_id=?', id)
  const key = s.save(
    'papers',
    { ...meta, subjectId, totalScore: items.reduce((s, q) => s + q.score, 0) },
    id,
  )
  for (const item of items) s.write('paper_questions', { ...item, paperId: key })
  return paper(s, key)
}
