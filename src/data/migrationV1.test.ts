/**
 * v1 → v3 の一気通貫マイグレーションテスト。
 *
 * ── なぜ必要か ──────────────────────────────────
 * 母親の端末は v2 だが、しばらく開いていない端末や、
 * 家族共有があった頃の古い控えから戻した端末は **v1 のまま** かもしれない。
 * その場合、開いた瞬間に v1→v2 と v2→v3 が **続けて** 走る。
 *
 * 途中の版を飛ばした経路は見落としやすいので、
 * 実際に v1 の形（家族共有あり・ダンベルなし）を作ってから開き直して確かめる。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切書かない。
 */

import { openDB, deleteDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDB, DB_NAME, DB_VERSION, getDB } from './db'
import { LocalHealthRepository } from './localRepository'
import { getActivityMinutes } from '@/domain/activities'

const FIXED_NOW = new Date('2026-08-03T03:00:00.000Z')
const USER_ID = 'v1-user-1'

/**
 * 家族共有があった頃（v1）のデータベースを作る。
 *
 * 当時の特徴:
 *   - `dumbbellMinutes` が無い
 *   - `profiles` に role / familyGroupId が付いている
 *   - `rewards` が家族グループのものだった（createdBy / familyGroupId）
 *   - supportMessages / sharingSettings / familyGroups ストアがある
 */
async function createV1Database(): Promise<void> {
  const db = await openDB(DB_NAME, 1, {
    upgrade(database) {
      const profiles = database.createObjectStore('profiles', { keyPath: 'id' })
      profiles.createIndex('byFamilyGroup', 'familyGroupId')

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
      rewards.createIndex('byFamilyGroup', 'familyGroupId')

      const badges = database.createObjectStore('userBadges', { keyPath: 'id' })
      badges.createIndex('byUser', 'userId')
      badges.createIndex('byUserBadge', ['userId', 'badgeId'], { unique: true })

      database.createObjectStore('notificationSettings', { keyPath: 'userId' })
      database.createObjectStore('appSettings', { keyPath: 'userId' })

      // 家族共有の頃だけあったストア
      database.createObjectStore('supportMessages', { keyPath: 'id' })
      database.createObjectStore('sharingSettings', { keyPath: 'id' })
      database.createObjectStore('familyGroups', { keyPath: 'id' })
    },
  })

  await db.put('profiles', {
    id: USER_ID,
    displayName: 'テストさん',
    role: 'mother',
    familyGroupId: 'family-1',
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  })

  // v1 の記録には dumbbellMinutes が無い
  await db.put('dayRecords', {
    id: 'record-2026-08-01',
    userId: USER_ID,
    date: '2026-08-01',
    walkingMinutes: 30,
    trampolineMinutes: 30,
    ateSweets: false,
    condition: 'good',
    hasPain: false,
    painNote: '',
    memo: '',
    weight: 65.5,
    isLightMode: false,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
  })

  await db.put('dayRecords', {
    id: 'record-2026-08-02',
    userId: USER_ID,
    date: '2026-08-02',
    walkingMinutes: 20,
    trampolineMinutes: 0,
    ateSweets: true,
    condition: null,
    hasPain: false,
    painNote: '',
    memo: '',
    weight: null,
    isLightMode: false,
    createdAt: '2026-08-02T00:00:00.000Z',
    updatedAt: '2026-08-02T00:00:00.000Z',
  })

  for (const row of [
    { key: '2026-08-01:walking30', reason: 'walking', points: 10 },
    { key: '2026-08-01:trampoline30', reason: 'trampoline', points: 10 },
    { key: '2026-08-01:bothBonus', reason: 'bothBonus', points: 5 },
  ]) {
    await db.put('pointTransactions', {
      id: `tx-${row.key}`,
      userId: USER_ID,
      targetDate: '2026-08-01',
      transactionKey: row.key,
      reason: row.reason,
      points: row.points,
      createdAt: '2026-08-01T00:00:00.000Z',
    })
  }

  // 家族グループのご褒美（userId をまだ持っていない）
  await db.put('rewards', {
    id: 'reward-1',
    familyGroupId: 'family-1',
    createdBy: USER_ID,
    createdByRole: 'son',
    acceptedByMother: true,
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

  // いまは存在しないバッジ（家族チャレンジ）
  await db.put('userBadges', {
    id: 'badge-2',
    userId: USER_ID,
    badgeId: 'familyChallenge',
    earnedAt: '2026-08-01T00:00:00.000Z',
    earnedDate: '2026-08-01',
  })

  await db.put('appSettings', {
    id: 'settings-1',
    userId: USER_ID,
    periodTrackingEnabled: false,
    onboardingCompleted: true,
    updatedAt: '2026-07-01T00:00:00.000Z',
  })

  // 家族共有の頃のデータ（移行で取り除かれる）
  await db.put('supportMessages', { id: 'msg-1', text: 'がんばって' })
  await db.put('familyGroups', { id: 'family-1', inviteCode: 'ABC123' })

  db.close()
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(FIXED_NOW)
  await closeDB()
  await deleteDB(DB_NAME)
  await createV1Database()
})

afterEach(async () => {
  await closeDB()
  vi.useRealTimers()
})

describe('v1 のデータベースを新しい版で開く', () => {
  it('いまの版まで一気に上がる', async () => {
    // 版が上がるたびに書き換えなくてよいよう、定数と突き合わせる
    const db = await getDB()
    expect(db.version).toBe(DB_VERSION)
  })

  it('家族共有だけのストアが取り除かれる', async () => {
    const db = await getDB()
    expect([...db.objectStoreNames]).not.toContain('supportMessages')
    expect([...db.objectStoreNames]).not.toContain('sharingSettings')
    expect([...db.objectStoreNames]).not.toContain('familyGroups')
  })

  it('運動の設定ストアが用意される', async () => {
    const db = await getDB()
    expect([...db.objectStoreNames]).toContain('activitySettings')
  })

  it('記録が 1 件も減らない', async () => {
    const repo = new LocalHealthRepository()
    const records = await repo.listDayRecords(USER_ID)
    expect(records).toHaveLength(2)
  })

  it('ダンベルの欄が 0 分として足される', async () => {
    const repo = new LocalHealthRepository()
    const records = await repo.listDayRecords(USER_ID)

    for (const record of records) {
      expect(record.dumbbellMinutes).toBe(0)
      expect(getActivityMinutes(record, 'dumbbell')).toBe(0)
    }
  })

  it('もとからあった分数はそのまま残る', async () => {
    const repo = new LocalHealthRepository()
    const records = await repo.listDayRecords(USER_ID)
    const august1 = records.find((record) => record.date === '2026-08-01')

    expect(getActivityMinutes(august1!, 'walking')).toBe(30)
    expect(getActivityMinutes(august1!, 'trampoline')).toBe(30)
    expect(august1?.weight).toBe(65.5)
    expect(august1?.condition).toBe('good')
  })

  it('当時の目標 30分 が控えられる', async () => {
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
  })

  it('ご褒美が本人のものになる', async () => {
    const repo = new LocalHealthRepository()
    const rewards = await repo.listRewards(USER_ID)

    expect(rewards).toHaveLength(1)
    expect(rewards[0].title).toBe('好きなケーキ')
    expect(rewards[0].userId).toBe(USER_ID)
    expect(rewards[0]).not.toHaveProperty('familyGroupId')
    expect(rewards[0]).not.toHaveProperty('acceptedByMother')
  })

  it('プロフィールが残る', async () => {
    const repo = new LocalHealthRepository()
    const profile = await repo.getProfile(USER_ID)
    expect(profile?.displayName).toBe('テストさん')
  })

  it('ポイントのキーが作り直されない', async () => {
    const repo = new LocalHealthRepository()
    const transactions = await repo.listPointTransactions(USER_ID)
    const keys = transactions.map((row) => row.transactionKey)

    expect(keys).toContain('2026-08-01:walking30')
    expect(keys).toContain('2026-08-01:trampoline30')
    expect(keys).toContain('2026-08-01:bothBonus')
    // 同じキーが 2 つ以上できていない
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('30分 に届かなかった日の分数も残る', async () => {
    const repo = new LocalHealthRepository()
    const records = await repo.listDayRecords(USER_ID)
    const august2 = records.find((record) => record.date === '2026-08-02')

    expect(getActivityMinutes(august2!, 'walking')).toBe(20)
  })

  it('何度開き直しても運動が増えない', async () => {
    const repo = new LocalHealthRepository()
    await repo.listActivities(USER_ID)
    await closeDB()
    await repo.refreshPoints(USER_ID)
    await closeDB()

    expect(await repo.listActivities(USER_ID)).toHaveLength(3)
  })

  it('移行後に目標を変えても、過去の判定が動かない', async () => {
    const repo = new LocalHealthRepository()
    await repo.refreshPoints(USER_ID)
    const before = await repo.getTotalPoints(USER_ID)

    // 8月2日は 20分。目標を 20分 に下げても、当時の 30分 で判定される。
    await repo.updateActivity('walking', { targetMinutes: 20 })

    expect(await repo.getTotalPoints(USER_ID)).toBe(before)
  })
})
