/**
 * 2 人分のカレンダーの、名前と記録（4 項目）の見張り（2026-09-20）。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P0 中の id（`mother` / `son`）は固定。**名前を鍵にしない**
 * P0 書き換えたい欄だけを渡したとき、**ほかの欄が消えない**
 * P1 名前は前後の空白を取り除く。空・空白だけ・長すぎは断る
 * P1 回数・作業時間は、こわれた値でも安全な数に直す（その欄だけ 0）
 * P1 4 項目とも 0 は「記録なし」（空の行を作らない）
 *
 * 使うデータはすべて架空。
 */

import { describe, expect, it } from 'vitest'
import {
  checkPersonCount,
  checkPersonName,
  checkPersonWorkMinutes,
  DEFAULT_PERSON_NAMES,
  describePersonDay,
  EMPTY_PERSON_DAY,
  findPersonRecord,
  FIRST_PERSON_ID,
  formatPersonCounts,
  formatPersonWorkShort,
  formatPersonWorkTime,
  isPersonDayEmpty,
  isPersonId,
  mergePersonDayValues,
  normalizePersonCount,
  normalizePersonDayValues,
  normalizePersonName,
  personDayValues,
  PERSON_COUNT_FIELDS,
  PERSON_COUNT_MAX,
  PERSON_IDS,
  PERSON_NAME_MAX_LENGTH,
  PERSON_WORK_MINUTES_MAX,
  SECOND_PERSON_ID,
  type PersonDayRecord,
} from './person'

describe('記録の持ち主（中の id）', () => {
  it('2 人だけ。1 人目はこれまでの記録の持ち主', () => {
    expect([...PERSON_IDS]).toEqual(['mother', 'son'])
    expect(FIRST_PERSON_ID).toBe('mother')
    expect(SECOND_PERSON_ID).toBe('son')
  })

  it('知らない値は持ち主として扱わない', () => {
    for (const bad of [undefined, null, '', 'mother ', 'MOTHER', '母', '息子', 'father', 3, {}]) {
      expect(isPersonId(bad), String(bad)).toBe(false)
    }
    expect(isPersonId('mother')).toBe(true)
    expect(isPersonId('son')).toBe(true)
  })

  it('最初に出す名前は 母 と 息子', () => {
    expect(DEFAULT_PERSON_NAMES.mother).toBe('母')
    expect(DEFAULT_PERSON_NAMES.son).toBe('息子')
  })
})

describe('画面に出す名前', () => {
  it('前後の空白を取り除く', () => {
    expect(checkPersonName('  サンプル花子  ')).toEqual({ ok: true, value: 'サンプル花子' })
  })

  it('空・空白だけは断る（責める言い方はしない）', () => {
    for (const bad of ['', '   ', '　　']) {
      const result = checkPersonName(bad)
      expect(result.ok, JSON.stringify(bad)).toBe(false)
      if (!result.ok) expect(result.message).toBe('名前を入れてください')
    }
  })

  it('長すぎる名前は断る。上限ちょうどは通る', () => {
    const justRight = 'あ'.repeat(PERSON_NAME_MAX_LENGTH)
    expect(checkPersonName(justRight)).toEqual({ ok: true, value: justRight })
    expect(checkPersonName('あ'.repeat(PERSON_NAME_MAX_LENGTH + 1)).ok).toBe(false)
  })

  it('保存庫から読んだ値がこわれていても、既定の名前として読むだけ', () => {
    for (const bad of [undefined, null, '', '   ', 5, {}, []]) {
      expect(normalizePersonName(bad, 'mother'), String(bad)).toBe('母')
      expect(normalizePersonName(bad, 'son'), String(bad)).toBe('息子')
    }
    expect(normalizePersonName('  太郎 ', 'son')).toBe('太郎')
  })

  it('【P0】同じ名前でも、持ち主は別のまま（名前を鍵にしない）', () => {
    const mother = { personId: FIRST_PERSON_ID, displayName: 'ゆうた' }
    const son = { personId: SECOND_PERSON_ID, displayName: 'ゆうた' }
    expect(mother.displayName).toBe(son.displayName)
    expect(mother.personId).not.toBe(son.personId)
  })
})

describe('記録する 4 項目', () => {
  it('腕立て伏せ・腹筋・握力トレーニングの 3 つと、作業時間', () => {
    expect(PERSON_COUNT_FIELDS.map((field) => field.key)).toEqual([
      'pushUps',
      'sitUps',
      'gripReps',
    ])
    expect(PERSON_COUNT_FIELDS.map((field) => field.label)).toEqual([
      '腕立て伏せ',
      '腹筋',
      '握力トレーニング',
    ])
    expect(EMPTY_PERSON_DAY).toEqual({
      pushUps: 0,
      sitUps: 0,
      gripReps: 0,
      workMinutes: 0,
    })
  })

  it('回数は 0 以上の整数にする。こわれた値は 0', () => {
    expect(normalizePersonCount(30)).toBe(30)
    expect(normalizePersonCount('45')).toBe(45)
    expect(normalizePersonCount(30.7)).toBe(30)
    for (const bad of [undefined, null, '', 'あ', Number.NaN, Number.POSITIVE_INFINITY, -5, {}]) {
      expect(normalizePersonCount(bad), String(bad)).toBe(0)
    }
    // 大きすぎる値は、こわれた値として上限で止める
    expect(normalizePersonCount(999999)).toBe(PERSON_COUNT_MAX)
  })

  it('こわれた行でも、その欄だけ 0 にする（その日の記録ごと消さない）', () => {
    expect(
      normalizePersonDayValues({
        pushUps: 30,
        sitUps: 'あ',
        gripReps: -10,
        workMinutes: 99999,
      }),
    ).toEqual({
      pushUps: 30,
      sitUps: 0,
      gripReps: 0,
      workMinutes: PERSON_WORK_MINUTES_MAX,
    })

    // まったく別の形（前の版の「したこと」の並び）でも落ちない
    expect(normalizePersonDayValues({ entries: [{ name: 'サッカー', minutes: 60 }] })).toEqual(
      EMPTY_PERSON_DAY,
    )
    for (const bad of [undefined, null, 'サッカー', 5, []]) {
      expect(normalizePersonDayValues(bad), String(bad)).toEqual(EMPTY_PERSON_DAY)
    }
  })

  it('入力された回数を確かめる（空欄は 0）', () => {
    expect(checkPersonCount('', '腕立て伏せ')).toEqual({ ok: true, value: 0 })
    expect(checkPersonCount('  ', '腕立て伏せ')).toEqual({ ok: true, value: 0 })
    expect(checkPersonCount('30', '腕立て伏せ')).toEqual({ ok: true, value: 30 })
    expect(checkPersonCount('0', '腕立て伏せ')).toEqual({ ok: true, value: 0 })

    for (const bad of ['-5', '3.5', 'あ', '30回', '1e5']) {
      const result = checkPersonCount(bad, '腕立て伏せ')
      expect(result.ok, bad).toBe(false)
      if (!result.ok) expect(result.message).toContain('腕立て伏せ')
    }

    expect(checkPersonCount(String(PERSON_COUNT_MAX), '腹筋').ok).toBe(true)
    expect(checkPersonCount(String(PERSON_COUNT_MAX + 1), '腹筋').ok).toBe(false)
  })

  it('作業時間は分の整数にする。24 時間を超えない', () => {
    expect(checkPersonWorkMinutes(7, 30)).toEqual({ ok: true, value: 450 })
    expect(checkPersonWorkMinutes(0, 0)).toEqual({ ok: true, value: 0 })
    expect(checkPersonWorkMinutes(24, 0)).toEqual({ ok: true, value: PERSON_WORK_MINUTES_MAX })
    expect(checkPersonWorkMinutes(24, 30).ok).toBe(false)
    expect(checkPersonWorkMinutes(-1, 0).ok).toBe(false)
    expect(checkPersonWorkMinutes(Number.NaN, 0).ok).toBe(false)
  })
})

describe('【P0】書き換えたい欄だけを重ねる', () => {
  const base = { pushUps: 30, sitUps: 20, gripReps: 50, workMinutes: 420 }

  it('腕立てだけ直しても、ほかの 3 つは残る', () => {
    expect(mergePersonDayValues(base, { pushUps: 50 })).toEqual({
      pushUps: 50,
      sitUps: 20,
      gripReps: 50,
      workMinutes: 420,
    })
  })

  it('作業時間だけ直しても、回数は残る', () => {
    expect(mergePersonDayValues(base, { workMinutes: 450 })).toEqual({
      pushUps: 30,
      sitUps: 20,
      gripReps: 50,
      workMinutes: 450,
    })
  })

  it('0 を渡したときは 0 にする（「消す」ができる）', () => {
    expect(mergePersonDayValues(base, { sitUps: 0 })).toEqual({
      pushUps: 30,
      sitUps: 0,
      gripReps: 50,
      workMinutes: 420,
    })
  })

  it('渡さなかった欄は、そのまま', () => {
    expect(mergePersonDayValues(base, {})).toEqual(base)
  })

  it('こわれた値を渡しても、その欄だけ安全な数になる', () => {
    expect(mergePersonDayValues(base, { pushUps: Number.NaN, workMinutes: -5 })).toEqual({
      pushUps: 0,
      sitUps: 20,
      gripReps: 50,
      workMinutes: 0,
    })
  })
})

describe('記録なしの判定と、画面に出す文字', () => {
  it('4 項目とも 0 なら「記録なし」', () => {
    expect(isPersonDayEmpty(EMPTY_PERSON_DAY)).toBe(true)
    expect(isPersonDayEmpty({ ...EMPTY_PERSON_DAY, pushUps: 1 })).toBe(false)
    expect(isPersonDayEmpty({ ...EMPTY_PERSON_DAY, workMinutes: 30 })).toBe(false)
  })

  it('読み上げの説明は、入っているものだけを並べる', () => {
    expect(
      describePersonDay({ pushUps: 30, sitUps: 20, gripReps: 50, workMinutes: 450 }),
    ).toBe('腕立て伏せ30回、腹筋20回、握力トレーニング50回、作業時間 7時間30分')
    expect(describePersonDay({ ...EMPTY_PERSON_DAY, sitUps: 20 })).toBe('腹筋20回')
    expect(describePersonDay({ ...EMPTY_PERSON_DAY, workMinutes: 30 })).toBe('作業時間 30分')
    expect(describePersonDay(EMPTY_PERSON_DAY)).toBe('記録なし')
  })

  it('マスの短い表示（回数は腕・腹・握の順、作業時間は 7H / 7.5H）', () => {
    expect(formatPersonCounts({ pushUps: 30, sitUps: 20, gripReps: 50, workMinutes: 0 })).toBe(
      '30・20・50',
    )
    expect(formatPersonCounts({ ...EMPTY_PERSON_DAY, gripReps: 50 })).toBe('50')
    expect(formatPersonCounts(EMPTY_PERSON_DAY)).toBe('')

    expect(formatPersonWorkShort(420)).toBe('7H')
    expect(formatPersonWorkShort(450)).toBe('7.5H')
    expect(formatPersonWorkShort(30)).toBe('0.5H')
    expect(formatPersonWorkShort(0)).toBe('')
    expect(formatPersonWorkTime(450)).toBe('7時間30分')
  })
})

describe('その日の記録を探す', () => {
  const record = (date: string, pushUps: number): PersonDayRecord => ({
    id: `id-${date}`,
    personId: SECOND_PERSON_ID,
    date,
    pushUps,
    sitUps: 0,
    gripReps: 0,
    workMinutes: 0,
    createdAt: '2026-09-20T00:00:00.000Z',
    updatedAt: '2026-09-20T00:00:00.000Z',
  })

  it('同じ日があれば返し、無ければ null', () => {
    const records = [record('2026-09-19', 10), record('2026-09-20', 30)]
    expect(findPersonRecord(records, '2026-09-20')?.pushUps).toBe(30)
    expect(findPersonRecord(records, '2026-09-21')).toBeNull()
  })

  it('記録が無い日は、4 項目とも 0', () => {
    expect(personDayValues(null)).toEqual(EMPTY_PERSON_DAY)
    expect(personDayValues(record('2026-09-20', 30))).toEqual({
      pushUps: 30,
      sitUps: 0,
      gripReps: 0,
      workMinutes: 0,
    })
  })
})
