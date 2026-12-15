import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    // The backend only accepts state-changing requests from this exact origin (APP_ORIGIN in its .env).
    port: 5173,
    strictPort: true,
    // The browser talks only to Vite; /api calls are passed on to Express. One origin means
    // no CORS setup and plain session cookies.
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
});
