/**
 * v5 → v6 の移行テスト。**登山アバターでいちばん重要なテスト。**
 *
 * ── 何を守るのか ────────────────────────────────
 * 母の端末には **すでに v5 のデータベースがある**（登山を始めている）。
 * アバターを入れた版を開いた瞬間に、v6 への移行が走る。
 *
 * 今回の移行でやってよいのは
 *
 *   「アバターの入れ物（climbAvatars）を作ること」
 *
 * **だけ**。既存の 12 store は 1 件も読まない・書かない・消さない。
 *
 * さらに、アバターを **選んでも・何度変えても**、
 * 既存の 12 store（登山の開始日を含む）が 1 バイトも変わらないことを確かめる。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切書かない。
 */

import { openDB, deleteDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDB, DB_NAME, DB_VERSION, getDB } from './db'
import { LocalHealthRepository } from './localRepository'
import { CURRENT_BACKUP_VERSION, validateBackup } from './repository'
import type { AvatarId } from '@/domain/avatar'

const USER_ID = 'v5-user-1'

/** 移行とアバターの操作で、1 バイトも変わってはいけない store（v5 までの全部） */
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
  'climbChallenges',
] as const

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
})

afterEach(async () => {
  await closeDB()
})

/**
 * v5 の形のデータベースを、実際に作る。
 * `DB_VERSION` は今 6 なので、**バージョン 5 を明示して開く**。
 * 12 store すべてに中身を入れる（空だと「変わっていない」の検査が空振りする）。
 */
async function buildV5Database(): Promise<void> {
  const db = await openDB(DB_NAME, 5, {
    upgrade(raw) {
      raw.createObjectStore('profiles', { keyPath: 'id' })

      const dayRecords = raw.createObjectStore('dayRecords', { keyPath: 'id' })
      dayRecords.createIndex('byUser', 'userId')
      dayRecords.createIndex('byUserDate', ['userId', 'date'], { unique: true })

      const points = raw.createObjectStore('pointTransactions', { keyPath: 'id' })
      points.createIndex('byUser', 'userId')
      points.createIndex('byUserDate', ['userId', 'targetDate'])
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

      raw.createObjectStore('climbChallenges', { keyPath: 'userId' })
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
      activityMinutes: { walking: 30, trampoline: 0, dumbbell: 0 },
      activityTargets: { walking: 30, trampoline: 30, dumbbell: 30 },
      walkingMinutes: 30,
      trampolineMinutes: 0,
      dumbbellMinutes: 0,
      ateSweets: index === 1,
      condition: 'good',
      hasPain: false,
      painNote: '',
      memo: 'テストのメモ',
      weight: index === 2 ? 60.5 : null,
      isLightMode: false,
      createdAt: `${date}T09:00:00.000Z`,
      updatedAt: `${date}T09:00:00.000Z`,
    })
    await db.put('pointTransactions', {
      id: `tx-${index}`,
      userId: USER_ID,
      targetDate: date,
      transactionKey: `${date}:walking30`,
      points: 10,
      reason: 'walking',
      activityId: 'walking',
      createdAt: `${date}T09:00:00.000Z`,
    })
    await db.put('workLogs', {
      id: `work-${index}`,
      userId: USER_ID,
      date,
      minutes: 420 + index * 30,
      createdAt: `${date}T18:00:00.000Z`,
      updatedAt: `${date}T18:00:00.000Z`,
    })
  }

  await db.put('periodRecords', {
    id: 'period-1',
    userId: USER_ID,
    startDate: '2026-08-20',
    endDate: '2026-08-24',
    cycleLengthDays: null,
    symptoms: [],
    memo: '',
    createdAt: '2026-08-20T00:00:00.000Z',
    updatedAt: '2026-08-20T00:00:00.000Z',
  })
  await db.put('goalEvents', {
    id: 'goal-1',
    userId: USER_ID,
    title: '健康診断',
    date: '2026-12-01',
    type: 'healthCheckup',
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
  })
  await db.put('rewards', {
    id: 'reward-1',
    userId: USER_ID,
    title: 'おいしいお茶',
    requiredPoints: 100,
    description: '',
    redeemed: true,
    redeemedAt: '2026-09-02T10:00:00.000Z',
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-09-02T10:00:00.000Z',
  })
  await db.put('userBadges', {
    id: 'badge-1',
    userId: USER_ID,
    badgeId: 'firstRecord',
    earnedDate: '2026-09-01',
    earnedAt: '2026-09-01T09:00:00.000Z',
  })
  await db.put('notificationSettings', { userId: USER_ID, enabled: false })
  await db.put('appSettings', {
    userId: USER_ID,
    periodTrackingEnabled: false,
    updatedAt: '2026-06-01T00:00:00.000Z',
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
  // 登山はすでに始めている
  await db.put('climbChallenges', {
    userId: USER_ID,
    startedDate: '2026-09-01',
    startedAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
  })

  db.close()
}

/** 生の IndexedDB から、守るべき store を丸ごと読む */
async function readStores(version?: number): Promise<Record<string, unknown[]>> {
  const db = await openDB(DB_NAME, version)
  const out: Record<string, unknown[]> = {}
  for (const name of PROTECTED_STORES) {
    const rows = (await db.getAll(name)) as unknown[]
    out[name] = rows
      .map((row) => JSON.parse(JSON.stringify(row)) as unknown)
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  }
  db.close()
  return out
}

async function avatarRows(): Promise<unknown[]> {
  const db = await openDB(DB_NAME)
  const rows = db.objectStoreNames.contains('climbAvatars')
    ? ((await db.getAll('climbAvatars')) as unknown[])
    : []
  db.close()
  return rows
}

describe('v5 → v6 の移行', () => {
  it('前提: 守るべき 12 store すべてに中身が入っている（検査が空振りしない）', async () => {
    await buildV5Database()
    const before = await readStores(5)
    for (const name of PROTECTED_STORES) {
      expect(before[name]!.length, `${name} が空`).toBeGreaterThan(0)
    }
  })

  it('アバターの入れ物ができ、版が最新になる', async () => {
    await buildV5Database()
    const db = await getDB()
    expect(db.version).toBe(DB_VERSION)
    /* このテストが見るのは「v5 から上げるとアバターの入れ物ができる」こと。
       版そのものは足すたびに上がる（2026-09-20 に 2 人分のカレンダーで 7 になった）。
       版が下がっていないことだけ確かめ、いまの版は migrationV7 のテストで固定する。 */
    expect(DB_VERSION).toBeGreaterThanOrEqual(6)
    expect([...db.objectStoreNames]).toContain('climbAvatars')
  })

  it('【最重要】移行の前と後で、既存 12 store が完全に一致する', async () => {
    await buildV5Database()
    const before = await readStores(5)

    await closeDB()
    await getDB()
    await closeDB()

    expect(await readStores()).toEqual(before)
  })

  it('移行しただけでは、アバターの行を作らない（既定のアバターで表示するだけ）', async () => {
    await buildV5Database()
    const repository = new LocalHealthRepository()
    expect(await repository.getClimbAvatar(USER_ID)).toBeNull()
    await closeDB()
    expect(await avatarRows()).toEqual([])
  })

  it('【最重要】アバターを選んでも・変えても、既存 12 store は完全に一致したまま', async () => {
    await buildV5Database()
    await closeDB()
    await getDB()
    await closeDB()
    const before = await readStores()

    const repository = new LocalHealthRepository()
    await repository.saveClimbAvatar(USER_ID, 'natural')
    await repository.saveClimbAvatar(USER_ID, 'outdoor')
    await repository.saveClimbAvatar(USER_ID, 'active')
    await closeDB()

    expect(await readStores()).toEqual(before)
    // 登山の開始日が書き換わっていない（登った高さの土台）
    expect((before.climbChallenges as { startedDate: string }[])[0]?.startedDate).toBe(
      '2026-09-01',
    )
  })

  it('選んだアバターは、開き直しても残る（1 人 1 件のまま）', async () => {
    await buildV5Database()
    const repository = new LocalHealthRepository()
    await repository.saveClimbAvatar(USER_ID, 'casual')
    await repository.saveClimbAvatar(USER_ID, 'outdoor')
    await closeDB()

    const reopened = new LocalHealthRepository()
    expect((await reopened.getClimbAvatar(USER_ID))?.avatarId).toBe('outdoor')
    await closeDB()
    expect(await avatarRows()).toHaveLength(1)
  })

  it('知らないアバターは保存しない', async () => {
    await buildV5Database()
    const repository = new LocalHealthRepository()
    await expect(
      repository.saveClimbAvatar(USER_ID, 'dragon' as AvatarId),
    ).rejects.toThrow()
    await closeDB()
    expect(await avatarRows()).toEqual([])
  })

  it('保存庫にこわれた値があっても、既定として読み、書き戻さない', async () => {
    await buildV5Database()
    const db = await getDB()
    await db.put('climbAvatars', {
      userId: USER_ID,
      avatarId: 'dragon' as AvatarId,
      updatedAt: 'x',
    })

    const repository = new LocalHealthRepository()
    expect(await repository.getClimbAvatar(USER_ID)).toBeNull()
    await closeDB()

    // 読んだだけでは、こわれた値を書き換えない
    const rows = (await avatarRows()) as { avatarId: string }[]
    expect(rows[0]?.avatarId).toBe('dragon')
  })
})

describe('アバターと控え（バックアップ）', () => {
  async function seed(repository: LocalHealthRepository): Promise<string> {
    const profile = await repository.setupNewUser({
      displayName: 'テストさん',
      goal: null,
      periodTrackingEnabled: false,
      createDefaultRewards: true,
    })
    await repository.saveDayRecord(profile.id, {
      date: '2026-08-10',
      activityMinutes: { walking: 30, trampoline: 0, dumbbell: 0 },
      walkingMinutes: 30,
      trampolineMinutes: 0,
      dumbbellMinutes: 0,
      ateSweets: false,
      condition: null,
      hasPain: false,
      painNote: '',
      memo: '',
      weight: null,
      isLightMode: false,
    } as never)
    await repository.startClimbChallenge(profile.id, '2026-08-01')
    return profile.id
  }

  it('控えにアバターが入り、書き出し → まっさら → 読み込みで戻る', async () => {
    const repository = new LocalHealthRepository()
    const userId = await seed(repository)
    await repository.saveClimbAvatar(userId, 'outdoor')

    const backup = await repository.exportAll(userId)
    expect(backup.version).toBe(CURRENT_BACKUP_VERSION)
    expect(backup.climbAvatar?.avatarId).toBe('outdoor')

    await repository.clearAll()
    expect(await repository.getClimbAvatar(userId)).toBeNull()

    await repository.importAll(backup)
    expect((await repository.getClimbAvatar(userId))?.avatarId).toBe('outdoor')
    expect((await repository.getClimbChallenge(userId))?.startedDate).toBe('2026-08-01')
  })

  it('古い控え（v5・アバター無し）を読んでも、アバターの行を作らない', async () => {
    const repository = new LocalHealthRepository()
    const userId = await seed(repository)
    const backup = await repository.exportAll(userId)
    const old = { ...backup, version: 5 } as Record<string, unknown>
    delete old.climbAvatar

    expect(validateBackup(old).ok).toBe(true)

    await repository.clearAll()
    await repository.importAll(old as never)
    await closeDB()

    expect(await avatarRows()).toEqual([])
    const reopened = new LocalHealthRepository()
    expect((await reopened.listDayRecords(userId)).length).toBe(1)
  })

  it('【2026-09-14】女性のアバター 4 人も、書き出し → まっさら → 読み込みで同じアバターに戻る', async () => {
    for (const avatarId of [
      'female-natural',
      'female-active',
      'female-casual',
      'female-outdoor',
    ] as const) {
      await closeDB()
      await deleteDB(DB_NAME)
      const repository = new LocalHealthRepository()
      const userId = await seed(repository)
      await repository.saveClimbAvatar(userId, avatarId)

      const backup = await repository.exportAll(userId)
      expect(backup.version, avatarId).toBe(CURRENT_BACKUP_VERSION)
      expect(backup.climbAvatar?.avatarId, avatarId).toBe(avatarId)
      expect(validateBackup(backup).ok, avatarId).toBe(true)

      await repository.clearAll()
      await repository.importAll(JSON.parse(JSON.stringify(backup)) as never)
      expect((await repository.getClimbAvatar(userId))?.avatarId, avatarId).toBe(avatarId)
      expect((await repository.getClimbChallenge(userId))?.startedDate, avatarId).toBe('2026-08-01')
    }
  })

  it('【2026-09-14】女性版を足す前に作った控え（男性のアバター）も、同じアバターのまま戻る', async () => {
    const repository = new LocalHealthRepository()
    const userId = await seed(repository)
    const backup = await repository.exportAll(userId)
    // 女性版を足す前の版でも、控えの形は同じ（version 6・id は 'active' のまま）
    const before = {
      ...backup,
      climbAvatar: { userId, avatarId: 'active', updatedAt: '2026-09-10T00:00:00.000Z' },
    }

    await repository.clearAll()
    await repository.importAll(before as never)
    expect((await repository.getClimbAvatar(userId))?.avatarId).toBe('active')
  })
})

describe('【2026-09-14】8 人のアバター', () => {
  it('女性版を足す前に保存してあった男性のアバターは、書き換えずにそのまま読める', async () => {
    await buildV5Database()
    const db = await getDB()
    // 女性版を足す前の版で保存された行（この形のまま残っている）
    const saved = { userId: USER_ID, avatarId: 'casual' as AvatarId, updatedAt: '2026-09-12T00:00:00.000Z' }
    await db.put('climbAvatars', saved)
    await closeDB()

    const repository = new LocalHealthRepository()
    expect(await repository.getClimbAvatar(USER_ID)).toEqual(saved)
    await closeDB()
    // 読んだだけで、更新日も含めて 1 文字も変わらない
    expect(await avatarRows()).toEqual([saved])
  })

  it('【最重要】8 人すべてを順に選んでも、既存 12 store は完全に一致したまま', async () => {
    await buildV5Database()
    await closeDB()
    await getDB()
    await closeDB()
    const before = await readStores()

    const repository = new LocalHealthRepository()
    for (const avatarId of [
      'natural',
      'active',
      'casual',
      'outdoor',
      'female-natural',
      'female-active',
      'female-casual',
      'female-outdoor',
    ] as const) {
      await repository.saveClimbAvatar(USER_ID, avatarId)
      expect((await repository.getClimbAvatar(USER_ID))?.avatarId).toBe(avatarId)
    }
    await closeDB()

    expect(await readStores()).toEqual(before)
    expect(await avatarRows()).toHaveLength(1)
  })
})

describe('アバターと控え（こわれた値）', () => {
  async function seed(repository: LocalHealthRepository): Promise<string> {
    const profile = await repository.setupNewUser({
      displayName: 'テストさん',
      goal: null,
      periodTrackingEnabled: false,
      createDefaultRewards: true,
    })
    await repository.saveDayRecord(profile.id, {
      date: '2026-08-10',
      activityMinutes: { walking: 30, trampoline: 0, dumbbell: 0 },
      walkingMinutes: 30,
      trampolineMinutes: 0,
      dumbbellMinutes: 0,
      ateSweets: false,
      condition: null,
      hasPain: false,
      painNote: '',
      memo: '',
      weight: null,
      isLightMode: false,
    } as never)
    await repository.startClimbChallenge(profile.id, '2026-08-01')
    return profile.id
  }

  it('控えのアバターが知らない値でも、控え全体は読み込める（アバターだけ無視）', async () => {
    const repository = new LocalHealthRepository()
    const userId = await seed(repository)
    const backup = await repository.exportAll(userId)
    const broken = {
      ...backup,
      climbAvatar: { userId, avatarId: 'dragon', updatedAt: 'x' },
    }

    expect(validateBackup(broken).ok).toBe(true)

    await repository.clearAll()
    await repository.importAll(broken as never)

    expect(await repository.getClimbAvatar(userId)).toBeNull()
    expect((await repository.listDayRecords(userId)).length).toBe(1)
    expect((await repository.getClimbChallenge(userId))?.startedDate).toBe('2026-08-01')
  })
})
