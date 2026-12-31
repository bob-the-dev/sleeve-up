import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // three.js (~580 kB, ~145 kB gzipped) is its own lazily loaded chunk, fetched only when the d20 roll starts.
  build: { chunkSizeWarningLimit: 600 },
})
