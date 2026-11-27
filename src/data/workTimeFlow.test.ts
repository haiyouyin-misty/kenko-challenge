/**
 * 作業時間を、ひととおり使ったときのテスト（複合フロー）。
 *
 * ── なぜここを見るか ────────────────────────────
 * 一つひとつは動いても、順番に積み重ねると壊れることがある。
 *
 *   入れる → カレンダー → 月を移動 → 直す → 開き直す
 *   → 控えを書き出す → まっさらにする → 読み込む
 *
 * とくに **アプリを開くたびに走る再計算（refreshPoints）** が
 * 作業時間を消したり作り変えたりしないかを確かめる。
 * 毎日通る道なので、ここが壊れると毎日壊れる。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { deleteDB } from 'idb'
import { closeDB, DB_NAME } from './db'
import { localRepository } from './localRepository'
import type { DayRecordInput } from '@/domain/types'

const USER = 'flow-work-user'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  await localRepository.saveProfile({
    id: USER,
    displayName: 'テストさん',
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
  })
})

afterEach(async () => {
  await closeDB()
})

function input(date: string, minutes: Record<string, number>): DayRecordInput {
  return {
    date,
    activityMinutes: minutes,
    walkingMinutes: minutes.walking ?? 0,
    trampolineMinutes: minutes.trampoline ?? 0,
    dumbbellMinutes: minutes.dumbbell ?? 0,
    ateSweets: false,
    condition: null,
    hasPain: false,
    painNote: '',
    memo: '',
    weight: null,
    isLightMode: false,
  } as DayRecordInput
}

describe('アプリを開くたびの再計算', () => {
  it('作業時間が消えない', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)

    // アプリを開くたびに走る処理
    for (let i = 0; i < 5; i += 1) {
      await localRepository.refreshPoints(USER)
    }

    const logs = await localRepository.listWorkLogs(USER)
    expect(logs.map((l) => `${l.date}=${l.minutes}`)).toEqual(['2026-09-09=420'])
  })

  it('作業時間の中身が作り変えられない（id や作成日も含めて）', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)
    const before = await localRepository.listWorkLogs(USER)

    await localRepository.refreshPoints(USER)
    await localRepository.refreshPoints(USER)

    expect(await localRepository.listWorkLogs(USER)).toEqual(before)
  })

  it('作業時間があっても、ポイントの計算が変わらない', async () => {
    await localRepository.saveDayRecord(USER, input('2026-09-09', { walking: 30 }))
    const before = await localRepository.listPointTransactions(USER)

    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)
    await localRepository.refreshPoints(USER)

    const after = await localRepository.listPointTransactions(USER)
    expect(after.map((r) => r.transactionKey).sort()).toEqual(
      before.map((r) => r.transactionKey).sort(),
    )
    expect(after.reduce((s, r) => s + r.points, 0)).toBe(
      before.reduce((s, r) => s + r.points, 0),
    )
  })

  it('作業時間だけの日は、達成日として数えられない', async () => {
    // 運動は一切していないが、作業時間だけ入っている日
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 480)
    await localRepository.refreshPoints(USER)

    expect(await localRepository.listPointTransactions(USER)).toEqual([])
    expect(await localRepository.listUserBadges(USER)).toEqual([])
  })
})

describe('ひととおり使う', () => {
  it('入れる → 直す → 消す → もう一度入れる が通る', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)
    expect((await localRepository.getWorkLog(USER, '2026-09-09'))?.minutes).toBe(420)

    await localRepository.saveWorkMinutes(USER, '2026-09-09', 390)
    expect((await localRepository.getWorkLog(USER, '2026-09-09'))?.minutes).toBe(390)

    await localRepository.deleteWorkLog(USER, '2026-09-09')
    expect(await localRepository.getWorkLog(USER, '2026-09-09')).toBeNull()

    await localRepository.saveWorkMinutes(USER, '2026-09-09', 60)
    expect((await localRepository.getWorkLog(USER, '2026-09-09'))?.minutes).toBe(60)

    expect(await localRepository.listWorkLogs(USER)).toHaveLength(1)
  })

  it('運動と作業時間を混ぜて何日か使っても、どちらも残る', async () => {
    const days = ['2026-09-07', '2026-09-08', '2026-09-09']
    for (const [index, date] of days.entries()) {
      await localRepository.saveDayRecord(USER, input(date, { walking: 30 }))
      await localRepository.saveWorkMinutes(USER, date, (index + 1) * 60)
    }

    const records = await localRepository.listDayRecords(USER)
    const logs = await localRepository.listWorkLogs(USER)

    expect(records.map((r) => r.date)).toEqual(days)
    expect(logs.map((l) => `${l.date}=${l.minutes}`)).toEqual([
      '2026-09-07=60',
      '2026-09-08=120',
      '2026-09-09=180',
    ])
  })

  it('【通し】入れる → 控え → まっさら → 読み込む で全部戻る', async () => {
    // 運動・体調・体重・ごほうび・作業時間をひととおり入れる
    for (const [index, date] of ['2026-09-07', '2026-09-08', '2026-09-09'].entries()) {
      await localRepository.saveDayRecord(USER, {
        ...input(date, { walking: 30, trampoline: 30 }),
        weight: 55 + index,
        memo: 'テストのメモ',
      } as DayRecordInput)
      await localRepository.saveWorkMinutes(USER, date, (index + 1) * 90)
    }
    const rewards = await localRepository.listRewards(USER)
    if (rewards[0]) {
      await localRepository.saveReward({
        ...rewards[0],
        redeemed: true,
        redeemedAt: '2026-09-09T10:00:00.000Z',
      })
    }

    const before = {
      records: await localRepository.listDayRecords(USER),
      points: await localRepository.listPointTransactions(USER),
      badges: await localRepository.listUserBadges(USER),
      rewards: await localRepository.listRewards(USER),
      workLogs: await localRepository.listWorkLogs(USER),
    }

    const backup = await localRepository.exportAll(USER)
    await closeDB()
    await deleteDB(DB_NAME)
    await localRepository.importAll(backup)

    const after = {
      records: await localRepository.listDayRecords(USER),
      points: await localRepository.listPointTransactions(USER),
      badges: await localRepository.listUserBadges(USER),
      rewards: await localRepository.listRewards(USER),
      workLogs: await localRepository.listWorkLogs(USER),
    }

    expect(after.records.map((r) => r.date)).toEqual(before.records.map((r) => r.date))
    expect(after.records.map((r) => r.weight)).toEqual(before.records.map((r) => r.weight))
    expect(after.points.map((r) => r.transactionKey).sort()).toEqual(
      before.points.map((r) => r.transactionKey).sort(),
    )
    expect(after.badges.map((b) => b.badgeId).sort()).toEqual(
      before.badges.map((b) => b.badgeId).sort(),
    )
    expect(after.rewards.filter((r) => r.redeemed).length).toBe(
      before.rewards.filter((r) => r.redeemed).length,
    )
    expect(
      after.workLogs.map((l) => `${l.date}=${l.minutes}`),
      '作業時間が戻っていない',
    ).toEqual(before.workLogs.map((l) => `${l.date}=${l.minutes}`))
  })

  it('作業時間を消したあとに控えを取ると、その日は入っていない', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-08', 420)
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 450)
    await localRepository.deleteWorkLog(USER, '2026-09-08')

    const backup = await localRepository.exportAll(USER)
    expect(backup.workLogs?.map((l) => l.date)).toEqual(['2026-09-09'])
  })
})

describe('たくさん入れても壊れない', () => {
  it('1 年ぶん（365 日）入れて、すべて正しく読める', async () => {
    const start = new Date('2026-01-01T00:00:00.000Z')
    for (let i = 0; i < 365; i += 1) {
      const date = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10)
      // 30分きざみで変化を付ける
      await localRepository.saveWorkMinutes(USER, date, ((i % 16) + 1) * 30)
    }

    const logs = await localRepository.listWorkLogs(USER)
    expect(logs).toHaveLength(365)
    expect(logs[0]?.date).toBe('2026-01-01')
    expect(logs[364]?.date).toBe('2026-12-31')

    // 日付順に並んでいる
    const dates = logs.map((l) => l.date)
    expect([...dates].sort()).toEqual(dates)
  })

  it('1 年ぶんあっても、控えの往復で数が変わらない', async () => {
    const start = new Date('2026-01-01T00:00:00.000Z')
    for (let i = 0; i < 365; i += 1) {
      const date = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10)
      await localRepository.saveWorkMinutes(USER, date, 420)
    }

    const backup = await localRepository.exportAll(USER)
    await closeDB()
    await deleteDB(DB_NAME)
    await localRepository.importAll(backup)

    expect(await localRepository.listWorkLogs(USER)).toHaveLength(365)
  })
})
