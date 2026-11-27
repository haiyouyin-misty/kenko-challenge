/**
 * 日付が変わったときに、過去のポイントが動かないことの確認。
 *
 * ── なぜここを見るか ────────────────────────────
 * ポイントは「その日にあるべき集合」を毎回作り直して差分を取る。
 * つまり **アプリを開くたびに全期間が計算し直されている**。
 *
 * `today` は計算の入力のひとつなので、日付が変わると
 * 結果が変わる余地がある。実際、甘いものの週ボーナスは
 * 「週の最終日を過ぎたか」で確定するので、日をまたぐと増える。
 *
 * 増えるのは正しい。**過去のぶんが書き換わる**のがまずい。
 * 母は毎日開く。開くたびに過去が動いたら、記録が信用できなくなる。
 *
 * ここでは、日をまたいでも
 *   - 既にあるポイントの鍵が変わらない
 *   - 既にあるポイントが消えない
 *   - 獲得済みバッジの獲得日が変わらない
 * ことを確かめる。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { closeDB, DB_NAME } from './db'
import { localRepository } from './localRepository'
import type { DayRecordInput } from '@/domain/types'

const USER = 'day-change-user'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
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

async function setup() {
  await localRepository.saveProfile({
    id: USER,
    displayName: 'テストさん',
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
  })
}

/** テストの「今日」を進める（共通設定は水曜に固定してある） */
function setToday(iso: string) {
  vi.setSystemTime(new Date(iso))
}

describe('翌日に開いたとき', () => {
  it('前の日のポイントの鍵が変わらない', async () => {
    await setup()
    setToday('2026-08-19T03:00:00.000Z') // 水
    await localRepository.saveDayRecord(
      USER,
      input('2026-08-19', { walking: 30, trampoline: 30 }),
    )
    const before = await localRepository.listPointTransactions(USER)
    expect(before.length).toBeGreaterThan(0)

    setToday('2026-08-20T03:00:00.000Z') // 木
    await localRepository.refreshPoints(USER)
    const after = await localRepository.listPointTransactions(USER)

    // 前の日のぶんは、そのまま残っている
    for (const row of before) {
      expect(
        after.some((r) => r.transactionKey === row.transactionKey),
        `${row.transactionKey} が消えた`,
      ).toBe(true)
    }
  })

  it('前の日のポイントが増えも減りもしない', async () => {
    await setup()
    setToday('2026-08-19T03:00:00.000Z')
    await localRepository.saveDayRecord(USER, input('2026-08-19', { walking: 30 }))

    const before = await localRepository.listPointTransactions(USER)
    const beforeForThatDay = before
      .filter((r) => r.transactionKey.startsWith('2026-08-19'))
      .map((r) => `${r.transactionKey}=${r.points}`)
      .sort()

    setToday('2026-08-20T03:00:00.000Z')
    await localRepository.refreshPoints(USER)

    const after = await localRepository.listPointTransactions(USER)
    const afterForThatDay = after
      .filter((r) => r.transactionKey.startsWith('2026-08-19'))
      .map((r) => `${r.transactionKey}=${r.points}`)
      .sort()

    expect(afterForThatDay, 'その日のポイントが動いた').toEqual(beforeForThatDay)
  })

  it('同じ鍵のポイントが二重にならない', async () => {
    await setup()
    setToday('2026-08-19T03:00:00.000Z')
    await localRepository.saveDayRecord(USER, input('2026-08-19', { walking: 30 }))

    for (const day of ['2026-08-20', '2026-08-21', '2026-08-22', '2026-08-23']) {
      setToday(`${day}T03:00:00.000Z`)
      await localRepository.refreshPoints(USER)
    }

    const all = await localRepository.listPointTransactions(USER)
    const keys = all.map((r) => r.transactionKey)
    expect(new Set(keys).size, '同じ鍵が二重にある').toBe(keys.length)
  })

  it('獲得済みバッジの獲得日が変わらない', async () => {
    await setup()
    setToday('2026-08-19T03:00:00.000Z')
    await localRepository.saveDayRecord(USER, input('2026-08-19', { walking: 30 }))

    const before = await localRepository.listUserBadges(USER)
    expect(before.length).toBeGreaterThan(0)
    const beforeDates = before.map((b) => `${b.badgeId}:${b.earnedDate}`).sort()

    for (const day of ['2026-08-20', '2026-08-21', '2026-08-22']) {
      setToday(`${day}T03:00:00.000Z`)
      await localRepository.refreshPoints(USER)
    }

    const after = await localRepository.listUserBadges(USER)
    const afterDates = after.map((b) => `${b.badgeId}:${b.earnedDate}`).sort()

    // 既に持っていたバッジの獲得日は動かない（増えるのは構わない）
    for (const entry of beforeDates) {
      expect(afterDates, `${entry} の獲得日が変わった`).toContain(entry)
    }
  })

  it('同じバッジを二重に持たない', async () => {
    await setup()
    setToday('2026-08-19T03:00:00.000Z')
    await localRepository.saveDayRecord(USER, input('2026-08-19', { walking: 30 }))

    for (const day of ['2026-08-20', '2026-08-21', '2026-08-22', '2026-08-23']) {
      setToday(`${day}T03:00:00.000Z`)
      await localRepository.refreshPoints(USER)
    }

    const badges = await localRepository.listUserBadges(USER)
    const ids = badges.map((b) => b.badgeId)
    expect(new Set(ids).size, '同じバッジが二重にある').toBe(ids.length)
  })
})

describe('週をまたいだとき', () => {
  it('週の途中では甘いものの週ボーナスは付かない', async () => {
    await setup()
    setToday('2026-08-19T03:00:00.000Z') // 水（週の途中）
    await localRepository.saveDayRecord(USER, input('2026-08-19', { walking: 30 }))

    const rows = await localRepository.listPointTransactions(USER)
    expect(rows.some((r) => r.transactionKey.includes('weeklySweets'))).toBe(false)
  })

  it('週が終わると付き、そのあと開き直しても増えない', async () => {
    await setup()
    setToday('2026-08-19T03:00:00.000Z')
    await localRepository.saveDayRecord(USER, input('2026-08-19', { walking: 30 }))

    setToday('2026-08-23T03:00:00.000Z') // 日（週の最終日）
    await localRepository.refreshPoints(USER)
    const once = await localRepository.listPointTransactions(USER)
    const weekly = once.filter((r) => r.transactionKey.includes('weeklySweets'))
    expect(weekly, '週が終わっても付いていない').toHaveLength(1)

    // 何度開き直しても 1 つのまま
    for (let i = 0; i < 3; i += 1) {
      await localRepository.refreshPoints(USER)
    }
    const twice = await localRepository.listPointTransactions(USER)
    expect(
      twice.filter((r) => r.transactionKey.includes('weeklySweets')),
      '週ボーナスが増えている',
    ).toHaveLength(1)
  })
})
