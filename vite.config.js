import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  root: path.resolve('client'),
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3721',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://127.0.0.1:3721',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: path.resolve('dist'),
    emptyOutDir: true,
  },
});
