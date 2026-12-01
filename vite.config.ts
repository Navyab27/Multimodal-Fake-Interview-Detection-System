import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src')
    }
  },
  server: {
    port: 3000,
    host: true,
    // The backend folder holds Python venvs and ~1 GB of model files; watching it stalls the dev server on Windows.
    watch: { ignored: ["**/ReqruitIQ/**", "**/design/**", "**/docs/**"] },
    proxy: {
      '/auto-apply': {
        target: 'http://localhost:8000',
        changeOrigin: true
      },
      '/cold-mail': {
        target: 'http://localhost:8000',
        changeOrigin: true
      },
      '/interview': {
        target: 'http://localhost:8000',
        changeOrigin: true
      },
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true
      }
    }
  }
})
