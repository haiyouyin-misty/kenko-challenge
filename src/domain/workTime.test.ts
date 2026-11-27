/**
 * 作業時間の計算と表示のテスト。
 *
 * ── ここで守りたいこと ──────────────────────────
 * - **勝手に丸めない**（7時間30分 を 7時間 と見せない）
 * - 分の整数で持つ（小数の誤差を持ち込まない）
 * - 0 は「記録なし」と同じ
 * - 壊れた値でも落ちない
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { describe, expect, it } from 'vitest'
import {
  buildWorkMinutesByDate,
  formatWorkHoursShort,
  formatWorkTime,
  formatWorkTimeLabel,
  hasWorkTime,
  MAX_WORK_MINUTES,
  normalizeWorkMinutes,
  splitWorkMinutes,
  sumWorkMinutes,
  toWorkMinutes,
  validateWorkMinutes,
  type WorkLog,
} from './workTime'

describe('時間と分の行き来', () => {
  it('7時間 は 420分', () => {
    expect(toWorkMinutes(7, 0)).toBe(420)
  })

  it('7時間30分 は 450分', () => {
    expect(toWorkMinutes(7, 30)).toBe(450)
  })

  it('30分 だけでも作れる', () => {
    expect(toWorkMinutes(0, 30)).toBe(30)
  })

  it('420分 は 7時間0分 に戻る', () => {
    expect(splitWorkMinutes(420)).toEqual({ hours: 7, minutes: 0 })
  })

  it('450分 は 7時間30分 に戻る', () => {
    expect(splitWorkMinutes(450)).toEqual({ hours: 7, minutes: 30 })
  })

  it('行って戻っても値が変わらない', () => {
    for (const total of [0, 1, 30, 59, 60, 90, 420, 450, 1439, 1440]) {
      const { hours, minutes } = splitWorkMinutes(total)
      expect(toWorkMinutes(hours, minutes), `${total}分`).toBe(total)
    }
  })

  it('おかしな値を渡しても落ちない', () => {
    expect(toWorkMinutes(Number.NaN, 30)).toBe(30)
    expect(toWorkMinutes(-5, -5)).toBe(0)
    expect(splitWorkMinutes(Number.NaN)).toEqual({ hours: 0, minutes: 0 })
    expect(splitWorkMinutes(-100)).toEqual({ hours: 0, minutes: 0 })
  })
})

describe('カレンダーに出す短い表示', () => {
  it('ちょうどの時間は 7H', () => {
    expect(formatWorkHoursShort(420)).toBe('7H')
  })

  it('30分の端数は 7.5H（切り捨てない）', () => {
    expect(formatWorkHoursShort(450)).toBe('7.5H')
  })

  it('1時間未満は 0H / 0.5H として出る', () => {
    expect(formatWorkHoursShort(30)).toBe('0.5H')
    expect(formatWorkHoursShort(60)).toBe('1H')
  })

  it('0分 は何も出さない（記録なしと同じ）', () => {
    expect(formatWorkHoursShort(0)).toBe('')
  })

  it('30分きざみでない値も、嘘をつかずに出す', () => {
    // 入力からは作れないが、手で書き換えた控えなどから来うる
    expect(formatWorkHoursShort(440)).toBe('7H20')
    expect(formatWorkHoursShort(61)).toBe('1H1')
  })

  it('端数を切り捨てて同じ表示にしない', () => {
    expect(formatWorkHoursShort(420)).not.toBe(formatWorkHoursShort(450))
  })

  it('24時間ちょうども出せる', () => {
    expect(formatWorkHoursShort(1440)).toBe('24H')
  })
})

describe('ふつうの言い方', () => {
  it('420分 は 7時間', () => {
    expect(formatWorkTime(420)).toBe('7時間')
  })

  it('450分 は 7時間30分', () => {
    expect(formatWorkTime(450)).toBe('7時間30分')
  })

  it('30分 は 30分', () => {
    expect(formatWorkTime(30)).toBe('30分')
  })

  it('0分 は何も出さない', () => {
    expect(formatWorkTime(0)).toBe('')
  })

  it('読み上げ用は「作業時間」を頭に付ける', () => {
    expect(formatWorkTimeLabel(420)).toBe('作業時間 7時間')
    expect(formatWorkTimeLabel(450)).toBe('作業時間 7時間30分')
    expect(formatWorkTimeLabel(0)).toBe('')
  })
})

describe('0 は記録なしと同じ', () => {
  it('0・null・undefined は「記録あり」にしない', () => {
    expect(hasWorkTime(0)).toBe(false)
    expect(hasWorkTime(null)).toBe(false)
    expect(hasWorkTime(undefined)).toBe(false)
    expect(hasWorkTime(Number.NaN)).toBe(false)
  })

  it('1分でも入っていれば記録あり', () => {
    expect(hasWorkTime(1)).toBe(true)
  })
})

describe('入れてよい値', () => {
  const OK = [0, 1, 30, 59, 60, 90, 420, 450, 1439, 1440]
  for (const minutes of OK) {
    it(`${minutes}分 は受け付ける`, () => {
      expect(validateWorkMinutes(minutes)).toBeNull()
    })
  }

  it('24時間を超えると断る', () => {
    expect(validateWorkMinutes(MAX_WORK_MINUTES + 1)).toBe(
      '作業時間は24時間までにしてください',
    )
  })

  it('負の数を断る', () => {
    expect(validateWorkMinutes(-1)).toBe('作業時間を入れてください')
  })

  it('小数を断る', () => {
    expect(validateWorkMinutes(90.5)).toBe('作業時間は分の単位で入れてください')
  })

  it('数でないものを断る', () => {
    expect(validateWorkMinutes(Number.NaN)).toBe('作業時間を入れてください')
    expect(validateWorkMinutes(Number.POSITIVE_INFINITY)).toBe('作業時間を入れてください')
  })

  it('断る文言に技術的な言葉を使わない', () => {
    for (const bad of [-1, 90.5, Number.NaN, MAX_WORK_MINUTES + 1]) {
      const message = validateWorkMinutes(bad) ?? ''
      for (const word of ['NaN', 'Infinity', 'Error', 'undefined', 'invalid']) {
        expect(message).not.toContain(word)
      }
    }
  })
})

describe('壊れた値を整える', () => {
  it('数でなければ 0', () => {
    expect(normalizeWorkMinutes('420' as unknown)).toBe(0)
    expect(normalizeWorkMinutes(null)).toBe(0)
    expect(normalizeWorkMinutes(undefined)).toBe(0)
    expect(normalizeWorkMinutes(Number.NaN)).toBe(0)
  })

  it('負の数は 0', () => {
    expect(normalizeWorkMinutes(-30)).toBe(0)
  })

  it('大きすぎる値は 24時間で止める', () => {
    expect(normalizeWorkMinutes(99999)).toBe(MAX_WORK_MINUTES)
    expect(normalizeWorkMinutes(Number.POSITIVE_INFINITY)).toBe(0)
  })

  it('小数は切り捨てて整数にする', () => {
    expect(normalizeWorkMinutes(90.9)).toBe(90)
  })
})

describe('日付から引ける形にまとめる', () => {
  function log(date: string, minutes: number): WorkLog {
    return {
      id: `w-${date}`,
      userId: 'u1',
      date,
      minutes,
      createdAt: `${date}T00:00:00.000Z`,
      updatedAt: `${date}T00:00:00.000Z`,
    }
  }

  it('日付をキーに引ける', () => {
    const map = buildWorkMinutesByDate([log('2026-09-09', 420), log('2026-09-10', 450)])
    expect(map.get('2026-09-09')).toBe(420)
    expect(map.get('2026-09-10')).toBe(450)
  })

  it('0分の日は入れない（カレンダーに 0H を出さないため）', () => {
    const map = buildWorkMinutesByDate([log('2026-09-09', 0)])
    expect(map.has('2026-09-09')).toBe(false)
  })

  it('壊れた値の日も入れない', () => {
    const map = buildWorkMinutesByDate([log('2026-09-09', Number.NaN)])
    expect(map.has('2026-09-09')).toBe(false)
  })

  it('合計が出せる', () => {
    expect(sumWorkMinutes([log('2026-09-09', 420), log('2026-09-10', 450)])).toBe(870)
  })
})
