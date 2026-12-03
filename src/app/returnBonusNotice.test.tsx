/**
 * おかえりボーナスを、運動のポイントと分けて知らせる（2026-12-01・ご本人の指示）。
 *
 * ── 何が困っていたか ────────────────────────────
 * 休み明けの日に「ウォーキング 30分」を押すと、お知らせは「+15pt」の 1 つだけだった。
 * 運動の +10pt とおかえりボーナスの +5pt が合わさっていて、
 * **戻ってきたこと自体に点が付いた** ことが伝わりにくかった。
 *
 * ── いまの形 ────────────────────────────────────
 *   - 保存のお知らせ: 「+10pt」と「おかえりボーナス +5pt」を別々に出す
 *   - ホーム: その日のあいだ「おかえりボーナス +5pt」の知らせが残る
 *     （保存のお知らせは数秒で消えるため）
 *   - おかえりバッジのお祝いが出るときは、保存のお知らせはお祝いを閉じてから出る
 *     （2026-12-02。同時に出すと、お知らせがお祝いの後ろで消えていた・`saveToastAfterCelebration.test.tsx`）
 *   - 合計（今日のポイント）は 15pt のまま。見せ方を分けるだけ
 *
 * 実際の IndexedDB 実装（テストでは fake-indexeddb）を通して、画面から操作して確かめる。
 * 使うデータはすべて架空。
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME } from '@/data/db'
import { addDays, todayJst } from '@/domain/date'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
})

type User = ReturnType<typeof userEvent.setup>

const BONUS_TEXT = 'おかえりボーナス +5pt'

/** 初回セットアップを終わらせてホームまで進む */
async function completeOnboarding(user: User) {
  await screen.findByText('健康チャレンジ')
  await user.type(screen.getByLabelText('なんとお呼びしますか？'), 'テスト太郎')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('はじめは、この4つから')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('目標にする日はありますか？')
  await user.click(screen.getByRole('button', { name: '今日から始める' }))
  await screen.findByText(/テスト太郎さん/)
}

/** 出ているバッジのお祝いを、すべて閉じる */
async function closeCelebrations(user: User) {
  for (let count = 0; count < 20; count += 1) {
    const button = screen.queryByRole('button', { name: 'やった！' })
    if (!button) return
    await user.click(button)
  }
  throw new Error('お祝いが閉じきれませんでした')
}

/** 何日か前に「ウォーキング 30分」を記録して、ホームへ戻る（お休みを挟んだ状態にする） */
async function recordPastDay(user: User, daysAgo: number) {
  const date = addDays(todayJst(), -daysAgo)
  window.history.pushState({}, '', `/record/${date}`)
  window.dispatchEvent(new PopStateEvent('popstate'))
  await screen.findByText('この日の記録')
  /* 時間ボタンは押した瞬間に保存される（2026-12-03・ホームと同じ）。
     はじめての記録なので、この画面のうちに「はじめの一歩」などのお祝いが出る */
  await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
  await screen.findByRole('button', { name: 'やった！' })
  await closeCelebrations(user)
  // 下のボタンを押さず「もどる」で離れても、運動は保存されたまま
  await user.click(screen.getByRole('button', { name: 'もどる' }))
  await screen.findByText('今日のミッション')
}

/** 保存のお知らせ（role="status"）の中にあるか */
function inToast(element: HTMLElement): boolean {
  return element.closest('[role="status"]') !== null
}

describe('おかえりボーナスを、運動のポイントと分けて知らせる', () => {
  it('休み明けの日に記録すると、お知らせは「+10pt」と「おかえりボーナス +5pt」に分かれ、ホームにも知らせが出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordPastDay(user, 6)

    // 記録する前: 迎える言葉は出るが、ボーナスの知らせはまだ無い（まだ付いていない）
    expect(await screen.findByText(/6日ぶりです/)).toBeInTheDocument()
    expect(screen.queryAllByText(BONUS_TEXT)).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))

    // おかえりバッジのお祝いが先に出る（今回の操作で初めて取れたため）
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('おかえりバッジ')).toBeInTheDocument()

    // お祝いのあいだは、保存のお知らせはまだ出さない（2026-12-02。お祝いを閉じてから出す）
    expect(screen.queryAllByText(BONUS_TEXT).filter(inToast)).toHaveLength(0)

    await closeCelebrations(user)

    // 保存のお知らせ: +10pt と、おかえりボーナス +5pt を別々に出す。+15pt とは出さない
    await waitFor(() => {
      expect(screen.getAllByText(BONUS_TEXT).filter(inToast)).toHaveLength(1)
    })
    const matches = screen.getAllByText(BONUS_TEXT)
    const toast = matches.filter(inToast)[0].closest('[role="status"]') as HTMLElement
    expect(within(toast).getByText('+10pt')).toBeInTheDocument()
    expect(within(toast).queryByText('+15pt')).not.toBeInTheDocument()

    // ホームにも、お知らせとは別の知らせが出る
    expect(matches.filter((element) => !inToast(element))).toHaveLength(1)
    expect(screen.getByText(/戻ってきたことが素晴らしいです/)).toBeInTheDocument()

    // 合計は 15pt のまま（見せ方を分けるだけ）
    const pointsCard = screen.getByText('今日のポイント').closest('section') as HTMLElement
    expect(within(pointsCard).getByText('15pt')).toBeInTheDocument()
  })

  it('開き直しても（保存のお知らせが無くても）、その日のあいだはホームに知らせが残る', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<App />)
    await completeOnboarding(user)
    await recordPastDay(user, 3)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByRole('dialog')
    await closeCelebrations(user)

    unmount()
    await closeDB()
    render(<App />)
    await screen.findByText('今日のミッション')

    const again = await screen.findAllByText(BONUS_TEXT)
    expect(again).toHaveLength(1)
    expect(inToast(again[0])).toBe(false)
  })

  it('同じボタンをもう一度押して取り消すと、ボーナスが外れ、ホームの知らせも消える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordPastDay(user, 4)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByRole('dialog')
    await closeCelebrations(user)
    await waitFor(() => {
      expect(screen.getAllByText(BONUS_TEXT).filter((element) => !inToast(element))).toHaveLength(1)
    })

    // 取り消し（今日の運動は 0 分になり、休み明けの日ではなくなる）
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))

    await waitFor(() => {
      expect(screen.queryAllByText(BONUS_TEXT)).toHaveLength(0)
    })
  })

  it('休み明けでない日は、おかえりボーナスの知らせを出さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('✓ ウォーキング達成！')
    await screen.findByRole('dialog')
    await closeCelebrations(user)

    expect(screen.queryByText(/おかえりボーナス/)).not.toBeInTheDocument()
  })
})
