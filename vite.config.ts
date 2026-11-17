import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  // Spark (renderer de splats, incluye su wasm) + three se cargan en un chunk aparte y pesado a propósito
  build: { chunkSizeWarningLimit: 4000 },
})
