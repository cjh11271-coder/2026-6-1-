import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** 글꼴은 요즘 브라우저가 모두 읽는 woff2 만 남긴다 */
const onlyWoff2: Plugin = {
  name: 'only-woff2',
  generateBundle(_options, bundle) {
    for (const [name, file] of Object.entries(bundle)) {
      if (name.endsWith('.woff')) delete bundle[name];
      else if (file.type === 'asset' && name.endsWith('.css')) {
        file.source = String(file.source).replace(/,\s*url\([^)]*\.woff\)\s*format\(["']?woff["']?\)/g, '');
      }
    }
  },
};

export default defineConfig({
  // 저장소 안의 어느 폴더에 올려도 열리게 한다
  base: './',
  plugins: [react(), tailwindcss(), onlyWoff2],
  build: {
    // 글꼴 조각을 CSS 안에 넣지 않고 필요한 것만 따로 내려받게 한다
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        assetFileNames: ({ names }) => (/\.woff2?$/.test(names[0] ?? '') ? 'fonts/[name]-[hash][extname]' : 'assets/[name]-[hash][extname]'),
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'] },
});
