/**
 * 目標に届かなかった日を、ゼロ扱いしないことの見張り（CLAUDE.md §1）。
 *
 * ── なぜ必要か ──────────────────────────────────
 * 「30分未満をゼロ扱いしない（『20分積み重ねました』）」と決めてある。
 * これは、このアプリでいちばん大事な考え方のひとつ。
 * 完璧にできた日だけを認めると、続かない。
 *
 * ところがカレンダーでは、**目標に届いた日にしか印が付いていなかった**。
 * 20分 歩いた日は、何もしなかった日と見分けが付かない。
 * 月を眺めたときに、積み重ねが無かったことになってしまう。
 *
 * 読み上げ用の説明は以前から「少し運動」と言っていたので、
 * **目に見える印のほうだけが取り残されていた**。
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

/** 20分だけ歩く（目標 30分 には届かない） */
async function walkTwentyMinutes(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'ウォーキング 20分' }))
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'ウォーキング 20分' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })
  await dismissCelebrations(user)
}

describe('目標に届かなかった日', () => {
  it('ホームでは、積み重ねた分を数えて伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await walkTwentyMinutes(user)

    // 「20分 積み重ねました」。0 扱いにも、責める言い方にもしない。
    // 保存の知らせにも同じ言葉が出るので、1 つ以上あればよい。
    expect(screen.getAllByText(/20分 積み重ねました/).length).toBeGreaterThan(0)
  })

  it('カレンダーで、何もしなかった日と見分けが付く', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await walkTwentyMinutes(user)

    await user.click(screen.getByRole('link', { name: /カレンダー/ }))
    await screen.findByText('印の見かた')

    // 今日のマスに「少し運動」が読み取れること
    const todayCell = screen
      .getAllByRole('button')
      .find((button) => /少し運動/.test(button.getAttribute('aria-label') ?? ''))
    expect(todayCell, 'カレンダーに「少し運動」の日が無い').toBeTruthy()

    // 目に見える印も付いていること（読み上げだけでは足りない）
    expect(todayCell!.textContent).toContain('🌱')
  })

  it('印の見かたに、その説明がある', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /カレンダー/ }))
    await screen.findByText('印の見かた')

    expect(
      screen.getByText(/少し積み重ねた日（目標まで届かなくても）/),
    ).toBeInTheDocument()
  })

  it('責める言い方をしない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await walkTwentyMinutes(user)

    await user.click(screen.getByRole('link', { name: /カレンダー/ }))
    await screen.findByText('印の見かた')

    const body = document.body.textContent ?? ''
    for (const word of ['失敗', '未達成', '足りません', 'ダメ']) {
      expect(body, `「${word}」が出ている`).not.toContain(word)
    }
  })
})

describe('目標に届いた日と、混ざらないこと', () => {
  it('届いた日は運動の印が付き、少しの印は付かない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
    })
    await dismissCelebrations(user)

    await user.click(screen.getByRole('link', { name: /カレンダー/ }))
    await screen.findByText('印の見かた')

    const achieved = screen
      .getAllByRole('button')
      .find((button) => /ウォーキング達成/.test(button.getAttribute('aria-label') ?? ''))
    expect(achieved, '達成の日が見つからない').toBeTruthy()

    // 達成の日に「少し」の印は要らない
    expect(achieved!.textContent).not.toContain('🌱')
    expect(achieved!.textContent).toContain('🚶')
  })

  it('何も記録していない日には、何の印も付かない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /カレンダー/ }))
    await screen.findByText('印の見かた')

    const empty = screen
      .getAllByRole('button')
      .filter((button) => /記録なし/.test(button.getAttribute('aria-label') ?? ''))
    expect(empty.length, '記録なしの日が 1 つも無い').toBeGreaterThan(0)
    for (const cell of empty) {
      expect(cell.textContent).not.toContain('🌱')
    }
  })
})
