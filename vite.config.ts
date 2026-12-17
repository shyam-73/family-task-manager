import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// VITE_BASE: set to "/<repo-name>/" for GitHub Pages project sites (the workflow does this automatically).
export default defineConfig({
  base: '/family-task-manager/',
  plugins: [react()],
  build: {
    target: 'es2020',
    rollupOptions: { output: { manualChunks: { three: ['three'], leaflet: ['leaflet'], motion: ['framer-motion'] } } },
  },
  test: { environment: 'jsdom', include: ['tests/unit/**/*.test.{ts,tsx}'], globals: true },
});
