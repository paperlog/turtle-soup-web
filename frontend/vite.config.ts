import { defineConfig } from 'vite';

export default defineConfig({
  base: '/turtle-soup-web/',
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
});