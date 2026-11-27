/**
 * v4 → v5 の移行テスト。**登山チャレンジでいちばん重要なテスト。**
 *
 * ── 何を守るのか ────────────────────────────────
 * 母の端末には **すでに v4 のデータベースがある**。
 * 登山チャレンジを入れた版を開いた瞬間に、v5 への移行が走る。
 *
 * 今回の移行でやってよいのは
 *
 *   「登山チャレンジの入れ物（climbChallenges）を作ること」
 *
 * **だけ**。既存の store は 1 件も読まない・書かない・消さない。
 *
 * さらに今回は、登った高さを **保存しない**（ポイントから毎回計算する）。
 * そのため、登山を始めても・進んでも、
 * 既存のポイント・バッジ・ごほうびが動く経路が存在しない。
 * そのことも、実際に登らせてから確かめる。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切書かない。
 */

import { openDB, deleteDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDB, DB_NAME, DB_VERSION, getDB } from './db'
import { LocalHealthRepository } from './localRepository'
import { buildClimbProgress } from '@/domain/climb'

const USER_ID = 'v4-user-1'

/** 移行で守られるべき store（climbChallenges は今回できるので除く） */
const PROTECTED_STORES = [
  'profiles',
  'dayRecords',
  'pointTransactions',
  'periodRecords',
  'goalEvents',
  'rewards',
  'userBadges',
  'notificationSettings',
  'appSettings',
  'activitySettings',
  'workLogs',
] as const

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
})

afterEach(async () => {
  await closeDB()
})

/**
 * v4 の形のデータベースを、実際に作る。
 * `DB_VERSION` は今 5 なので、**バージョン 4 を明示して開く**。
 */
async function buildV4Database(): Promise<void> {
  const db = await openDB(DB_NAME, 4, {
    upgrade(raw) {
      const profiles = raw.createObjectStore('profiles', { keyPath: 'id' })
      profiles.createIndex('byCreatedAt', 'createdAt')

      const dayRecords = raw.createObjectStore('dayRecords', { keyPath: 'id' })
      dayRecords.createIndex('byUser', 'userId')
      dayRecords.createIndex('byUserDate', ['userId', 'date'], { unique: true })

      const points = raw.createObjectStore('pointTransactions', { keyPath: 'id' })
      points.createIndex('byUser', 'userId')
      points.createIndex('byUserKey', ['userId', 'transactionKey'], { unique: true })

      const periods = raw.createObjectStore('periodRecords', { keyPath: 'id' })
      periods.createIndex('byUser', 'userId')

      const goals = raw.createObjectStore('goalEvents', { keyPath: 'id' })
      goals.createIndex('byUser', 'userId')

      const rewards = raw.createObjectStore('rewards', { keyPath: 'id' })
      rewards.createIndex('byUser', 'userId')

      const badges = raw.createObjectStore('userBadges', { keyPath: 'id' })
      badges.createIndex('byUser', 'userId')
      badges.createIndex('byUserBadge', ['userId', 'badgeId'], { unique: true })

      raw.createObjectStore('notificationSettings', { keyPath: 'userId' })
      raw.createObjectStore('appSettings', { keyPath: 'userId' })

      const activities = raw.createObjectStore('activitySettings', { keyPath: 'id' })
      activities.createIndex('byUser', 'userId')

      const workLogs = raw.createObjectStore('workLogs', { keyPath: 'id' })
      workLogs.createIndex('byUser', 'userId')
      workLogs.createIndex('byUserDate', ['userId', 'date'], { unique: true })
    },
  })

  /* ---- 母が入れている想定の中身（すべて架空）---- */
  await db.put('profiles', {
    id: USER_ID,
    displayName: 'テストさん',
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
  })

  for (const [index, date] of ['2026-09-01', '2026-09-02', '2026-09-03'].entries()) {
    await db.put('dayRecords', {
      id: `rec-${index}`,
      userId: USER_ID,
      date,
      activityMinutes: { walking: 30, trampoline: 30 },
      activityTargets: { walking: 30, trampoline: 30, dumbbell: 30 },
      walkingMinutes: 30,
      trampolineMinutes: 30,
      dumbbellMinutes: 0,
      ateSweets: index === 1,
      condition: 'good',
      hasPain: false,
      painNote: '',
      memo: 'テストのメモ',
      weight: 55.5 + index,
      isLightMode: false,
      createdAt: `${date}T00:00:00.000Z`,
      updatedAt: `${date}T00:00:00.000Z`,
    })

    await db.put('pointTransactions', {
      id: `pt-${index}`,
      userId: USER_ID,
      targetDate: date,
      transactionKey: `${date}:walking30`,
      reason: 'activity',
      points: 10,
      createdAt: `${date}T00:00:00.000Z`,
    })

    await db.put('workLogs', {
      id: `work-${index}`,
      userId: USER_ID,
      date,
      minutes: 420,
      createdAt: `${date}T00:00:00.000Z`,
      updatedAt: `${date}T00:00:00.000Z`,
    })
  }

  await db.put('userBadges', {
    id: 'badge-1',
    userId: USER_ID,
    badgeId: 'firstStep',
    earnedAt: '2026-09-01T09:00:00.000Z',
    earnedDate: '2026-09-01',
  })

  await db.put('rewards', {
    id: 'reward-1',
    userId: USER_ID,
    title: 'ちょっとしたご褒美',
    requiredPoints: 100,
    description: '好きな飲みもの',
    redeemed: true,
    redeemedAt: '2026-09-02T10:00:00.000Z',
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-09-02T10:00:00.000Z',
  })

  await db.put('goalEvents', {
    id: 'goal-1',
    userId: USER_ID,
    title: '健康診断',
    date: '2026-12-01',
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
  })

  await db.put('periodRecords', {
    id: 'period-1',
    userId: USER_ID,
    startDate: '2026-08-20',
    endDate: '2026-08-25',
    createdAt: '2026-08-20T00:00:00.000Z',
    updatedAt: '2026-08-25T00:00:00.000Z',
  })

  await db.put('appSettings', {
    id: 'settings-1',
    userId: USER_ID,
    periodTrackingEnabled: true,
    onboardingCompleted: true,
    updatedAt: '2026-09-01T00:00:00.000Z',
  })

  await db.put('notificationSettings', {
    userId: USER_ID,
    morningEnabled: false,
    eveningEnabled: false,
    updatedAt: '2026-09-01T00:00:00.000Z',
  })

  for (const [index, id] of ['walking', 'trampoline', 'dumbbell'].entries()) {
    await db.put('activitySettings', {
      id,
      userId: USER_ID,
      name: id,
      emoji: '🏃',
      targetMinutes: 30,
      order: index,
      archived: false,
      createdAt: '2026-06-01T00:00:00.000Z',
      updatedAt: '2026-06-01T00:00:00.000Z',
    })
  }

  db.close()
}

/** 生の IndexedDB から、守るべき store を丸ごと読む */
async function readStores(version?: number): Promise<Record<string, unknown[]>> {
  const db = await openDB(DB_NAME, version)
  const out: Record<string, unknown[]> = {}
  for (const name of PROTECTED_STORES) {
    if (!db.objectStoreNames.contains(name)) {
      out[name] = []
      continue
    }
    const rows = (await db.getAll(name)) as unknown[]
    out[name] = rows
      .map((row) => JSON.parse(JSON.stringify(row)) as unknown)
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  }
  db.close()
  return out
}

describe('v4 → v5 の移行', () => {
  it('登山チャレンジの入れ物ができる', async () => {
    await buildV4Database()
    const db = await getDB()

    expect(db.version).toBe(DB_VERSION)
    expect([...db.objectStoreNames]).toContain('climbChallenges')
  })

  it('はじめは未開始（何も入っていない）', async () => {
    await buildV4Database()
    const repository = new LocalHealthRepository()
    expect(await repository.getClimbChallenge(USER_ID)).toBeNull()
  })

  /* ------------------------------------------------------------------
     既存データが 1 バイトも変わらないこと
     ------------------------------------------------------------------ */

  it('【最重要】移行の前と後で、既存 store が完全に一致する', async () => {
    await buildV4Database()
    const before = await readStores(4)

    await closeDB()
    const db = await getDB()
    // v6（アバター）以降も、v4 からの移行は通しで最新版まで上がる
    expect(db.version).toBe(DB_VERSION)
    await closeDB()

    const after = await readStores()
    expect(after).toEqual(before)
  })

  it('store ごとに見ても、すべて一致する', async () => {
    await buildV4Database()
    const before = await readStores(4)

    await closeDB()
    await getDB()
    await closeDB()

    const after = await readStores()
    for (const name of PROTECTED_STORES) {
      expect(after[name], `${name} が変わっている`).toEqual(before[name])
    }
  })

  it('ポイントの鍵が作り直されていない', async () => {
    await buildV4Database()
    await closeDB()
    await getDB()
    await closeDB()

    const after = await readStores()
    const keys = (after.pointTransactions as { transactionKey: string }[])
      .map((row) => row.transactionKey)
      .sort()
    expect(keys).toEqual([
      '2026-09-01:walking30',
      '2026-09-02:walking30',
      '2026-09-03:walking30',
    ])
  })

  it('バッジの獲得日・ごほうびの交換履歴が残っている', async () => {
    await buildV4Database()
    await closeDB()
    await getDB()
    await closeDB()

    const after = await readStores()
    expect((after.userBadges as { earnedDate: string }[])[0]?.earnedDate).toBe(
      '2026-09-01',
    )
    const reward = (after.rewards as { redeemed: boolean; redeemedAt: string }[])[0]
    expect(reward?.redeemed).toBe(true)
    expect(reward?.redeemedAt).toBe('2026-09-02T10:00:00.000Z')
  })

  it('作業時間（v4 で足したもの）も残っている', async () => {
    await buildV4Database()
    await closeDB()
    await getDB()
    await closeDB()

    const after = await readStores()
    expect(after.workLogs).toHaveLength(3)
  })

  /* ------------------------------------------------------------------
     【最重要】登山を始めても・進んでも、既存データが変わらない
     ------------------------------------------------------------------ */

  it('【最重要】チャレンジを始めても、既存 store は完全に一致したまま', async () => {
    await buildV4Database()
    await closeDB()
    await getDB()
    await closeDB()

    const before = await readStores()

    const repository = new LocalHealthRepository()
    await repository.startClimbChallenge(USER_ID, '2026-09-01')
    await closeDB()

    expect(await readStores()).toEqual(before)
  })

  it('ポイントの合計が 1 も変わらない', async () => {
    await buildV4Database()
    await closeDB()
    await getDB()

    const repository = new LocalHealthRepository()
    const before = await repository.listPointTransactions(USER_ID)
    const beforeTotal = before.reduce((sum, row) => sum + row.points, 0)

    await repository.startClimbChallenge(USER_ID, '2026-09-01')

    const after = await repository.listPointTransactions(USER_ID)
    expect(after.reduce((sum, row) => sum + row.points, 0)).toBe(beforeTotal)
    expect(after.map((row) => row.transactionKey).sort()).toEqual(
      before.map((row) => row.transactionKey).sort(),
    )
  })

  it('何度始めようとしても、始めた日が書き換わらない', async () => {
    await buildV4Database()
    const repository = new LocalHealthRepository()

    const first = await repository.startClimbChallenge(USER_ID, '2026-09-01')
    const second = await repository.startClimbChallenge(USER_ID, '2026-09-20')
    const third = await repository.startClimbChallenge(USER_ID, '2026-10-01')

    expect(second.startedDate, '始めた日が書き換わった').toBe(first.startedDate)
    expect(third.startedDate).toBe(first.startedDate)
    expect(third.startedAt).toBe(first.startedAt)
  })

  it('登った高さは保存されず、ポイントから計算される', async () => {
    await buildV4Database()
    const repository = new LocalHealthRepository()
    await repository.startClimbChallenge(USER_ID, '2026-09-01')

    const challenge = await repository.getClimbChallenge(USER_ID)
    // 保存しているのは「いつ始めたか」だけ
    expect(Object.keys(challenge ?? {}).sort()).toEqual([
      'startedAt',
      'startedDate',
      'updatedAt',
      'userId',
    ])

    // 高さはポイント履歴から出る（10pt × 3 日 = 30m）
    const transactions = await repository.listPointTransactions(USER_ID)
    const progress = buildClimbProgress(transactions, '2026-09-01', '2026-09-03')
    expect(progress.totalClimbed).toBe(30)
  })
})
