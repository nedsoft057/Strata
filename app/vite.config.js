import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

// Two pages, one product: the landing site at / and the trading terminal at /app/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        site: resolve(__dirname, 'index.html'),
        terminal: resolve(__dirname, 'app/index.html'),
      },
    },
  },
})
