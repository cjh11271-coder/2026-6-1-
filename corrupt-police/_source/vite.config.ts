import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // 글꼴 조각을 CSS 안에 넣지 않고 필요한 것만 따로 내려받게 한다
  build: { outDir: 'dist/public', emptyOutDir: true, assetsInlineLimit: 0 },
  test: { include: ['tests/**/*.test.ts'] },
});
