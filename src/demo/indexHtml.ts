/**
 * 審査用デモのビルドで、`index.html` をどう差し替えるか（2026-11-27）。
 *
 * `vite.config.ts` が `--mode demo` のときだけ使う。アプリの画面からは読まない。
 * テストから確かめられるよう、設定ファイルから切り出してある。
 */

/** `vite build --mode demo` の mode 名 */
export const DEMO_MODE = 'demo'

/** 本番の入口 */
export const APP_ENTRY = '/src/main.tsx'

/** 審査用デモの入口 */
export const DEMO_ENTRY = '/src/demo/main.demo.tsx'

/**
 * 審査用デモのビルドだけに入る目印。
 * `npm run release-audit`（本番用の監査）は、これがある配布物を通さない。
 */
export const DEMO_BUILD_MARKER = '<meta name="kenko-build" content="demo" />'

export function transformDemoIndexHtml(html: string): string {
  if (!html.includes(APP_ENTRY) || !html.includes('</head>')) {
    throw new Error('index.html の入口が見つかりません（デモ用に差し替えられません）')
  }
  return html
    .replace(APP_ENTRY, DEMO_ENTRY)
    .replace('<title>健康チャレンジ</title>', '<title>健康チャレンジ（審査用デモ）</title>')
    .replace('</head>', `  ${DEMO_BUILD_MARKER}\n  </head>`)
}
