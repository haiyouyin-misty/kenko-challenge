import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    /* reminder-worker/ はメールリマインドのサーバー（2026-10-19 追加）。
       そのテストは先頭の `@vitest-environment node` で Node として動く。 */
    include: ['src/**/*.{test,spec}.{ts,tsx}', 'reminder-worker/test/**/*.test.ts'],
    // 日本時間を前提としたロジックを、実行環境に依存せず検証する
    env: {
      TZ: 'Asia/Tokyo',
    },
    /**
     * 開発に使った環境はディスクが遅い。
     * 既定のまま全テストファイル分のワーカーを同時に起動すると、
     * 起動待ちがタイムアウトして「テストは通ったのに終了コードが 1」になる。
     *
     * 同時に走らせる数を絞ることで安定させる。
     * **テストの内容・件数・厳しさは一切変えていない**（並列度だけの調整）。
     */
    maxWorkers: 3,
    /**
     * 1 件あたりの待ち時間。
     *
     * テストが 1100 件を超え、`<App />` を丸ごと描く重いテストが
     * 同時に走ると 15 秒を超えることがあった
     * （単体では 6 秒で終わるものが、全体実行でだけ落ちた）。
     *
     * まれにしか落ちないテストは、無いより悪い。
     * **確かめる内容は一切変えず**、待つ時間だけを延ばす。
     */
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})
