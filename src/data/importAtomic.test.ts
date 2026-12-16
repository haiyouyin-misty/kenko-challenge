/**
 * 控えの読み込みは「すべて入る」か「1 件も変わらない」かのどちらか。
 *
 * 途中で失敗したのに一部だけ書き換わると、本人は「読み込めなかった」と思ったまま、
 * いまの記録が古い控えの内容に変わってしまう。
 *
 * 15 の保存庫を 1 行ずつ比べる。使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteDB, openDB } from 'idb'
import { closeDB, DB_NAME, getDB, type HealthDB, type HealthDBSchema } from './db'
import { LocalHealthRepository, localRepository } from './localRepository'
import { validateBackup, type BackupData } from './repository'
import { createEmptyDayRecordInput } from '@/domain/types'

const USER = 'user-now'
const AT = '2026-08-01T00:00:00.000Z'
let second: HealthDB | null = null

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
})

afterEach(async () => {
  vi.restoreAllMocks()
  second?.close()
  second = null
  await closeDB()
})

/** 15 の保存庫の中身をそのまま控える */
async function snapshot(): Promise<Record<string, string[]>> {
  const db = await getDB()
  const out: Record<string, string[]> = {}
  for (const store of Array.from(db.objectStoreNames)) {
    out[store] = (await db.getAll(store)).map((row) => JSON.stringify(row)).sort()
  }
  return out
}

async function setUpNow() {
  await localRepository.saveProfile({
    id: USER,
    displayName: 'いまの人',
    createdAt: AT,
    updatedAt: AT,
  })
  for (const date of ['2026-08-10', '2026-08-11', '2026-08-12']) {
    await localRepository.saveDayRecord(USER, {
      ...createEmptyDayRecordInput(date),
      activityMinutes: { walking: 30, trampoline: 0, dumbbell: 0 },
      walkingMinutes: 30,
      memo: 'いまのメモ',
    })
  }
}

/** いまと同じ人の控え。すべての保存庫の中身が、いまと違う */
async function backupWithEverythingChanged(): Promise<BackupData> {
  const now = await localRepository.exportAll(USER)
  const stamps = { createdAt: AT, updatedAt: AT }
  return {
    ...now,
    profile: { id: USER, displayName: '控えの名前', ...stamps },
    dayRecords: now.dayRecords.map((record) => ({
      ...record,
      activityMinutes: { ...record.activityMinutes, walking: 10 },
      walkingMinutes: 10,
      memo: '控えのメモ',
    })),
    goalEvents: [
      {
        id: 'g1',
        userId: USER,
        title: '控えの目標',
        date: '2026-10-01',
        type: 'other',
        memo: '',
        isPrimary: true,
        ...stamps,
      },
    ],
    periodRecords: [
      {
        id: 'p1',
        userId: USER,
        startDate: '2026-08-01',
        endDate: null,
        cycleLengthDays: null,
        symptoms: [],
        memo: '',
        ...stamps,
      },
    ],
    rewards: [
      {
        id: 'r1',
        userId: USER,
        title: '控えのごほうび',
        requiredPoints: 50,
        description: '',
        redeemed: false,
        redeemedAt: null,
        ...stamps,
      },
    ],
    activitySettings: (now.activitySettings ?? []).map((activity) => ({
      ...activity,
      targetMinutes: 15,
    })),
    appSettings: {
      id: 's1',
      userId: USER,
      periodTrackingEnabled: true,
      onboardingCompleted: true,
      updatedAt: AT,
    },
    workLogs: [{ id: 'w1', userId: USER, date: '2026-08-12', minutes: 60, ...stamps }],
    climbChallenge: {
      userId: USER,
      startedDate: '2026-08-10',
      startedAt: AT,
      updatedAt: AT,
    },
    climbAvatar: { userId: USER, avatarId: 'female-natural', updatedAt: AT },
    personNames: [{ personId: 'son', displayName: '控え2', updatedAt: AT }],
    personRecords: [
      {
        id: 'q1',
        personId: 'son',
        date: '2026-08-12',
        pushUps: 5,
        sitUps: 0,
        gripReps: 0,
        workMinutes: 0,
        ...stamps,
      },
    ],
  } as BackupData
}

/** 控えの読み込みが書き込む保存庫（ポイントとバッジは、記録から作り直すので別に確かめる） */
const STORES = [
  'profiles',
  'appSettings',
  'dayRecords',
  'goalEvents',
  'periodRecords',
  'rewards',
  'activitySettings',
  'workLogs',
  'climbChallenges',
  'climbAvatars',
  'personNames',
  'personRecords',
] as const

/** 決めた保存庫への書き込みだけを、ブラウザが断ったことにする */
function refuseWritesTo(name: string, errorName = 'DataError') {
  const refuse = (store: IDBObjectStore) => {
    if (store.name === name) throw new DOMException('架空の失敗', errorName)
  }
  const { put, add } = IDBObjectStore.prototype
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
    this: IDBObjectStore,
    ...args
  ) {
    refuse(this)
    return put.apply(this, args)
  })
  vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (
    this: IDBObjectStore,
    ...args
  ) {
    refuse(this)
    return add.apply(this, args)
  })
}

describe('控えの読み込みが途中で失敗したら、1 件も変わらない', () => {
  it.each(STORES)('%s への書き込みが断られる', async (name) => {
    await setUpNow()
    const backup = await backupWithEverythingChanged()
    const before = await snapshot()

    refuseWritesTo(name)
    await expect(localRepository.importAll(backup)).rejects.toThrow()
    vi.restoreAllMocks()

    expect(await snapshot()).toEqual(before)
  })

  it('最後のポイントの付け直しで失敗しても、記録は変わらない', async () => {
    await setUpNow()
    const backup = await backupWithEverythingChanged()
    const before = await snapshot()

    refuseWritesTo('pointTransactions', 'QuotaExceededError')
    // 控えの中身では 30分に届く日が減るので、付け直しが必ず起きるようにする
    backup.dayRecords[0] = {
      ...backup.dayRecords[0],
      activityMinutes: { walking: 0, trampoline: 30, dumbbell: 0 },
    }
    await expect(localRepository.importAll(backup)).rejects.toThrow()
    vi.restoreAllMocks()

    expect(await snapshot()).toEqual(before)
  })

  it('失敗した読み込みと重なった、別のタブの正常な保存は残る', async () => {
    await setUpNow()
    const backup = await backupWithEverythingChanged()
    second = await openDB<HealthDBSchema>(DB_NAME)
    const otherTab = new LocalHealthRepository(async () => second as HealthDB)

    refuseWritesTo('personRecords')
    const failed = expect(localRepository.importAll(backup)).rejects.toThrow()
    const saved = otherTab.saveDayRecord(USER, {
      ...createEmptyDayRecordInput('2026-08-15'),
      activityMinutes: { walking: 0, trampoline: 30, dumbbell: 0 },
      trampolineMinutes: 30,
    })
    await Promise.all([failed, saved])
    vi.restoreAllMocks()

    const days = await (await getDB()).getAll('dayRecords')
    const minutes = days.map((record) => [
      record.date,
      record.activityMinutes?.walking,
      record.activityMinutes?.trampoline,
    ])
    expect(minutes.sort()).toEqual([
      ['2026-08-10', 30, 0],
      ['2026-08-11', 30, 0],
      ['2026-08-12', 30, 0],
      ['2026-08-15', 0, 30],
    ])
  })

  it('成功したときは、すべて控えの内容になる', async () => {
    await setUpNow()
    await localRepository.importAll(await backupWithEverythingChanged())

    const db = await getDB()
    expect((await db.getAll('dayRecords')).map((record) => record.memo)).toEqual([
      '控えのメモ',
      '控えのメモ',
      '控えのメモ',
    ])
    expect((await db.getAll('profiles'))[0].displayName).toBe('控えの名前')
    for (const store of STORES) {
      expect((await db.getAll(store)).length, store).toBeGreaterThan(0)
    }
  })

  it('同じ人の控えは、記録が少なくても読み込む（意図した上書き）。控えに無い日は残る', async () => {
    await setUpNow()
    const backup = await localRepository.exportAll(USER)
    backup.dayRecords = backup.dayRecords
      .filter((record) => record.date === '2026-08-10')
      .map((record) => ({ ...record, memo: '控えのメモ' }))
    await localRepository.importAll(backup)

    const days = await localRepository.listDayRecords(USER)
    expect(days.map((record) => [record.date, record.memo])).toEqual([
      ['2026-08-10', '控えのメモ'],
      ['2026-08-11', 'いまのメモ'],
      ['2026-08-12', 'いまのメモ'],
    ])
  })
})

describe('鍵の無い行がある控えは、書き始める前に断る', () => {
  it.each<[string, Record<string, unknown>]>([
    [
      '目標に id が無い',
      { goalEvents: [{ userId: USER, title: 'x', date: '2026-10-01' }] },
    ],
    ['目標の行が空', { goalEvents: [null] }],
    [
      'からだの記録に id が無い',
      { periodRecords: [{ userId: USER, startDate: '2026-08-01' }] },
    ],
    ['画面の設定に利用者が無い', { appSettings: { id: 's1' } }],
    ['通知の設定に利用者が無い', { notificationSettings: { id: 'n1' } }],
  ])('%s', async (_name, broken) => {
    await setUpNow()
    const backup = { ...(await backupWithEverythingChanged()), ...broken }

    // 実際の控えと同じように、いちど文字にしてから調べる
    expect(validateBackup(JSON.parse(JSON.stringify(backup)))).toEqual({
      ok: false,
      message: 'この控えは一部がこわれているようです',
    })
  })
})
