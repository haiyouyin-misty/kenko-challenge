/**
 * v2 → v3 の移行テスト。
 *
 * ── なぜこのテストが最重要か ────────────────────
 * 母親の端末には **すでに v2 のデータベースがある**。
 * 新しい版を開いた瞬間に v3 への移行が走る。
 * ここで失敗すると、これまでの記録が読めなくなる。
 *
 * そのため「新しく作った空の DB」ではなく、
 * **本物の v2 の形を作ってから開き直す** という手順で確かめる。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切書かない。
 */

import { openDB, deleteDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDB, DB_NAME, DB_VERSION, getDB } from './db'
import { LocalHealthRepository } from './localRepository'
import { CURRENT_BACKUP_VERSION } from './repository'
import { getActivityMinutes } from '@/domain/activities'

const FIXED_NOW = new Date('2026-08-03T03:00:00.000Z')

const USER_ID = 'legacy-user-1'

/** v2 時代の日々の記録（分数マップも目標の控えも持たない） */
interface LegacyDayRecord {
  id: string
  userId: string
  date: string
  walkingMinutes: number
  trampolineMinutes: number
  dumbbellMinutes: number
  ateSweets: boolean
  condition: string | null
  hasPain: boolean
  painNote: string
  memo: string
  weight: number | null
  isLightMode: boolean
  createdAt: string
  updatedAt: string
}

function legacyRecord(
  date: string,
  overrides: Partial<LegacyDayRecord> = {},
): LegacyDayRecord {
  return {
    id: `record-${date}`,
    userId: USER_ID,
    date,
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
    createdAt: `${date}T00:00:00.000Z`,
    updatedAt: `${date}T00:00:00.000Z`,
    ...overrides,
  }
}

/**
 * 母親の端末にあるのと同じ形の v2 データベースを作る。
 * 記録・ポイント・ご褒美・バッジを実際に入れておく。
 */
async function createV2Database(): Promise<void> {
  const db = await openDB(DB_NAME, 2, {
    upgrade(database) {
      database.createObjectStore('profiles', { keyPath: 'id' })

      const dayRecords = database.createObjectStore('dayRecords', { keyPath: 'id' })
      dayRecords.createIndex('byUser', 'userId')
      dayRecords.createIndex('byUserDate', ['userId', 'date'], { unique: true })

      const points = database.createObjectStore('pointTransactions', { keyPath: 'id' })
      points.createIndex('byUser', 'userId')
      points.createIndex('byUserDate', ['userId', 'targetDate'])
      points.createIndex('byUserKey', ['userId', 'transactionKey'], { unique: true })

      const periods = database.createObjectStore('periodRecords', { keyPath: 'id' })
      periods.createIndex('byUser', 'userId')

      const goals = database.createObjectStore('goalEvents', { keyPath: 'id' })
      goals.createIndex('byUser', 'userId')

      const rewards = database.createObjectStore('rewards', { keyPath: 'id' })
      rewards.createIndex('byUser', 'userId')

      const badges = database.createObjectStore('userBadges', { keyPath: 'id' })
      badges.createIndex('byUser', 'userId')
      badges.createIndex('byUserBadge', ['userId', 'badgeId'], { unique: true })

      database.createObjectStore('notificationSettings', { keyPath: 'userId' })
      database.createObjectStore('appSettings', { keyPath: 'userId' })
    },
  })

  await db.put('profiles', {
    id: USER_ID,
    displayName: 'テストさん',
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  })

  // 30分 達成した日 / 20分 だけの日 / 3 種目そろった日
  await db.put('dayRecords', legacyRecord('2026-08-01', { walkingMinutes: 30 }))
  await db.put('dayRecords', legacyRecord('2026-08-02', { walkingMinutes: 20 }))
  await db.put(
    'dayRecords',
    legacyRecord('2026-08-03', {
      walkingMinutes: 30,
      trampolineMinutes: 30,
      dumbbellMinutes: 30,
      weight: 65.5,
      memo: '今日はいい天気でした',
    }),
  )

  // v2 のときに付いていたポイント（キーの形も当時のまま）
  const transactions = [
    { key: '2026-08-01:walking30', reason: 'walking', date: '2026-08-01', points: 10 },
    { key: '2026-08-03:walking30', reason: 'walking', date: '2026-08-03', points: 10 },
    {
      key: '2026-08-03:trampoline30',
      reason: 'trampoline',
      date: '2026-08-03',
      points: 10,
    },
    { key: '2026-08-03:dumbbell30', reason: 'dumbbell', date: '2026-08-03', points: 10 },
    { key: '2026-08-03:bothBonus', reason: 'bothBonus', date: '2026-08-03', points: 5 },
  ]
  for (const row of transactions) {
    await db.put('pointTransactions', {
      id: `tx-${row.key}`,
      userId: USER_ID,
      targetDate: row.date,
      transactionKey: row.key,
      reason: row.reason,
      points: row.points,
      createdAt: '2026-08-03T00:00:00.000Z',
    })
  }

  await db.put('rewards', {
    id: 'reward-1',
    userId: USER_ID,
    title: '好きなケーキ',
    requiredPoints: 100,
    description: '',
    redeemed: false,
    redeemedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  })

  await db.put('userBadges', {
    id: 'badge-1',
    userId: USER_ID,
    badgeId: 'firstStep',
    earnedAt: '2026-08-01T00:00:00.000Z',
    earnedDate: '2026-08-01',
  })

  await db.put('goalEvents', {
    id: 'goal-1',
    userId: USER_ID,
    title: '健康診断',
    date: '2026-10-15',
    type: 'healthCheckup',
    memo: '',
    isPrimary: true,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  })

  await db.put('appSettings', {
    id: 'settings-1',
    userId: USER_ID,
    periodTrackingEnabled: false,
    onboardingCompleted: true,
    updatedAt: '2026-07-01T00:00:00.000Z',
  })

  db.close()
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(FIXED_NOW)
  await closeDB()
  await deleteDB(DB_NAME)
  await createV2Database()
})

afterEach(async () => {
  await closeDB()
  vi.useRealTimers()
})

/* ==========================================================================
   移行しても何も失わない
   ========================================================================== */

describe('v2 のデータベースを新しい版で開く', () => {
  it('新しい版へ上がる', async () => {
    const db = await getDB()
    expect(db.version).toBe(DB_VERSION)
  })

  it('記録が 1 件も減らない', async () => {
    const repo = new LocalHealthRepository()
    const records = await repo.listDayRecords(USER_ID)

    expect(records).toHaveLength(3)
    expect(records.map((record) => record.date)).toEqual([
      '2026-08-01',
      '2026-08-02',
      '2026-08-03',
    ])
  })

  it('記録の中身がそのまま残る', async () => {
    const repo = new LocalHealthRepository()
    const records = await repo.listDayRecords(USER_ID)
    const august3 = records.find((record) => record.date === '2026-08-03')

    expect(august3?.walkingMinutes).toBe(30)
    expect(august3?.trampolineMinutes).toBe(30)
    expect(august3?.dumbbellMinutes).toBe(30)
    expect(august3?.weight).toBe(65.5)
    expect(august3?.memo).toBe('今日はいい天気でした')
  })

  it('分数が新しいマップからも読めるようになる', async () => {
    const repo = new LocalHealthRepository()
    const records = await repo.listDayRecords(USER_ID)
    const august3 = records.find((record) => record.date === '2026-08-03')

    expect(getActivityMinutes(august3!, 'walking')).toBe(30)
    expect(getActivityMinutes(august3!, 'trampoline')).toBe(30)
    expect(getActivityMinutes(august3!, 'dumbbell')).toBe(30)
  })

  it('30分 に届かなかった日の分数も残る（ゼロ扱いしない）', async () => {
    const repo = new LocalHealthRepository()
    const records = await repo.listDayRecords(USER_ID)
    const august2 = records.find((record) => record.date === '2026-08-02')

    expect(getActivityMinutes(august2!, 'walking')).toBe(20)
  })

  it('当時の目標 30分 が控えとして書き込まれる', async () => {
    const repo = new LocalHealthRepository()
    const records = await repo.listDayRecords(USER_ID)

    for (const record of records) {
      expect(record.activityTargets?.walking).toBe(30)
      expect(record.activityTargets?.trampoline).toBe(30)
      expect(record.activityTargets?.dumbbell).toBe(30)
    }
  })

  it('最初の 3 種目が用意される', async () => {
    const repo = new LocalHealthRepository()
    const activities = await repo.listActivities(USER_ID)

    expect(activities.map((item) => item.id)).toEqual([
      'walking',
      'trampoline',
      'dumbbell',
    ])
    expect(activities.every((item) => item.targetMinutes === 30)).toBe(true)
    expect(activities.every((item) => !item.archived)).toBe(true)
  })

  it('ポイントが 1pt も変わらない', async () => {
    const repo = new LocalHealthRepository()
    // 移行前の合計は 10 + 10 + 10 + 10 + 5 = 45
    expect(await repo.getTotalPoints(USER_ID)).toBe(45)
  })

  it('ポイントのキーが作り直されない', async () => {
    const repo = new LocalHealthRepository()
    const transactions = await repo.listPointTransactions(USER_ID)
    const keys = transactions.map((row) => row.transactionKey).sort()

    expect(keys).toContain('2026-08-01:walking30')
    expect(keys).toContain('2026-08-03:trampoline30')
    expect(keys).toContain('2026-08-03:dumbbell30')
    expect(keys).toContain('2026-08-03:bothBonus')
  })

  it('ご褒美・バッジ・目標日が残る', async () => {
    const repo = new LocalHealthRepository()

    expect(await repo.listRewards(USER_ID)).toHaveLength(1)
    expect(await repo.listUserBadges(USER_ID)).toHaveLength(1)
    expect(await repo.listGoalEvents(USER_ID)).toHaveLength(1)
    expect((await repo.getProfile(USER_ID))?.displayName).toBe('テストさん')
  })

  it('設定も残る', async () => {
    const repo = new LocalHealthRepository()
    const settings = await repo.getAppSettings(USER_ID)
    expect(settings?.onboardingCompleted).toBe(true)
  })
})

/* ==========================================================================
   何度開いても同じ（冪等）
   ========================================================================== */

describe('何度開き直しても同じ結果になる', () => {
  it('開き直しても運動が増えない', async () => {
    const repo = new LocalHealthRepository()
    await repo.listActivities(USER_ID)

    await closeDB()
    await repo.listActivities(USER_ID)

    await closeDB()
    const activities = await repo.listActivities(USER_ID)
    expect(activities).toHaveLength(3)
  })

  it('開き直してもポイントが増えない', async () => {
    const repo = new LocalHealthRepository()

    /* 1 回目の整合で、v2 のときにまだ確定していなかった
       「甘いもの週間ボーナス」（終わった週の分）が確定する。
       これは記録から導かれる正しい増え方なので、
       ここで見たいのは **そのあと何度やっても動かないこと**。 */
    await repo.refreshPoints(USER_ID)
    const settled = await repo.getTotalPoints(USER_ID)

    await closeDB()
    await repo.refreshPoints(USER_ID)
    expect(await repo.getTotalPoints(USER_ID)).toBe(settled)

    await closeDB()
    await repo.refreshPoints(USER_ID)
    expect(await repo.getTotalPoints(USER_ID)).toBe(settled)
  })

  it('整合を取り直しても、ポイントの記録が重複しない', async () => {
    const repo = new LocalHealthRepository()
    await repo.refreshPoints(USER_ID)
    await repo.refreshPoints(USER_ID)

    const transactions = await repo.listPointTransactions(USER_ID)
    const keys = transactions.map((row) => row.transactionKey)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('開き直しても記録が増えない・減らない', async () => {
    const repo = new LocalHealthRepository()
    await repo.listDayRecords(USER_ID)
    await closeDB()
    const records = await repo.listDayRecords(USER_ID)
    expect(records).toHaveLength(3)
  })
})

/* ==========================================================================
   移行後に目標を変えても、過去は動かない
   ========================================================================== */

describe('移行したあとに目標を変える', () => {
  /** 1 回目の整合まで済ませた、落ち着いた状態の合計 */
  async function settledPoints(repo: LocalHealthRepository): Promise<number> {
    await repo.refreshPoints(USER_ID)
    return repo.getTotalPoints(USER_ID)
  }

  it('過去の記録の判定が変わらない', async () => {
    const repo = new LocalHealthRepository()
    const before = await settledPoints(repo)

    // 8月2日は 20分 だった。目標を 20分 に下げても達成にはならない。
    await repo.updateActivity('walking', { targetMinutes: 20 })

    expect(await repo.getTotalPoints(USER_ID)).toBe(before)

    const records = await repo.listDayRecords(USER_ID)
    const august2 = records.find((record) => record.date === '2026-08-02')
    expect(august2?.activityTargets?.walking).toBe(30)
  })

  it('新しく足した運動は、過去のポイントに影響しない', async () => {
    const repo = new LocalHealthRepository()
    const before = await settledPoints(repo)

    await repo.addActivity(USER_ID, { name: 'ヨガ', targetMinutes: 15 })

    expect(await repo.getTotalPoints(USER_ID)).toBe(before)
  })

  it('運動を消しても、過去のポイントが減らない', async () => {
    const repo = new LocalHealthRepository()
    const before = await settledPoints(repo)

    await repo.archiveActivity('walking')

    expect(await repo.getTotalPoints(USER_ID)).toBe(before)
  })
})

/* ==========================================================================
   移行後に控えを取る
   ========================================================================== */

describe('移行したあとの控え', () => {
  it('新しい版の控えとして書き出せる', async () => {
    const repo = new LocalHealthRepository()
    const backup = await repo.exportAll(USER_ID)

    expect(backup.version).toBe(CURRENT_BACKUP_VERSION)
    expect(backup.dayRecords).toHaveLength(3)
    expect(backup.activitySettings).toHaveLength(3)
    // 古い版でも開けるよう、旧フィールドも残っている
    expect(backup.dayRecords.every((record) => 'walkingMinutes' in record)).toBe(true)
  })
})
