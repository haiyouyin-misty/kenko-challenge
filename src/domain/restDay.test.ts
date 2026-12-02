/**
 * 「おやすみの日」🌿 の判定（2026-12-01 ご本人の指示）。
 *
 * ── 決めたこと ──────────────────────────────────
 * 🌿 は「本人が運動をせずにおやすみにした日」。
 *   - 本人が「おやすみ」を選んでいて（保存の形は以前と同じ `isLightMode`）
 *   - 運動の分数が 1 分も入っていない
 * ときだけ、おやすみの日になる。
 *
 * おやすみを選んでいても運動を記録した日は、運動の日として扱う（🌿 は付けない）。
 * 続けている日に数えるかどうか（`countsTowardContinuity`）は **前と変えていない**。
 *
 * 使うデータはすべて架空。
 */

import { describe, expect, it } from 'vitest'
import { countsTowardContinuity, isRestDay } from './achievement'
import { makeDayRecord, makeLegacyDayRecord } from '@/test/factories'

const DATE = '2026-08-19'

describe('isRestDay（おやすみの日）', () => {
  it('おやすみを選び、運動が 0 分の日は、おやすみの日', () => {
    expect(isRestDay(makeDayRecord(DATE, { isLightMode: true }))).toBe(true)
  })

  it('おやすみを選んでいない日は、運動が 0 分でもおやすみの日ではない', () => {
    expect(isRestDay(makeDayRecord(DATE))).toBe(false)
  })

  it('おやすみを選んでいても、運動を記録した日はおやすみの日ではない（3 種目それぞれ）', () => {
    for (const field of ['walkingMinutes', 'trampolineMinutes', 'dumbbellMinutes'] as const) {
      const record = makeDayRecord(DATE, { isLightMode: true, [field]: 1 })
      expect(isRestDay(record), field).toBe(false)
    }
  })

  it('本人が決めた運動（activityMinutes）を記録した日も、おやすみの日ではない', () => {
    const activities = [{ id: 'yoga', targetMinutes: 20 }]
    const moved = makeDayRecord(DATE, { isLightMode: true, activityMinutes: { yoga: 5 } })
    const rested = makeDayRecord(DATE, { isLightMode: true, activityMinutes: { yoga: 0 } })
    expect(isRestDay(moved, activities)).toBe(false)
    expect(isRestDay(rested, activities)).toBe(true)
  })

  it('設定から消した運動の分数も「動いた」に数える（あとから設定を変えても動いた日は動いた日）', () => {
    // いまの設定には stretch が無いが、その日は stretch を 10 分している
    const record = makeDayRecord(DATE, { isLightMode: true, activityMinutes: { stretch: 10 } })
    expect(isRestDay(record, [{ id: 'walking', targetMinutes: 30 }])).toBe(false)
  })

  it('目標に届かない短い運動でも、動いたことを隠さない（1 分でもおやすみの日にしない）', () => {
    expect(isRestDay(makeDayRecord(DATE, { isLightMode: true, walkingMinutes: 1 }))).toBe(false)
  })

  it('旧データ（dumbbellMinutes が無い）でも判定できる', () => {
    expect(isRestDay(makeLegacyDayRecord(DATE, { isLightMode: true }))).toBe(true)
    expect(
      isRestDay(makeLegacyDayRecord(DATE, { isLightMode: true, walkingMinutes: 10 })),
    ).toBe(false)
  })

  it('体調・甘いもの・メモ・体重は判定に関係しない', () => {
    const record = makeDayRecord(DATE, {
      isLightMode: true,
      condition: 'unwell',
      hasPain: true,
      ateSweets: true,
      memo: '架空のメモ',
      weight: 50,
    })
    expect(isRestDay(record)).toBe(true)
  })

  it('判定しても記録を書き換えない', () => {
    const record = makeDayRecord(DATE, { isLightMode: true, walkingMinutes: 10 })
    const before = JSON.stringify(record)
    isRestDay(record)
    expect(JSON.stringify(record)).toBe(before)
  })
})

describe('続けている日の数え方は変えていない', () => {
  it('おやすみの日（0 分）は、これまでどおり続けている日に数える', () => {
    const record = makeDayRecord(DATE, { isLightMode: true })
    expect(isRestDay(record)).toBe(true)
    expect(countsTowardContinuity(record)).toBe(true)
  })

  it('おやすみを選んで少し動いた日も、これまでどおり続けている日に数える', () => {
    const record = makeDayRecord(DATE, { isLightMode: true, walkingMinutes: 10 })
    expect(isRestDay(record)).toBe(false)
    expect(countsTowardContinuity(record)).toBe(true)
  })

  it('おやすみを選ばず、動いてもいない日は数えない（前と同じ）', () => {
    expect(countsTowardContinuity(makeDayRecord(DATE))).toBe(false)
  })
})
