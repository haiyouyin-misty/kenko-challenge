/**
 * レポート画面の「いま続けて」（2026-11-26）。
 *
 * ── ここで守りたいこと ──────────────────────────
 * 連続が途切れた日（＝いま続いている日数が 0）に「0日」と出さない。
 * ホーム（`formatStreakDisplay`）と同じく「今日から」と出す。
 * 戻ってきた人に「ふりだしに戻った」と突きつけないため（CLAUDE.md §1）。
 *
 * それまではホームだけが「今日から」で、レポートは `${日数}日` をそのまま出しており、
 * 休んだあとにレポートを開くと「いま続けて 0日」と表示されていた。
 *
 * テストの「今日」は 2026-08-19（水）に固定してある（src/test/setup.ts）。
 * 使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME, getDB } from '@/data/db'

/** 今日（2026-08-19）から 3 日前。この日だけ記録すると、連続は途切れている */
const THREE_DAYS_AGO = '2026-08-16'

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
  await user.type(screen.getByLabelText('なんとお呼びしますか？'), 'テスト花子')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('はじめは、この4つから')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('目標にする日はありますか？')
  await user.click(screen.getByRole('button', { name: '今日から始める' }))
  await screen.findByText(/テスト花子さん/)
}

function go(path: string) {
  window.history.pushState({}, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

async function closeCelebrations(user: ReturnType<typeof userEvent.setup>) {
  for (let i = 0; i < 8; i += 1) {
    const close = screen.queryByRole('button', { name: 'やった！' })
    if (!close) break
    await user.click(close)
  }
}

async function countDayRecords(): Promise<number> {
  const db = await getDB()
  return (await db.getAll('dayRecords')).length
}

/** レポートを開いて、「いま続けて」「いちばん長く」の値を読む */
async function readStreaksOnReport(): Promise<{ current: string; longest: string }> {
  go('/report')
  await screen.findByRole('heading', { level: 1, name: '今週のまとめ' })
  const valueOf = (label: string) => {
    const term = screen.getByText(label)
    return term.parentElement?.querySelector('dd')?.textContent ?? ''
  }
  return { current: valueOf('いま続けて'), longest: valueOf('いちばん長く') }
}

describe('レポートの「いま続けて」', () => {
  it('休んで連続が途切れたあとは「0日」ではなく「今日から」と出す', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 3 日前だけ記録する（そのあとの 2 日と今日は記録なし＝連続は途切れている）
    go(`/record/${THREE_DAYS_AGO}`)
    await screen.findByRole('button', { name: 'この日を記録する' })
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await user.click(screen.getByRole('button', { name: 'この日を記録する' }))
    await waitFor(async () => expect(await countDayRecords()).toBe(1))
    await closeCelebrations(user)

    const streaks = await readStreaksOnReport()
    expect(streaks.current, '途切れた日に「0日」と出している').toBe('今日から')
    // 記録そのものは消えていない（いちばん長い記録は 1 日のまま）
    expect(streaks.longest).toBe('1日')
  }, 60000)

  it('記録が 1 件も無いときも「今日から」と出す', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const streaks = await readStreaksOnReport()
    expect(streaks.current).toBe('今日から')
  }, 60000)

  it('今日記録したら、日数で出す（「今日から」のままにしない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    go('/')
    const walking = await screen.findByRole('button', { name: 'ウォーキング 30分' })
    await user.click(walking)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    )
    await waitFor(async () => expect(await countDayRecords()).toBe(1))
    await closeCelebrations(user)

    const streaks = await readStreaksOnReport()
    expect(streaks.current).toBe('1日')
  }, 60000)
})
