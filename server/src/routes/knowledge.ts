import type { Hono } from 'hono'
import { z } from 'zod'
import { ratingSchema, scheduleReview, type Subject } from '@yanti/shared'
import type { Store } from '../db/connection.js'
import { knowledge, knowledgeList, saveKnowledge } from '../db/catalog.js'
export function knowledgeRoutes(app: Hono, s: Store) {
  app.get('/api/knowledge', (c) => {
    const { subjectId, chapterId, mastery, search, tag } = c.req.query()
    return c.json(
      knowledgeList(s, subjectId).filter(
        (k) =>
          (!subjectId || k.subjectId === subjectId) &&
          (!chapterId || k.chapterId === chapterId) &&
          (!mastery || k.mastery === mastery) &&
          (!tag || k.tags.includes(tag)) &&
          (!search || (k.title + k.content).includes(search)),
      ),
    )
  })
  app.get('/api/knowledge/:id', (c) => c.json(knowledge(s, c.req.param('id'))))
  app.post('/api/knowledge', async (c) => {
    const body = await c.req.json(),
      { subjectId } = z.object({ subjectId: z.string() }).parse(body)
    return c.json(
      s.transaction(() => saveKnowledge(s, subjectId, body)),
      201,
    )
  })
  app.patch('/api/knowledge/:id', async (c) => {
    const body = await c.req.json(),
      k = knowledge(s, c.req.param('id'))
    return c.json(s.transaction(() => saveKnowledge(s, k.subjectId, { ...k, ...body }, k.id)))
  })
  app.delete('/api/knowledge/:id', (c) => {
    s.remove('knowledge_points', c.req.param('id'))
    return c.json({ ok: true })
  })
  app.post('/api/knowledge/:id/review', async (c) => {
    const { rating } = z.object({ rating: ratingSchema }).parse(await c.req.json())
    const k = knowledge(s, c.req.param('id')),
      { examDate } = s.get<Subject>('subjects', k.subjectId)
    s.save('knowledge_points', scheduleReview({ ...k, rating, examDate }), k.id)
    return c.json(knowledge(s, k.id))
  })
}
