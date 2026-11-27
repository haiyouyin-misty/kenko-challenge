/**
 * 体重の推移。
 *
 * 任意の記録であり、毎日入力を求めない。
 * 短期の増減を問題として扱わず、ならした線（移動平均）を併せて示す。
 */

import type { BusinessDate } from './date'
import { addDays, differenceInDays } from './date'
import type { DayRecord } from './types'

/** 移動平均をとる日数 */
export const MOVING_AVERAGE_WINDOW_DAYS = 7

/** 移動平均を出すために必要な、窓の中の最低記録数 */
const MIN_POINTS_FOR_AVERAGE = 2

export interface WeightPoint {
  date: BusinessDate
  weight: number
  /** 直近7日間の平均。記録が少ない期間は null。 */
  movingAverage: number | null
}

type WeightFields = Pick<DayRecord, 'date' | 'weight'>

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

/** 体重が記録された日だけを、日付順に取り出す */
export function getWeightEntries(
  records: readonly WeightFields[],
): { date: BusinessDate; weight: number }[] {
  return records
    .filter((record): record is WeightFields & { weight: number } => record.weight !== null)
    .map((record) => ({ date: record.date, weight: record.weight }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

/**
 * グラフ用の系列。
 * 移動平均は「その日から遡って7日間（当日を含む）」に記録された体重の平均。
 * 毎日は測らない前提なので、日数ではなく実際に記録がある点だけで平均する。
 */
export function buildWeightSeries(
  records: readonly WeightFields[],
  windowDays: number = MOVING_AVERAGE_WINDOW_DAYS,
): WeightPoint[] {
  const entries = getWeightEntries(records)

  return entries.map((entry) => {
    const windowStart = addDays(entry.date, -(windowDays - 1))
    const inWindow = entries.filter(
      (candidate) => candidate.date >= windowStart && candidate.date <= entry.date,
    )

    const movingAverage =
      inWindow.length >= MIN_POINTS_FOR_AVERAGE
        ? round1(
            inWindow.reduce((sum, candidate) => sum + candidate.weight, 0) / inWindow.length,
          )
        : null

    return { date: entry.date, weight: entry.weight, movingAverage }
  })
}

/** 最新の体重記録 */
export function getLatestWeight(
  records: readonly WeightFields[],
): { date: BusinessDate; weight: number } | null {
  const entries = getWeightEntries(records)
  return entries[entries.length - 1] ?? null
}

/** 最初の体重記録 */
export function getFirstWeight(
  records: readonly WeightFields[],
): { date: BusinessDate; weight: number } | null {
  return getWeightEntries(records)[0] ?? null
}

/**
 * 期間内の変化量。減っていれば負数。
 * 記録が 2 件未満なら null（1 点だけで増減を語らない）。
 */
export function getWeightChange(
  records: readonly WeightFields[],
  from?: BusinessDate,
  to?: BusinessDate,
): number | null {
  const entries = getWeightEntries(records).filter(
    (entry) => (!from || entry.date >= from) && (!to || entry.date <= to),
  )
  if (entries.length < 2) return null
  return round1(entries[entries.length - 1].weight - entries[0].weight)
}

/** 入力値の妥当性。極端な値を保存しないための最低限のチェック。 */
export function validateWeight(value: number): string | null {
  if (!Number.isFinite(value)) return '体重を入力してください'
  if (value < 20) return '体重の値を確認してください'
  if (value > 300) return '体重の値を確認してください'
  return null
}

/**
 * 体重の表示文言。
 * 増減を評価せず、記録できたこと自体を認める。
 */
export function formatWeightSummary(records: readonly WeightFields[]): string {
  const latest = getLatestWeight(records)
  if (!latest) return 'まだ体重の記録はありません'

  const entries = getWeightEntries(records)
  if (entries.length < 2) return `${latest.weight}kg を記録しました`

  return `${latest.weight}kg（${entries.length}回 記録しています）`
}

/**
 * 体重の変化量の表示文言。
 *
 * 増減を **評価しない**。「太りました」「増えてしまいました」等は使わず、
 * 数値だけを淡々と示す。体重は複数ある指標のひとつであり、
 * これ単独で良し悪しを判断させない。
 *
 * 記録が 2 件未満のときは null を返し、画面には何も出さない。
 */
export function formatWeightChange(change: number | null): string | null {
  if (change === null) return null
  if (change === 0) return '変わっていません'
  return change < 0 ? `${change}kg` : `+${change}kg`
}

/** グラフの縦軸の範囲。値の変化が小さくても見やすくする。 */
export function getWeightChartDomain(
  series: readonly WeightPoint[],
  padding = 1,
): [number, number] | null {
  if (series.length === 0) return null
  const values = series.map((point) => point.weight)
  const min = Math.min(...values)
  const max = Math.max(...values)
  // 変化が小さいときに折れ線が極端に見えないよう、最低 2kg の幅を確保する
  if (max - min < 2) {
    const center = (max + min) / 2
    return [round1(center - 1 - padding), round1(center + 1 + padding)]
  }
  return [round1(min - padding), round1(max + padding)]
}

/** 記録が何日続いているか（体重をつけた日数） */
export function countWeightRecords(records: readonly WeightFields[]): number {
  return getWeightEntries(records).length
}

/** 直近 n 日以内に体重を記録したか */
export function hasRecentWeight(
  records: readonly WeightFields[],
  today: BusinessDate,
  withinDays = 7,
): boolean {
  const latest = getLatestWeight(records)
  if (!latest) return false
  return differenceInDays(latest.date, today) < withinDays
}
