/**
 * 運動の時間ボタンの保存（`removeIfEmpty`）で、空になった日だけを消す（2026-12-14）。
 *
 * 画面からの確かめは `src/app/cancelActivityRecord.test.tsx`。
 * ここでは保存庫の層で、**消してよいのは運動ボタンが作った日が本当に空に戻ったときだけ** であることを、
 * 項目を 1 つずつ変えて確かめる。目印（`createdByActivityButton`）の付け外し・
 * 目印の無い記録・控えの書き出しと読み込みも確かめる。使うデータはすべて架空。
 */

import { deleteDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDB, DB_NAME, getDB } from './db'
import { LocalHealthRepository } from './localRepository'
import { isEmptyDayRecord } from '@/domain/achievement'
import { createEmptyDayRecordInput } from '@/domain/types'
import type { DayRecordInput } from '@/domain/types'
import type { BusinessDate } from '@/domain/date'

/** 2026-08-05(水) 12:00 JST */
const FIXED_NOW = new Date('2026-08-05T03:00:00.000Z')
const DAY: BusinessDate = '2026-08-05'
const NO_MINUTES = { walking: 0, trampoline: 0, dumbbell: 0 }

let repo: LocalHealthRepository

function input(overrides: Partial<DayRecordInput> = {}): DayRecordInput {
  return { ...createEmptyDayRecordInput(DAY), activityMinutes: NO_MINUTES, ...overrides }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(FIXED_NOW)
  await closeDB()
  await deleteDB(DB_NAME)
  repo = new LocalHealthRepository()
})

afterEach(async () => {
  await closeDB()
  vi.useRealTimers()
})

async function setupUser() {
  return repo.setupNewUser({
    displayName: 'テストさん',
    periodTrackingEnabled: false,
    createDefaultRewards: false,
  })
}

async function storedDays() {
  const db = await getDB()
  return db.getAll('dayRecords')
}

describe('isEmptyDayRecord（空かどうかの判定）', () => {
  it('何も入っていない日は空。目標時間の控えだけあっても空', () => {
    expect(isEmptyDayRecord(input())).toBe(true)
    expect(isEmptyDayRecord(input({ activityTargets: { walking: 30 } }))).toBe(true)
  })

  it.each<[string, Partial<DayRecordInput>]>([
    ['運動（最初の 3 種目）', { activityMinutes: { ...NO_MINUTES, dumbbell: 10 } }],
    ['自分で足した運動・消した運動', { activityMinutes: { ...NO_MINUTES, 'custom-x': 5 } }],
    ['甘いもの「食べた」', { ateSweets: true }],
    ['体調', { condition: 'good' }],
    ['痛み・違和感', { hasPain: true }],
    ['痛みのメモ', { painNote: 'ひざ' }],
    ['メモ', { memo: '架空のメモ' }],
    ['メモ（空白だけ）', { memo: ' ' }],
    ['体重', { weight: 55.5 }],
    ['おやすみ', { isLightMode: true }],
  ])('%s が入っていれば空ではない', (_label, overrides) => {
    expect(isEmptyDayRecord(input(overrides))).toBe(false)
  })

  it('分数の表に無い古い記録は、古い欄の分数を見る', () => {
    expect(
      isEmptyDayRecord({ ...input(), activityMinutes: undefined, walkingMinutes: 20 }),
    ).toBe(false)
  })
})

/** 運動の時間ボタンと同じ保存（`removeIfEmpty`）で、その日の運動を記録する */
async function recordByButton(userId: string, date: BusinessDate = DAY) {
  await repo.saveDayRecord(
    userId,
    { ...input({ activityMinutes: { ...NO_MINUTES, walking: 30 } }), date },
    { removeIfEmpty: true },
  )
}

describe('saveDayRecord の removeIfEmpty', () => {
  it('運動ボタンで記録した日を 0 分に戻すと、その日の記録が消える', async () => {
    const profile = await setupUser()
    await recordByButton(profile.id)
    expect(await storedDays()).toHaveLength(1)

    const result = await repo.saveDayRecord(profile.id, input(), { removeIfEmpty: true })

    expect(await storedDays()).toHaveLength(0)
    expect(result.totalPoints).toBe(0)
    expect(result.todayPoints).toBe(0)
    expect(result.earnedTransactions).toEqual([])
  })

  it('記録の無い日に 0 分を保存しても、空の記録を作らない（エラーにもしない）', async () => {
    const profile = await setupUser()
    await expect(
      repo.saveDayRecord(profile.id, input(), { removeIfEmpty: true }),
    ).resolves.toBeDefined()
    expect(await storedDays()).toHaveLength(0)
  })

  it.each<[string, Partial<DayRecordInput>]>([
    ['ほかの運動', { activityMinutes: { ...NO_MINUTES, trampoline: 30 } }],
    ['甘いもの「食べた」', { ateSweets: true }],
    ['体調', { condition: 'tired' }],
    ['痛み・違和感', { hasPain: true, painNote: 'ひざ' }],
    ['メモ', { memo: '架空のメモ' }],
    ['体重', { weight: 55.5 }],
    ['おやすみ', { isLightMode: true }],
  ])('%s が残っている日は消さない（中身もそのまま）', async (_label, kept) => {
    const profile = await setupUser()
    await repo.saveDayRecord(
      profile.id,
      input({ ...kept, activityMinutes: { ...NO_MINUTES, ...kept.activityMinutes, walking: 30 } }),
    )

    // 画面と同じく、保存されている中身に運動の分数だけを重ねて渡す
    const stored = (await storedDays())[0]
    await repo.saveDayRecord(
      profile.id,
      { ...stored, activityMinutes: { ...stored.activityMinutes, walking: 0 } },
      { removeIfEmpty: true },
    )

    const days = await storedDays()
    expect(days).toHaveLength(1)
    const { activityMinutes: keptMinutes, ...keptFields } = kept
    expect(days[0]).toMatchObject(keptFields)
    expect(days[0].activityMinutes?.walking).toBe(0)
    if (keptMinutes) expect(days[0].activityMinutes).toMatchObject(keptMinutes)
  })

  it('removeIfEmpty を付けない保存（「今日を記録する」など）は、これまでどおり空でも残す', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, input())
    expect(await storedDays()).toHaveLength(1)
  })

  it('ほかの日の記録には触れない', async () => {
    const profile = await setupUser()
    await recordByButton(profile.id, '2026-08-04')
    await recordByButton(profile.id)
    const before = (await storedDays()).filter((d) => d.date !== DAY)

    await repo.saveDayRecord(profile.id, input(), { removeIfEmpty: true })

    expect(await storedDays()).toEqual(before)
  })

  it('消した日は控え（書き出し）にも入らず、控えを読み込み直しても戻らない', async () => {
    const profile = await setupUser()
    await recordByButton(profile.id)
    await repo.saveDayRecord(profile.id, input(), { removeIfEmpty: true })

    const backup = await repo.exportAll(profile.id)
    expect(backup.dayRecords).toHaveLength(0)

    await repo.importAll(backup)
    expect(await storedDays()).toHaveLength(0)
  })
})

describe('消してよいのは、運動ボタンが作った日だけ（目印 createdByActivityButton）', () => {
  it('運動ボタンが記録の無い日に作った記録にだけ目印が付く', async () => {
    const profile = await setupUser()
    await recordByButton(profile.id)
    await repo.saveDayRecord(profile.id, { ...input(), date: '2026-08-04' })

    const days = await storedDays()
    expect(days.find((d) => d.date === DAY)?.createdByActivityButton).toBe(true)
    expect(days.find((d) => d.date === '2026-08-04')?.createdByActivityButton).toBeUndefined()
  })

  it('本人が保存した日（removeIfEmpty なし）は、中身が空でも 0 分に戻して消さない', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, input()) // 甘いもの「食べていない」だけ
    await repo.saveDayRecord(
      profile.id,
      input({ activityMinutes: { ...NO_MINUTES, walking: 30 } }),
      { removeIfEmpty: true },
    )
    await repo.saveDayRecord(profile.id, input(), { removeIfEmpty: true })

    const days = await storedDays()
    expect(days).toHaveLength(1)
    expect(days[0].createdByActivityButton).toBeUndefined()
  })

  it('運動ボタンで作ったあとに本人が保存すると、目印が外れて消さなくなる', async () => {
    const profile = await setupUser()
    await recordByButton(profile.id)
    await repo.saveDayRecord(profile.id, input({ activityMinutes: { ...NO_MINUTES, walking: 30 } }))
    expect((await storedDays())[0].createdByActivityButton).toBeUndefined()

    await repo.saveDayRecord(profile.id, input(), { removeIfEmpty: true })
    expect(await storedDays()).toHaveLength(1)
  })

  it('運動ボタンを続けて押しても目印は残り、最後に空へ戻せば消える', async () => {
    const profile = await setupUser()
    await recordByButton(profile.id)
    await repo.saveDayRecord(
      profile.id,
      input({ activityMinutes: { ...NO_MINUTES, walking: 30, trampoline: 20 } }),
      { removeIfEmpty: true },
    )
    expect((await storedDays())[0].createdByActivityButton).toBe(true)

    await repo.saveDayRecord(
      profile.id,
      input({ activityMinutes: { ...NO_MINUTES, trampoline: 20 } }),
      { removeIfEmpty: true },
    )
    expect(await storedDays()).toHaveLength(1)
    await repo.saveDayRecord(profile.id, input(), { removeIfEmpty: true })
    expect(await storedDays()).toHaveLength(0)
  })

  it.each<[string, unknown]>([
    ['目印の欄が無い（これまでの記録）', undefined],
    ['false', false],
    ['文字列の "true"（こわれた値）', 'true'],
    ['数値の 1（こわれた値）', 1],
  ])('目印が %s の空の記録は消さない', async (_label, flag) => {
    const profile = await setupUser()
    const db = await getDB()
    const record = {
      ...input(),
      id: 'legacy-day',
      userId: profile.id,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      ...(flag === undefined ? {} : { createdByActivityButton: flag }),
    }
    await db.put('dayRecords', record as never)

    await repo.saveDayRecord(
      profile.id,
      input({ activityMinutes: { ...NO_MINUTES, walking: 30 } }),
      { removeIfEmpty: true },
    )
    await repo.saveDayRecord(profile.id, input(), { removeIfEmpty: true })

    const days = await storedDays()
    expect(days).toHaveLength(1)
    expect(days[0].id).toBe('legacy-day')
  })

  it('控えに目印が入り、読み込み直しても同じ扱いになる（運動ボタンの日は消え、本人の日は残る）', async () => {
    const profile = await setupUser()
    await recordByButton(profile.id) // 2026-08-05: 運動ボタンで作った
    await repo.saveDayRecord(profile.id, { ...input(), date: '2026-08-04' }) // 本人が保存

    const backup = await repo.exportAll(profile.id)
    expect(backup.dayRecords.find((d) => d.date === DAY)?.createdByActivityButton).toBe(true)

    await closeDB()
    await deleteDB(DB_NAME)
    repo = new LocalHealthRepository()
    await repo.importAll(backup)
    expect(await storedDays()).toHaveLength(2)

    for (const date of [DAY, '2026-08-04'] as const) {
      await repo.saveDayRecord(
        profile.id,
        { ...input({ activityMinutes: { ...NO_MINUTES, walking: 30 } }), date },
        { removeIfEmpty: true },
      )
      await repo.saveDayRecord(profile.id, { ...input(), date }, { removeIfEmpty: true })
    }

    expect((await storedDays()).map((d) => d.date)).toEqual(['2026-08-04'])
  })

  it('目印の無い古い控え（これまでの版で書き出したもの）を読み込んでも、空の日を消さない', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, input())
    const backup = await repo.exportAll(profile.id)
    expect(backup.dayRecords[0]).not.toHaveProperty('createdByActivityButton')

    await closeDB()
    await deleteDB(DB_NAME)
    repo = new LocalHealthRepository()
    await repo.importAll(backup)

    await repo.saveDayRecord(
      profile.id,
      input({ activityMinutes: { ...NO_MINUTES, walking: 30 } }),
      { removeIfEmpty: true },
    )
    await repo.saveDayRecord(profile.id, input(), { removeIfEmpty: true })
    expect(await storedDays()).toHaveLength(1)
  })
})
