/**
 * 描画に失敗したときに、画面が真っ白にならないことの見張り。
 *
 * ── なぜここを見るか（2026-08-23 実機で確認）──────
 * 体重のグラフは `lazy()` で **あとから** 読み込んでいる。
 * ファイル名にはビルドごとの符号が入る（`WeightChart-Sg4b5V0O.js` など）。
 *
 * 配信サーバーを止めた状態でレポート画面を開いたところ:
 *
 *   Failed to fetch dynamically imported module: .../WeightChart-Sg4b5V0O.js
 *   document.body の中身が **0 文字**
 *
 * `Suspense` は「読み込み中」は出せるが、**失敗は受け止められない**。
 * 受け止める場所が無いと React は木ごと捨て、画面が真っ白になる。
 *
 * 現実に起こる筋書き:
 *   1. 母がアプリを開いたままにする
 *   2. その間に新しい版を公開する（古いファイルは消える）
 *   3. 母がレポート画面を開く
 *   4. もう無いファイルを要求して失敗する
 *
 * 母から見れば「アプリが壊れた」。原因も直し方も分からない。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ErrorBoundary } from '@/ui/components/ErrorBoundary'

/** 描画のときに必ず失敗する部品（読み込み失敗と同じ形で例外になる） */
function Broken(): never {
  throw new Error('Failed to fetch dynamically imported module')
}

describe('失敗を受け止める箱', () => {
  it('中で失敗しても、代わりの文言が出る', () => {
    render(
      <ErrorBoundary fallback={<p>グラフを表示できませんでした。</p>}>
        <Broken />
      </ErrorBoundary>,
    )

    expect(screen.getByText('グラフを表示できませんでした。')).toBeInTheDocument()
  })

  it('画面が空にならない', () => {
    const { container } = render(
      <ErrorBoundary fallback={<p>グラフを表示できませんでした。</p>}>
        <Broken />
      </ErrorBoundary>,
    )

    expect(container.textContent?.trim().length ?? 0).toBeGreaterThan(0)
  })

  it('失敗の中身（技術的な文言）を画面に出さない', () => {
    render(
      <ErrorBoundary fallback={<p>グラフを表示できませんでした。</p>}>
        <Broken />
      </ErrorBoundary>,
    )

    const body = document.body.textContent ?? ''
    for (const word of ['Failed to fetch', 'dynamically imported', 'Error']) {
      expect(body, `「${word}」が画面に出ている`).not.toContain(word)
    }
  })

  it('失敗しなければ、中身をそのまま出す', () => {
    render(
      <ErrorBoundary fallback={<p>だめでした</p>}>
        <p>ふつうの内容</p>
      </ErrorBoundary>,
    )

    expect(screen.getByText('ふつうの内容')).toBeInTheDocument()
    expect(screen.queryByText('だめでした')).not.toBeInTheDocument()
  })

  it('外側は無事のまま（失敗した箱の中だけが差し替わる）', () => {
    render(
      <div>
        <p>ほかの内容</p>
        <ErrorBoundary fallback={<p>グラフを表示できませんでした。</p>}>
          <Broken />
        </ErrorBoundary>
      </div>,
    )

    expect(screen.getByText('ほかの内容')).toBeInTheDocument()
    expect(screen.getByText('グラフを表示できませんでした。')).toBeInTheDocument()
  })
})

/* ==========================================================================
   置いてあるべき場所に置いてあるか
   ========================================================================== */

describe('失敗を受け止める箱が、要るところに置いてある', () => {
  it('体重のグラフを囲っている', async () => {
    const { readFileSync } = await import('node:fs')
    const source = readFileSync('src/ui/screens/ReportScreen.tsx', 'utf8')

    expect(source, 'ErrorBoundary を使っていない').toContain('ErrorBoundary')
    // グラフの遅延読み込みより **外側** にあること
    const boundaryAt = source.indexOf('<ErrorBoundary')
    const suspenseAt = source.indexOf('<Suspense')
    expect(boundaryAt).toBeGreaterThan(-1)
    expect(suspenseAt).toBeGreaterThan(-1)
    expect(boundaryAt, 'Suspense より内側にあると受け止められない').toBeLessThan(
      suspenseAt,
    )
  })

  it('画面ぜんたいも囲ってある', async () => {
    const { readFileSync } = await import('node:fs')
    const source = readFileSync('src/app/App.tsx', 'utf8')

    expect(source).toContain('ErrorBoundary')
    const boundaryAt = source.indexOf('<ErrorBoundary')
    const routesAt = source.indexOf('<Routes>')
    expect(boundaryAt, 'Routes より内側だと画面ごと落ちる').toBeLessThan(routesAt)
  })

  it('失敗の中身を記録に残していない（健康データが混ざりうるため）', async () => {
    const { readFileSync } = await import('node:fs')
    const source = readFileSync('src/ui/components/ErrorBoundary.tsx', 'utf8')

    // コメントを除いたコード部分に console が無いこと
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    expect(code).not.toContain('console.')
  })
})
