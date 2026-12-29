import { existsSync } from 'node:fs'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { serveStatic } from '@hono/node-server/serve-static'
import { ZodError } from 'zod'
import { Store } from './db/connection.js'
import { seed } from './db/seed.js'
import { auth } from './middleware/auth.js'
import { subjects } from './routes/subjects.js'
import { chapters } from './routes/chapters.js'
import { knowledgeRoutes } from './routes/knowledge.js'
import { questions } from './routes/questions.js'
import { papers } from './routes/papers.js'
import { sessions } from './routes/sessions.js'
import { review } from './routes/review.js'
import { imports } from './routes/imports.js'
import { uploads, MB } from './routes/uploads.js'
import { backup } from './routes/backup.js'
import { settings } from './routes/settings.js'
export function createApp(
  options: { dataDir?: string; password?: string; disableSeed?: boolean; port?: number } = {},
) {
  const app = new Hono(),
    s = new Store(options.dataDir)
  if (!(options.disableSeed ?? process.env.DISABLE_SEED === '1')) seed(s)
  app.onError((e, c) => {
    if (e instanceof HTTPException) return c.json({ error: e.message }, e.status)
    if (e instanceof ZodError) return c.json({ error: '参数校验失败', issues: e.issues }, 400)
    if (e instanceof SyntaxError) return c.json({ error: 'JSON 格式错误' }, 400)
    console.error(e)
    return c.json({ error: '服务器内部错误' }, 500)
  })
  app.use(
    '/api/*',
    cors({
      origin: (origin) => origin || '*',
      credentials: true,
      allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type'],
    }),
  )
  app.use(
    '/uploads/*',
    cors({
      origin: (origin) => origin || '*',
      credentials: true,
      allowMethods: ['GET', 'OPTIONS'],
    }),
  )
  app.use('/api/*', (c, next) =>
    bodyLimit({
      maxSize: (c.req.path === '/api/backup/restore' ? 257 : 33) * MB,
      onError: (c) => c.json({ error: '请求过大' }, 413),
    })(c, next),
  )
  auth(app, options.password ?? process.env.APP_PASSWORD ?? '')
  for (const register of [
    subjects,
    chapters,
    knowledgeRoutes,
    questions,
    papers,
    sessions,
    review,
    imports,
    uploads,
    backup,
  ])
    register(app, s)
  settings(app, s, options.port ?? Number(process.env.PORT || 3000))
  for (const path of ['/api/*', '/uploads/*']) app.all(path, (c) => c.json({ error: '资源不存在' }, 404))
  if (existsSync('client/dist/index.html')) {
    app.get('*', serveStatic({ root: './client/dist' }))
    app.get('*', serveStatic({ path: './client/dist/index.html' }))
  }
  return Object.assign(app, { store: s, close: () => s.close() })
}
