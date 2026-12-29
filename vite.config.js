import { defineConfig } from 'vite';
// Em desenvolvimento o Vite serve o cliente e repassa a API e o WebSocket ao server.js
export default defineConfig({
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': 'http://localhost:3001',
      '/ws': { target: 'ws://localhost:3001', ws: true }
    }
  }
});
