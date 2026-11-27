/**
 * 画面を切り替えたとき、いちばん上から見せることのテスト。
 *
 * ── なぜ要るか（実測した不具合） ──────────────────
 * 登山が 2 階層になり、「一覧を下までスクロールして山を選ぶ」動きが生まれた。
 * ところがスクロール位置は画面を切り替えても残るため、
 * 選んだ先の詳細が **途中から** 開いていた。
 *
 * 実測（360×640・一覧で 574px スクロールしてから LEVEL 2 を選ぶ）:
 *   詳細に着いた時点のスクロール位置 …… 574
 *   山の名前（見出し）…………………… Y = -501（画面の外）
 *   山の絵 ……………………………………… -384 〜 -152（まるごと画面の外）
 *
 * 山の絵も名前もお祝いも飛ばされていた。
 * 人は下へは送るが、上へは戻さない。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P0 画面を切り替えたら、上から見せる
 * P0 「戻る」「進む」には割り込まない（元いた場所を奪わない）
 * P0 なめらか送り（smooth）にしない。`html` に `scroll-behavior: smooth` が
 *    効いているため、既定のままだと画面を替えるたびに長い距離を滑って戻り、
 *    「勝手に動いた」ように見える
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME } from '@/data/db'

let scrollTo: ReturnType<typeof vi.fn>

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
  scrollTo = vi.fn()
  // jsdom には本物が無いので、呼ばれ方だけを見る
  Object.defineProperty(window, 'scrollTo', { value: scrollTo, writable: true })
})

afterEach(async () => {
  await closeDB()
})

async function completeOnboarding(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText('健康チャレンジ')
  await user.type(screen.getByLabelText('なんとお呼びしますか？'), 'テスト太郎')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('はじめは、この4つから')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('目標にする日はありますか？')
  await user.click(screen.getByRole('button', { name: '今日から始める' }))
  await screen.findByText(/テスト太郎さん/)
}

describe('画面を切り替えたときのスクロール位置', () => {
  it('山をえらんで詳細をひらくと、上から見せる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 登山を始めて、えらぶ画面に山のカードを出す
    window.history.pushState({}, '', '/climb')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' })
    await user.click(screen.getByRole('button', { name: /登山を始める/ }))
    await screen.findByRole('link', { name: /LEVEL 1 六甲山/ })

    scrollTo.mockClear()

    await user.click(screen.getByRole('link', { name: /LEVEL 1 六甲山/ }))
    await screen.findByRole('heading', { level: 1, name: /LEVEL 1/ })

    expect(scrollTo, '画面を切り替えても上に戻していない').toHaveBeenCalled()
    expect(scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 0, left: 0 }),
    )
  })

  it('なめらか送りにはしない（勝手に動いたように見えるため）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    scrollTo.mockClear()

    /* ⚠️ ここは必ず **本当のリンクを押して** 移動すること。
       `pushState` + `PopStateEvent` で移動すると、React Router はそれを
       「戻る／進む」(POP) と見なす。ScrollToTop は POP では何もしないので
       `scrollTo` が 1 度も呼ばれず、下の検査は **空回りして常に緑**になる。
       実際に `instant` を `smooth` に書き換えても落ちなかった。 */
    await user.click(screen.getByRole('link', { name: '登山' }))
    await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' })

    expect(
      scrollTo.mock.calls.length,
      '1 度も呼ばれていない（この検査は空回りしている）',
    ).toBeGreaterThan(0)

    for (const call of scrollTo.mock.calls) {
      const arg = call[0] as ScrollToOptions | undefined
      expect(arg?.behavior, 'behavior を決めていない（CSS の smooth が効いてしまう）').toBe(
        'instant',
      )
    }
  })

  it('古いブラウザで scrollTo が例外を投げても、アプリを落とさない', async () => {
    /* iPhone Safari 15.3 以前は `behavior: 'instant'` を知らず、
       この呼び方で例外を投げる。`useEffect` の中で投げた例外は
       `ErrorBoundary` に届くため、受け止めていないと
       **スクロール位置を直すはずがアプリ全体がエラー画面**になる。 */
    const 古いブラウザ = vi.fn((...args: unknown[]) => {
      if (typeof args[0] === 'object') throw new TypeError('instant を知らない')
    })
    Object.defineProperty(window, 'scrollTo', { value: 古いブラウザ, writable: true })

    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: '登山' }))

    // エラー画面ではなく、行きたかった画面が出ていること
    await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' })
    expect(screen.queryByText(/画面をうまく表示できませんでした/)).not.toBeInTheDocument()
    expect(古いブラウザ, '古い書き方への切り替えをしていない').toHaveBeenCalledWith(0, 0)
  })

  it('画面を切り替えたら、本文へ焦点を移す', async () => {
    /* ── 実測した不具合（2026-09-10）──────────────────
       キーボードだけで登山を操作したところ、山のカードで Enter を押した瞬間、
       **焦点が body に落ちて消えていた**。
       押したリンクは、その操作の結果として画面から消えるため。

       これで困ること:
         - 読み上げソフトに **画面が変わったことが伝わらない**
         - 目で見ている人も「いまどこにいるか」の輪郭を見失う */
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: '登山' }))
    await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' })

    const main = document.querySelector('main')
    expect(main, '本文が無い').toBeTruthy()
    expect(
      main,
      '本文が Tab の順番に入ってしまっている（-1 でないと押せるところが増える）',
    ).toHaveAttribute('tabindex', '-1')
    /* ⚠️ 要素そのものを比べると、落ちたときに **DOM が丸ごと** 出て読めない（罠 5）。
       どこに焦点があるかだけを短く比べる。 */
    expect(
      document.activeElement?.tagName,
      '焦点が本文へ移っていない（読み上げに画面の変化が伝わらない）',
    ).toBe('MAIN')
    expect(document.activeElement === main, '別の main を掴んでいる').toBe(true)
  })

  it('アプリを開いた最初の 1 回は、焦点を動かさない', async () => {
    // 開いた瞬間に焦点が飛ぶのは不自然。切り替えたときだけにする。
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    expect(
      document.activeElement?.tagName,
      '開いただけで焦点が本文へ飛んでいる',
    ).not.toBe('MAIN')
  })

  it('本文には輪郭を出さない（本文ぜんたいが枠で囲まれてしまうため）', () => {
    /* `<main>` は Tab の順番に入らない（押せるところではない）ので、
       輪郭を出さなくてよい。押せるところの輪郭はこれまでどおり出る
       （実ブラウザで、切り替えた直後の Tab でリンクに 2px の輪郭が出ることを確認済み）。 */
    const css = readFileSync('src/index.css', 'utf8')
    expect(css, '本文の輪郭を消す指定が無い').toMatch(
      /main:focus-visible\s*\{[^}]*outline:\s*none/,
    )
  })

  it('「戻る」には割り込まない（元いた場所を奪わない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    window.history.pushState({}, '', '/climb')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' })

    scrollTo.mockClear()

    // 戻る（POP）
    window.history.back()
    window.dispatchEvent(new PopStateEvent('popstate'))
    await screen.findByText(/テスト太郎さん/)

    expect(scrollTo, '戻るときにスクロール位置を奪っている').not.toHaveBeenCalled()
  })
})
