import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Vite only builds the React app. Port 5190 is kept for Cake Magic so it never collides with
// the other projects here (5173 WABA and others, 5180 PMS). /api calls go to the Express server.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5190,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:5010',
    },
  },
  preview: {
    port: 5190,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:5010',
    },
  },
});
