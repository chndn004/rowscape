import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// BASE_PATH is set for GitHub Pages (e.g. /rowscape/).
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
});
