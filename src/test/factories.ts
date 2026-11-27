/**
 * テスト用のデータ生成ヘルパー。
 * アプリ本体からは参照しない。
 *
 * ここで作るのは **すべて架空のデータ**。
 * 実在の人物の名前・健康情報は決して書かない。
 */

import type { BusinessDate } from '@/domain/date'
import type {
  DayRecord,
  GoalEvent,
  PointTransaction,
  PointTransactionDraft,
  Reward,
} from '@/domain/types'

export const TEST_USER_ID = 'test-user-1'

export function makeDayRecord(
  date: BusinessDate,
  overrides: Partial<DayRecord> = {},
): DayRecord {
  return {
    id: `record-${date}`,
    userId: TEST_USER_ID,
    date,
    walkingMinutes: 0,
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
    ...overrides,
  }
}

/**
 * v1 時代の記録（`dumbbellMinutes` を持たない）を作る。
 * 後方互換のテスト専用。
 */
export function makeLegacyDayRecord(
  date: BusinessDate,
  overrides: Partial<DayRecord> = {},
): DayRecord {
  const record = makeDayRecord(date, overrides)
  const legacy = { ...record } as Partial<DayRecord>
  delete legacy.dumbbellMinutes
  return legacy as DayRecord
}

export function makeGoalEvent(
  date: BusinessDate,
  overrides: Partial<GoalEvent> = {},
): GoalEvent {
  return {
    id: `goal-${date}`,
    userId: TEST_USER_ID,
    title: '健康診断',
    date,
    type: 'healthCheckup',
    memo: '',
    isPrimary: true,
    createdAt: '2026-08-03T00:00:00.000Z',
    updatedAt: '2026-08-03T00:00:00.000Z',
    ...overrides,
  }
}

export function makeReward(overrides: Partial<Reward> = {}): Reward {
  return {
    id: 'reward-1',
    userId: TEST_USER_ID,
    title: 'ちょっとしたご褒美',
    requiredPoints: 100,
    description: '',
    redeemed: false,
    redeemedAt: null,
    createdAt: '2026-08-03T00:00:00.000Z',
    updatedAt: '2026-08-03T00:00:00.000Z',
    ...overrides,
  }
}

export function makeTransaction(
  draft: PointTransactionDraft,
  id = `tx-${draft.transactionKey}`,
): PointTransaction {
  return {
    id,
    userId: TEST_USER_ID,
    createdAt: '2026-08-03T00:00:00.000Z',
    ...draft,
  }
}

/** 連続する日付の記録をまとめて作る */
export function makeConsecutiveRecords(
  dates: readonly BusinessDate[],
  overrides: Partial<DayRecord> = {},
): DayRecord[] {
  return dates.map((date) => makeDayRecord(date, overrides))
}
