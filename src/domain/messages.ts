/**
 * ユーザーに見せる文言。
 *
 * ── 文言のルール ───────────────────────────────
 * 使わない: 「失敗」「未達成」「太りました」「食べすぎ」「サボりました」
 * 使う:     できたことを認める / 次につなげる / 体調を優先する
 *
 * ランダム表示は seed を受け取る純粋関数にして、テストできるようにする。
 * ──────────────────────────────────────────────
 */

import type { ActivityFields } from './achievement'
import {
  DAILY_GOAL_MINUTES,
  getTotalActiveMinutes,
  needsBodyCare,
  shouldPrioritizeRest,
} from './achievement'
import {
  buildActivityProgressMessage,
  getEffectiveTarget,
  isActivityGoalAchieved,
} from './activities'
import type { ActivityKind, ActivitySetting, DayRecord } from './types'
import { ACTIVITY_DEFINITIONS, getActivityDefinition } from './types'

function pick<T>(items: readonly T[], seed: number): T {
  const index = Math.abs(Math.trunc(seed)) % items.length
  return items[index]
}

/* ==========================================================================
   ホーム最上部の一言
   ========================================================================== */

const GREETINGS = [
  '今日も少しずついこう！',
  'できることから、ゆっくりと',
  '今日はどんな一日にしましょう',
  '小さな積み重ねが力になります',
  '今日もおつかれさまです',
] as const

export function getGreeting(seed: number): string {
  return pick(GREETINGS, seed)
}

/* ==========================================================================
   保存後のメッセージ
   ========================================================================== */

const SAVE_CONFIRMATIONS = [
  '今日も記録できました！',
  '今日も積み重ねられました！',
  '記録しました。おつかれさまです',
  'しっかり残せました！',
] as const

export function getSaveConfirmation(seed: number): string {
  return pick(SAVE_CONFIRMATIONS, seed)
}

/* ==========================================================================
   復帰したとき
   ========================================================================== */

const COMEBACK_MESSAGES = [
  'おかえりなさい！',
  '戻ってきたことが一番大事です',
  'また一緒に続けていきましょう',
] as const

export function getComebackMessage(seed: number): string {
  return pick(COMEBACK_MESSAGES, seed)
}

/* ==========================================================================
   運動の進捗メッセージ
   ========================================================================== */

/**
 * 30 分未満でも必ず「積み重ねた分」を認める文言を返す。
 * 0 分のときも責めず、小さく始められる提案にする。
 * 30分はあくまで目安なので、届かなかったことを指摘する言い方はしない。
 */
function buildActivityMessage(
  label: string,
  minutes: number,
  target: number = DAILY_GOAL_MINUTES,
): string {
  return buildActivityProgressMessage(label, minutes, target)
}

/** 運動の種類から進捗メッセージを作る */
export function getActivityMessage(
  kind: ActivityKind,
  minutes: number,
  target: number = DAILY_GOAL_MINUTES,
): string {
  return buildActivityMessage(getActivityDefinition(kind).label, minutes, target)
}

export function getWalkingMessage(minutes: number): string {
  return getActivityMessage('walking', minutes)
}

export function getTrampolineMessage(minutes: number): string {
  return getActivityMessage('trampoline', minutes)
}

export function getDumbbellMessage(minutes: number): string {
  return getActivityMessage('dumbbell', minutes)
}

/**
 * 本人が運動をせずに「おやすみ」にした日の一言（2026-12-01）。
 *
 * 以前の「軽めモード」の一言（`getLightModeMessage`）を置き換えた。
 * 絵文字 🌿 は表示する側（`GentleNotice`）が付けるので、ここには入れない
 * （前は文の頭にも 🌿 があり、画面で 🌿 が 2 つ並んでいた）。
 * 運動を記録した日は「おやすみの日」ではないので、この一言は使わない（`isRestDay`）。
 */
export function getRestDayMessage(): string {
  return '今日はおやすみの日です。ゆっくり休みましょう'
}

/* ==========================================================================
   安全配慮
   ========================================================================== */

export interface CareAdvice {
  /** 無理をしない案内を出すべきか */
  shouldRest: boolean
  message: string
  /** 医療機関の受診をやさしく促す一文（該当時のみ） */
  medicalNote: string | null
}

/**
 * 体調・痛みの入力に対する案内。
 * 医学的な診断や断定はしない。
 */
export function getCareAdvice(
  record: Pick<DayRecord, 'condition' | 'hasPain'>,
): CareAdvice {
  if (!needsBodyCare(record)) {
    return { shouldRest: false, message: '', medicalNote: null }
  }

  if (record.hasPain) {
    return {
      shouldRest: true,
      message: '今日は無理せず休みましょう',
      medicalNote: '痛みが続く場合は医療機関へ相談してください',
    }
  }

  return {
    shouldRest: true,
    message: '今日は体調を優先しましょう',
    medicalNote: null,
  }
}

/* ==========================================================================
   今日のミッション
   ========================================================================== */

export const MISSION_COMPLETE_MESSAGE = '今日のミッション COMPLETE！'

export interface MissionItem {
  id: ActivityKind | string
  label: string
  done: boolean
}

type MissionRecord = ActivityFields &
  Pick<DayRecord, 'isLightMode' | 'condition' | 'hasPain'>

/** ミッション表示に必要な運動の情報 */
type MissionActivity = Pick<ActivitySetting, 'id' | 'name' | 'targetMinutes'>

/** 運動の設定が渡されないときの既定（3 種目・30分） */
const DEFAULT_MISSION_ACTIVITIES: readonly MissionActivity[] = ACTIVITY_DEFINITIONS.map(
  (definition) => ({
    id: definition.kind,
    name: definition.label,
    targetMinutes: DAILY_GOAL_MINUTES,
  }),
)

/**
 * 今日のミッション。
 *
 * - 休むことを優先する日（本人がおやすみを選んだ日・体調が悪い日・痛みがある日）で、
 *   まだ運動の記録が無いあいだは、運動のミッションを出さず「ゆっくり休む」にする
 *   （おやすみは 2026-12-01、体調・痛みは 2026-12-16 から）。
 *   「無理せず休みましょう」と伝えながら「少し動く」を並べると、言っていることが食い違うため
 * - そういう日に本人が少し動いたときは、「できる範囲で少し動く」を済みにして、
 *   動いたことをそのまま認める
 *
 * 達成できていない項目も「⬜」で並ぶだけにして、
 * できなかったことを言葉で指摘しない。
 */
export function buildMissions(
  record: MissionRecord | null,
  hasSavedToday: boolean,
  activities?: readonly MissionActivity[],
): MissionItem[] {
  /* 空配列は「運動をすべて消した」という意味なので、そのまま空として扱う。
     既定に戻してしまうと、消したはずの運動がミッションに出てしまう。
     既定を使うのは、設定そのものを渡されなかったときだけ。 */
  const list = activities ?? DEFAULT_MISSION_ACTIVITIES
  const totalMinutes = record ? getTotalActiveMinutes(record, list) : 0

  if (record && totalMinutes === 0 && shouldPrioritizeRest(record, list)) {
    return [
      { id: 'rest', label: 'ゆっくり休む', done: true },
      { id: 'record', label: '今日を記録する', done: hasSavedToday },
    ]
  }

  if (record?.isLightMode || (record && needsBodyCare(record))) {
    return [
      { id: 'move', label: 'できる範囲で少し動く', done: totalMinutes > 0 },
      { id: 'record', label: '今日を記録する', done: hasSavedToday },
    ]
  }

  const activityMissions: MissionItem[] = list.map((activity) => ({
    id: activity.id,
    label: `${activity.name} ${getMissionTarget(record, activity)}分`,
    done: record ? isActivityGoalAchieved(record, activity) : false,
  }))

  return [
    ...activityMissions,
    { id: 'record', label: '今日を記録する', done: hasSavedToday },
  ]
}

function getMissionTarget(
  record: MissionRecord | null,
  activity: MissionActivity,
): number {
  return record ? getEffectiveTarget(record, activity) : activity.targetMinutes
}

export function isMissionComplete(missions: readonly MissionItem[]): boolean {
  return missions.length > 0 && missions.every((mission) => mission.done)
}

/* ==========================================================================
   エラー表示（技術的な文字列を出さない）
   ========================================================================== */

export const ERROR_MESSAGES = {
  syncFailed: '通信状態を確認してください。記録は端末に保存されています。',
  offlineSaved: '記録は端末に保存されています。通信が戻ると同期します。',
  saveFailed: '保存できませんでした。もう一度お試しください。',
  reopenNeeded:
    'ほかの画面（タブ）で、記録が消されたか、新しく始められています。この画面を開き直してください。',
  loadFailed: 'データを読み込めませんでした。アプリを開き直してみてください。',
  unknown: 'うまくいきませんでした。少し時間をおいてお試しください。',
} as const

export const SUCCESS_MESSAGES = {
  saved: '今日の記録を保存しました',
  savedLocally: '端末に保存しました',
  synced: '同期済み',
  copied: 'コピーしました',
} as const
