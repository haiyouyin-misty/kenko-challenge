/**
 * 同じ 1 日を、2 つの画面から書いたときの見張り。
 *
 * ── なぜ必要か ──────────────────────────────────
 * 今日の記録は 2 か所から書ける。
 *
 *   ホーム            … 運動の分数と甘いものを、押すだけで
 *   くわしい記録画面  … 体調・痛み・体重・メモ・すごし方も
 *
 * くわしい記録画面は「その日の記録ぜんぶ」を保存する形なので、
 * ホームで入れた運動の分数を **持たずに保存すると消えてしまう**。
 * 母にとっては「さっき押したのに消えた」になり、いちばん困る壊れ方。
 *
 * 逆向き（くわしい記録画面 → ホーム）も同じ。
 *
 * データ層では混ぜ合わせるようにしてあるが、
 * **画面をまたいだ通しの検査が無かった**ので、ここで固定する。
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

async function dismissCelebrations(user: ReturnType<typeof userEvent.setup>) {
  for (let i = 0; i < 8; i += 1) {
    const close = screen.queryByRole('button', { name: 'やった！' })
    if (!close) break
    await user.click(close)
  }
}

async function pressOnHome(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole('button', { name }))
  await waitFor(() => {
    expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true')
  })
  await dismissCelebrations(user)
}

async function openDetail(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('link', { name: /今日の記録をくわしく書く/ }))
  await screen.findByRole('heading', { name: '今日の記録' })
}

async function saveDetail(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: '今日を記録する' }))
  await screen.findByText('今日のミッション')
  await dismissCelebrations(user)
}

describe('ホームで入れた運動が、くわしい記録の保存で消えない', () => {
  it('メモだけ書いて保存しても、運動は残る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await pressOnHome(user, 'ウォーキング 30分')

    await openDetail(user)
    await user.type(screen.getByLabelText('ひとことメモ'), '今日はよく歩けた')
    await saveDetail(user)

    // ホームに戻って、運動が残っていること
    expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('3 種目すべて入れてから、体調だけ書いても全部残る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await pressOnHome(user, 'ウォーキング 30分')
    await pressOnHome(user, 'トランポリン 30分')
    await pressOnHome(user, 'ダンベルトレーニング 30分')

    await openDetail(user)
    await user.click(screen.getByRole('button', { name: /とても良い/ }))
    await saveDetail(user)

    for (const name of [
      'ウォーキング 30分',
      'トランポリン 30分',
      'ダンベルトレーニング 30分',
    ]) {
      expect(screen.getByRole('button', { name }), name).toHaveAttribute(
        'aria-pressed',
        'true',
      )
    }
  })

  it('ポイントも減らない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await pressOnHome(user, 'ウォーキング 30分')
    await pressOnHome(user, 'トランポリン 30分')

    // ウォーキング10 + トランポリン10 + 両方ボーナス5 = 25pt
    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('ためたポイント')
    const before = document.body.textContent ?? ''
    expect(before).toMatch(/25pt/)

    await user.click(screen.getByRole('link', { name: /ホーム/ }))
    await screen.findByText('今日のミッション')
    await openDetail(user)
    await user.type(screen.getByLabelText('ひとことメモ'), 'メモ')
    await saveDetail(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('ためたポイント')
    expect(document.body.textContent ?? '').toMatch(/25pt/)
  })

  it('くわしい記録画面に、ホームで入れた分数が出ている', async () => {
    // 出ていなければ、本人は「入っていない」と思って押し直す
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await pressOnHome(user, 'ウォーキング 20分')
    await openDetail(user)

    expect(screen.getByRole('button', { name: 'ウォーキング 20分' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })
})

describe('くわしい記録で入れた内容が、ホームの操作で消えない', () => {
  it('体重とメモを書いたあと、ホームで運動を押しても残る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openDetail(user)
    await user.type(screen.getByLabelText('ひとことメモ'), 'よく眠れました')
    await user.type(screen.getByLabelText('はかった日だけで大丈夫です'), '61.5')
    await saveDetail(user)

    await pressOnHome(user, 'ウォーキング 30分')

    // 書いた内容が残っていること
    await openDetail(user)
    expect(screen.getByLabelText('ひとことメモ')).toHaveValue('よく眠れました')
    expect(screen.getByLabelText('はかった日だけで大丈夫です')).toHaveValue(61.5)
  })

  it('痛みの記録も、ホームの操作で消えない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openDetail(user)
    await user.click(screen.getByRole('button', { name: 'ある' }))
    await saveDetail(user)

    // 休むよう伝える案内が出ている
    expect(screen.getByText('今日は無理せず休みましょう')).toBeInTheDocument()

    await pressOnHome(user, 'ウォーキング 30分')

    // 押しても、痛みの記録は消えない（案内も出たまま）
    expect(screen.getByText('今日は無理せず休みましょう')).toBeInTheDocument()
  })

  it('甘いものの記録も、両方の画面で食い違わない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: '食べた' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '食べた' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
    })
    await dismissCelebrations(user)

    await openDetail(user)
    // くわしい記録画面でも「食べた」が選ばれている
    const sweets = screen.getAllByRole('button', { name: /食べた/ })
    expect(sweets.some((button) => button.getAttribute('aria-pressed') === 'true')).toBe(
      true,
    )
  })
})
