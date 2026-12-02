/**
 * ゲーム的な見せ方（レベル・積み重ね・月の成果）のテスト。
 *
 * ここで扱うのは **既存データから計算するだけ** の純粋関数。
 * 保存も書き換えもしないので、母の記録が壊れる余地は無い。
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { describe, expect, it } from 'vitest'
import {
  buildLifetimeTotals,
  buildMonthlyAchievement,
  buildSaveHighlight,
  calculateLevel,
  detectComeback,
  formatRemaining,
  formatStreakDisplay,
  pointsForLevel,
} from './gamification'
import { makeDayRecord, makeReward } from '@/test/factories'

/* ==========================================================================
   レベル
   ========================================================================== */

describe('レベル', () => {
  it('0ポイントでも Lv.1 から始まる（0レベルにしない）', () => {
    const info = calculateLevel(0)
    expect(info.level).toBe(1)
    expect(info.progressRate).toBe(0)
  })

  it('必要ポイントに届くとレベルが上がる', () => {
    expect(calculateLevel(49).level).toBe(1)
    expect(calculateLevel(50).level).toBe(2)
    expect(calculateLevel(119).level).toBe(2)
    expect(calculateLevel(120).level).toBe(3)
  })

  it('境界のちょうどで上がる', () => {
    for (let level = 2; level <= 15; level += 1) {
      const need = pointsForLevel(level)
      expect(calculateLevel(need - 1).level).toBe(level - 1)
      expect(calculateLevel(need).level).toBe(level)
    }
  })

  it('レベルが上がるほど必要ポイントが増える（すぐ頭打ちにならない）', () => {
    for (let level = 2; level <= 20; level += 1) {
      expect(pointsForLevel(level)).toBeGreaterThan(pointsForLevel(level - 1))
    }
  })

  it('次のレベルまでの残りが正しい', () => {
    const info = calculateLevel(100)
    expect(info.level).toBe(2)
    expect(info.nextLevelPoints).toBe(120)
    expect(info.pointsToNext).toBe(20)
  })

  it('進み具合は 0〜1 に収まる', () => {
    for (const points of [0, 1, 49, 50, 500, 5000, 100000]) {
      const rate = calculateLevel(points).progressRate
      expect(rate).toBeGreaterThanOrEqual(0)
      expect(rate).toBeLessThanOrEqual(1)
    }
  })

  it('壊れた値でも落ちない', () => {
    expect(calculateLevel(Number.NaN).level).toBe(1)
    expect(calculateLevel(-100).level).toBe(1)
  })

  it('ポイントが同じならレベルも同じ（計算が安定している）', () => {
    expect(calculateLevel(370)).toEqual(calculateLevel(370))
  })
})

/* ==========================================================================
   積み重ねの集計
   ========================================================================== */

describe('積み重ねの集計', () => {
  const activities = [
    { id: 'walking', targetMinutes: 30 },
    { id: 'trampoline', targetMinutes: 30 },
  ]

  it('目標に届いた日を数える', () => {
    const records = [
      makeDayRecord('2026-08-01', { activityMinutes: { walking: 30 } }),
      makeDayRecord('2026-08-02', { activityMinutes: { walking: 10 } }),
      makeDayRecord('2026-08-03', { activityMinutes: { trampoline: 30 } }),
    ]
    expect(buildLifetimeTotals(records, activities).achievedDays).toBe(2)
  })

  it('届かなかった日の時間も合計に入る（ゼロ扱いしない）', () => {
    const records = [
      makeDayRecord('2026-08-01', { activityMinutes: { walking: 10 } }),
      makeDayRecord('2026-08-02', { activityMinutes: { walking: 15 } }),
    ]
    expect(buildLifetimeTotals(records, activities).totalMinutes).toBe(25)
  })

  it('同じ日に2種類そろった日を数える', () => {
    const records = [
      makeDayRecord('2026-08-01', {
        activityMinutes: { walking: 30, trampoline: 30 },
      }),
      makeDayRecord('2026-08-02', { activityMinutes: { walking: 30 } }),
    ]
    expect(buildLifetimeTotals(records, activities).varietyDays).toBe(1)
  })

  it('記録が無くても落ちない', () => {
    expect(buildLifetimeTotals([], activities)).toEqual({
      achievedDays: 0,
      totalMinutes: 0,
      varietyDays: 0,
    })
  })
})

/* ==========================================================================
   「あと○」の言い方
   ========================================================================== */

describe('あと何をすればよいか', () => {
  it('残りを数字で伝える', () => {
    expect(formatRemaining(8, 10, '日')).toBe('あと2日')
    expect(formatRemaining(0, 300, '分')).toBe('あと300分')
  })

  it('届いていれば何も出さない', () => {
    expect(formatRemaining(10, 10, '日')).toBeNull()
    expect(formatRemaining(12, 10, '日')).toBeNull()
  })

  it('責める言い方をしない', () => {
    const label = formatRemaining(1, 30, '日') ?? ''
    for (const word of ['失敗', '未達成', 'サボ', 'できていません']) {
      expect(label).not.toContain(word)
    }
  })
})

/* ==========================================================================
   今月の成果
   ========================================================================== */

describe('今月できたこと', () => {
  const activities = [{ id: 'walking', targetMinutes: 30 }]
  const today = '2026-08-20'

  it('今月の分だけを数える', () => {
    const records = [
      makeDayRecord('2026-07-31', { activityMinutes: { walking: 30 } }),
      makeDayRecord('2026-08-01', { activityMinutes: { walking: 30 } }),
      makeDayRecord('2026-08-02', { activityMinutes: { walking: 30 } }),
    ]
    const result = buildMonthlyAchievement(records, [], [], today, activities)

    expect(result.achievedDays).toBe(2)
    expect(result.recordedDays).toBe(2)
    expect(result.monthKey).toBe('2026-08')
  })

  it('未来の日は数えない', () => {
    const records = [
      makeDayRecord('2026-08-01', { activityMinutes: { walking: 30 } }),
      makeDayRecord('2026-08-25', { activityMinutes: { walking: 30 } }),
    ]
    expect(
      buildMonthlyAchievement(records, [], [], today, activities).achievedDays,
    ).toBe(1)
  })

  it('今月とった バッジの数を数える', () => {
    const badges = [
      { earnedDate: '2026-08-05' },
      { earnedDate: '2026-08-19' },
      { earnedDate: '2026-07-20' },
    ]
    expect(buildMonthlyAchievement([], badges, [], today, activities).badgeCount).toBe(2)
  })

  it('今月受け取った ごほうびの数を数える', () => {
    const rewards = [
      makeReward({ id: 'a', redeemed: true, redeemedAt: '2026-08-10T00:00:00.000Z' }),
      makeReward({ id: 'b', redeemed: true, redeemedAt: '2026-07-10T00:00:00.000Z' }),
      makeReward({ id: 'c', redeemed: false, redeemedAt: null }),
    ]
    expect(buildMonthlyAchievement([], [], rewards, today, activities).rewardCount).toBe(1)
  })

  it('記録がなくても 0 で返る（落ちない）', () => {
    const result = buildMonthlyAchievement([], [], [], today, activities)
    expect(result.achievedDays).toBe(0)
    expect(result.totalMinutes).toBe(0)
    expect(result.badgeCount).toBe(0)
    expect(result.rewardCount).toBe(0)
  })
})

/* ==========================================================================
   おかえり（休んだあとに戻ってきたこと）
   ========================================================================== */

describe('おかえりの判定', () => {
  const activities = [{ id: 'walking', targetMinutes: 30 }]
  const done = (date: string) =>
    makeDayRecord(date, { activityMinutes: { walking: 30 } })

  it('数日休んだあとなら「おかえり」', () => {
    const result = detectComeback([done('2026-08-10')], '2026-08-15', activities)
    expect(result.isComeback).toBe(true)
    expect(result.daysAway).toBe(5)
  })

  it('昨日やっていれば「おかえり」ではない', () => {
    expect(
      detectComeback([done('2026-08-14')], '2026-08-15', activities).isComeback,
    ).toBe(false)
  })

  it('今日すでに記録していても、前回が空いていれば迎える', () => {
    // 記録の有無で判定を変えない（開いた瞬間に迎えたいため）
    const records = [done('2026-08-10'), done('2026-08-15')]
    expect(detectComeback(records, '2026-08-15', activities).isComeback).toBe(true)
  })

  it('はじめて使う人には「おかえり」と言わない', () => {
    expect(detectComeback([], '2026-08-15', activities).isComeback).toBe(false)
  })

  it('おやすみの日（以前の軽めモード）も「続けた日」として数える', () => {
    const light = makeDayRecord('2026-08-14', { isLightMode: true })
    expect(detectComeback([light], '2026-08-15', activities).isComeback).toBe(false)
  })

  it('長く空けても責める要素を持たない（日数を返すだけ）', () => {
    const result = detectComeback([done('2026-01-01')], '2026-08-15', activities)
    expect(result.isComeback).toBe(true)
    expect(result.daysAway).toBeGreaterThan(0)
  })
})

/* ==========================================================================
   保存したあとの、ひとことの手ごたえ
   ========================================================================== */

describe('保存後のひとこと', () => {
  it('目標に届いたら、今週の様子を添えて伝える', () => {
    const text = buildSaveHighlight({
      newlyAchieved: 1,
      achievedThisWeek: 3,
      elapsedThisWeek: 5,
      todayMinutes: 30,
    })
    expect(text).toContain('達成')
    expect(text).toContain('5日のうち3日')
  })

  it('届かなくても、積み重ねた分を認める', () => {
    const text = buildSaveHighlight({
      newlyAchieved: 0,
      achievedThisWeek: 0,
      elapsedThisWeek: 3,
      todayMinutes: 12,
    })
    expect(text).toBe('今日は12分 積み重ねました')
  })

  it('0分のときは何も出さない（責めない）', () => {
    expect(
      buildSaveHighlight({
        newlyAchieved: 0,
        achievedThisWeek: 0,
        elapsedThisWeek: 3,
        todayMinutes: 0,
      }),
    ).toBeNull()
  })

  it('どんな組み合わせでも責める言葉を使わない', () => {
    const cases = [
      { newlyAchieved: 0, achievedThisWeek: 0, elapsedThisWeek: 7, todayMinutes: 1 },
      { newlyAchieved: 1, achievedThisWeek: 1, elapsedThisWeek: 7, todayMinutes: 30 },
      { newlyAchieved: 3, achievedThisWeek: 7, elapsedThisWeek: 7, todayMinutes: 90 },
    ]
    for (const input of cases) {
      const text = buildSaveHighlight(input) ?? ''
      for (const word of ['失敗', '未達成', 'サボ', '足りません', 'できていません']) {
        expect(text).not.toContain(word)
      }
    }
  })

  it('1回の保存につき 1 つの文だけ返す', () => {
    const text = buildSaveHighlight({
      newlyAchieved: 2,
      achievedThisWeek: 4,
      elapsedThisWeek: 6,
      todayMinutes: 60,
    })
    expect(text).not.toBeNull()
    // 改行して複数並べない
    expect(text).not.toContain('\n')
  })
})

/* ==========================================================================
   連続日数の見せ方
   ========================================================================== */

describe('連続日数の表示', () => {
  it('続いていれば日数を出す', () => {
    expect(formatStreakDisplay(1)).toBe('1日')
    expect(formatStreakDisplay(30)).toBe('30日')
  })

  it('途切れているときは 0日 と出さない', () => {
    // 戻ってきた人に「ふりだしに戻った」と突きつけない
    expect(formatStreakDisplay(0)).toBe('今日から')
    expect(formatStreakDisplay(0)).not.toContain('0')
  })

  it('壊れた値でも落ちない', () => {
    expect(formatStreakDisplay(Number.NaN)).toBe('今日から')
    expect(formatStreakDisplay(-5)).toBe('今日から')
  })
})

describe('保存後のひとこと（過去の日を書き直したとき）', () => {
  it('過去の日には「今日」と言わない', () => {
    const text = buildSaveHighlight({
      newlyAchieved: 1,
      achievedThisWeek: 2,
      elapsedThisWeek: 7,
      todayMinutes: 30,
      isToday: false,
    })
    expect(text).toContain('この日の目標を達成しました')
    expect(text).not.toContain('今日')
  })

  it('過去の日で目標未満でも「今日」と言わない', () => {
    const text = buildSaveHighlight({
      newlyAchieved: 0,
      achievedThisWeek: 0,
      elapsedThisWeek: 7,
      todayMinutes: 12,
      isToday: false,
    })
    expect(text).toBe('この日は12分 積み重ねました')
  })

  it('今日の記録なら今までどおり「今日」と言う', () => {
    const text = buildSaveHighlight({
      newlyAchieved: 1,
      achievedThisWeek: 1,
      elapsedThisWeek: 1,
      todayMinutes: 30,
      isToday: true,
    })
    expect(text).toContain('今日の目標を達成しました')
  })

  it('指定しなければ「今日」として扱う（今までの呼び出しを壊さない）', () => {
    const text = buildSaveHighlight({
      newlyAchieved: 1,
      achievedThisWeek: 1,
      elapsedThisWeek: 1,
      todayMinutes: 30,
    })
    expect(text).toContain('今日')
  })
})
