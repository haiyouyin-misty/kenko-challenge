/**
 * 目標日（健康診断・大切な日）のカウントダウンと進捗。
 *
 * 表示は必ず前向きに。「あと○kg 痩せないと間に合いません」のように
 * 不安を煽る文言は作らない。積み重ねてきた事実を示すことが目的。
 */

import type { BusinessDate } from './date'
import { differenceInDays, toBusinessDate } from './date'
import type { GoalActivity } from './achievement'
import { getMinutes, hasAnyActivity, isAchievementDay } from './achievement'
import type { DayRecord, GoalEvent } from './types'

/** 目標日までの残り日数。当日は 0、過ぎていれば負数。 */
export function getDaysUntilGoal(
  goal: Pick<GoalEvent, 'date'>,
  today: BusinessDate,
): number {
  return differenceInDays(today, goal.date)
}

/** ホームに大きく出すメイン目標（無ければ最も近い未来の目標） */
export function getPrimaryGoal(
  goals: readonly GoalEvent[],
  today: BusinessDate,
): GoalEvent | null {
  if (goals.length === 0) return null

  const primary = goals.find((goal) => goal.isPrimary)
  if (primary) return primary

  const upcoming = goals
    .filter((goal) => goal.date >= today)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
  return upcoming[0] ?? null
}

/** 「健康診断まで あと73日」のような表示文言 */
export function formatCountdownLabel(
  goal: Pick<GoalEvent, 'title' | 'date'>,
  today: BusinessDate,
): string {
  const days = getDaysUntilGoal(goal, today)
  if (days === 0) return `今日は${goal.title}の日です`
  if (days < 0) return `${goal.title}から ${Math.abs(days)}日 たちました`
  return `${goal.title}まで あと${days}日`
}

export interface GoalProgress {
  goal: GoalEvent
  /** 残り日数（当日 0、過去は負数） */
  daysUntil: number
  isToday: boolean
  isPast: boolean
  /** 目標を設定した日 */
  startDate: BusinessDate
  /** 設定日から今日までの日数（当日を含む） */
  daysSinceStart: number
  /** 設定後に 30 分以上達成した日数 */
  achievementDays: number
  /** 設定後に少しでも体を動かした日数 */
  activeDays: number
  totalWalkingMinutes: number
  totalTrampolineMinutes: number
  totalDumbbellMinutes: number
  /** 達成率（0〜1） */
  achievementRate: number
  /** 週あたりの平均達成日数 */
  averageWeeklyAchievedDays: number
  /** 体重の変化（記録が2件以上あるときのみ。減っていれば負数） */
  weightChange: number | null
}

/** 目標の設定日（作成日時を JST の業務日に変換したもの） */
export function getGoalStartDate(goal: Pick<GoalEvent, 'createdAt'>): BusinessDate {
  return toBusinessDate(new Date(goal.createdAt))
}

export function buildGoalProgress(
  goal: GoalEvent,
  records: readonly DayRecord[],
  today: BusinessDate,
  /** 本人が決めた運動の設定。渡さなければ従来どおり「3 種目・30分」で判定する。 */
  activities?: readonly GoalActivity[],
): GoalProgress {
  const startDate = getGoalStartDate(goal)
  const daysSinceStart = Math.max(1, differenceInDays(startDate, today) + 1)

  const since = records.filter(
    (record) => record.date >= startDate && record.date <= today,
  )

  const achievementDays = since.filter((record) =>
    isAchievementDay(record, activities),
  ).length
  const achievementRate = achievementDays / daysSinceStart

  const weights = since
    .filter((record) => record.weight !== null)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
  const weightChange =
    weights.length >= 2
      ? Number(
          (
            (weights[weights.length - 1].weight as number) - (weights[0].weight as number)
          ).toFixed(1),
        )
      : null

  const daysUntil = getDaysUntilGoal(goal, today)

  return {
    goal,
    daysUntil,
    isToday: daysUntil === 0,
    isPast: daysUntil < 0,
    startDate,
    daysSinceStart,
    achievementDays,
    activeDays: since.filter((record) => hasAnyActivity(record, activities)).length,
    totalWalkingMinutes: since.reduce(
      (sum, record) => sum + getMinutes(record, 'walking'),
      0,
    ),
    totalTrampolineMinutes: since.reduce(
      (sum, record) => sum + getMinutes(record, 'trampoline'),
      0,
    ),
    totalDumbbellMinutes: since.reduce(
      (sum, record) => sum + getMinutes(record, 'dumbbell'),
      0,
    ),
    achievementRate,
    averageWeeklyAchievedDays: Number((achievementRate * 7).toFixed(1)),
    weightChange,
  }
}

/**
 * 目標日と積み重ねを、前向きな一文にまとめる。
 * 体重や不足分には触れない。
 *
 * `needsRest` … 今日が休むことを優先する日か（`shouldPrioritizeRest`）。
 * その日は「今日から始めましょう」と誘わない。残りの日数と積み重ねはそのまま伝える。
 */
export function formatGoalEncouragement(
  progress: GoalProgress,
  needsRest = false,
): string {
  if (progress.isToday) {
    return `今日は${progress.goal.title}の日です。ここまで${progress.achievementDays}日 積み重ねました`
  }
  if (progress.isPast) {
    return `${progress.goal.title}まで ${progress.achievementDays}日 積み重ねました`
  }
  if (progress.achievementDays === 0) {
    return needsRest
      ? `${progress.goal.title}まで あと${progress.daysUntil}日。今日は休んで大丈夫です`
      : `${progress.goal.title}まで あと${progress.daysUntil}日。今日から少しずつ始めましょう`
  }
  return `${progress.goal.title}まで あと${progress.daysUntil}日。ここまで${progress.achievementDays}日 積み重ねています`
}
