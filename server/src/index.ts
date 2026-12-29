import { serve } from '@hono/node-server'
import { createApp } from './app.js'
const port = Number(process.env.PORT || 3000)
const app = createApp({ port })
const server = serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, () =>
  console.log('硯题 http://localhost:' + port),
)
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => app.close()))
