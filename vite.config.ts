import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath } from 'node:url'
import { parseReminderApiOrigin } from './src/config/reminderOrigin.ts'
import { DEMO_MODE, transformDemoIndexHtml } from './src/demo/indexHtml.ts'

/**
 * production 用の Content Security Policy。
 *
 * 第1回試用版は LOCAL-ONLY / OFFLINE-FIRST。
 * ユーザーデータを外部へ送る経路を CSP の層でも塞ぐ。
 *
 * - connect-src 'none' … fetch / XHR / WebSocket / EventSource / sendBeacon を全面禁止
 * - script-src 'self'  … 第三者スクリプトとインラインスクリプトを禁止。
 *                        文字列からのコード実行を許す指定は一切追加しない。
 * - style-src に 'unsafe-inline' のみ許可
 *     React の style 属性（進捗バーの幅など）が style 属性として出力されるため。
 *     スタイルの注入はスクリプト実行に繋がらず、リスクは限定的。
 *     既知の限界として docs/PRIVACY_SECURITY.md に記載する。
 *
 * 注意: frame-ancestors / report-uri は <meta> では無視される。
 *       公開時に HTTP ヘッダーで別途設定する（docs/PRIVACY_SECURITY.md 参照）。
 *
 * ── メールリマインド（2026-10-19）──────────────────
 * 既定は今までどおり connect-src 'none'（どこにも通信できない）。
 * ビルドのときに VITE_REMINDER_API_ORIGIN を決めたときだけ、
 * **そのオリジン 1 つだけ** へ通信できるようにする（ワイルドカードは使わない）。
 * 健康の記録はそこへも送らない（送るのは「記録したか」の目印と、リマインドの設定だけ）。
 */
const CONNECT_SRC_NONE = "connect-src 'none'"

export function buildProductionCsp(reminderOrigin: string | null): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    reminderOrigin ? `connect-src ${reminderOrigin}` : CONNECT_SRC_NONE,
    "object-src 'none'",
    "frame-src 'none'",
    "child-src 'none'",
    "media-src 'none'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')
}

const PRODUCTION_CSP = buildProductionCsp(null)

/** production build の HTML にだけ CSP を埋め込む（開発サーバーには入れない） */
function productionCspPlugin(csp: string): Plugin {
  return {
    name: 'mother-health-app:production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return {
        html,
        tags: [
          {
            tag: 'meta',
            attrs: {
              'http-equiv': 'Content-Security-Policy',
              content: csp,
            },
            injectTo: 'head-prepend',
          },
        ],
      }
    },
  }
}

/**
 * ホーム画面に追加して、普通のアプリのように使えるようにする設定。
 *
 * ── 安全のために決めたこと ──────────────────────
 * 1. `devOptions.enabled: false`
 *    開発サーバー（`npm run dev`）では service worker を動かさない。
 *    今うまく動いている開発時の動作を、この変更で壊さないため。
 * 2. `registerType: 'autoUpdate'`
 *    新しい版を作ったら自動で入れ替える。
 *    「更新したのに古い画面が出続ける」状態にならないようにする。
 * 3. キャッシュするのは **自分のオリジンのファイルだけ**。
 *    外部 CDN からは何も取得しない（Local Only 方針を維持）。
 * 4. 記録そのものは IndexedDB にあり、service worker は触らない。
 *    キャッシュを消してもユーザーの記録は消えない。
 * ────────────────────────────────────────────────
 */
function pwaPlugin() {
  return VitePWA({
    registerType: 'autoUpdate',
    // 開発サーバーには入れない（現在の動作を変えない）
    devOptions: { enabled: false },
    includeAssets: ['apple-touch-icon.png'],
    manifest: {
      name: '健康チャレンジ',
      short_name: '健康チャレンジ',
      // 用途を細かく書かない。体重・生理などの語は入れない。
      // （URL を偶然開いた人に、中身を推測させないため）
      description: '毎日の小さな積み重ねを記録する、自分用の記録アプリ',
      lang: 'ja',
      dir: 'ltr',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#fdfbf7',
      theme_color: '#4a9d7a',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        {
          src: '/icon-maskable.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    },
    workbox: {
      // アプリを動かすファイル一式を、オフラインでも開けるように保存しておく
      globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
      // 画面を直接開いた場合も index.html に戻す（SPA のため）
      navigateFallback: '/index.html',
      /* 文章だけのファイル（第三者ライブラリの通知 `third-party-notices.txt` など）は、
         アプリの画面に差し替えず、そのまま見せる（2026-12-16）。
         差し替えると、一度アプリを開いたブラウザでは通知が読めなくなるため。
         保存しておくファイル（globPatterns）には入れないので、電波が無いときは開けない。 */
      navigateFallbackDenylist: [/\.txt$/],
      // 外部への通信は行わないので、runtime caching の登録もしない
      runtimeCaching: [],
      cleanupOutdatedCaches: true,
      clientsClaim: true,
      skipWaiting: true,
    },
  })
}

/**
 * 審査用デモ（2026-11-27）。`npm run build:demo`（= `vite build --mode demo`）のときだけ使う。
 *
 * - 入口を `src/demo/main.demo.tsx` に差し替える
 *   （初めて開いたときだけ架空のデータを入れ、画面の上に「審査用のデモです」の帯を出す）
 * - 出力先を `dist-demo/` に分ける（本番用の `dist/` と取り違えないため）
 * - 目印 `<meta name="kenko-build" content="demo">` を入れる。
 *   `npm run release-audit` は、この目印がある配布物を **本番用として通さない**
 * - メールリマインドの行き先は、設定ファイルに何が書いてあっても **入れない**
 *   （connect-src 'none'。デモからはどこにも通信しない）
 *
 * 本番用のビルド（`npm run build`）には、この差し替えも目印も入らない。
 * 差し替えの中身は `src/demo/indexHtml.ts`（テストで確かめている）。
 */
function demoEntryPlugin(): Plugin {
  return {
    name: 'mother-health-app:demo-entry',
    transformIndexHtml: {
      order: 'pre',
      handler: transformDemoIndexHtml,
    },
  }
}

export default defineConfig(({ mode }) => {
  const isDemo = mode === DEMO_MODE
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_')
  const reminderOrigin = isDemo ? null : parseReminderApiOrigin(env.VITE_REMINDER_API_ORIGIN)

  return {
    plugins: [
      react(),
      tailwindcss(),
      pwaPlugin(),
      productionCspPlugin(buildProductionCsp(reminderOrigin)),
      ...(isDemo ? [demoEntryPlugin()] : []),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      // 同一 Wi-Fi 上の Android 実機から動作確認できるようにする
      host: true,
      port: 5173,
    },
    build: {
      // 審査用デモは別の場所に出す（本番用の dist/ と取り違えないため）
      outDir: isDemo ? 'dist-demo' : 'dist',
      target: 'es2020',
      // 健康データが混入しうるため、production ではソースマップを出力しない
      sourcemap: false,
    },
  }
})

export { PRODUCTION_CSP }
