import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: { '@yanti/shared': fileURLToPath(new URL('./shared/src/index.ts', import.meta.url)) },
  },
})
