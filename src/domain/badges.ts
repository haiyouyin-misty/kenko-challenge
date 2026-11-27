/**
 * バッジ判定。
 *
 * 一度取得したバッジは失われない。
 * 判定は「これまでの最大値」で行い、連続が途切れても剥奪しない。
 */

import type { BusinessDate } from './date'
import { endOfWeek, startOfWeek } from './date'
import type { GoalActivity } from './achievement'
import { isAchievementDay, isActivityAchieved } from './achievement'
import { getWeeklySweetCount, isWithinWeeklySweetLimit } from './sweets'
import { calculateLongestStreak, countComebacks } from './streak'
import type { ActivityKind, BadgeId, DayRecord, GoalEvent } from './types'
import { ACTIVITY_DEFINITIONS, BADGE_IDS } from './types'
import { getGoalStartDate } from './goals'
import { isBuiltInActivityId } from './activities'
import { buildLifetimeTotals, formatRemaining, type BadgeProgressInfo } from './gamification'

/** 各バッジの達成に必要な回数 */
export const BADGE_THRESHOLDS = {
  threeDays: 3,
  sevenDays: 7,
  fourteenDays: 14,
  thirtyDays: 30,
  masterDays: 20,
  sweetsControlWeeks: 4,
  towardGoalDays: 14,
  /* ── 2026-08-18 追加 ── */
  comebackThree: 3,
  totalAchieved10: 10,
  totalAchieved25: 25,
  totalAchieved50: 50,
  totalAchieved100: 100,
  totalMinutes300: 300,
  totalMinutes600: 600,
  totalMinutes1500: 1500,
} as const

export interface BadgeContext {
  records: readonly DayRecord[]
  today: BusinessDate
  goals: readonly GoalEvent[]
  /**
   * 本人が決めた運動の設定（任意）。
   * 渡さなければ従来どおり「3 種目・30分」で判定する。
   */
  activities?: readonly GoalActivity[]
}

/** 各運動の「マスター」バッジ。運動を増やしたらここに 1 行足すだけでよい。 */
const MASTER_BADGES = {
  walking: 'walkingMaster',
  trampoline: 'trampolineMaster',
  dumbbell: 'dumbbellMaster',
} as const satisfies Record<ActivityKind, BadgeId>

/** 目安の範囲内に収まった「終わった週」の数 */
export function countSweetsControlledWeeks(
  records: readonly DayRecord[],
  today: BusinessDate,
): number {
  const weekStarts = new Set(records.map((record) => startOfWeek(record.date)))
  let count = 0
  for (const weekStart of weekStarts) {
    // まだ終わっていない週は数えない
    if (endOfWeek(weekStart) > today) continue
    if (isWithinWeeklySweetLimit(getWeeklySweetCount(records, weekStart))) count += 1
  }
  return count
}

/** 目標を設定してからの達成日数（最も古い目標を基準にする） */
function countDaysTowardGoal(context: BadgeContext): number {
  if (context.goals.length === 0) return 0

  const startDates = context.goals.map(getGoalStartDate).sort()
  const earliest = startDates[0]

  return context.records.filter(
    (record) =>
      record.date >= earliest &&
      record.date <= context.today &&
      isAchievementDay(record, context.activities),
  ).length
}

/**
 * **まだ来ていない日の記録を外す。**
 *
 * ── なぜ必要か（2026-08-23 に発覚）──────────────
 * カレンダーは「次の月」を押していくらでも未来へ進める。
 * 未来の日のボタンも押せるので、母はうっかり来月の日を記録できてしまう。
 *
 * ポイントの計算には、もともとこの仕切りがあった。
 *
 *   const target = records.filter((record) => record.date <= today)
 *
 * バッジの側には無かった。そのため未来の日を 30 日ぶん入れると、
 * **30 日つづける前に金のバッジが手に入って**しまっていた。
 * 連続日数も、実際は 2 日なのに 10 日と数えていた。
 *
 * 集めたものの意味が薄れるので、ポイントと同じ仕切りをここにも置く。
 * 記録そのものは消さない（未来の日に予定を入れる使い方は妨げない）。
 * その日が来れば、ふつうに数え始める。
 */
function recordsUpTo<T extends { date: BusinessDate }>(
  records: readonly T[],
  today: BusinessDate,
): T[] {
  return records.filter((record) => record.date <= today)
}

/** 条件を満たしているバッジの一覧 */
export function evaluateBadges(context: BadgeContext): BadgeId[] {
  const { today, activities } = context
  const records = recordsUpTo(context.records, today)
  const earned: BadgeId[] = []

  if (records.length > 0) earned.push('firstStep')

  const longestStreak = calculateLongestStreak(records, activities)
  if (longestStreak >= BADGE_THRESHOLDS.threeDays) earned.push('threeDays')
  if (longestStreak >= BADGE_THRESHOLDS.sevenDays) earned.push('sevenDays')
  if (longestStreak >= BADGE_THRESHOLDS.fourteenDays) earned.push('fourteenDays')
  if (longestStreak >= BADGE_THRESHOLDS.thirtyDays) earned.push('thirtyDays')

  // 運動ごとの「マスター」バッジ。
  // バッジは最初の 3 種目にだけ用意してある（本人が足した運動には作らない）。
  for (const definition of ACTIVITY_DEFINITIONS) {
    const achievedDays = records.filter((record) =>
      isActivityAchieved(record, definition.kind, activities),
    ).length
    if (achievedDays >= BADGE_THRESHOLDS.masterDays) {
      earned.push(MASTER_BADGES[definition.kind])
    }
  }

  if (
    countSweetsControlledWeeks(records, today) >= BADGE_THRESHOLDS.sweetsControlWeeks
  ) {
    earned.push('sweetsControl')
  }

  const comebacks = countComebacks(records, activities)
  if (comebacks >= 1) earned.push('welcomeBack')
  if (comebacks >= BADGE_THRESHOLDS.comebackThree) earned.push('comebackThree')

  /* ── 2026-08-18 追加分 ──────────────────────────
     いずれも **これまでの記録から数えるだけ**。
     新しい保存領域は作らず、既存データを書き換えることもしない。
     連続日数だけに頼らず「積み重ねた合計」でも手が届くようにする。
     ────────────────────────────────────────── */
  const totals = buildLifetimeTotals(records, activities)

  if (totals.achievedDays >= 1) earned.push('firstAchievement')
  if (totals.achievedDays >= BADGE_THRESHOLDS.totalAchieved10) {
    earned.push('totalAchieved10')
  }
  if (totals.achievedDays >= BADGE_THRESHOLDS.totalAchieved25) {
    earned.push('totalAchieved25')
  }
  if (totals.achievedDays >= BADGE_THRESHOLDS.totalAchieved50) {
    earned.push('totalAchieved50')
  }
  if (totals.achievedDays >= BADGE_THRESHOLDS.totalAchieved100) {
    earned.push('totalAchieved100')
  }

  if (totals.totalMinutes >= BADGE_THRESHOLDS.totalMinutes300) {
    earned.push('totalMinutes300')
  }
  if (totals.totalMinutes >= BADGE_THRESHOLDS.totalMinutes600) {
    earned.push('totalMinutes600')
  }
  if (totals.totalMinutes >= BADGE_THRESHOLDS.totalMinutes1500) {
    earned.push('totalMinutes1500')
  }

  if (totals.varietyDays >= 1) earned.push('varietyDay')

  // 自分で運動を足したこと自体を認める（最初の 3 種目以外があるか）
  if (context.activities?.some((activity) => !isBuiltInActivityId(activity.id))) {
    earned.push('myActivity')
  }

  if (countDaysTowardGoal(context) >= BADGE_THRESHOLDS.towardGoalDays) {
    earned.push('towardGoal')
  }

  return earned
}

/**
 * 次に手が届きそうなバッジの進捗。
 * 「あと少し」を見せることで前向きな動機づけにする。
 */
export interface BadgeProgress {
  badgeId: BadgeId
  current: number
  target: number
}

export function getNextBadgeProgress(context: BadgeContext): BadgeProgress | null {
  const earned = new Set(evaluateBadges(context))
  const longestStreak = calculateLongestStreak(
    recordsUpTo(context.records, context.today),
    context.activities,
  )

  const streakBadges: readonly { id: BadgeId; target: number }[] = [
    { id: 'threeDays', target: BADGE_THRESHOLDS.threeDays },
    { id: 'sevenDays', target: BADGE_THRESHOLDS.sevenDays },
    { id: 'fourteenDays', target: BADGE_THRESHOLDS.fourteenDays },
    { id: 'thirtyDays', target: BADGE_THRESHOLDS.thirtyDays },
  ]

  for (const badge of streakBadges) {
    if (!earned.has(badge.id)) {
      return { badgeId: badge.id, current: longestStreak, target: badge.target }
    }
  }
  return null
}

/* ==========================================================================
   バッジごとの進み具合（2026-08-18 追加）
   ========================================================================== */

/**
 * 未獲得のバッジについて「あと何をすれば届くか」を出す。
 *
 * ここも **既存の記録から数えるだけ**。保存はしない。
 * 「秘密のバッジ」は作らない。条件は最初から全部見える形にする。
 */
export function buildBadgeProgressList(
  context: BadgeContext,
  earnedIds: ReadonlySet<string>,
): BadgeProgressInfo[] {
  const { today, activities } = context
  // まだ来ていない日は数えない（バッジの判定と同じ仕切り）
  const records = recordsUpTo(context.records, today)
  const totals = buildLifetimeTotals(records, activities)
  const longestStreak = calculateLongestStreak(records, activities)
  const comebacks = countComebacks(records, activities)
  const sweetWeeks = countSweetsControlledWeeks(records, today)
  const goalDays = countDaysTowardGoal(context)

  const masterDays = (kind: ActivityKind) =>
    records.filter((record) => isActivityAchieved(record, kind, activities)).length

  /** そのバッジの「いま / 必要 / 単位」 */
  const table: Record<BadgeId, { current: number; target: number; unit: string }> = {
    firstStep: { current: records.length, target: 1, unit: '日' },
    firstAchievement: { current: totals.achievedDays, target: 1, unit: '日' },
    myActivity: {
      current: (context.activities ?? []).filter(
        (activity) => !isBuiltInActivityId(activity.id),
      ).length,
      target: 1,
      unit: '個',
    },

    threeDays: { current: longestStreak, target: BADGE_THRESHOLDS.threeDays, unit: '日' },
    sevenDays: { current: longestStreak, target: BADGE_THRESHOLDS.sevenDays, unit: '日' },
    fourteenDays: {
      current: longestStreak,
      target: BADGE_THRESHOLDS.fourteenDays,
      unit: '日',
    },
    thirtyDays: {
      current: longestStreak,
      target: BADGE_THRESHOLDS.thirtyDays,
      unit: '日',
    },

    totalAchieved10: {
      current: totals.achievedDays,
      target: BADGE_THRESHOLDS.totalAchieved10,
      unit: '日',
    },
    totalAchieved25: {
      current: totals.achievedDays,
      target: BADGE_THRESHOLDS.totalAchieved25,
      unit: '日',
    },
    totalAchieved50: {
      current: totals.achievedDays,
      target: BADGE_THRESHOLDS.totalAchieved50,
      unit: '日',
    },
    totalAchieved100: {
      current: totals.achievedDays,
      target: BADGE_THRESHOLDS.totalAchieved100,
      unit: '日',
    },

    totalMinutes300: {
      current: totals.totalMinutes,
      target: BADGE_THRESHOLDS.totalMinutes300,
      unit: '分',
    },
    totalMinutes600: {
      current: totals.totalMinutes,
      target: BADGE_THRESHOLDS.totalMinutes600,
      unit: '分',
    },
    totalMinutes1500: {
      current: totals.totalMinutes,
      target: BADGE_THRESHOLDS.totalMinutes1500,
      unit: '分',
    },

    walkingMaster: {
      current: masterDays('walking'),
      target: BADGE_THRESHOLDS.masterDays,
      unit: '日',
    },
    trampolineMaster: {
      current: masterDays('trampoline'),
      target: BADGE_THRESHOLDS.masterDays,
      unit: '日',
    },
    dumbbellMaster: {
      current: masterDays('dumbbell'),
      target: BADGE_THRESHOLDS.masterDays,
      unit: '日',
    },

    varietyDay: { current: totals.varietyDays, target: 1, unit: '日' },
    sweetsControl: {
      current: sweetWeeks,
      target: BADGE_THRESHOLDS.sweetsControlWeeks,
      unit: '週',
    },
    welcomeBack: { current: comebacks, target: 1, unit: '回' },
    comebackThree: {
      current: comebacks,
      target: BADGE_THRESHOLDS.comebackThree,
      unit: '回',
    },
    towardGoal: {
      current: goalDays,
      target: BADGE_THRESHOLDS.towardGoalDays,
      unit: '日',
    },
  }

  return BADGE_IDS.map((badgeId) => {
    const row = table[badgeId]
    // すでに持っているバッジは、条件が変わっても「獲得済み」のまま扱う
    const earned = earnedIds.has(badgeId)
    return {
      badgeId,
      earned,
      current: Math.min(row.current, row.target),
      target: row.target,
      remainingLabel: earned ? null : formatRemaining(row.current, row.target, row.unit),
    }
  })
}

/**
 * 次に届きそうなバッジを 1 つだけ返す。
 *
 * いくつも同時に見せると急かされている感じになるので、
 * **いちばん近いもの 1 つ**に絞る。
 */
export function getClosestBadge(
  progress: readonly BadgeProgressInfo[],
): BadgeProgressInfo | null {
  /* まだ手が届いていないものだけを候補にする。
     `remainingLabel` が null のものは、条件をすでに満たしていて
     次に開いたときに付くバッジなので、「つぎの目標」には出さない。 */
  const remaining = progress.filter(
    (item) => !item.earned && item.target > 0 && item.remainingLabel !== null,
  )
  if (remaining.length === 0) return null

  return remaining.reduce((best, item) => {
    const rate = item.current / item.target
    const bestRate = best.current / best.target
    return rate > bestRate ? item : best
  })
}

/* ==========================================================================
   バッジの見出し（本人が運動の名前を変えた場合に追従する）
   ========================================================================== */

/** 最初の 3 種目に対応する「マスター」バッジ（逆引き） */
const MASTER_BADGE_TO_ACTIVITY: Partial<Record<BadgeId, ActivityKind>> = {
  walkingMaster: 'walking',
  trampolineMaster: 'trampoline',
  dumbbellMaster: 'dumbbell',
}

export interface BadgeLabel {
  name: string
  description: string
}

/**
 * 画面に出すバッジの名前と説明。
 *
 * ── なぜ必要か ──────────────────────────────────
 * 運動の名前は本人が変えられる。
 * たとえば「ウォーキング」を「散歩」に変えたのに、
 * バッジだけ「ウォーキングマスター」のままだと、
 * 一覧に無い名前を指すことになって分かりにくい。
 *
 * バッジの **id は変えない**（獲得済みが失われるため）。
 * 表示する文字だけ、いまの運動名に合わせる。
 * ──────────────────────────────────────────────
 */
export function resolveBadgeLabel(
  definition: { id: BadgeId; name: string; description: string },
  activities: readonly { id: string; name: string }[] = [],
): BadgeLabel {
  const activityId = MASTER_BADGE_TO_ACTIVITY[definition.id]
  if (!activityId) return { name: definition.name, description: definition.description }

  const activity = activities.find((item) => item.id === activityId)
  if (!activity) return { name: definition.name, description: definition.description }

  // もとの名前のままなら、書き換えない
  const original = ACTIVITY_DEFINITIONS.find((item) => item.kind === activityId)?.label
  if (!original || activity.name === original) {
    return { name: definition.name, description: definition.description }
  }

  return {
    name: `${activity.name}マスター`,
    description: `${activity.name}の目標を 合計${BADGE_THRESHOLDS.masterDays}日 達成すると もらえます`,
  }
}
