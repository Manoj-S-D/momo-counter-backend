import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

export default defineConfig({
  base: process.env.GITHUB_PAGES === 'true' ? '/momo-counter-backend/' : '/',
  plugins: [react(), tailwindcss()],
  build: { target: "esnext" },
  define: {
    'import.meta.env.AMPLIFY_BACKEND_URL': JSON.stringify(process.env.AMPLIFY_BACKEND_URL ?? ''),
    'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': JSON.stringify(process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? ''),
    'import.meta.env.VITE_POS_ADMIN_API_URL': JSON.stringify(process.env.VITE_POS_ADMIN_API_URL ?? 'https://ja7ij2rox1.execute-api.ap-south-1.amazonaws.com'),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src')
    }
  }
});
