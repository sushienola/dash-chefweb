import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { resolve } from 'node:path'

// três páginas: a dash (/), o CMV semanal (/semanal/) e a auditoria com senha (/auditoria/)
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        semanal: resolve(__dirname, 'semanal/index.html'),
        auditoria: resolve(__dirname, 'auditoria/index.html'),
      },
    },
  },
})
