import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Context, Hono } from 'hono'
import { getSignedCookie, setSignedCookie, deleteCookie } from 'hono/cookie'
import { z } from 'zod'
const digest = (v: string) => createHash('sha256').update(v).digest()
export function auth(app: Hono, password: string) {
  const secret = randomBytes(32).toString('hex'),
    name = 'yanti_session',
    ttl = 7 * 86400
  async function authorized(c: Context) {
    if (!password) return true
    const expiry = await getSignedCookie(c, secret, name)
    return !!expiry && Number(expiry) > Date.now()
  }
  app.get('/api/health', (c) => c.json({ ok: true, passwordRequired: !!password }))
  app.get('/api/auth/status', async (c) =>
    c.json({ passwordRequired: !!password, authenticated: await authorized(c) }),
  )
  app.post('/api/auth/login', async (c) => {
    if (password) {
      const input = z.object({ password: z.string() }).parse(await c.req.json())
      if (!timingSafeEqual(digest(input.password), digest(password)))
        return c.json({ error: '口令错误' }, 401)
      await setSignedCookie(c, name, String(Date.now() + ttl * 1000), secret, {
        path: '/',
        sameSite: 'Strict',
        httpOnly: true,
        maxAge: ttl,
        secure: c.req.url.startsWith('https:'),
      })
    }
    return c.json({ authenticated: true })
  })
  app.post('/api/auth/logout', (c) => {
    deleteCookie(c, name, { path: '/' })
    return c.json({ authenticated: !password })
  })
  app.use('/api/*', async (c, next) => {
    if (!c.req.path.startsWith('/api/auth/') && !(await authorized(c)))
      return c.json({ error: '请先登录' }, 401)
    await next()
  })
}
