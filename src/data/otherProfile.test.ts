/**
 * 別に始めた記録（＝持ち主の id が違う）の控えを読み込んだとき。
 *
 * ── 起こりうる場面 ──────────────────────────────
 * 新しいパソコンで「はじめる」を済ませてから控えを読み込む／
 * 一度消して始め直したあとに、前の控えを読み込む。
 * どちらも、同じ本人でも持ち主の id は別になる。
 *
 * ── 守ること ──────────────────────────────────
 * 1. 読み込んでも画面に出ない控えなら、何も変えない
 * 2. 読み込んで表示が切り替わっても、前の人の **運動の設定** は残る
 *    （最初の 3 種目の id は全員同じなので、気をつけないと上書きで消える）
 * 3. 前の人の画面が残っている別のタブは、いま表示している人の設定を変えない
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { closeDB, DB_NAME, getDB } from './db'
import { localRepository } from './localRepository'
import type { BackupData } from './repository'
import { createEmptyDayRecordInput } from '@/domain/types'

/** 「同じ記録日数なら、更新が新しい人を表示する」の確認に使う時刻（テストの今日は 2026-08-19） */
const OLDER = '2026-08-01T00:00:00.000Z'
const NEWER = '2026-08-25T00:00:00.000Z'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
})

afterEach(async () => {
  await closeDB()
})

/** 指定した月の 1 日から、日数ぶんだけ運動を記録する */
async function recordDays(userId: string, month: string, days: number, minutes: number) {
  for (let day = 1; day <= days; day += 1) {
    const date = `${month}-${String(day).padStart(2, '0')}`
    await localRepository.saveDayRecord(userId, {
      ...createEmptyDayRecordInput(date),
      activityMinutes: { walking: minutes, trampoline: 0, dumbbell: 0 },
      memo: `${month} のメモ`,
    })
  }
}

/** いま端末を使っている人。運動の名前・目標・並びを、自分に合わせて変えてある */
async function startNow(days: number): Promise<string> {
  const { id } = await localRepository.setupNewUser({
    displayName: 'いまの人',
    periodTrackingEnabled: false,
    createDefaultRewards: true,
    goal: null,
  })
  await localRepository.updateActivity('walking', { name: '朝の散歩', targetMinutes: 20 })
  await localRepository.archiveActivity('dumbbell')
  await localRepository.addActivity(id, { name: 'ヨガ', targetMinutes: 15 })
  await localRepository.savePersonName('son', 'いまの2人目')
  await localRepository.savePersonRecord('son', '2026-08-10', { pushUps: 10 })
  await localRepository.savePersonRecord('son', '2026-08-11', { sitUps: 11 })
  await recordDays(id, '2026-08', days, 20)
  return id
}

/** 別の端末で、はじめから使っていた人の控え */
async function otherBackup(days: number, updatedAt = OLDER): Promise<BackupData> {
  const { id } = await localRepository.setupNewUser({
    displayName: '控えの人',
    periodTrackingEnabled: false,
    createDefaultRewards: true,
    goal: { title: '架空の検診', date: '2026-10-01', type: 'healthCheckup' },
  })
  await localRepository.updateActivity('walking', { name: '夕方の散歩', targetMinutes: 40 })
  await localRepository.addActivity(id, { name: 'ストレッチ', targetMinutes: 10 })
  await localRepository.savePersonName('son', '控えの2人目')
  await localRepository.savePersonRecord('son', '2026-08-10', { gripReps: 30 })
  await recordDays(id, '2026-07', days, 40)

  const backup = await localRepository.exportAll(id)
  await localRepository.clearAll()
  return { ...backup, profile: { ...backup.profile!, updatedAt } }
}

/** その人の画面に出る中身 */
async function viewOf(userId: string) {
  return {
    activities: await localRepository.listActivities(userId),
    records: await localRepository.listDayRecords(userId),
    points: await localRepository.getTotalPoints(userId),
    // 同じ時刻に取ったバッジの並びは、保存庫の番号（乱数）で決まる。並びは比べない
    badges: (await localRepository.listUserBadges(userId)).map((badge) => badge.badgeId).sort(),
    rewards: await localRepository.listRewards(userId),
  }
}

/** 15 の保存庫の中身をそのまま控える */
async function snapshot(): Promise<Record<string, string[]>> {
  const db = await getDB()
  const out: Record<string, string[]> = {}
  for (const store of Array.from(db.objectStoreNames)) {
    out[store] = (await db.getAll(store)).map((row) => JSON.stringify(row)).sort()
  }
  return out
}

async function shownUserId(): Promise<string | undefined> {
  return (await localRepository.getAnyProfile())?.id
}

/** テストの時計は止めてあるので、操作のあいだに時間がたつ場面では自分で進める */
function aMinuteLater() {
  vi.setSystemTime(Date.now() + 60_000)
}

describe('読み込んでも画面に出ない控えは、何も変えない', () => {
  it.each([
    ['いまの人のほうが記録が多い', 5, 2, NEWER],
    ['同じ記録日数で、控えの人のほうが古い', 3, 3, OLDER],
  ])('%s', async (_name, nowDays, backupDays, updatedAt) => {
    const backup = await otherBackup(backupDays, updatedAt)
    const now = await startNow(nowDays)
    const before = await snapshot()

    expect(await localRepository.importAll(backup)).toEqual({
      applied: false,
      reason: 'otherProfile',
    })
    expect(await snapshot()).toEqual(before)
    expect(await shownUserId()).toBe(now)
  })
})

describe('控えの人に表示が切り替わっても、前の人の運動の設定は残る', () => {
  it.each([
    ['控えの人のほうが記録が多い', 2, 5, OLDER],
    ['同じ記録日数で、控えの人のほうが新しい', 3, 3, NEWER],
  ])('%s', async (_name, nowDays, backupDays, updatedAt) => {
    const backup = await otherBackup(backupDays, updatedAt)
    const now = await startNow(nowDays)
    const before = await viewOf(now)

    expect(await localRepository.importAll(backup)).toEqual({ applied: true })

    const other = backup.profile!.id
    expect(await shownUserId()).toBe(other)
    expect(await localRepository.listActivities(other)).toEqual(backup.activitySettings)
    // 名前・目標時間・並び順・消した印まで、読み込む前とまったく同じ
    expect(await viewOf(now)).toEqual(before)
  })

  it('運動の設定が入っていない古い控え（版 2）でも同じ', async () => {
    const backup = await otherBackup(5)
    const now = await startNow(2)
    const before = await viewOf(now)

    const old: BackupData = { ...backup, version: 2, activitySettings: undefined }
    expect(await localRepository.importAll(old)).toEqual({ applied: true })

    const names = (await localRepository.listActivities(backup.profile!.id)).map(
      (activity) => [activity.id, activity.name, activity.targetMinutes],
    )
    expect(names).toEqual([
      ['walking', 'ウォーキング', 30],
      ['trampoline', 'トランポリン', 30],
      ['dumbbell', 'ダンベルトレーニング', 30],
    ])
    expect(await viewOf(now)).toEqual(before)
  })

  it('前の人の記録のほうが多くなって表示が戻ったら、元の設定とポイントで続けられる', async () => {
    const backup = await otherBackup(4)

    /** 2 日ぶん記録 →（控えを読み込む）→ 前の人の画面のまま、さらに 3 日ぶん記録 */
    const run = async (withImport: boolean) => {
      const now = await startNow(2)
      if (withImport) await localRepository.importAll(backup)
      await recordDays(now, '2026-06', 3, 20)
      const shown = await shownUserId()
      const view = await viewOf(now)
      await localRepository.clearAll()
      return {
        isShown: shown === now,
        points: view.points,
        badges: view.badges,
        activities: view.activities.map((activity) => [
          activity.name,
          activity.targetMinutes,
          activity.archived,
        ]),
      }
    }

    const usual = await run(false)
    expect(usual.points).toBeGreaterThan(0)
    expect(await run(true)).toEqual(usual)
  })

  it('書き出した控えには、ふだんの運動の id だけが入り、どちらの人の控えからも元に戻せる', async () => {
    const backup = await otherBackup(5)
    const now = await startNow(2)
    const before = await localRepository.listActivities(now)
    await localRepository.importAll(backup)

    const mine = await localRepository.exportAll(now)
    const theirs = await localRepository.exportAll(backup.profile!.id)
    expect(mine.activitySettings).toEqual(before)
    expect(theirs.activitySettings).toEqual(backup.activitySettings)

    await localRepository.clearAll()
    await localRepository.importAll(mine)
    expect(await localRepository.listActivities(now)).toEqual(before)
  })

  it('前の人の控えをもう一度読み込んで表示が戻ると、今度は控えの人の設定が残る', async () => {
    const backup = await otherBackup(3)
    const now = await startNow(6)
    const mine = await localRepository.exportAll(now)
    await localRepository.clearAll()

    await localRepository.importAll(backup)
    const other = backup.profile!.id
    const before = await viewOf(other)
    expect(await localRepository.importAll(mine)).toEqual({ applied: true })

    expect(await shownUserId()).toBe(now)
    expect(await localRepository.listActivities(now)).toEqual(mine.activitySettings)
    expect(await viewOf(other)).toEqual(before)
  })

  it('表示している人の、前に書き出した控えを読み込んでも、同じ記録日数の別の人に表示が移らない', async () => {
    const backup = await otherBackup(3, NEWER)
    await startNow(3)
    await localRepository.importAll(backup)
    const other = backup.profile!.id
    expect(await shownUserId()).toBe(other)

    aMinuteLater()
    const earlier = { ...backup, profile: { ...backup.profile!, updatedAt: OLDER } }
    expect(await localRepository.importAll(earlier)).toEqual({ applied: true })
    expect(await shownUserId()).toBe(other)
  })
})

describe('「はじめる」を押したばかりで、まだ記録が無い端末への引っ越し', () => {
  it.each([
    ['ふつうの控え', 5],
    // 2 人目のカレンダーだけを使っていた場合など。守る記録が無いので断らない
    ['1 人目の記録が 1 日も無い控え', 0],
  ])('%s は読み込んで、控えの人を表示する', async (_name, days) => {
    const backup = await otherBackup(days)
    await localRepository.setupNewUser({
      displayName: 'はじめたばかり',
      periodTrackingEnabled: false,
      createDefaultRewards: true,
      goal: null,
    })

    aMinuteLater()
    expect(await localRepository.importAll(backup)).toEqual({ applied: true })
    const other = backup.profile!.id
    expect(await shownUserId()).toBe(other)
    expect(await localRepository.listDayRecords(other)).toHaveLength(days)
    expect(await localRepository.listActivities(other)).toEqual(backup.activitySettings)
    expect((await localRepository.listPersonRecords('son')).map((row) => row.gripReps)).toEqual([30])
  })
})

describe('表示が切り替わったあと、前の人の画面が残っている別のタブでの操作', () => {
  it('運動の設定を変える・消す・戻す・足す・記録する。どれも、いま表示している人の設定を変えない', async () => {
    const backup = await otherBackup(5)
    const now = await startNow(2)
    await localRepository.importAll(backup)
    const other = backup.profile!.id
    const before = await viewOf(other)

    await localRepository.updateActivity('walking', { targetMinutes: 25 }, now)
    await localRepository.archiveActivity('trampoline', now)
    await localRepository.restoreActivity('dumbbell', now)
    await localRepository.addActivity(now, { name: '体操', targetMinutes: 5 })
    await recordDays(now, '2026-06', 1, 20)

    expect(await viewOf(other)).toEqual(before)
    const mine = (await localRepository.listActivities(now)).map((activity) => [
      activity.name,
      activity.targetMinutes,
      activity.archived,
    ])
    expect(mine).toEqual([
      ['朝の散歩', 25, false],
      ['トランポリン', 30, true],
      ['ダンベルトレーニング', 30, false],
      ['ヨガ', 15, false],
      ['体操', 5, false],
    ])
  })

  it('以前の版で設定が上書きされてしまった人の画面でも、いま表示している人の設定を変えない', async () => {
    const backup = await otherBackup(5)
    const now = await startNow(2)
    await localRepository.importAll(backup)
    // 以前の版では、前の人の設定がここで無くなっていた
    const db = await getDB()
    for (const key of await db.getAllKeysFromIndex('activitySettings', 'byUser', now)) {
      await db.delete('activitySettings', key)
    }
    const other = backup.profile!.id
    const before = await viewOf(other)

    await recordDays(now, '2026-06', 1, 30)
    expect((await localRepository.listActivities(now)).map((item) => item.id)).toEqual([
      'walking',
      'trampoline',
      'dumbbell',
    ])
    expect(await viewOf(other)).toEqual(before)
  })
})

describe('2 人目のカレンダー（端末に 1 つだけ）', () => {
  it('読み込んだときは、名前と同じ日は控えの内容になり、ほかの日は残る', async () => {
    const backup = await otherBackup(5)
    await startNow(2)
    await localRepository.importAll(backup)

    const names = await localRepository.listPersonNames()
    expect(names.find((row) => row.personId === 'son')?.displayName).toBe('控えの2人目')
    const days = await localRepository.listPersonRecords('son')
    expect(days.map((row) => [row.date, row.pushUps, row.sitUps, row.gripReps])).toEqual([
      ['2026-08-10', 0, 0, 30],
      ['2026-08-11', 0, 11, 0],
    ])
  })
})
