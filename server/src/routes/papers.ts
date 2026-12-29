import type { Hono } from 'hono'
import { z } from 'zod'
import type { Store } from '../db/connection.js'
import { paper, savePaper } from '../db/catalog.js'
export function papers(app: Hono, s: Store) {
  app.get('/api/papers', (c) => {
    const subjectId = c.req.query('subjectId') ?? null
    return c.json(
      s
        .all<{ id: string }>(
          'SELECT id FROM papers WHERE ? IS NULL OR subject_id=? ORDER BY created_at DESC',
          subjectId,
          subjectId,
        )
        .map((r) => paper(s, r.id)),
    )
  })
  app.get('/api/papers/:id', (c) => c.json(paper(s, c.req.param('id'))))
  app.post('/api/papers', async (c) => {
    const body = await c.req.json(),
      { subjectId } = z.object({ subjectId: z.string() }).parse(body)
    return c.json(
      s.transaction(() => savePaper(s, subjectId, body)),
      201,
    )
  })
  app.patch('/api/papers/:id', async (c) => {
    const body = await c.req.json(),
      p = paper(s, c.req.param('id'))
    return c.json(s.transaction(() => savePaper(s, p.subjectId, { ...p, ...body }, p.id)))
  })
  app.delete('/api/papers/:id', (c) => {
    s.remove('papers', c.req.param('id'))
    return c.json({ ok: true })
  })
}
