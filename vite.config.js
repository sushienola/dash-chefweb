import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { resolve } from 'node:path'

// duas páginas: a dash (/) e a visão separada de CMV semanal (/semanal/)
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        semanal: resolve(__dirname, 'semanal/index.html'),
      },
    },
  },
})
