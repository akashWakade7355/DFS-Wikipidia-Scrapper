import process from 'node:process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': {
        target: process.env['WIKIPATH_API_TARGET'] ?? 'http://127.0.0.1:3001',
        changeOrigin: true,
        headers: {
          Origin: process.env['WIKIPATH_API_TARGET'] ?? 'http://127.0.0.1:3001',
        },
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          scheduler: ['scheduler'],
          'react-flow': ['@xyflow/react'],
        },
      },
    },
  },
});
