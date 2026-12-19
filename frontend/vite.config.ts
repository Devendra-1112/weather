import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function frontendHealthPlugin(): Plugin {
  return {
    name: 'climatecast-frontend-health',
    configureServer(server) {
      server.middlewares.use('/health', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            success: true,
            service: 'climatecast-frontend',
            status: 'healthy',
            timestamp: new Date().toISOString(),
          })
        );
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), frontendHealthPlugin()],
  server: {
    port: 5173,
    strictPort: true,
  },
  preview: {
    port: 5173,
    strictPort: true,
  },
});
