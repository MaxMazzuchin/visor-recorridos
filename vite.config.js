import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// El modo "https" (npm run dev:https) habilita HTTPS para que el giroscopio funcione en iOS.
export default defineConfig(({ mode }) => ({
  base: './',
  server: { port: 5173, strictPort: true, host: true },
  plugins: mode === 'https' ? [basicSsl()] : [],
}));
