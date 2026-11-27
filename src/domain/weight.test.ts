import { describe, expect, it } from 'vitest'
import {
  buildWeightSeries,
  countWeightRecords,
  formatWeightChange,
  formatWeightSummary,
  getFirstWeight,
  getLatestWeight,
  getWeightChange,
  getWeightChartDomain,
  getWeightEntries,
  hasRecentWeight,
  validateWeight,
} from './weight'
import { makeDayRecord } from '@/test/factories'

const records = [
  makeDayRecord('2026-08-03', { weight: 70 }),
  makeDayRecord('2026-08-04', { weight: null }),
  makeDayRecord('2026-08-05', { weight: 69.8 }),
  makeDayRecord('2026-08-08', { weight: 69.5 }),
  makeDayRecord('2026-08-15', { weight: 69 }),
]

describe('getWeightEntries', () => {
  it('記録がある日だけを日付順に返す', () => {
    expect(getWeightEntries(records).map((e) => e.date)).toEqual([
      '2026-08-03',
      '2026-08-05',
      '2026-08-08',
      '2026-08-15',
    ])
  })

  it('順序が乱れていても並べ替える', () => {
    const shuffled = [
      makeDayRecord('2026-08-15', { weight: 69 }),
      makeDayRecord('2026-08-03', { weight: 70 }),
    ]
    expect(getWeightEntries(shuffled)[0].date).toBe('2026-08-03')
  })

  it('記録が無ければ空', () => {
    expect(getWeightEntries([makeDayRecord('2026-08-03')])).toEqual([])
  })
})

describe('buildWeightSeries（7日移動平均）', () => {
  const series = buildWeightSeries(records)

  it('体重を記録した日だけが点になる', () => {
    expect(series).toHaveLength(4)
  })

  it('最初の1点だけでは平均を出さない', () => {
    expect(series[0].movingAverage).toBeNull()
  })

  it('窓の中に2件以上あれば平均を出す', () => {
    // 8/5 の窓は 7/30〜8/5 → 70, 69.8
    expect(series[1].movingAverage).toBe(69.9)
    // 8/8 の窓は 8/2〜8/8 → 70, 69.8, 69.5
    expect(series[2].movingAverage).toBe(69.8)
  })

  it('窓から外れた古い記録は平均に入れない', () => {
    // 8/15 の窓は 8/9〜8/15 → 69 のみ（1件なので null）
    expect(series[3].movingAverage).toBeNull()
  })

  it('窓の日数を変えられる', () => {
    const wide = buildWeightSeries(records, 30)
    expect(wide[3].movingAverage).not.toBeNull()
  })

  it('記録が無ければ空配列', () => {
    expect(buildWeightSeries([])).toEqual([])
  })
})

describe('最新・最初・変化量', () => {
  it('最新と最初を返す', () => {
    expect(getLatestWeight(records)).toEqual({ date: '2026-08-15', weight: 69 })
    expect(getFirstWeight(records)).toEqual({ date: '2026-08-03', weight: 70 })
  })

  it('記録が無ければ null', () => {
    expect(getLatestWeight([])).toBeNull()
    expect(getFirstWeight([])).toBeNull()
  })

  it('変化量は減っていれば負数', () => {
    expect(getWeightChange(records)).toBe(-1)
  })

  it('期間を絞れる', () => {
    expect(getWeightChange(records, '2026-08-05', '2026-08-08')).toBe(-0.3)
  })

  it('1件しか無ければ増減を語らない', () => {
    expect(getWeightChange([makeDayRecord('2026-08-03', { weight: 70 })])).toBeNull()
    expect(getWeightChange(records, '2026-08-15', '2026-08-15')).toBeNull()
  })
})

describe('validateWeight', () => {
  it('通常の値は通る', () => {
    expect(validateWeight(70)).toBeNull()
    expect(validateWeight(69.5)).toBeNull()
  })

  it('極端な値を弾く', () => {
    expect(validateWeight(10)).not.toBeNull()
    expect(validateWeight(400)).not.toBeNull()
    expect(validateWeight(Number.NaN)).not.toBeNull()
  })

  it('責める言い方をしない', () => {
    const message = validateWeight(400)
    for (const word of ['太', '重すぎ', '失敗']) {
      expect(message).not.toContain(word)
    }
  })
})

describe('formatWeightSummary（増減を評価しない）', () => {
  it('記録が無いときの案内', () => {
    expect(formatWeightSummary([])).toBe('まだ体重の記録はありません')
  })

  it('1件だけのとき', () => {
    expect(formatWeightSummary([makeDayRecord('2026-08-03', { weight: 70 })])).toBe(
      '70kg を記録しました',
    )
  })

  it('複数あるときは記録した回数を伝える', () => {
    expect(formatWeightSummary(records)).toBe('69kg（4回 記録しています）')
  })

  it('増減を評価する言葉を含まない', () => {
    const text = formatWeightSummary(records)
    for (const word of ['増え', '減っ', '太', '痩せ', '失敗']) {
      expect(text).not.toContain(word)
    }
  })
})

describe('formatWeightChange（増減を評価しない）', () => {
  it('記録が2件未満なら何も出さない', () => {
    expect(formatWeightChange(null)).toBeNull()
  })

  it('減っていればそのまま負数で示す', () => {
    expect(formatWeightChange(-1.2)).toBe('-1.2kg')
  })

  it('増えていても責める言葉を使わず数値だけ示す', () => {
    const text = formatWeightChange(0.8)
    expect(text).toBe('+0.8kg')
    for (const word of ['増え', '太', '食べすぎ', '失敗', '未達成']) {
      expect(text).not.toContain(word)
    }
  })

  it('変化が無いときの言い方', () => {
    expect(formatWeightChange(0)).toBe('変わっていません')
  })
})

describe('getWeightChartDomain', () => {
  it('記録が無ければ null', () => {
    expect(getWeightChartDomain([])).toBeNull()
  })

  it('変化が小さくても最低限の幅を確保する', () => {
    const series = buildWeightSeries([
      makeDayRecord('2026-08-03', { weight: 70 }),
      makeDayRecord('2026-08-04', { weight: 70.2 }),
    ])
    const domain = getWeightChartDomain(series)
    expect(domain).not.toBeNull()
    expect((domain as [number, number])[1] - (domain as [number, number])[0]).toBeGreaterThanOrEqual(4)
  })

  it('変化が大きいときは余白を足した範囲', () => {
    const series = buildWeightSeries([
      makeDayRecord('2026-08-03', { weight: 70 }),
      makeDayRecord('2026-08-04', { weight: 65 }),
    ])
    expect(getWeightChartDomain(series)).toEqual([64, 71])
  })
})

describe('補助的な判定', () => {
  it('記録した回数を数える', () => {
    expect(countWeightRecords(records)).toBe(4)
    expect(countWeightRecords([])).toBe(0)
  })

  it('直近に記録があるか判定する', () => {
    expect(hasRecentWeight(records, '2026-08-16')).toBe(true)
    expect(hasRecentWeight(records, '2026-08-25')).toBe(false)
    expect(hasRecentWeight([], '2026-08-16')).toBe(false)
  })
})
