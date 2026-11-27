/**
 * 「本人が決めた目標」のきわどい分数の確認。
 *
 * ── なぜここを見るか ────────────────────────────
 * 30 分固定だったころの境界（29分 / 30分）は手厚く試されている。
 * けれど目標は本人が決められるようになった。
 * 10分 でも 45分 でも 90分 でも、同じように
 *
 *   目標より 1 分たりない → 達成でない
 *   目標ちょうど         → 達成
 *   目標より 1 分多い     → 達成
 *
 * でなければならない。
 *
 * ここがずれると、ある目標のときだけポイントが付かない／付きすぎる。
 * 母には理由が分からず、「昨日と同じだけ歩いたのに」となる。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { describe, expect, it } from 'vitest'
import { getEffectiveTarget } from './activities'
import { isActivityAchieved } from './achievement'
import type { ActivitySetting, DayRecord } from './types'

const TARGETS = [1, 5, 10, 20, 30, 45, 60, 90, 120, 600]

function activity(targetMinutes: number): ActivitySetting {
  return {
    id: 'walking',
    userId: 'u1',
    name: 'ウォーキング',
    emoji: '🚶',
    targetMinutes,
    order: 0,
    archived: false,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
  }
}

function record(minutes: number, target: number): DayRecord {
  return {
    id: 'r1',
    userId: 'u1',
    date: '2026-08-19',
    activityMinutes: { walking: minutes },
    activityTargets: { walking: target },
    walkingMinutes: minutes,
    trampolineMinutes: 0,
    dumbbellMinutes: 0,
    ateSweets: false,
    condition: null,
    hasPain: false,
    painNote: '',
    memo: '',
    weight: null,
    isLightMode: false,
    createdAt: '2026-08-19T00:00:00.000Z',
    updatedAt: '2026-08-19T00:00:00.000Z',
  } as DayRecord
}

describe('目標のきわどい分数', () => {
  for (const target of TARGETS) {
    it(`目標 ${target}分: 1分たりないと達成にならない`, () => {
      const minutes = Math.max(0, target - 1)
      const achieved = isActivityAchieved(record(minutes, target), 'walking', [
        activity(target),
      ])
      // 目標 1分 のときは「0分」なので、もともと達成にならない
      expect(achieved, `${minutes}分 で達成になってしまう`).toBe(false)
    })

    it(`目標 ${target}分: ちょうどで達成になる`, () => {
      expect(
        isActivityAchieved(record(target, target), 'walking', [activity(target)]),
        `${target}分 ちょうどが達成にならない`,
      ).toBe(true)
    })

    it(`目標 ${target}分: 1分多くても達成のまま`, () => {
      expect(
        isActivityAchieved(record(target + 1, target), 'walking', [activity(target)]),
        `${target + 1}分 が達成にならない`,
      ).toBe(true)
    })
  }
})

describe('0分 と 記録なし', () => {
  it('0分 は達成にならない', () => {
    expect(isActivityAchieved(record(0, 30), 'walking', [activity(30)])).toBe(false)
  })

  it('目標 1分 でも 0分 は達成にならない', () => {
    expect(isActivityAchieved(record(0, 1), 'walking', [activity(1)])).toBe(false)
  })
})

describe('その日の目標の控えが優先される', () => {
  it('あとから目標を上げても、その日の判定は当時のまま', () => {
    // その日は目標 30分 で 30分 やった＝達成
    const past = record(30, 30)
    // いまの設定は 60分 に上がっている
    expect(
      isActivityAchieved(past, 'walking', [activity(60)]),
      '目標を上げたら過去の達成が消えた',
    ).toBe(true)
  })

  it('あとから目標を下げても、届かなかった日は達成にならない', () => {
    // その日は目標 30分 で 20分 だけ＝未達
    const past = record(20, 30)
    // いまの設定は 10分 に下がっている
    expect(
      isActivityAchieved(past, 'walking', [activity(10)]),
      '目標を下げたら過去が達成に変わった',
    ).toBe(false)
  })

  it('控えが無い日は、いまの設定で判定する', () => {
    const noSnapshot = { ...record(30, 30), activityTargets: {} } as DayRecord
    expect(getEffectiveTarget(noSnapshot, activity(30))).toBe(30)
    expect(getEffectiveTarget(noSnapshot, activity(60))).toBe(60)
  })
})
