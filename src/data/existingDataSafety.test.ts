/**
 * 【最重要】既存データが書き換わらないことを確かめるテスト。
 *
 * ── なぜこれが最優先か ──────────────────────────
 * 母がすでに入力した記録・ポイント・ごほうび・体重・設定は、
 * 取り返しがつかない。ゲーム要素を足したことで
 * それらが書き換わったり、ポイントが増減したりしては絶対にいけない。
 *
 * そこで「既存データの入った DB を作る → 新しいコードで開く →
 * 前後を丸ごと比べる」という形で確かめる。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { deleteDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDB, DB_NAME, getDB } from './db'
import { LocalHealthRepository } from './localRepository'

const FIXED_NOW = new Date('2026-08-20T03:00:00.000Z')

/** 既存データが入っている store（ゲーム要素で触ってはいけないもの） */
const PROTECTED_STORES = [
  'profiles',
  'dayRecords',
  'pointTransactions',
  'periodRecords',
  'goalEvents',
  'rewards',
  'notificationSettings',
  'appSettings',
  'activitySettings',
] as const

/** 全 store の中身を、比較できる形で取り出す */
async function snapshotAll(): Promise<Record<string, unknown[]>> {
  const db = await getDB()
  const snapshot: Record<string, unknown[]> = {}
  for (const store of [...PROTECTED_STORES, 'userBadges'] as const) {
    const rows = (await db.getAll(store)) as unknown[]
    // 並び順の違いで誤判定しないよう、内容で並べてから比べる
    snapshot[store] = rows
      .map((row) => JSON.parse(JSON.stringify(row)) as unknown)
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  }
  return snapshot
}

/** 母がしばらく使ったあとの状態を作る */
async function seedExistingData(): Promise<string> {
  const repo = new LocalHealthRepository()
  const profile = await repo.setupNewUser({
    displayName: 'テストさん',
    goal: { title: '健康診断', date: '2026-12-01', type: 'healthCheckup' },
    periodTrackingEnabled: false,
    createDefaultRewards: true,
  })

  // 自分で運動を足してある
  const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 20 })

  // 達成した日・届かなかった日・お休みのあと戻った日を混ぜる
  const days: { date: string; minutes: Record<string, number>; sweets: boolean }[] = [
    { date: '2026-08-10', minutes: { walking: 30, trampoline: 30 }, sweets: false },
    { date: '2026-08-11', minutes: { walking: 15 }, sweets: true },
    { date: '2026-08-12', minutes: { walking: 30, [yoga.id]: 20 }, sweets: false },
    // 8/13〜8/15 はお休み
    { date: '2026-08-16', minutes: { walking: 30 }, sweets: false },
    { date: '2026-08-17', minutes: { [yoga.id]: 25 }, sweets: false },
    {
      date: '2026-08-18',
      minutes: { walking: 30, trampoline: 30, dumbbell: 30 },
      sweets: false,
    },
  ]

  for (const day of days) {
    await repo.saveDayRecord(profile.id, {
      date: day.date,
      activityMinutes: day.minutes,
      activityTargets: {},
      walkingMinutes: 0,
      trampolineMinutes: 0,
      dumbbellMinutes: 0,
      ateSweets: day.sweets,
      condition: 'good',
      hasPain: false,
      painNote: '',
      memo: '',
      weight: day.date === '2026-08-12' ? 64.2 : null,
      isLightMode: false,
    })
  }

  // ごほうびを 1 つ受け取り済みにしておく（交換履歴）
  const rewards = await repo.listRewards(profile.id)
  await repo.saveReward({
    ...rewards[0],
    redeemed: true,
    redeemedAt: '2026-08-18T10:00:00.000Z',
  })

  await closeDB()
  return profile.id
}

let userId: string

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(FIXED_NOW)
  await closeDB()
  await deleteDB(DB_NAME)
  userId = await seedExistingData()
})

afterEach(async () => {
  await closeDB()
  vi.useRealTimers()
})

describe('走査の前提', () => {
  it('守るべき store に中身が入っている（空同士を比べていない）', async () => {
    /* ⚠️ この下の検査はすべて「前と後が同じか」を見る。
       中身が空なら `[] === []` で、**何が壊れていても緑**になる（罠 6）。
       どの store に何件入っているかを、ここで固定しておく。 */
    const snapshot = await snapshotAll()
    const 件数 = Object.fromEntries(
      Object.entries(snapshot).map(([store, rows]) => [store, rows.length]),
    )

    // 母がしばらく使った状態として、必ず中身があるもの
    for (const store of [
      'profiles',
      'dayRecords',
      'pointTransactions',
      'goalEvents',
      'rewards',
      'notificationSettings',
      'appSettings',
      'activitySettings',
      'userBadges',
    ]) {
      expect(件数[store], `${store} が空。この store の検査は空振りしている`).toBeGreaterThan(0)
    }

    /* 空でよいのは `periodRecords` だけ（生理の記録を既定 OFF で作っているため）。
       つまり 10 store 中 9 store は、中身のある状態で比べられている。 */
    expect(件数.periodRecords, '空のはずが入っている（前提が変わった）').toBe(0)
  })
})

describe('既存データは書き換わらない', () => {
  it('アプリを開き直しても、守るべき store が完全に一致する', async () => {
    const before = await snapshotAll()

    // アプリ起動時に走る処理（ポイントとバッジの整合）を通す
    await closeDB()
    const repo = new LocalHealthRepository()
    await repo.refreshPoints(userId)
    await repo.listDayRecords(userId)

    const after = await snapshotAll()

    for (const store of PROTECTED_STORES) {
      expect(after[store], store + ' が変化しています').toEqual(before[store])
    }
  })

  it('何度開き直しても、守るべき store が変わらない', async () => {
    const before = await snapshotAll()

    const repo = new LocalHealthRepository()
    for (let i = 0; i < 3; i += 1) {
      await closeDB()
      await repo.refreshPoints(userId)
    }

    const after = await snapshotAll()
    for (const store of PROTECTED_STORES) {
      expect(after[store], store + ' が変化しています').toEqual(before[store])
    }
  })

  it('ポイントの合計が変わらない', async () => {
    const repo = new LocalHealthRepository()
    const before = await repo.getTotalPoints(userId)

    await repo.refreshPoints(userId)
    await repo.refreshPoints(userId)

    expect(await repo.getTotalPoints(userId)).toBe(before)
  })

  it('ポイントの明細が 1 件も増えない・減らない', async () => {
    const repo = new LocalHealthRepository()
    const before = await repo.listPointTransactions(userId)

    await repo.refreshPoints(userId)

    const after = await repo.listPointTransactions(userId)
    expect(after).toHaveLength(before.length)
    expect(after.map((row) => row.transactionKey).sort()).toEqual(
      before.map((row) => row.transactionKey).sort(),
    )
    // id まで含めて作り直されていないこと
    expect(after.map((row) => row.id).sort()).toEqual(before.map((row) => row.id).sort())
  })

  it('ごほうびの交換履歴が保たれる', async () => {
    const repo = new LocalHealthRepository()
    await repo.refreshPoints(userId)

    const rewards = await repo.listRewards(userId)
    const redeemed = rewards.filter((reward) => reward.redeemed)
    expect(redeemed).toHaveLength(1)
    expect(redeemed[0].redeemedAt).toBe('2026-08-18T10:00:00.000Z')
  })

  it('体重・体調がそのまま残る', async () => {
    const repo = new LocalHealthRepository()
    await repo.refreshPoints(userId)

    const records = await repo.listDayRecords(userId)
    const weighed = records.find((record) => record.date === '2026-08-12')
    expect(weighed?.weight).toBe(64.2)
    expect(records.every((record) => record.condition === 'good')).toBe(true)
  })

  it('運動の設定（名前・目標時間）が変わらない', async () => {
    const repo = new LocalHealthRepository()
    const before = await repo.listActivities(userId)

    await repo.refreshPoints(userId)

    const after = await repo.listActivities(userId)
    expect(after).toEqual(before)
  })
})

/* ==========================================================================
   バッジ: すでに獲得したものは絶対に取り消さない
   ========================================================================== */

describe('獲得済みのバッジは取り消されない', () => {
  it('もう一度開いても、獲得済みバッジが消えない', async () => {
    const repo = new LocalHealthRepository()
    const before = await repo.listUserBadges(userId)
    expect(before.length).toBeGreaterThan(0)

    await repo.refreshPoints(userId)

    const after = await repo.listUserBadges(userId)
    for (const badge of before) {
      const kept = after.find((item) => item.badgeId === badge.badgeId)
      expect(kept, badge.badgeId + ' が消えています').toBeDefined()
      // 獲得した日時や id まで書き換えない
      expect(kept?.earnedAt).toBe(badge.earnedAt)
      expect(kept?.earnedDate).toBe(badge.earnedDate)
      expect(kept?.id).toBe(badge.id)
    }
  })

  it('同じバッジが二重に付かない', async () => {
    const repo = new LocalHealthRepository()

    await repo.refreshPoints(userId)
    await repo.refreshPoints(userId)
    await repo.refreshPoints(userId)

    const badges = await repo.listUserBadges(userId)
    const ids = badges.map((badge) => badge.badgeId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('落ち着いたあとはバッジの数も増えなくなる', async () => {
    const repo = new LocalHealthRepository()

    await repo.refreshPoints(userId)
    const settled = (await repo.listUserBadges(userId)).length

    await repo.refreshPoints(userId)
    expect((await repo.listUserBadges(userId)).length).toBe(settled)
  })
})

/* ==========================================================================
   控え（バックアップ）
   ========================================================================== */

describe('控えとの往復でも既存データが変わらない', () => {
  it('書き出して読み込んでも、守るべき store が一致する', async () => {
    const repo = new LocalHealthRepository()
    const backup = await repo.exportAll(userId)
    const before = await snapshotAll()

    await repo.importAll(backup)

    const after = await snapshotAll()
    // ポイントは記録から作り直されるため id は変わりうる。
    // 「同じ出来事に同じキーが付いていること」で同一性を見る。
    for (const store of PROTECTED_STORES) {
      if (store === 'pointTransactions') continue
      expect(after[store], store + ' が変化しています').toEqual(before[store])
    }

    const keys = (rows: unknown[]) =>
      rows.map((row) => (row as { transactionKey: string }).transactionKey).sort()
    expect(keys(after.pointTransactions)).toEqual(keys(before.pointTransactions))
  })
})
