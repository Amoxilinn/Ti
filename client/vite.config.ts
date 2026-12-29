import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
const target = 'http://127.0.0.1:' + (process.env.PORT || 3000)
export default defineConfig({
  plugins: [react(), tailwind()],
  server: { host: '0.0.0.0', proxy: { '/api': target, '/uploads': target } },
})
