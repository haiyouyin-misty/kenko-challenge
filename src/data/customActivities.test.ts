/**
 * 本人が決める運動を、保存まで含めて確かめるテスト。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P0  記録・ポイント・バッジを失わない
 * P0  同じ記録を何度保存してもポイントが増えない
 * P1  目標時間を変えても、過去の判定とポイントが動かない
 * P1  運動を消しても、それまでのポイントが減らない
 * P1  控え（バックアップ）から戻すと、運動の設定も戻る
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切書かない。
 */

import { deleteDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDB, DB_NAME } from './db'
import { LocalHealthRepository } from './localRepository'
import { createEmptyDayRecordInput } from '@/domain/types'
import type { DayRecordInput } from '@/domain/types'
import type { BusinessDate } from '@/domain/date'
import { getActivityMinutes } from '@/domain/activities'

/** 2026-08-03(月) 12:00 JST に固定して、実行日に依存しないようにする */
const FIXED_NOW = new Date('2026-08-03T03:00:00.000Z')

let repo: LocalHealthRepository

function input(
  date: BusinessDate,
  overrides: Partial<DayRecordInput> = {},
): DayRecordInput {
  return { ...createEmptyDayRecordInput(date), ...overrides }
}

/** 運動 id を指定して分数を入れる */
function minutes(
  date: BusinessDate,
  activityMinutes: Record<string, number>,
): DayRecordInput {
  return input(date, { activityMinutes })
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

/* ==========================================================================
   最初の状態
   ========================================================================== */

describe('はじめて使うとき', () => {
  it('最初から 3 種目・30分 が入っている', async () => {
    const profile = await setupUser()
    const activities = await repo.listActivities(profile.id)

    expect(activities.map((item) => item.id)).toEqual([
      'walking',
      'trampoline',
      'dumbbell',
    ])
    expect(activities.every((item) => item.targetMinutes === 30)).toBe(true)
    expect(activities.every((item) => !item.archived)).toBe(true)
  })

  it('一覧を何度読んでも運動が増えない', async () => {
    const profile = await setupUser()
    await repo.listActivities(profile.id)
    await repo.listActivities(profile.id)
    const third = await repo.listActivities(profile.id)

    expect(third).toHaveLength(3)
  })
})

/* ==========================================================================
   追加・変更・削除
   ========================================================================== */

describe('運動を足す', () => {
  it('名前と目標時間だけで足せる', async () => {
    const profile = await setupUser()
    const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 20 })

    expect(yoga.name).toBe('ヨガ')
    expect(yoga.targetMinutes).toBe(20)
    expect(yoga.archived).toBe(false)

    const activities = await repo.listActivities(profile.id)
    expect(activities).toHaveLength(4)
    expect(activities[3].id).toBe(yoga.id)
  })

  it('足した運動でポイントがつく', async () => {
    const profile = await setupUser()
    const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 20 })

    const result = await repo.saveDayRecord(
      profile.id,
      minutes('2026-08-03', { [yoga.id]: 20 }),
    )

    expect(result.todayPoints).toBe(10)
    expect(result.totalPoints).toBe(10)
  })

  it('目標に届かなければポイントはつかないが、分数は残る', async () => {
    const profile = await setupUser()
    const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 20 })

    const result = await repo.saveDayRecord(
      profile.id,
      minutes('2026-08-03', { [yoga.id]: 12 }),
    )

    expect(result.todayPoints).toBe(0)
    expect(getActivityMinutes(result.record, yoga.id)).toBe(12)
  })

  it('前後の空白は取り除く', async () => {
    const profile = await setupUser()
    const activity = await repo.addActivity(profile.id, {
      name: '  ストレッチ  ',
      targetMinutes: 10,
    })
    expect(activity.name).toBe('ストレッチ')
  })

  it('長すぎる名前は切り詰める（保存自体は失敗させない）', async () => {
    const profile = await setupUser()
    const activity = await repo.addActivity(profile.id, {
      name: 'あ'.repeat(50),
      targetMinutes: 10,
    })
    expect(activity.name.length).toBeLessThanOrEqual(20)
  })

  it('目標 999分 は上限に丸める', async () => {
    const profile = await setupUser()
    const activity = await repo.addActivity(profile.id, {
      name: 'ながい運動',
      targetMinutes: 999,
    })
    expect(activity.targetMinutes).toBe(600)
  })

  it('目標 0分 は 1分 に丸める', async () => {
    const profile = await setupUser()
    const activity = await repo.addActivity(profile.id, {
      name: 'みじかい運動',
      targetMinutes: 0,
    })
    expect(activity.targetMinutes).toBe(1)
  })

  it('増やしすぎると断る', async () => {
    const profile = await setupUser()
    // 最初の 3 種目 + 9 個 = 12 個で上限
    for (let i = 0; i < 9; i += 1) {
      await repo.addActivity(profile.id, { name: `運動${i}`, targetMinutes: 10 })
    }

    await expect(
      repo.addActivity(profile.id, { name: 'あふれる運動', targetMinutes: 10 }),
    ).rejects.toThrow('ACTIVITY_LIMIT')
  })
})

describe('運動を変える', () => {
  it('名前を変えられる', async () => {
    await setupUser()
    const updated = await repo.updateActivity('walking', { name: '朝の散歩' })

    expect(updated.name).toBe('朝の散歩')
    expect(updated.id).toBe('walking')
  })

  it('目標時間を変えられる', async () => {
    const profile = await setupUser()
    const updated = await repo.updateActivity('walking', { targetMinutes: 20 })

    expect(updated.targetMinutes).toBe(20)
    const activities = await repo.listActivities(profile.id)
    expect(activities.find((item) => item.id === 'walking')?.targetMinutes).toBe(20)
  })

  it('知らない運動を変えようとしても落ちない', async () => {
    await setupUser()
    await expect(repo.updateActivity('does-not-exist', { name: 'x' })).rejects.toThrow(
      'ACTIVITY_NOT_FOUND',
    )
  })
})

describe('運動を消す', () => {
  it('消しても記録は残る', async () => {
    const profile = await setupUser()
    const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 20 })
    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [yoga.id]: 20 }))

    await repo.archiveActivity(yoga.id)

    const records = await repo.listDayRecords(profile.id)
    expect(records).toHaveLength(1)
    expect(getActivityMinutes(records[0], yoga.id)).toBe(20)
  })

  it('消してもポイントが減らない', async () => {
    const profile = await setupUser()
    const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 20 })
    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [yoga.id]: 20 }))

    const before = await repo.getTotalPoints(profile.id)
    await repo.archiveActivity(yoga.id)
    const after = await repo.getTotalPoints(profile.id)

    expect(before).toBe(10)
    expect(after).toBe(10)
  })

  it('消した運動はデータベースから消えない（元に戻せる）', async () => {
    const profile = await setupUser()
    const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 20 })

    await repo.archiveActivity(yoga.id)
    const archived = await repo.listActivities(profile.id)
    expect(archived.find((item) => item.id === yoga.id)?.archived).toBe(true)

    await repo.restoreActivity(yoga.id)
    const restored = await repo.listActivities(profile.id)
    expect(restored.find((item) => item.id === yoga.id)?.archived).toBe(false)
  })

  it('最初の 3 種目を消してもポイントが減らない', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(
      profile.id,
      minutes('2026-08-03', { walking: 30, trampoline: 30 }),
    )

    const before = await repo.getTotalPoints(profile.id)
    expect(before).toBe(25) // 10 + 10 + 両方ボーナス 5

    await repo.archiveActivity('dumbbell')
    expect(await repo.getTotalPoints(profile.id)).toBe(25)

    await repo.archiveActivity('walking')
    expect(await repo.getTotalPoints(profile.id)).toBe(25)
  })

  it('知らない運動を消そうとしても落ちない', async () => {
    await setupUser()
    await expect(repo.archiveActivity('does-not-exist')).resolves.toBeUndefined()
  })
})

/* ==========================================================================
   ここが最重要：ポイントの二重付与を防ぐ
   ========================================================================== */

describe('ポイントの二重付与を防ぐ', () => {
  it('同じ記録を何度保存してもポイントが増えない（足した運動）', async () => {
    const profile = await setupUser()
    const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 20 })

    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [yoga.id]: 20 }))
    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [yoga.id]: 20 }))
    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [yoga.id]: 20 }))

    expect(await repo.getTotalPoints(profile.id)).toBe(10)
  })

  it('20分 → 0分 → 20分 と直してもポイントが増えない', async () => {
    const profile = await setupUser()
    const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 20 })

    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [yoga.id]: 20 }))
    expect(await repo.getTotalPoints(profile.id)).toBe(10)

    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [yoga.id]: 0 }))
    expect(await repo.getTotalPoints(profile.id)).toBe(0)

    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [yoga.id]: 20 }))
    expect(await repo.getTotalPoints(profile.id)).toBe(10)
  })

  it('足した運動それぞれについて、増えないことを担保する', async () => {
    const profile = await setupUser()
    const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 20 })
    const stretch = await repo.addActivity(profile.id, {
      name: 'ストレッチ',
      targetMinutes: 10,
    })

    for (const id of [yoga.id, stretch.id]) {
      await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [id]: 60 }))
      await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [id]: 0 }))
      await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [id]: 60 }))
    }

    // 2 種目とも達成しているので 20pt。何度直しても増えない。
    expect(await repo.getTotalPoints(profile.id)).toBe(20)
  })

  it('名前を変えてもポイントが作り直されない', async () => {
    const profile = await setupUser()
    const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 20 })
    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [yoga.id]: 20 }))

    const before = await repo.listPointTransactions(profile.id)
    await repo.updateActivity(yoga.id, { name: 'やさしいヨガ' })
    const after = await repo.listPointTransactions(profile.id)

    expect(after).toHaveLength(before.length)
    expect(after.map((row) => row.transactionKey).sort()).toEqual(
      before.map((row) => row.transactionKey).sort(),
    )
  })

  it('ポイントを取り直しても増えない', async () => {
    const profile = await setupUser()
    const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 20 })
    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [yoga.id]: 20 }))

    await repo.refreshPoints(profile.id)
    await repo.refreshPoints(profile.id)

    expect(await repo.getTotalPoints(profile.id)).toBe(10)
  })
})

/* ==========================================================================
   ここが最重要：目標を変えても過去は動かない
   ========================================================================== */

describe('目標時間を変えたときの過去の扱い', () => {
  /**
   * 週が終わると「甘いもの週間ボーナス」が確定するため、
   * 日付を進めるテストでは合計ポイントが自然に増える。
   * ここで見たいのは **目標変更の前後で動かないこと** なので、
   * 変更の直前と直後を比べる。
   */
  async function pointsAround(
    userId: string,
    change: () => Promise<unknown>,
  ): Promise<{ before: number; after: number }> {
    const before = await repo.getTotalPoints(userId)
    await change()
    const after = await repo.getTotalPoints(userId)
    return { before, after }
  }

  it('8月1日に 30分 で達成 → 8月10日に目標 20分 へ変更 → 8月1日は変わらない', async () => {
    vi.setSystemTime(new Date('2026-08-01T03:00:00.000Z'))
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, minutes('2026-08-01', { walking: 30 }))
    expect(await repo.getTotalPoints(profile.id)).toBe(10)

    // 10 日後に目標を 20分 へ下げる
    vi.setSystemTime(new Date('2026-08-10T03:00:00.000Z'))
    await repo.refreshPoints(profile.id)

    const { before, after } = await pointsAround(profile.id, () =>
      repo.updateActivity('walking', { targetMinutes: 20 }),
    )

    // 8月1日の記録は当時の 30分 のまま判定される
    const records = await repo.listDayRecords(profile.id)
    const august1 = records.find((record) => record.date === '2026-08-01')
    expect(august1?.activityTargets?.walking).toBe(30)

    // ポイントも変わらない
    expect(after).toBe(before)
  })

  it('目標を下げても、届かなかった過去の日が達成に変わらない', async () => {
    vi.setSystemTime(new Date('2026-08-01T03:00:00.000Z'))
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, minutes('2026-08-01', { walking: 15 }))
    expect(await repo.getTotalPoints(profile.id)).toBe(0)

    vi.setSystemTime(new Date('2026-08-10T03:00:00.000Z'))
    await repo.refreshPoints(profile.id)

    const { before, after } = await pointsAround(profile.id, () =>
      repo.updateActivity('walking', { targetMinutes: 10 }),
    )

    // 8月1日は当時 30分 目標だったので、達成にはならない
    expect(after).toBe(before)
  })

  it('目標を上げても、過去に達成した日のポイントが消えない', async () => {
    vi.setSystemTime(new Date('2026-08-01T03:00:00.000Z'))
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, minutes('2026-08-01', { walking: 30 }))

    vi.setSystemTime(new Date('2026-08-10T03:00:00.000Z'))
    await repo.refreshPoints(profile.id)

    const { before, after } = await pointsAround(profile.id, () =>
      repo.updateActivity('walking', { targetMinutes: 60 }),
    )

    expect(after).toBe(before)
  })

  it('今日の分は、新しい目標がすぐ反映される', async () => {
    const profile = await setupUser()
    // 目標 30分 のところ 20分 だけ記録 → まだ達成ではない
    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { walking: 20 }))
    expect(await repo.getTotalPoints(profile.id)).toBe(0)

    // 目標を 20分 に変えると、今日の分は達成になる
    await repo.updateActivity('walking', { targetMinutes: 20 })
    expect(await repo.getTotalPoints(profile.id)).toBe(10)
  })

  it('今日の目標を戻すと、ポイントも戻る（増えたままにならない）', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { walking: 20 }))

    await repo.updateActivity('walking', { targetMinutes: 20 })
    expect(await repo.getTotalPoints(profile.id)).toBe(10)

    await repo.updateActivity('walking', { targetMinutes: 30 })
    expect(await repo.getTotalPoints(profile.id)).toBe(0)
  })

  it('記録を保存すると、その日の目標が控えられる', async () => {
    const profile = await setupUser()
    await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 15 })
    const result = await repo.saveDayRecord(
      profile.id,
      minutes('2026-08-03', { walking: 10 }),
    )

    expect(result.record.activityTargets?.walking).toBe(30)
    // 追加した運動の目標も控えられる
    expect(Object.values(result.record.activityTargets ?? {})).toContain(15)
  })
})

/* ==========================================================================
   両方ボーナスは変えない
   ========================================================================== */

describe('ウォーキングとトランポリンの両方ボーナス', () => {
  it('目標を変えても、条件は「その 2 種目の目標達成」のまま', async () => {
    const profile = await setupUser()
    await repo.updateActivity('walking', { targetMinutes: 20 })
    await repo.updateActivity('trampoline', { targetMinutes: 10 })

    const result = await repo.saveDayRecord(
      profile.id,
      minutes('2026-08-03', { walking: 20, trampoline: 10 }),
    )

    // 10 + 10 + ボーナス 5
    expect(result.todayPoints).toBe(25)
  })

  it('足した運動を 3 つ達成しても、新しいボーナスは作らない', async () => {
    const profile = await setupUser()
    const a = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 10 })
    const b = await repo.addActivity(profile.id, { name: 'スクワット', targetMinutes: 10 })
    const c = await repo.addActivity(profile.id, { name: '体操', targetMinutes: 10 })

    const result = await repo.saveDayRecord(
      profile.id,
      minutes('2026-08-03', { [a.id]: 10, [b.id]: 10, [c.id]: 10 }),
    )

    expect(result.todayPoints).toBe(30) // ボーナスは付かない
  })
})

/* ==========================================================================
   控え（バックアップ）
   ========================================================================== */

describe('控えと復元', () => {
  it('足した運動と目標時間が控えに入り、戻せる', async () => {
    const profile = await setupUser()
    const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 15 })
    await repo.updateActivity('walking', { targetMinutes: 20 })
    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [yoga.id]: 15 }))

    const backup = await repo.exportAll(profile.id)

    // 端末を作り直したことにする
    await closeDB()
    await deleteDB(DB_NAME)
    repo = new LocalHealthRepository()
    await repo.importAll(backup)

    const activities = await repo.listActivities(profile.id)
    expect(activities.find((item) => item.id === yoga.id)?.name).toBe('ヨガ')
    expect(activities.find((item) => item.id === yoga.id)?.targetMinutes).toBe(15)
    expect(activities.find((item) => item.id === 'walking')?.targetMinutes).toBe(20)

    const records = await repo.listDayRecords(profile.id)
    expect(getActivityMinutes(records[0], yoga.id)).toBe(15)
    expect(await repo.getTotalPoints(profile.id)).toBe(10)
  })

  it('消した運動も控えに入り、消したまま戻る', async () => {
    const profile = await setupUser()
    const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 15 })
    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [yoga.id]: 15 }))
    await repo.archiveActivity(yoga.id)

    const backup = await repo.exportAll(profile.id)

    await closeDB()
    await deleteDB(DB_NAME)
    repo = new LocalHealthRepository()
    await repo.importAll(backup)

    const activities = await repo.listActivities(profile.id)
    expect(activities.find((item) => item.id === yoga.id)?.archived).toBe(true)
    // 消していてもポイントは残る
    expect(await repo.getTotalPoints(profile.id)).toBe(10)
  })

  it('控えから戻してもポイントが二重にならない', async () => {
    const profile = await setupUser()
    const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 15 })
    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { [yoga.id]: 15 }))

    const backup = await repo.exportAll(profile.id)
    await repo.importAll(backup)
    await repo.importAll(backup)

    expect(await repo.getTotalPoints(profile.id)).toBe(10)
  })

  it('古い控え（運動の設定なし）から戻すと、3 種目・30分 で復元する', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { walking: 30 }))

    const backup = await repo.exportAll(profile.id)
    // v2 相当の控えに見せかける
    const legacy = { ...backup, version: 2 }
    delete (legacy as Record<string, unknown>).activitySettings

    await closeDB()
    await deleteDB(DB_NAME)
    repo = new LocalHealthRepository()
    await repo.importAll(legacy)

    const activities = await repo.listActivities(profile.id)
    expect(activities).toHaveLength(3)
    expect(activities.every((item) => item.targetMinutes === 30)).toBe(true)
    expect(await repo.getTotalPoints(profile.id)).toBe(10)
  })

  it('古い控えから戻した記録は、当時の目標 30分 で判定される', async () => {
    const profile = await setupUser()
    // 25分 は当時「目標に届いていない」日だった。
    // 今日の分は新しい目標に追随する仕様なので、過去日で確かめる。
    await repo.saveDayRecord(profile.id, minutes('2026-08-01', { walking: 25 }))

    const backup = await repo.exportAll(profile.id)
    const legacy = { ...backup, version: 2 }
    delete (legacy as Record<string, unknown>).activitySettings
    // 目標の控えも無い、本当に古い形にする
    legacy.dayRecords = legacy.dayRecords.map((record) => {
      const copy = { ...record }
      delete (copy as Record<string, unknown>).activityTargets
      return copy
    })

    await closeDB()
    await deleteDB(DB_NAME)
    repo = new LocalHealthRepository()
    await repo.importAll(legacy)

    // 目標を 20分 に変えても、8月1日は当時の 30分 で判定される
    await repo.updateActivity('walking', { targetMinutes: 20 })
    const records = await repo.listDayRecords(profile.id)
    const august1 = records.find((record) => record.date === '2026-08-01')
    expect(august1?.activityTargets?.walking).toBe(30)

    // 目標を下げても、当時 25分 だった日はウォーキング達成にならない。
    // （終わった週の甘いもの週間ボーナスは別に付くので、合計ではなく理由で見る）
    const transactions = await repo.listPointTransactions(profile.id)
    expect(transactions.some((row) => row.reason === 'walking')).toBe(false)
  })
})

/* ==========================================================================
   境界値
   ========================================================================== */

describe('きわどい入力', () => {
  it('0分 の記録も保存できる', async () => {
    const profile = await setupUser()
    const result = await repo.saveDayRecord(
      profile.id,
      minutes('2026-08-03', { walking: 0 }),
    )
    expect(getActivityMinutes(result.record, 'walking')).toBe(0)
  })

  it('1分 の記録も残る', async () => {
    const profile = await setupUser()
    const result = await repo.saveDayRecord(
      profile.id,
      minutes('2026-08-03', { walking: 1 }),
    )
    expect(getActivityMinutes(result.record, 'walking')).toBe(1)
  })

  it('999分 を入れても上限で止まる', async () => {
    const profile = await setupUser()
    const result = await repo.saveDayRecord(
      profile.id,
      minutes('2026-08-03', { walking: 999 }),
    )
    expect(getActivityMinutes(result.record, 'walking')).toBe(600)
  })

  it('目標 1分 の運動は 1分 で達成になる', async () => {
    const profile = await setupUser()
    const tiny = await repo.addActivity(profile.id, {
      name: '深呼吸',
      targetMinutes: 1,
    })
    const result = await repo.saveDayRecord(
      profile.id,
      minutes('2026-08-03', { [tiny.id]: 1 }),
    )
    expect(result.todayPoints).toBe(10)
  })

  it('記録が 1 件も無くても一覧が読める', async () => {
    const profile = await setupUser()
    expect(await repo.listDayRecords(profile.id)).toEqual([])
    expect(await repo.getTotalPoints(profile.id)).toBe(0)
  })

  it('同じ名前の運動を 2 つ足しても、id で別物として扱える', async () => {
    const profile = await setupUser()
    const first = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 10 })
    const second = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 20 })

    expect(first.id).not.toBe(second.id)

    const result = await repo.saveDayRecord(
      profile.id,
      minutes('2026-08-03', { [first.id]: 10 }),
    )
    // 片方だけ達成
    expect(result.todayPoints).toBe(10)
  })
})

/* ==========================================================================
   旧フィールドとの相互運用
   ========================================================================== */

describe('古い形の記録との行き来', () => {
  it('旧フィールドで保存しても、新しいマップから読める', async () => {
    const profile = await setupUser()
    const result = await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', { walkingMinutes: 30 }),
    )

    expect(getActivityMinutes(result.record, 'walking')).toBe(30)
    expect(result.record.activityMinutes?.walking).toBe(30)
  })

  it('新しいマップで保存しても、旧フィールドに同じ値が入る', async () => {
    const profile = await setupUser()
    const result = await repo.saveDayRecord(
      profile.id,
      minutes('2026-08-03', { walking: 45 }),
    )

    expect(result.record.walkingMinutes).toBe(45)
    expect(result.record.trampolineMinutes).toBe(0)
    expect(result.record.dumbbellMinutes).toBe(0)
  })

  it('控えの中でも旧フィールドが保たれる（古い版でも開ける）', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, minutes('2026-08-03', { dumbbell: 30 }))

    const backup = await repo.exportAll(profile.id)
    expect(backup.dayRecords[0].dumbbellMinutes).toBe(30)
  })
})
