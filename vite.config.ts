import { defineConfig } from 'vite';

const API = process.env.API_PORT ?? '8080';

export default defineConfig({
  server: {
    port: Number(process.env.VITE_PORT ?? 5173),
    proxy: {
      '/ws': { target: `ws://localhost:${API}`, ws: true },
      '/api': { target: `http://localhost:${API}` },
    },
  },
  build: {
    outDir: 'dist',
    target: 'es2022',
  },
});
