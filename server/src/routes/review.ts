import type { Hono } from 'hono'
import { daysUntil, type Subject, type Question, type KnowledgePoint, type Session } from '@yanti/shared'
import { Store, now } from '../db/connection.js'
import { bank, knowledgeList } from '../db/catalog.js'
export const due = (q: Pick<Question, 'inWrongBook' | 'nextReviewAt'>, time = now()) =>
  q.inWrongBook || (!!q.nextReviewAt && q.nextReviewAt <= time)
export function dueKnowledge(items: KnowledgePoint[], time = now()) {
  return items
    .filter((k) => k.nextReviewAt && k.nextReviewAt <= time)
    .sort((a, b) => a.nextReviewAt!.localeCompare(b.nextReviewAt!) || b.importance - a.importance)
}
export function unlearnedKnowledge(items: KnowledgePoint[]) {
  return items
    .filter((k) => k.nextReviewAt === null && k.mastery === 'unlearned')
    .sort((a, b) => b.importance - a.importance)
}
export function review(app: Hono, s: Store) {
  app.get('/api/dashboard/summary', (c) => {
    const filter = c.req.query('subjectId'),
      time = now()
    const subjects = s
      .all<Subject>('SELECT * FROM subjects ORDER BY sort_order')
      .filter((v) => !filter || filter === v.id)
    const knowledgePoints = knowledgeList(s, filter)
    const questions = bank(s, filter)
    const stats = subjects.map((v) => {
      const items = knowledgePoints.filter((k) => k.subjectId === v.id)
      const mastered = items.filter((k) => k.mastery === 'mastered').length
      const counts = s.one<{ total: number; correct: number }>(
        `SELECT count(*) AS total,count(CASE WHEN a.result='correct' THEN 1 END) AS correct
 FROM attempts a JOIN questions q ON q.id=a.question_id JOIN exam_sessions e ON e.id=a.session_id
 WHERE e.status='submitted' AND q.subject_id=? AND a.result!='pending'`,
        v.id,
      )!
      return {
        ...v,
        daysUntilExam: v.examDate ? daysUntil(v.examDate) : null,
        knowledgeCount: items.length,
        masteredCount: mastered,
        masteryRate: items.length ? mastered / items.length : 0,
        questionCount: questions.filter((q) => q.subjectId === v.id).length,
        attemptCount: counts.total,
        correctCount: counts.correct,
        accuracy: counts.total ? counts.correct / counts.total : 0,
      }
    })
    const trend = s
      .all<Pick<Session, 'id' | 'title' | 'subjectId' | 'submittedAt' | 'totalScore' | 'earnedScore'>>(
        `SELECT id,title,subject_id,submitted_at,total_score,earned_score FROM exam_sessions
 WHERE mode='exam' AND status='submitted' AND (? IS NULL OR subject_id=?) ORDER BY submitted_at DESC LIMIT 10`,
        filter ?? null,
        filter ?? null,
      )
      .reverse()
    return c.json({
      subjects: stats,
      today: {
        unlearnedKnowledgePoints: unlearnedKnowledge(knowledgePoints),
        knowledgePoints: dueKnowledge(knowledgePoints, time),
        questions: questions.filter((q) => [q, ...q.subQuestions].some((v) => due(v, time))),
      },
      trend,
    })
  })
}
