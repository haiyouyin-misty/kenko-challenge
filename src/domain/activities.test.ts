/**
 * 本人が決める運動（カスタム運動）のテスト。
 *
 * ここで守りたいのは次の 4 点。
 *   1. 目標時間は本人が決められる（30分固定をやめた）
 *   2. 目標に届かなくてもゼロ扱いしない（「12 / 20分」）
 *   3. 目標を変えても **過去の判定が動かない**
 *   4. 壊れた値が入っていてもアプリが落ちない
 *
 * 使うデータはすべて架空。実在の人物の記録は一切書かない。
 */

import { describe, expect, it } from 'vitest'
import {
  buildActivityProgressMessage,
  buildDefaultActivities,
  buildMinuteOptions,
  compareActivities,
  DEFAULT_TARGET_MINUTES,
  getActivityMinutes,
  getEffectiveTarget,
  getRemainingForActivity,
  isActivityGoalAchieved,
  isBuiltInActivityId,
  listVisibleActivities,
  nextActivityOrder,
  normalizeActivityMinutes,
  normalizeActivityTargets,
  sanitizeMinutes,
  sanitizeTargetMinutes,
  validateActivityName,
  validateTargetMinutes,
  withTargetSnapshot,
} from './activities'
import type { ActivitySetting } from './types'
import { MAX_ACTIVITY_NAME_LENGTH, MAX_TARGET_MINUTES } from './types'

function makeActivity(overrides: Partial<ActivitySetting> = {}): ActivitySetting {
  return {
    id: 'activity-1',
    userId: 'test-user-1',
    name: 'ヨガ',
    emoji: '🏃',
    targetMinutes: 20,
    order: 0,
    archived: false,
    createdAt: '2026-08-18T00:00:00.000Z',
    updatedAt: '2026-08-18T00:00:00.000Z',
    ...overrides,
  }
}

/* ==========================================================================
   最初から入っている 3 種目
   ========================================================================== */

describe('最初から入っている運動', () => {
  it('3 種目が 30分 で用意される', () => {
    const activities = buildDefaultActivities('user-1', '2026-08-18T00:00:00.000Z')

    expect(activities).toHaveLength(3)
    expect(activities.map((item) => item.id)).toEqual([
      'walking',
      'trampoline',
      'dumbbell',
    ])
    for (const activity of activities) {
      expect(activity.targetMinutes).toBe(DEFAULT_TARGET_MINUTES)
      expect(activity.archived).toBe(false)
    }
  })

  it('ダンベルトレーニングは略さずに表示する', () => {
    const activities = buildDefaultActivities('user-1', '2026-08-18T00:00:00.000Z')
    const dumbbell = activities.find((item) => item.id === 'dumbbell')
    expect(dumbbell?.name).toBe('ダンベルトレーニング')
  })

  it('id が最初の 3 種目かどうか見分けられる', () => {
    expect(isBuiltInActivityId('walking')).toBe(true)
    expect(isBuiltInActivityId('dumbbell')).toBe(true)
    expect(isBuiltInActivityId('yoga-abc')).toBe(false)
  })
})

/* ==========================================================================
   分数の読み取り
   ========================================================================== */

describe('分数の読み取り', () => {
  it('新しいマップから読む', () => {
    const record = { activityMinutes: { 'yoga-1': 15 } }
    expect(getActivityMinutes(record, 'yoga-1')).toBe(15)
  })

  it('マップが無い古い記録は、旧フィールドから読む', () => {
    const record = { walkingMinutes: 30, trampolineMinutes: 10, dumbbellMinutes: 0 }
    expect(getActivityMinutes(record, 'walking')).toBe(30)
    expect(getActivityMinutes(record, 'trampoline')).toBe(10)
    expect(getActivityMinutes(record, 'dumbbell')).toBe(0)
  })

  it('知らない運動は 0 分として扱う（落ちない）', () => {
    expect(getActivityMinutes({}, 'unknown-id')).toBe(0)
  })

  it('壊れた値は 0 分にする', () => {
    const record = {
      activityMinutes: {
        a: Number.NaN,
        b: -5,
        c: Number.POSITIVE_INFINITY,
      } as unknown as Record<string, number>,
    }
    expect(getActivityMinutes(record, 'a')).toBe(0)
    expect(getActivityMinutes(record, 'b')).toBe(0)
    expect(getActivityMinutes(record, 'c')).toBe(0)
  })

  it('小数の分数は丸める', () => {
    expect(sanitizeMinutes(12.4)).toBe(12)
    expect(sanitizeMinutes(12.6)).toBe(13)
  })

  it('極端に大きい分数は上限で止める', () => {
    expect(sanitizeMinutes(99999)).toBe(MAX_TARGET_MINUTES)
  })
})

/* ==========================================================================
   目標時間と達成判定
   ========================================================================== */

describe('目標時間', () => {
  it('目標に届けば達成', () => {
    const activity = makeActivity({ id: 'yoga', targetMinutes: 20 })
    expect(isActivityGoalAchieved({ activityMinutes: { yoga: 20 } }, activity)).toBe(true)
    expect(isActivityGoalAchieved({ activityMinutes: { yoga: 40 } }, activity)).toBe(true)
  })

  it('目標に届かなくても記録は残る（ゼロ扱いしない）', () => {
    const activity = makeActivity({ id: 'yoga', targetMinutes: 20 })
    const record = { activityMinutes: { yoga: 15 } }

    expect(isActivityGoalAchieved(record, activity)).toBe(false)
    expect(getActivityMinutes(record, 'yoga')).toBe(15)
    expect(getRemainingForActivity(record, activity)).toBe(5)
  })

  it('目標を 1分 にできる', () => {
    expect(sanitizeTargetMinutes(1)).toBe(1)
    expect(validateTargetMinutes(1)).toBeNull()
  })

  it('0分・負の目標は断る', () => {
    expect(validateTargetMinutes(0)).not.toBeNull()
    expect(validateTargetMinutes(-10)).not.toBeNull()
  })

  it('大きすぎる目標は断る', () => {
    expect(validateTargetMinutes(MAX_TARGET_MINUTES + 1)).not.toBeNull()
    expect(validateTargetMinutes(999)).not.toBeNull()
  })

  it('小数の目標は断る', () => {
    expect(validateTargetMinutes(20.5)).not.toBeNull()
  })

  it('数字でない目標は断る', () => {
    expect(validateTargetMinutes(Number.NaN)).not.toBeNull()
  })

  it('壊れた目標が保存されていても、既定に倒して落ちない', () => {
    expect(sanitizeTargetMinutes(Number.NaN)).toBe(DEFAULT_TARGET_MINUTES)
    expect(sanitizeTargetMinutes(undefined as unknown as number)).toBe(
      DEFAULT_TARGET_MINUTES,
    )
    expect(sanitizeTargetMinutes(0)).toBe(1)
  })
})

/* ==========================================================================
   ここが最重要：目標を変えても過去は動かない
   ========================================================================== */

describe('目標を変えても過去の判定は変わらない', () => {
  it('記録側の控えが、いまの設定より優先される', () => {
    // 8月1日は「目標30分」で記録し、30分やって達成していた
    const august1 = {
      activityMinutes: { walking: 30 },
      activityTargets: { walking: 30 },
    }
    // 8月10日に目標を 20分 へ変えた
    const changed = makeActivity({ id: 'walking', targetMinutes: 20 })

    // 8月1日の判定に使う目標は、当時の 30分 のまま
    expect(getEffectiveTarget(august1, changed)).toBe(30)
    expect(isActivityGoalAchieved(august1, changed)).toBe(true)
  })

  it('目標を上げても、過去に達成した日が取り消されない', () => {
    const past = {
      activityMinutes: { walking: 30 },
      activityTargets: { walking: 30 },
    }
    const raised = makeActivity({ id: 'walking', targetMinutes: 60 })

    expect(getEffectiveTarget(past, raised)).toBe(30)
    expect(isActivityGoalAchieved(past, raised)).toBe(true)
  })

  it('目標を下げても、過去に届かなかった日が達成に変わらない', () => {
    const past = {
      activityMinutes: { walking: 15 },
      activityTargets: { walking: 30 },
    }
    const lowered = makeActivity({ id: 'walking', targetMinutes: 10 })

    expect(isActivityGoalAchieved(past, lowered)).toBe(false)
  })

  it('控えの無い古い記録は、いまの設定で判定する', () => {
    const legacy = { walkingMinutes: 25, activityTargets: undefined }
    const activity = makeActivity({ id: 'walking', targetMinutes: 20 })
    expect(getEffectiveTarget(legacy, activity)).toBe(20)
    expect(isActivityGoalAchieved(legacy, activity)).toBe(true)
  })

  it('控えを取るとき、すでにある控えは上書きしない', () => {
    const existing = { walking: 30 }
    const activities = [
      makeActivity({ id: 'walking', targetMinutes: 20 }),
      makeActivity({ id: 'yoga', targetMinutes: 15 }),
    ]

    const result = withTargetSnapshot(existing, activities)

    expect(result.walking).toBe(30) // 変わらない
    expect(result.yoga).toBe(15) // 新しく足された分だけ入る
  })

  it('壊れた控えは捨てて、いまの設定で判定する', () => {
    const broken = { walking: -5, yoga: Number.NaN } as unknown as Record<string, number>
    expect(normalizeActivityTargets(broken)).toEqual({})
  })
})

/* ==========================================================================
   一覧の並びと削除
   ========================================================================== */

describe('運動の一覧', () => {
  it('消した運動は画面に出さない', () => {
    const list = [
      makeActivity({ id: 'a', name: 'ヨガ', order: 0 }),
      makeActivity({ id: 'b', name: 'ストレッチ', order: 1, archived: true }),
    ]
    const visible = listVisibleActivities(list)

    expect(visible).toHaveLength(1)
    expect(visible[0].id).toBe('a')
  })

  it('並び順どおりに並べる', () => {
    const list = [
      makeActivity({ id: 'c', order: 2 }),
      makeActivity({ id: 'a', order: 0 }),
      makeActivity({ id: 'b', order: 1 }),
    ]
    expect(listVisibleActivities(list).map((item) => item.id)).toEqual(['a', 'b', 'c'])
  })

  it('並び順が同じでも、順番がぶれない', () => {
    const a = makeActivity({ id: 'a', order: 0, createdAt: '2026-08-01T00:00:00.000Z' })
    const b = makeActivity({ id: 'b', order: 0, createdAt: '2026-08-02T00:00:00.000Z' })
    expect(compareActivities(a, b)).toBeLessThan(0)
    expect(compareActivities(b, a)).toBeGreaterThan(0)
  })

  it('次に足す運動は、いちばん後ろに来る', () => {
    const list = [makeActivity({ id: 'a', order: 0 }), makeActivity({ id: 'b', order: 5 })]
    expect(nextActivityOrder(list)).toBe(6)
  })

  it('1 件も無いときの並び順は 0', () => {
    expect(nextActivityOrder([])).toBe(0)
  })
})

/* ==========================================================================
   名前の確認
   ========================================================================== */

describe('運動の名前', () => {
  it('空の名前は断る', () => {
    expect(validateActivityName('', [])).not.toBeNull()
    expect(validateActivityName('   ', [])).not.toBeNull()
  })

  it('長すぎる名前は断る', () => {
    const long = 'あ'.repeat(MAX_ACTIVITY_NAME_LENGTH + 1)
    expect(validateActivityName(long, [])).not.toBeNull()
  })

  it('ちょうど上限の名前は受け入れる', () => {
    const exact = 'あ'.repeat(MAX_ACTIVITY_NAME_LENGTH)
    expect(validateActivityName(exact, [])).toBeNull()
  })

  it('同じ名前は断る（取り違えを防ぐ）', () => {
    const existing = [makeActivity({ id: 'a', name: 'ヨガ' })]
    expect(validateActivityName('ヨガ', existing)).not.toBeNull()
    expect(validateActivityName(' ヨガ ', existing)).not.toBeNull()
  })

  it('自分自身の名前は「同じ名前」に数えない', () => {
    const existing = [makeActivity({ id: 'a', name: 'ヨガ' })]
    expect(validateActivityName('ヨガ', existing, 'a')).toBeNull()
  })

  it('消した運動と同じ名前は付けられる', () => {
    const existing = [makeActivity({ id: 'a', name: 'ヨガ', archived: true })]
    expect(validateActivityName('ヨガ', existing)).toBeNull()
  })

  it('断り文に責める言い方を使わない', () => {
    const messages = [
      validateActivityName('', []),
      validateActivityName('あ'.repeat(50), []),
      validateTargetMinutes(0),
      validateTargetMinutes(9999),
    ]
    for (const message of messages) {
      expect(message).not.toBeNull()
      for (const word of ['失敗', '不正', 'エラー', 'サボ', '未達成']) {
        expect(message).not.toContain(word)
      }
    }
  })
})

/* ==========================================================================
   ワンタップの候補
   ========================================================================== */

describe('選べる時間の候補', () => {
  it('目標 30分 のときは、これまでどおりの候補になる', () => {
    expect(buildMinuteOptions(30)).toEqual([10, 20, 30, 45, 60])
  })

  it('目標そのものが必ず候補に入る', () => {
    for (const target of [1, 5, 7, 10, 15, 20, 25, 45, 90, 120]) {
      expect(buildMinuteOptions(target)).toContain(target)
    }
  })

  it('目標より少ない値も選べる（途中まででも記録できる）', () => {
    const options = buildMinuteOptions(20)
    expect(options.some((value) => value < 20)).toBe(true)
  })

  it('候補は 5 個まで（横スクロールを起こさない）', () => {
    for (const target of [1, 10, 20, 30, 60, 600]) {
      expect(buildMinuteOptions(target).length).toBeLessThanOrEqual(5)
    }
  })

  it('候補は重複せず、小さい順に並ぶ', () => {
    for (const target of [1, 3, 10, 20, 30, 45, 600]) {
      const options = buildMinuteOptions(target)
      expect(new Set(options).size).toBe(options.length)
      expect([...options].sort((a, b) => a - b)).toEqual(options)
    }
  })

  it('壊れた目標でも候補を返す（落ちない）', () => {
    expect(buildMinuteOptions(Number.NaN).length).toBeGreaterThan(0)
    expect(buildMinuteOptions(0).length).toBeGreaterThan(0)
    expect(buildMinuteOptions(-5).length).toBeGreaterThan(0)
  })
})

/* ==========================================================================
   文言
   ========================================================================== */

describe('進み具合の文言', () => {
  it('達成したら達成と伝える', () => {
    expect(buildActivityProgressMessage('ヨガ', 20, 20)).toContain('達成')
  })

  it('途中でも積み重ねを認める', () => {
    const message = buildActivityProgressMessage('ヨガ', 12, 20)
    expect(message).toContain('12分')
    expect(message).toContain('あと8分')
  })

  it('0分 のときも責めない', () => {
    const message = buildActivityProgressMessage('ヨガ', 0, 20)
    expect(message).toContain('ヨガ')
    for (const word of ['失敗', '未達成', 'サボ', 'できていません']) {
      expect(message).not.toContain(word)
    }
  })

  it('目標が 10分 より短いときは、その目標に合わせて誘う', () => {
    expect(buildActivityProgressMessage('ストレッチ', 0, 5)).toContain('5分')
  })

  it('どの分数でも責める言葉を出さない', () => {
    for (const minutes of [0, 1, 7, 19, 20, 21, 600]) {
      const message = buildActivityProgressMessage('ヨガ', minutes, 20)
      for (const word of ['失敗', '未達成', '太り', '食べすぎ', 'サボ']) {
        expect(message).not.toContain(word)
      }
    }
  })
})

/* ==========================================================================
   記録の整え方
   ========================================================================== */

describe('記録の正規化', () => {
  it('旧フィールドしか無い記録に、マップを作る', () => {
    const result = normalizeActivityMinutes({
      walkingMinutes: 30,
      trampolineMinutes: 15,
      dumbbellMinutes: 0,
    })
    expect(result).toEqual({ walking: 30, trampoline: 15, dumbbell: 0 })
  })

  it('マップの側が優先される', () => {
    const result = normalizeActivityMinutes({
      activityMinutes: { walking: 45 },
      walkingMinutes: 30,
    })
    expect(result.walking).toBe(45)
  })

  it('本人が足した運動もそのまま残る', () => {
    const result = normalizeActivityMinutes({ activityMinutes: { 'yoga-1': 20 } })
    expect(result['yoga-1']).toBe(20)
    // 最初の 3 種目は 0 分として必ず入る
    expect(result.walking).toBe(0)
  })

  it('空の記録でも落ちない', () => {
    expect(normalizeActivityMinutes({})).toEqual({
      walking: 0,
      trampoline: 0,
      dumbbell: 0,
    })
  })
})
