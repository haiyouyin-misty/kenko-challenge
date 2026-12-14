/**
 * アプリ全体で共有するドメイン型。
 *
 * ここには「データの形」だけを置く。計算ロジックは各ドメインモジュールへ。
 * TypeScript の `erasableSyntaxOnly` を有効にしているため enum は使わず、
 * `as const` オブジェクト + ユニオン型で表現する。
 *
 * ── 2026-08-05 の仕様変更 ──────────────────────
 * 家族共有機能を廃止した。役割（mother / supporter）・家族グループ・
 * 共有設定・応援メッセージの型はすべて削除済み。
 * このアプリは **本人ひとりが自分の記録を管理する** 単独利用アプリ。
 * ──────────────────────────────────────────────
 */

import type { BusinessDate } from './date'

/* ==========================================================================
   利用者
   ========================================================================== */

export interface UserProfile {
  id: string
  displayName: string
  createdAt: string
  updatedAt: string
}

/* ==========================================================================
   体調
   ========================================================================== */

export const CONDITION_LEVELS = ['great', 'good', 'normal', 'tired', 'unwell'] as const
export type ConditionLevel = (typeof CONDITION_LEVELS)[number]

export interface ConditionOption {
  value: ConditionLevel
  emoji: string
  label: string
  /** 無理をしないよう配慮すべき体調か */
  needsCare: boolean
}

export const CONDITION_OPTIONS: readonly ConditionOption[] = [
  { value: 'great', emoji: '😄', label: 'とても良い', needsCare: false },
  { value: 'good', emoji: '🙂', label: '良い', needsCare: false },
  { value: 'normal', emoji: '😐', label: '普通', needsCare: false },
  { value: 'tired', emoji: '😣', label: '少し疲れた', needsCare: true },
  { value: 'unwell', emoji: '🤒', label: '体調が悪い', needsCare: true },
] as const

/* ==========================================================================
   毎日の習慣
   ========================================================================== */

/**
 * 毎日記録する運動の種類。
 * 追加・変更するときは `ACTIVITY_DEFINITIONS` だけを直せば
 * 画面・集計・ポイントの全てに反映される。
 */
export const ACTIVITY_KINDS = ['walking', 'trampoline', 'dumbbell'] as const
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]

export interface ActivityDefinition {
  kind: ActivityKind
  /** `DayRecord` 上の分数フィールド名 */
  field: 'walkingMinutes' | 'trampolineMinutes' | 'dumbbellMinutes'
  /** 画面に出す正式名称（略さない） */
  label: string
  emoji: string
  /** カレンダーの達成マーク */
  mark: string
}

/**
 * 2026-08-18: 運動は本人が自由に決められるようになった。
 * `ACTIVITY_DEFINITIONS` は **最初から入っている 3 種目の初期値** としてだけ残す。
 * 実際に画面へ出すのは `ActivitySetting`（`src/domain/activities.ts`）。
 */

export const ACTIVITY_DEFINITIONS: readonly ActivityDefinition[] = [
  {
    kind: 'walking',
    field: 'walkingMinutes',
    label: 'ウォーキング',
    emoji: '🚶',
    mark: '🚶',
  },
  {
    kind: 'trampoline',
    field: 'trampolineMinutes',
    label: 'トランポリン',
    emoji: '⭐',
    mark: '⭐',
  },
  {
    kind: 'dumbbell',
    field: 'dumbbellMinutes',
    // 「ダンベル」と略さず、何をするのか分かる名前にする
    label: 'ダンベルトレーニング',
    emoji: '🏋️',
    mark: '🏋️',
  },
] as const

export function getActivityDefinition(kind: ActivityKind): ActivityDefinition {
  const found = ACTIVITY_DEFINITIONS.find((item) => item.kind === kind)
  if (!found) throw new Error(`未知の運動種別: ${kind}`)
  return found
}

/* ==========================================================================
   本人が決める運動（2026-08-18 追加）
   ========================================================================== */

/**
 * 本人が自分で決める運動。名前と目標時間だけを持つ、できるだけ単純な形。
 *
 * ── 設計の約束 ────────────────────────────────
 * - `id` は最初から入っている 3 種目については `'walking' | 'trampoline' |
 *   'dumbbell'` をそのまま使う。過去のポイントのキーと揃えるため。
 * - 消したように見せる操作は `archived: true` にするだけ（**物理削除しない**）。
 *   過去の記録・ポイント・バッジを壊さないため。
 * - 目標時間を変えても、過去の達成判定は変わらない。
 *   判定に使った目標は記録側（`DayRecord.activityTargets`）に控えてある。
 * ──────────────────────────────────────────────
 */
export interface ActivitySetting {
  id: string
  userId: string
  /** 本人が入力した運動名（例: ウォーキング / ヨガ） */
  name: string
  /** 見分けるための絵文字。母が選ばなくてよいよう既定値を用意する。 */
  emoji: string
  /** 1 日の目標時間（分） */
  targetMinutes: number
  /** 並び順。小さいほど上。 */
  order: number
  /** 「消した」状態。記録は残したまま画面から隠す。 */
  archived: boolean
  createdAt: string
  updatedAt: string
}

/** 目標時間として受け付ける範囲（分） */
export const MIN_TARGET_MINUTES = 1
export const MAX_TARGET_MINUTES = 600

/** 運動名の最大文字数 */
export const MAX_ACTIVITY_NAME_LENGTH = 20

/** 1 人が持てる運動の数（画面が長くなりすぎないための上限） */
export const MAX_ACTIVE_ACTIVITIES = 12

/* ==========================================================================
   日々の記録
   ========================================================================== */

export interface DayRecord {
  id: string
  userId: string
  /** JST の業務日（yyyy-MM-dd）。ユーザー内で一意。 */
  date: BusinessDate
  /**
   * 運動ごとの分数。キーは `ActivitySetting.id`。
   *
   * 2026-08-18 以降はこちらが正。下の 3 つの固定フィールドは
   * 古いバックアップ・古い端末のために **同じ値を書き写しておくだけ** の控え。
   */
  activityMinutes?: Record<string, number>
  /**
   * その日の判定に使った目標時間の控え（分）。キーは `ActivitySetting.id`。
   *
   * これがあるおかげで、あとから目標時間を変えても
   * **過去の達成判定とポイントが動かない**。
   */
  activityTargets?: Record<string, number>
  walkingMinutes: number
  trampolineMinutes: number
  /** ダンベルトレーニング（2026-08-05 に追加）。旧データでは 0 として扱う。 */
  dumbbellMinutes: number
  ateSweets: boolean
  condition: ConditionLevel | null
  /** 痛み・違和感があったか */
  hasPain: boolean
  /** 痛みの部位やメモ（任意） */
  painNote: string
  memo: string
  /** 任意記録。未入力は null。 */
  weight: number | null
  /**
   * 本人が「今日はおやすみ」を選んだか（2026-12-01 から。以前の「今日は軽めに」）。
   * 名前は古いが、DB・控えの形を変えないためにそのまま使う。
   * 運動の記録が無い日だけ「おやすみの日」🌿 になる（`isRestDay`）。
   */
  isLightMode: boolean
  /**
   * 運動の時間ボタンが、記録の無い日に新しく作った記録の目印（2026-12-14 から・任意）。
   * 本人が保存する（「今日を記録する」・甘いものなど）と外れる。
   * 運動を取り消して中身が空に戻ったとき、消してよいのはこの目印が `true` の記録だけ。
   * 欄が無い記録（これまでの記録・古い控え）は、本人の記録として扱い消さない。
   * データ層が付け外しする。画面からは渡さない。
   */
  createdByActivityButton?: true
  createdAt: string
  updatedAt: string
}

/** 保存前の入力値（id や日時はデータ層で付与する） */
export type DayRecordInput = Omit<DayRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>

export function createEmptyDayRecordInput(date: BusinessDate): DayRecordInput {
  return {
    date,
    activityMinutes: {},
    activityTargets: {},
    walkingMinutes: 0,
    trampolineMinutes: 0,
    dumbbellMinutes: 0,
    ateSweets: false,
    condition: null,
    hasPain: false,
    painNote: '',
    memo: '',
    weight: null,
    isLightMode: false,
  }
}

/* ==========================================================================
   生理記録（任意機能）
   ========================================================================== */

export const PERIOD_SYMPTOMS = [
  'cramps',
  'headache',
  'fatigue',
  'sleepiness',
  'swelling',
  'appetite',
  'mood',
  'other',
] as const
export type PeriodSymptom = (typeof PERIOD_SYMPTOMS)[number]

export const PERIOD_SYMPTOM_LABELS: Record<PeriodSymptom, string> = {
  cramps: '腹痛',
  headache: '頭痛',
  fatigue: 'だるさ',
  sleepiness: '眠気',
  swelling: 'むくみ',
  appetite: '食欲増加',
  mood: '気分変化',
  other: 'その他',
}

export interface PeriodRecord {
  id: string
  userId: string
  startDate: BusinessDate
  endDate: BusinessDate | null
  /** 周期の目安（日数・任意） */
  cycleLengthDays: number | null
  symptoms: PeriodSymptom[]
  memo: string
  createdAt: string
  updatedAt: string
}

/* ==========================================================================
   目標日（健康診断・大切な日）
   ========================================================================== */

export const GOAL_EVENT_TYPES = [
  'healthCheckup',
  'fullCheckup',
  'trip',
  'birthday',
  'wedding',
  'familyEvent',
  'other',
] as const
export type GoalEventType = (typeof GOAL_EVENT_TYPES)[number]

export const GOAL_EVENT_TYPE_LABELS: Record<GoalEventType, string> = {
  healthCheckup: '健康診断',
  fullCheckup: '人間ドック',
  trip: '旅行',
  birthday: '誕生日',
  wedding: '結婚式',
  familyEvent: '家族のイベント',
  other: 'その他',
}

export const GOAL_EVENT_TYPE_EMOJI: Record<GoalEventType, string> = {
  healthCheckup: '🩺',
  fullCheckup: '🏥',
  trip: '✈️',
  birthday: '🎂',
  wedding: '💐',
  familyEvent: '🎊',
  other: '🎯',
}

export interface GoalEvent {
  id: string
  userId: string
  title: string
  date: BusinessDate
  type: GoalEventType
  memo: string
  /** ホームに大きく表示するメイン目標か。ユーザーにつき最大 1 件。 */
  isPrimary: boolean
  createdAt: string
  updatedAt: string
}

/* ==========================================================================
   ポイント
   ========================================================================== */

export const POINT_REASONS = [
  'walking',
  'trampoline',
  'dumbbell',
  /** 本人が追加した運動の達成（2026-08-18 追加）。名前は activityId から引く。 */
  'activity',
  'bothBonus',
  'weeklySweets',
  'returnBonus',
] as const
export type PointReason = (typeof POINT_REASONS)[number]

export const POINT_REASON_LABELS: Record<PointReason, string> = {
  walking: 'ウォーキング達成',
  trampoline: 'トランポリン達成',
  dumbbell: 'ダンベルトレーニング達成',
  activity: '運動の達成',
  // ダンベル追加後も、このボーナスの条件は従来どおり
  // 「ウォーキングとトランポリンの両方」で変わらない
  bothBonus: 'ウォーキングとトランポリンの達成ボーナス',
  weeklySweets: '甘いもの週間ボーナス',
  returnBonus: 'おかえりボーナス',
}

export const POINT_REASON_EMOJI: Record<PointReason, string> = {
  walking: '🚶',
  trampoline: '⭐',
  dumbbell: '🏋️',
  activity: '🏃',
  bothBonus: '👑',
  weeklySweets: '🍰',
  returnBonus: '💪',
}

export interface PointTransaction {
  id: string
  userId: string
  /** 対象日。週次ボーナスの場合はその週の月曜日。 */
  targetDate: BusinessDate
  /**
   * 同じ出来事に対して必ず同じ値になるキー。
   * `(userId, transactionKey)` に一意制約を張り、二重付与を構造的に防ぐ。
   */
  transactionKey: string
  reason: PointReason
  /** どの運動で得たポイントか（運動由来のときだけ入る）。表示名を引くのに使う。 */
  activityId?: string
  points: number
  createdAt: string
}

/** 記録から導出した「あるべきポイント」。まだ保存されていない状態。 */
export interface PointTransactionDraft {
  targetDate: BusinessDate
  transactionKey: string
  reason: PointReason
  activityId?: string
  points: number
}

/* ==========================================================================
   ご褒美
   ========================================================================== */

/**
 * 自分で決めるご褒美。
 * 家族共有の廃止にともない、「誰が設定したか」「参加を承諾したか」は無くなった。
 */
export interface Reward {
  id: string
  userId: string
  title: string
  requiredPoints: number
  description: string
  redeemed: boolean
  redeemedAt: string | null
  createdAt: string
  updatedAt: string
}

/* ==========================================================================
   バッジ
   ========================================================================== */

export const BADGE_IDS = [
  'firstStep',
  'threeDays',
  'sevenDays',
  'fourteenDays',
  'thirtyDays',
  'walkingMaster',
  'trampolineMaster',
  'dumbbellMaster',
  'sweetsControl',
  'welcomeBack',
  'towardGoal',
  /* ── 2026-08-18 追加 ──────────────────────────
     ⚠️ **既存の id は 1 つも変えない・消さない。**
        すでに獲得済みのバッジが取り消されてしまうため。
        増やすときは、この下に足すだけにする。
     ────────────────────────────────────────── */
  'firstAchievement',
  'totalAchieved10',
  'totalAchieved25',
  'totalAchieved50',
  'totalAchieved100',
  'totalMinutes300',
  'totalMinutes600',
  'totalMinutes1500',
  'varietyDay',
  'myActivity',
  'comebackThree',
] as const
export type BadgeId = (typeof BADGE_IDS)[number]

/**
 * バッジの並べ方（画面でまとめる単位）。
 * 英語だけだと分かりにくいので、表示は日本語にする。
 */
export const BADGE_CATEGORIES = ['start', 'continue', 'total', 'special'] as const
export type BadgeCategory = (typeof BADGE_CATEGORIES)[number]

export const BADGE_CATEGORY_LABELS: Record<BadgeCategory, string> = {
  // バッジ名『はじめの一歩』と紛らわしくならないよう、区分は別の言い方にする
  start: 'はじめて',
  continue: 'つづける',
  total: 'つみかさね',
  special: 'とくべつ',
}

/**
 * バッジの段階。色だけに頼らず、必ず文字でも示す。
 * 「難しさ」ではなく「積み上がった量」を表す言葉にする。
 */
export const BADGE_TIERS = ['bronze', 'silver', 'gold'] as const
export type BadgeTier = (typeof BADGE_TIERS)[number]

export const BADGE_TIER_LABELS: Record<BadgeTier, string> = {
  bronze: '銅',
  silver: '銀',
  gold: '金',
}

/**
 * 段階の英字表記。日本語と併記して、色に頼らず見分けられるようにする。
 * 「銅 BRONZE」のように 2 つ並べて出す。
 */
export const BADGE_TIER_EN: Record<BadgeTier, string> = {
  bronze: 'BRONZE',
  silver: 'SILVER',
  gold: 'GOLD',
}

/**
 * 段階を表すメダル。**形が違う**ので、色が見えにくい人にも手がかりになる。
 * 文字（銅 / 銀 / 金）と必ず併用する。
 */
export const BADGE_TIER_MEDAL: Record<BadgeTier, string> = {
  bronze: '🥉',
  silver: '🥈',
  gold: '🥇',
}

export interface BadgeDefinition {
  id: BadgeId
  emoji: string
  name: string
  /** 未取得のときに表示する、前向きな条件説明 */
  description: string
  /** 画面でまとめる単位 */
  category: BadgeCategory
  /** 積み上がった量の段階 */
  tier: BadgeTier
}

export const BADGE_DEFINITIONS: readonly BadgeDefinition[] = [
  /* ── はじめの一歩 ── */
  {
    id: 'firstStep',
    emoji: '🌱',
    name: 'はじめの一歩',
    description: 'はじめて記録をつけると もらえます',
    category: 'start',
    tier: 'bronze',
  },
  {
    id: 'firstAchievement',
    emoji: '✨',
    name: 'はじめての達成',
    description: 'はじめて目標の時間に届くと もらえます',
    category: 'start',
    tier: 'bronze',
  },
  {
    id: 'myActivity',
    emoji: '🛠️',
    name: 'じぶんで決めた',
    description: '自分で運動を追加すると もらえます',
    category: 'start',
    tier: 'bronze',
  },

  /* ── つづける ── */
  {
    id: 'threeDays',
    emoji: '🔥',
    name: '3日チャレンジ',
    description: '3日つづけて積み重ねると もらえます',
    category: 'continue',
    tier: 'bronze',
  },
  {
    id: 'sevenDays',
    emoji: '🏅',
    name: '7日チャレンジ',
    description: '7日つづけて積み重ねると もらえます',
    category: 'continue',
    tier: 'bronze',
  },
  {
    id: 'fourteenDays',
    emoji: '🌟',
    name: '14日達成',
    description: '14日つづけて積み重ねると もらえます',
    category: 'continue',
    tier: 'silver',
  },
  {
    id: 'thirtyDays',
    emoji: '👑',
    name: '30日達成',
    description: '30日つづけて積み重ねると もらえます',
    category: 'continue',
    tier: 'gold',
  },

  /* ── つみかさね（連続でなくてもたまる） ── */
  {
    id: 'totalAchieved10',
    emoji: '🌿',
    name: '10日ぶんの積み重ね',
    description: '目標に届いた日が 合計10日 になると もらえます',
    category: 'total',
    tier: 'bronze',
  },
  {
    id: 'totalAchieved25',
    emoji: '🌳',
    name: '25日ぶんの積み重ね',
    description: '目標に届いた日が 合計25日 になると もらえます',
    category: 'total',
    tier: 'silver',
  },
  {
    id: 'totalAchieved50',
    emoji: '🏔️',
    name: '50日ぶんの積み重ね',
    description: '目標に届いた日が 合計50日 になると もらえます',
    category: 'total',
    tier: 'silver',
  },
  {
    id: 'totalAchieved100',
    emoji: '💎',
    name: '100日ぶんの積み重ね',
    description: '目標に届いた日が 合計100日 になると もらえます',
    category: 'total',
    tier: 'gold',
  },
  {
    id: 'totalMinutes300',
    emoji: '⏱️',
    name: '合計300分',
    description: '積み重ねた時間が 合計300分 になると もらえます',
    category: 'total',
    tier: 'bronze',
  },
  {
    id: 'totalMinutes600',
    emoji: '⌛',
    name: '合計600分',
    description: '積み重ねた時間が 合計600分 になると もらえます',
    category: 'total',
    tier: 'silver',
  },
  {
    id: 'totalMinutes1500',
    emoji: '🕰️',
    name: '合計1500分',
    description: '積み重ねた時間が 合計1500分 になると もらえます',
    category: 'total',
    tier: 'gold',
  },
  {
    id: 'walkingMaster',
    emoji: '🚶',
    name: 'ウォーキングマスター',
    description: 'ウォーキングの目標を 合計20日 達成すると もらえます',
    category: 'total',
    tier: 'silver',
  },
  {
    id: 'trampolineMaster',
    emoji: '⭐',
    name: 'トランポリンマスター',
    description: 'トランポリンの目標を 合計20日 達成すると もらえます',
    category: 'total',
    tier: 'silver',
  },
  {
    id: 'dumbbellMaster',
    emoji: '🏋️',
    // 「ダンベル」と略さない（CLAUDE.md §8）。
    // 他の 2 つも運動の名前そのままなので、ここだけ略すと揃わない。
    name: 'ダンベルトレーニングマスター',
    description: 'ダンベルトレーニングの目標を 合計20日 達成すると もらえます',
    category: 'total',
    tier: 'silver',
  },

  /* ── とくべつ ── */
  {
    id: 'varietyDay',
    emoji: '🎨',
    name: 'バランスの日',
    description: '同じ日に 2種類の運動で目標に届くと もらえます',
    category: 'special',
    tier: 'bronze',
  },
  {
    id: 'sweetsControl',
    emoji: '🍰',
    name: 'スイーツコントロール',
    description: '甘いものが週2回までの週が 4週 たまると もらえます',
    category: 'special',
    tier: 'silver',
  },
  {
    id: 'welcomeBack',
    emoji: '💪',
    name: 'おかえりバッジ',
    description: 'お休みしたあとに もどってくると もらえます',
    category: 'special',
    tier: 'bronze',
  },
  {
    id: 'comebackThree',
    emoji: '🌈',
    name: '何度でも おかえり',
    description: 'お休みのあとに もどってきた回数が 3回 になると もらえます',
    category: 'special',
    tier: 'gold',
  },
  {
    id: 'towardGoal',
    emoji: '🎯',
    name: '目標日に向かって継続',
    description: '目標日を決めて 14日 積み重ねると もらえます',
    category: 'special',
    tier: 'silver',
  },
] as const

export interface UserBadge {
  id: string
  userId: string
  badgeId: BadgeId
  earnedAt: string
  /** 獲得した日（JST） */
  earnedDate: BusinessDate
}

/* ==========================================================================
   通知設定
   ========================================================================== */

/**
 * 通知はまだ実装していない（端末の許可ダイアログを伴うため）。
 * 設定の入れものだけを用意し、既定はすべて OFF にしておく。
 */
export interface NotificationSettings {
  id: string
  userId: string
  enabled: boolean
  walkingReminder: boolean
  trampolineReminder: boolean
  dumbbellReminder: boolean
  dailyReportReminder: boolean
  weightReminder: boolean
  weeklyReviewReminder: boolean
  goalReminder: boolean
  /** 「HH:mm」形式のリマインド時刻 */
  reminderTime: string
}

export const DEFAULT_NOTIFICATION_SETTINGS: Omit<
  NotificationSettings,
  'id' | 'userId'
> = {
  enabled: false,
  walkingReminder: true,
  trampolineReminder: false,
  dumbbellReminder: false,
  dailyReportReminder: true,
  weightReminder: false,
  weeklyReviewReminder: true,
  goalReminder: true,
  reminderTime: '19:00',
}

/* ==========================================================================
   アプリ設定
   ========================================================================== */

export interface AppSettings {
  id: string
  userId: string
  /** 生理記録機能を使うか（任意機能・既定 OFF） */
  periodTrackingEnabled: boolean
  onboardingCompleted: boolean
  updatedAt: string
}
