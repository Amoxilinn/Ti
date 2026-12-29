import { defineConfig } from '@playwright/test'

const devices = [
  { name: 'desktop', width: 1440, height: 960, port: 43821 },
  { name: 'mobile', width: 390, height: 844, port: 43822 },
]
const address = (port: number) => 'http://127.0.0.1:' + port
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  workers: 1,
  timeout: 45000,
  use: { headless: true, screenshot: 'only-on-failure', actionTimeout: 6500 },
  webServer: devices.map(({ port }) => ({
    command: 'node server/dist/index.js',
    url: address(port) + '/api/health',
    env: { PORT: String(port), DATA_DIR: ':memory:', APP_PASSWORD: '', DISABLE_SEED: '0' },
  })),
  projects: devices.map(({ name, width, height, port }) => ({
    name,
    use: {
      baseURL: address(port),
      viewport: { width, height },
      isMobile: name === 'mobile',
      hasTouch: name === 'mobile',
    },
  })),
})
