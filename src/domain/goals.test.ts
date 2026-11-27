import { describe, expect, it } from 'vitest'
import {
  buildGoalProgress,
  formatCountdownLabel,
  formatGoalEncouragement,
  getDaysUntilGoal,
  getGoalStartDate,
  getPrimaryGoal,
} from './goals'
import { makeDayRecord, makeGoalEvent } from '@/test/factories'

describe('getDaysUntilGoal', () => {
  it('健康診断 2026-10-15 は 2026-08-03 から 73日', () => {
    expect(getDaysUntilGoal(makeGoalEvent('2026-10-15'), '2026-08-03')).toBe(73)
  })

  it('当日は 0', () => {
    expect(getDaysUntilGoal(makeGoalEvent('2026-08-03'), '2026-08-03')).toBe(0)
  })

  it('過ぎた日は負数', () => {
    expect(getDaysUntilGoal(makeGoalEvent('2026-08-01'), '2026-08-03')).toBe(-2)
  })

  it('年をまたいでも正しい', () => {
    expect(getDaysUntilGoal(makeGoalEvent('2027-01-01'), '2026-12-25')).toBe(7)
  })
})

describe('getPrimaryGoal', () => {
  it('目標が無ければ null', () => {
    expect(getPrimaryGoal([], '2026-08-03')).toBeNull()
  })

  it('isPrimary の目標を返す', () => {
    const goals = [
      makeGoalEvent('2026-09-01', { id: 'a', isPrimary: false }),
      makeGoalEvent('2026-10-15', { id: 'b', isPrimary: true }),
    ]
    expect(getPrimaryGoal(goals, '2026-08-03')?.id).toBe('b')
  })

  it('isPrimary が無ければ、最も近い未来の目標を返す', () => {
    const goals = [
      makeGoalEvent('2026-12-01', { id: 'far', isPrimary: false }),
      makeGoalEvent('2026-09-01', { id: 'near', isPrimary: false }),
    ]
    expect(getPrimaryGoal(goals, '2026-08-03')?.id).toBe('near')
  })

  it('過ぎた目標しか無ければ null', () => {
    const goals = [makeGoalEvent('2026-07-01', { isPrimary: false })]
    expect(getPrimaryGoal(goals, '2026-08-03')).toBeNull()
  })
})

describe('formatCountdownLabel', () => {
  it('未来は「あと○日」', () => {
    expect(formatCountdownLabel(makeGoalEvent('2026-10-15'), '2026-08-03')).toBe(
      '健康診断まで あと73日',
    )
  })

  it('当日', () => {
    expect(formatCountdownLabel(makeGoalEvent('2026-08-03'), '2026-08-03')).toBe(
      '今日は健康診断の日です',
    )
  })

  it('過去', () => {
    expect(formatCountdownLabel(makeGoalEvent('2026-08-01'), '2026-08-03')).toBe(
      '健康診断から 2日 たちました',
    )
  })
})

describe('buildGoalProgress', () => {
  const goal = makeGoalEvent('2026-10-15', { createdAt: '2026-08-03T00:00:00.000Z' })

  it('設定日を JST の業務日として扱う', () => {
    // 2026-08-02T15:30:00Z = 2026-08-03 00:30 JST
    const jstGoal = makeGoalEvent('2026-10-15', { createdAt: '2026-08-02T15:30:00.000Z' })
    expect(getGoalStartDate(jstGoal)).toBe('2026-08-03')
  })

  it('設定後の積み重ねを集計する', () => {
    const records = [
      makeDayRecord('2026-08-01', { walkingMinutes: 30 }), // 設定前なので数えない
      makeDayRecord('2026-08-03', { walkingMinutes: 30, trampolineMinutes: 30 }),
      makeDayRecord('2026-08-04', { walkingMinutes: 45 }),
      makeDayRecord('2026-08-05', { walkingMinutes: 10 }),
    ]
    const progress = buildGoalProgress(goal, records, '2026-08-05')

    expect(progress.startDate).toBe('2026-08-03')
    expect(progress.daysSinceStart).toBe(3)
    expect(progress.achievementDays).toBe(2)
    expect(progress.activeDays).toBe(3)
    expect(progress.totalWalkingMinutes).toBe(85)
    expect(progress.totalTrampolineMinutes).toBe(30)
    expect(progress.achievementRate).toBeCloseTo(2 / 3)
  })

  it('体重は記録が2件以上あるときだけ差を出す', () => {
    const oneWeight = [makeDayRecord('2026-08-03', { weight: 70 })]
    expect(buildGoalProgress(goal, oneWeight, '2026-08-05').weightChange).toBeNull()

    const twoWeights = [
      makeDayRecord('2026-08-03', { weight: 70 }),
      makeDayRecord('2026-08-05', { weight: 69.4 }),
    ]
    expect(buildGoalProgress(goal, twoWeights, '2026-08-05').weightChange).toBe(-0.6)
  })

  it('記録が無くても壊れない', () => {
    const progress = buildGoalProgress(goal, [], '2026-08-03')
    expect(progress.achievementDays).toBe(0)
    expect(progress.achievementRate).toBe(0)
    expect(progress.daysSinceStart).toBe(1)
  })

  it('当日・過去を判定する', () => {
    expect(buildGoalProgress(goal, [], '2026-10-15').isToday).toBe(true)
    expect(buildGoalProgress(goal, [], '2026-10-16').isPast).toBe(true)
  })
})

describe('formatGoalEncouragement（不安を煽らない）', () => {
  const goal = makeGoalEvent('2026-10-15', { createdAt: '2026-08-03T00:00:00.000Z' })
  const records = [
    makeDayRecord('2026-08-03', { walkingMinutes: 30 }),
    makeDayRecord('2026-08-04', { walkingMinutes: 30 }),
  ]

  it('積み重ねた日数を前向きに伝える', () => {
    const text = formatGoalEncouragement(buildGoalProgress(goal, records, '2026-08-04'))
    expect(text).toContain('あと72日')
    expect(text).toContain('2日 積み重ねています')
  })

  it('まだ記録が無い日も、始めることを促す', () => {
    const text = formatGoalEncouragement(buildGoalProgress(goal, [], '2026-08-03'))
    expect(text).toContain('今日から少しずつ')
  })

  it('体重や不足分に触れない', () => {
    const text = formatGoalEncouragement(buildGoalProgress(goal, records, '2026-08-04'))
    for (const forbidden of ['kg', '痩せ', '間に合', '失敗', '未達成']) {
      expect(text).not.toContain(forbidden)
    }
  })
})
