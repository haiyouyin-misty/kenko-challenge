/**
 * 月間カレンダーの並べ方（日曜始まり）の見張り（2026-09-14）。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P0 並べる位置が変わっても、**日付そのものは 1 日もずれない**
 * P0 ポイント・レポートの「週」（月曜〜日曜）は、表示の変更で動かない
 * P1 見出しは 日 月 火 水 木 金 土
 * P1 1 日が日曜なら左端、月曜なら 2 列目、土曜なら右端（見出しだけ並べ替えていない）
 * P1 28 / 29 / 30 / 31 日の月、うるう年、年またぎでも崩れない
 *
 * 曜日の答えは、アプリの関数ではなく **JavaScript の Date** から別に求めて比べる
 * （同じ関数どうしで比べると、まちがいも一緒に通ってしまうため）。
 */

import { describe, expect, it } from 'vitest'
import {
  buildCalendarMonthDays,
  CALENDAR_WEEK_START,
  CALENDAR_WEEKDAY_LABELS,
  endOfWeek,
  getCalendarColumn,
  getWeekKey,
  startOfWeek,
} from './date'

/** アプリの関数を使わずに曜日を出す（0 = 日曜） */
function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay()
}

/** アプリの関数を使わずに、その月の日付をすべて並べる */
function daysInMonth(year: number, month: number): string[] {
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return Array.from(
    { length: count },
    (_, i) => `${year}-${String(month).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`,
  )
}

describe('曜日の見出し', () => {
  it('日 月 火 水 木 金 土 の順', () => {
    expect(CALENDAR_WEEK_START).toBe(0)
    expect([...CALENDAR_WEEKDAY_LABELS]).toEqual(['日', '月', '火', '水', '木', '金', '土'])
  })
})

describe('月の日付の並べ方（日曜始まり）', () => {
  const months: [string, number, number][] = [
    ['1 日が日曜・28 日（2026年2月）', 2026, 2],
    ['1 日が月曜・30 日（2026年6月）', 2026, 6],
    ['1 日が土曜・31 日（2026年8月）', 2026, 8],
    ['うるう年の 2 月・29 日（2028年2月）', 2028, 2],
    ['うるう年でない 2 月（2027年2月）', 2027, 2],
    ['年末（2026年12月）', 2026, 12],
    ['年始（2027年1月）', 2027, 1],
    ['4 年に 1 度でも 100 年目はうるう年でない 2 月（2100年2月）', 2100, 2],
  ]

  for (const [label, year, month] of months) {
    it(label, () => {
      const expectedDays = daysInMonth(year, month)
      const grid = buildCalendarMonthDays(expectedDays[10]!)

      // 7 の倍数で、どの行も日曜から土曜
      expect(grid.length % 7).toBe(0)
      for (let row = 0; row < grid.length / 7; row += 1) {
        expect(weekdayOf(grid[row * 7]!), `${row + 1} 行目の左端が日曜でない`).toBe(0)
        expect(weekdayOf(grid[row * 7 + 6]!), `${row + 1} 行目の右端が土曜でない`).toBe(6)
      }

      // 日付は連続していて、その月の日が 1 日も欠けず・ずれずに並ぶ
      for (let i = 1; i < grid.length; i += 1) {
        const prev = Date.parse(`${grid[i - 1]}T00:00:00Z`)
        const next = Date.parse(`${grid[i]}T00:00:00Z`)
        expect(next - prev, `${grid[i - 1]} の次が ${grid[i]}`).toBe(86400000)
      }
      const inMonth = grid.filter((date) => date.startsWith(`${year}-${String(month).padStart(2, '0')}`))
      expect(inMonth).toEqual(expectedDays)

      // 1 日は「その曜日の列」にある（見出しだけ並べ替えたのではない）
      const firstIndex = grid.indexOf(expectedDays[0]!)
      expect(firstIndex % 7).toBe(weekdayOf(expectedDays[0]!))
      expect(getCalendarColumn(expectedDays[0]!)).toBe(weekdayOf(expectedDays[0]!))

      // 余計な行を足していない（1 行目に 1 日、最終行に末日がある）
      expect(firstIndex).toBeLessThan(7)
      expect(grid.indexOf(expectedDays[expectedDays.length - 1]!)).toBeGreaterThanOrEqual(grid.length - 7)
    })
  }

  it('1 日が日曜の月は左端から始まり、前の月の日を入れない', () => {
    const grid = buildCalendarMonthDays('2026-02-14')
    expect(grid[0]).toBe('2026-02-01')
    expect(grid).toHaveLength(28)
    expect(grid[27]).toBe('2026-02-28')
  })

  it('1 日が月曜の月は、左から 2 列目', () => {
    const grid = buildCalendarMonthDays('2026-06-20')
    expect(grid[0]).toBe('2026-05-31')
    expect(grid[1]).toBe('2026-06-01')
  })

  it('1 日が土曜の月は、右端（6 行になる）', () => {
    const grid = buildCalendarMonthDays('2026-08-19')
    expect(grid[0]).toBe('2026-07-26')
    expect(grid[6]).toBe('2026-08-01')
    expect(grid).toHaveLength(42)
    expect(grid[41]).toBe('2026-09-05')
  })

  it('うるう年の 2 月 29 日が入る', () => {
    expect(buildCalendarMonthDays('2028-02-01')).toContain('2028-02-29')
    expect(buildCalendarMonthDays('2027-02-01')).not.toContain('2027-02-29')
  })

  it('年をまたいでも、前の年の 12 月と次の年の 1 月でつながる', () => {
    const december = buildCalendarMonthDays('2026-12-31')
    expect(december[december.length - 1]).toBe('2027-01-02')
    const january = buildCalendarMonthDays('2027-01-01')
    expect(january[0]).toBe('2026-12-27')
  })

  it('月のどの日から作っても、同じ並びになる', () => {
    const fromFirst = buildCalendarMonthDays('2026-08-01')
    for (const day of ['2026-08-15', '2026-08-31']) {
      expect(buildCalendarMonthDays(day)).toEqual(fromFirst)
    }
  })
})

describe('【P0】ポイント・レポートの「週」は、月曜〜日曜のまま', () => {
  it('日曜日は、その前の月曜から始まる週に入る（カレンダーの並びとは別）', () => {
    // 2026-08-16 は日曜。カレンダーでは行の左端だが、数え方の週では最終日
    expect(weekdayOf('2026-08-16')).toBe(0)
    expect(startOfWeek('2026-08-16')).toBe('2026-08-10')
    expect(endOfWeek('2026-08-16')).toBe('2026-08-16')
    expect(weekdayOf(startOfWeek('2026-08-19'))).toBe(1)
  })

  it('週キー（甘いものの週ボーナスの鍵）も変わらない', () => {
    expect(getWeekKey('2026-08-10')).toBe(getWeekKey('2026-08-16'))
    expect(getWeekKey('2026-08-16')).not.toBe(getWeekKey('2026-08-17'))
  })
})
