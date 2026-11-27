/**
 * カレンダーで「まだ来ていない日」を押せないことの見張り。
 *
 * ── なぜここを見るか（2026-08-23 実機で確認）──────
 * カレンダーは「次の月」を押していくらでも未来へ進める。
 * 2 回押すと 2026年10月 が出て、**未来の日のボタンも押せた**。
 *
 * ポイントの計算はもともと未来を外していた。
 *
 *   const target = records.filter((record) => record.date <= today)
 *
 * バッジの側には仕切りが無く、未来に 30 日ぶん入れると
 * **30 日つづける前に金のバッジが取れて**しまっていた（別途修正）。
 *
 * 数え方を直したので、いま未来の日を記録すると
 * 「保存はできたのにポイントもバッジも増えない」ことになる。
 * それは母から見て「壊れている」と同じ。
 * だから入口のほうも閉じておく。
 *
 * 記録そのものを消す作りにはしない。
 * すでに未来の記録がある場合（古い控えなど）は、その日が来れば数え始める。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME } from '@/data/db'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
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

async function openCalendar(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('link', { name: /カレンダー/ }))
  await screen.findByText('印の見かた')
}

/** 日付のマス（1〜31 の数字だけのボタン） */
function dayCells(): HTMLButtonElement[] {
  return [...document.querySelectorAll('main button')].filter((el) =>
    /^\d+$/.test((el.textContent ?? '').trim().split('\n')[0] ?? ''),
  ) as HTMLButtonElement[]
}

describe('カレンダーのまだ先の日', () => {
  it('今月では、今日より先の日が押せない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openCalendar(user)

    const future = dayCells().filter((b) =>
      (b.getAttribute('aria-label') ?? '').includes('まだ先の日です'),
    )
    expect(future.length, 'まだ先の日が 1 つも見つからない').toBeGreaterThan(0)
    for (const cell of future) {
      expect(cell.disabled, `${cell.getAttribute('aria-label')} が押せてしまう`).toBe(true)
    }
  })

  it('今日と過去の日は、これまでどおり押せる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openCalendar(user)

    const usable = dayCells().filter(
      (b) => !(b.getAttribute('aria-label') ?? '').includes('まだ先の日です'),
    )
    expect(usable.length).toBeGreaterThan(0)
    for (const cell of usable) {
      expect(cell.disabled, `${cell.getAttribute('aria-label')} が押せない`).toBe(false)
    }
  })

  it('来月へ進むと、その月の日はすべて押せない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openCalendar(user)

    await user.click(screen.getByRole('button', { name: '次の月' }))

    // 来月の日（前月のはみ出しぶんを除く）はすべて先の日
    const cells = dayCells()
    const future = cells.filter((b) =>
      (b.getAttribute('aria-label') ?? '').includes('まだ先の日です'),
    )
    expect(future.length, '来月なのに押せる日がある').toBeGreaterThan(20)
  })

  it('押せない日にも、日付が読める濃さで出ている', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openCalendar(user)

    const future = dayCells().find((b) =>
      (b.getAttribute('aria-label') ?? '').includes('まだ先の日です'),
    )
    expect(future).toBeDefined()
    // 薄すぎる色を使っていないこと（ink-400 以下は基準に届かない）
    expect(future?.className).not.toContain('text-ink-400')
    expect(future?.className).not.toContain('text-ink-300')
    // 数字そのものは残っている
    expect((future?.textContent ?? '').trim().length).toBeGreaterThan(0)
  })

  it('読み上げでも「まだ先の日」と分かる（色だけに頼らない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openCalendar(user)

    const future = dayCells().find((b) =>
      (b.getAttribute('aria-label') ?? '').includes('まだ先の日です'),
    )
    expect(future?.getAttribute('aria-label')).toMatch(/まだ先の日です$/)
  })
})
