/**
 * v6 → v7 の移行テスト。**2 人分のカレンダーでいちばん重要なテスト。**
 *
 * ── 何を守るのか ────────────────────────────────
 * 母の端末には **すでに v6 のデータベースがある**（記録・ポイント・バッジ・
 * ごほうび・作業時間・登山・アバターが入っている）。
 * 2 人分のカレンダーを入れた版を開いた瞬間に、v7 への移行が走る。
 *
 * 今回の移行でやってよいのは
 *
 *   「2 人分のカレンダーの入れ物（personNames / personRecords）を作ること」
 *
 * **だけ**。既存の 13 store は 1 件も読まない・書かない・消さない。
 *
 * さらに、
 *   ・名前を変えても
 *   ・2 人目の記録（腕立て・腹筋・握力・作業時間）を足しても・直しても・消しても
 * 既存の 13 store が 1 バイトも変わらないことを確かめる。
 *
 * ⚠️ 既存の記録に `personId` を書き足すような移行は **しない**。
 * 1 人目の記録はこれまでの `dayRecords` のままで、2 人目だけ別の入れ物に持つ。
 * ⚠️ 2 人目の作業時間は `workLogs`（1 人目のもの）に **入れない**。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切書かない。
 */

import { openDB, deleteDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDB, DB_NAME, DB_VERSION, getDB } from './db'
import { LocalHealthRepository } from './localRepository'
import { validateBackup } from './repository'
import {
  DEFAULT_PERSON_NAMES,
  EMPTY_PERSON_DAY,
  FIRST_PERSON_ID,
  PERSON_COUNT_MAX,
  PERSON_WORK_MINUTES_MAX,
  SECOND_PERSON_ID,
  type PersonId,
} from '@/domain/person'

const USER_ID = 'v6-user-1'

/** 移行と 2 人分カレンダーの操作で、1 バイトも変わってはいけない store（v6 までの全部） */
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
  'climbAvatars',
] as const

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
})

afterEach(async () => {
  await closeDB()
})

/**
 * v6 の形のデータベースを、実際に作る。
 * `DB_VERSION` は今 7 なので、**バージョン 6 を明示して開く**。
 * 13 store すべてに中身を入れる（空だと「変わっていない」の検査が空振りする）。
 */
async function buildV6Database(): Promise<void> {
  const db = await openDB(DB_NAME, 6, {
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
      raw.createObjectStore('climbAvatars', { keyPath: 'userId' })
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
  await db.put('climbChallenges', {
    userId: USER_ID,
    startedDate: '2026-09-01',
    startedAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
  })
  await db.put('climbAvatars', {
    userId: USER_ID,
    avatarId: 'outdoor',
    updatedAt: '2026-09-14T00:00:00.000Z',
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

async function personRows(store: 'personNames' | 'personRecords'): Promise<unknown[]> {
  const db = await openDB(DB_NAME)
  const rows = db.objectStoreNames.contains(store)
    ? ((await db.getAll(store)) as unknown[])
    : []
  db.close()
  return rows
}

describe('v6 → v7 の移行', () => {
  it('前提: 守るべき 13 store すべてに中身が入っている（検査が空振りしない）', async () => {
    await buildV6Database()
    const before = await readStores(6)
    for (const name of PROTECTED_STORES) {
      expect(before[name]!.length, `${name} が空`).toBeGreaterThan(0)
    }
  })

  it('2 人分のカレンダーの入れ物ができ、版が最新になる', async () => {
    await buildV6Database()
    const db = await getDB()
    expect(db.version).toBe(DB_VERSION)
    expect(DB_VERSION).toBe(7)
    expect([...db.objectStoreNames]).toContain('personNames')
    expect([...db.objectStoreNames]).toContain('personRecords')
  })

  it('【最重要】移行の前と後で、既存 13 store が完全に一致する', async () => {
    await buildV6Database()
    const before = await readStores(6)

    await closeDB()
    await getDB()
    await closeDB()

    expect(await readStores()).toEqual(before)
  })

  it('移行しただけでは、名前の行も 2 人目の記録も作らない', async () => {
    await buildV6Database()
    await closeDB()
    await getDB()
    await closeDB()

    expect(await personRows('personNames')).toEqual([])
    expect(await personRows('personRecords')).toEqual([])
  })

  it('保存していなくても、名前は既定（母 / 息子）として読める（行は作らない）', async () => {
    await buildV6Database()
    const repository = new LocalHealthRepository()
    const names = await repository.listPersonNames()
    expect(names.map((row) => [row.personId, row.displayName])).toEqual([
      ['mother', '母'],
      ['son', '息子'],
    ])
    await closeDB()
    expect(await personRows('personNames')).toEqual([])
  })

  it('【最重要】名前を変えても、2 人目の 4 項目を書いても、既存 13 store は完全に一致したまま', async () => {
    await buildV6Database()
    await closeDB()
    await getDB()
    await closeDB()
    const before = await readStores()

    const repository = new LocalHealthRepository()
    await repository.savePersonName(FIRST_PERSON_ID, 'サンプル花子')
    await repository.savePersonName(SECOND_PERSON_ID, '太郎')
    await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-20', {
      pushUps: 30,
      sitUps: 20,
      gripReps: 50,
      workMinutes: 420,
    })
    await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-20', { pushUps: 50 })
    await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-21', { sitUps: 30 })
    await repository.deletePersonRecord(SECOND_PERSON_ID, '2026-09-21')
    await closeDB()

    expect(await readStores(), '2 人目の操作で既存の store が変わった').toEqual(before)

    // 登山の開始日（登った高さの土台）も、そのまま
    expect((before.climbChallenges as { startedDate: string }[])[0]?.startedDate).toBe(
      '2026-09-01',
    )
  })

  it('1 人目の記録（dayRecords）には、2 人目の入れ物から 1 件も足さない', async () => {
    await buildV6Database()
    const repository = new LocalHealthRepository()
    await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-20', { pushUps: 30 })
    await closeDB()

    const stores = await readStores()
    expect(stores.dayRecords).toHaveLength(3)
    for (const row of stores.dayRecords as { userId: string }[]) {
      expect(row.userId).toBe(USER_ID)
    }
    // 2 人目のぶんは、新しい入れ物にだけ入る
    expect(await personRows('personRecords')).toHaveLength(1)
  })

  it('【P0】1 人目や、知らない持ち主では保存しない（既定の人へ倒さない）', async () => {
    await buildV6Database()
    const repository = new LocalHealthRepository()

    // 1 人目の記録は `dayRecords` が正本。こちらへは入れない
    await expect(
      repository.savePersonRecord(FIRST_PERSON_ID, '2026-09-20', { pushUps: 30 }),
    ).rejects.toThrow()

    // 知らない持ち主は、保存も読み出しも断る
    for (const bad of ['father', '', 'MOTHER', '太郎'] as unknown as PersonId[]) {
      await expect(
        repository.savePersonRecord(bad, '2026-09-20', { pushUps: 30 }),
      ).rejects.toThrow()
      await expect(repository.savePersonName(bad, '太郎')).rejects.toThrow()
      await expect(repository.listPersonRecords(bad)).rejects.toThrow()
    }

    await closeDB()
    expect(await personRows('personRecords')).toEqual([])
    expect(await personRows('personNames')).toEqual([])
  })

  it('4 項目とも 0 にすると「記録なし」として消える（空の行を残さない）', async () => {
    await buildV6Database()
    const repository = new LocalHealthRepository()
    await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-20', {
      pushUps: 30,
      workMinutes: 60,
    })
    expect(
      await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-20', EMPTY_PERSON_DAY),
    ).toBeNull()
    expect(await repository.getPersonRecord(SECOND_PERSON_ID, '2026-09-20')).toBeNull()
    await closeDB()
    expect(await personRows('personRecords')).toEqual([])
  })

  it('何も入っていない日を保存しても、行を作らない（空の記録を量産しない）', async () => {
    await buildV6Database()
    const repository = new LocalHealthRepository()
    for (const date of ['2026-09-18', '2026-09-19', '2026-09-20']) {
      expect(await repository.savePersonRecord(SECOND_PERSON_ID, date, EMPTY_PERSON_DAY)).toBeNull()
    }
    await closeDB()
    expect(await personRows('personRecords')).toEqual([])
  })

  it('1 日 1 件。同じ日を何度書き換えても 1 件のまま（id も変わらない）', async () => {
    await buildV6Database()
    const repository = new LocalHealthRepository()
    const first = await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-20', {
      pushUps: 30,
    })
    const second = await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-20', {
      pushUps: 50,
    })
    expect(second?.id).toBe(first?.id)
    expect(second?.pushUps).toBe(50)
    expect(second?.createdAt).toBe(first?.createdAt)
    await closeDB()
    expect(await personRows('personRecords')).toHaveLength(1)
  })

  it('こわれた行に書いても、余計な欄を持ち越さない（4 項目だけの行にする）', async () => {
    await buildV6Database()
    await closeDB()
    await getDB()
    await closeDB()

    // 4 項目とは違う形の行が入っていたとしても
    const raw = await openDB(DB_NAME)
    await raw.put('personRecords', {
      id: 'legacy-1',
      personId: SECOND_PERSON_ID,
      date: '2026-09-20',
      entries: [{ name: 'サッカー', minutes: 60 }],
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: '2026-09-01T00:00:00.000Z',
    } as never)
    raw.close()

    const repository = new LocalHealthRepository()
    // 画面では「記録なし」として読める（こわれた値を出さない）
    expect(await repository.getPersonRecord(SECOND_PERSON_ID, '2026-09-20')).toMatchObject(
      EMPTY_PERSON_DAY,
    )

    const saved = await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-20', {
      pushUps: 30,
    })
    expect(saved?.id).toBe('legacy-1')
    expect(saved?.createdAt).toBe('2026-09-01T00:00:00.000Z')
    await closeDB()

    const rows = (await personRows('personRecords')) as Record<string, unknown>[]
    expect(rows).toHaveLength(1)
    expect(Object.keys(rows[0]!).sort()).toEqual([
      'createdAt',
      'date',
      'gripReps',
      'id',
      'personId',
      'pushUps',
      'sitUps',
      'updatedAt',
      'workMinutes',
    ])
  })

  it('【TEST B】1 項目だけ直しても、ほかの 3 項目は消えない', async () => {
    await buildV6Database()
    const repository = new LocalHealthRepository()
    await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-20', {
      pushUps: 30,
      sitUps: 20,
      gripReps: 50,
      workMinutes: 420,
    })

    // 腕立てだけ直す
    const afterPushUps = await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-20', {
      pushUps: 45,
    })
    expect(afterPushUps).toMatchObject({
      pushUps: 45,
      sitUps: 20,
      gripReps: 50,
      workMinutes: 420,
    })

    // 作業時間だけ直す（回数は残る）
    const afterWork = await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-20', {
      workMinutes: 450,
    })
    expect(afterWork).toMatchObject({
      pushUps: 45,
      sitUps: 20,
      gripReps: 50,
      workMinutes: 450,
    })

    // 握力だけ 0 に（＝その項目だけ消す）
    const afterGrip = await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-20', {
      gripReps: 0,
    })
    expect(afterGrip).toMatchObject({
      pushUps: 45,
      sitUps: 20,
      gripReps: 0,
      workMinutes: 450,
    })

    // 読み直しても同じ
    expect(await repository.getPersonRecord(SECOND_PERSON_ID, '2026-09-20')).toEqual(afterGrip)
  })

  it('【TEST C】2 人目の作業時間を変えても、1 人目の作業時間（workLogs）は 1 件も変わらない', async () => {
    await buildV6Database()
    await closeDB()
    await getDB()
    await closeDB()
    const before = await readStores()

    const repository = new LocalHealthRepository()
    for (const minutes of [60, 420, 450, PERSON_WORK_MINUTES_MAX, 0]) {
      await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-01', {
        pushUps: 10,
        workMinutes: minutes,
      })
    }
    await closeDB()

    const after = await readStores()
    expect(after.workLogs).toEqual(before.workLogs)
    expect(after).toEqual(before)

    // 1 人目の 9/1 の作業時間は 420 分のまま（同じ日に 2 人目も入れている）
    const work = after.workLogs as { date: string; minutes: number }[]
    expect(work.find((row) => row.date === '2026-09-01')?.minutes).toBe(420)
  })

  it('【TEST D】2 人目の記録を消しても、1 人目は 1 件も変わらない', async () => {
    await buildV6Database()
    await closeDB()
    await getDB()
    await closeDB()
    const before = await readStores()

    const repository = new LocalHealthRepository()
    await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-01', {
      pushUps: 30,
      sitUps: 20,
      gripReps: 50,
      workMinutes: 420,
    })
    await repository.deletePersonRecord(SECOND_PERSON_ID, '2026-09-01')
    // 無い日を消しても落ちない
    await repository.deletePersonRecord(SECOND_PERSON_ID, '2026-09-02')
    await closeDB()

    expect(await readStores()).toEqual(before)
    expect(await personRows('personRecords')).toEqual([])
  })

  it('【TEST E】2 人目の記録を大量に入れても、1 人目は完全に一致したまま', async () => {
    await buildV6Database()
    await closeDB()
    await getDB()
    await closeDB()
    const before = await readStores()

    const repository = new LocalHealthRepository()
    for (let day = 1; day <= 28; day += 1) {
      const date = `2026-09-${String(day).padStart(2, '0')}`
      await repository.savePersonRecord(SECOND_PERSON_ID, date, {
        pushUps: day * 3,
        sitUps: day * 2,
        gripReps: day,
        workMinutes: (day % 9) * 60,
      })
    }
    // 上限いっぱいの値も入れてみる
    await repository.savePersonRecord(SECOND_PERSON_ID, '2026-10-01', {
      pushUps: PERSON_COUNT_MAX,
      sitUps: PERSON_COUNT_MAX,
      gripReps: PERSON_COUNT_MAX,
      workMinutes: PERSON_WORK_MINUTES_MAX,
    })
    await closeDB()

    expect(await readStores(), '2 人目を大量に入れて 1 人目が変わった').toEqual(before)
    // 作業時間 0 の日（day % 9 === 0）も回数があるので残る
    expect(await personRows('personRecords')).toHaveLength(29)
  })

  it('名前を何度変えても、2 人目の記録は 1 件も動かない', async () => {
    await buildV6Database()
    const repository = new LocalHealthRepository()
    const saved = await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-20', {
      pushUps: 30,
      workMinutes: 420,
    })

    await repository.savePersonName(SECOND_PERSON_ID, '太郎')
    await repository.savePersonName(SECOND_PERSON_ID, 'ゆうた')
    await repository.savePersonName(FIRST_PERSON_ID, 'ゆうた')

    const after = await repository.getPersonRecord(SECOND_PERSON_ID, '2026-09-20')
    expect(after).toEqual(saved)
  })
})

describe('2 人分のカレンダーと控え（バックアップ）', () => {
  async function seed(repository: LocalHealthRepository): Promise<string> {
    const profile = await repository.setupNewUser({
      displayName: 'テストさん',
      goal: null,
      periodTrackingEnabled: false,
      createDefaultRewards: true,
    })
    await repository.saveDayRecord(profile.id, {
      date: '2026-09-20',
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
    return profile.id
  }

  it('【TEST G】控えに 2 人の名前と 2 人目の 4 項目が入り、書き出し → まっさら → 読み込みで戻る', async () => {
    const repository = new LocalHealthRepository()
    const userId = await seed(repository)
    await repository.savePersonName(FIRST_PERSON_ID, 'サンプル花子')
    await repository.savePersonName(SECOND_PERSON_ID, '太郎')
    await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-20', {
      pushUps: 30,
      sitUps: 20,
      gripReps: 50,
      workMinutes: 450,
    })
    await repository.savePersonRecord(SECOND_PERSON_ID, '2026-09-19', { workMinutes: 420 })

    const backup = await repository.exportAll(userId)
    expect(backup.version).toBe(7)
    expect(backup.personNames?.map((row) => row.displayName)).toEqual(['サンプル花子', '太郎'])
    expect(backup.personRecords).toHaveLength(2)
    expect(validateBackup(backup).ok).toBe(true)

    const before = await repository.listPersonRecords(SECOND_PERSON_ID)

    await repository.clearAll()
    expect(await repository.listPersonRecords(SECOND_PERSON_ID)).toEqual([])

    await repository.importAll(JSON.parse(JSON.stringify(backup)))

    const names = await repository.listPersonNames()
    expect(names.map((row) => row.displayName)).toEqual(['サンプル花子', '太郎'])

    // 4 項目とも、戻したあとも一字一句同じ
    expect(await repository.listPersonRecords(SECOND_PERSON_ID)).toEqual(before)

    const full = await repository.getPersonRecord(SECOND_PERSON_ID, '2026-09-20')
    expect(full).toMatchObject({
      pushUps: 30,
      sitUps: 20,
      gripReps: 50,
      workMinutes: 450,
    })
    const workOnly = await repository.getPersonRecord(SECOND_PERSON_ID, '2026-09-19')
    expect(workOnly).toMatchObject({
      pushUps: 0,
      sitUps: 0,
      gripReps: 0,
      workMinutes: 420,
    })

    // 1 人目の記録も、そのまま戻る（混ざらない）
    const dayRecords = await repository.listDayRecords(userId)
    expect(dayRecords).toHaveLength(1)
    expect(dayRecords[0]?.date).toBe('2026-09-20')
    // 2 人目の作業時間は、1 人目の作業時間には入らない
    expect(await repository.listWorkLogs(userId)).toEqual([])
  })

  it('古い控え（v6・2 人分なし）を読んでも、名前は既定・2 人目は空のまま', async () => {
    const repository = new LocalHealthRepository()
    const userId = await seed(repository)
    const backup = await repository.exportAll(userId)
    const old = { ...backup, version: 6 } as Record<string, unknown>
    delete old.personNames
    delete old.personRecords

    expect(validateBackup(old).ok).toBe(true)

    await repository.clearAll()
    await repository.importAll(old as never)

    const names = await repository.listPersonNames()
    expect(names.map((row) => row.displayName)).toEqual([
      DEFAULT_PERSON_NAMES.mother,
      DEFAULT_PERSON_NAMES.son,
    ])
    expect(await repository.listPersonRecords(SECOND_PERSON_ID)).toEqual([])

    // 1 人目の記録は、これまでどおり完全に戻る
    expect(await repository.listDayRecords(userId)).toHaveLength(1)
    await closeDB()
    expect(await personRows('personNames')).toEqual([])
  })

  it('控えの中の 2 人分がこわれていても、控え全体は読み込める（こわれた行だけ無視）', async () => {
    const repository = new LocalHealthRepository()
    const userId = await seed(repository)
    const backup = await repository.exportAll(userId)
    const broken = {
      ...backup,
      personNames: [
        { personId: 'father', displayName: 'だれか', updatedAt: 'x' },
        { personId: 'son', displayName: '   ', updatedAt: 'x' },
      ],
      personRecords: [
        // 知らない持ち主
        { id: 'a', personId: 'father', date: '2026-09-20', pushUps: 30 },
        // 1 人目のぶんは入れない（dayRecords が正本）
        { id: 'b', personId: 'mother', date: '2026-09-20', pushUps: 30, workMinutes: 420 },
        // 日付がおかしい
        { id: 'c', personId: 'son', date: '2026-02-30', pushUps: 30 },
        // 中身がこわれている（4 項目とも 0 になるので「記録なし」）
        { id: 'd', personId: 'son', date: '2026-09-19', pushUps: 'サッカー' },
        // 前の版の形（「したこと」の並び）も、4 項目としては空
        {
          id: 'e',
          personId: 'son',
          date: '2026-09-17',
          entries: [{ name: 'サッカー', minutes: 60 }],
        },
        // 一部だけこわれている行は、**こわれた欄だけ 0** にして残す
        {
          id: 'f',
          personId: 'son',
          date: '2026-09-18',
          pushUps: 45,
          sitUps: -10,
          gripReps: 'あ',
          workMinutes: 99999,
        },
      ],
    }

    expect(validateBackup(broken).ok).toBe(true)

    await repository.clearAll()
    await repository.importAll(broken as never)

    // こわれた名前は既定に戻るだけ
    const names = await repository.listPersonNames()
    expect(names.map((row) => row.displayName)).toEqual([
      DEFAULT_PERSON_NAMES.mother,
      DEFAULT_PERSON_NAMES.son,
    ])

    const records = await repository.listPersonRecords(SECOND_PERSON_ID)
    expect(records.map((row) => row.date)).toEqual(['2026-09-18'])
    expect(records[0]).toMatchObject({
      pushUps: 45,
      sitUps: 0,
      gripReps: 0,
      workMinutes: PERSON_WORK_MINUTES_MAX,
    })

    // 1 人目の記録は道連れにならない
    expect(await repository.listDayRecords(userId)).toHaveLength(1)
    // 2 人目の作業時間が、1 人目の作業時間に混ざっていない
    expect(await repository.listWorkLogs(userId)).toEqual([])
  })
})
