import { describe, expect, it } from 'vitest'
import { buildShareText, buildWeeklyMessages, buildWeeklyReport } from './report'
import { buildExpectedTransactions } from './points'
import { makeDayRecord, makeTransaction } from '@/test/factories'
import type { DayRecord } from './types'

/** 2026-08-03(月) 〜 2026-08-09(日) の週 */
const thisWeek: DayRecord[] = [
  makeDayRecord('2026-08-03', { walkingMinutes: 30, trampolineMinutes: 30 }),
  makeDayRecord('2026-08-04', { walkingMinutes: 30 }),
  makeDayRecord('2026-08-05', { walkingMinutes: 30, trampolineMinutes: 30 }),
  makeDayRecord('2026-08-06', { trampolineMinutes: 30, ateSweets: true }),
  makeDayRecord('2026-08-07', { walkingMinutes: 20 }),
  makeDayRecord('2026-08-08', { walkingMinutes: 30, trampolineMinutes: 30, ateSweets: true }),
  makeDayRecord('2026-08-09', { isLightMode: true }),
]

/** 前週 2026-07-27(月) 〜 2026-08-02(日) */
const lastWeek: DayRecord[] = [
  makeDayRecord('2026-07-27', { walkingMinutes: 30 }),
  makeDayRecord('2026-07-28', { walkingMinutes: 30 }),
  makeDayRecord('2026-07-29', { trampolineMinutes: 30 }),
]

function transactionsFor(records: DayRecord[], today: string) {
  return buildExpectedTransactions(records, today).map((draft) => makeTransaction(draft))
}

describe('buildWeeklyReport', () => {
  const records = [...lastWeek, ...thisWeek]
  const report = buildWeeklyReport(
    records,
    transactionsFor(records, '2026-08-09'),
    '2026-08-03',
    '2026-08-09',
  )

  it('週の範囲を月曜〜日曜で切る', () => {
    expect(report.weekStart).toBe('2026-08-03')
    expect(report.weekEnd).toBe('2026-08-09')
  })

  it('達成日数を集計する', () => {
    expect(report.walkingAchievedDays).toBe(4)
    expect(report.trampolineAchievedDays).toBe(4)
    expect(report.dumbbellAchievedDays).toBe(0)
    expect(report.bothAchievedDays).toBe(3)
  })

  it('ダンベルトレーニングの日数も数える', () => {
    const withDumbbell = [
      ...thisWeek,
      makeDayRecord('2026-08-05', { walkingMinutes: 30, dumbbellMinutes: 30 }),
    ]
    const dumbbellReport = buildWeeklyReport(
      withDumbbell,
      transactionsFor(withDumbbell, '2026-08-09'),
      '2026-08-03',
      '2026-08-09',
    )
    expect(dumbbellReport.dumbbellAchievedDays).toBe(1)
  })

  it('積み重ねた日とおやすみの日を分けて数える', () => {
    expect(report.activeDays).toBe(6)
    expect(report.restDays).toBe(1)
  })

  it('甘いものの回数を数える', () => {
    expect(report.sweetCount).toBe(2)
  })

  it('今週のポイントを集計する', () => {
    // 日別: 8/3:25 8/4:10 8/5:25 8/6:10 8/7:0 8/8:25 8/9:0 = 95
    // + 甘いもの週間ボーナス 20
    // + 復帰ボーナス 5（前週 7/29 から4日あけて 8/3 に再開）
    expect(report.points).toBe(120)
  })

  it('前週と比較できる', () => {
    expect(report.previous).not.toBeNull()
    expect(report.previous?.walkingAchievedDays).toBe(2)
  })

  it('前週に記録が無ければ比較しない', () => {
    const onlyThisWeek = buildWeeklyReport(
      thisWeek,
      transactionsFor(thisWeek, '2026-08-09'),
      '2026-08-03',
      '2026-08-09',
    )
    expect(onlyThisWeek.previous).toBeNull()
  })

  it('月の累計を集計する', () => {
    // 8月に入ってからの達成日: 8/3,8/4,8/5,8/6,8/8
    expect(report.monthAchievementDays).toBe(5)
  })

  it('週の途中でも壊れない', () => {
    const partial = buildWeeklyReport(
      thisWeek,
      transactionsFor(thisWeek, '2026-08-05'),
      '2026-08-03',
      '2026-08-05',
    )
    expect(partial.countedDays).toBe(3)
    expect(partial.achievementRate).toBeCloseTo(1)
  })
})

describe('buildWeeklyMessages（責めない文言）', () => {
  const records = [...lastWeek, ...thisWeek]
  const report = buildWeeklyReport(
    records,
    transactionsFor(records, '2026-08-09'),
    '2026-08-03',
    '2026-08-09',
  )

  it('増えた項目を具体的に称える', () => {
    const messages = buildWeeklyMessages(report)
    expect(messages.join('\n')).toContain('先週よりウォーキングが2日 増えました！')
  })

  it('積み重ねた日数を伝える', () => {
    expect(buildWeeklyMessages(report).join('\n')).toContain('今週は6日 積み重ねました')
  })

  it('おやすみの日を肯定的に扱う', () => {
    expect(buildWeeklyMessages(report).join('\n')).toContain(
      'おやすみにした日が1日 ありました。上手に休めています',
    )
  })

  it('おやすみを選んでも運動した日は、おやすみの日として伝えない', () => {
    const moved = [
      ...lastWeek,
      ...thisWeek.filter((record) => record.date !== '2026-08-09'),
      makeDayRecord('2026-08-09', { isLightMode: true, walkingMinutes: 10 }),
    ]
    const movedReport = buildWeeklyReport(
      moved,
      transactionsFor(moved, '2026-08-09'),
      '2026-08-03',
      '2026-08-09',
    )
    expect(movedReport.restDays).toBe(0)
    expect(buildWeeklyMessages(movedReport).join('\n')).not.toContain('おやすみ')
  })

  it('減った項目には触れない（減少・失敗の表現を出さない）', () => {
    // 今週の方が少ないケースを作る
    const fewer = [
      ...thisWeek,
      makeDayRecord('2026-08-10', { walkingMinutes: 30 }),
    ]
    const nextWeekReport = buildWeeklyReport(
      fewer,
      transactionsFor(fewer, '2026-08-16'),
      '2026-08-10',
      '2026-08-16',
    )
    const text = buildWeeklyMessages(nextWeekReport).join('\n')
    for (const forbidden of ['減', '失敗', '未達成', 'サボ', '悪化', '食べすぎ']) {
      expect(text).not.toContain(forbidden)
    }
  })

  it('記録が無い週でも前向きに促す', () => {
    const empty = buildWeeklyReport([], [], '2026-08-03', '2026-08-09')
    expect(buildWeeklyMessages(empty).join('\n')).toContain('できるところから')
  })
})

describe('buildShareText', () => {
  const records = [...lastWeek, ...thisWeek]
  const report = buildWeeklyReport(
    records,
    transactionsFor(records, '2026-08-09'),
    '2026-08-03',
    '2026-08-09',
  )

  it('仕様どおりの書式で出力する', () => {
    const text = buildShareText(report, { goalLine: '健康診断まであと42日！' })
    expect(text).toBe(
      [
        '今週の健康チャレンジ',
        '',
        '🚶 ウォーキング：4/7日',
        '⭐ トランポリン：4/7日',
        '🏋️ ダンベルトレーニング：0/7日',
        '👑 ウォーキング＋トランポリン：3日',
        '🍰 甘いもの：2/2回',
        '🏆 今週：120pt',
        '🔥 今月：5日達成',
        '',
        '健康診断まであと42日！',
        '',
        'また来週も少しずつ頑張ります！',
      ].join('\n'),
    )
  })

  it('目標が無ければその行を省く', () => {
    const text = buildShareText(report)
    expect(text).not.toContain('健康診断')
    expect(text).toContain('また来週も少しずつ頑張ります！')
  })
})
