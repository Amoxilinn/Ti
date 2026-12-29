import { networkInterfaces } from 'node:os'
import type { Hono } from 'hono'
import { z } from 'zod'
import { settingsSchema } from '@yanti/shared'
import type { Store } from '../db/connection.js'
export function settings(app: Hono, s: Store, port: number) {
  app.get('/api/settings', (c) => c.json(s.settings()))
  app.patch('/api/settings', async (c) => {
    const body = z
      .object({ wrongBookAutoRemoveStreak: z.int().min(1).max(5).optional() })
      .passthrough()
      .parse(await c.req.json())
    const next = settingsSchema.parse({ ...s.settings(), ...body })
    s.transaction(() => {
      for (const [k, v] of Object.entries(next))
        s.run('UPDATE app_settings SET value_json=? WHERE key=?', JSON.stringify(v), k)
    })
    return c.json(next)
  })
  app.get('/api/system/network-info', (c) => {
    const urls = Object.values(networkInterfaces()).flatMap((group) =>
      (group ?? [])
        .filter((i) => i.family === 'IPv4' && !i.internal)
        .map((i) => 'http://' + i.address + ':' + port),
    )
    return c.json({ port, urls, localhost: 'http://localhost:' + port })
  })
}
