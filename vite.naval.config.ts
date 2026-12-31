import { defineConfig } from 'vite';
// The sea battle page, built after the land game into the same dist/.
// A separate config leaves the land build, and the tests that reuse
// vite.config.ts, exactly as they were.
export default defineConfig({
  base: './', publicDir: false,
  build: { target: 'es2022', emptyOutDir: false, chunkSizeWarningLimit: 3000, rollupOptions: { input: 'naval.html' } },
});
