/**
 * 読み込みに失敗したときの画面のテスト。
 *
 * ── なぜここをテストするか ──────────────────────
 * 何か月も記録してきた人が「読み込めませんでした」とだけ言われると、
 * **記録が消えたと思って不安になる**。
 *
 * 実際には記録は端末の中に残っていて、読み出しに失敗しただけのことが多い。
 * その安心をきちんと伝えられているかを、ここで担保する。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

/** 読み込みが失敗する状態を作る */
vi.mock('@/data/localRepository', () => ({
  localRepository: {
    getAnyProfile: vi.fn().mockRejectedValue(new Error('読み出しに失敗')),
  },
}))

const { App } = await import('./App')

afterEach(() => {
  vi.restoreAllMocks()
})

describe('読み込みに失敗したとき', () => {
  it('記録が消えていないことを、はっきり伝える', async () => {
    render(<App />)

    expect(await screen.findByText(/データを読み込めませんでした/)).toBeInTheDocument()

    // いちばん伝えたいこと: 記録は残っている
    expect(screen.getByText(/この端末の中に残っています/)).toBeInTheDocument()
    expect(screen.getByText(/消えてはいません/)).toBeInTheDocument()
  })

  it('次にすることが 1 つ示される', async () => {
    render(<App />)

    const button = await screen.findByRole('button', { name: '開き直す' })
    expect(button).toBeInTheDocument()
  })

  it('技術的な言葉を出さない', async () => {
    render(<App />)
    await screen.findByText(/データを読み込めませんでした/)

    const text = document.body.textContent ?? ''
    for (const word of [
      'Error',
      'error',
      'IndexedDB',
      'undefined',
      'null',
      'exception',
      'failed',
      '読み出しに失敗', // 内部のエラー文字列がそのまま出ていないこと
    ]) {
      expect(text).not.toContain(word)
    }
  })

  it('責める言い方をしない', async () => {
    render(<App />)
    await screen.findByText(/データを読み込めませんでした/)

    const text = document.body.textContent ?? ''
    for (const word of ['失敗しました', '不正', 'エラー', 'あなたの']) {
      expect(text).not.toContain(word)
    }
  })

  it('入力画面は出さない（記録を上書きさせない）', async () => {
    render(<App />)
    await screen.findByText(/データを読み込めませんでした/)

    // 読み込めていない状態で記録させると、既存の記録を壊しかねない
    expect(screen.queryByText('今日のミッション')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /ウォーキング/ })).not.toBeInTheDocument()
  })
})
