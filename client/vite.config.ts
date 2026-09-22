import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development, /api/* is proxied to the Express server so the browser
// never has to deal with CORS or a hard-coded API URL.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
});
