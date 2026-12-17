/**
 * IndexedDB による永続化の実装。
 *
 * ポイントの整合は必ず `runReconcile` を通す。
 * 記録の保存と PointTransaction の更新を **同じトランザクション**で行うため、
 * 途中で失敗しても「記録だけ保存されてポイントがずれる」状態にならない。
 *
 * ここでいう「同期 / sync」は **端末内の整合** のことであり、
 * 外部サーバーとの通信は一切行わない。
 */

import type { IDBPTransaction, StoreNames } from 'idb'
import type { BusinessDate } from '@/domain/date'
import { isValidBusinessDate, todayJst } from '@/domain/date'
import {
  buildExpectedTransactions,
  getPointsForDate,
  reconcileTransactions,
  sumPoints,
} from '@/domain/points'
import { evaluateBadges } from '@/domain/badges'
import { isEmptyDayRecord } from '@/domain/achievement'
import { DEFAULT_REWARDS } from '@/domain/rewards'
import {
  activitiesForScoring,
  buildDefaultActivities,
  compareActivities,
  nextActivityOrder,
  normalizeActivityMinutes,
  normalizeActivityTargets,
  pickActivityMinutes,
  refreshTodayTargets,
  sanitizeTargetMinutes,
  withTargetSnapshot,
  BUILT_IN_ACTIVITY_IDS,
} from '@/domain/activities'
import {
  BADGE_IDS,
  createEmptyDayRecordInput,
  DEFAULT_NOTIFICATION_SETTINGS,
  MAX_ACTIVE_ACTIVITIES,
  MAX_ACTIVITY_NAME_LENGTH,
  type ActivitySetting,
  type AppSettings,
  type BadgeId,
  type DayRecord,
  type GoalEvent,
  type NotificationSettings,
  type PeriodRecord,
  type PointTransaction,
  type Reward,
  type UserBadge,
  type UserProfile,
} from '@/domain/types'
import {
  hasWorkTime,
  normalizeWorkMinutes,
  type WorkLog,
} from '@/domain/workTime'
import type { ClimbChallenge } from '@/domain/climb'
import { isAvatarId, type AvatarId, type ClimbAvatarSetting } from '@/domain/avatar'
import {
  checkPersonName,
  FIRST_PERSON_ID,
  isPersonDayEmpty,
  isPersonId,
  mergePersonDayValues,
  normalizePersonDayValues,
  normalizePersonName,
  personDayValues,
  PERSON_IDS,
  SECOND_PERSON_ID,
  type PersonDayRecord,
  type PersonDayValues,
  type PersonId,
  type PersonName,
} from '@/domain/person'
import { getDB, type HealthDB, type HealthDBSchema } from './db'
import { createId, nowIso } from './ids'
import {
  ProfileGoneError,
  type BackupData,
  type DateRange,
  type DayRecordPatch,
  type HealthRepository,
  type ImportResult,
  type InitialSetup,
  type SaveDayRecordOptions,
  type SaveDayRecordResult,
} from './repository'

/* 控えの版。v4 で作業時間、v5 で登山チャレンジ、v6 でアバターを足した。
   古い控え（v1〜v5）は今までどおり読める。足したものが無いだけ。 */
const BACKUP_VERSION = 7

function inRange(date: BusinessDate, range?: DateRange): boolean {
  if (!range) return true
  if (range.from && date < range.from) return false
  if (range.to && date > range.to) return false
  return true
}

function byDateAsc<T extends { date: BusinessDate }>(a: T, b: T): number {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : 0
}

const KNOWN_BADGE_IDS = new Set<string>(BADGE_IDS)

/** 保存されている作業時間を、壊れていても安全な形にして返す */
function normalizeWorkLog(log: WorkLog): WorkLog {
  return { ...log, minutes: normalizeWorkMinutes(log.minutes) }
}

/** 廃止したバッジ（旧 familyChallenge など）を取り込まないための判定 */
function isKnownBadgeId(badgeId: string): boolean {
  return KNOWN_BADGE_IDS.has(badgeId)
}

/**
 * 古い形の記録を、いまの形に読み替える。
 *
 * v1 の記録には `dumbbellMinutes` が無い。マイグレーションで書き換えてはいるが、
 * 古いバックアップの取り込みなど、別経路から入ってくる場合もあるため
 * 読み出し側でも必ず通しておく。壊れた値も 0 に倒して落ちないようにする。
 */
/**
 * 読み出した記録のうち、**日付が壊れているものを外す**。
 *
 * ── なぜ必要か ──────────────────────────────────
 * 日付は集計・カレンダー・ポイントのすべての起点になっていて、
 * 形が違うと計算の途中で例外になる。
 * そのまま通すと **1 日ぶんの壊れた記録で、アプリ全体が開かなくなる**。
 * 母から見れば「記録が全部消えた」のと同じに見える。
 *
 * 外すだけで、**消しはしない**。DB には残るので、
 * あとから原因が分かれば直せる。
 *
 * 壊れ方の例: 控えの取り込みが途中で止まった / 手で編集した控えを読んだ。
 * ──────────────────────────────────────────────
 */
function hasUsableDate(record: DayRecord): boolean {
  return isValidBusinessDate(record.date)
}

/** 必要ポイントが壊れていたときに、代わりに使う値 */
const FALLBACK_REWARD_POINTS = 100

/**
 * 呼び名が壊れていたときに、代わりに使う名前。
 * はじめての設定で名前を空にしたときと同じ言葉にそろえる。
 */
const FALLBACK_DISPLAY_NAME = 'わたし'

/**
 * プロフィールの壊れた値を整える。
 *
 * 呼び名が `null` のままだと、ホームに **「nullさん」** と出てしまう。
 * 母には意味が分からないうえ、直し方も分からない（CLAUDE.md §10）。
 */
function normalizeProfile(profile: UserProfile): UserProfile {
  const name = profile.displayName
  return {
    ...profile,
    displayName:
      typeof name === 'string' && name.trim().length > 0
        ? name
        : FALLBACK_DISPLAY_NAME,
  }
}

/**
 * ごほうびの壊れた値を整える。
 *
 * 必要ポイントが `NaN` や文字列だと、画面に「NaNpt」「あと NaNpt」と出る。
 * 母には意味が分からないうえ、直し方も分からない。
 * 読み出しのときに、少なくとも **数として見られる形**にしておく。
 */
function normalizeReward(reward: Reward): Reward {
  const required = reward.requiredPoints
  const usable =
    typeof required === 'number' && Number.isFinite(required) && required > 0
      ? Math.round(required)
      : FALLBACK_REWARD_POINTS

  return {
    ...reward,
    requiredPoints: usable,
    title: typeof reward.title === 'string' && reward.title.length > 0 ? reward.title : 'ごほうび',
    description: typeof reward.description === 'string' ? reward.description : '',
    redeemed: reward.redeemed === true,
    /* 受け取った日は、画面で先頭 10 文字を日付として整形している。
       そこが日付の形でないと例外になり、**画面が真っ白になる**。
       形が違えば「日付は分からない」として null に倒す
       （受け取ったこと自体は `redeemed` に残る）。 */
    redeemedAt: isUsableTimestamp(reward.redeemedAt) ? reward.redeemedAt : null,
  }
}

function isUsableTimestamp(value: unknown): value is string {
  return typeof value === 'string' && isValidBusinessDate(value.slice(0, 10))
}

function normalizeDayRecord(record: DayRecord): DayRecord {
  // 分数マップを正とし、旧フィールドへ同じ値を書き写す。
  // 旧フィールドしか持たない記録は、マップの側を作ってあげる。
  const activityMinutes = normalizeActivityMinutes(record)

  return {
    ...record,
    activityMinutes,
    activityTargets: normalizeActivityTargets(record.activityTargets),
    walkingMinutes: activityMinutes.walking ?? 0,
    trampolineMinutes: activityMinutes.trampoline ?? 0,
    dumbbellMinutes: activityMinutes.dumbbell ?? 0,
  }
}

interface ReconcileOutcome {
  records: DayRecord[]
  savedRecord: DayRecord | null
  /** `removeIfEmpty` で、保存せずに消した（または作らなかった）空の記録 */
  removedRecord: DayRecord | null
  totalPoints: number
  earnedTransactions: PointTransaction[]
  newBadges: BadgeId[]
  allTransactions: PointTransaction[]
  activities: ActivitySetting[]
}

/** 保存されている運動の設定を、壊れた値も含めて安全な形に整える */
function normalizeActivitySetting(activity: ActivitySetting): ActivitySetting {
  const name =
    typeof activity.name === 'string' && activity.name.trim().length > 0
      ? activity.name.trim().slice(0, MAX_ACTIVITY_NAME_LENGTH)
      : '運動'

  return {
    ...activity,
    name,
    emoji: typeof activity.emoji === 'string' && activity.emoji.length > 0 ? activity.emoji : '🏃',
    targetMinutes: sanitizeTargetMinutes(activity.targetMinutes),
    order: Number.isFinite(activity.order) ? activity.order : 0,
    archived: activity.archived === true,
  }
}

type StoreName = StoreNames<HealthDBSchema>
type WriteTx = IDBPTransaction<HealthDBSchema, StoreName[], 'readwrite'>
/** 読むだけの処理に渡す形。書き込みのまとまり（`WriteTx`）も渡せる */
type ReadTx = IDBPTransaction<HealthDBSchema, StoreName[], IDBTransactionMode>

/**
 * 複数の読み書きを **1 つのまとまり**（トランザクション）で行う。
 * 最後まで進んだときだけ保存され、途中で何が起きても 1 件も残らない。
 *
 * ⚠️ IndexedDB は、鍵の無い行を書こうとしたときなど、**例外を投げるだけで
 *    それまでの書き込みを取り消さない** ことがある。だから必ず自分で取り消す。
 * ⚠️ `work` の中では、渡された `tx` だけを使うこと。
 *    ほかのもの（別のトランザクションや通信など）を待つと、まとまりが途中で閉じてしまう。
 *
 * 取り消すのはこのまとまりだけ。同じ store を使う別のタブの保存は、
 * このまとまりの前か後に順番に行われるので、巻き込まれない。
 */
async function writeAtomically<T>(
  db: HealthDB,
  stores: StoreName[],
  work: (tx: WriteTx) => Promise<T>,
): Promise<T> {
  const tx = db.transaction(stores, 'readwrite')
  try {
    const result = await work(tx)
    await tx.done
    return result
  } catch (error) {
    try {
      tx.abort()
    } catch {
      // ブラウザがすでに取り消していた（容量いっぱいなど）。結果は同じ
    }
    await tx.done.catch(() => undefined)
    throw error
  }
}

/** その人がまだ端末にいることを確かめる。いなければ、何も書かずにやめる（`ProfileGoneError`） */
async function requireProfile(tx: WriteTx, userId: string): Promise<void> {
  if (!(await tx.objectStore('profiles').get(userId))) throw new ProfileGoneError()
}

/**
 * ある人の行を書く。**確かめてから書き終わるまでが 1 つのまとまり**（2026-12-17）。
 *
 * 持ち主の確認を別に行うと、確認と書き込みのあいだに別のタブの「すべて消す」が入り、
 * 持ち主のいない行が残ってしまう。
 */
function writeForProfile<T>(
  db: HealthDB,
  userId: string,
  stores: StoreName[],
  work: (tx: WriteTx) => Promise<T>,
): Promise<T> {
  return writeAtomically(db, ['profiles', ...stores], async (tx) => {
    await requireProfile(tx, userId)
    return work(tx)
  })
}

/**
 * 保存庫にある最新の行に、変えた欄だけを重ねる。
 * 行がもう無ければ null（別のタブで消したものを、古い画面から復活させない）。
 */
function mergeChanged<T extends { updatedAt: string }>(
  current: T | undefined,
  next: T,
  changed: readonly (keyof T)[],
): T | null {
  if (!current) return null
  const merged = { ...current, updatedAt: nowIso() }
  for (const key of changed) merged[key] = next[key]
  return merged
}

/* ==========================================================================
   運動の設定の持ち主（2026-12-16）

   最初の 3 種目の id は **全員同じ**（`walking` など）で、保存庫の鍵も id だけ。
   そのままでは、別に始めた記録の控えを読み込んだときに、
   前の人が決めた名前・目標時間・「消す」が、控えの内容で上書きされて消える。

   そこで、**2 人が同じ id を使うときだけ**、片方の行を
   「人の id:運動の id」という鍵で取り分ける。
   読み出すときに元の id へ戻すので、画面・ポイントの計算・控えの中身は変わらない
   （保存庫の版も、控えの形も、これまでのまま）。
   ========================================================================== */

/** 取り分けた行の鍵 */
function keptActivityKey(userId: string, activityId: string): string {
  return `${userId}:${activityId}`
}

/** 保存庫の行を、ふだんの運動の id に戻して返す（壊れた値も整える） */
function toActivities(rows: readonly ActivitySetting[]): ActivitySetting[] {
  const byId = new Map<string, ActivitySetting>()
  for (const row of rows) {
    const prefix = keptActivityKey(row.userId, '')
    const kept = typeof row.id === 'string' && row.id.startsWith(prefix)
    const id = kept ? row.id.slice(prefix.length) : row.id
    // 同じ運動の行が両方あれば、ふだんの鍵のほう（あとから書かれたほう）を使う
    if (kept && byId.has(id)) continue
    byId.set(id, normalizeActivitySetting({ ...row, id }))
  }
  return [...byId.values()]
}

/**
 * 運動の設定が 1 件も無い人に、最初の 3 種目を作る。
 * 端末にいる別の人がその id を使っていたら、その人の行には触らず、自分のぶんを取り分けて持つ。
 */
async function seedDefaultActivities(
  tx: WriteTx,
  userId: string,
): Promise<ActivitySetting[]> {
  const store = tx.objectStore('activitySettings')
  const defaults = buildDefaultActivities(userId, nowIso())
  for (const activity of defaults) {
    const owner = (await store.get(activity.id))?.userId
    const id =
      owner && owner !== userId ? keptActivityKey(userId, activity.id) : activity.id
    await store.put({ ...activity, id })
  }
  return defaults
}

/** その人の運動の一覧（消したものも含む）。まだ無ければ最初の 3 種目を用意する。 */
async function readActivities(tx: WriteTx, userId: string): Promise<ActivitySetting[]> {
  const rows = await tx.objectStore('activitySettings').index('byUser').getAll(userId)
  const activities =
    rows.length > 0 ? toActivities(rows) : await seedDefaultActivities(tx, userId)
  return activities.sort(compareActivities)
}

/**
 * 運動の設定の行を 1 件探す（`id` は保存庫の鍵のまま返す）。
 *
 * `ownerId` は画面に出ている人。別のタブで表示する人が切り替わっていても、
 * いま表示している人の同じ id の設定を、取り違えて変えないために使う。
 * その人がもう端末にいなければ `ProfileGoneError`。
 */
async function findActivityRow(
  tx: WriteTx,
  activityId: string,
  ownerId?: string,
): Promise<ActivitySetting | undefined> {
  if (ownerId !== undefined) await requireProfile(tx, ownerId)
  const store = tx.objectStore('activitySettings')
  const row = await store.get(activityId)
  if (ownerId === undefined || row?.userId === ownerId) return row
  return store.get(keptActivityKey(ownerId, activityId))
}

/**
 * 控えの運動の設定を 1 件入れる。
 * 同じ id を別の人が使っていたら、その人の行を取り分けてから入れる。
 */
async function putImportedActivity(tx: WriteTx, activity: ActivitySetting): Promise<void> {
  const store = tx.objectStore('activitySettings')
  const current = await store.get(activity.id)
  if (current?.userId && current.userId !== activity.userId) {
    await store.put({ ...current, id: keptActivityKey(current.userId, current.id) })
  }
  await store.delete(keptActivityKey(activity.userId, activity.id))
  await store.put(activity)
}

/** 記録を変えたあとに、ポイントとバッジを合わせ直すのに使う store */
const RECONCILE_STORES: StoreName[] = [
  'profiles',
  'dayRecords',
  'pointTransactions',
  'userBadges',
  'goalEvents',
  'activitySettings',
]

/** 記録の保存とポイント・バッジの再計算を 1 つのトランザクションで行う。 */
function runReconcile(
  db: HealthDB,
  userId: string,
  pending?: DayRecordPatch,
  options: SaveDayRecordOptions = {},
): Promise<ReconcileOutcome> {
  return writeAtomically(db, RECONCILE_STORES, (tx) =>
    reconcileInTx(tx, userId, pending, options),
  )
}

/**
 * 記録の保存とポイント・バッジの再計算（`RECONCILE_STORES` を含むまとまりの中で使う）。
 *
 * `pending` を渡すとその記録を先に保存してから再計算する。
 * 渡さなければ、既存の記録のまま整合だけを取り直す。
 * その人がもう端末にいなければ `ProfileGoneError`（まとまりごと取り消される）。
 */
async function reconcileInTx(
  tx: WriteTx,
  userId: string,
  pending?: DayRecordPatch,
  options: SaveDayRecordOptions = {},
): Promise<ReconcileOutcome> {
  await requireProfile(tx, userId)

  const dayStore = tx.objectStore('dayRecords')
  const pointStore = tx.objectStore('pointTransactions')
  const badgeStore = tx.objectStore('userBadges')
  const goalStore = tx.objectStore('goalEvents')

  const today = todayJst()

  /* ---- 運動の設定を読む。まだ無ければ最初の 3 種目を用意する ---- */
  const activities = await readActivities(tx, userId)
  const scoring = activitiesForScoring(activities)

  let savedRecord: DayRecord | null = null
  let removedRecord: DayRecord | null = null

  if (pending) {
    const existingRecord = await dayStore.index('byUserDate').get([userId, pending.date])
    const timestamp = nowIso()
    /* **保存庫にある最新の記録に、渡された欄だけを重ねる**（2026-12-16）。
       画面が覚えている 1 日ぶんを土台にすると、
       別のタブで保存した内容が、画面の古い値に戻ってしまう。
       読むのも書くのも同じトランザクションの中なので、あいだに別の保存は入らない。 */
    const merged: DayRecord = existingRecord
      ? { ...existingRecord, ...pending, updatedAt: timestamp }
      : {
          ...createEmptyDayRecordInput(pending.date),
          ...pending,
          id: createId(),
          userId,
          createdAt: timestamp,
          updatedAt: timestamp,
        }

    /* 分数は **運動ごとに** 差し替える。
       渡されなかった運動の分数は、そのまま残す。
       0 分に戻す操作（取り消し）は、その運動の 0 が渡されるので、従来どおり効く。 */
    merged.activityMinutes = {
      ...normalizeActivityMinutes(existingRecord ?? {}),
      ...pickActivityMinutes(pending),
    }

    /* 目標時間の控え。
       - 今日の分   … いまの設定へ揃える（目標を変えたらすぐ反映してほしい）
       - 過去・未来 … すでにある控えを残し、無いものだけ今の値で埋める
       これにより「8/1 に記録 → 8/10 に目標変更」でも 8/1 は動かない。 */
    merged.activityTargets =
      merged.date === today
        ? { ...withTargetSnapshot(merged.activityTargets, activities), ...refreshTodayTargets(activities) }
        : withTargetSnapshot(merged.activityTargets, activities)

    /* 「運動の時間ボタンが作った記録」の目印（2026-12-14）。
       - 記録の無い日に運動ボタンで作ったとき … 付ける
       - すでに目印のある日を運動ボタンで直したとき … そのまま
       - それ以外（本人が保存した・目印の無い記録）… 外す／付けない
       画面から渡された値は使わず、ここだけで決める。 */
    const createdByActivityButton =
      options.removeIfEmpty === true &&
      (existingRecord ? existingRecord.createdByActivityButton === true : true)
    if (createdByActivityButton) merged.createdByActivityButton = true
    else delete merged.createdByActivityButton

    const nextRecord = normalizeDayRecord(merged)

    /* 運動の時間ボタンで取り消して、その日が「運動ボタンで作っただけ」の空の記録に戻ったなら、
       空の記録を残さずに「記録する前」へ戻す（2026-12-14）。
       空の記録が残ると、設定の「記録した日数」が増えたままになり、
       記録の無い週では甘いもの週ボーナスまで付いてしまうため。
       本人が保存した日・作られた経緯が分からない日（目印なし）は、中身が空でも消さない。
       判定は保存庫の記録と合わせた、いま保存しようとしている形そのもので行う
       （同じトランザクションの中なので、保存と判定のあいだに記録が変わらない）。 */
    if (createdByActivityButton && isEmptyDayRecord(nextRecord)) {
      if (existingRecord) await dayStore.delete(existingRecord.id)
      removedRecord = nextRecord
    } else {
      savedRecord = nextRecord
      await dayStore.put(savedRecord)
    }
  }

  const records = (await dayStore.index('byUser').getAll(userId))
    .filter(hasUsableDate)
    .map(normalizeDayRecord)
  const existingTransactions = await pointStore.index('byUser').getAll(userId)
  const goals = await goalStore.index('byUser').getAll(userId)

  const expected = buildExpectedTransactions(records, today, scoring)
  const { toInsert, toDelete } = reconcileTransactions(existingTransactions, expected)

  for (const row of toDelete) {
    await pointStore.delete(row.id)
  }

  const earnedTransactions: PointTransaction[] = []
  for (const draft of toInsert) {
    const row: PointTransaction = {
      id: createId(),
      userId,
      createdAt: nowIso(),
      ...draft,
    }
    await pointStore.add(row)
    earnedTransactions.push(row)
  }

  const deletedIds = new Set(toDelete.map((row) => row.id))
  const allTransactions = [
    ...existingTransactions.filter((row) => !deletedIds.has(row.id)),
    ...earnedTransactions,
  ]

  // バッジは一度取得したら失われない。未取得のものだけを追加する。
  const ownedBadges = await badgeStore.index('byUser').getAll(userId)
  const owned = new Set(ownedBadges.map((badge) => badge.badgeId))
  const eligible = evaluateBadges({ records, today, goals, activities: scoring })

  const newBadges: BadgeId[] = []
  for (const badgeId of eligible) {
    if (owned.has(badgeId)) continue
    const badge: UserBadge = {
      id: createId(),
      userId,
      badgeId,
      earnedAt: nowIso(),
      earnedDate: today,
    }
    await badgeStore.add(badge)
    newBadges.push(badgeId)
  }

  return {
    records: records.sort(byDateAsc),
    savedRecord,
    removedRecord,
    totalPoints: sumPoints(allTransactions),
    earnedTransactions,
    newBadges,
    allTransactions,
    activities,
  }
}

/**
 * 今日の記録の「目標の控え」を、いまの設定へ揃え直してポイントを取り直す
 * （`RECONCILE_STORES` を含むまとまりの中で使う）。
 *
 * 過去の記録には触らないので、過去の達成判定とポイントは動かない。
 */
async function syncTodayTargets(tx: WriteTx, userId: string): Promise<void> {
  const dayStore = tx.objectStore('dayRecords')
  const existing = await dayStore.index('byUserDate').get([userId, todayJst()])
  if (existing) {
    await dayStore.put({
      ...normalizeDayRecord(existing),
      activityTargets: {
        ...normalizeActivityTargets(existing.activityTargets),
        ...refreshTodayTargets(await readActivities(tx, userId)),
      },
    })
  }
  await reconcileInTx(tx, userId)
}

/**
 * 画面に出す利用者と、その人の記録の日数。
 *
 * **記録をいちばん多く持っている利用者** を選び、同数なら最後に更新された方を選ぶ
 * （理由は `getAnyProfile` の説明）。更新の時刻まで同じなら id の大きい方。
 * 開くたびに別の人が出ないよう、最後まで必ず 1 人に決まるようにしておく。
 * 画面を開くときと控えを読み込むときで選び方がずれないよう、ここ 1 か所で決める。
 */
async function findShownProfile(
  tx: ReadTx,
): Promise<{ profile: UserProfile; recordCount: number } | null> {
  const recordsByUser = tx.objectStore('dayRecords').index('byUser')
  const scored = []
  for (const row of await tx.objectStore('profiles').getAll()) {
    const profile = normalizeProfile(row)
    scored.push({ profile, recordCount: await recordsByUser.count(profile.id) })
  }

  scored.sort((a, b) => {
    if (a.recordCount !== b.recordCount) return b.recordCount - a.recordCount
    if (a.profile.updatedAt !== b.profile.updatedAt) {
      return a.profile.updatedAt < b.profile.updatedAt ? 1 : -1
    }
    return a.profile.id < b.profile.id ? 1 : -1
  })

  return scored[0] ?? null
}

/** 読み込んでも画面に出ない控えだったときに、読み込みを丸ごと取り消すための合図 */
class OtherProfileBackup extends Error {}

export class LocalHealthRepository implements HealthRepository {
  private readonly openConnection: () => Promise<HealthDB>

  /**
   * 接続は毎回 `getDB()` から取り直す。
   * インスタンス生成時の Promise を握ってしまうと、
   * 接続が閉じられた（テストでの作り直しなど）あとに使えなくなる。
   * `getDB()` 側でキャッシュしているので毎回開き直すコストは無い。
   */
  constructor(openConnection: () => Promise<HealthDB> = getDB) {
    this.openConnection = openConnection
  }

  private db(): Promise<HealthDB> {
    return this.openConnection()
  }

  /* ================= 利用者 ================= */

  async getProfile(userId: string): Promise<UserProfile | null> {
    const db = await this.db()
    const found = await db.get('profiles', userId)
    return found ? normalizeProfile(found) : null
  }

  /**
   * 端末に保存されている利用者。単独利用なので通常は 1 件だけ。
   *
   * ── 2 件以上になりうる場面 ──────────────────────
   * 別の URL（開発用 LAN → 正式な HTTPS など）へ移るとき、
   * 設定画面へ辿り着くために先に「はじめる」を済ませる必要がある。
   * そのあと控えを読み込むと、新しく作られた空の利用者と、
   * 控えの中の利用者が **両方** 残る。
   *
   * 単純に先頭を返すと、記録の入っていない方が選ばれて
   * 「記録が消えた」ように見えてしまう。
   * そのため **記録をいちばん多く持っている利用者** を選ぶ。
   * 同数なら、最後に更新された方を選ぶ。
   * どちらも消さないので、取り違えてもデータは失われない。
   * ────────────────────────────────────────────────
   */
  async getAnyProfile(): Promise<UserProfile | null> {
    const db = await this.db()
    const shown = await findShownProfile(db.transaction(['profiles', 'dayRecords']))
    return shown?.profile ?? null
  }

  async saveProfile(profile: UserProfile): Promise<UserProfile> {
    const db = await this.db()
    const next = { ...profile, updatedAt: nowIso() }
    await db.put('profiles', next)
    return next
  }

  async setupNewUser(setup: InitialSetup): Promise<UserProfile> {
    const db = await this.db()
    const timestamp = nowIso()
    const userId = createId()

    const profile: UserProfile = {
      id: userId,
      displayName: setup.displayName,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await db.put('profiles', profile)

    await db.put('appSettings', {
      id: createId(),
      userId,
      periodTrackingEnabled: setup.periodTrackingEnabled,
      onboardingCompleted: true,
      updatedAt: timestamp,
    })

    await db.put('notificationSettings', {
      id: createId(),
      userId,
      ...DEFAULT_NOTIFICATION_SETTINGS,
    })

    // 最初は「ウォーキング / トランポリン / ダンベルトレーニング・各30分」から始める。
    // 本人はあとから自由に追加・変更・削除できる。
    await writeAtomically(db, ['activitySettings'], (tx) => readActivities(tx, userId))

    if (setup.goal) {
      await db.put('goalEvents', {
        id: createId(),
        userId,
        title: setup.goal.title,
        date: setup.goal.date,
        type: setup.goal.type,
        memo: '',
        isPrimary: true,
        createdAt: timestamp,
        updatedAt: timestamp,
      })
    }

    if (setup.createDefaultRewards) {
      for (const template of DEFAULT_REWARDS) {
        await db.put('rewards', {
          id: createId(),
          userId,
          title: template.title,
          requiredPoints: template.requiredPoints,
          description: template.description,
          redeemed: false,
          redeemedAt: null,
          createdAt: timestamp,
          updatedAt: timestamp,
        })
      }
    }

    return profile
  }

  /* ================= 日々の記録 ================= */

  async getDayRecord(userId: string, date: BusinessDate): Promise<DayRecord | null> {
    const db = await this.db()
    const found = await db.getFromIndex('dayRecords', 'byUserDate', [userId, date])
    return found && hasUsableDate(found) ? normalizeDayRecord(found) : null
  }

  async listDayRecords(userId: string, range?: DateRange): Promise<DayRecord[]> {
    const db = await this.db()
    const all = await db.getAllFromIndex('dayRecords', 'byUser', userId)
    return all
      .filter(hasUsableDate)
      .map(normalizeDayRecord)
      .filter((record) => inRange(record.date, range))
      .sort(byDateAsc)
  }

  async saveDayRecord(
    userId: string,
    input: DayRecordPatch,
    options: SaveDayRecordOptions = {},
  ): Promise<SaveDayRecordResult> {
    const db = await this.db()
    const outcome = await runReconcile(db, userId, input, options)
    const record = outcome.savedRecord ?? outcome.removedRecord

    if (!record) {
      throw new Error('記録を保存できませんでした')
    }

    return {
      record,
      todayPoints: getPointsForDate(outcome.allTransactions, input.date),
      totalPoints: outcome.totalPoints,
      earnedTransactions: outcome.earnedTransactions,
      newBadges: outcome.newBadges,
    }
  }

  async deleteDayRecord(userId: string, date: BusinessDate): Promise<void> {
    const db = await this.db()
    const existing = await db.getFromIndex('dayRecords', 'byUserDate', [userId, date])
    if (existing) {
      await db.delete('dayRecords', existing.id)
    }
    await runReconcile(db, userId)
  }

  /* ================= 本人が決める運動 ================= */

  /**
   * 運動の一覧（消したものも含む）。
   *
   * まだ 1 件も無い利用者には、その場で最初の 3 種目を作る。
   * 何度呼んでも増えない（1 回目で作られたものが返るだけ）。
   */
  async listActivities(userId: string): Promise<ActivitySetting[]> {
    const db = await this.db()
    const rows = await db.getAllFromIndex('activitySettings', 'byUser', userId)
    if (rows.length > 0) return toActivities(rows).sort(compareActivities)

    return writeForProfile(db, userId, ['activitySettings'], (tx) =>
      readActivities(tx, userId),
    )
  }

  /* 運動の設定の変更は、**読む → 書く → 今日のポイントの付け直し** までを
     1 つのまとまりで行う（2026-12-16）。
     分けて行うと、あいだに別のタブの変更が入ったときに、読んだときの古い内容で
     上書きして消してしまう（消した運動が戻る・変えた目標時間が元に戻る）。 */

  async addActivity(
    userId: string,
    input: { name: string; targetMinutes: number; emoji?: string },
  ): Promise<ActivitySetting> {
    const db = await this.db()
    return writeAtomically(db, RECONCILE_STORES, async (tx) => {
      const existing = await readActivities(tx, userId)

      const active = existing.filter((activity) => !activity.archived)
      if (active.length >= MAX_ACTIVE_ACTIVITIES) {
        throw new Error('ACTIVITY_LIMIT')
      }

      const timestamp = nowIso()
      const activity: ActivitySetting = {
        id: createId(),
        userId,
        name: input.name.trim().slice(0, MAX_ACTIVITY_NAME_LENGTH),
        emoji: input.emoji && input.emoji.length > 0 ? input.emoji : '🏃',
        targetMinutes: sanitizeTargetMinutes(input.targetMinutes),
        order: nextActivityOrder(existing),
        archived: false,
        createdAt: timestamp,
        updatedAt: timestamp,
      }

      await tx.objectStore('activitySettings').put(activity)
      // 目標が今日から効くように、今日の分の控えを更新してポイントを取り直す
      await syncTodayTargets(tx, userId)
      return activity
    })
  }

  async updateActivity(
    activityId: string,
    patch: { name?: string; targetMinutes?: number; emoji?: string },
    ownerId?: string,
  ): Promise<ActivitySetting> {
    const db = await this.db()
    return writeAtomically(db, RECONCILE_STORES, async (tx) => {
      const current = await findActivityRow(tx, activityId, ownerId)
      if (!current) throw new Error('ACTIVITY_NOT_FOUND')

      const next: ActivitySetting = normalizeActivitySetting({
        ...current,
        name: patch.name === undefined ? current.name : patch.name.trim(),
        targetMinutes:
          patch.targetMinutes === undefined ? current.targetMinutes : patch.targetMinutes,
        emoji: patch.emoji === undefined ? current.emoji : patch.emoji,
        updatedAt: nowIso(),
      })

      await tx.objectStore('activitySettings').put(next)
      await syncTodayTargets(tx, next.userId)
      return { ...next, id: activityId }
    })
  }

  /**
   * 「消す」。archived にするだけで、記録もポイントも一切消さない。
   *
   * ポイント計算には消した運動も含め続けるため、
   * 消した瞬間に累計ポイントが減ることはない。
   */
  async archiveActivity(activityId: string, ownerId?: string): Promise<void> {
    await this.setArchived(activityId, true, ownerId)
  }

  async restoreActivity(activityId: string, ownerId?: string): Promise<void> {
    await this.setArchived(activityId, false, ownerId)
  }

  private async setArchived(
    activityId: string,
    archived: boolean,
    ownerId?: string,
  ): Promise<void> {
    const db = await this.db()
    await writeAtomically(db, RECONCILE_STORES, async (tx) => {
      const current = await findActivityRow(tx, activityId, ownerId)
      if (!current) return
      if (current.archived === archived) return

      await tx
        .objectStore('activitySettings')
        .put({ ...current, archived, updatedAt: nowIso() })
      await syncTodayTargets(tx, current.userId)
    })
  }

  /* ================= ポイント ================= */

  async listPointTransactions(
    userId: string,
    range?: DateRange,
  ): Promise<PointTransaction[]> {
    const db = await this.db()
    const all = await db.getAllFromIndex('pointTransactions', 'byUser', userId)
    return all
      .filter((row) => inRange(row.targetDate, range))
      .sort((a, b) => (a.targetDate < b.targetDate ? -1 : a.targetDate > b.targetDate ? 1 : 0))
  }

  async getTotalPoints(userId: string): Promise<number> {
    const db = await this.db()
    const all = await db.getAllFromIndex('pointTransactions', 'byUser', userId)
    return sumPoints(all)
  }

  async refreshPoints(
    userId: string,
  ): Promise<{ totalPoints: number; newBadges: BadgeId[] }> {
    const db = await this.db()
    const outcome = await runReconcile(db, userId)
    return { totalPoints: outcome.totalPoints, newBadges: outcome.newBadges }
  }

  /* ================= 目標日 ================= */

  async listGoalEvents(userId: string): Promise<GoalEvent[]> {
    const db = await this.db()
    const all = await db.getAllFromIndex('goalEvents', 'byUser', userId)
    // 日付が壊れた目標は外す。カウントダウンの計算が例外になり、
    // **目標 1 件のせいでアプリ全体が開かなくなる**ため。
    // 消しはしない（DB には残す）。
    return all.filter((goal) => isValidBusinessDate(goal.date)).sort(byDateAsc)
  }

  async saveGoalEvent(
    goal: GoalEvent,
    changed?: readonly (keyof GoalEvent)[],
  ): Promise<GoalEvent> {
    const db = await this.db()
    return writeForProfile(db, goal.userId, ['goalEvents'], async (tx) => {
      const store = tx.objectStore('goalEvents')
      const next = changed
        ? mergeChanged(await store.get(goal.id), goal, changed)
        : { ...goal, updatedAt: nowIso() }
      if (!next) return goal

      // メイン目標は 1 件だけ。新しく設定したら他を降ろす。
      if (next.isPrimary) {
        const others = await store.index('byUser').getAll(next.userId)
        for (const other of others) {
          if (other.id !== next.id && other.isPrimary) {
            await store.put({ ...other, isPrimary: false, updatedAt: nowIso() })
          }
        }
      }

      await store.put(next)
      return next
    })
  }

  async deleteGoalEvent(id: string): Promise<void> {
    const db = await this.db()
    await db.delete('goalEvents', id)
  }

  /* ================= ご褒美 ================= */

  async listRewards(userId: string): Promise<Reward[]> {
    const db = await this.db()
    const all = await db.getAllFromIndex('rewards', 'byUser', userId)
    // 必要ポイントが壊れていると「NaNpt」「あと NaNpt」と画面に出てしまう。
    // 技術的な文字列を見せない（CLAUDE.md §10）ため、ここで整える。
    return all.map(normalizeReward).sort((a, b) => a.requiredPoints - b.requiredPoints)
  }

  async saveReward(reward: Reward, changed?: readonly (keyof Reward)[]): Promise<Reward> {
    const db = await this.db()
    return writeForProfile(db, reward.userId, ['rewards'], async (tx) => {
      const store = tx.objectStore('rewards')
      const next = changed
        ? mergeChanged(await store.get(reward.id), reward, changed)
        : { ...reward, updatedAt: nowIso() }
      if (!next) return reward

      await store.put(next)
      return next
    })
  }

  async deleteReward(id: string): Promise<void> {
    const db = await this.db()
    await db.delete('rewards', id)
  }

  /* ================= 生理記録 ================= */

  /* ==========================================================================
     作業時間（v4 で追加）

     ⚠️ ここは **`workLogs` store しか触らない**。
     記録・ポイント・バッジ・ごほうびのどれも読み書きしない。
     作業時間を入れてもポイントが動かないのは、そもそも
     計算に入る場所へ書いていないから。
     ========================================================================== */

  async listWorkLogs(userId: string, range?: DateRange): Promise<WorkLog[]> {
    const db = await this.db()
    const all = await db.getAllFromIndex('workLogs', 'byUser', userId)
    return all
      .map(normalizeWorkLog)
      .filter((log) => isValidBusinessDate(log.date) && inRange(log.date, range))
      .sort(byDateAsc)
  }

  async getWorkLog(userId: string, date: BusinessDate): Promise<WorkLog | null> {
    const db = await this.db()
    const found = await db.getFromIndex('workLogs', 'byUserDate', [userId, date])
    return found ? normalizeWorkLog(found) : null
  }

  /**
   * その日の作業時間を保存する。
   *
   * - 同じ日に何度呼んでも **1 件のまま**（既存の行を上書きする）
   * - **0 分は「記録なし」** として扱い、行ごと消す
   *   （カレンダーに 0H を並べても意味が無いため）
   */
  async saveWorkMinutes(
    userId: string,
    date: BusinessDate,
    minutes: number,
  ): Promise<WorkLog | null> {
    const db = await this.db()
    const safe = normalizeWorkMinutes(minutes)

    return writeForProfile(db, userId, ['workLogs'], async (tx) => {
      const store = tx.objectStore('workLogs')
      const existing = await store.index('byUserDate').get([userId, date])

      if (!hasWorkTime(safe)) {
        // 0 分は記録なしと同じ。行が残っていれば消す。
        if (existing) await store.delete(existing.id)
        return null
      }

      const timestamp = nowIso()
      const next: WorkLog = existing
        ? { ...existing, minutes: safe, updatedAt: timestamp }
        : {
            id: createId(),
            userId,
            date,
            minutes: safe,
            createdAt: timestamp,
            updatedAt: timestamp,
          }

      await store.put(next)
      return next
    })
  }

  async deleteWorkLog(userId: string, date: BusinessDate): Promise<void> {
    const db = await this.db()
    const tx = db.transaction('workLogs', 'readwrite')
    const store = tx.objectStore('workLogs')
    const existing = await store.index('byUserDate').get([userId, date])
    if (existing) await store.delete(existing.id)
    await tx.done
  }

  /* ==========================================================================
     登山チャレンジ（v5 で追加）

     ⚠️ ここは **`climbChallenges` store しか書かない**。
     ポイント・記録・バッジ・ごほうびは **読みもしない**。
     登った高さは UI 側で、既存のポイント履歴から計算する。
     ========================================================================== */

  async getClimbChallenge(userId: string): Promise<ClimbChallenge | null> {
    const db = await this.db()
    const found = await db.get('climbChallenges', userId)
    if (!found) return null
    // 始めた日が壊れていたら、未開始として扱う（勝手な日付で登らせない）
    return isValidBusinessDate(found.startedDate) ? found : null
  }

  /**
   * チャレンジを始める。
   *
   * **すでに始めていれば、そのまま返す。** やり直さない。
   * ここで始めた日を書き換えると、これまで登った高さが変わってしまう。
   */
  async startClimbChallenge(
    userId: string,
    startedDate: BusinessDate,
  ): Promise<ClimbChallenge> {
    const db = await this.db()
    return writeForProfile(db, userId, ['climbChallenges'], async (tx) => {
      const store = tx.objectStore('climbChallenges')
      const existing = await store.get(userId)
      if (existing && isValidBusinessDate(existing.startedDate)) return existing

      const timestamp = nowIso()
      const next: ClimbChallenge = {
        userId,
        startedDate,
        startedAt: timestamp,
        updatedAt: timestamp,
      }
      await store.put(next)
      return next
    })
  }

  /* ==========================================================================
     登山のアバター（v6 で追加）

     ⚠️ ここは **`climbAvatars` store しか読み書きしない**。
     登山の開始日・ポイント・記録・バッジ・ごほうびは **読みもしない**。
     アバターを何度変えても、登った高さは 1m も動かない。
     ========================================================================== */

  async getClimbAvatar(userId: string): Promise<ClimbAvatarSetting | null> {
    const db = await this.db()
    const found = await db.get('climbAvatars', userId)
    if (!found) return null
    // 知らないアバター（こわれた値など）は、選んでいないのと同じに扱う。書き戻さない。
    return isAvatarId(found.avatarId) ? found : null
  }

  async saveClimbAvatar(userId: string, avatarId: AvatarId): Promise<ClimbAvatarSetting> {
    if (!isAvatarId(avatarId)) {
      throw new Error('unknown avatar')
    }
    const db = await this.db()
    const next: ClimbAvatarSetting = { userId, avatarId, updatedAt: nowIso() }
    await writeForProfile(db, userId, ['climbAvatars'], (tx) =>
      tx.objectStore('climbAvatars').put(next),
    )
    return next
  }

  /* ==========================================================================
     2 人分のカレンダー（v7 で追加）

     ⚠️ ここは **`personNames` / `personRecords` store しか読み書きしない**。
     1 人目の記録（`dayRecords`）・ポイント・バッジ・ごほうび・登山は **読みもしない**。
     2 人目に何を入れても、1 人目の数字は 1 つも動かない。

     ⚠️ **知らない持ち主（`personId`）では保存しない。**
     既定の持ち主へ勝手に倒すと、2 人目の記録が 1 人目に混ざる事故になる。
     ========================================================================== */

  /** 保存庫から読んだ 1 日ぶんを、画面に出せる形にする（こわれた欄は 0 にする） */
  private normalizePersonRecord(row: PersonDayRecord): PersonDayRecord {
    return { ...row, ...normalizePersonDayValues(row) }
  }

  async listPersonNames(): Promise<PersonName[]> {
    const db = await this.db()
    const saved = await db.getAll('personNames')
    const byId = new Map(
      saved.filter((row) => isPersonId(row.personId)).map((row) => [row.personId, row]),
    )
    // 保存していない人は既定の名前で返すだけ。**行は作らない。**
    return PERSON_IDS.map((personId) => {
      const found = byId.get(personId)
      return {
        personId,
        displayName: normalizePersonName(found?.displayName, personId),
        updatedAt: found?.updatedAt ?? '',
      }
    })
  }

  async savePersonName(personId: PersonId, displayName: string): Promise<PersonName> {
    if (!isPersonId(personId)) {
      throw new Error('unknown person')
    }
    const checked = checkPersonName(displayName)
    if (!checked.ok) {
      throw new Error('invalid person name')
    }
    const db = await this.db()
    const next: PersonName = {
      personId,
      displayName: checked.value,
      updatedAt: nowIso(),
    }
    // 書くのはこの 1 行だけ。記録には触れない。
    await db.put('personNames', next)
    return next
  }

  async listPersonRecords(personId: PersonId): Promise<PersonDayRecord[]> {
    if (!isPersonId(personId)) {
      throw new Error('unknown person')
    }
    const db = await this.db()
    const rows = await db.getAllFromIndex('personRecords', 'byPerson', personId)
    return rows
      .filter((row) => isValidBusinessDate(row.date))
      .map((row) => this.normalizePersonRecord(row))
      .sort((a, b) => (a.date < b.date ? -1 : 1))
  }

  async getPersonRecord(
    personId: PersonId,
    date: BusinessDate,
  ): Promise<PersonDayRecord | null> {
    if (!isPersonId(personId)) {
      throw new Error('unknown person')
    }
    const db = await this.db()
    const found = await db.getFromIndex('personRecords', 'byPersonDate', [personId, date])
    return found ? this.normalizePersonRecord(found) : null
  }

  async savePersonRecord(
    personId: PersonId,
    date: BusinessDate,
    patch: Partial<PersonDayValues>,
  ): Promise<PersonDayRecord | null> {
    if (!isPersonId(personId)) {
      throw new Error('unknown person')
    }
    /* 1 人目の記録はこれまでどおり `dayRecords` にある。
       こちらへ写すと同じ記録を二重に持つことになるので、受け付けない。 */
    if (personId === FIRST_PERSON_ID) {
      throw new Error('first person records are kept in dayRecords')
    }
    if (!isValidBusinessDate(date)) {
      throw new Error('invalid date')
    }

    const db = await this.db()
    // 読んでから書くまでのあいだに別のタブの保存が入らないよう、1 つのまとまりで行う
    return writeAtomically(db, ['personRecords'], async (tx) => {
      const store = tx.objectStore('personRecords')
      const existing = await store.index('byPersonDate').get([personId, date])

      /* ⚠️ いまの値に **渡された欄だけ** を重ねる。
         「腕立てだけ直したら、腹筋と作業時間が消えた」を仕組みとして防ぐ。 */
      const base = existing
        ? personDayValues(this.normalizePersonRecord(existing))
        : personDayValues(null)
      const values = mergePersonDayValues(base, patch)

      // 4 項目とも 0 になったときは「記録なし」として消す（空の行を残さない）
      if (isPersonDayEmpty(values)) {
        if (existing) await store.delete(existing.id)
        return null
      }

      /* 行は **4 項目だけ** で組み立て直す（`existing` をそのまま広げない）。
         こわれた行や、古い形の行に付いていた余計な欄を、
         ここから先へ持ち越さないため。id と作った日時は引き継ぐ。 */
      const timestamp = nowIso()
      const next: PersonDayRecord = {
        id: existing?.id ?? createId(),
        personId,
        date,
        ...values,
        createdAt: existing?.createdAt ?? timestamp,
        updatedAt: timestamp,
      }
      await store.put(next)
      return next
    })
  }

  async deletePersonRecord(personId: PersonId, date: BusinessDate): Promise<void> {
    if (!isPersonId(personId)) {
      throw new Error('unknown person')
    }
    if (personId === FIRST_PERSON_ID) {
      throw new Error('first person records are kept in dayRecords')
    }
    const db = await this.db()
    const existing = await db.getFromIndex('personRecords', 'byPersonDate', [
      personId,
      date,
    ])
    if (existing) await db.delete('personRecords', existing.id)
  }

  async listPeriodRecords(userId: string): Promise<PeriodRecord[]> {
    const db = await this.db()
    const all = await db.getAllFromIndex('periodRecords', 'byUser', userId)
    return all.sort((a, b) => (a.startDate < b.startDate ? -1 : 1))
  }

  async savePeriodRecord(record: PeriodRecord): Promise<PeriodRecord> {
    const db = await this.db()
    const next = { ...record, updatedAt: nowIso() }
    await writeForProfile(db, record.userId, ['periodRecords'], (tx) =>
      tx.objectStore('periodRecords').put(next),
    )
    return next
  }

  async deletePeriodRecord(id: string): Promise<void> {
    const db = await this.db()
    await db.delete('periodRecords', id)
  }

  /* ================= バッジ ================= */

  async listUserBadges(userId: string): Promise<UserBadge[]> {
    const db = await this.db()
    const all = await db.getAllFromIndex('userBadges', 'byUser', userId)
    /* 獲得した日は演出と一覧で日付として整形している。
       形が違うと例外になり、**ごほうび画面が開かなくなる**。
       獲得したこと自体は消さず、日付だけ空にする
       （「いつ取ったか分からないバッジ」として扱う）。 */
    return all
      .map((badge) =>
        isValidBusinessDate(badge.earnedDate) ? badge : { ...badge, earnedDate: '' },
      )
      .sort((a, b) => (a.earnedAt < b.earnedAt ? -1 : 1))
  }

  /* ================= 各種設定 ================= */

  async getAppSettings(userId: string): Promise<AppSettings | null> {
    const db = await this.db()
    return (await db.get('appSettings', userId)) ?? null
  }

  async saveAppSettings(settings: AppSettings): Promise<AppSettings> {
    const db = await this.db()
    const next = { ...settings, updatedAt: nowIso() }
    await writeForProfile(db, settings.userId, ['appSettings'], (tx) =>
      tx.objectStore('appSettings').put(next),
    )
    return next
  }

  async getNotificationSettings(userId: string): Promise<NotificationSettings | null> {
    const db = await this.db()
    return (await db.get('notificationSettings', userId)) ?? null
  }

  async saveNotificationSettings(
    settings: NotificationSettings,
  ): Promise<NotificationSettings> {
    const db = await this.db()
    await writeForProfile(db, settings.userId, ['notificationSettings'], (tx) =>
      tx.objectStore('notificationSettings').put(settings),
    )
    return settings
  }

  /* ================= バックアップ ================= */

  /**
   * いまの記録をまるごと控えにする。
   *
   * その人がもう端末にいなければ `ProfileGoneError`（2026-12-17）。
   * 持ち主の無い控えは、読み込んでも画面に戻せないため、作らない。
   * 持ち主は **最後に** 読む。書き出しの途中で別のタブが全部消したときも、ここで気づける。
   */
  async exportAll(userId: string): Promise<BackupData> {
    const db = await this.db()

    const stored: Omit<BackupData, 'version' | 'exportedAt' | 'profile'> = {
      dayRecords: (await db.getAllFromIndex('dayRecords', 'byUser', userId)).map(
        normalizeDayRecord,
      ),
      pointTransactions: await db.getAllFromIndex('pointTransactions', 'byUser', userId),
      periodRecords: await db.getAllFromIndex('periodRecords', 'byUser', userId),
      goalEvents: await db.getAllFromIndex('goalEvents', 'byUser', userId),
      rewards: await db.getAllFromIndex('rewards', 'byUser', userId),
      userBadges: await db.getAllFromIndex('userBadges', 'byUser', userId),
      notificationSettings: (await db.get('notificationSettings', userId)) ?? null,
      appSettings: (await db.get('appSettings', userId)) ?? null,
      // 消した運動も書き出す。控えから戻したときに履歴の意味が失われないため。
      activitySettings: await this.listActivities(userId),
      // v4 で追加。作業時間。
      workLogs: await this.listWorkLogs(userId),
      // v5 で追加。登山チャレンジ（いつ始めたか）。
      climbChallenge: await this.getClimbChallenge(userId),
      // v6 で追加。いっしょに登るアバター（選んでいなければ null）。
      climbAvatar: await this.getClimbAvatar(userId),
      /* v7 で追加。2 人分のカレンダー。
         名前は 2 人ぶん、記録は **2 人目のぶんだけ**（1 人目は上の dayRecords）。 */
      personNames: await this.listPersonNames(),
      personRecords: await this.listPersonRecords(SECOND_PERSON_ID),
    }

    const profile = await db.get('profiles', userId)
    if (!profile) throw new ProfileGoneError()
    return { version: BACKUP_VERSION, exportedAt: nowIso(), profile, ...stored }
  }

  /**
   * バックアップの取り込み。
   *
   * 古い形式（v1・家族共有あり・ダンベルなし）のファイルも読める。
   * 知らない項目は無視し、足りない項目は安全な初期値で補う。
   *
   * **すべて入るか、1 件も変わらないかのどちらか**（2026-12-16）。
   * 途中で失敗したときに一部だけ書き換わると、本人は「読み込めなかった」と思ったまま、
   * いまの記録が古い控えの内容に変わってしまうため。
   */
  async importAll(data: BackupData): Promise<ImportResult> {
    const db = await this.db()
    try {
      await writeAtomically(db, Array.from(db.objectStoreNames), (tx) =>
        this.importInTx(tx, data),
      )
      return { applied: true }
    } catch (error) {
      if (error instanceof OtherProfileBackup) {
        return { applied: false, reason: 'otherProfile' }
      }
      throw error
    }
  }

  /** 取り込みの中身。まとまりの外へ書かないよう、渡された `tx` だけを使う。 */
  private async importInTx(tx: WriteTx, data: BackupData): Promise<void> {
    const userId = data.profile?.id ?? null
    const shownBefore = await findShownProfile(tx)

    if (data.profile) {
      // v1 のプロフィールには role / familyGroupId が入っている。ここで落とす。
      await tx.objectStore('profiles').put({
        id: data.profile.id,
        displayName: data.profile.displayName,
        createdAt: data.profile.createdAt,
        updatedAt: data.profile.updatedAt,
      })
    }
    if (data.appSettings) {
      await tx.objectStore('appSettings').put({
        id: data.appSettings.id,
        userId: data.appSettings.userId,
        periodTrackingEnabled: data.appSettings.periodTrackingEnabled === true,
        onboardingCompleted: data.appSettings.onboardingCompleted === true,
        updatedAt: data.appSettings.updatedAt,
      })
    }
    if (data.notificationSettings) {
      await tx.objectStore('notificationSettings').put({
        ...DEFAULT_NOTIFICATION_SETTINGS,
        ...data.notificationSettings,
      })
    }

    /* ---- 運動の記録 ----
       `dayRecords` は `(userId, date)` に一意制約がある。
       同じ日を **別の id** で入れようとすると ConstraintError になり、
       **控えの取り込み全体が失敗する**。

       起こりかたはバッジと同じ。
       新しい端末で先に今日を記録してから控えを読み込むと、
       その 1 日が重なるだけで引っ越しが止まる。
       記録は中核のデータなので、こちらのほうが痛い。

       もともと `put` で上書きするつもりの実装なので、
       **既存の行の id を使って**上書きする。控えの中身が勝つ（＝復元）。

       その日の行が無いときは控えの id で入れるが、**その id をほかの行がもう使っていたら、
       新しい id にする**（2026-12-17）。
       そのまま `put` すると、別に始めた人の記録が、持ち主ごと置き換わって消えるため
       （審査用デモの記録の id は日付だけで決まるので、始め直した人とは全部重なる）。 */
    const existingRecords = await tx.objectStore('dayRecords').getAll()
    const recordByKey = new Map(
      existingRecords.map((row) => [`${row.userId}:${row.date}`, row]),
    )
    const usedRecordIds = new Set(existingRecords.map((row) => row.id))
    const seenRecordKeys = new Set<string>()

    for (const record of data.dayRecords ?? []) {
      const normalized = normalizeDayRecord(record)
      const key = `${normalized.userId}:${normalized.date}`
      // 控えの中で同じ日が重なっている分は、最初の 1 つだけ使う
      if (seenRecordKeys.has(key)) continue
      seenRecordKeys.add(key)

      const id =
        recordByKey.get(key)?.id ??
        (usedRecordIds.has(normalized.id) ? createId() : normalized.id)
      usedRecordIds.add(id)
      await tx.objectStore('dayRecords').put({ ...normalized, id })
    }
    for (const goal of data.goalEvents ?? []) {
      await tx.objectStore('goalEvents').put(goal)
    }
    for (const period of data.periodRecords ?? []) {
      await tx.objectStore('periodRecords').put(period)
    }
    /* ---- バッジ ----
       `userBadges` は `(userId, badgeId)` に一意制約がある。
       同じバッジを別の id で入れようとすると ConstraintError になり、
       **控えの取り込み全体が失敗する**。

       これは絵空事ではない。いちばん起こりそうなのは次の順番。

         1. 新しい端末で少し触って記録してしまう → バッジが付く
         2. そのあとで引っ越し元の控えを読み込む
         3. 同じバッジが別の id で入ってきて、取り込みが止まる

       手順書は「記録を入力する前に読み込む」と書いてあるが、
       順番を間違えただけで引っ越しができなくなるのは危うい。

       そこで、すでに持っているバッジは **既存の id のまま書き換える**。
       獲得日は **早いほう**を残す（引っ越し元で先に取っているのが本当の獲得日）。 */
    const existingBadges = await tx.objectStore('userBadges').getAll()
    const badgeByKey = new Map(
      existingBadges.map((row) => [`${row.userId}:${row.badgeId}`, row]),
    )
    const seenBadgeKeys = new Set<string>()

    for (const badge of data.userBadges ?? []) {
      // 廃止したバッジ（familyChallenge など）は取り込まない
      if (!isKnownBadgeId(badge.badgeId)) continue

      const key = `${badge.userId}:${badge.badgeId}`
      // 控えの中で重なっている分は、最初の 1 つだけ使う
      if (seenBadgeKeys.has(key)) continue
      seenBadgeKeys.add(key)

      const existing = badgeByKey.get(key)
      if (!existing) {
        await tx.objectStore('userBadges').put(badge)
        continue
      }

      const earlier =
        typeof badge.earnedDate === 'string' && badge.earnedDate < existing.earnedDate
          ? badge
          : existing
      // id は **既存のもの**を使う。新しい id で入れると一意制約に触れる。
      await tx.objectStore('userBadges').put({ ...earlier, id: existing.id })
    }

    for (const reward of data.rewards ?? []) {
      const legacy = reward as Reward & { createdBy?: string }
      const owner = reward.userId ?? legacy.createdBy ?? userId
      if (!owner) continue
      await tx.objectStore('rewards').put({
        id: reward.id,
        userId: owner,
        title: reward.title,
        requiredPoints: reward.requiredPoints,
        description: reward.description ?? '',
        redeemed: reward.redeemed === true,
        redeemedAt: reward.redeemedAt ?? null,
        createdAt: reward.createdAt,
        updatedAt: reward.updatedAt,
      })
    }

    /* ---- 運動の設定 ----
       v3 より前の控えには入っていない。その場合は最初の 3 種目を作る。
       控えの中の記録は当時「3 種目・30分」で判定されていたので、
       目標の控えが無い記録には 30分 を補い、当時の判定をそのまま保つ。

       控えの人とは別の人の設定は、上書きせずに取り分けて残す（`putImportedActivity`）。 */
    if (userId) {
      const fromBackup = toActivities(
        (data.activitySettings ?? [])
          .filter((activity) => typeof activity?.id === 'string' && activity.id.length > 0)
          .map((activity) => ({ ...activity, userId: activity.userId ?? userId })),
      )

      if (fromBackup.length > 0) {
        for (const activity of fromBackup) await putImportedActivity(tx, activity)
      } else {
        const existingCount = await tx
          .objectStore('activitySettings')
          .index('byUser')
          .count(userId)
        if (existingCount === 0) {
          for (const activity of buildDefaultActivities(userId, nowIso())) {
            await putImportedActivity(tx, activity)
          }
        }
        await this.backfillLegacyTargets(tx, userId)
      }
    }

    /* ---- 作業時間（v4 で追加）----
       古い控えには入っていない。その場合は **何もしない**（空のまま）。
       既存の記録を作業時間つきに作り変えるようなことは絶対にしない。

       `(userId, date)` が一意なので、記録やバッジと同じく
       **既存の行の id を使って**上書きする。
       別の id で入れると一意制約に触れて取り込みが丸ごと止まる。 */
    const existingWorkLogs = await tx.objectStore('workLogs').getAll()
    const workLogByKey = new Map(
      existingWorkLogs.map((row) => [`${row.userId}:${row.date}`, row]),
    )
    const seenWorkKeys = new Set<string>()

    for (const log of data.workLogs ?? []) {
      if (!log || typeof log.date !== 'string' || !isValidBusinessDate(log.date)) continue
      const owner = log.userId ?? userId
      if (!owner) continue

      const key = `${owner}:${log.date}`
      // 控えの中で同じ日が重なっている分は、最初の 1 つだけ使う
      if (seenWorkKeys.has(key)) continue
      seenWorkKeys.add(key)

      const minutes = normalizeWorkMinutes(log.minutes)
      const existing = workLogByKey.get(key)

      // 0 分は「記録なし」。行を作らない（すでにあれば消す）
      if (!hasWorkTime(minutes)) {
        if (existing) await tx.objectStore('workLogs').delete(existing.id)
        continue
      }

      await tx.objectStore('workLogs').put({
        ...log,
        id: existing ? existing.id : (log.id ?? createId()),
        userId: owner,
        minutes,
      })
    }

    /* ---- 登山チャレンジ（v5 で追加）----
       古い控えには入っていない。その場合は **何もしない**（未開始のまま）。
       始めた日が壊れていたら取り込まない（でたらめな日から登らせない）。

       ⚠️ ここでも既存のポイントには触れない。
       登った高さは保存していないので、戻すのは「いつ始めたか」だけ。 */
    const climb = data.climbChallenge
    if (climb && isValidBusinessDate(climb.startedDate)) {
      const owner = climb.userId ?? userId
      if (owner) {
        await tx.objectStore('climbChallenges').put({ ...climb, userId: owner })
      }
    }

    /* ---- アバター（v6 で追加）----
       古い控えには入っていない。その場合は **何もしない**（既定のアバターで表示するだけ）。
       知らないアバターの値なら取り込まない（控え全体は断らない）。 */
    const avatar = data.climbAvatar
    if (avatar && isAvatarId(avatar.avatarId)) {
      const owner = avatar.userId ?? userId
      if (owner) {
        await tx.objectStore('climbAvatars').put({
          userId: owner,
          avatarId: avatar.avatarId,
          updatedAt: typeof avatar.updatedAt === 'string' ? avatar.updatedAt : nowIso(),
        })
      }
    }

    /* ---- 2 人分のカレンダー（v7 で追加）----
       古い控えには入っていない。その場合は
       **名前は既定（母 / 息子）・2 人目の記録は空** のままにする。
       こわれた行は **その 1 件だけ** 落とし、控え全体は断らない。

       ⚠️ ここでも 1 人目の記録（`dayRecords`）には触れない。 */
    for (const name of data.personNames ?? []) {
      if (!name || !isPersonId(name.personId)) continue
      await tx.objectStore('personNames').put({
        personId: name.personId,
        displayName: normalizePersonName(name.displayName, name.personId),
        updatedAt: typeof name.updatedAt === 'string' ? name.updatedAt : nowIso(),
      })
    }

    /* 2 人目の記録。`(personId, date)` に一意制約があるので、
       すでに同じ日がある場合は **その行の id を使って** 上書きする
       （記録と同じ考え方。重なりで取り込み全体が止まらないように）。 */
    const existingPersonRecords = await tx.objectStore('personRecords').getAll()
    const personByKey = new Map(
      existingPersonRecords.map((row) => [`${row.personId}:${row.date}`, row]),
    )
    const existingPersonIds = new Set(existingPersonRecords.map((row) => row.id))
    const seenPersonKeys = new Set<string>()

    for (const row of data.personRecords ?? []) {
      if (!row || !isPersonId(row.personId)) continue
      // 1 人目のぶんはこちらへ入れない（`dayRecords` が正本）
      if (row.personId === FIRST_PERSON_ID) continue
      if (!isValidBusinessDate(row.date)) continue

      const values = normalizePersonDayValues(row)
      // 4 項目とも 0 の行は「記録なし」なので入れない
      if (isPersonDayEmpty(values)) continue

      const key = `${row.personId}:${row.date}`
      if (seenPersonKeys.has(key)) continue
      seenPersonKeys.add(key)

      const existing = personByKey.get(key)
      const timestamp = nowIso()
      // 控えの id が別の日の行とぶつかるときは、新しい id を作る
      const id =
        existing?.id ??
        (typeof row.id === 'string' && row.id && !existingPersonIds.has(row.id)
          ? row.id
          : createId())

      await tx.objectStore('personRecords').put({
        id,
        personId: row.personId,
        date: row.date,
        ...values,
        createdAt: typeof row.createdAt === 'string' ? row.createdAt : timestamp,
        updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : timestamp,
      })
    }

    // ポイントは取り込まず、記録から作り直す。
    // バックアップ内の transaction が古くても二重付与にならない。
    if (!userId) return
    const points = tx.objectStore('pointTransactions')
    for (const row of await points.index('byUser').getAll(userId)) {
      await points.delete(row.id)
    }
    await reconcileInTx(tx, userId)

    /* ---- 読み込んだ記録が、画面に出るか ----
       別に始めた記録の控えを読み込むと、端末に 2 人ぶんの記録が残り、
       画面には日数の多いほうが出る（`findShownProfile`）。 */
    const shownAfter = await findShownProfile(tx)
    if (shownAfter?.profile.id === userId) return

    /* いまの記録が出続けるなら、**何も変えずにやめる**。
       そのまま入れると、2 人目のカレンダーのように端末に 1 つしかないものだけが
       控えの内容に変わり、「もどしました」と伝えても画面の記録は変わらない。
       控えのファイルは手元に残るので、失われるものは無い。 */
    if (
      shownBefore &&
      shownBefore.profile.id !== userId &&
      shownBefore.recordCount > 0
    ) {
      throw new OtherProfileBackup()
    }

    /* まだ 1 日も記録していない端末や、もともと表示していた人の控えなら、
       同じ日数の人がほかにいても、読み込んだ人を表示する。 */
    const loaded = await tx.objectStore('profiles').get(userId)
    if (loaded) await tx.objectStore('profiles').put({ ...loaded, updatedAt: nowIso() })
  }

  /**
   * 古い控え（v1 / v2）から戻した記録に、当時の目標 30分 を書き込む。
   *
   * これをしないと、いまの設定（例: 20分）で過去を判定してしまい、
   * 「昔の記録が急に達成になった」という食い違いが起きる。
   */
  private async backfillLegacyTargets(tx: WriteTx, userId: string): Promise<void> {
    const dayStore = tx.objectStore('dayRecords')
    const records = await dayStore.index('byUser').getAll(userId)

    for (const record of records) {
      const targets = normalizeActivityTargets(record.activityTargets)
      let changed = false
      for (const id of BUILT_IN_ACTIVITY_IDS) {
        if (targets[id] === undefined) {
          targets[id] = 30
          changed = true
        }
      }
      if (changed) {
        await dayStore.put({ ...normalizeDayRecord(record), activityTargets: targets })
      }
    }
  }

  /**
   * すべて消す（設定の「すべての記録を消す」）。
   *
   * ⚠️ **消す store を書き並べないこと。**
   * 2026-09-10 まで 10 個を手で並べており、あとから足した
   * `workLogs`（v4・作業時間）と `climbChallenges`（v5・登山の開始日）が
   * **消し残っていた**。
   * 母は「すべての記録が消えます。元にはもどせません。」という確認を読んで
   * 押している。消え残るのは、その約束を破ることになる。
   *
   * いまは **データベースが持っている store をそのまま全部** 消す。
   * これなら store を足しても書き足し忘れが起きない。
   * （このアプリの store はすべて本人のデータなので、残す例外は無い）
   *
   * **1 つのまとまりで消す**（2026-12-17）。
   * 1 つずつ消すと、記録を消してから持ち主を消すまでのあいだに別のタブの保存が入り、
   * 「持ち主はまだいる」と確かめたうえで書かれた記録だけが、持ち主なしで残ってしまう。
   */
  async clearAll(): Promise<void> {
    const db = await this.db()
    const stores = Array.from(db.objectStoreNames)
    await writeAtomically(db, stores, async (tx) => {
      for (const store of stores) await tx.objectStore(store).clear()
    })
  }
}

/** アプリ全体で共有するリポジトリ */
export const localRepository = new LocalHealthRepository()
