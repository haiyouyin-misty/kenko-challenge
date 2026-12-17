/**
 * アプリ全体で共有する状態の型とコンテキスト。
 *
 * UI はここだけを見る。保存先が IndexedDB か将来のクラウドかを UI は知らない。
 */

import { createContext, useContext } from 'react'
import type { BusinessDate } from '@/domain/date'
import type {
  ActivitySetting,
  AppSettings,
  BadgeId,
  DayRecord,
  DayRecordInput,
  GoalEvent,
  PointTransaction,
  Reward,
  UserBadge,
  UserProfile,
} from '@/domain/types'
import type { WorkLog } from '@/domain/workTime'
import type { ClimbChallenge } from '@/domain/climb'
import type { AvatarId } from '@/domain/avatar'
import type { PersonDayRecord, PersonDayValues, PersonId } from '@/domain/person'
import type { InitialSetup } from '@/data/repository'

/** 保存直後のお祝い表示に使う情報 */
export interface SaveFeedback {
  /** 表示の重複を避けるための連番 */
  id: number
  message: string
  /** 今回の保存で付いたポイント（おかえりボーナスを除く） */
  earnedPoints: number
  /**
   * 今回の保存で付いた「おかえりボーナス」（付かなければ 0 か省略）。
   * 運動のポイントと合わせず、別に知らせる（2026-12-01）。
   */
  returnBonusPoints?: number
  newBadges: BadgeId[]
  /**
   * 今日できたことの、ひとことの手ごたえ（任意）。
   * 「今日の目標を達成しました。今週は5日のうち3日できています」など。
   * 1 回の保存につき 1 つだけ。
   */
  highlight?: string | null
  /** 画面を開き直すまで保存できないとき。知らせを自動で消さず、開き直すボタンを添える */
  needsReopen?: boolean
}

export type AppStatus = 'loading' | 'onboarding' | 'ready' | 'error'

export interface AppData {
  status: AppStatus
  profile: UserProfile | null
  settings: AppSettings | null

  /** 日本時間の今日 */
  today: BusinessDate
  todayRecord: DayRecord | null
  records: DayRecord[]
  transactions: PointTransaction[]
  totalPoints: number
  rewards: Reward[]
  goals: GoalEvent[]
  badges: UserBadge[]

  /** 本人が決めた運動（消したものも含む全件） */
  activities: ActivitySetting[]
  /** 画面に並べる運動（消したものを除き、並び順どおり） */
  visibleActivities: ActivitySetting[]

  /* ---- 作業時間 ----
     健康の記録とは別に持つ。ポイント・バッジ・ごほうびには関わらない。 */
  /** その日の作業時間の一覧 */
  workLogs: WorkLog[]
  /** 日付から作業時間（分）を引ける形。カレンダーが毎マス使う。 */
  workMinutesByDate: Map<BusinessDate, number>

  /* ---- 登山チャレンジ ----
     既存のポイントを読むだけ。書き換えない。 */
  /** いつ始めたか。未開始なら null。 */
  climbChallenge: ClimbChallenge | null
  /** いっしょに登るアバター。選んでいなければ既定のアバター */
  climbAvatarId: AvatarId

  /* ---- 2 人分のカレンダー（2026-09-20 追加）----
     1 人目はこれまでの記録（上の `records`）。
     2 人目だけ別に持つ。ポイント・バッジ・ごほうび・登山には一切つながらない。 */
  /** カレンダーに出す名前（`personId` から引ける形。保存していなければ既定の名前） */
  personNames: Record<PersonId, string>
  /** 2 人目の日々の記録 */
  personRecords: PersonDayRecord[]
  /** 2 人目の日付から記録を引ける形（カレンダーが毎マス使う） */
  personRecordsByDate: Map<BusinessDate, PersonDayRecord>

  /** 直近の保存結果（お祝い表示用） */
  feedback: SaveFeedback | null
  dismissFeedback: () => void

  /** 保存中かどうか（ボタンの二重押し防止） */
  saving: boolean

  /**
   * 今日の記録を部分的に更新して保存する。**本人が変えた欄だけを渡す**
   * （渡さなかった欄は、別のタブで保存した分も含めて最新の内容が残る）。
   * 戻り値は保存できたかどうか。失敗したことは `feedback` でも本人に伝わる。
   */
  saveToday: (patch: Partial<DayRecordInput>) => Promise<boolean>
  /** 任意の日の記録を保存する。渡し方と戻り値は `saveToday` と同じ */
  saveRecord: (date: BusinessDate, patch: Partial<DayRecordInput>) => Promise<boolean>
  /** ある運動の、その日の分数を保存する */
  saveActivityMinutes: (
    date: BusinessDate,
    activityId: string,
    minutes: number,
  ) => Promise<void>

  /* ---- 運動の設定 ---- */
  addActivity: (name: string, targetMinutes: number) => Promise<string | null>
  updateActivity: (
    activityId: string,
    patch: { name?: string; targetMinutes?: number },
  ) => Promise<string | null>
  archiveActivity: (activityId: string) => Promise<void>
  restoreActivity: (activityId: string) => Promise<void>
  /**
   * その日の作業時間を保存する。うまくいけば null、だめなら文言を返す。
   * 0 分を渡すと「記録なし」として消える。
   * **健康の記録・ポイント・バッジには一切影響しない。**
   */
  saveWorkMinutes: (date: BusinessDate, minutes: number) => Promise<string | null>
  /**
   * 登山チャレンジを始める。すでに始めていれば何も変わらない。
   * **既存のポイント・バッジ・ごほうびには一切影響しない。**
   */
  startClimbChallenge: () => Promise<void>
  /**
   * いっしょに登るアバターを選ぶ。うまくいけば null、だめなら文言を返す。
   * **登った高さ・ポイント・バッジ・ごほうびには一切影響しない。**
   */
  saveClimbAvatar: (avatarId: AvatarId) => Promise<string | null>
  /**
   * カレンダーに出す名前を変える。うまくいけば null、だめなら文言を返す。
   * **記録の持ち主（`personId`）は変わらない。記録は 1 件も動かない。**
   */
  savePersonName: (personId: PersonId, displayName: string) => Promise<string | null>
  /**
   * 2 人目の、その日の記録（腕立て・腹筋・握力・作業時間）を書き換える。
   * **渡した欄だけ**が変わり、渡さなかった欄はそのまま残る。
   * 4 項目とも 0 になったときは「記録なし」として消える。
   * うまくいけば null、だめなら文言を返す。
   * **1 人目の記録・作業時間・ポイント・バッジ・ごほうび・登山には一切影響しない。**
   */
  savePersonRecord: (
    personId: PersonId,
    date: BusinessDate,
    patch: Partial<PersonDayValues>,
  ) => Promise<string | null>
  /** 2 人目の、その日の記録を消す */
  deletePersonRecord: (personId: PersonId, date: BusinessDate) => Promise<string | null>
  /** 初回セットアップ */
  completeOnboarding: (setup: InitialSetup) => Promise<void>
  /** データを読み直す */
  reload: () => Promise<void>
}

export const AppDataContext = createContext<AppData | null>(null)

export function useAppData(): AppData {
  const value = useContext(AppDataContext)
  if (!value) {
    throw new Error('AppDataProvider の外側で useAppData が呼ばれました')
  }
  return value
}
