/**
 * 保存に失敗したときの画面のテスト。
 *
 * ── なぜここをテストするか ──────────────────────
 * 読み込みの失敗（`errorScreen.test.tsx`）は見張っていたが、
 * **保存の失敗は誰も見ていなかった**。
 *
 * 保存は毎日押すところなので、失敗したときの見え方がいちばん効く。
 * ブラウザの保存領域がいっぱい・プライベートモード・
 * 端末の空き容量不足などで、実際に起こりうる。
 *
 * ここで守りたいこと:
 *   1. 技術的な言葉を出さない（CLAUDE.md §10）
 *   2. 責める言い方をしない（CLAUDE.md §1）
 *   3. **お祝いを出さない**（保存できていないのに祝うと嘘になる）
 *   4. ポイントを増やしたように見せない
 *   5. 画面が固まらない（もう一度押せる）
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME } from '@/data/db'
import { localRepository } from '@/data/localRepository'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
})

afterEach(() => {
  vi.restoreAllMocks()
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

/** 保存だけが失敗する状態を作る（読み込みは成功したまま） */
function makeSaveFail() {
  return vi
    .spyOn(localRepository, 'saveDayRecord')
    .mockRejectedValue(new Error('QuotaExceededError: storage is full'))
}

describe('保存に失敗したとき', () => {
  it('やさしい言葉で、もう一度試すよう伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    makeSaveFail()
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))

    expect(
      await screen.findByText('保存できませんでした。もう一度お試しください。'),
    ).toBeInTheDocument()
  })

  it('技術的な言葉を出さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    makeSaveFail()
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('保存できませんでした。もう一度お試しください。')

    const body = document.body.textContent ?? ''
    for (const word of [
      'QuotaExceededError',
      'storage is full',
      'Error',
      'undefined',
      'null',
      'IndexedDB',
      'exception',
    ]) {
      expect(body, `「${word}」が画面に出ている`).not.toContain(word)
    }
  })

  it('責める言い方をしない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    makeSaveFail()
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('保存できませんでした。もう一度お試しください。')

    const body = document.body.textContent ?? ''
    for (const word of ['失敗しました', 'ダメ', 'エラー', '不正']) {
      expect(body, `「${word}」が画面に出ている`).not.toContain(word)
    }
  })

  it('お祝いを出さない（保存できていないのに祝わない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    makeSaveFail()
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('保存できませんでした。もう一度お試しください。')

    // バッジ獲得の演出が出ていないこと
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByText('バッジ獲得！')).not.toBeInTheDocument()
  })

  it('ポイントが増えたように見せない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    makeSaveFail()
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('保存できませんでした。もう一度お試しください。')

    // 「+10pt」のような加点の表示が出ていないこと
    expect(screen.queryByText(/\+\s*\d+\s*pt/)).not.toBeInTheDocument()
  })

  it('画面が固まらない（もう一度押せる）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const spy = makeSaveFail()
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('保存できませんでした。もう一度お試しください。')

    // ボタンが押せないままにならないこと
    const button = screen.getByRole('button', { name: 'ウォーキング 30分' })
    await waitFor(() => expect(button).not.toBeDisabled())

    // 実際にもう一度押せて、今度は成功する
    spy.mockRestore()
    await user.click(button)

    await waitFor(() => {
      expect(button).toHaveAttribute('aria-pressed', 'true')
    })
  })

  it('失敗しても、それまでの記録は消えない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 先に 1 つ保存しておく
    await user.click(screen.getByRole('button', { name: 'トランポリン 30分' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'トランポリン 30分' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
    })

    // 次の保存が失敗する
    makeSaveFail()
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('保存できませんでした。もう一度お試しください。')

    // 先に入れたトランポリンは残っている
    expect(screen.getByRole('button', { name: 'トランポリン 30分' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })
})

/* ==========================================================================
   登山を始められなかったとき

   ⚠️ ここは以前 **黙って握りつぶしていた**（2026-09-09 に直した）。
   失敗しても何も出ないので、押しても何も起きない画面に見えた。
   始められなかったのか、押せていないのかが本人に分からない。
   ========================================================================== */

describe('登山を始められなかったとき', () => {
  /** 登山を始める操作だけが失敗する状態を作る */
  function makeClimbStartFail() {
    return vi
      .spyOn(localRepository, 'startClimbChallenge')
      .mockRejectedValue(new Error('QuotaExceededError: storage is full'))
  }

  /* 登山への入口はメニュー（2026-09-10 に独立させた）。
     以前はホームのカードの中だけにあった。 */
  async function openClimb(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('link', { name: /登山/ }))
    await screen.findByRole('button', { name: /登山を始める/ })
  }

  it('黙って止まらず、もう一度試すよう伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openClimb(user)

    makeClimbStartFail()
    await user.click(screen.getByRole('button', { name: /登山を始める/ }))

    expect(
      await screen.findByText('保存できませんでした。もう一度お試しください。'),
      '失敗が本人に伝わっていない',
    ).toBeInTheDocument()
  })

  it('技術的な言葉を出さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openClimb(user)

    makeClimbStartFail()
    await user.click(screen.getByRole('button', { name: /登山を始める/ }))
    await screen.findByText('保存できませんでした。もう一度お試しください。')

    const body = document.body.textContent ?? ''
    for (const word of ['QuotaExceeded', 'Error', 'storage', 'undefined', 'null']) {
      expect(body, `技術的な言葉が出ている: ${word}`).not.toContain(word)
    }
  })

  it('始まっていないのに、始まったように見せない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openClimb(user)

    makeClimbStartFail()
    await user.click(screen.getByRole('button', { name: /登山を始める/ }))
    await screen.findByText('保存できませんでした。もう一度お試しください。')

    // 山の絵や残りの数字を出さない（始まっていないので）
    expect(screen.queryByText(/山頂まで あと/), '始まっていないのに登っている').toBeNull()
  })

  it('画面が固まらない（もう一度押せる）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openClimb(user)

    const spy = makeClimbStartFail()
    await user.click(screen.getByRole('button', { name: /登山を始める/ }))
    await screen.findByText('保存できませんでした。もう一度お試しください。')

    // 今度は成功する
    spy.mockRestore()
    await user.click(screen.getByRole('button', { name: /登山を始める/ }))

    expect(await screen.findByText(/山頂まで あと931m/)).toBeInTheDocument()
  })
})
