/**
 * 記録の持ち主が、もう端末にいないとき（2026-12-17）。
 *
 * ── 起こりうる場面 ──────────────────────────────
 * タブを 2 つ開き、片方で「すべての記録を消す」（デモでは「架空のデータに戻す」）。
 * もう片方は、消す前の画面のまま。そこで運動を記録したり、控えを書き出したりする。
 *
 * ── 守ること ──────────────────────────────────
 * 1. 持ち主のいない行を 1 行も書かない。だれかの記録として当て推量で移しもしない
 * 2. 確かめてから書き終わるまでのあいだに、別のタブの「すべて消す」が入り込まない
 * 3. 読み込んでも戻せない控え（持ち主なし）を作らない。前の版で作られたものは、読み込む前に断る
 * 4. 記録の無い控え・古い版の控え・2 人目のカレンダー・持ち主がいるふつうのタブは、これまでどおり
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。画面の表示は `src/app/goneProfileTab.test.tsx`。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteDB, openDB } from 'idb'
import { closeDB, DB_NAME, getDB, type HealthDB, type HealthDBSchema } from './db'
import { LocalHealthRepository, localRepository } from './localRepository'
import { ProfileGoneError, validateBackup, type BackupData } from './repository'
import { DEFAULT_NOTIFICATION_SETTINGS } from '@/domain/types'

const TODAY = '2026-08-19'
const AT = '2026-08-01T00:00:00.000Z'

/** 消す前の画面が残っているタブ（別の接続） */
let oldTab: LocalHealthRepository
let connection: HealthDB | null = null
/** 消された人 */
let gone = ''

const setup = async (displayName: string) =>
  (
    await localRepository.setupNewUser({
      displayName,
      periodTrackingEnabled: false,
      createDefaultRewards: true,
      goal: { title: '架空の検診', date: '2026-10-01', type: 'healthCheckup' },
    })
  ).id

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  gone = await setup('消される人')
  await localRepository.saveDayRecord(gone, { date: '2026-08-10', activityMinutes: { walking: 30 } })
  connection = await openDB<HealthDBSchema>(DB_NAME)
  oldTab = new LocalHealthRepository(async () => connection as HealthDB)
})

afterEach(async () => {
  vi.restoreAllMocks()
  connection?.close()
  connection = null
  await closeDB()
})

async function snapshot(): Promise<Record<string, string[]>> {
  const db = await getDB()
  const out: Record<string, string[]> = {}
  for (const store of Array.from(db.objectStoreNames)) {
    out[store] = (await db.getAll(store)).map((row) => JSON.stringify(row)).sort()
  }
  return out
}

/** 持ち主のいない行の数（2 人目のカレンダーは端末に 1 つだけで、持ち主を持たない） */
async function orphanRows(): Promise<string[]> {
  const db = await getDB()
  const owners = new Set(await db.getAllKeys('profiles'))
  const out: string[] = []
  for (const store of Array.from(db.objectStoreNames)) {
    if (store === 'profiles' || store === 'personNames' || store === 'personRecords') continue
    for (const row of (await db.getAll(store)) as { userId: string }[]) {
      if (!owners.has(row.userId)) out.push(store)
    }
  }
  return out
}

type Action = (tab: LocalHealthRepository, userId: string) => Promise<unknown>

/** 人にひもづく書き込みのすべて */
const WRITES: [string, Action][] = [
  ['運動の記録', (tab, id) =>
    tab.saveDayRecord(id, { date: TODAY, activityMinutes: { walking: 30 } }, { removeIfEmpty: true })],
  ['くわしい記録', (tab, id) =>
    tab.saveDayRecord(id, { date: TODAY, memo: '架空のメモ', weight: 55.5 })],
  ['ポイントの付け直し', (tab, id) => tab.refreshPoints(id)],
  ['運動の一覧（最初の 3 種目の用意）', (tab, id) => tab.listActivities(id)],
  ['運動を足す', (tab, id) => tab.addActivity(id, { name: 'ヨガ', targetMinutes: 10 })],
  ['運動を変える', (tab, id) => tab.updateActivity('walking', { targetMinutes: 5 }, id)],
  ['運動を消す', (tab, id) => tab.archiveActivity('walking', id)],
  ['運動をもどす', (tab, id) => tab.restoreActivity('walking', id)],
  ['目標', (tab, id) =>
    tab.saveGoalEvent({
      id: 'g', userId: id, title: '架空の旅行', date: '2026-12-01', type: 'trip', memo: '',
      isPrimary: true, createdAt: AT, updatedAt: AT,
    })],
  ['ごほうび', (tab, id) =>
    tab.saveReward({
      id: 'r', userId: id, title: '架空のごほうび', requiredPoints: 10, description: '',
      redeemed: false, redeemedAt: null, createdAt: AT, updatedAt: AT,
    })],
  ['ごほうびの受け取り', (tab, id) =>
    tab.saveReward(
      {
        id: 'r', userId: id, title: '架空のごほうび', requiredPoints: 10, description: '',
        redeemed: true, redeemedAt: AT, createdAt: AT, updatedAt: AT,
      },
      ['redeemed', 'redeemedAt'],
    )],
  ['作業時間', (tab, id) => tab.saveWorkMinutes(id, TODAY, 60)],
  ['作業時間を 0 にする', (tab, id) => tab.saveWorkMinutes(id, TODAY, 0)],
  ['登山を始める', (tab, id) => tab.startClimbChallenge(id, TODAY)],
  ['アバター', (tab, id) => tab.saveClimbAvatar(id, 'female-natural')],
  ['からだの記録', (tab, id) =>
    tab.savePeriodRecord({
      id: 'p', userId: id, startDate: TODAY, endDate: null, cycleLengthDays: null, symptoms: [],
      memo: '', createdAt: AT, updatedAt: AT,
    })],
  ['画面の設定', (tab, id) =>
    tab.saveAppSettings({
      id: 's', userId: id, periodTrackingEnabled: true, onboardingCompleted: true, updatedAt: AT,
    })],
  ['通知の設定', (tab, id) =>
    tab.saveNotificationSettings({ id: 'n', userId: id, ...DEFAULT_NOTIFICATION_SETTINGS })],
]

describe('消す前の画面からの保存は、何も書かずに断る', () => {
  it.each(WRITES)('すべて消したあと: %s', async (_name, write) => {
    await localRepository.clearAll()
    await expect(write(oldTab, gone)).rejects.toBeInstanceOf(ProfileGoneError)
    expect(Object.values(await snapshot()).flat()).toEqual([])
  })

  it.each(WRITES)('別の人で始め直したあと: %s', async (_name, write) => {
    await localRepository.clearAll()
    const now = await setup('始め直した人')
    await localRepository.saveDayRecord(now, { date: TODAY, activityMinutes: { walking: 10 } })
    const before = await snapshot()

    await expect(write(oldTab, gone)).rejects.toBeInstanceOf(ProfileGoneError)
    // いまの人の記録・設定・ポイントも、1 行も変わらない
    expect(await snapshot()).toEqual(before)
    expect((await localRepository.getAnyProfile())?.id).toBe(now)
  })

  it('消したあとに、前の人の行を消す操作をしても、いまの人の行は残る', async () => {
    const reward = (await localRepository.listRewards(gone))[0]
    await localRepository.clearAll()
    await setup('始め直した人')
    const before = await snapshot()
    await oldTab.deleteReward(reward.id)
    expect(await snapshot()).toEqual(before)
  })
})

describe('確認と書き込みのあいだに、別のタブの「すべて消す」が入り込まない', () => {
  /** 少しずつずらして重ねる。どこで重なっても、持ち主のいない行は残らない */
  it.each(WRITES)('%s と「すべて消す」が重なる', async (_name, write) => {
    for (let delay = 0; delay < 12; delay += 1) {
      await localRepository.clearAll()
      const owner = await setup('消される人')
      const other = (async () => {
        for (let i = 0; i < delay; i += 1) await (await getDB()).count('profiles')
        await localRepository.clearAll()
      })()
      await Promise.allSettled([write(oldTab, owner), write(oldTab, owner), other])
      expect(await orphanRows(), `${delay} 回ずらしたとき`).toEqual([])
    }
  })

  it('「すべて消す」が途中で失敗したら、1 件も消えない', async () => {
    const before = await snapshot()
    const { clear } = IDBObjectStore.prototype
    vi.spyOn(IDBObjectStore.prototype, 'clear').mockImplementation(function (this: IDBObjectStore) {
      if (this.name === 'profiles') throw new DOMException('架空の失敗', 'UnknownError')
      return clear.call(this)
    })
    await expect(localRepository.clearAll()).rejects.toThrow('架空の失敗')
    vi.restoreAllMocks()
    expect(await snapshot()).toEqual(before)
  })
})

describe('書き出し', () => {
  it('持ち主がいなければ、控えを作らない。保存庫にも何も書かない', async () => {
    await localRepository.clearAll()
    await expect(oldTab.exportAll(gone)).rejects.toBeInstanceOf(ProfileGoneError)
    expect(Object.values(await snapshot()).flat()).toEqual([])
  })

  it('書き出しの途中で全部消されたときも、中身の欠けた控えを作らない', async () => {
    const { listPersonRecords } = oldTab
    vi.spyOn(oldTab, 'listPersonRecords').mockImplementation(async (personId) => {
      await localRepository.clearAll()
      return listPersonRecords.call(oldTab, personId)
    })
    await expect(oldTab.exportAll(gone)).rejects.toBeInstanceOf(ProfileGoneError)
  })

  it('記録が 1 日も無い人の控えは、これまでどおり書き出せて、読み込める', async () => {
    await localRepository.clearAll()
    const id = await setup('はじめたばかり')
    const backup = await localRepository.exportAll(id)
    expect(backup.profile?.id).toBe(id)
    expect(backup.dayRecords).toEqual([])
    expect(validateBackup(JSON.parse(JSON.stringify(backup))).ok).toBe(true)
    await localRepository.clearAll()
    expect(await localRepository.importAll(backup)).toEqual({ applied: true })
    expect((await localRepository.getAnyProfile())?.id).toBe(id)
  })
})

describe('持ち主の分からない控え', () => {
  let backup: BackupData
  beforeEach(async () => {
    backup = await localRepository.exportAll(gone)
  })
  const REFUSED =
    'この控えは、だれの記録かが分からないため、読み込みませんでした。いまの記録はそのままです。'

  it.each<[string, Partial<Record<keyof BackupData, unknown>>]>([
    ['持ち主が空（前の版の、消す前の画面から書き出したもの）', { profile: null }],
    ['持ち主の欄が無い', { profile: undefined }],
  ])('いまの版で、記録があるのに%s: 断る', (_name, change) => {
    expect(validateBackup({ ...backup, ...change })).toEqual({ ok: false, message: REFUSED })
  })

  it('いまの版で、1 日でも持ち主の違う記録が混ざっている: 断る', () => {
    const mixed = structuredClone(backup)
    mixed.dayRecords.push({ ...mixed.dayRecords[0], id: 'x', date: '2026-08-11', userId: 'だれか' })
    expect(validateBackup(mixed)).toEqual({ ok: false, message: REFUSED })
  })

  it.each([1, 2, 3, 4, 5, 6])('古い版（版 %i）は、持ち主が空でもこれまでどおり通す', (version) => {
    expect(validateBackup({ ...backup, version, profile: null }).ok).toBe(true)
    expect(validateBackup({ ...backup, version }).ok).toBe(true)
  })

  it('いまの版でも、記録が 1 日も無ければ通す（空の控え・2 人目のカレンダーだけの控え）', async () => {
    const empty = { ...backup, profile: null, dayRecords: [], pointTransactions: [] }
    expect(validateBackup(empty).ok).toBe(true)
    const person = {
      id: 'x', personId: 'son', date: TODAY, pushUps: 7, sitUps: 0, gripReps: 0, workMinutes: 0,
      createdAt: AT, updatedAt: AT,
    }
    const second = { version: 7, exportedAt: AT, profile: null, dayRecords: [], personRecords: [person] }
    const checked = validateBackup(second)
    if (!checked.ok) throw new Error(checked.message)
    expect(await localRepository.importAll(checked.data)).toEqual({ applied: true })
    expect((await localRepository.listPersonRecords('son')).map((r) => r.pushUps)).toEqual([7])
  })
})

describe('これまでどおりのこと', () => {
  it('2 人目のカレンダーは端末に 1 つだけなので、消したあとの画面からも保存できる', async () => {
    await localRepository.clearAll()
    const now = await setup('始め直した人')
    await oldTab.savePersonRecord('son', TODAY, { pushUps: 10 })
    await oldTab.savePersonName('son', '架空の2人目')
    expect((await localRepository.listPersonRecords('son')).map((r) => r.pushUps)).toEqual([10])
    // いまの人の控えに入るので、戻せなくなることも無い
    const backup = await localRepository.exportAll(now)
    expect(backup.personRecords).toHaveLength(1)
    expect(backup.personNames?.find((row) => row.personId === 'son')?.displayName).toBe('架空の2人目')
  })

  it('持ち主がいるふつうの 2 つのタブでは、どの保存もできて、別の欄は両方残る', async () => {
    for (const [name, write] of WRITES) {
      if (name === 'ごほうびの受け取り') continue // 行があるときだけの操作
      await write(oldTab, gone)
    }
    await Promise.all([
      localRepository.saveDayRecord(gone, { date: TODAY, activityMinutes: { trampoline: 30 } }),
      oldTab.saveDayRecord(gone, { date: TODAY, activityMinutes: { dumbbell: 30 } }),
    ])
    const record = await localRepository.getDayRecord(gone, TODAY)
    expect(record?.activityMinutes).toMatchObject({ walking: 30, trampoline: 30, dumbbell: 30 })
    expect(record?.memo).toBe('架空のメモ')
    expect(await orphanRows()).toEqual([])
  })
})
