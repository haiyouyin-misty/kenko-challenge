/**
 * 本人が決める運動（カスタム運動）。
 *
 * ── なぜこの形にしたか ──────────────────────────
 * 2026-08-18 まで、運動は「ウォーキング / トランポリン / ダンベルトレーニング」の
 * 3 種目・目標 30 分に固定されていた。
 * 本人が「ヨガを 20分」「ストレッチを 10分」と決められるようにするため、
 * 運動そのものをデータにした。
 *
 * ここは純粋関数だけ。React・IndexedDB・ブラウザ API に依存しない。
 * ──────────────────────────────────────────────
 *
 * ## 壊さないための 3 つの約束
 *
 * 1. **消しても記録は残る。** 削除は `archived: true` にするだけ。
 *    過去の記録・ポイント・バッジは一切消えない。
 * 2. **目標を変えても過去は動かない。** 達成判定に使った目標時間は
 *    `DayRecord.activityTargets` に控えてあり、そちらが優先される。
 * 3. **最初の 3 種目の id は変えない。** ポイントの transactionKey が
 *    `2026-08-03:walking30` の形で保存済みのため、id を変えると
 *    過去のポイントが作り直しになる。
 */

import type { ActivitySetting, DayRecord } from './types'
import {
  ACTIVITY_DEFINITIONS,
  MAX_ACTIVITY_NAME_LENGTH,
  MAX_TARGET_MINUTES,
  MIN_TARGET_MINUTES,
} from './types'

/* ==========================================================================
   最初から入っている運動
   ========================================================================== */

/** 既定の目標時間（分）。以前の固定値をそのまま初期値にする。 */
export const DEFAULT_TARGET_MINUTES = 30

/** 最初から入っている 3 種目の id。ポイントのキーと対応するため変更しない。 */
export const BUILT_IN_ACTIVITY_IDS = ['walking', 'trampoline', 'dumbbell'] as const
export type BuiltInActivityId = (typeof BUILT_IN_ACTIVITY_IDS)[number]

const BUILT_IN_ID_SET = new Set<string>(BUILT_IN_ACTIVITY_IDS)

export function isBuiltInActivityId(id: string): id is BuiltInActivityId {
  return BUILT_IN_ID_SET.has(id)
}

/** 最初から入っている運動に対応する、`DayRecord` 上の旧フィールド名 */
export const LEGACY_MINUTE_FIELDS = {
  walking: 'walkingMinutes',
  trampoline: 'trampolineMinutes',
  dumbbell: 'dumbbellMinutes',
} as const satisfies Record<BuiltInActivityId, keyof DayRecord>

/** 新しい利用者に用意する初期の運動一覧 */
export function buildDefaultActivities(
  userId: string,
  timestamp: string,
): ActivitySetting[] {
  return ACTIVITY_DEFINITIONS.map((definition, index) => ({
    id: definition.kind,
    userId,
    name: definition.label,
    emoji: definition.emoji,
    targetMinutes: DEFAULT_TARGET_MINUTES,
    order: index,
    archived: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  }))
}

/* ==========================================================================
   数値の安全な読み取り
   ========================================================================== */

/** 分数として妥当な値だけを通す。壊れた値・負の値は 0 にする。 */
export function sanitizeMinutes(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0
  return Math.min(MAX_TARGET_MINUTES, Math.round(value))
}

/** 目標時間として妥当な値だけを通す。壊れていれば既定値に倒す。 */
export function sanitizeTargetMinutes(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_TARGET_MINUTES
  const rounded = Math.round(value)
  if (rounded < MIN_TARGET_MINUTES) return MIN_TARGET_MINUTES
  if (rounded > MAX_TARGET_MINUTES) return MAX_TARGET_MINUTES
  return rounded
}

/* ==========================================================================
   記録からの読み取り
   ========================================================================== */

/** 分数マップだけを持っていればよい形（テストや保存前の入力でも使える） */
export interface ActivityMinutesSource {
  activityMinutes?: Record<string, number>
  walkingMinutes?: number
  trampolineMinutes?: number
  dumbbellMinutes?: number
}

/**
 * ある運動の、その日の分数。
 *
 * 新しい `activityMinutes` を見て、無ければ旧フィールドへ落ちる。
 * 旧データ・旧バックアップから読んでも 0 分扱いにならない。
 */
export function getActivityMinutes(
  record: ActivityMinutesSource,
  activityId: string,
): number {
  const fromMap = record.activityMinutes?.[activityId]
  if (fromMap !== undefined) return sanitizeMinutes(fromMap)

  if (isBuiltInActivityId(activityId)) {
    return sanitizeMinutes(record[LEGACY_MINUTE_FIELDS[activityId]])
  }
  return 0
}

/**
 * その日の判定に使う目標時間。
 *
 * 記録側に控えがあればそれを使う（＝あとから設定を変えても過去は動かない）。
 * 控えが無い古い記録は、いまの設定値で判定する。
 */
export function getEffectiveTarget(
  record: Pick<DayRecord, 'activityTargets'>,
  activity: Pick<ActivitySetting, 'id' | 'targetMinutes'>,
): number {
  const snapshot = record.activityTargets?.[activity.id]
  if (typeof snapshot === 'number' && Number.isFinite(snapshot) && snapshot > 0) {
    return Math.round(snapshot)
  }
  return sanitizeTargetMinutes(activity.targetMinutes)
}

export type AchievementRecord = ActivityMinutesSource &
  Pick<DayRecord, 'activityTargets'>

/** その運動の目標に届いたか */
export function isActivityGoalAchieved(
  record: AchievementRecord,
  activity: Pick<ActivitySetting, 'id' | 'targetMinutes'>,
): boolean {
  return getActivityMinutes(record, activity.id) >= getEffectiveTarget(record, activity)
}

/** 目標までの残り分数（達成済みなら 0） */
export function getRemainingForActivity(
  record: AchievementRecord,
  activity: Pick<ActivitySetting, 'id' | 'targetMinutes'>,
): number {
  return Math.max(0, getEffectiveTarget(record, activity) - getActivityMinutes(record, activity.id))
}

/** 記録された運動時間の合計（分）。設定に無い運動の分も数える。 */
export function getTotalMinutes(
  record: ActivityMinutesSource,
  activities: readonly Pick<ActivitySetting, 'id'>[],
): number {
  const ids = new Set(activities.map((activity) => activity.id))
  for (const id of BUILT_IN_ACTIVITY_IDS) ids.add(id)
  for (const id of Object.keys(record.activityMinutes ?? {})) ids.add(id)

  let total = 0
  for (const id of ids) total += getActivityMinutes(record, id)
  return total
}

/* ==========================================================================
   一覧の整え方
   ========================================================================== */

/** 画面に出す運動（消していないもの）を並び順で返す */
export function listVisibleActivities(
  activities: readonly ActivitySetting[],
): ActivitySetting[] {
  return activities.filter((activity) => !activity.archived).sort(compareActivities)
}

export function compareActivities(a: ActivitySetting, b: ActivitySetting): number {
  if (a.order !== b.order) return a.order - b.order
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** 次に追加する運動の並び順 */
export function nextActivityOrder(activities: readonly ActivitySetting[]): number {
  return activities.reduce((max, activity) => Math.max(max, activity.order + 1), 0)
}

/**
 * ポイント計算に使う運動一覧。
 *
 * **消した運動も含める。** 消した瞬間に過去のポイントが減ってしまわないようにする。
 */
export function activitiesForScoring(
  activities: readonly ActivitySetting[],
): ActivitySetting[] {
  return [...activities].sort(compareActivities)
}

/* ==========================================================================
   入力の検証（画面にそのまま出せる日本語を返す）
   ========================================================================== */

export interface ActivityDraft {
  name: string
  targetMinutes: number
}

/**
 * 運動名の確認。責める言い方をしない。
 * 同じ名前の運動があるときは、取り違えを防ぐため断る。
 */
export function validateActivityName(
  name: string,
  existing: readonly ActivitySetting[],
  selfId?: string,
): string | null {
  const trimmed = name.trim()
  if (trimmed.length === 0) return '運動の名前を入れてください'
  if (trimmed.length > MAX_ACTIVITY_NAME_LENGTH) {
    return `名前は${MAX_ACTIVITY_NAME_LENGTH}文字までにしてください`
  }

  const duplicated = existing.some(
    (activity) =>
      activity.id !== selfId &&
      !activity.archived &&
      activity.name.trim() === trimmed,
  )
  if (duplicated) return '同じ名前の運動がすでにあります'

  return null
}

/** 目標時間の確認 */
export function validateTargetMinutes(value: number): string | null {
  if (!Number.isFinite(value)) return '目標の時間を数字で入れてください'
  if (!Number.isInteger(value)) return '目標の時間は 1分きざみで入れてください'
  if (value < MIN_TARGET_MINUTES) return `目標の時間は${MIN_TARGET_MINUTES}分以上にしてください`
  if (value > MAX_TARGET_MINUTES) return `目標の時間は${MAX_TARGET_MINUTES}分までにしてください`
  return null
}

/* ==========================================================================
   進み具合の文言
   ========================================================================== */

/* 「12 / 30分」の表示は `ActivityInput` が直接組み立てている。
   数字を大きく、「/ 30分」を小さく見せる必要があり、
   文字列ひとつでは表せないため、ここに整形関数は置かない。 */

/**
 * 運動カードに出す一言。
 * 目標に届かなかったことを責める言い方はしない。
 *
 * ── `needsRest` について（CLAUDE.md §9）────────────
 * 痛みや体調不良を記録した日は、**運動を促さない**。
 *
 * 促しの言葉（「10分だけでも してみませんか？」「あと10分です！」）を
 * 出したままだと、画面の上で「今日は無理せず休みましょう」と言いながら、
 * すぐ下で運動を勧めることになる。**言っていることが食い違う。**
 *
 * 入力そのものは残す。実際に動けた日は記録できたほうがよいため。
 * 変えるのは言葉だけにする。
 * ──────────────────────────────────────────────
 */
export function buildActivityProgressMessage(
  name: string,
  minutes: number,
  target: number,
  needsRest = false,
): string {
  // 届いた日は、体調が悪くても素直に認める
  if (minutes >= target) return `✓ ${name}達成！`

  if (needsRest) {
    if (minutes > 0) return `${minutes}分 動けました。今日は無理をしないでください`
    return '今日は休んで大丈夫です'
  }

  if (minutes <= 0) {
    const gentle = Math.min(10, target)
    return `${gentle}分だけでも ${name}してみませんか？`
  }
  return `${minutes}分 積み重ねました。あと${target - minutes}分です！`
}

/* ==========================================================================
   ワンタップで選べる時間の候補
   ========================================================================== */

/**
 * 目標時間から、ワンタップで選べる候補を作る。
 *
 * ── 決めごと ──────────────────────────────────
 * - **目標そのものが必ず候補に入る**（いちばん押したい値が押せる）
 * - 目標より少ない値も入れる（途中まででも記録してほしい）
 * - 5 個まで。360px 幅に 1 行で収めるため。
 * - 目標 30分 のときは、これまでどおり 10 / 20 / 30 / 45 / 60 になる。
 * ──────────────────────────────────────────────
 */
export function buildMinuteOptions(target: number): number[] {
  const goal = sanitizeTargetMinutes(target)
  const step = goal >= 10 ? 5 : 1
  const roundTo = (value: number) => Math.max(step, Math.round(value / step) * step)

  const candidates = [
    roundTo(goal / 3),
    roundTo((goal * 2) / 3),
    goal,
    roundTo(goal * 1.5),
    goal * 2,
  ]

  const unique = new Set<number>()
  for (const value of candidates) {
    if (value > 0 && value <= MAX_TARGET_MINUTES) unique.add(value)
  }
  unique.add(goal)

  // 5 個に満たないときは、目標の倍数を足していく
  let extra = goal * 2
  while (unique.size < 5) {
    extra += goal
    if (extra > MAX_TARGET_MINUTES) break
    unique.add(extra)
  }

  return [...unique].sort((a, b) => a - b).slice(0, 5)
}

/* ==========================================================================
   記録側の正規化
   ========================================================================== */

/**
 * 記録の分数マップを整える。
 *
 * - 旧フィールドしか持たない記録に、マップを作ってあげる
 * - 壊れた値を 0 に倒す
 * - マップ側を正とし、旧フィールドへ同じ値を書き戻す（古い版との互換用）
 */
export function normalizeActivityMinutes(
  record: ActivityMinutesSource,
): Record<string, number> {
  const result: Record<string, number> = {}

  for (const [id, value] of Object.entries(record.activityMinutes ?? {})) {
    if (typeof id !== 'string' || id.length === 0) continue
    result[id] = sanitizeMinutes(value)
  }

  for (const id of BUILT_IN_ACTIVITY_IDS) {
    if (result[id] === undefined) {
      result[id] = sanitizeMinutes(record[LEGACY_MINUTE_FIELDS[id]])
    }
  }

  return result
}

/**
 * **渡された運動の分数だけ** を取り出す（2026-12-16）。
 *
 * `normalizeActivityMinutes` は、渡されていない最初の 3 種目を 0 分で埋める。
 * 保存のときにそれを重ねると「渡していない」が「0 分にする」に変わり、
 * 別のタブで保存した運動が消えてしまう。保存のときはこちらを使う。
 */
export function pickActivityMinutes(
  source: ActivityMinutesSource,
): Record<string, number> {
  const result: Record<string, number> = {}

  for (const [id, value] of Object.entries(source.activityMinutes ?? {})) {
    if (id.length > 0) result[id] = sanitizeMinutes(value)
  }

  for (const id of BUILT_IN_ACTIVITY_IDS) {
    const legacy = source[LEGACY_MINUTE_FIELDS[id]]
    if (result[id] === undefined && legacy !== undefined) {
      result[id] = sanitizeMinutes(legacy)
    }
  }

  return result
}

/** 目標時間の控えを整える。壊れた値は捨てる（＝いまの設定で判定される）。 */
export function normalizeActivityTargets(
  targets: Record<string, number> | undefined,
): Record<string, number> {
  const result: Record<string, number> = {}
  for (const [id, value] of Object.entries(targets ?? {})) {
    if (typeof id !== 'string' || id.length === 0) continue
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue
    result[id] = Math.min(MAX_TARGET_MINUTES, Math.round(value))
  }
  return result
}

/**
 * 保存しようとしている記録に「いまの目標時間」を控える。
 *
 * すでに控えのある運動は **上書きしない**。
 * 一度判定に使った目標は、その日の分としてそのまま残す。
 */
export function withTargetSnapshot(
  targets: Record<string, number> | undefined,
  activities: readonly ActivitySetting[],
): Record<string, number> {
  const result = normalizeActivityTargets(targets)
  for (const activity of activities) {
    if (result[activity.id] === undefined) {
      result[activity.id] = sanitizeTargetMinutes(activity.targetMinutes)
    }
  }
  return result
}

/**
 * 「今日」の記録の控えを、いまの設定へ揃え直す。
 *
 * 目標時間を変えた直後は、今日の分だけは新しい目標で見たい。
 * 過去日には決して使わない。
 */
export function refreshTodayTargets(
  activities: readonly ActivitySetting[],
): Record<string, number> {
  const result: Record<string, number> = {}
  for (const activity of activities) {
    result[activity.id] = sanitizeTargetMinutes(activity.targetMinutes)
  }
  return result
}
