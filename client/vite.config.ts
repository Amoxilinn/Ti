import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
const target = 'http://127.0.0.1:' + (process.env.PORT || 3000)
export default defineConfig({
  plugins: [react(), tailwind()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/katex/')) return 'katex'
          if (id.includes('/node_modules/highlight.js/')) return 'highlight'
        },
      },
    },
  },
  server: { host: '0.0.0.0', proxy: { '/api': target, '/uploads': target } },
})
