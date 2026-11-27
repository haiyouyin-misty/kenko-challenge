/**
 * カレンダーが日曜始まりであることを、画面から確かめるテスト（2026-09-14）。
 * 2026-09-20 に 2 人分のカレンダーへ増えたので、**2 つとも** 見る。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P0 記録の印は、並びを変えたあとも **その日のマス** に出る
 * P0 カレンダーを見る・月を切り替えるだけでは、保存庫に何も書かない
 * P1 見出しは 日 月 火 水 木 金 土（2 人分とも）
 * P1 1 日の位置も見出しと合っている（2 人分とも）
 *
 * テストの「今日」は 2026-08-19（水）に固定してある（src/test/setup.ts）。
 * 使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME, getDB } from '@/data/db'
import { DEFAULT_PERSON_NAMES } from '@/domain/person'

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

/** その人のカレンダー（見出しの名前で探す） */
function calendarOf(personName: string): HTMLElement {
  return screen.getByRole('region', { name: personName })
}

/** その人のカレンダーの日付のマス（左上から順に） */
function dayCells(personName: string): HTMLElement[] {
  return within(calendarOf(personName))
    .getAllByRole('button')
    .filter((button) =>
      new RegExp(`^${personName} \\d{2}月\\d{1,2}日`).test(
        button.getAttribute('aria-label') ?? '',
      ),
    )
}

function cellIndex(personName: string, label: RegExp): number {
  return dayCells(personName).findIndex((cell) =>
    label.test(cell.getAttribute('aria-label') ?? ''),
  )
}

async function snapshotAllStores(): Promise<Record<string, unknown[]>> {
  const db = await getDB()
  const out: Record<string, unknown[]> = {}
  for (const name of Array.from(db.objectStoreNames)) {
    const rows = (await db.getAll(name as never)) as unknown[]
    out[name] = rows
      .map((row) => JSON.parse(JSON.stringify(row)) as unknown)
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  }
  return out
}

describe('カレンダーは日曜始まり', () => {
  it('2 人分とも、見出しが 日 月 火 水 木 金 土 で、1 日が見出しどおりの列にある', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    go('/calendar')
    await screen.findByRole('heading', { level: 1, name: 'カレンダー' })

    for (const personName of [DEFAULT_PERSON_NAMES.mother, DEFAULT_PERSON_NAMES.son]) {
      const headers = within(calendarOf(personName))
        .getAllByText(/^[日月火水木金土]$/)
        .map((el) => el.textContent)
      expect(headers, personName).toEqual(['日', '月', '火', '水', '木', '金', '土'])

      // 2026年8月1日は土曜 → 右端（7 列目）。左上は 7月26日（日）
      expect(cellIndex(personName, /07月26日/), personName).toBe(0)
      expect(cellIndex(personName, /08月1日/), personName).toBe(6)
      // 今日（8月19日・水）は 4 列目
      expect(cellIndex(personName, /08月19日/) % 7, personName).toBe(3)
      expect(dayCells(personName).length % 7, personName).toBe(0)
    }
  })

  it('月を切り替えると 2 人分とも動き、1 日の列が曜日と合う', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    go('/calendar')
    await screen.findByRole('heading', { level: 1, name: 'カレンダー' })

    // 2026年9月1日は火曜 → 3 列目
    await user.click(screen.getByRole('button', { name: '次の月' }))
    await screen.findByText('2026年9月')
    expect(cellIndex(DEFAULT_PERSON_NAMES.mother, /09月1日/)).toBe(2)
    expect(cellIndex(DEFAULT_PERSON_NAMES.son, /09月1日/)).toBe(2)

    // 2026年7月1日は水曜 → 4 列目（2 回戻る）
    await user.click(screen.getByRole('button', { name: '前の月' }))
    await screen.findByText('2026年8月')
    await user.click(screen.getByRole('button', { name: '前の月' }))
    await screen.findByText('2026年7月')
    expect(cellIndex(DEFAULT_PERSON_NAMES.mother, /07月1日/)).toBe(3)
    expect(cellIndex(DEFAULT_PERSON_NAMES.son, /07月1日/)).toBe(3)
    expect(
      cellIndex(DEFAULT_PERSON_NAMES.mother, /07月31日/),
    ).toBeGreaterThanOrEqual(dayCells(DEFAULT_PERSON_NAMES.mother).length - 7)
  })

  it('【P0】記録の印は、並びを変えたあとも同じ日のマスに出る。見るだけでは何も書かない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 今日（8月19日）にウォーキングを記録する
    const walking = await screen.findByRole('button', { name: 'ウォーキング 30分' })
    await user.click(walking)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    )
    for (let i = 0; i < 8; i += 1) {
      const close = screen.queryByRole('button', { name: 'やった！' })
      if (!close) break
      await user.click(close)
    }

    const before = await snapshotAllStores()
    expect(before.dayRecords!.length, '前提: 記録が 1 件ある').toBe(1)

    go('/calendar')
    await screen.findByRole('heading', { level: 1, name: 'カレンダー' })
    const cells = dayCells(DEFAULT_PERSON_NAMES.mother)
    const today = cells[cellIndex(DEFAULT_PERSON_NAMES.mother, /08月19日/)]!
    expect(today.getAttribute('aria-label')).toContain('ウォーキング達成')
    expect(today).toHaveAttribute('aria-current', 'date')
    // 前後の日には出ない
    expect(
      cells[cellIndex(DEFAULT_PERSON_NAMES.mother, /08月18日/)]!.getAttribute('aria-label'),
    ).toContain('記録なし')
    expect(
      cells[cellIndex(DEFAULT_PERSON_NAMES.mother, /08月20日/)]!.getAttribute('aria-label'),
    ).not.toContain('ウォーキング')

    // 2 人目のカレンダーには出ない（1 人目の記録が混ざらない）
    const sonToday = dayCells(DEFAULT_PERSON_NAMES.son)[
      cellIndex(DEFAULT_PERSON_NAMES.son, /08月19日/)
    ]!
    expect(sonToday.getAttribute('aria-label')).toContain('記録なし')

    await user.click(screen.getByRole('button', { name: '次の月' }))
    await screen.findByText('2026年9月')
    await user.click(screen.getByRole('button', { name: '前の月' }))
    await screen.findByText('2026年8月')

    expect(await snapshotAllStores(), 'カレンダーを見ただけで保存庫が変わった').toEqual(before)
  }, 30000)
})
