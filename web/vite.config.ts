import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:51832',
      '/metrics': 'http://127.0.0.1:51832',
      '/healthz': 'http://127.0.0.1:51832',
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
