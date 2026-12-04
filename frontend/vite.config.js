import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
const t = { target: 'http://localhost:5000', changeOrigin: true };
export default defineConfig({ plugins: [react()], server: { proxy: { '/api': t, '/uploads': t } } });
