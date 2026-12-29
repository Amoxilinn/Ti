import type { Hono } from 'hono'
import { subjectInput, type Subject } from '@yanti/shared'
import type { Store } from '../db/connection.js'
export function subjects(app: Hono, s: Store) {
  const path = '/api/subjects'
  app.get(path, (c) => c.json(s.all<Subject>('SELECT * FROM subjects ORDER BY sort_order,created_at')))
  app.get(path + '/:id', (c) => c.json(s.get<Subject>('subjects', c.req.param('id')!)))
  app.post(path, async (c) =>
    c.json(s.get<Subject>('subjects', s.save('subjects', subjectInput.parse(await c.req.json()))), 201),
  )
  app.patch(path + '/:id', async (c) => {
    const body = await c.req.json(),
      id = c.req.param('id')!
    s.save('subjects', subjectInput.parse({ ...s.get<Subject>('subjects', id), ...body }), id)
    return c.json(s.get<Subject>('subjects', id))
  })
  app.delete(path + '/:id', (c) => {
    s.remove('subjects', c.req.param('id')!)
    return c.json({ ok: true })
  })
}
