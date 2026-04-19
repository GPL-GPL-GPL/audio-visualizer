import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 9106,
    strictPort: false,
  },
  build: {
    target: 'es2020',
  },
});
