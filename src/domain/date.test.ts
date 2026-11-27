import { describe, expect, it } from 'vitest'
import {
  addDays,
  compareBusinessDate,
  daysOfWeek,
  differenceInDays,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  formatJapaneseDate,
  formatJapaneseDateWithYear,
  formatJapaneseMonth,
  getDayOfWeek,
  getDaysUntil,
  getMonthKey,
  getWeekKey,
  getWeekdayLabelJa,
  isSameMonth,
  isSameWeek,
  isValidBusinessDate,
  startOfMonth,
  startOfWeek,
  todayJst,
  toBusinessDate,
} from './date'

describe('toBusinessDate / todayJst（JST 判定）', () => {
  it('UTC で前日でも、日本時間で日付が変わっていれば翌日として扱う', () => {
    // 2026-08-03T15:30:00Z = 2026-08-04 00:30 JST
    expect(toBusinessDate(new Date('2026-08-03T15:30:00Z'))).toBe('2026-08-04')
  })

  it('日本時間の 23:59 はまだ同じ日として扱う', () => {
    // 2026-08-03T14:59:00Z = 2026-08-03 23:59 JST
    expect(toBusinessDate(new Date('2026-08-03T14:59:00Z'))).toBe('2026-08-03')
  })

  it('日本時間の 00:00 ちょうどで日付が切り替わる', () => {
    expect(toBusinessDate(new Date('2026-08-03T14:59:59.999Z'))).toBe('2026-08-03')
    expect(toBusinessDate(new Date('2026-08-03T15:00:00.000Z'))).toBe('2026-08-04')
  })

  it('年をまたぐ瞬間も日本時間で判定する', () => {
    // 2026-12-31T15:00:00Z = 2027-01-01 00:00 JST
    expect(toBusinessDate(new Date('2026-12-31T14:59:59Z'))).toBe('2026-12-31')
    expect(toBusinessDate(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01')
  })

  it('todayJst は toBusinessDate と同じ結果を返す', () => {
    const instant = new Date('2026-08-03T15:30:00Z')
    expect(todayJst(instant)).toBe(toBusinessDate(instant))
  })
})

describe('isValidBusinessDate', () => {
  it('正しい形式を受け入れる', () => {
    expect(isValidBusinessDate('2026-08-03')).toBe(true)
    expect(isValidBusinessDate('2024-02-29')).toBe(true) // うるう年
  })

  it('存在しない日付を弾く', () => {
    expect(isValidBusinessDate('2026-02-30')).toBe(false)
    expect(isValidBusinessDate('2025-02-29')).toBe(false) // 平年
    expect(isValidBusinessDate('2026-13-01')).toBe(false)
    expect(isValidBusinessDate('2026-00-10')).toBe(false)
    expect(isValidBusinessDate('2026-04-31')).toBe(false)
  })

  it('形式が違うものを弾く', () => {
    expect(isValidBusinessDate('2026/08/03')).toBe(false)
    expect(isValidBusinessDate('2026-8-3')).toBe(false)
    expect(isValidBusinessDate('')).toBe(false)
    expect(isValidBusinessDate(null)).toBe(false)
    expect(isValidBusinessDate(20260803)).toBe(false)
  })
})

describe('addDays / differenceInDays', () => {
  it('日をまたいで加算できる', () => {
    expect(addDays('2026-08-03', 1)).toBe('2026-08-04')
    expect(addDays('2026-08-03', -1)).toBe('2026-08-02')
    expect(addDays('2026-08-03', 0)).toBe('2026-08-03')
  })

  it('月末をまたぐ', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01')
    expect(addDays('2026-04-30', 1)).toBe('2026-05-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('うるう年の 2 月末を正しく扱う', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29')
    expect(addDays('2024-02-29', 1)).toBe('2024-03-01')
    expect(addDays('2025-02-28', 1)).toBe('2025-03-01')
  })

  it('年末をまたぐ', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31')
  })

  it('日数差を求められる', () => {
    expect(differenceInDays('2026-08-03', '2026-08-10')).toBe(7)
    expect(differenceInDays('2026-08-10', '2026-08-03')).toBe(-7)
    expect(differenceInDays('2026-08-03', '2026-08-03')).toBe(0)
    expect(differenceInDays('2026-12-31', '2027-01-01')).toBe(1)
    // 2026-08-03 → 2026-10-15（健康診断まで）
    expect(differenceInDays('2026-08-03', '2026-10-15')).toBe(73)
  })
})

describe('週（月曜〜日曜）', () => {
  // 2026-08-03 は月曜日
  it('曜日番号を返す', () => {
    expect(getDayOfWeek('2026-08-03')).toBe(1) // 月
    expect(getDayOfWeek('2026-08-09')).toBe(0) // 日
    expect(getDayOfWeek('2026-08-08')).toBe(6) // 土
  })

  it('月曜日はその週の開始日', () => {
    expect(startOfWeek('2026-08-03')).toBe('2026-08-03')
    expect(endOfWeek('2026-08-03')).toBe('2026-08-09')
  })

  it('日曜日はその週の最終日（翌週にならない）', () => {
    expect(startOfWeek('2026-08-09')).toBe('2026-08-03')
    expect(endOfWeek('2026-08-09')).toBe('2026-08-09')
  })

  it('週の途中はいずれも同じ月曜に丸まる', () => {
    for (const date of [
      '2026-08-03',
      '2026-08-04',
      '2026-08-05',
      '2026-08-06',
      '2026-08-07',
      '2026-08-08',
      '2026-08-09',
    ]) {
      expect(startOfWeek(date)).toBe('2026-08-03')
    }
  })

  it('月曜をまたぐと別の週になる', () => {
    expect(isSameWeek('2026-08-09', '2026-08-10')).toBe(false)
    expect(isSameWeek('2026-08-03', '2026-08-09')).toBe(true)
  })

  it('月をまたぐ週も 1 つの週として扱う', () => {
    // 2026-08-31 は月曜
    expect(startOfWeek('2026-09-02')).toBe('2026-08-31')
    expect(isSameWeek('2026-08-31', '2026-09-02')).toBe(true)
  })

  it('その週の 7 日分を月曜から順に返す', () => {
    expect(daysOfWeek('2026-08-06')).toEqual([
      '2026-08-03',
      '2026-08-04',
      '2026-08-05',
      '2026-08-06',
      '2026-08-07',
      '2026-08-08',
      '2026-08-09',
    ])
  })
})

describe('getWeekKey（ISO 週キー）', () => {
  it('同じ週は同じキーになる', () => {
    expect(getWeekKey('2026-08-03')).toBe(getWeekKey('2026-08-09'))
  })

  it('週が変わればキーも変わる', () => {
    expect(getWeekKey('2026-08-09')).not.toBe(getWeekKey('2026-08-10'))
  })

  it('年末年始は ISO の規則どおり、木曜が属する年になる', () => {
    // 2026-12-28(月)〜2027-01-03(日) の週。木曜は 2026-12-31 なので 2026 年の週。
    expect(getWeekKey('2027-01-01')).toBe('2026-W53')
    expect(getWeekKey('2026-12-28')).toBe('2026-W53')
    // 2027-01-04(月) から新しい年の第 1 週
    expect(getWeekKey('2027-01-04')).toBe('2027-W01')
  })

  it('年始の第 1 週を正しく採番する', () => {
    expect(getWeekKey('2026-01-01')).toBe('2026-W01')
    expect(getWeekKey('2026-01-05')).toBe('2026-W02')
  })
})

describe('月', () => {
  it('月初・月末を返す', () => {
    expect(startOfMonth('2026-08-15')).toBe('2026-08-01')
    expect(endOfMonth('2026-08-15')).toBe('2026-08-31')
    expect(endOfMonth('2026-02-10')).toBe('2026-02-28')
    expect(endOfMonth('2024-02-10')).toBe('2024-02-29')
    expect(endOfMonth('2026-04-10')).toBe('2026-04-30')
    expect(endOfMonth('2026-12-01')).toBe('2026-12-31')
  })

  it('月キーを返す', () => {
    expect(getMonthKey('2026-08-03')).toBe('2026-08')
    expect(isSameMonth('2026-08-01', '2026-08-31')).toBe(true)
    expect(isSameMonth('2026-08-31', '2026-09-01')).toBe(false)
  })
})

describe('eachDayOfInterval', () => {
  it('両端を含めて返す', () => {
    expect(eachDayOfInterval('2026-08-03', '2026-08-05')).toEqual([
      '2026-08-03',
      '2026-08-04',
      '2026-08-05',
    ])
  })

  it('同じ日なら 1 件', () => {
    expect(eachDayOfInterval('2026-08-03', '2026-08-03')).toEqual(['2026-08-03'])
  })

  it('逆順なら空配列', () => {
    expect(eachDayOfInterval('2026-08-05', '2026-08-03')).toEqual([])
  })
})

describe('表示フォーマット', () => {
  it('曜日ラベル', () => {
    expect(getWeekdayLabelJa('2026-08-03')).toBe('月')
    expect(getWeekdayLabelJa('2026-08-09')).toBe('日')
  })

  it('日本語の日付表記', () => {
    expect(formatJapaneseDate('2026-08-03')).toBe('8月3日(月)')
    expect(formatJapaneseDateWithYear('2026-08-03')).toBe('2026年8月3日(月)')
    expect(formatJapaneseMonth('2026-08')).toBe('2026年8月')
  })
})

describe('getDaysUntil（目標日カウントダウン）', () => {
  it('未来の目標日までの日数を返す', () => {
    expect(getDaysUntil('2026-10-15', '2026-08-03')).toBe(73)
    expect(getDaysUntil('2026-09-14', '2026-08-03')).toBe(42)
  })

  it('当日は 0', () => {
    expect(getDaysUntil('2026-08-03', '2026-08-03')).toBe(0)
  })

  it('過ぎた日は負数', () => {
    expect(getDaysUntil('2026-08-01', '2026-08-03')).toBe(-2)
  })
})

describe('compareBusinessDate', () => {
  it('昇順ソートに使える', () => {
    const dates = ['2026-08-10', '2026-07-31', '2026-08-03']
    expect([...dates].sort(compareBusinessDate)).toEqual([
      '2026-07-31',
      '2026-08-03',
      '2026-08-10',
    ])
  })
})

/* ==========================================================================
   テストの中の「今日」が固定されていること
   ========================================================================== */

/**
 * 2026-08-23（日）に、点数を絶対値で確かめている **8 件が一斉に落ちた**。
 *
 * 甘いものの週ボーナス（+20）は週の最終日＝日曜にだけ確定するため、
 * 「ダンベル 30分 = 10pt」のはずが 30pt になっていた。
 * 月曜〜土曜は緑なので、6 日は誰も気づかない。
 *
 * `src/test/setup.ts` で「今日」を水曜に固定して直した。
 * その固定が外れたら、また 7 日に 1 日だけ赤くなる状態へ戻ってしまう。
 * ここで見張っておく。
 */
describe('テスト環境の「今日」', () => {
  it('固定されている（実行した日に左右されない）', () => {
    expect(new Date().toISOString()).toBe('2026-08-19T03:00:00.000Z')
  })

  it('JST では水曜日（週の最終日ではない）', () => {
    const now = new Date()
    // JST は UTC+9
    const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000)
    expect(jst.getUTCDay(), '0=日 1=月 … 3=水').toBe(3)
  })

  it('週の最終日（日曜）ではない', () => {
    const now = new Date()
    const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000)
    expect(jst.getUTCDay(), '日曜に固定すると週ボーナスが常時乗る').not.toBe(0)
  })

  it('月の途中である（月末・月初の境界を踏まない）', () => {
    const now = new Date()
    const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000)
    const day = jst.getUTCDate()
    expect(day).toBeGreaterThan(3)
    expect(day).toBeLessThan(25)
  })
})
