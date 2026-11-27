/**
 * 組み合わせたときに壊れないかの調査。
 *
 * ── なぜここを見るか ────────────────────────────
 * 一つひとつの機能は試されている。
 * けれど母の使い方は **順番に積み重なる**。
 *
 *   運動を変える → 記録する → バッジが付く → ごほうびを受け取る
 *   → 開き直す → カレンダーを見る → 控えを書き出す → 読み込む
 *
 * 途中の一手が、あとの一手の前提を崩していないかを通しで確かめる。
 *
 * いちばん心配なのは **目標時間を変えたあとの控え往復**。
 * その日の目標は記録の中に控えてあるが、
 * 書き出し → 読み込みで落ちると、過去の判定が動いてしまう。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { deleteDB } from 'idb'
import { closeDB, DB_NAME } from './db'
import { localRepository } from './localRepository'
import type { DayRecordInput } from '@/domain/types'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
})

afterEach(async () => {
  await closeDB()
})

const USER = 'flow-user'

async function setup() {
  await localRepository.saveProfile({
    id: USER,
    displayName: 'テストさん',
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
  })
}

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

describe('目標を変えたあとに控えを往復させる', () => {
  it('過去の判定とポイントが動かない', async () => {
    await setup()

    // 1) 目標 30分 のときに 30分 記録して達成する
    await localRepository.saveDayRecord(USER, input('2026-08-10', { walking: 30 }))
    const pointsAfterRecord = (await localRepository.listPointTransactions(USER)).length

    // 2) あとから目標を 60分 に上げる
    await localRepository.updateActivity('walking', { targetMinutes: 60 })

    const beforeBackup = await localRepository.listPointTransactions(USER)
    expect(
      beforeBackup.length,
      '目標を上げただけで過去のポイントが変わってしまった',
    ).toBe(pointsAfterRecord)

    // 3) 控えを書き出して、まっさらにしてから読み込む
    const backup = await localRepository.exportAll(USER)
    await closeDB()
    await deleteDB(DB_NAME)
    await localRepository.importAll(backup)

    const afterRestore = await localRepository.listPointTransactions(USER)

    // 4) 往復しても、過去の達成は達成のまま
    expect(
      afterRestore.map((row) => row.transactionKey).sort(),
      '控えの往復で過去の判定が動いた',
    ).toEqual(beforeBackup.map((row) => row.transactionKey).sort())
  })

  it('その日の目標（控え）が控えの中にも残る', async () => {
    await setup()
    await localRepository.saveDayRecord(USER, input('2026-08-10', { walking: 30 }))
    await localRepository.updateActivity('walking', { targetMinutes: 60 })

    const backup = await localRepository.exportAll(USER)
    const day = backup.dayRecords?.find((r) => r.date === '2026-08-10')

    expect(day?.activityTargets, 'その日の目標が控えに入っていない').toBeTruthy()
    expect(day?.activityTargets?.walking, '当時の目標 30 が残っていない').toBe(30)
  })
})

describe('運動を消してから控えを往復させる', () => {
  it('消した運動の記録とポイントが残る', async () => {
    await setup()
    await localRepository.saveDayRecord(USER, input('2026-08-10', { trampoline: 30 }))
    const before = await localRepository.listPointTransactions(USER)

    await localRepository.archiveActivity('trampoline')

    const backup = await localRepository.exportAll(USER)
    await closeDB()
    await deleteDB(DB_NAME)
    await localRepository.importAll(backup)

    const after = await localRepository.listPointTransactions(USER)
    expect(after.map((r) => r.transactionKey).sort()).toEqual(
      before.map((r) => r.transactionKey).sort(),
    )

    // 消した運動も控えに入っていて、消したまま戻る
    const activities = await localRepository.listActivities(USER)
    const trampoline = activities.find((a) => a.id === 'trampoline')
    expect(trampoline?.archived, '消した状態が戻っていない').toBe(true)
  })
})

describe('別の端末で作った控えを、設定済みのパソコンへ読み込む', () => {
  /* 引っ越しの本番の形。
     パソコン側では「はじめる」を済ませてしまっているので、
     **持ち主の id がすでに 1 つある**。
     控えの中の持ち主は別の id なので、読み込むと 2 つになる。

     このとき、どちらの記録を見せるかが決まっていないと、
     母には「記録が戻ってこなかった」ように見える。 */

  const OLD_DEVICE = 'old-device-user'

  it('引っ越し元の記録が見えるようになる', async () => {
    // パソコン側で「はじめる」を済ませ、1 日だけ記録してしまった状態
    await setup()
    await localRepository.saveDayRecord(USER, input('2026-08-19', { walking: 30 }))

    // 引っ越し元の控え（持ち主の id が違う・記録が多い）
    const backup = {
      version: 3,
      exportedAt: '2026-08-18T00:00:00.000Z',
      profile: {
        id: OLD_DEVICE,
        displayName: 'かあさん',
        createdAt: '2026-06-01T00:00:00.000Z',
        updatedAt: '2026-08-18T00:00:00.000Z',
      },
      dayRecords: ['2026-08-10', '2026-08-11', '2026-08-12', '2026-08-13'].map(
        (date, index) => ({
          id: `old-${index}`,
          userId: OLD_DEVICE,
          date,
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
          createdAt: `${date}T00:00:00.000Z`,
          updatedAt: `${date}T00:00:00.000Z`,
        }),
      ),
      pointTransactions: [],
      periodRecords: [],
      goalEvents: [],
      rewards: [],
      userBadges: [],
      notificationSettings: null,
      appSettings: null,
    }

    await localRepository.importAll(backup as never)

    // 記録の多いほうの持ち主が選ばれる
    const chosen = await localRepository.getAnyProfile()
    expect(chosen?.id, '引っ越し元の記録が見えていない').toBe(OLD_DEVICE)
    expect(chosen?.displayName).toBe('かあさん')

    const records = await localRepository.listDayRecords(OLD_DEVICE)
    expect(records.map((r) => r.date)).toEqual([
      '2026-08-10',
      '2026-08-11',
      '2026-08-12',
      '2026-08-13',
    ])
  })

  it('パソコン側で先に入れた記録も消えない', async () => {
    await setup()
    await localRepository.saveDayRecord(USER, input('2026-08-19', { walking: 30 }))

    await localRepository.importAll({
      version: 3,
      exportedAt: '2026-08-18T00:00:00.000Z',
      profile: {
        id: OLD_DEVICE,
        displayName: 'かあさん',
        createdAt: '2026-06-01T00:00:00.000Z',
        updatedAt: '2026-08-18T00:00:00.000Z',
      },
      dayRecords: [],
      pointTransactions: [],
      periodRecords: [],
      goalEvents: [],
      rewards: [],
      userBadges: [],
      notificationSettings: null,
      appSettings: null,
    } as never)

    // 消してはいない（別の持ち主の下に残っている）
    const mine = await localRepository.listDayRecords(USER)
    expect(mine, 'パソコン側の記録が消えた').toHaveLength(1)
  })
})

describe('一通り使ってから控えを往復させる', () => {
  it('記録・ポイント・バッジ・ごほうびがそろって戻る', async () => {
    await setup()

    // 何日か記録する
    for (const date of ['2026-08-10', '2026-08-11', '2026-08-12']) {
      await localRepository.saveDayRecord(
        USER,
        input(date, { walking: 30, trampoline: 30 }),
      )
    }

    // ごほうびを受け取る
    const rewards = await localRepository.listRewards(USER)
    const first = rewards[0]
    if (first) {
      await localRepository.saveReward({
        ...first,
        redeemed: true,
        redeemedAt: '2026-08-12T10:00:00.000Z',
      })
    }

    const beforeRecords = await localRepository.listDayRecords(USER)
    const beforePoints = await localRepository.listPointTransactions(USER)
    const beforeBadges = await localRepository.listUserBadges(USER)
    const beforeRewards = await localRepository.listRewards(USER)

    const backup = await localRepository.exportAll(USER)
    await closeDB()
    await deleteDB(DB_NAME)
    await localRepository.importAll(backup)

    const afterRecords = await localRepository.listDayRecords(USER)
    const afterPoints = await localRepository.listPointTransactions(USER)
    const afterBadges = await localRepository.listUserBadges(USER)
    const afterRewards = await localRepository.listRewards(USER)

    expect(afterRecords.map((r) => r.date)).toEqual(beforeRecords.map((r) => r.date))
    expect(afterPoints.map((r) => r.transactionKey).sort()).toEqual(
      beforePoints.map((r) => r.transactionKey).sort(),
    )
    expect(afterBadges.map((b) => b.badgeId).sort()).toEqual(
      beforeBadges.map((b) => b.badgeId).sort(),
    )
    // 受け取った印も戻る
    expect(afterRewards.filter((r) => r.redeemed).length).toBe(
      beforeRewards.filter((r) => r.redeemed).length,
    )
  })

  it('控えを 2 回続けて読み込んでも、ポイントが増えない', async () => {
    await setup()
    await localRepository.saveDayRecord(
      USER,
      input('2026-08-10', { walking: 30, trampoline: 30 }),
    )

    const backup = await localRepository.exportAll(USER)
    await localRepository.importAll(backup)
    const once = await localRepository.listPointTransactions(USER)

    await localRepository.importAll(backup)
    const twice = await localRepository.listPointTransactions(USER)

    expect(twice.map((r) => r.transactionKey).sort()).toEqual(
      once.map((r) => r.transactionKey).sort(),
    )
    // 同じ鍵が 2 つ無いこと
    const keys = twice.map((r) => r.transactionKey)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
