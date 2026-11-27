/**
 * 審査用デモの入口（2026-11-27）。
 *
 * `npm run build:demo`（`vite build --mode demo`）のときだけ、
 * `index.html` の入口が `src/main.tsx` からここへ差し替わる（`vite.config.ts`）。
 * 本番用のビルド（`npm run build`）は、このファイルを読まない。
 *
 * 本番の入口との違いは 3 つだけ:
 *   1. 初めて開いたときだけ、架空のデータを入れる（`seedDemo.ts`）
 *   2. 画面の上に「審査用のデモです」の帯を出す（`DemoNotice.tsx`）
 *   3. メールリマインドを使わない（`reminderApi={null}`。どこにも通信しない）
 * 画面・保存・計算は、本番とまったく同じものを使う。
 */

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import { App } from '../app/App'
import { DemoNotice } from './DemoNotice'
import { prepareDemoOnFirstVisit, resetDemoData } from './seedDemo'

async function start() {
  const rootElement = document.getElementById('root')
  if (!rootElement) {
    throw new Error('Root element not found')
  }
  const root = createRoot(rootElement)

  /* 初めて開いたときは、架空のデータを入れ終わるまで 1〜2 秒かかる。
     真っ白のままだと「動かない」と受け取られるので、用意していることを先に出す。
     （見た目はアプリの「よみこんでいます…」と同じ部品） */
  root.render(
    <div className="screen-status flex flex-col items-center justify-center gap-4 text-center">
      <p className="text-lg text-ink-500">審査用のデモを用意しています…</p>
    </div>,
  )

  const preparation = await prepareDemoOnFirstVisit()

  root.render(
    <StrictMode>
      <DemoNotice
        preparation={preparation}
        onReset={async () => {
          await resetDemoData()
          window.location.reload()
        }}
      />
      <App reminderApi={null} />
    </StrictMode>,
  )
}

void start()
