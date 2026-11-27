/**
 * IndexedDB のスキーマ定義。
 *
 * 端末内に保存することで、通信が無くても記録できるようにする。
 * このアプリは Local Only であり、ここから外部へデータが出る経路は無い。
 *
 * 重要:
 *   pointTransactions の (userId, transactionKey) に **一意インデックス** を張る。
 *   ドメイン層の reconcile と合わせて、ポイントの二重付与を二重に防ぐ。
 *
 * ── バージョン履歴 ──────────────────────────────
 * v1 (2026-08-03) 初版。家族共有を含む 12 ストア。
 * v2 (2026-08-05) 家族共有の廃止 + ダンベルトレーニングの追加。
 *                 既存の記録は消さず、その場で書き換える（非破壊）。
 * v3 (2026-08-18) 運動を本人が決められるようにした。
 *                 activitySettings ストアを追加し、
 *                 既存の 3 種目を「目標30分の運動」として書き出す。
 *                 既存の記録には分数マップと目標の控えを **足すだけ**。
 *                 削除は一切しない。
 * ──────────────────────────────────────────────
 */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import {
  buildDefaultActivities,
  DEFAULT_TARGET_MINUTES,
  LEGACY_MINUTE_FIELDS,
  normalizeActivityMinutes,
  BUILT_IN_ACTIVITY_IDS,
} from '@/domain/activities'
import type {
  ActivitySetting,
  AppSettings,
  DayRecord,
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
import type { ClimbAvatarSetting } from '@/domain/avatar'
import type { PersonDayRecord, PersonName } from '@/domain/person'

/* 審査用デモ（`npm run build:demo`・2026-11-27）だけは、名前の違う保存庫を使う。
   デモと本番は別の URL に置くので、ブラウザの中の保存場所はもともと別々で、混ざらない。
   それでも、万一デモ用のビルドを本番の場所に置いてしまったときに、
   **母の保存庫を開かない**ようにしておく（デモの「架空のデータに戻す」が母の記録に届かない）。
   本番用のビルドでは、この分かれ道はビルドのときに消え、名前はこれまでどおり。 */
export const DEMO_DB_NAME = 'kenko-challenge-demo'
export const DB_NAME = import.meta.env.MODE === 'demo' ? DEMO_DB_NAME : 'mother-health-app'
/* v7 (2026-09-20) 2 人分のカレンダー（名前と、2 人目の記録）の入れ物を足した。
   既存の store は開きもしない（v4〜v6 と同じく、作るだけ）。 */
export const DB_VERSION = 7

/* ==========================================================================
   データベースの更新が、他のタブに妨げられている状態

   ── なぜ必要か ──────────────────────────────────
   版を上げた直後、古い版を開いたままのタブがあると、
   新しいタブの `openDB` は **いつまでも返ってこない**（`blocked`）。
   画面は「よみこんでいます…」のまま止まる。

   母から見れば、ただアプリが開かない。原因も直し方も分からない。
   閉じるタブがあることを伝えられるよう、状態を外へ出しておく。
   ========================================================================== */

let upgradeBlocked = false
const upgradeBlockedListeners = new Set<(blocked: boolean) => void>()

function setUpgradeBlocked(value: boolean): void {
  if (upgradeBlocked === value) return
  upgradeBlocked = value
  for (const listener of upgradeBlockedListeners) listener(value)
}

/** いま、ほかのタブに更新を妨げられているか */
export function isUpgradeBlocked(): boolean {
  return upgradeBlocked
}

/** 妨げられている状態の変化を受け取る。戻り値を呼ぶと購読をやめる。 */
export function onUpgradeBlockedChange(
  listener: (blocked: boolean) => void,
): () => void {
  upgradeBlockedListeners.add(listener)
  return () => {
    upgradeBlockedListeners.delete(listener)
  }
}

export interface HealthDBSchema extends DBSchema {
  profiles: {
    key: string
    value: UserProfile
  }
  dayRecords: {
    key: string
    value: DayRecord
    indexes: {
      byUser: string
      /** 1 ユーザー 1 日 1 件に保つ */
      byUserDate: [string, string]
    }
  }
  pointTransactions: {
    key: string
    value: PointTransaction
    indexes: {
      byUser: string
      byUserDate: [string, string]
      /** 二重付与を DB レベルで防ぐ一意インデックス */
      byUserKey: [string, string]
    }
  }
  periodRecords: {
    key: string
    value: PeriodRecord
    indexes: { byUser: string }
  }
  goalEvents: {
    key: string
    value: GoalEvent
    indexes: { byUser: string }
  }
  rewards: {
    key: string
    value: Reward
    indexes: { byUser: string }
  }
  userBadges: {
    key: string
    value: UserBadge
    indexes: { byUser: string; byUserBadge: [string, string] }
  }
  notificationSettings: {
    key: string
    value: NotificationSettings
  }
  appSettings: {
    key: string
    value: AppSettings
  }
  /** 本人が決める運動（v3 で追加） */
  activitySettings: {
    key: string
    value: ActivitySetting
    indexes: { byUser: string }
  }
  /**
   * その日の作業時間（v4 で追加）。
   *
   * 健康の記録（`dayRecords`）とは **別に持つ**。
   * 同じ日に書き足すために既存の記録を開くと、
   * 母がすでに入れた運動・体調・体重の行を書き換えることになる。
   * それを避けたいので、最初から独立させてある。
   *
   * ポイント・バッジ・ごほうびの計算には一切入らない。
   */
  workLogs: {
    key: string
    value: WorkLog
    indexes: {
      byUser: string
      /** 1 ユーザー 1 日 1 件に保つ */
      byUserDate: [string, string]
    }
  }
  /**
   * 登山チャレンジ（v5 で追加）。
   *
   * 持つのは **「いつ始めたか」だけ**。
   * 登った高さは、既存のポイント履歴を読んで毎回計算する。
   * 高さを保存すると、ポイントと二重に持つことになり、
   * どちらかがずれたときに直しようがなくなる。
   *
   * 1 ユーザー 1 件なので、`userId` をそのまま鍵にする。
   */
  climbChallenges: {
    key: string
    value: ClimbChallenge
  }
  /**
   * 登山でいっしょに登るアバター（v6 で追加）。
   *
   * 持つのは **「どのアバターを選んだか」だけ**。
   * 登山の開始日（`climbChallenges`）とは別に持つ。
   * 同じ行に書き足すと、アバターを変えるたびに開始日の行を書き直すことになり、
   * 登った高さの土台に触れてしまうため。
   *
   * 1 ユーザー 1 件なので、`userId` をそのまま鍵にする。
   */
  climbAvatars: {
    key: string
    value: ClimbAvatarSetting
  }
  /**
   * カレンダーに出す 2 人の名前（v7 で追加）。
   *
   * ⚠️ **名前と記録を分けて持つ。**
   * 記録の持ち主は `personId`（`mother` / `son`）で、これは変わらない。
   * 名前を何度変えても、ここの 1 行が書き換わるだけで、記録は 1 件も動かない。
   *
   * 1 人 1 件なので、`personId` をそのまま鍵にする。
   */
  personNames: {
    key: string
    value: PersonName
  }
  /**
   * 2 人目の日々の記録（v7 で追加）。
   *
   * 1 人目の記録（`dayRecords`）には **一切触れない**。
   * 1 人目の記録をこちらへ写すこともしない（写すと二重に持つことになる）。
   *
   * ポイント・バッジ・ごほうび・登山の計算には入らない。
   */
  personRecords: {
    key: string
    value: PersonDayRecord
    indexes: {
      byPerson: string
      /** 1 人 1 日 1 件に保つ */
      byPersonDate: [string, string]
    }
  }
}

export type HealthDB = IDBPDatabase<HealthDBSchema>

/** 家族共有の廃止で不要になったストア。v2 で取り除く。 */
const REMOVED_STORES = ['supportMessages', 'sharingSettings', 'familyGroups'] as const

/** 家族共有の廃止で不要になったインデックス */
const REMOVED_INDEXES: readonly { store: string; index: string }[] = [
  { store: 'profiles', index: 'byFamilyGroup' },
  { store: 'rewards', index: 'byFamilyGroup' },
]

/**
 * v1 → v2 の移行。
 *
 * 方針は「消さずに書き換える」。
 * 母親本人の記録（dayRecords / pointTransactions / userBadges / goalEvents /
 * periodRecords / profiles / appSettings / notificationSettings）は一切削除しない。
 * 取り除くのは、家族共有にしか使っていなかった 3 ストアだけ。
 */
/** 旧スキーマを触るための最小限の形。idb の型は最新スキーマ前提のためここだけ緩める。 */
interface LegacyStore {
  getAll: () => Promise<unknown[]>
  put: (value: unknown) => Promise<unknown>
  indexNames: DOMStringList
  createIndex: (name: string, keyPath: string, options?: IDBIndexParameters) => unknown
  deleteIndex: (name: string) => void
}

interface LegacyTransaction {
  objectStore: (name: string) => LegacyStore
}

/**
 * v2 → v3 の移行。運動を本人が決められるようにする。
 *
 * ── 非破壊であることの担保 ──────────────────────
 * 1. 記録は **1 件も消さない・1 件も減らさない**。
 *    足すのは `activityMinutes`（分数の写し）と
 *    `activityTargets`（当時の目標 = 30分）だけ。
 * 2. `activityTargets` に 30 を書いておくことで、
 *    このあと目標時間を変えても **過去の達成判定とポイントが動かない**。
 * 3. ポイントの transactionKey は変えない（id が walking/trampoline/dumbbell のため）。
 *    よって既存のポイントは作り直されず、合計は 1pt も変わらない。
 * 4. 何度実行しても同じ結果になる（冪等）。
 *    すでに設定がある利用者には作らない。すでにある控えは上書きしない。
 * ──────────────────────────────────────────────
 */
async function migrateToV3(db: unknown, tx: unknown): Promise<void> {
  const raw = db as IDBPDatabase
  const rawTx = tx as LegacyTransaction

  if (!raw.objectStoreNames.contains('activitySettings')) {
    const store = raw.createObjectStore('activitySettings', { keyPath: 'id' })
    store.createIndex('byUser', 'userId')
  }

  const timestamp = new Date().toISOString()

  /* ---- 1. いまの利用者に「最初の 3 種目」を用意する ---- */
  const activityStore = rawTx.objectStore('activitySettings')
  const existingActivities = (await activityStore.getAll()) as ActivitySetting[]
  const seededUsers = new Set(existingActivities.map((item) => item.userId))

  const profileStore = rawTx.objectStore('profiles')
  const profiles = (await profileStore.getAll()) as UserProfile[]
  for (const profile of profiles) {
    if (seededUsers.has(profile.id)) continue
    for (const activity of buildDefaultActivities(profile.id, timestamp)) {
      await activityStore.put(activity)
    }
  }

  /* ---- 2. 記録に分数マップと目標の控えを足す（既存の値は触らない） ---- */
  const dayStore = rawTx.objectStore('dayRecords')
  const records = (await dayStore.getAll()) as Record<string, unknown>[]
  for (const record of records) {
    const source = record as unknown as DayRecord
    const next: Record<string, unknown> = { ...record }
    let changed = false

    if (typeof record.activityMinutes !== 'object' || record.activityMinutes === null) {
      next.activityMinutes = normalizeActivityMinutes(source)
      changed = true
    }

    if (typeof record.activityTargets !== 'object' || record.activityTargets === null) {
      // これまでの目標は 3 種目とも 30分だった。当時の判定をそのまま保つ。
      const targets: Record<string, number> = {}
      for (const id of BUILT_IN_ACTIVITY_IDS) targets[id] = DEFAULT_TARGET_MINUTES
      next.activityTargets = targets
      changed = true
    }

    // 旧フィールドは残したまま（古い版のアプリや古いバックアップとの互換のため）
    for (const id of BUILT_IN_ACTIVITY_IDS) {
      if (typeof record[LEGACY_MINUTE_FIELDS[id]] !== 'number') {
        next[LEGACY_MINUTE_FIELDS[id]] = 0
        changed = true
      }
    }

    if (changed) await dayStore.put(next)
  }
}

/**
 * v4: 作業時間の置き場所を **作るだけ**。
 *
 * ── ここでやらないこと（意図的）──────────────────
 * - 既存の store を開かない
 * - 1 件も読まない・書かない・消さない・移し替えない
 * - 既存の記録に作業時間の欄を足すこともしない
 *
 * 母がすでに入れた記録に触れずに機能を足すには、
 * **新しい入れ物を用意するだけ**にするのがいちばん確実。
 * だからこの関数は `createObjectStore` しかしない。
 *
 * `tx` を受け取らないのも意図的で、既存 store を触る手段を
 * そもそも手元に持たないようにしてある。
 *
 * すでに store がある場合は何もしない（何度実行しても同じ結果になる）。
 * ──────────────────────────────────────────────
 */
function migrateToV4(db: unknown): void {
  const raw = db as IDBPDatabase

  if (raw.objectStoreNames.contains('workLogs')) return

  const store = raw.createObjectStore('workLogs', { keyPath: 'id' })
  store.createIndex('byUser', 'userId')
  // 同じ日に 2 件できないようにする（上書きで 1 件を保つ）
  store.createIndex('byUserDate', ['userId', 'date'], { unique: true })
}

/**
 * v5: 登山チャレンジの置き場所を **作るだけ**。
 *
 * v4 と同じ考え方。既存の store は開きもしない。
 * `tx` を受け取らないので、既存 store を触る手段を持たない。
 *
 * 保存するのは「いつ始めたか」だけ。
 * 登った高さは既存のポイント履歴から毎回計算するので、
 * ここに数字を持たない（二重に持つとずれたときに直せない）。
 */
function migrateToV5(db: unknown): void {
  const raw = db as IDBPDatabase

  if (raw.objectStoreNames.contains('climbChallenges')) return

  raw.createObjectStore('climbChallenges', { keyPath: 'userId' })
}

/**
 * v6: アバターの置き場所を **作るだけ**。
 *
 * v4・v5 と同じ考え方。既存の store は開きもしない。
 * `tx` を受け取らないので、既存 store を触る手段を持たない。
 * 選んでいない人は、既定のアバターで表示するだけ（行を作らない）。
 */
function migrateToV6(db: unknown): void {
  const raw = db as IDBPDatabase

  if (raw.objectStoreNames.contains('climbAvatars')) return

  raw.createObjectStore('climbAvatars', { keyPath: 'userId' })
}

/**
 * v7: 2 人分のカレンダーの置き場所を **作るだけ**。
 *
 * v4〜v6 と同じ考え方。既存の store は開きもしない。
 * `tx` を受け取らないので、既存の記録を触る手段をそもそも持たない。
 *
 * ⚠️ 母がすでに入れた記録に `personId` を書き足すような移行は **しない**。
 * 1 人目の記録はこれまでの `dayRecords` のままで、
 * 2 人目のぶんだけをこの新しい入れ物に持つ。
 */
function migrateToV7(db: unknown): void {
  const raw = db as IDBPDatabase

  if (!raw.objectStoreNames.contains('personNames')) {
    raw.createObjectStore('personNames', { keyPath: 'personId' })
  }

  if (!raw.objectStoreNames.contains('personRecords')) {
    const store = raw.createObjectStore('personRecords', { keyPath: 'id' })
    store.createIndex('byPerson', 'personId')
    // 同じ人の同じ日に 2 件できないようにする（上書きで 1 件を保つ）
    store.createIndex('byPersonDate', ['personId', 'date'], { unique: true })
  }
}

async function migrateToV2(db: unknown, tx: unknown): Promise<void> {
  const raw = db as IDBPDatabase
  const rawTx = tx as LegacyTransaction

  /* ---- 1. 日々の記録にダンベルの欄を用意する（未記録＝0 分） ---- */
  const dayStore = rawTx.objectStore('dayRecords')
  const records = (await dayStore.getAll()) as Record<string, unknown>[]
  for (const record of records) {
    if (typeof record.dumbbellMinutes !== 'number') {
      await dayStore.put({ ...record, dumbbellMinutes: 0 })
    }
  }

  /* ---- 2. ご褒美を「家族グループのもの」から「本人のもの」へ ---- */
  const rewardStore = rawTx.objectStore('rewards')
  const rewards = (await rewardStore.getAll()) as Record<string, unknown>[]
  for (const reward of rewards) {
    // createdBy には設定した本人の userId が入っている
    const userId = typeof reward.userId === 'string' ? reward.userId : reward.createdBy
    const next: Record<string, unknown> = { ...reward, userId }
    delete next.familyGroupId
    delete next.createdBy
    delete next.createdByRole
    delete next.acceptedByMother
    await rewardStore.put(next)
  }
  if (!rewardStore.indexNames.contains('byUser')) {
    rewardStore.createIndex('byUser', 'userId')
  }

  /* ---- 3. 使わなくなったインデックスを外す ---- */
  for (const { store, index } of REMOVED_INDEXES) {
    if (!raw.objectStoreNames.contains(store)) continue
    const target = rawTx.objectStore(store)
    if (target.indexNames.contains(index)) target.deleteIndex(index)
  }

  /* ---- 4. 家族共有専用のストアを取り除く ---- */
  // ここに入っていたのは共有設定のフラグ・招待コード・応援メッセージのみで、
  // 母親の健康記録は 1 件も含まれない。
  for (const store of REMOVED_STORES) {
    if (raw.objectStoreNames.contains(store)) raw.deleteObjectStore(store)
  }
}

let dbPromise: Promise<HealthDB> | null = null

/** 接続を使い回す。初回のみ open する。 */
export function getDB(): Promise<HealthDB> {
  if (!dbPromise) {
    dbPromise = openDB<HealthDBSchema>(DB_NAME, DB_VERSION, {
      async upgrade(db, oldVersion, _newVersion, tx) {
        if (oldVersion < 1) {
          const profiles = db.createObjectStore('profiles', { keyPath: 'id' })
          // profiles には本人 1 件しか入らないため、追加のインデックスは持たない
          void profiles

          const dayRecords = db.createObjectStore('dayRecords', { keyPath: 'id' })
          dayRecords.createIndex('byUser', 'userId')
          dayRecords.createIndex('byUserDate', ['userId', 'date'], { unique: true })

          const points = db.createObjectStore('pointTransactions', { keyPath: 'id' })
          points.createIndex('byUser', 'userId')
          points.createIndex('byUserDate', ['userId', 'targetDate'])
          points.createIndex('byUserKey', ['userId', 'transactionKey'], { unique: true })

          const periods = db.createObjectStore('periodRecords', { keyPath: 'id' })
          periods.createIndex('byUser', 'userId')

          const goals = db.createObjectStore('goalEvents', { keyPath: 'id' })
          goals.createIndex('byUser', 'userId')

          const rewards = db.createObjectStore('rewards', { keyPath: 'id' })
          rewards.createIndex('byUser', 'userId')

          const badges = db.createObjectStore('userBadges', { keyPath: 'id' })
          badges.createIndex('byUser', 'userId')
          badges.createIndex('byUserBadge', ['userId', 'badgeId'], { unique: true })

          db.createObjectStore('notificationSettings', { keyPath: 'userId' })
          db.createObjectStore('appSettings', { keyPath: 'userId' })

          const activities = db.createObjectStore('activitySettings', { keyPath: 'id' })
          activities.createIndex('byUser', 'userId')

          // 作業時間（v4 で足したもの）。新しく作る場合はここでそろえる。
          const workLogs = db.createObjectStore('workLogs', { keyPath: 'id' })
          workLogs.createIndex('byUser', 'userId')
          workLogs.createIndex('byUserDate', ['userId', 'date'], { unique: true })

          // 登山チャレンジ（v5 で足したもの）
          db.createObjectStore('climbChallenges', { keyPath: 'userId' })

          // アバター（v6 で足したもの）
          db.createObjectStore('climbAvatars', { keyPath: 'userId' })

          // 2 人分のカレンダー（v7 で足したもの）
          db.createObjectStore('personNames', { keyPath: 'personId' })
          const personRecords = db.createObjectStore('personRecords', { keyPath: 'id' })
          personRecords.createIndex('byPerson', 'personId')
          personRecords.createIndex('byPersonDate', ['personId', 'date'], { unique: true })
          return
        }

        if (oldVersion < 2) {
          await migrateToV2(db, tx)
        }
        if (oldVersion < 3) {
          await migrateToV3(db, tx)
        }
        if (oldVersion < 4) {
          migrateToV4(db)
        }
        if (oldVersion < 5) {
          migrateToV5(db)
        }
        if (oldVersion < 6) {
          migrateToV6(db)
        }
        if (oldVersion < 7) {
          migrateToV7(db)
        }
      },
      blocked() {
        /* 別のタブ（または別のウィンドウ）が古い版を開いたままの場合。
           このとき `openDB` は **いつまでも返ってこない**。
           何もしないと、読み込み画面のまま止まって見える。
           母には理由も直し方も分からないので、画面側へ知らせる。
           （実際に v4 へ上げたときに、この道が通ることを確かめた） */
        setUpgradeBlocked(true)
      },
      terminated() {
        // 予期せず接続が切れたら、次回アクセス時に開き直す
        dbPromise = null
      },
    })

    // 無事に開けたら、妨げられている表示を下げる
    void dbPromise.then(
      () => setUpgradeBlocked(false),
      () => undefined,
    )
  }
  return dbPromise
}

/** テスト用: 接続キャッシュを捨てる */
export function resetDBConnection(): void {
  dbPromise = null
  setUpgradeBlocked(false)
}

/**
 * 接続を閉じてキャッシュを捨てる。
 *
 * 開いたままの接続があると `deleteDB` がブロックされて完了しないため、
 * テストの後始末では必ずこちらを使う。
 */
export async function closeDB(): Promise<void> {
  if (!dbPromise) return
  try {
    const db = await dbPromise
    db.close()
  } catch {
    // 開けていない接続は閉じる必要がない
  } finally {
    dbPromise = null
  }
}
