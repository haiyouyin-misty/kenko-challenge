import { describe, expect, it } from 'vitest'
import {
  buildActivityBreakdown,
  buildContinuityStats,
  calculateLongestStreak,
  calculateStreak,
  calculateWeeklyAchievementRate,
  countComebacks,
  formatMinutes,
  summarizeActivity,
} from './streak'
import { makeDayRecord } from '@/test/factories'

const walked = { walkingMinutes: 30 }

describe('calculateStreak', () => {
  it('記録が無ければ 0', () => {
    expect(calculateStreak([], '2026-08-05')).toBe(0)
  })

  it('今日まで続いていれば その日数', () => {
    const records = [
      makeDayRecord('2026-08-03', walked),
      makeDayRecord('2026-08-04', walked),
      makeDayRecord('2026-08-05', walked),
    ]
    expect(calculateStreak(records, '2026-08-05')).toBe(3)
  })

  it('今日まだ記録していなくても、昨日まで続いていれば途切れない', () => {
    const records = [
      makeDayRecord('2026-08-03', walked),
      makeDayRecord('2026-08-04', walked),
    ]
    // 朝アプリを開いた時点で 0 と表示されないこと
    expect(calculateStreak(records, '2026-08-05')).toBe(2)
  })

  it('2日以上あいたら 0', () => {
    const records = [makeDayRecord('2026-08-03', walked)]
    expect(calculateStreak(records, '2026-08-06')).toBe(0)
  })

  it('30分未満でも「積み重ねた日」として続く', () => {
    const records = [
      makeDayRecord('2026-08-03', { walkingMinutes: 10 }),
      makeDayRecord('2026-08-04', { trampolineMinutes: 5 }),
    ]
    expect(calculateStreak(records, '2026-08-04')).toBe(2)
  })

  it('おやすみの日（以前のコンディション調整日）も連続に含まれる', () => {
    const records = [
      makeDayRecord('2026-08-03', walked),
      makeDayRecord('2026-08-04', { isLightMode: true }),
      makeDayRecord('2026-08-05', walked),
    ]
    expect(calculateStreak(records, '2026-08-05')).toBe(3)
  })

  it('0分でおやすみでもない日は連続に含まれない', () => {
    const records = [
      makeDayRecord('2026-08-03', walked),
      makeDayRecord('2026-08-04', { memo: '記録だけ' }),
      makeDayRecord('2026-08-05', walked),
    ]
    expect(calculateStreak(records, '2026-08-05')).toBe(1)
  })

  it('月をまたいで続く', () => {
    const records = [
      makeDayRecord('2026-08-30', walked),
      makeDayRecord('2026-08-31', walked),
      makeDayRecord('2026-09-01', walked),
    ]
    expect(calculateStreak(records, '2026-09-01')).toBe(3)
  })

  it('年をまたいで続く', () => {
    const records = [
      makeDayRecord('2026-12-30', walked),
      makeDayRecord('2026-12-31', walked),
      makeDayRecord('2027-01-01', walked),
    ]
    expect(calculateStreak(records, '2027-01-01')).toBe(3)
  })
})

describe('calculateLongestStreak', () => {
  it('記録が無ければ 0', () => {
    expect(calculateLongestStreak([])).toBe(0)
  })

  it('最も長い連続を返す', () => {
    const records = [
      makeDayRecord('2026-08-03', walked),
      makeDayRecord('2026-08-04', walked),
      // 8/5 は休み
      makeDayRecord('2026-08-06', walked),
      makeDayRecord('2026-08-07', walked),
      makeDayRecord('2026-08-08', walked),
    ]
    expect(calculateLongestStreak(records)).toBe(3)
  })

  it('連続が途切れても最長記録は減らない', () => {
    const records = [
      makeDayRecord('2026-08-03', walked),
      makeDayRecord('2026-08-04', walked),
      makeDayRecord('2026-08-05', walked),
      makeDayRecord('2026-08-20', walked),
    ]
    expect(calculateLongestStreak(records)).toBe(3)
  })
})

describe('countComebacks', () => {
  it('休みなく続いていれば 0', () => {
    const records = [
      makeDayRecord('2026-08-03', walked),
      makeDayRecord('2026-08-04', walked),
    ]
    expect(countComebacks(records)).toBe(0)
  })

  it('お休みを挟んで戻った回数を数える', () => {
    const records = [
      makeDayRecord('2026-08-03', walked),
      makeDayRecord('2026-08-06', walked), // 1回目の復帰
      makeDayRecord('2026-08-07', walked),
      makeDayRecord('2026-08-15', walked), // 2回目の復帰
    ]
    expect(countComebacks(records)).toBe(2)
  })
})

describe('calculateWeeklyAchievementRate', () => {
  // 2026-08-03(月) 〜 2026-08-09(日)
  it('週の初日に1日達成すれば 100%（経過日数が分母）', () => {
    const records = [makeDayRecord('2026-08-03', walked)]
    expect(calculateWeeklyAchievementRate(records, '2026-08-03', '2026-08-03')).toBe(1)
  })

  it('週の途中は経過日数を分母にする', () => {
    const records = [
      makeDayRecord('2026-08-03', walked),
      makeDayRecord('2026-08-04', walked),
    ]
    // 3日経過して2日達成
    expect(calculateWeeklyAchievementRate(records, '2026-08-03', '2026-08-05')).toBeCloseTo(
      2 / 3,
    )
  })

  it('週が終わっていれば分母は7', () => {
    const records = [
      makeDayRecord('2026-08-03', walked),
      makeDayRecord('2026-08-04', walked),
    ]
    expect(calculateWeeklyAchievementRate(records, '2026-08-03', '2026-08-20')).toBeCloseTo(
      2 / 7,
    )
  })

  it('30分未満は達成に数えない', () => {
    const records = [makeDayRecord('2026-08-03', { walkingMinutes: 20 })]
    expect(calculateWeeklyAchievementRate(records, '2026-08-03', '2026-08-03')).toBe(0)
  })
})

describe('summarizeActivity', () => {
  const records = [
    makeDayRecord('2026-08-03', { walkingMinutes: 30, trampolineMinutes: 30 }),
    makeDayRecord('2026-08-04', { walkingMinutes: 30 }),
    makeDayRecord('2026-08-05', { trampolineMinutes: 45 }),
    makeDayRecord('2026-08-06', { walkingMinutes: 15 }),
    makeDayRecord('2026-08-07', { isLightMode: true }),
    makeDayRecord('2026-08-20', { walkingMinutes: 30 }), // 範囲外
  ]

  const totals = summarizeActivity(records, '2026-08-03', '2026-08-09')

  it('期間内だけを集計する', () => {
    expect(totals.walkingAchievedDays).toBe(2)
    expect(totals.trampolineAchievedDays).toBe(2)
    expect(totals.bothAchievedDays).toBe(1)
  })

  it('少しでも動いた日を数える', () => {
    expect(totals.activeDays).toBe(4)
  })

  it('おやすみの日（運動の記録が無い日）を数える', () => {
    expect(totals.restDays).toBe(1)
  })

  it('おやすみを選んでも運動した日は、おやすみの日に数えない（少しでも動いた日には数える）', () => {
    const withMovedRestDay = [
      ...records,
      makeDayRecord('2026-08-08', { isLightMode: true, walkingMinutes: 10 }),
    ]
    const movedTotals = summarizeActivity(withMovedRestDay, '2026-08-03', '2026-08-09')
    expect(movedTotals.restDays).toBe(1)
    expect(movedTotals.activeDays).toBe(5)
  })

  it('合計時間を集計する', () => {
    expect(totals.totalWalkingMinutes).toBe(75)
    expect(totals.totalTrampolineMinutes).toBe(75)
  })
})

describe('buildActivityBreakdown', () => {
  const records = [
    makeDayRecord('2026-08-03', {
      walkingMinutes: 30,
      trampolineMinutes: 20,
      dumbbellMinutes: 30,
    }),
    makeDayRecord('2026-08-04', { walkingMinutes: 15, dumbbellMinutes: 45 }),
  ]
  const breakdown = buildActivityBreakdown(
    summarizeActivity(records, '2026-08-03', '2026-08-04'),
  )

  it('3種目すべてを、定義された順番で返す', () => {
    expect(breakdown.map((item) => item.kind)).toEqual([
      'walking',
      'trampoline',
      'dumbbell',
    ])
  })

  it('達成日数と合計時間を運動ごとに返す', () => {
    expect(breakdown[0]).toMatchObject({ achievedDays: 1, totalMinutes: 45 })
    expect(breakdown[1]).toMatchObject({ achievedDays: 0, totalMinutes: 20 })
    expect(breakdown[2]).toMatchObject({ achievedDays: 2, totalMinutes: 75 })
  })

  it('ダンベルトレーニングは略さない名前で返す', () => {
    expect(breakdown[2].label).toBe('ダンベルトレーニング')
  })

  it('30分に届かない日の時間も切り捨てない', () => {
    // 15分・20分は達成日数には入らないが、合計時間には必ず含める
    expect(breakdown[0].totalMinutes).toBe(45)
    expect(breakdown[1].totalMinutes).toBe(20)
  })
})

describe('formatMinutes', () => {
  it('60分未満はそのまま分で返す', () => {
    expect(formatMinutes(45)).toBe('45分')
  })

  it('ちょうど時間なら分を出さない', () => {
    expect(formatMinutes(120)).toBe('2時間')
  })

  it('時間と分を組み合わせる', () => {
    expect(formatMinutes(80)).toBe('1時間20分')
  })

  it('0分は責めない言い方にする', () => {
    expect(formatMinutes(0)).toBe('まだ記録がありません')
    expect(formatMinutes(-5)).toBe('まだ記録がありません')
    // 「0分」「未達成」のような数字での突きつけをしない
    expect(formatMinutes(0)).not.toContain('0')
  })
})

describe('buildContinuityStats', () => {
  it('失われない指標をまとめて返す', () => {
    const records = [
      makeDayRecord('2026-08-03', walked),
      makeDayRecord('2026-08-04', walked),
      makeDayRecord('2026-08-08', walked),
    ]
    const stats = buildContinuityStats(records, '2026-08-08')

    expect(stats.currentStreak).toBe(1)
    expect(stats.longestStreak).toBe(2)
    expect(stats.totalActiveDays).toBe(3)
    expect(stats.totalAchievementDays).toBe(3)
    expect(stats.monthActiveDays).toBe(3)
    expect(stats.comebackCount).toBe(1)
  })

  it('連続が途切れても累計と最長は残る', () => {
    const records = [
      makeDayRecord('2026-08-01', walked),
      makeDayRecord('2026-08-02', walked),
      makeDayRecord('2026-08-03', walked),
    ]
    const stats = buildContinuityStats(records, '2026-08-10')

    expect(stats.currentStreak).toBe(0)
    expect(stats.longestStreak).toBe(3)
    expect(stats.totalActiveDays).toBe(3)
  })
})
