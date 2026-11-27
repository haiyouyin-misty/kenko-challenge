/**
 * 甘いものの週次集計。
 *
 * 週は月曜日〜日曜日。食べたこと自体を責める表現は使わない。
 */

import type { BusinessDate } from './date'
import { endOfWeek, startOfWeek } from './date'
import type { DayRecord } from './types'

/** 1 週間に楽しめる回数の目安 */
export const WEEKLY_SWEETS_LIMIT = 2

type SweetsFields = Pick<DayRecord, 'date' | 'ateSweets'>

/** 指定日を含む週（月〜日）に甘いものを食べた日数 */
export function getWeeklySweetCount(
  records: readonly SweetsFields[],
  dateInWeek: BusinessDate,
): number {
  const from = startOfWeek(dateInWeek)
  const to = endOfWeek(dateInWeek)
  return records.filter(
    (record) => record.ateSweets && record.date >= from && record.date <= to,
  ).length
}

/** 目安の範囲内か */
export function isWithinWeeklySweetLimit(count: number): boolean {
  return count <= WEEKLY_SWEETS_LIMIT
}

/** あと何回楽しめるか（超過していても負数にはしない） */
export function getRemainingSweets(count: number): number {
  return Math.max(0, WEEKLY_SWEETS_LIMIT - count)
}

/**
 * 今週の状況を伝える文言。
 * 目安を超えた週も、責めずに次の週へつなげる言い方にする。
 */
export function getSweetsMessage(count: number): string {
  if (count <= 0) return '🍰 今週はあと2回楽しめます'
  if (count === 1) return '🍰 あと1回楽しめます'
  if (count === 2) return '🍰 今週分を上手に楽しめました'
  return '今週は少し多めでした。来週また整えていきましょう'
}
