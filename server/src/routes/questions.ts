import type { Hono } from 'hono'
import { z } from 'zod'
import type { Store } from '../db/connection.js'
import { bank, question, saveQuestion } from '../db/catalog.js'
export function questions(app: Hono, s: Store) {
  app.get('/api/questions', (c) => {
    const {
      subjectId,
      chapterId,
      type,
      knowledgeId,
      difficulty,
      search,
      tag,
      isFavorite,
      inWrongBook,
      source,
    } = c.req.query()
    return c.json(
      bank(s, subjectId).filter((q) =>
        [q, ...q.subQuestions].some(
          (v) =>
            (!chapterId || v.chapterId === chapterId) &&
            (!type || v.type === type) &&
            (!difficulty || v.difficulty === Number(difficulty)) &&
            (!knowledgeId || v.knowledgeIds.includes(knowledgeId)) &&
            (!tag || v.tags.includes(tag)) &&
            (!source || v.source === source) &&
            (!search || v.content.includes(search)) &&
            (!isFavorite || String(v.isFavorite) === isFavorite) &&
            (!inWrongBook || String(v.inWrongBook) === inWrongBook),
        ),
      ),
    )
  })
  app.get('/api/questions/:id', (c) => c.json(question(s, c.req.param('id'))))
  app.post('/api/questions', async (c) => {
    const body = await c.req.json(),
      { subjectId } = z.object({ subjectId: z.string() }).parse(body)
    return c.json(
      s.transaction(() => saveQuestion(s, subjectId, body)),
      201,
    )
  })
  app.patch('/api/questions/:id', async (c) => {
    const body = await c.req.json(),
      q = question(s, c.req.param('id'))
    return c.json(s.transaction(() => saveQuestion(s, q.subjectId, { ...q, ...body }, q.id)))
  })
  app.delete('/api/questions/:id', (c) => {
    const q = question(s, c.req.param('id'))
    if (q.parentId) {
      const parent = question(s, q.parentId)
      s.transaction(() =>
        saveQuestion(
          s,
          q.subjectId,
          { ...parent, subQuestions: parent.subQuestions.filter((v) => v.id !== q.id) },
          parent.id,
        ),
      )
    } else s.remove('questions', q.id)
    return c.json({ ok: true })
  })
  for (const [action, flag] of [
    ['favorite', 'isFavorite'],
    ['wrong-book', 'inWrongBook'],
  ] as const) {
    app.post('/api/questions/:id/' + action, async (c) => {
      const data = z.record(z.string(), z.boolean()).parse(JSON.parse((await c.req.text()) || '{}'))
      const q = question(s, c.req.param('id')!)
      const value = data[flag] ?? !q[flag]
      s.transaction(() => {
        s.save(
          'questions',
          { [flag]: value, ...(flag === 'inWrongBook' && { consecutiveCorrect: 0 }) },
          q.id,
        )
        if (flag === 'inWrongBook' && !value && q.type === 'composite') {
          for (const child of q.subQuestions)
            if (child.inWrongBook)
              s.save('questions', { inWrongBook: false, consecutiveCorrect: 0 }, child.id)
        }
      })
      return c.json(question(s, q.id))
    })
  }
}
