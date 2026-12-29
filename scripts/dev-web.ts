import { setTimeout as delay } from 'node:timers/promises'
import { createServer } from 'vite'

const url = 'http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health'
const deadline = Date.now() + 30000
while (true) {
  const response = await fetch(url, { signal: AbortSignal.timeout(1000) }).catch(() => undefined)
  if (response?.ok) break
  if (Date.now() > deadline) throw new Error('后端尚未就绪，请检查服务日志')
  await delay(100)
}
const vite = await createServer({ root: 'client', server: { host: '0.0.0.0' } })
await vite.listen()
vite.printUrls()
