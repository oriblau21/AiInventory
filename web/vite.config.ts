import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = env.API_PROXY_TARGET ?? 'http://localhost:4000';
  const port = Number(env.WEB_PORT ?? 5173);

  return {
    plugins: [react()],
    server: {
      port,
      // The browser calls /api/*; Vite forwards it to the server without the
      // prefix, so there is no CORS in dev and the API paths match the spec.
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
  };
});
