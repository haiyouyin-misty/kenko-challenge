/**
 * 永続化のインターフェース。
 *
 * UI はこのインターフェースだけに依存する。
 * 保存先を差し替えても UI は変更しない。
 *
 * このアプリは Local Only。ここに外部サービスへ送信する API は置かない。
 */

import type { BusinessDate } from '@/domain/date'
import { isValidBusinessDate } from '@/domain/date'
import type {
  ActivitySetting,
  AppSettings,
  BadgeId,
  DayRecord,
  DayRecordInput,
  GoalEvent,
  NotificationSettings,
  PeriodRecord,
  PointTransaction,
  Reward,
  UserBadge,
  UserProfile,
} from '@/domain/types'
import type { WorkLog } from '@/domain/workTime'
import type { ClimbChallenge } from '@/domain/climb'
import type { AvatarId, ClimbAvatarSetting } from '@/domain/avatar'
import type {
  PersonDayRecord,
  PersonDayValues,
  PersonId,
  PersonName,
} from '@/domain/person'

/** 記録を保存するときの指定 */
export interface SaveDayRecordOptions {
  /**
   * 運動の時間ボタンでの保存（取り消しを含む）だけが使う（2026-12-14）。
   *
   * - 記録の無い日に作る記録には、目印 `createdByActivityButton` を付ける
   * - 目印のある日が保存したあとに空（`isEmptyDayRecord`）なら、保存せずにその日の記録を消す
   * - 本人が保存した日・目印の無い日は、空でも消さない
   *
   * 判定は保存庫の中の記録と合わせた **保存する直前の形** で行う。
   */
  removeIfEmpty?: boolean
}

/**
 * 1 日ぶんの記録に重ねる内容（2026-12-16）。
 *
 * **渡した欄だけ** が変わる。渡さなかった欄は、保存庫にある最新の値のまま残る
 * （運動の分数も、渡した種目だけが変わる）。
 * 画面が覚えている値をまとめて渡すと、別のタブで保存した内容を古い値で消してしまう。
 * **本人が変えた欄だけを渡すこと。**
 */
export type DayRecordPatch = Pick<DayRecordInput, 'date'> &
  Partial<Omit<DayRecordInput, 'date'>>

/** 控えを読み込んだ結果 */
export type ImportResult =
  | { applied: true }
  /** 別に始めた記録の控えで、読み込んでも画面にはいまの記録が出続けるため、何も変えずにやめた */
  | { applied: false; reason: 'otherProfile' }

/**
 * 保存・書き出しをやめた合図: その記録の持ち主（`profiles` の行）が、もう端末にいない（2026-12-17）。
 *
 * 別のタブで「すべての記録を消す」などをしたあと、前の画面のまま操作すると起こる。
 * そのまま書くと、だれの記録か分からない行だけが残り、画面にも控えにも戻せなくなるため、
 * **何も書かずにやめて**、画面を開き直してもらう。
 */
export class ProfileGoneError extends Error {}

/** 記録を保存した結果。UI のお祝い表示に使う。 */
export interface SaveDayRecordResult {
  /** 保存した記録。`removeIfEmpty` で消したときは、保存しなかった空の形 */
  record: DayRecord
  /** その日に付いたポイント */
  todayPoints: number
  /** 累計ポイント */
  totalPoints: number
  /** 今回の保存で新しく付与されたポイント（お祝い表示の対象） */
  earnedTransactions: PointTransaction[]
  /** 今回新しく獲得したバッジ */
  newBadges: BadgeId[]
}

/** 初回セットアップで作るもの一式 */
export interface InitialSetup {
  displayName: string
  /** メイン目標日（任意） */
  goal?: { title: string; date: BusinessDate; type: GoalEvent['type'] } | null
  /** 生理記録機能を使うか */
  periodTrackingEnabled: boolean
  /** 初期のご褒美を作るか */
  createDefaultRewards: boolean
}

export interface DateRange {
  from?: BusinessDate
  to?: BusinessDate
}

/**
 * バックアップの中身。
 *
 * v1 は家族共有を含んでいた。v2 でそれらの項目は無くなり、
 * v3 で「本人が決める運動」（activitySettings）が加わった。
 * 取り込み時は v1・v2 のファイルも読めるようにしておく（余分な項目は無視し、
 * 足りない項目は安全な初期値で補う）。
 */
export interface BackupData {
  version: number
  exportedAt: string
  profile: UserProfile | null
  dayRecords: DayRecord[]
  pointTransactions: PointTransaction[]
  periodRecords: PeriodRecord[]
  goalEvents: GoalEvent[]
  rewards: Reward[]
  userBadges: UserBadge[]
  notificationSettings: NotificationSettings | null
  appSettings: AppSettings | null
  /** v3 で追加。古い控えには入っていないため、無ければ既定の 3 種目を作る。 */
  activitySettings?: ActivitySetting[]
  /**
   * v4 で追加。作業時間。
   * 古い控えには入っていないので、無ければ **空** として扱う。
   * 既存の記録を作業時間つきに作り変えるようなことはしない。
   */
  workLogs?: WorkLog[]
  /**
   * v5 で追加。登山チャレンジ（いつ始めたか）。
   * 古い控えには入っていないので、無ければ **未開始** として扱う。
   */
  climbChallenge?: ClimbChallenge | null
  /**
   * v6 で追加。いっしょに登るアバター。
   * 古い控えには入っていないので、無ければ **既定のアバター** で表示するだけ。
   * 知らない値が入っていても、控え全体は断らない（取り込みで無視する）。
   */
  climbAvatar?: ClimbAvatarSetting | null
  /**
   * v7 で追加。カレンダーに出す 2 人の名前。
   * 古い控えには入っていないので、無ければ **既定の名前**（母 / 息子）として扱う。
   */
  personNames?: PersonName[]
  /**
   * v7 で追加。2 人目の日々の記録。
   * 古い控えには入っていないので、無ければ **空**（まだ記録なし）として扱う。
   * 1 人目の記録（`dayRecords`）とは別物で、混ぜない。
   */
  personRecords?: PersonDayRecord[]
}

/* ==========================================================================
   バックアップの検証
   ========================================================================== */

/** いまのアプリが読み込めるバックアップの版 */
export const SUPPORTED_BACKUP_VERSIONS: readonly number[] = [1, 2, 3, 4, 5, 6, 7]

/** 新しく書き出すときの版（v7 で 2 人目のカレンダーを足した） */
export const CURRENT_BACKUP_VERSION = 7

export type BackupValidation =
  | { ok: true; data: BackupData }
  | { ok: false; message: string }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 配列であること。未設定（undefined / null）は空配列として許す。 */
function asArray(value: unknown): unknown[] | null {
  if (value === undefined || value === null) return []
  return Array.isArray(value) ? value : null
}

/**
 * 読み込もうとしているファイルが、このアプリのバックアップとして妥当か調べる。
 *
 * ── なぜ必要か ──────────────────────────────────
 * 記録を別の端末や別の URL へ移すとき、利用者は
 * 「どのファイルだったか」を取り違えることがある。
 * 壊れたファイルをそのまま取り込むと、記録が失われかねない。
 * **取り込む前に断る**のがいちばん安全。
 * ────────────────────────────────────────────────
 *
 * 返すメッセージは、技術的な文字列を出さず、次に何をすればよいか分かる言い方にする。
 */
export function validateBackup(input: unknown): BackupValidation {
  if (!isObject(input)) {
    return { ok: false, message: 'このファイルは、記録の控えではないようです' }
  }

  /* ---- 版の確認 ---- */
  const version = input.version
  if (typeof version !== 'number' || !Number.isFinite(version)) {
    return { ok: false, message: 'このファイルは、記録の控えではないようです' }
  }
  if (version > CURRENT_BACKUP_VERSION) {
    return {
      ok: false,
      message:
        '新しいバージョンのアプリで書き出された控えです。アプリを新しくしてからお試しください。',
    }
  }
  if (!SUPPORTED_BACKUP_VERSIONS.includes(version)) {
    return { ok: false, message: 'この控えは、いまのアプリでは読み込めません' }
  }

  /* ---- 記録の形の確認 ---- */
  const dayRecords = asArray(input.dayRecords)
  if (dayRecords === null) {
    return { ok: false, message: 'このファイルは、記録の控えではないようです' }
  }

  for (const record of dayRecords) {
    if (!isObject(record)) {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
    if (typeof record.id !== 'string' || typeof record.userId !== 'string') {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
    if (typeof record.date !== 'string' || !isValidBusinessDate(record.date)) {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
  }

  /* ---- 利用者の確認（無くてもよいが、あれば形を見る） ---- */
  const profile = input.profile
  if (profile !== null && profile !== undefined) {
    if (
      !isObject(profile) ||
      typeof profile.id !== 'string' ||
      typeof profile.displayName !== 'string'
    ) {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
  }

  /* ---- 記録の持ち主（いまの版の控えだけ）---- （2026-12-17）
     このアプリが書き出す控えでは、どの記録の持ち主も `profile` の人と同じ。
     そうでない控えを入れると、だれの画面にも出ない行だけが増えるのに
     「もどしました」と伝えることになる。だれの記録かを当て推量で決めない。
     記録が 1 日も無い控えと、古い版の控えは、これまでどおり読み込む。 */
  if (version === CURRENT_BACKUP_VERSION) {
    const ownerId = isObject(profile) ? profile.id : null
    if (dayRecords.some((record) => (record as { userId: string }).userId !== ownerId)) {
      return {
        ok: false,
        message:
          'この控えは、だれの記録かが分からないため、読み込みませんでした。いまの記録はそのままです。',
      }
    }
  }

  /* ---- 残りの一覧が配列であること ---- */
  const listFields = [
    'pointTransactions',
    'periodRecords',
    'goalEvents',
    'rewards',
    'userBadges',
    // v3 で追加。古い控えには入っていないので、無くても通す（asArray が [] を返す）。
    'activitySettings',
    // v4 で追加。同じく、無くても通す（作業時間が無いだけ）。
    'workLogs',
  ] as const
  for (const field of listFields) {
    if (asArray(input[field]) === null) {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
  }

  /* ---- 運動の設定の形（あれば見る） ---- */
  for (const activity of asArray(input.activitySettings) ?? []) {
    if (!isObject(activity)) {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
    if (typeof activity.id !== 'string' || activity.id.length === 0) {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
    if (typeof activity.name !== 'string') {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
  }

  /* ---- ごほうびとバッジの形 ----
     ここを見ていなかったため、id の欠けた控えが検査を通り、
     **書き込みの途中で失敗**していた（DataError）。
     取り込みは store ごとに書くので、途中で落ちると
     「記録は入ったがご褒美は入っていない」という半端な状態になり、
     母にはどこまで戻ったのか分からない。

     記録や運動の設定と同じように、**書き始める前に断る**。 */
  for (const reward of asArray(input.rewards) ?? []) {
    if (!isObject(reward)) {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
    if (typeof reward.id !== 'string' || reward.id.length === 0) {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
  }

  for (const badge of asArray(input.userBadges) ?? []) {
    if (!isObject(badge)) {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
    if (typeof badge.id !== 'string' || badge.id.length === 0) {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
    if (typeof badge.badgeId !== 'string') {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
  }

  /* ---- 目標の日・からだの記録・設定の形（あれば見る）----
     保存庫の鍵になる欄だけを見る。鍵が無い行は、書き込みの途中で必ず失敗するため。
     このアプリが書き出した控えには必ず入っている（鍵の無い行は保存できない）。 */
  for (const row of [
    ...(asArray(input.goalEvents) ?? []),
    ...(asArray(input.periodRecords) ?? []),
  ]) {
    if (!isObject(row) || typeof row.id !== 'string' || row.id.length === 0) {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
  }
  for (const settings of [input.appSettings, input.notificationSettings]) {
    if (settings === null || settings === undefined) continue
    if (
      !isObject(settings) ||
      typeof settings.userId !== 'string' ||
      settings.userId.length === 0
    ) {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
  }

  /* ---- 作業時間の形（あれば見る）----
     鍵になる id と、日付だけを見る。
     分数は壊れていても読み出しのときに整えるので、ここでは断らない
     （作業時間 1 つのせいで引っ越しごと止めない）。 */
  for (const log of asArray(input.workLogs) ?? []) {
    if (!isObject(log)) {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
    if (typeof log.id !== 'string' || log.id.length === 0) {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
    if (typeof log.date !== 'string' || !isValidBusinessDate(log.date)) {
      return { ok: false, message: 'この控えは一部がこわれているようです' }
    }
  }

  return { ok: true, data: input as unknown as BackupData }
}

export interface HealthRepository {
  /* ---- 利用者 ---- */
  getProfile(userId: string): Promise<UserProfile | null>
  getAnyProfile(): Promise<UserProfile | null>
  saveProfile(profile: UserProfile): Promise<UserProfile>
  setupNewUser(setup: InitialSetup): Promise<UserProfile>

  /* ---- 日々の記録 ---- */
  getDayRecord(userId: string, date: BusinessDate): Promise<DayRecord | null>
  listDayRecords(userId: string, range?: DateRange): Promise<DayRecord[]>
  saveDayRecord(
    userId: string,
    input: DayRecordPatch,
    options?: SaveDayRecordOptions,
  ): Promise<SaveDayRecordResult>
  deleteDayRecord(userId: string, date: BusinessDate): Promise<void>

  /* ---- 本人が決める運動 ---- */
  /** 消したものも含めた全件（ポイント計算に使う） */
  listActivities(userId: string): Promise<ActivitySetting[]>
  /** 新しい運動を足す。名前と目標時間だけで作れる。 */
  addActivity(
    userId: string,
    input: { name: string; targetMinutes: number; emoji?: string },
  ): Promise<ActivitySetting>
  /**
   * 名前・目標時間の変更。過去の記録と、その日の判定は変えない。
   *
   * `ownerId` には、画面に出している人を渡す（消す・元に戻すも同じ）。
   * 最初の 3 種目の id は全員同じなので、渡さないと別の人の設定を変えることがある。
   */
  updateActivity(
    activityId: string,
    patch: { name?: string; targetMinutes?: number; emoji?: string },
    ownerId: string,
  ): Promise<ActivitySetting>
  /** 「消す」。実際には archived にするだけで、記録もポイントも残る。 */
  archiveActivity(activityId: string, ownerId: string): Promise<void>
  /** 消したものを元に戻す */
  restoreActivity(activityId: string, ownerId: string): Promise<void>

  /* ---- ポイント ---- */
  listPointTransactions(userId: string, range?: DateRange): Promise<PointTransaction[]>
  getTotalPoints(userId: string): Promise<number>
  /** 記録は変えずにポイントだけ整合させる（週明けの週間ボーナス確定などに使う） */
  refreshPoints(userId: string): Promise<{ totalPoints: number; newBadges: BadgeId[] }>

  /* ---- 目標日 ---- */
  listGoalEvents(userId: string): Promise<GoalEvent[]>
  /**
   * 追加するときは `goal` だけを渡す。
   * いまある目標を変えるときは、変えた欄の名前を `changed` に入れる。
   * その欄だけが変わり、もう消えている目標なら何もしない（復活させない）。
   */
  saveGoalEvent(goal: GoalEvent, changed?: readonly (keyof GoalEvent)[]): Promise<GoalEvent>
  deleteGoalEvent(id: string): Promise<void>

  /* ---- ご褒美 ---- */
  listRewards(userId: string): Promise<Reward[]>
  /** `changed` の使い方は `saveGoalEvent` と同じ */
  saveReward(reward: Reward, changed?: readonly (keyof Reward)[]): Promise<Reward>
  deleteReward(id: string): Promise<void>

  /* ---- 作業時間（v4 で追加）----
     健康の記録とは別に持つ。ポイント・バッジ・ごほうびには一切つながらない。
     `saveWorkMinutes` は同じ日に何度呼んでも 1 件のまま（上書き）。
     0 分を渡したときは「記録なし」として消す。 */
  listWorkLogs(userId: string, range?: DateRange): Promise<WorkLog[]>
  getWorkLog(userId: string, date: BusinessDate): Promise<WorkLog | null>
  saveWorkMinutes(
    userId: string,
    date: BusinessDate,
    minutes: number,
  ): Promise<WorkLog | null>
  deleteWorkLog(userId: string, date: BusinessDate): Promise<void>

  /* ---- 登山チャレンジ（v5 で追加）----
     既存のポイントは読むだけ。書き換えない。
     保存するのは「いつ始めたか」だけ。 */
  getClimbChallenge(userId: string): Promise<ClimbChallenge | null>
  /** チャレンジを始める。すでに始めていれば、そのまま返す（やり直さない）。 */
  startClimbChallenge(userId: string, startedDate: BusinessDate): Promise<ClimbChallenge>

  /* ---- 登山のアバター（v6 で追加）----
     保存するのは「どのアバターを選んだか」だけ。
     登山の開始日・ポイント・バッジ・ごほうびには触れない。 */
  /** 選んだアバター。選んでいなければ（知らない値でも）null */
  getClimbAvatar(userId: string): Promise<ClimbAvatarSetting | null>
  saveClimbAvatar(userId: string, avatarId: AvatarId): Promise<ClimbAvatarSetting>

  /* ---- 2 人分のカレンダー（v7 で追加）----
     ⚠️ ここは **`personNames` / `personRecords` store しか読み書きしない**。
     1 人目の記録（`dayRecords`）・ポイント・バッジ・ごほうび・登山には触れない。

     - 名前は記録と別に持つ。名前を変えても記録の持ち主は変わらない
     - 2 人目の記録は `personRecords` にだけ入る。
       1 人目の記録をこちらへ写すことはしない
     - 知らない持ち主（`personId`）は **保存しない**。
       既定の持ち主へ勝手に保存すると、記録が混ざる事故になる */
  /** 2 人の名前。保存していない人は既定の名前として返す */
  listPersonNames(): Promise<PersonName[]>
  savePersonName(personId: PersonId, displayName: string): Promise<PersonName>
  /** 2 人目の記録（新しい日が後ろ） */
  listPersonRecords(personId: PersonId): Promise<PersonDayRecord[]>
  getPersonRecord(personId: PersonId, date: BusinessDate): Promise<PersonDayRecord | null>
  /**
   * その日の記録を書き換える。**渡した欄だけ**を上書きし、渡さなかった欄は残す
   * （腕立てだけ直しても、腹筋・握力・作業時間は消えない）。
   * 4 項目とも 0 になったときは「記録なし」として消す。
   */
  savePersonRecord(
    personId: PersonId,
    date: BusinessDate,
    patch: Partial<PersonDayValues>,
  ): Promise<PersonDayRecord | null>
  deletePersonRecord(personId: PersonId, date: BusinessDate): Promise<void>

  /* ---- 生理記録 ---- */
  listPeriodRecords(userId: string): Promise<PeriodRecord[]>
  savePeriodRecord(record: PeriodRecord): Promise<PeriodRecord>
  deletePeriodRecord(id: string): Promise<void>

  /* ---- バッジ ---- */
  listUserBadges(userId: string): Promise<UserBadge[]>

  /* ---- 各種設定 ---- */
  getAppSettings(userId: string): Promise<AppSettings | null>
  saveAppSettings(settings: AppSettings): Promise<AppSettings>
  getNotificationSettings(userId: string): Promise<NotificationSettings | null>
  saveNotificationSettings(settings: NotificationSettings): Promise<NotificationSettings>

  /* ---- バックアップ ---- */
  exportAll(userId: string): Promise<BackupData>
  /** すべて入るか、1 件も変わらないかのどちらか。途中で失敗したら例外になり、何も残らない。 */
  importAll(data: BackupData): Promise<ImportResult>
  /** 全データ削除。呼び出し側で必ず確認ダイアログを出すこと。 */
  clearAll(): Promise<void>
}
