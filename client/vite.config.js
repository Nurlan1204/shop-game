import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Запросы /api/... из браузера перенаправляются на сервер (порт 3001).
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
})
