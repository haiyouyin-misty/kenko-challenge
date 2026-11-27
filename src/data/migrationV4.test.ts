/**
 * v3 → v4 の移行テスト。**今回いちばん重要なテスト。**
 *
 * ── 何を守るのか ────────────────────────────────
 * 母の端末には **すでに v3 のデータベースがある**。
 * 作業時間の機能を入れた版を開いた瞬間に、v4 への移行が走る。
 *
 * 今回の移行でやってよいのは
 *
 *   「作業時間の入れ物（workLogs）を作ること」
 *
 * **だけ**。既存の store は 1 件も読まない・書かない・消さない。
 *
 * そこで「新しく作った空の DB」ではなく、
 * **本物の v3 の形に記録を入れてから開き直し**、
 * 移行の前と後で中身が 1 バイトも変わらないことを確かめる。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切書かない。
 */

import { openDB, deleteDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDB, DB_NAME, DB_VERSION, getDB } from './db'
import { LocalHealthRepository } from './localRepository'

const USER_ID = 'v3-user-1'

/** 移行で守られるべき store（workLogs は今回できるので除く） */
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
] as const

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
})

afterEach(async () => {
  await closeDB()
})

/**
 * v3 の形のデータベースを、実際に作る。
 * `DB_VERSION` は今 4 なので、**バージョン 3 を明示して開く**。
 */
async function buildV3Database(): Promise<void> {
  const db = await openDB(DB_NAME, 3, {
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
    },
  })

  /* ---- 母が入れている想定の中身（すべて架空）---- */
  await db.put('profiles', {
    id: USER_ID,
    displayName: 'テストさん',
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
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
      date,
      transactionKey: `${date}:walking30`,
      reason: 'activity',
      points: 10,
      createdAt: `${date}T00:00:00.000Z`,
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
    updatedAt: '2026-08-01T00:00:00.000Z',
  })

  await db.put('notificationSettings', {
    userId: USER_ID,
    morningEnabled: false,
    eveningEnabled: false,
    updatedAt: '2026-08-01T00:00:00.000Z',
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

/** 生の IndexedDB から、指定した store を丸ごと読む */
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

describe('v3 → v4 の移行', () => {
  it('作業時間の入れ物ができる', async () => {
    await buildV3Database()
    const db = await getDB()

    expect(db.version).toBe(DB_VERSION)
    expect([...db.objectStoreNames]).toContain('workLogs')
  })

  it('作業時間は最初は 1 件も無い', async () => {
    await buildV3Database()
    const repository = new LocalHealthRepository()
    expect(await repository.listWorkLogs(USER_ID)).toEqual([])
  })

  /* ------------------------------------------------------------------
     ここからが本題。既存データが 1 バイトも変わらないこと。
     ------------------------------------------------------------------ */

  it('【最重要】移行の前と後で、既存 store が完全に一致する', async () => {
    await buildV3Database()
    const before = await readStores(3)

    // 新しい版で開く（ここで移行が走る）
    await closeDB()
    const db = await getDB()
    expect(db.version).toBe(DB_VERSION)
    await closeDB()

    const after = await readStores()

    expect(after).toEqual(before)
  })

  it('store ごとに見ても、すべて一致する', async () => {
    await buildV3Database()
    const before = await readStores(3)

    await closeDB()
    await getDB()
    await closeDB()

    const after = await readStores()
    for (const name of PROTECTED_STORES) {
      expect(after[name], `${name} が変わっている`).toEqual(before[name])
    }
  })

  it('件数も減っていない', async () => {
    await buildV3Database()
    const before = await readStores(3)

    await closeDB()
    await getDB()
    await closeDB()

    const after = await readStores()
    expect(after.dayRecords).toHaveLength(3)
    expect(after.pointTransactions).toHaveLength(3)
    expect(after.userBadges).toHaveLength(1)
    expect(after.rewards).toHaveLength(1)
    expect(after.activitySettings).toHaveLength(3)
    for (const name of PROTECTED_STORES) {
      expect(after[name].length, `${name} の件数が変わった`).toBe(before[name].length)
    }
  })

  it('ポイントの鍵が作り直されていない', async () => {
    await buildV3Database()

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

  it('バッジの獲得日が変わっていない', async () => {
    await buildV3Database()

    await closeDB()
    await getDB()
    await closeDB()

    const after = await readStores()
    const badge = (after.userBadges as { earnedDate: string }[])[0]
    expect(badge?.earnedDate).toBe('2026-09-01')
  })

  it('ごほうびの交換履歴が残っている', async () => {
    await buildV3Database()

    await closeDB()
    await getDB()
    await closeDB()

    const after = await readStores()
    const reward = (after.rewards as { redeemed: boolean; redeemedAt: string }[])[0]
    expect(reward?.redeemed).toBe(true)
    expect(reward?.redeemedAt).toBe('2026-09-02T10:00:00.000Z')
  })

  it('体重・体調・メモが残っている', async () => {
    await buildV3Database()

    await closeDB()
    await getDB()
    await closeDB()

    const after = await readStores()
    const records = after.dayRecords as {
      weight: number
      condition: string
      memo: string
    }[]
    expect(records.map((r) => r.weight).sort()).toEqual([55.5, 56.5, 57.5])
    expect(records.every((r) => r.condition === 'good')).toBe(true)
    expect(records.every((r) => r.memo === 'テストのメモ')).toBe(true)
  })

  /* ------------------------------------------------------------------
     作業時間を「使ったあと」も、既存データは変わらない
     ------------------------------------------------------------------ */

  it('【最重要】作業時間を保存しても、既存 store は完全に一致したまま', async () => {
    await buildV3Database()
    await closeDB()
    await getDB()
    await closeDB()

    const before = await readStores()

    const repository = new LocalHealthRepository()
    await repository.saveWorkMinutes(USER_ID, '2026-09-01', 420)
    await repository.saveWorkMinutes(USER_ID, '2026-09-02', 450)
    await closeDB()

    const after = await readStores()
    expect(after).toEqual(before)
  })

  it('作業時間を書き換えても、既存 store は変わらない', async () => {
    await buildV3Database()
    await closeDB()
    await getDB()
    await closeDB()

    const before = await readStores()

    const repository = new LocalHealthRepository()
    await repository.saveWorkMinutes(USER_ID, '2026-09-01', 420)
    await repository.saveWorkMinutes(USER_ID, '2026-09-01', 390)
    await repository.saveWorkMinutes(USER_ID, '2026-09-01', 450)
    await closeDB()

    expect(await readStores()).toEqual(before)
  })

  it('作業時間を消しても、既存 store は変わらない', async () => {
    await buildV3Database()
    await closeDB()
    await getDB()
    await closeDB()

    const before = await readStores()

    const repository = new LocalHealthRepository()
    await repository.saveWorkMinutes(USER_ID, '2026-09-01', 420)
    await repository.deleteWorkLog(USER_ID, '2026-09-01')
    await closeDB()

    expect(await readStores()).toEqual(before)
  })
})
