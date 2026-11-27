/**
 * ゲーム的な見せ方（レベル・バッジの進み具合）。
 *
 * ── いちばん大事な設計判断 ──────────────────────
 * この module は **すべて既存データからの導出** で作る。
 *
 *   - 新しい保存領域を作らない
 *   - IndexedDB のスキーマを変えない
 *   - migration を足さない
 *   - 既存の記録・ポイント・バッジを 1 件も書き換えない
 *
 * レベルも進み具合も「いま持っているデータから計算して見せるだけ」。
 * こうしておけば、母の記録が壊れる余地が構造的に存在しない。
 * ──────────────────────────────────────────────
 *
 * 文言のルールは CLAUDE.md に従う。
 * 「失敗」「未達成」「サボり」等は使わない。できたことを数える。
 */

import type { BusinessDate } from './date'
import { differenceInDays, getMonthKey, isValidBusinessDate } from './date'
import type { GoalActivity } from './achievement'
import {
  countAchievedGoals,
  countsTowardContinuity,
  getTotalActiveMinutes,
  isAchievementDay,
  type ActivityFields,
} from './achievement'
import type { BadgeId, DayRecord, Reward } from './types'

/* ==========================================================================
   レベル
   ========================================================================== */

/**
 * レベルは **既存のポイントから計算するだけ**。
 * 新しい通貨は増やさない。ポイントを書き換えることもしない。
 *
 * 1 レベルの幅を一定（100pt）にすると、続けるほど間隔が空いて
 * 「上がらなくなった」と感じやすい。
 * そこで最初は早く上がり、あとはゆるやかに広がる形にする。
 */
const LEVEL_STEPS = [0, 50, 120, 220, 350, 520, 730, 990, 1300, 1670] as const

/** 10 レベルより先は、この幅ずつ上がる */
const LEVEL_STEP_AFTER = 450

export interface LevelInfo {
  /** いまのレベル（1 から始まる） */
  level: number
  /** このレベルに上がったときの必要ポイント */
  levelStartPoints: number
  /** 次のレベルに必要なポイント */
  nextLevelPoints: number
  /** 次のレベルまであと何ポイントか */
  pointsToNext: number
  /** このレベル内での進み具合（0〜1） */
  progressRate: number
}

/** 指定レベルに到達するのに必要な累計ポイント */
export function pointsForLevel(level: number): number {
  if (level <= 1) return 0
  const index = level - 1
  if (index < LEVEL_STEPS.length) return LEVEL_STEPS[index]
  const extra = index - (LEVEL_STEPS.length - 1)
  return LEVEL_STEPS[LEVEL_STEPS.length - 1] + extra * LEVEL_STEP_AFTER
}

/** ためたポイントからレベルを求める */
export function calculateLevel(totalPoints: number): LevelInfo {
  const points = Number.isFinite(totalPoints) && totalPoints > 0 ? totalPoints : 0

  let level = 1
  while (points >= pointsForLevel(level + 1)) level += 1

  const levelStartPoints = pointsForLevel(level)
  const nextLevelPoints = pointsForLevel(level + 1)
  const span = nextLevelPoints - levelStartPoints

  return {
    level,
    levelStartPoints,
    nextLevelPoints,
    pointsToNext: Math.max(0, nextLevelPoints - points),
    progressRate: span > 0 ? Math.min(1, (points - levelStartPoints) / span) : 0,
  }
}

/* ==========================================================================
   積み重ねの集計（バッジの条件に使う）
   ========================================================================== */

export interface LifetimeTotals {
  /** どれか 1 つでも目標に届いた日の数 */
  achievedDays: number
  /** 記録した運動時間の合計（分） */
  totalMinutes: number
  /** 1 日に 2 種類以上の運動で目標に届いた日の数 */
  varietyDays: number
}

export function buildLifetimeTotals(
  records: readonly DayRecord[],
  activities?: readonly GoalActivity[],
): LifetimeTotals {
  let achievedDays = 0
  let totalMinutes = 0
  let varietyDays = 0

  for (const record of records) {
    if (isAchievementDay(record, activities)) achievedDays += 1
    totalMinutes += getTotalActiveMinutes(record, activities)
    if (countAchievedGoals(record, activities) >= 2) varietyDays += 1
  }

  return { achievedDays, totalMinutes, varietyDays }
}

/* ==========================================================================
   バッジの進み具合
   ========================================================================== */

export interface BadgeProgressInfo {
  badgeId: BadgeId
  earned: boolean
  /** いまの数値 */
  current: number
  /** 必要な数値 */
  target: number
  /** 「あと2回」のような、そのまま画面に出せる言葉。達成済みなら null */
  remainingLabel: string | null
}

/** 「あと○」の言い方を作る。単位は呼び出し側が決める。 */
export function formatRemaining(
  current: number,
  target: number,
  unit: string,
): string | null {
  if (current >= target) return null
  return `あと${target - current}${unit}`
}

/* ==========================================================================
   月ごとの成果（レポート用）
   ========================================================================== */

export interface MonthlyAchievement {
  monthKey: string
  /** 目標に届いた日数 */
  achievedDays: number
  /** 記録した日数 */
  recordedDays: number
  /** 積み重ねた時間（分） */
  totalMinutes: number
  /** その月に獲得したバッジの数 */
  badgeCount: number
  /** その月に受け取ったごほうびの数 */
  rewardCount: number
}

interface EarnedBadgeLike {
  earnedDate: BusinessDate
}

/**
 * 「今月これだけできた」を、既存データから組み立てる。
 * 新しい入力は一切求めない。
 */
export function buildMonthlyAchievement(
  records: readonly DayRecord[],
  badges: readonly EarnedBadgeLike[],
  rewards: readonly Reward[],
  today: BusinessDate,
  activities?: readonly GoalActivity[],
): MonthlyAchievement {
  const monthKey = getMonthKey(today)

  /* ⚠️ 日付として使えない値で `getMonthKey` を呼ばないこと。
     中で例外を投げるため、**壊れた 1 件でこの画面ごと開かなくなる**。
     数え上げは「読める日付だけを数える」で十分。 */
  const inMonth = records.filter(
    (record) =>
      isValidBusinessDate(record.date) &&
      getMonthKey(record.date) === monthKey &&
      record.date <= today,
  )

  const totals = buildLifetimeTotals(inMonth, activities)

  const badgeCount = badges.filter(
    (badge) =>
      isValidBusinessDate(badge.earnedDate) && getMonthKey(badge.earnedDate) === monthKey,
  ).length

  const rewardCount = rewards.filter(
    (reward) =>
      reward.redeemed &&
      typeof reward.redeemedAt === 'string' &&
      reward.redeemedAt.slice(0, 7) === monthKey,
  ).length

  return {
    monthKey,
    achievedDays: totals.achievedDays,
    recordedDays: inMonth.length,
    totalMinutes: totals.totalMinutes,
    badgeCount,
    rewardCount,
  }
}

/* ==========================================================================
   おかえり（休んだあとに戻ってきたこと）
   ========================================================================== */

export interface ComebackInfo {
  /** 今日が「お休みのあとに戻ってきた日」か */
  isComeback: boolean
  /** 何日ぶりか（前回の記録からの日数） */
  daysAway: number
}

type ComebackRecord = ActivityFields & Pick<DayRecord, 'date' | 'isLightMode'>

/**
 * お休みのあとに戻ってきたところかどうかを見る。
 *
 * ── 設計の意図 ────────────────────────────────
 * このアプリでは、連続が途切れたことを責めない。
 * 逆に **戻ってきたこと自体を成果として扱う**。
 *
 * そのため「今日まだ記録していなくても」判定できるようにしてある。
 * アプリを開いた時点で迎えたいので、記録を待たない。
 * ──────────────────────────────────────────────
 */
export function detectComeback(
  records: readonly ComebackRecord[],
  today: BusinessDate,
  activities?: readonly GoalActivity[],
): ComebackInfo {
  const past = records
    .filter((record) => record.date < today && countsTowardContinuity(record, activities))
    .map((record) => record.date)
    .sort()

  const last = past[past.length - 1]
  // はじめて使う人には「おかえり」と言わない
  if (!last) return { isComeback: false, daysAway: 0 }

  const gap = differenceInDays(last, today)
  // 1 日空いただけ（昨日やっている）は「戻ってきた」ではない
  return { isComeback: gap >= 2, daysAway: gap }
}

/* ==========================================================================
   保存したあとの、ひとことの手ごたえ
   ========================================================================== */

/**
 * 記録を保存したあとに添える一言を作る。
 *
 * ── 決めごと ──────────────────────────────────
 * - **1 回の保存につき 1 つだけ**。並べて出さない。
 * - 目標に届かなかったときも、必ず積み重ねを認める言い方にする。
 * - 責める言葉は使わない。
 * ──────────────────────────────────────────────
 */
export function buildSaveHighlight(input: {
  /** 今日あらたに目標へ届いた運動の数 */
  newlyAchieved: number
  /** 今週すでに目標へ届いた日数 */
  achievedThisWeek: number
  /** 今週のうち、もう過ぎた日数 */
  elapsedThisWeek: number
  /** その日いまの時点で積み重ねた合計時間（分） */
  todayMinutes: number
  /** その記録が「今日」のものか。過去の日を書き直したときは false。 */
  isToday?: boolean
}): string | null {
  const { newlyAchieved, achievedThisWeek, elapsedThisWeek, todayMinutes } = input
  // 過去の日を書き直したときに「今日」と言わない
  const day = input.isToday === false ? 'この日' : '今日'

  if (newlyAchieved > 0) {
    // 今週の様子を添えて、点ではなく流れとして見せる
    if (elapsedThisWeek > 0 && achievedThisWeek > 0) {
      return `${day}の目標を達成しました。その週は${elapsedThisWeek}日のうち${achievedThisWeek}日できています`
    }
    return `${day}の目標を達成しました`
  }

  if (todayMinutes > 0) {
    return `${day}は${todayMinutes}分 積み重ねました`
  }

  return null
}

/* ==========================================================================
   連続日数の見せ方
   ========================================================================== */

/**
 * 連続日数の表示。
 *
 * ── なぜ関数にするか ────────────────────────────
 * 連続が途切れた日に「0日」と出すと、
 * せっかく戻ってきた人に「ふりだしに戻った」と突きつけることになる。
 * このアプリでは連続日数を最重要の指標にしない方針なので、
 * 0 のときは数字を出さず、これから始まることを示す。
 * ──────────────────────────────────────────────
 */
export function formatStreakDisplay(currentStreak: number): string {
  if (!Number.isFinite(currentStreak) || currentStreak <= 0) return '今日から'
  return `${currentStreak}日`
}
