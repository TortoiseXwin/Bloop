import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.js'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.{js,jsx,ts,tsx}'],
      exclude: ['src/test/**', 'src/locales/**', 'src/i18n.js', 'src/data/**'],
      thresholds: { lines: 60, functions: 60 },
    },
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
    // Permit tunnel subdomains without allowing arbitrary hosts.
    allowedHosts: ['.ngrok-free.dev', '.trycloudflare.com', '.hellofrnd.com'],
    hmr: {
      clientPort: Number(process.env.VITE_HMR_CLIENT_PORT || 3000),
    },
    watch: {
      // Use polling so file changes from Windows host are detected inside the Linux container
      usePolling: true,
      interval: 1000,
      binaryInterval: 3000,
      ignored: ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/coverage/**'],
    },
    proxy: {
      // Forward all /api requests to the backend
      '/api': {
        target: process.env.VITE_API_TARGET || 'http://localhost:5000',
        changeOrigin: true,
        cookieDomainRewrite: 'localhost',
      },
      // Proxy Socket.IO WebSocket + polling through vite so the socket
      // connects to the same origin as the page (no CORS, works on any IP)
      '/socket.io': {
        target: process.env.VITE_API_TARGET || 'http://localhost:5000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
})