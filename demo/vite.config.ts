import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `vite demo` reads this file, not the library build's vite.config.ts.
export default defineConfig({
  plugins: [react(), tailwindcss()],
});
