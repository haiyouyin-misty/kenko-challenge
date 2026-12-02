/**
 * ポイント計算。
 *
 * ── 設計の中心にある考え方 ──────────────────────────────
 * ポイントは「加算していく数値」ではなく、
 * **記録内容から一意に導出される PointTransaction の集合** として扱う。
 *
 *   記録 ──(純粋関数)──▶ あるべき transaction 集合 ──(差分)──▶ 保存
 *
 * transactionKey は同じ出来事に対して必ず同じ値になるため、
 * 「30分 → 0分 → 30分」と編集を繰り返しても、
 * 集合の内容は変わらず、ポイントが増えることはない。
 *
 * `points += 10` のような加算は、このモジュールの内外を問わず書かない。
 * ────────────────────────────────────────────────
 */

import type { BusinessDate } from './date'
import { differenceInDays, endOfWeek, getWeekKey, startOfWeek } from './date'
import type { ActivityFields } from './achievement'
import { countsTowardContinuity, isBothAchieved } from './achievement'
import {
  DEFAULT_TARGET_MINUTES,
  isActivityGoalAchieved,
  isBuiltInActivityId,
  type AchievementRecord,
} from './activities'
import { getWeeklySweetCount, isWithinWeeklySweetLimit } from './sweets'
import type {
  ActivitySetting,
  DayRecord,
  PointReason,
  PointTransaction,
  PointTransactionDraft,
} from './types'
import { ACTIVITY_DEFINITIONS } from './types'

/** 配点表。運動は目標時間にかかわらず一律 +10（達成のしやすさで差をつけない）。 */
export const POINT_VALUES = {
  walking: 10,
  trampoline: 10,
  dumbbell: 10,
  activity: 10,
  bothBonus: 5,
  weeklySweets: 20,
  returnBonus: 5,
} as const satisfies Record<PointReason, number>

/**
 * transactionKey の接尾辞。
 * 値を変えると過去のポイントが再計算されるため変更しない。
 * 1 日 1 種目につき 1 つしかキーが作られないため、二重付与は構造的に起きない。
 *
 * 本人が追加した運動には `activity:<id>` を使う。id は作成時に一度決まり
 * 変わらないので、名前や目標時間を変えてもキーはずれない。
 */
const KEY_SUFFIX = {
  walking: 'walking30',
  trampoline: 'trampoline30',
  dumbbell: 'dumbbell30',
  activity: 'activity',
  bothBonus: 'bothBonus',
  returnBonus: 'returnBonus',
  weeklySweets: 'weeklySweets',
} as const satisfies Record<PointReason, string>

/** 日単位のポイントのキー。例: `2026-08-03:walking30` */
export function buildDailyTransactionKey(
  date: BusinessDate,
  reason: Exclude<PointReason, 'weeklySweets' | 'activity'>,
): string {
  return `${date}:${KEY_SUFFIX[reason]}`
}

/**
 * 運動 1 種目分のキー。
 * 最初から入っている 3 種目は、以前保存したキーをそのまま使い続ける。
 */
export function buildActivityTransactionKey(
  date: BusinessDate,
  activityId: string,
): string {
  if (isBuiltInActivityId(activityId)) {
    return `${date}:${KEY_SUFFIX[activityId]}`
  }
  return `${date}:${KEY_SUFFIX.activity}:${activityId}`
}

/** 週単位のポイントのキー。例: `2026-W32:weeklySweets` */
export function buildWeeklyTransactionKey(dateInWeek: BusinessDate): string {
  return `${getWeekKey(dateInWeek)}:${KEY_SUFFIX.weeklySweets}`
}

function draft(
  targetDate: BusinessDate,
  transactionKey: string,
  reason: PointReason,
  activityId?: string,
): PointTransactionDraft {
  const result: PointTransactionDraft = {
    targetDate,
    transactionKey,
    reason,
    points: POINT_VALUES[reason],
  }
  if (activityId !== undefined) result.activityId = activityId
  return result
}

/* ==========================================================================
   1 日分
   ========================================================================== */

/** ポイント計算に必要な運動の情報だけ */
export type ScoringActivity = Pick<ActivitySetting, 'id' | 'targetMinutes'>

/**
 * 運動の設定が渡されなかったときに使う既定。
 *
 * 設定を導入する前に書かれた呼び出し（およびドメインのテスト）が
 * 今までどおり「3 種目・30分」で動くようにするための後方互換。
 */
export const DEFAULT_SCORING_ACTIVITIES: readonly ScoringActivity[] =
  ACTIVITY_DEFINITIONS.map((definition) => ({
    id: definition.kind,
    targetMinutes: DEFAULT_TARGET_MINUTES,
  }))

function resolveActivities(
  activities?: readonly ScoringActivity[],
): readonly ScoringActivity[] {
  return activities && activities.length > 0 ? activities : DEFAULT_SCORING_ACTIVITIES
}

type DailyPointRecord = ActivityFields & AchievementRecord

/** ポイント理由。最初の 3 種目だけは専用の理由名を持つ。 */
function reasonForActivity(activityId: string): PointReason {
  return isBuiltInActivityId(activityId) ? activityId : 'activity'
}

/**
 * その日の記録だけで決まるポイント。
 * 各運動が目標に届くごとに +10、ウォーキングとトランポリンの両方達成で +5。
 * 週次ボーナスや復帰ボーナスは日をまたぐ判断が要るためここには含めない。
 */
export function calculateDailyPoints(
  record: DailyPointRecord,
  activities?: readonly ScoringActivity[],
): number {
  const list = resolveActivities(activities)
  let total = 0
  for (const activity of list) {
    if (isActivityGoalAchieved(record, activity)) {
      total += POINT_VALUES[reasonForActivity(activity.id)]
    }
  }
  if (isBothAchieved(record, list)) total += POINT_VALUES.bothBonus
  return total
}

/**
 * その日の記録から導出される transaction。
 *
 * 1 種目につき 1 件しか作られないため、同じ日に何度保存しても
 * 生成される集合は同一になり、ポイントは増えない。
 */
export function buildDailyTransactions(
  record: DailyPointRecord & Pick<DayRecord, 'date'>,
  activities?: readonly ScoringActivity[],
): PointTransactionDraft[] {
  const list = resolveActivities(activities)
  const drafts: PointTransactionDraft[] = []

  for (const activity of list) {
    if (!isActivityGoalAchieved(record, activity)) continue
    drafts.push(
      draft(
        record.date,
        buildActivityTransactionKey(record.date, activity.id),
        reasonForActivity(activity.id),
        activity.id,
      ),
    )
  }

  if (isBothAchieved(record, list)) {
    drafts.push(
      draft(record.date, buildDailyTransactionKey(record.date, 'bothBonus'), 'bothBonus'),
    )
  }

  return drafts
}

/* ==========================================================================
   おかえりボーナス
   ========================================================================== */

type ContinuityRecord = ActivityFields & Pick<DayRecord, 'date' | 'isLightMode'>

function collectContinuityDates(
  records: readonly ContinuityRecord[],
  activities?: readonly ScoringActivity[],
): BusinessDate[] {
  return records
    .filter((record) => countsTowardContinuity(record, activities))
    .map((record) => record.date)
    .sort()
}

/**
 * その日が「お休みのあとに戻ってきた日」かどうか。
 *
 * 条件:
 *   - その日が継続にカウントされる日である
 *   - それ以前にも継続日が存在する（初回の記録は「復帰」ではない）
 *   - 直前の継続日との間に、1 日以上の空きがある
 *
 * 記録から導出されるため、あとから空白の日を埋めれば
 * このボーナスは自動的に取り消される（reconcile で削除される）。
 */
export function detectReturnBonus(
  records: readonly ContinuityRecord[],
  date: BusinessDate,
  activities?: readonly ScoringActivity[],
): boolean {
  const target = records.find((record) => record.date === date)
  if (!target || !countsTowardContinuity(target, activities)) return false

  const continuityDates = collectContinuityDates(records, activities)
  let previous: BusinessDate | null = null
  for (const candidate of continuityDates) {
    if (candidate >= date) break
    previous = candidate
  }
  if (previous === null) return false

  return differenceInDays(previous, date) >= 2
}

/* ==========================================================================
   甘いもの週間ボーナス
   ========================================================================== */

type WeeklyBonusRecord = Pick<DayRecord, 'date' | 'ateSweets'>

/**
 * 指定した週の甘いもの週間ボーナス。条件を満たさなければ null。
 *
 * 週が終わってから確定させる（仕様の「週末 +20pt」）。
 * 記録が 1 日も無い週には付与しない（何もしていない週を賞与対象にしない）。
 */
export function calculateWeeklySweetBonus(
  records: readonly WeeklyBonusRecord[],
  dateInWeek: BusinessDate,
  today: BusinessDate,
): PointTransactionDraft | null {
  const weekStart = startOfWeek(dateInWeek)
  const weekEnd = endOfWeek(dateInWeek)

  // 週が終わるまでは確定しない
  if (today < weekEnd) return null

  const hasRecordInWeek = records.some(
    (record) => record.date >= weekStart && record.date <= weekEnd,
  )
  if (!hasRecordInWeek) return null

  const count = getWeeklySweetCount(records, weekStart)
  if (!isWithinWeeklySweetLimit(count)) return null

  return draft(weekStart, buildWeeklyTransactionKey(weekStart), 'weeklySweets')
}

/* ==========================================================================
   全体の導出
   ========================================================================== */

/**
 * 全ての記録から「あるべき transaction 集合」を導出する。
 *
 * この関数が唯一のポイント算出経路であり、
 * ここを通さずにポイントを作ってはいけない。
 */
export function buildExpectedTransactions(
  records: readonly DayRecord[],
  today: BusinessDate,
  activities?: readonly ScoringActivity[],
): PointTransactionDraft[] {
  // 未来日の記録は集計対象にしない
  const target = records.filter((record) => record.date <= today)
  const list = resolveActivities(activities)
  const drafts: PointTransactionDraft[] = []

  for (const record of target) {
    drafts.push(...buildDailyTransactions(record, list))
    if (detectReturnBonus(target, record.date, list)) {
      drafts.push(
        draft(
          record.date,
          buildDailyTransactionKey(record.date, 'returnBonus'),
          'returnBonus',
        ),
      )
    }
  }

  // 記録が存在する週それぞれについて、週間ボーナスを判定する
  const weekStarts = new Set(target.map((record) => startOfWeek(record.date)))
  for (const weekStart of weekStarts) {
    const bonus = calculateWeeklySweetBonus(target, weekStart, today)
    if (bonus) drafts.push(bonus)
  }

  // 念のため transactionKey で重複を排除する（構造上は発生しない）
  const seen = new Set<string>()
  return drafts.filter((item) => {
    if (seen.has(item.transactionKey)) return false
    seen.add(item.transactionKey)
    return true
  })
}

/* ==========================================================================
   保存済みとの差分
   ========================================================================== */

export interface ReconcileResult {
  toInsert: PointTransactionDraft[]
  toDelete: PointTransaction[]
  unchanged: PointTransaction[]
}

function isSameTransaction(
  stored: PointTransaction,
  expected: PointTransactionDraft,
): boolean {
  return (
    stored.points === expected.points &&
    stored.reason === expected.reason &&
    stored.targetDate === expected.targetDate
  )
}

/**
 * 保存済み transaction と、あるべき集合との差分を求める。
 *
 * - 既にあるものは再挿入しない → 二重付与が起きない
 * - 条件を満たさなくなったものは削除する → 記録の修正が正しく反映される
 */
export function reconcileTransactions(
  existing: readonly PointTransaction[],
  expected: readonly PointTransactionDraft[],
): ReconcileResult {
  const expectedByKey = new Map(expected.map((item) => [item.transactionKey, item]))
  const seenKeys = new Set<string>()

  const toDelete: PointTransaction[] = []
  const unchanged: PointTransaction[] = []

  for (const stored of existing) {
    const match = expectedByKey.get(stored.transactionKey)
    // 同じキーが保存済みに複数あれば、2 件目以降は不正なので削除する
    if (!match || seenKeys.has(stored.transactionKey)) {
      toDelete.push(stored)
      continue
    }
    seenKeys.add(stored.transactionKey)
    if (isSameTransaction(stored, match)) {
      unchanged.push(stored)
    } else {
      // 配点や対象日が変わった場合は作り直す
      toDelete.push(stored)
    }
  }

  const keptKeys = new Set(unchanged.map((item) => item.transactionKey))
  const toInsert = expected.filter((item) => !keptKeys.has(item.transactionKey))

  return { toInsert, toDelete, unchanged }
}

/* ==========================================================================
   集計
   ========================================================================== */

export function sumPoints(
  transactions: readonly Pick<PointTransaction, 'points'>[],
): number {
  return transactions.reduce((total, item) => total + item.points, 0)
}

/** 指定日に紐づくポイント合計 */
export function getPointsForDate(
  transactions: readonly Pick<PointTransaction, 'points' | 'targetDate'>[],
  date: BusinessDate,
): number {
  return sumPoints(transactions.filter((item) => item.targetDate === date))
}

/** 指定期間（両端を含む）のポイント合計 */
export function getPointsInRange(
  transactions: readonly Pick<PointTransaction, 'points' | 'targetDate'>[],
  from: BusinessDate,
  to: BusinessDate,
): number {
  return sumPoints(
    transactions.filter((item) => item.targetDate >= from && item.targetDate <= to),
  )
}

/* ==========================================================================
   おかえりボーナスを、運動のポイントと分けて伝える（2026-12-01）
   ========================================================================== */

/**
 * 保存で新しく付いたポイントを「おかえりボーナス」とそれ以外に分ける。
 *
 * ── なぜ分けるか（2026-12-01 ご本人の指示）──────────────
 * 休み明けの日に運動を記録すると、運動の +10pt とおかえりボーナスの +5pt が
 * 合わさって「+15pt」と出ていた。これでは、戻ってきたこと自体に点が付いたことが
 * 伝わりにくい。おかえりボーナスは、運動のポイントとは別に知らせる。
 *
 * **見せ方を分けるだけ**。ポイントの付け方・合計（今日のポイント・ためたポイント）は変えない。
 * ──────────────────────────────────────────────
 */
export function splitEarnedPoints(
  earned: readonly Pick<PointTransaction, 'points' | 'reason'>[],
): { regular: number; returnBonus: number } {
  return {
    regular: sumPoints(earned.filter((item) => item.reason !== 'returnBonus')),
    returnBonus: sumPoints(earned.filter((item) => item.reason === 'returnBonus')),
  }
}

/**
 * その日に付いている「おかえりボーナス」のポイント（無ければ 0）。
 *
 * ホームの知らせに使う。記録から導出された transaction を **読むだけ** で、何も保存しない。
 * 記録を消してボーナスの条件から外れれば、reconcile でボーナスが消え、知らせも消える。
 */
export function getReturnBonusPointsForDate(
  transactions: readonly Pick<PointTransaction, 'points' | 'targetDate' | 'reason'>[],
  date: BusinessDate,
): number {
  return sumPoints(
    transactions.filter((item) => item.targetDate === date && item.reason === 'returnBonus'),
  )
}
