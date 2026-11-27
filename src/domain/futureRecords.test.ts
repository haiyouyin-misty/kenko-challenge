/**
 * 未来の日の記録が、判定に混ざらないことの確認。
 *
 * ── なぜここを見るか ────────────────────────────
 * カレンダーは「次の月」を押して **いくらでも未来へ進める**。
 * 未来の日のボタンも押せる状態になっている（実機で確認）。
 * つまり母は、うっかり来月の日を押して記録できてしまう。
 *
 * ポイントの計算には未来を外す仕切りがある。
 *
 *   const target = records.filter((record) => record.date <= today)
 *
 * バッジと連続日数の側にも同じ仕切りが要る。
 * 無いと「まだ来ていない日」を数えてしまい、
 *   - 連続日数が実際より多く出る
 *   - 30日のバッジが、30日やる前に手に入る
 * ことになる。集めた意味が薄れてしまう。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { describe, expect, it } from 'vitest'
import { evaluateBadges } from './badges'
import { calculateStreak } from './streak'
import { getNextBadgeProgress } from './badges'
import { ACTIVITY_DEFINITIONS, type ActivitySetting, type DayRecord } from './types'

const TODAY = '2026-08-19'

const activities: ActivitySetting[] = ACTIVITY_DEFINITIONS.map((definition, index) => ({
  id: definition.kind,
  userId: 'u1',
  name: definition.label,
  emoji: definition.emoji,
  targetMinutes: 30,
  order: index,
  archived: false,
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
}))

function record(date: string, walking = 30): DayRecord {
  return {
    id: `r-${date}`,
    userId: 'u1',
    date,
    activityMinutes: { walking },
    activityTargets: { walking: 30 },
    walkingMinutes: walking,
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
  } as DayRecord
}

/** 指定日から n 日ぶんの連続した記録 */
function run(from: string, days: number): DayRecord[] {
  const out: DayRecord[] = []
  const start = new Date(`${from}T00:00:00.000Z`)
  for (let i = 0; i < days; i += 1) {
    const d = new Date(start.getTime() + i * 86400000)
    out.push(record(d.toISOString().slice(0, 10)))
  }
  return out
}

describe('未来の日はバッジの判定に数えない', () => {
  it('来月に 30 日ぶん入れても、30日のバッジは出ない', () => {
    // 今日は 8/19。9/01 から 30 日ぶんはすべて未来。
    const records = run('2026-09-01', 30)
    const earned = evaluateBadges({ records, today: TODAY, goals: [], activities })

    expect(earned, '未来の記録で 30日バッジが取れてしまう').not.toContain('thirtyDays')
    expect(earned).not.toContain('fourteenDays')
    expect(earned).not.toContain('sevenDays')
    expect(earned).not.toContain('threeDays')
  })

  it('未来の記録だけでは「はじめの一歩」も出ない', () => {
    const records = run('2026-09-01', 3)
    const earned = evaluateBadges({ records, today: TODAY, goals: [], activities })

    expect(earned, 'まだ来ていない日で最初のバッジが出る').not.toContain('firstStep')
  })

  it('未来の記録では「ウォーキングマスター」も出ない', () => {
    const records = run('2026-09-01', 25)
    const earned = evaluateBadges({ records, today: TODAY, goals: [], activities })

    expect(earned).not.toContain('walkingMaster')
  })

  it('今日までの記録は、これまでどおり数える', () => {
    const records = run('2026-08-17', 3) // 8/17・8/18・8/19（今日まで）
    const earned = evaluateBadges({ records, today: TODAY, goals: [], activities })

    expect(earned, '今日までの記録が数えられていない').toContain('firstStep')
    expect(earned).toContain('threeDays')
  })

  it('今日までと未来が混ざっていても、今日までだけを数える', () => {
    // 8/18・8/19（2 日）＋ 未来 8/20〜8/24（5 日）
    const records = [...run('2026-08-18', 2), ...run('2026-08-20', 5)]
    const earned = evaluateBadges({ records, today: TODAY, goals: [], activities })

    expect(earned).toContain('firstStep')
    expect(earned, '未来の 5 日を足して 7 日にしてしまっている').not.toContain(
      'sevenDays',
    )
    expect(earned, '未来を足して 3 日にしてしまっている').not.toContain('threeDays')
  })
})

describe('未来の日は連続日数にも数えない', () => {
  it('いまの連続日数に未来を含めない', () => {
    // 8/18・8/19（今日まで 2 日）＋ 未来 8/20〜8/24
    const records = [...run('2026-08-18', 2), ...run('2026-08-20', 5)]
    expect(
      calculateStreak(records, TODAY, activities),
      '未来を足して連続日数が増えている',
    ).toBe(2)
  })
})

describe('未来の日は「つぎの目標」にも影響しない', () => {
  it('未来の記録で進み具合が進まない', () => {
    const onlyFuture = getNextBadgeProgress({
      records: run('2026-09-01', 10),
      today: TODAY,
      goals: [],
      activities,
    })
    const nothing = getNextBadgeProgress({
      records: [],
      today: TODAY,
      goals: [],
      activities,
    })

    expect(onlyFuture?.current ?? 0, '未来の記録で進み具合が進んでいる').toBe(
      nothing?.current ?? 0,
    )
  })
})
