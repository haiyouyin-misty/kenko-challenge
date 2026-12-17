/**
 * 審査用デモの架空データそのもので、控えを読み込んで移す操作を確かめる（2026-12-17）。
 *
 * デモの記録の id は日付だけで決まるので、「架空のデータに戻す」で始め直した人と、
 * その前に書き出した控えの人は、持ち主が別なのに 61 日ぶんの id が全部重なる。
 */

import { afterEach, beforeEach, expect, it } from 'vitest'
import { deleteDB } from 'idb'
import { closeDB, DB_NAME, getDB } from '@/data/db'
import { localRepository } from '@/data/localRepository'
import { validateBackup } from '@/data/repository'
import { addDays, todayJst } from '@/domain/date'
import { resetDemoData, seedDemoData } from './seedDemo'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
})

afterEach(async () => {
  await closeDB()
})

const shownId = async () => (await localRepository.getAnyProfile())!.id
const recordToday = (userId: string) =>
  localRepository.saveDayRecord(userId, { date: todayJst(), activityMinutes: { walking: 30 } })

async function snapshot(): Promise<Record<string, string[]>> {
  const db = await getDB()
  const out: Record<string, string[]> = {}
  for (const store of Array.from(db.objectStoreNames)) {
    out[store] = (await db.getAll(store)).map((row) => JSON.stringify(row)).sort()
  }
  return out
}

/** その人の日数・ポイント・メモ・ごほうび・目標・運動の設定・バッジ・登山 */
async function viewOf(userId: string) {
  return {
    records: await localRepository.listDayRecords(userId),
    points: (await localRepository.listPointTransactions(userId)).map((row) => JSON.stringify(row)).sort(),
    total: await localRepository.getTotalPoints(userId),
    rewards: await localRepository.listRewards(userId),
    goals: await localRepository.listGoalEvents(userId),
    activities: await localRepository.listActivities(userId),
    badges: (await localRepository.listUserBadges(userId)).map((row) => JSON.stringify(row)).sort(),
    climb: await localRepository.getClimbChallenge(userId),
    avatar: await localRepository.getClimbAvatar(userId),
    settings: await localRepository.getAppSettings(userId),
  }
}

it('62 日の控えを、始め直した 61 日の端末へ（ガイドの手順）: 控えの人が戻り、始め直した人も残る', async () => {
  const today = todayJst()
  await seedDemoData(localRepository, today)
  const a = await shownId()
  await recordToday(a)
  const backup = await localRepository.exportAll(a)
  const before = await viewOf(a)

  await resetDemoData(localRepository, today)
  const b = await shownId()
  await localRepository.saveDayRecord(b, { date: addDays(today, -4), memo: 'B だけの架空メモ' })
  const other = await viewOf(b)
  expect([before.records.length, other.records.length]).toEqual([62, 61])
  expect([before.total, other.total]).toEqual([1295, 1280])

  // 設定の画面と同じく、検査を通してから読み込む
  const checked = validateBackup(JSON.parse(JSON.stringify(backup)))
  if (!checked.ok) throw new Error(checked.message)
  for (let time = 1; time <= 3; time += 1) {
    expect(await localRepository.importAll(checked.data)).toEqual({ applied: true })
    expect(await shownId()).toBe(a)
    expect(await viewOf(b)).toEqual(other)

    const now = await viewOf(a)
    const strip = (view: typeof now) => ({
      ...view,
      records: view.records.map((row) => ({ ...row, id: '' })),
      points: view.points.map((row) => ({ ...JSON.parse(row), id: '', createdAt: '' })),
    })
    expect(strip(now).records).toEqual(strip(before).records)
    expect(strip(now).points).toHaveLength(before.points.length)
    expect({ ...strip(now), points: [] }).toEqual({ ...strip(before), points: [] })
  }
})

it('61 日の控えを、始め直して 62 日にした端末へ: 断って、15 の保存庫が 1 行も変わらない', async () => {
  const today = todayJst()
  await seedDemoData(localRepository, today)
  const backup = await localRepository.exportAll(await shownId())

  await resetDemoData(localRepository, today)
  const b = await shownId()
  await localRepository.saveDayRecord(b, { date: addDays(today, -4), memo: 'B だけの架空メモ' })
  await recordToday(b)
  const before = await snapshot()

  expect(await localRepository.importAll(backup)).toEqual({
    applied: false,
    reason: 'otherProfile',
  })
  expect(await snapshot()).toEqual(before)
  expect(await localRepository.listDayRecords(b)).toHaveLength(62)
})
