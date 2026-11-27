/**
 * 週間レポート。
 *
 * 「悪化」「失敗」等の表現は使わない。
 * 前週より減った項目は、責めずに触れないか、続けていること自体を認める言い方にする。
 */

import type { BusinessDate } from './date'
import {
  addDays,
  differenceInDays,
  endOfMonth,
  endOfWeek,
  startOfMonth,
  startOfWeek,
} from './date'
import type { GoalActivity } from './achievement'
import { isAchievementDay } from './achievement'
import { getPointsInRange } from './points'
import { getWeeklySweetCount, WEEKLY_SWEETS_LIMIT } from './sweets'
import { summarizeActivity, type ActivityTotals } from './streak'
import type { DayRecord, PointTransaction } from './types'

export interface WeeklySummary extends ActivityTotals {
  weekStart: BusinessDate
  weekEnd: BusinessDate
  sweetCount: number
  points: number
  /** 達成率（0〜1）。分母はその週の経過日数。 */
  achievementRate: number
  /** 集計対象となった日数（週の途中なら 7 未満） */
  countedDays: number
}

export interface WeeklyReport extends WeeklySummary {
  previous: WeeklySummary | null
  /** 今月これまでの達成日数 */
  monthAchievementDays: number
  /** 今月これまでの獲得ポイント */
  monthPoints: number
}

type PointRow = Pick<PointTransaction, 'points' | 'targetDate'>

function buildWeeklySummary(
  records: readonly DayRecord[],
  transactions: readonly PointRow[],
  dateInWeek: BusinessDate,
  today: BusinessDate,
  activities?: readonly GoalActivity[],
): WeeklySummary {
  const weekStart = startOfWeek(dateInWeek)
  const weekEnd = endOfWeek(dateInWeek)
  const lastCountedDay = today < weekEnd ? today : weekEnd
  const countedDays = Math.max(0, differenceInDays(weekStart, lastCountedDay) + 1)

  const totals = summarizeActivity(records, weekStart, weekEnd, activities)
  const achievementDays = records.filter(
    (record) =>
      record.date >= weekStart &&
      record.date <= lastCountedDay &&
      isAchievementDay(record, activities),
  ).length

  return {
    ...totals,
    weekStart,
    weekEnd,
    countedDays,
    sweetCount: getWeeklySweetCount(records, weekStart),
    points: getPointsInRange(transactions, weekStart, weekEnd),
    achievementRate: countedDays > 0 ? achievementDays / countedDays : 0,
  }
}

export function buildWeeklyReport(
  records: readonly DayRecord[],
  transactions: readonly PointRow[],
  dateInWeek: BusinessDate,
  today: BusinessDate,
  activities?: readonly GoalActivity[],
): WeeklyReport {
  const weekStart = startOfWeek(dateInWeek)
  const previousWeekStart = addDays(weekStart, -7)

  const current = buildWeeklySummary(records, transactions, weekStart, today, activities)

  // 前週の記録が一切なければ比較対象にしない
  const hasPreviousRecords = records.some(
    (record) =>
      record.date >= previousWeekStart && record.date <= endOfWeek(previousWeekStart),
  )
  const previous = hasPreviousRecords
    ? buildWeeklySummary(records, transactions, previousWeekStart, today, activities)
    : null

  const monthStart = startOfMonth(today)
  const monthEnd = endOfMonth(today)
  const monthAchievementDays = records.filter(
    (record) =>
      record.date >= monthStart &&
      record.date <= today &&
      isAchievementDay(record, activities),
  ).length

  return {
    ...current,
    previous,
    monthAchievementDays,
    monthPoints: getPointsInRange(transactions, monthStart, monthEnd),
  }
}

/* ==========================================================================
   文言
   ========================================================================== */

/**
 * 週のまとめ文。
 * 増えたことは具体的に称え、減った項目には触れない。
 */
export function buildWeeklyMessages(report: WeeklyReport): string[] {
  const messages: string[] = []
  const { previous } = report

  if (previous) {
    const walkingDiff = report.walkingAchievedDays - previous.walkingAchievedDays
    if (walkingDiff > 0) {
      messages.push(`先週よりウォーキングが${walkingDiff}日 増えました！`)
    }
    const trampolineDiff = report.trampolineAchievedDays - previous.trampolineAchievedDays
    if (trampolineDiff > 0) {
      messages.push(`先週よりトランポリンが${trampolineDiff}日 増えました！`)
    }
    const dumbbellDiff = report.dumbbellAchievedDays - previous.dumbbellAchievedDays
    if (dumbbellDiff > 0) {
      messages.push(`先週よりダンベルトレーニングが${dumbbellDiff}日 増えました！`)
    }
    const bothDiff = report.bothAchievedDays - previous.bothAchievedDays
    if (bothDiff > 0) {
      messages.push(
        `ウォーキングとトランポリンを両方できた日が${bothDiff}日 増えました！`,
      )
    }
  }

  const activeDays = report.activeDays
  if (activeDays > 0) {
    messages.push(`今週は${activeDays}日 積み重ねました。来週も無理なく続けましょう`)
  } else {
    messages.push('また今週から、できるところから始めていきましょう')
  }

  if (report.lightModeDays > 0) {
    messages.push(
      `体調を優先した日が${report.lightModeDays}日 ありました。上手に休めています`,
    )
  }

  return messages
}

/* ==========================================================================
   LINE などへの共有テキスト
   ========================================================================== */

export interface ShareTextOptions {
  /** 「健康診断まであと42日！」のような1行（任意） */
  goalLine?: string | null
  /**
   * 本人が決めた運動ごとの行（任意）。
   * 渡さなければ、これまでどおり最初の 3 種目を書き出す。
   */
  activityLines?: readonly { emoji: string; name: string; achievedDays: number }[]
}

export function buildShareText(
  report: WeeklyReport,
  options: ShareTextOptions = {},
): string {
  // 本人が運動を足していれば、その運動の行を出す
  const activityLines =
    options.activityLines && options.activityLines.length > 0
      ? options.activityLines.map(
          (item) => `${item.emoji} ${item.name}：${item.achievedDays}/7日`,
        )
      : [
          `🚶 ウォーキング：${report.walkingAchievedDays}/7日`,
          `⭐ トランポリン：${report.trampolineAchievedDays}/7日`,
          `🏋️ ダンベルトレーニング：${report.dumbbellAchievedDays}/7日`,
        ]

  const lines = [
    '今週の健康チャレンジ',
    '',
    ...activityLines,
    `👑 ウォーキング＋トランポリン：${report.bothAchievedDays}日`,
    `🍰 甘いもの：${report.sweetCount}/${WEEKLY_SWEETS_LIMIT}回`,
    `🏆 今週：${report.points}pt`,
    `🔥 今月：${report.monthAchievementDays}日達成`,
  ]

  if (options.goalLine) {
    lines.push('', options.goalLine)
  }

  lines.push('', 'また来週も少しずつ頑張ります！')

  return lines.join('\n')
}
