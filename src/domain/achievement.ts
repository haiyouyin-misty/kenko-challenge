/**
 * 達成判定。
 *
 * 「目標未満をゼロ扱いしない」のがこのアプリの思想なので、
 * 判定は必ず boolean と「積み上げた分数」の両方を扱えるようにする。
 *
 * ── 2026-08-18 の変更 ──────────────────────────
 * 運動と目標時間を本人が決められるようになった。
 * この module の関数は `activities`（運動の設定）を **任意** で受け取る。
 *
 *   渡した場合  … その設定の目標時間で判定する
 *   渡さない場合 … 以前どおり「3 種目・30分」で判定する（後方互換）
 *
 * 目標時間は **目安** であり、届かなかったことを責める判定には使わない。
 * ──────────────────────────────────────────────
 */

import {
  DEFAULT_TARGET_MINUTES,
  getActivityMinutes,
  isActivityGoalAchieved,
  normalizeActivityMinutes,
  type AchievementRecord,
  type ActivityMinutesSource,
} from './activities'
import type { ActivityKind, ActivitySetting, DayRecord } from './types'
import { ACTIVITY_DEFINITIONS, CONDITION_OPTIONS } from './types'

/** 運動の設定が無いときに使う 1 日の目安時間（分） */
export const DAILY_GOAL_MINUTES = DEFAULT_TARGET_MINUTES

/** 判定に必要な運動の情報だけ */
export type GoalActivity = Pick<ActivitySetting, 'id' | 'targetMinutes'>

/** 設定が渡されなかったときの既定（3 種目・30分） */
export const DEFAULT_GOAL_ACTIVITIES: readonly GoalActivity[] = ACTIVITY_DEFINITIONS.map(
  (definition) => ({ id: definition.kind, targetMinutes: DAILY_GOAL_MINUTES }),
)

function resolve(activities?: readonly GoalActivity[]): readonly GoalActivity[] {
  return activities && activities.length > 0 ? activities : DEFAULT_GOAL_ACTIVITIES
}

/**
 * 運動の分数だけを取り出した形。
 *
 * 旧データには `dumbbellMinutes` や `activityMinutes` が無いため、
 * すべて省略可能として受け取り、読み出しは必ず `getMinutes` を通す。
 */
export type ActivityFields = Pick<DayRecord, 'walkingMinutes' | 'trampolineMinutes'> &
  ActivityMinutesSource &
  Pick<DayRecord, 'activityTargets'>

/** 分数の安全な読み出し。未設定・不正値は 0 として扱う。 */
export function getMinutes(record: ActivityFields, kind: ActivityKind | string): number {
  return getActivityMinutes(record, kind)
}

/** その運動が目標に届いたか */
export function isActivityAchieved(
  record: ActivityFields,
  kind: ActivityKind | string,
  activities?: readonly GoalActivity[],
): boolean {
  const list = resolve(activities)
  const activity = list.find((item) => item.id === kind) ?? {
    id: kind,
    targetMinutes: DAILY_GOAL_MINUTES,
  }
  return isActivityGoalAchieved(record as AchievementRecord, activity)
}

export function isWalkingAchieved(
  record: ActivityFields,
  activities?: readonly GoalActivity[],
): boolean {
  return isActivityAchieved(record, 'walking', activities)
}

export function isTrampolineAchieved(
  record: ActivityFields,
  activities?: readonly GoalActivity[],
): boolean {
  return isActivityAchieved(record, 'trampoline', activities)
}

export function isDumbbellAchieved(
  record: ActivityFields,
  activities?: readonly GoalActivity[],
): boolean {
  return isActivityAchieved(record, 'dumbbell', activities)
}

/**
 * 同じ日にウォーキングとトランポリンの **両方** を達成したか。
 *
 * 運動を自由に追加できるようになったあとも、このボーナスの条件は変更しない。
 * 仕様として明示されていない新しい組み合わせボーナスは作らない。
 */
export function isBothAchieved(
  record: ActivityFields,
  activities?: readonly GoalActivity[],
): boolean {
  return (
    isWalkingAchieved(record, activities) && isTrampolineAchieved(record, activities)
  )
}

/** どれか1つでも目標を達成したか（「達成日」の定義） */
export function isAchievementDay(
  record: ActivityFields,
  activities?: readonly GoalActivity[],
): boolean {
  return resolve(activities).some((activity) =>
    isActivityGoalAchieved(record as AchievementRecord, activity),
  )
}

/** 1 分でも体を動かしたか。目標未満でも「積み重ね」として扱うための判定。 */
export function hasAnyActivity(
  record: ActivityFields,
  activities?: readonly GoalActivity[],
): boolean {
  return getTotalActiveMinutes(record, activities) > 0
}

/**
 * 継続（連続日数）にカウントする日か。
 *
 * 少しでも動いた日に加え、本人が「おやすみ」を選んだ日も（0分でも）
 * 継続に含める。休むことを選んでも「失敗」にしないための仕様。
 * （2026-12-01 に「コンディション調整日」を「おやすみの日」に変えたが、
 *   数え方はそのまま。運動した日は、おやすみを選んでいても前から数えている）
 */
export function countsTowardContinuity(
  record: ActivityFields & Pick<DayRecord, 'isLightMode'>,
  activities?: readonly GoalActivity[],
): boolean {
  return hasAnyActivity(record, activities) || record.isLightMode
}

/**
 * その日の記録に、本人が入れたものが 1 つも無いか（2026-12-14）。
 *
 * 運動がすべて 0 分（消した運動も含む）で、甘いもの・体調・痛み・痛みのメモ・
 * メモ・体重・おやすみのどれも初期値のままなら「空」。
 * 目標時間の控え（`activityTargets`）は本人の入力ではないので見ない。
 *
 * 空かどうかを決めるだけで、記録を書き換えない。
 * メモに空白だけが入っているときなど、少しでも迷う形は「空ではない」に倒す（消しすぎない）。
 */
export function isEmptyDayRecord(
  record: ActivityMinutesSource &
    Pick<
      DayRecord,
      'ateSweets' | 'condition' | 'hasPain' | 'painNote' | 'memo' | 'weight' | 'isLightMode'
    >,
): boolean {
  const noActivity = Object.values(normalizeActivityMinutes(record)).every(
    (minutes) => minutes === 0,
  )
  return (
    noActivity &&
    record.ateSweets === false &&
    record.condition === null &&
    record.hasPain === false &&
    record.painNote === '' &&
    record.memo === '' &&
    record.weight === null &&
    record.isLightMode === false
  )
}

/**
 * 本人が運動をせずに「おやすみ」にした日か（🌿・2026-12-01）。
 *
 * ── 保存の形は変えていない ──────────────────────────
 * 「おやすみ」を選んだかどうかは、前と同じ `isLightMode` に入っている
 * （以前の「今日は軽めに」。名前は古いが、DB・控えの形を変えないために残した）。
 * 2026-12-01 のご本人の指示で、意味を「本人が運動をせずにおやすみにした日」にした。
 *
 * ── 運動を記録した日は、おやすみの日にしない ──────────
 * おやすみを選んでいても、運動の分数が入っていれば運動の日として扱う
 * （カレンダーは 🌱 や運動の印を出し、🌿 は出さない）。動いたことを隠さないため。
 * 記録そのもの（`isLightMode` も分数も）は書き換えない。
 */
export function isRestDay(
  record: ActivityFields & Pick<DayRecord, 'isLightMode'>,
  activities?: readonly GoalActivity[],
): boolean {
  return record.isLightMode && !hasAnyActivity(record, activities)
}

/**
 * 休むことを優先する日か（2026-12-16）。
 * 体調・痛みへの配慮が必要な日（`needsBodyCare`）と、
 * 本人が運動をせずに「おやすみ」にした日（`isRestDay`）。
 *
 * この日は、どの画面でも **運動へ誘う言葉を出さない**（CLAUDE.md §9）。
 * 入力や表示そのものは止めない。変えるのは言葉だけ。
 */
export function shouldPrioritizeRest(
  record: ActivityFields & Pick<DayRecord, 'isLightMode' | 'condition' | 'hasPain'>,
  activities?: readonly GoalActivity[],
): boolean {
  return needsBodyCare(record) || isRestDay(record, activities)
}

/** 目標を達成した運動の数。ミッション表示などに使う。 */
export function countAchievedGoals(
  record: ActivityFields,
  activities?: readonly GoalActivity[],
): number {
  return resolve(activities).filter((activity) =>
    isActivityGoalAchieved(record as AchievementRecord, activity),
  ).length
}

/**
 * 合計の運動時間（分）。
 *
 * 設定から消した運動の分も数える。過去に積み重ねた時間を、
 * あとから設定を変えたことで無かったことにしない。
 */
export function getTotalActiveMinutes(
  record: ActivityFields,
  activities?: readonly GoalActivity[],
): number {
  const ids = new Set<string>()
  for (const activity of resolve(activities)) ids.add(activity.id)
  for (const definition of ACTIVITY_DEFINITIONS) ids.add(definition.kind)
  for (const id of Object.keys(record.activityMinutes ?? {})) ids.add(id)

  let total = 0
  for (const id of ids) total += getActivityMinutes(record, id)
  return total
}

const CARE_CONDITIONS = new Set(
  CONDITION_OPTIONS.filter((option) => option.needsCare).map((option) => option.value),
)

/**
 * 無理をさせない配慮が必要な日か。
 * 体調が「少し疲れた」「体調が悪い」、または痛み・違和感がある場合。
 */
export function needsBodyCare(record: Pick<DayRecord, 'condition' | 'hasPain'>): boolean {
  if (record.hasPain) return true
  return record.condition !== null && CARE_CONDITIONS.has(record.condition)
}

/** 目標までの残り分数（達成済みなら 0） */
export function getRemainingMinutes(
  minutes: number,
  target: number = DAILY_GOAL_MINUTES,
): number {
  return Math.max(0, target - minutes)
}
