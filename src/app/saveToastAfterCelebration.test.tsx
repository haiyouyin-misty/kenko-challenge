/**
 * 保存のお知らせは、バッジのお祝いを閉じてから出す（2026-12-02・ご本人の判断「アプリを直す」）。
 *
 * ── 何が困っていたか ────────────────────────────
 * 新しくバッジを取る保存では、お祝いと保存のお知らせ（「+10pt」など）が **同時に** 出ていた。
 * お知らせは保存したときから約 3 秒数えて消えるので、お祝いの文を読んでから閉じると、
 * お知らせは **もう消えていた**（審査用デモで実測。お祝いのあいだは後ろで暗く見えるだけ）。
 * 体験手順の「「やった！」で閉じると「+10pt」と「おかえりボーナス +5pt」が出ます」と合わず、
 * 母も「+10pt」を読めなかった。
 *
 * それまでの確認は自動操作の速さ（3 秒以内）でお祝いを閉じていたので、気づけなかった
 * （`docs/VERIFICATION_TRAPS.md` 罠 15）。だからここでは、**本当に 3 秒より長く待つ**。
 *
 * ── いまの形 ────────────────────────────────────
 *   - バッジを取った保存: お祝いを **すべて閉じてから** お知らせを出し、そこから数える
 *   - バッジの付かない保存（取り消しなど）: これまでどおりすぐ出て、約 3 秒で消える
 *
 * 実際の IndexedDB 実装（テストでは fake-indexeddb）を通して、画面から操作して確かめる。
 * 使うデータはすべて架空。
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, waitForElementToBeRemoved, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME } from '@/data/db'
import { getSaveConfirmation } from '@/domain/messages'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
})

type User = ReturnType<typeof userEvent.setup>

/** お知らせが消えるまで（`SaveToast` の 3,200ms）より長く待つ。人がお祝いの文を読むあいだ */
const LONGER_THAN_TOAST_MS = 3_600

/** 消えるのを待つときの上限（3,200ms に余裕を持たせる） */
const DISMISS_TIMEOUT_MS = 8_000

/** 保存できたときの言葉（どれが出るかは保存の番号で変わるので、全部集めておく） */
const SAVE_WORDS = [...new Set(Array.from({ length: 24 }, (_, seed) => getSaveConfirmation(seed)))]

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** 保存のお知らせ（`SaveToast`）。保存できたときの言葉で始まる role="status" */
function queryToast(): HTMLElement | null {
  return (
    screen
      .queryAllByRole('status')
      .find((element) => SAVE_WORDS.some((word) => (element.textContent ?? '').startsWith(word))) ??
    null
  )
}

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

describe('保存のお知らせは、バッジのお祝いを閉じてから出す', () => {
  it('保存できたときの言葉を集められている（下のテストが空振りしないための前提）', () => {
    expect(SAVE_WORDS.length).toBeGreaterThan(0)
  })

  it('お祝いを読んでいるあいだ（3 秒より長く）待ってから閉じても、閉じたあとに「+10pt」のお知らせが出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // はじめての記録なので、バッジのお祝いが出る
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByRole('dialog')

    // お祝いのあいだは、お知らせを出さない
    expect(queryToast()).toBeNull()

    // 人がお祝いの文を読むあいだ待つ。お祝いは開いたまま、お知らせもまだ出ない
    await wait(LONGER_THAN_TOAST_MS)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(queryToast()).toBeNull()

    await closeCelebrations(user)

    // 閉じたあとに、お知らせが出る（以前はここで、もう消えていた）
    await waitFor(() => {
      expect(queryToast()).not.toBeNull()
    })
    expect(within(queryToast() as HTMLElement).getByText('+10pt')).toBeInTheDocument()
  }, 30_000)

  it('まとめて取ったときは、最後のお祝いを閉じるまでお知らせを出さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 1 回の保存で「はじめの一歩」と「はじめての達成」が同時に付く
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    const first = await screen.findByRole('dialog')
    expect(within(first).getByText(/1 \/ \d+ 個目/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'やった！' }))

    // 2 つ目のお祝いのあいだも、まだ出さない
    const second = await screen.findByRole('dialog')
    expect(within(second).getByText(/2 \/ \d+ 個目/)).toBeInTheDocument()
    expect(queryToast()).toBeNull()

    await closeCelebrations(user)

    await waitFor(() => {
      expect(queryToast()).not.toBeNull()
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('お祝いを閉じたあとのお知らせは、約 3 秒で消える。バッジの付かない保存（取り消し）は、これまでどおりすぐ出て消える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByRole('dialog')
    await closeCelebrations(user)

    // 閉じてから出たお知らせも、出しっぱなしにはしない
    await waitFor(() => {
      expect(queryToast()).not.toBeNull()
    })
    await waitForElementToBeRemoved(() => queryToast(), { timeout: DISMISS_TIMEOUT_MS })

    // 取り消し（同じボタンをもう一度）。新しいバッジは付かないので、お祝いは出ず、お知らせがすぐ出る
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await waitFor(() => {
      expect(queryToast()).not.toBeNull()
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await waitForElementToBeRemoved(() => queryToast(), { timeout: DISMISS_TIMEOUT_MS })
  }, 30_000)
})
