/**
 * 継続の指標。
 *
 * 単純な連続日数（streak）だけに依存しない。
 * 1 日休んで連続が途切れても「30日 → 0」だけを突きつけないよう、
 * 累計・今月・復帰回数など、失われない指標を併せて提供する。
 */

import type { BusinessDate } from './date'
import {
  addDays,
  differenceInDays,
  endOfWeek,
  getMonthKey,
  startOfWeek,
} from './date'
import type { ActivityFields, GoalActivity } from './achievement'
import {
  countsTowardContinuity,
  getMinutes,
  hasAnyActivity,
  isAchievementDay,
  isBothAchieved,
  isDumbbellAchieved,
  isRestDay,
  isTrampolineAchieved,
  isWalkingAchieved,
} from './achievement'
import { getActivityMinutes, isActivityGoalAchieved } from './activities'
import type { ActivityKind, ActivitySetting, DayRecord } from './types'
import { ACTIVITY_DEFINITIONS } from './types'

type ContinuityRecord = ActivityFields & Pick<DayRecord, 'date' | 'isLightMode'>

/**
 * 運動の設定（任意）。渡すと本人が決めた目標時間で判定し、
 * 渡さなければ従来どおり「3 種目・30分」で判定する。
 */
type Activities = readonly GoalActivity[] | undefined

function continuityDateSet(
  records: readonly ContinuityRecord[],
  activities?: Activities,
): Set<BusinessDate> {
  return new Set(
    records
      .filter((record) => countsTowardContinuity(record, activities))
      .map((record) => record.date),
  )
}

function sortedContinuityDates(
  records: readonly ContinuityRecord[],
  activities?: Activities,
): BusinessDate[] {
  return [...continuityDateSet(records, activities)].sort()
}

/**
 * 現在の連続日数。
 *
 * 今日まだ記録していない時点で 0 と表示すると、
 * 朝アプリを開いただけで連続が途切れたように見えてしまう。
 * そのため、今日の記録がなければ昨日を起点に数える。
 */
export function calculateStreak(
  records: readonly ContinuityRecord[],
  today: BusinessDate,
  activities?: Activities,
): number {
  const dates = continuityDateSet(records, activities)

  let cursor = today
  if (!dates.has(cursor)) {
    cursor = addDays(today, -1)
    if (!dates.has(cursor)) return 0
  }

  let count = 0
  while (dates.has(cursor)) {
    count += 1
    cursor = addDays(cursor, -1)
  }
  return count
}

/** これまでで最も長く続いた日数 */
export function calculateLongestStreak(
  records: readonly ContinuityRecord[],
  activities?: Activities,
): number {
  const dates = sortedContinuityDates(records, activities)
  if (dates.length === 0) return 0

  let longest = 1
  let current = 1
  for (let i = 1; i < dates.length; i += 1) {
    if (differenceInDays(dates[i - 1], dates[i]) === 1) {
      current += 1
      longest = Math.max(longest, current)
    } else {
      current = 1
    }
  }
  return longest
}

/**
 * 復帰した回数。
 * お休みを挟んで戻ってきた回数であり、このアプリでは誇ってよい指標。
 */
export function countComebacks(
  records: readonly ContinuityRecord[],
  activities?: Activities,
): number {
  const dates = sortedContinuityDates(records, activities)
  let count = 0
  for (let i = 1; i < dates.length; i += 1) {
    if (differenceInDays(dates[i - 1], dates[i]) >= 2) count += 1
  }
  return count
}

/**
 * 週間達成率（0〜1）。
 *
 * 分母は「その週のうち既に過ぎた日数」。
 * 週の初めに 1/7 = 14% と表示されて落ち込むことがないようにする。
 */
export function calculateWeeklyAchievementRate(
  records: readonly DayRecord[],
  dateInWeek: BusinessDate,
  today: BusinessDate,
  activities?: Activities,
): number {
  const weekStart = startOfWeek(dateInWeek)
  const weekEnd = endOfWeek(dateInWeek)
  const lastCountedDay = today < weekEnd ? today : weekEnd

  const elapsedDays = differenceInDays(weekStart, lastCountedDay) + 1
  if (elapsedDays <= 0) return 0

  const achieved = records.filter(
    (record) =>
      record.date >= weekStart &&
      record.date <= lastCountedDay &&
      isAchievementDay(record, activities),
  ).length

  return achieved / elapsedDays
}

export interface ContinuityStats {
  /** 現在の連続日数 */
  currentStreak: number
  /** 最長の連続日数 */
  longestStreak: number
  /** 今週の達成率（0〜1） */
  weeklyAchievementRate: number
  /** 今月、積み重ねた日数 */
  monthActiveDays: number
  /** 累計で積み重ねた日数 */
  totalActiveDays: number
  /** 累計の達成日数（どちらか 30 分以上） */
  totalAchievementDays: number
  /** 復帰した回数 */
  comebackCount: number
}

export function buildContinuityStats(
  records: readonly DayRecord[],
  today: BusinessDate,
  activities?: Activities,
): ContinuityStats {
  const monthKey = getMonthKey(today)
  const continuity = records.filter((record) =>
    countsTowardContinuity(record, activities),
  )

  return {
    currentStreak: calculateStreak(records, today, activities),
    longestStreak: calculateLongestStreak(records, activities),
    weeklyAchievementRate: calculateWeeklyAchievementRate(
      records,
      today,
      today,
      activities,
    ),
    monthActiveDays: continuity.filter((record) => getMonthKey(record.date) === monthKey)
      .length,
    totalActiveDays: continuity.length,
    totalAchievementDays: records.filter((record) =>
      isAchievementDay(record, activities),
    ).length,
    comebackCount: countComebacks(records, activities),
  }
}

/* ==========================================================================
   期間の集計
   ========================================================================== */

export interface ActivityTotals {
  walkingAchievedDays: number
  trampolineAchievedDays: number
  dumbbellAchievedDays: number
  bothAchievedDays: number
  activeDays: number
  /**
   * おやすみの日（本人がおやすみを選び、運動の記録が無い日）の数（2026-12-01）。
   * カレンダーの 🌿 と同じ数え方（`isRestDay`）。以前は `lightModeDays`。
   */
  restDays: number
  totalWalkingMinutes: number
  totalTrampolineMinutes: number
  totalDumbbellMinutes: number
}

/** 期間（両端を含む）の運動集計 */
export function summarizeActivity(
  records: readonly DayRecord[],
  from: BusinessDate,
  to: BusinessDate,
  activities?: Activities,
): ActivityTotals {
  const target = records.filter((record) => record.date >= from && record.date <= to)

  return {
    walkingAchievedDays: target.filter((record) => isWalkingAchieved(record, activities))
      .length,
    trampolineAchievedDays: target.filter((record) =>
      isTrampolineAchieved(record, activities),
    ).length,
    dumbbellAchievedDays: target.filter((record) => isDumbbellAchieved(record, activities))
      .length,
    bothAchievedDays: target.filter((record) => isBothAchieved(record, activities)).length,
    activeDays: target.filter((record) => hasAnyActivity(record, activities)).length,
    restDays: target.filter((record) => isRestDay(record, activities)).length,
    totalWalkingMinutes: target.reduce(
      (sum, record) => sum + getMinutes(record, 'walking'),
      0,
    ),
    totalTrampolineMinutes: target.reduce(
      (sum, record) => sum + getMinutes(record, 'trampoline'),
      0,
    ),
    totalDumbbellMinutes: target.reduce(
      (sum, record) => sum + getMinutes(record, 'dumbbell'),
      0,
    ),
  }
}

/* ==========================================================================
   運動ごとの内訳
   ========================================================================== */

/**
 * 画面に並べるための、運動ごとの内訳。
 *
 * 3 種目を同じ形で扱えるようにここで組み立てる。
 * 運動が増えても `ACTIVITY_DEFINITIONS` に 1 行足せば自動的に含まれる。
 */
export interface ActivityBreakdownItem {
  kind: ActivityKind
  label: string
  emoji: string
  /** 30分に届いた日数 */
  achievedDays: number
  /** 期間中に積み重ねた合計時間（分） */
  totalMinutes: number
}

const ACHIEVED_DAYS_FIELD = {
  walking: 'walkingAchievedDays',
  trampoline: 'trampolineAchievedDays',
  dumbbell: 'dumbbellAchievedDays',
} as const satisfies Record<ActivityKind, keyof ActivityTotals>

const TOTAL_MINUTES_FIELD = {
  walking: 'totalWalkingMinutes',
  trampoline: 'totalTrampolineMinutes',
  dumbbell: 'totalDumbbellMinutes',
} as const satisfies Record<ActivityKind, keyof ActivityTotals>

export function buildActivityBreakdown(
  totals: ActivityTotals,
): ActivityBreakdownItem[] {
  return ACTIVITY_DEFINITIONS.map((definition) => ({
    kind: definition.kind,
    label: definition.label,
    emoji: definition.emoji,
    achievedDays: totals[ACHIEVED_DAYS_FIELD[definition.kind]],
    totalMinutes: totals[TOTAL_MINUTES_FIELD[definition.kind]],
  }))
}

/* ==========================================================================
   本人が決めた運動ごとの内訳（2026-08-18 追加）
   ========================================================================== */

export interface CustomActivitySummary {
  activity: ActivitySetting
  /** その運動の目標に届いた日数 */
  achievedDays: number
  /** 期間中に積み重ねた合計時間（分） */
  totalMinutes: number
  /** 1 分でも記録した日数 */
  recordedDays: number
}

/**
 * 期間（両端を含む）を、運動ごとにまとめる。
 *
 * 「消した」運動でも、その期間に記録があれば結果に含める。
 * 過去に積み重ねた時間を、設定を変えたことで無かったことにしない。
 */
export function summarizePerActivity(
  records: readonly DayRecord[],
  from: BusinessDate,
  to: BusinessDate,
  activities: readonly ActivitySetting[],
): CustomActivitySummary[] {
  const target = records.filter((record) => record.date >= from && record.date <= to)

  return activities
    .map((activity) => {
      let achievedDays = 0
      let totalMinutes = 0
      let recordedDays = 0

      for (const record of target) {
        const minutes = getActivityMinutes(record, activity.id)
        if (minutes > 0) {
          recordedDays += 1
          totalMinutes += minutes
        }
        if (isActivityGoalAchieved(record, activity)) achievedDays += 1
      }

      return { activity, achievedDays, totalMinutes, recordedDays }
    })
    // 消した運動は、その期間に記録が残っているときだけ出す
    .filter((item) => !item.activity.archived || item.recordedDays > 0)
}

/**
 * 「1時間20分」のような読みやすい表記。
 * 数字だらけにならないよう、0 分のときは「まだ記録がありません」と返す。
 */
export function formatMinutes(minutes: number): string {
  if (minutes <= 0) return 'まだ記録がありません'
  if (minutes < 60) return `${minutes}分`

  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours}時間` : `${hours}時間${rest}分`
}
