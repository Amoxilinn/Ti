import type { Hono } from 'hono'
import { z } from 'zod'
import { chapterInput, type Chapter } from '@yanti/shared'
import { Store, ensure } from '../db/connection.js'
export function chapters(app: Hono, s: Store) {
  const path = '/api/subjects/:subjectId/chapters'
  function list(id: string) {
    s.get('subjects', id)
    return s.all<Chapter>('SELECT * FROM chapters WHERE subject_id=? ORDER BY sort_order,created_at', id)
  }
  app.get(path, (c) => c.json(list(c.req.param('subjectId'))))
  app.post(path, async (c) => {
    const data = chapterInput.parse(await c.req.json()),
      subjectId = c.req.param('subjectId')
    s.get('subjects', subjectId)
    return c.json(s.get<Chapter>('chapters', s.save('chapters', { ...data, subjectId })), 201)
  })
  app.put('/api/subjects/:subjectId/chapters/reorder', async (c) => {
    const { chapterIds } = z.object({ chapterIds: z.array(z.string()) }).parse(await c.req.json())
    const id = c.req.param('subjectId'),
      before = list(id)
    ensure(
      before.length === chapterIds.length && before.every((r) => chapterIds.includes(r.id)),
      '请提供全部章节 ID 且不要重复',
    )
    s.transaction(() => chapterIds.forEach((key, sortOrder) => s.save('chapters', { sortOrder }, key)))
    return c.json(list(id))
  })
  app.get('/api/chapters/:id', (c) => c.json(s.get<Chapter>('chapters', c.req.param('id'))))
  app.patch('/api/chapters/:id', async (c) => {
    const body = await c.req.json(),
      id = c.req.param('id')
    s.save('chapters', chapterInput.parse({ ...s.get<Chapter>('chapters', id), ...body }), id)
    return c.json(s.get<Chapter>('chapters', id))
  })
  app.delete('/api/chapters/:id', (c) => {
    s.remove('chapters', c.req.param('id'))
    return c.json({ ok: true })
  })
}
