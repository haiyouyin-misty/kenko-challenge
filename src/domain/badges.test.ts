import { describe, expect, it } from 'vitest'
import { countSweetsControlledWeeks, evaluateBadges, getNextBadgeProgress } from './badges'
import type { BadgeContext } from './badges'
import { addDays } from './date'
import type { BusinessDate } from './date'
import type { DayRecord } from './types'
import { BADGE_DEFINITIONS } from './types'
import { makeDayRecord, makeGoalEvent } from '@/test/factories'

function consecutive(
  start: BusinessDate,
  days: number,
  overrides: Partial<DayRecord> = {},
): DayRecord[] {
  return Array.from({ length: days }, (_, index) =>
    makeDayRecord(addDays(start, index), { walkingMinutes: 30, ...overrides }),
  )
}

function context(overrides: Partial<BadgeContext> = {}): BadgeContext {
  return {
    records: [],
    today: '2026-08-03',
    goals: [],
    ...overrides,
  }
}

describe('evaluateBadges', () => {
  it('記録が無ければ何も獲得しない', () => {
    expect(evaluateBadges(context())).toEqual([])
  })

  it('はじめての記録で「はじめの一歩」', () => {
    const badges = evaluateBadges(
      context({ records: [makeDayRecord('2026-08-03', { walkingMinutes: 10 })] }),
    )
    expect(badges).toContain('firstStep')
  })

  it('連続日数でバッジが段階的に増える', () => {
    const at = (days: number) =>
      evaluateBadges(
        context({ records: consecutive('2026-08-03', days), today: addDays('2026-08-03', days - 1) }),
      )

    expect(at(2)).not.toContain('threeDays')
    expect(at(3)).toContain('threeDays')
    expect(at(3)).not.toContain('sevenDays')
    expect(at(7)).toContain('sevenDays')
    expect(at(14)).toContain('fourteenDays')
    expect(at(30)).toContain('thirtyDays')
  })

  it('連続が途切れてもバッジは失われない', () => {
    const records = [
      ...consecutive('2026-08-03', 7),
      makeDayRecord('2026-09-20', { walkingMinutes: 30 }),
    ]
    const badges = evaluateBadges(context({ records, today: '2026-09-20' }))
    expect(badges).toContain('sevenDays')
  })

  it('ウォーキング20日で「ウォーキングマスター」', () => {
    const records = consecutive('2026-08-03', 20, { walkingMinutes: 30 })
    const badges = evaluateBadges(context({ records, today: '2026-08-22' }))
    expect(badges).toContain('walkingMaster')
    expect(badges).not.toContain('trampolineMaster')
  })

  it('トランポリン20日で「トランポリンマスター」', () => {
    const records = consecutive('2026-08-03', 20, {
      walkingMinutes: 0,
      trampolineMinutes: 30,
    })
    const badges = evaluateBadges(context({ records, today: '2026-08-22' }))
    expect(badges).toContain('trampolineMaster')
  })

  it('お休みから戻ると「おかえりバッジ」', () => {
    const records = [
      makeDayRecord('2026-08-03', { walkingMinutes: 30 }),
      makeDayRecord('2026-08-07', { walkingMinutes: 30 }),
    ]
    expect(evaluateBadges(context({ records, today: '2026-08-07' }))).toContain(
      'welcomeBack',
    )
  })

  it('目標を決めて14日達成すると「目標日に向かって継続」', () => {
    const records = consecutive('2026-08-03', 14)
    const goals = [makeGoalEvent('2026-10-15', { createdAt: '2026-08-03T00:00:00.000Z' })]

    expect(
      evaluateBadges(context({ records, goals, today: '2026-08-16' })),
    ).toContain('towardGoal')

    expect(
      evaluateBadges(context({ records: consecutive('2026-08-03', 13), goals, today: '2026-08-15' })),
    ).not.toContain('towardGoal')
  })

  it('目標が無ければ「目標日に向かって継続」は取れない', () => {
    const records = consecutive('2026-08-03', 30)
    expect(evaluateBadges(context({ records, today: '2026-09-01' }))).not.toContain(
      'towardGoal',
    )
  })

  it('ダンベルトレーニング20日で「ダンベルトレーニングマスター」', () => {
    const records = consecutive('2026-08-03', 20, {
      walkingMinutes: 0,
      dumbbellMinutes: 30,
    })
    const badges = evaluateBadges(context({ records, today: '2026-08-22' }))
    expect(badges).toContain('dumbbellMaster')
    expect(badges).not.toContain('walkingMaster')
    expect(badges).not.toContain('trampolineMaster')
  })

  it('ダンベルだけの日も継続と達成に数える', () => {
    const records = consecutive('2026-08-03', 3, {
      walkingMinutes: 0,
      dumbbellMinutes: 30,
    })
    const badges = evaluateBadges(context({ records, today: '2026-08-05' }))
    expect(badges).toContain('firstStep')
    expect(badges).toContain('threeDays')
  })

  it('返すバッジは全て定義済みのもの', () => {
    const known = new Set(BADGE_DEFINITIONS.map((badge) => badge.id))
    const records = consecutive('2026-08-03', 30, {
      walkingMinutes: 30,
      trampolineMinutes: 30,
      dumbbellMinutes: 30,
    })
    const goals = [makeGoalEvent('2026-10-15', { createdAt: '2026-08-03T00:00:00.000Z' })]
    const badges = evaluateBadges(context({ records, goals, today: '2026-09-01' }))
    for (const badge of badges) {
      expect(known.has(badge)).toBe(true)
    }
  })
})

describe('countSweetsControlledWeeks', () => {
  it('目安内で終わった週を数える', () => {
    const records = [
      // 2026-08-03 週: 1回 → 条件内
      makeDayRecord('2026-08-03', { ateSweets: true }),
      // 2026-08-10 週: 3回 → 対象外
      makeDayRecord('2026-08-10', { ateSweets: true }),
      makeDayRecord('2026-08-11', { ateSweets: true }),
      makeDayRecord('2026-08-12', { ateSweets: true }),
      // 2026-08-17 週: 0回 → 条件内
      makeDayRecord('2026-08-17', { walkingMinutes: 30 }),
    ]
    expect(countSweetsControlledWeeks(records, '2026-08-30')).toBe(2)
  })

  it('まだ終わっていない週は数えない', () => {
    const records = [makeDayRecord('2026-08-03', { walkingMinutes: 30 })]
    expect(countSweetsControlledWeeks(records, '2026-08-05')).toBe(0)
    expect(countSweetsControlledWeeks(records, '2026-08-09')).toBe(1)
  })

  it('4週たまると「スイーツコントロール」', () => {
    const records = [
      makeDayRecord('2026-08-03', { walkingMinutes: 30 }),
      makeDayRecord('2026-08-10', { walkingMinutes: 30 }),
      makeDayRecord('2026-08-17', { walkingMinutes: 30 }),
      makeDayRecord('2026-08-24', { walkingMinutes: 30 }),
    ]
    expect(evaluateBadges(context({ records, today: '2026-09-01' }))).toContain(
      'sweetsControl',
    )
  })
})

describe('getNextBadgeProgress', () => {
  it('次に手が届くバッジを返す', () => {
    const records = consecutive('2026-08-03', 4)
    const progress = getNextBadgeProgress(context({ records, today: '2026-08-06' }))
    expect(progress).toEqual({ badgeId: 'sevenDays', current: 4, target: 7 })
  })

  it('全て取得済みなら null', () => {
    const records = consecutive('2026-08-03', 30)
    expect(getNextBadgeProgress(context({ records, today: '2026-09-01' }))).toBeNull()
  })
})
