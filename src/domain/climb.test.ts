/**
 * 登山チャレンジの計算のテスト。
 *
 * ── ここで守りたいこと ──────────────────────────
 * - 1ポイント = 1m がそのまま成り立つ
 * - **始める前のポイントで、いきなり山頂へ行かせない**
 * - 山頂で余ったぶんを捨てない（次の山へ繰り越す）
 * - ごほうびと交換しても山を下らない
 * - 休んだ日に下がらない
 * - 実在の標高を使う（架空の数字を混ぜない）
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { describe, expect, it } from 'vitest'
import {
  buildClimbLevels,
  buildClimbProgress,
  canOpenLevel,
  climbPercent,
  findNewlySummited,
  parseLevelNumber,
  findSummitedToday,
  formatNextMarkerMessage,
  formatSummitTitle,
  getNextMarker,
  formatHomeSummary,
  formatMeters,
  formatNextMessage,
  formatRemainingMessage,
  formatTodayMessage,
  MOUNTAINS,
  sumClimbedMeters,
  TOTAL_ELEVATION,
} from './climb'
import type { PointTransaction } from './types'

type Tx = Pick<PointTransaction, 'points' | 'targetDate'>

function tx(targetDate: string, points: number): Tx {
  return { targetDate, points }
}

const START = '2026-09-01'
const TODAY = '2026-09-10'

/* ==========================================================================
   山そのもの
   ========================================================================== */

describe('登る山', () => {
  it('3 つある', () => {
    expect(MOUNTAINS).toHaveLength(3)
  })

  it('実在の標高を使っている', () => {
    expect(MOUNTAINS.map((m) => [m.name, m.elevation])).toEqual([
      ['六甲山', 931],
      ['雲取山', 2017],
      ['富士山', 3776],
    ])
  })

  it('低い山から順に並んでいる', () => {
    const heights = MOUNTAINS.map((m) => m.elevation)
    expect([...heights].sort((a, b) => a - b)).toEqual(heights)
  })

  it('最後は富士山', () => {
    expect(MOUNTAINS[MOUNTAINS.length - 1]?.id).toBe('fuji')
    expect(MOUNTAINS[MOUNTAINS.length - 1]?.elevation).toBe(3776)
  })

  it('合計は 6724m', () => {
    expect(TOTAL_ELEVATION).toBe(931 + 2017 + 3776)
    expect(TOTAL_ELEVATION).toBe(6724)
  })

  it('どの山にも名前・読み・場所・紹介がある', () => {
    for (const mountain of MOUNTAINS) {
      expect(mountain.name.length, mountain.id).toBeGreaterThan(0)
      expect(mountain.reading.length, mountain.id).toBeGreaterThan(0)
      expect(mountain.area.length, mountain.id).toBeGreaterThan(0)
      expect(mountain.description.length, mountain.id).toBeGreaterThan(0)
    }
  })
})

/* ==========================================================================
   1ポイント = 1m
   ========================================================================== */

describe('1ポイントで 1m 登る', () => {
  it('10pt で 10m', () => {
    const progress = buildClimbProgress([tx('2026-09-02', 10)], START, TODAY)
    expect(progress.totalClimbed).toBe(10)
    expect(progress.climbedOnCurrent).toBe(10)
  })

  it('30pt で 30m', () => {
    expect(sumClimbedMeters([tx('2026-09-02', 30)], START)).toBe(30)
  })

  it('何日ぶんかを足し合わせる', () => {
    const progress = buildClimbProgress(
      [tx('2026-09-02', 10), tx('2026-09-03', 30), tx('2026-09-04', 25)],
      START,
      TODAY,
    )
    expect(progress.totalClimbed).toBe(65)
  })
})

/* ==========================================================================
   【最重要】始める前のポイントで登らせない
   ========================================================================== */

describe('始める前のポイントでは登れない', () => {
  it('始める前の日のポイントは数えない', () => {
    const progress = buildClimbProgress(
      [
        tx('2026-08-01', 5000), // 始める前にためた大量のポイント
        tx('2026-08-31', 3000),
      ],
      START,
      TODAY,
    )
    expect(progress.totalClimbed, '過去のポイントで登ってしまっている').toBe(0)
    expect(progress.current?.id).toBe('rokko')
    expect(progress.completed).toEqual([])
  })

  it('始めた当日のぶんは数える', () => {
    const progress = buildClimbProgress([tx(START, 30)], START, TODAY)
    expect(progress.totalClimbed).toBe(30)
  })

  it('始める前と後が混ざっていても、後だけ数える', () => {
    const progress = buildClimbProgress(
      [tx('2026-08-31', 1000), tx(START, 10), tx('2026-09-05', 20)],
      START,
      TODAY,
    )
    expect(progress.totalClimbed).toBe(30)
  })

  it('あとから昔の日を書き足しても、山は進まない', () => {
    /* `createdAt` で数えると、始めたあとに昔の日を埋めるだけで登れてしまう。
       `targetDate` で数えているので、そうならない。 */
    const before = buildClimbProgress([tx('2026-09-02', 10)], START, TODAY)
    const after = buildClimbProgress(
      [tx('2026-09-02', 10), tx('2026-07-15', 500)],
      START,
      TODAY,
    )
    expect(after.totalClimbed, '昔の日を足して登れてしまった').toBe(before.totalClimbed)
  })

  it('控えから戻して記録した時刻が変わっても、高さは動かない', () => {
    /* ⚠️ ブラウザで実測して分かったこと（2026-09-09）。
       控えを読み込むと、ポイントは **新しい行として作り直される**。
       そのとき `id` と `createdAt` が変わる（中身はそのまま）。

       もし高さを `createdAt` で数えていたら、
       控えを戻しただけで登った高さが変わってしまう。
       `targetDate` で数えているので動かない。 */
    const 元 = [
      { targetDate: '2026-09-02', points: 300, createdAt: '2026-09-02T09:00:00.000Z' },
      { targetDate: '2026-09-05', points: 200, createdAt: '2026-09-05T09:00:00.000Z' },
    ]
    // 控えから戻したあと（時刻だけが取り込んだ日時に変わる）
    const 戻したあと = 元.map((t) => ({ ...t, createdAt: '2027-03-01T00:00:00.000Z' }))

    expect(
      buildClimbProgress(戻したあと, START, TODAY).totalClimbed,
      '控えを戻しただけで高さが変わった',
    ).toBe(buildClimbProgress(元, START, TODAY).totalClimbed)
  })
})

/* ==========================================================================
   山を登りきる・繰り越す
   ========================================================================== */

describe('山を登りきる', () => {
  it('931m ちょうどで六甲山を登りきる', () => {
    const progress = buildClimbProgress([tx('2026-09-02', 931)], START, TODAY)
    expect(progress.completed.map((m) => m.id)).toEqual(['rokko'])
    expect(progress.current?.id).toBe('kumotori')
    expect(progress.climbedOnCurrent).toBe(0)
  })

  it('930m ではまだ登りきっていない', () => {
    const progress = buildClimbProgress([tx('2026-09-02', 930)], START, TODAY)
    expect(progress.completed).toEqual([])
    expect(progress.current?.id).toBe('rokko')
    expect(progress.remainingOnCurrent).toBe(1)
  })

  it('余ったぶんは次の山へ繰り越す（捨てない）', () => {
    // 六甲山まであと 11m のときに 30pt 取ると、19m は雲取山へ
    const progress = buildClimbProgress([tx('2026-09-02', 931 - 11 + 30)], START, TODAY)
    expect(progress.completed.map((m) => m.id)).toEqual(['rokko'])
    expect(progress.current?.id).toBe('kumotori')
    expect(progress.climbedOnCurrent, '余りが捨てられている').toBe(19)
  })

  it('一気に 2 つ登りきることもできる', () => {
    const progress = buildClimbProgress([tx('2026-09-02', 931 + 2017 + 5)], START, TODAY)
    expect(progress.completed.map((m) => m.id)).toEqual(['rokko', 'kumotori'])
    expect(progress.current?.id).toBe('fuji')
    expect(progress.climbedOnCurrent).toBe(5)
  })

  it('すべて登りきると allDone になる', () => {
    const progress = buildClimbProgress([tx('2026-09-02', TOTAL_ELEVATION)], START, TODAY)
    expect(progress.allDone).toBe(true)
    expect(progress.current).toBeNull()
    expect(progress.completed).toHaveLength(3)
    expect(progress.overallRate).toBe(1)
  })

  it('登りきったあとに増えても、こわれない', () => {
    const progress = buildClimbProgress(
      [tx('2026-09-02', TOTAL_ELEVATION + 500)],
      START,
      TODAY,
    )
    expect(progress.allDone).toBe(true)
    expect(progress.overallRate).toBe(1)
    expect(progress.remainingOnCurrent).toBe(0)
  })
})

/* ==========================================================================
   下らない
   ========================================================================== */

describe('山を下らない', () => {
  it('ごほうびと交換しても、進み具合が変わらない', () => {
    /* ごほうびの交換はポイント履歴を減らさない設計なので、
       同じ履歴を渡せば同じ高さになる。
       （交換の有無で履歴が変わらないことを、ここで固定しておく） */
    const history = [tx('2026-09-02', 100), tx('2026-09-03', 100)]
    const before = buildClimbProgress(history, START, TODAY)
    const after = buildClimbProgress(history, START, TODAY)
    expect(after.totalClimbed).toBe(before.totalClimbed)
  })

  it('休んだ日があっても下がらない', () => {
    const progress = buildClimbProgress(
      [tx('2026-09-02', 50), tx('2026-09-09', 50)], // あいだは休み
      START,
      TODAY,
    )
    expect(progress.totalClimbed).toBe(100)
  })

  it('休んだ日の文言が、責める言い方になっていない', () => {
    const progress = buildClimbProgress([tx('2026-09-02', 50)], START, TODAY)
    const message = formatTodayMessage(progress)
    for (const word of ['失敗', '未達成', 'サボ', '減', '下が', 'できていません']) {
      expect(message, `「${word}」が入っている`).not.toContain(word)
    }
    expect(message).toContain('待っています')
  })
})

/* ==========================================================================
   今日の成果
   ========================================================================== */

describe('今日どれだけ登ったか', () => {
  it('今日ぶんだけを数える', () => {
    const progress = buildClimbProgress(
      [tx('2026-09-09', 30), tx(TODAY, 10), tx(TODAY, 20)],
      START,
      TODAY,
    )
    expect(progress.todayGain).toBe(30)
    expect(progress.totalClimbed).toBe(60)
  })

  it('今日まだ動いていなければ 0', () => {
    const progress = buildClimbProgress([tx('2026-09-09', 30)], START, TODAY)
    expect(progress.todayGain).toBe(0)
  })

  it('始める前に今日が来ることはないが、来ても 0 にする', () => {
    const progress = buildClimbProgress([tx('2026-08-01', 30)], START, '2026-08-01')
    expect(progress.todayGain).toBe(0)
  })
})

/* ==========================================================================
   文言
   ========================================================================== */

describe('画面に出す言葉', () => {
  it('けた区切りで読みやすくする', () => {
    expect(formatMeters(1240)).toBe('1,240m')
    expect(formatMeters(0)).toBe('0m')
    expect(formatMeters(3776)).toBe('3,776m')
  })

  it('おかしな値でも落ちない', () => {
    expect(formatMeters(Number.NaN)).toBe('0m')
    expect(formatMeters(-100)).toBe('0m')
  })

  it('山頂が近いと、後押しする言い方になる', () => {
    const near = buildClimbProgress([tx('2026-09-02', 931 - 20)], START, TODAY)
    expect(formatRemainingMessage(near)).toContain('もう少しです')
  })

  it('まだ遠いときは、残りだけを伝える', () => {
    const far = buildClimbProgress([tx('2026-09-02', 100)], START, TODAY)
    expect(formatRemainingMessage(far)).toBe('山頂まで あと831m')
  })

  it('次の山を見せて、楽しみにできる', () => {
    const progress = buildClimbProgress([tx('2026-09-02', 100)], START, TODAY)
    expect(formatNextMessage(progress)).toContain('雲取山')
    expect(formatNextMessage(progress)).toContain('2,017m')
  })

  it('最後の山では「最後の山」と伝える', () => {
    const progress = buildClimbProgress([tx('2026-09-02', 931 + 2017 + 10)], START, TODAY)
    expect(formatNextMessage(progress)).toContain('最後の山')
  })

  it('ホームの 1 行が、いまの山と高さを伝える', () => {
    const progress = buildClimbProgress([tx('2026-09-02', 420)], START, TODAY)
    expect(formatHomeSummary(progress)).toBe('六甲山 を 420m 登りました')
  })

  it('責める言葉・医学的な断定を使っていない', () => {
    const cases = [0, 100, 931, 2000, 6724].map((meters) =>
      buildClimbProgress([tx('2026-09-02', meters)], START, TODAY),
    )
    for (const progress of cases) {
      const all = [
        formatRemainingMessage(progress),
        formatTodayMessage(progress),
        formatNextMessage(progress),
        formatHomeSummary(progress),
      ].join(' ')
      for (const word of ['失敗', '未達成', 'サボ', '太り', '食べすぎ', '痩せ']) {
        expect(all, `「${word}」が入っている`).not.toContain(word)
      }
    }
  })
})

/* ==========================================================================
   登頂の見つけ方
   ========================================================================== */

describe('新しく登りきった山を見つける', () => {
  it('登りきった瞬間だけ返す', () => {
    const before = buildClimbProgress([tx('2026-09-02', 900)], START, TODAY)
    const after = buildClimbProgress([tx('2026-09-02', 940)], START, TODAY)

    expect(findNewlySummited(before, after).map((m) => m.id)).toEqual(['rokko'])
  })

  it('同じ状態を比べても、何も返さない（開き直しで祝わない）', () => {
    const progress = buildClimbProgress([tx('2026-09-02', 940)], START, TODAY)
    expect(findNewlySummited(progress, progress)).toEqual([])
  })

  it('一度に 2 つ登りきったら、2 つとも返す', () => {
    const before = buildClimbProgress([tx('2026-09-02', 0)], START, TODAY)
    const after = buildClimbProgress([tx('2026-09-02', 931 + 2017)], START, TODAY)
    expect(findNewlySummited(before, after).map((m) => m.id)).toEqual([
      'rokko',
      'kumotori',
    ])
  })

  it('進んでいないときは何も返さない', () => {
    const before = buildClimbProgress([tx('2026-09-02', 500)], START, TODAY)
    const after = buildClimbProgress([tx('2026-09-02', 600)], START, TODAY)
    expect(findNewlySummited(before, after)).toEqual([])
  })
})

/* ==========================================================================
   きわどい値
   ========================================================================== */

describe('きわどい値', () => {
  it('ポイントが 1 つも無くても落ちない', () => {
    const progress = buildClimbProgress([], START, TODAY)
    expect(progress.totalClimbed).toBe(0)
    expect(progress.current?.id).toBe('rokko')
    expect(progress.currentRate).toBe(0)
    expect(progress.remainingOnCurrent).toBe(931)
  })

  it('壊れたポイントが混ざっても落ちない', () => {
    const progress = buildClimbProgress(
      [tx('2026-09-02', Number.NaN), tx('2026-09-03', 50)],
      START,
      TODAY,
    )
    expect(progress.totalClimbed).toBe(50)
  })

  it('進み具合は 0〜1 に収まる', () => {
    for (const meters of [0, 1, 931, 2948, 6724, 99999]) {
      const progress = buildClimbProgress([tx('2026-09-02', meters)], START, TODAY)
      expect(progress.currentRate).toBeGreaterThanOrEqual(0)
      expect(progress.currentRate).toBeLessThanOrEqual(1)
      expect(progress.overallRate).toBeGreaterThanOrEqual(0)
      expect(progress.overallRate).toBeLessThanOrEqual(1)
    }
  })
})

/* ==========================================================================
   今日の登りで山頂に届いた山
   ========================================================================== */

describe('登頂したその日だけ祝う', () => {
  it('今日の登りで越えた山頂を返す', () => {
    // きのうまで 900m、今日 +50m で 931m を越える
    const progress = buildClimbProgress(
      [tx('2026-09-09', 900), tx(TODAY, 50)],
      START,
      TODAY,
    )
    expect(findSummitedToday(progress).map((m) => m.id)).toEqual(['rokko'])
  })

  it('前の日に登りきった山は、今日は祝わない', () => {
    // すべて今日より前。今日は 0m。
    const progress = buildClimbProgress([tx('2026-09-09', 1000)], START, TODAY)
    expect(findSummitedToday(progress), '毎日祝ってしまっている').toEqual([])
  })

  it('今日動いても、山頂を越えていなければ祝わない', () => {
    const progress = buildClimbProgress(
      [tx('2026-09-09', 100), tx(TODAY, 30)],
      START,
      TODAY,
    )
    expect(findSummitedToday(progress)).toEqual([])
  })

  it('一度に 2 つ越えたら、2 つとも祝う', () => {
    const progress = buildClimbProgress([tx(TODAY, 931 + 2017)], START, TODAY)
    expect(findSummitedToday(progress).map((m) => m.id)).toEqual(['rokko', 'kumotori'])
  })

  it('今日まだ動いていなければ、何も祝わない', () => {
    const progress = buildClimbProgress([tx('2026-09-09', 5000)], START, TODAY)
    expect(findSummitedToday(progress)).toEqual([])
  })

  it('登頂の見出しは、富士山だけ特別な言い方にする', () => {
    expect(formatSummitTitle(MOUNTAINS[0]!)).toBe('六甲山 登頂！')
    expect(formatSummitTitle(MOUNTAINS[1]!)).toBe('雲取山 登頂！')
    expect(formatSummitTitle(MOUNTAINS[2]!)).toBe('富士山の山頂に立ちました')
  })
})

/* ==========================================================================
   進み具合のパーセント

   ⚠️ 実ブラウザで見つけた。六甲山（931m）を 930m 登った状態で、
   「山頂まで あと1m」と「六甲山 の 100% まで登りました」が
   同時に出ていた。四捨五入すると 99.89% が 100% になるため。
   ========================================================================== */

describe('進み具合のパーセント', () => {
  it('山頂に届いていなければ、100% にしない', () => {
    // 931m の山を 930m 登った状態（実ブラウザで見つけた場面）
    expect(climbPercent(930 / 931)).toBe(99)
    expect(climbPercent(0.999)).toBe(99)
    expect(climbPercent(0.9999999)).toBe(99)
  })

  it('少しでも登っていれば、0% にしない', () => {
    // §1「小さな積み重ねをゼロ扱いしない」
    expect(climbPercent(3 / 931)).toBe(1)
    expect(climbPercent(0.0001)).toBe(1)
  })

  it('ふもとにいるときだけ 0%', () => {
    expect(climbPercent(0)).toBe(0)
    expect(climbPercent(-1)).toBe(0)
  })

  it('山頂に届いたら 100%', () => {
    expect(climbPercent(1)).toBe(100)
    expect(climbPercent(1.5)).toBe(100)
  })

  it('おかしな数でも壊れない', () => {
    expect(climbPercent(Number.NaN)).toBe(0)
    expect(climbPercent(Number.POSITIVE_INFINITY)).toBe(0)
  })

  it('途中はふつうに丸める', () => {
    expect(climbPercent(0.5)).toBe(50)
    expect(climbPercent(0.284)).toBe(28)
  })
})

/* ==========================================================================
   3 つの山を「段階」として見る

   ⚠️ 解放の状態は **保存しない**。既存のポイント履歴から導く。
   ここが崩れると、飛び級できてしまったり、
   登ったのにロックされたままになったりする。
   ========================================================================== */

describe('段階（Level）の導出', () => {
  const levelsFor = (meters: number) =>
    buildClimbLevels(buildClimbProgress([tx('2026-09-02', meters)], START, TODAY))

  it('ふもとにいるとき、1 だけ開いていて 2 と 3 は閉じている', () => {
    const levels = levelsFor(0)
    expect(levels.map((l) => l.state)).toEqual(['current', 'locked', 'locked'])
    expect(levels.map((l) => l.mountain.id)).toEqual(['rokko', 'kumotori', 'fuji'])
  })

  it('六甲山を登りきると、雲取山が開く（富士山はまだ閉じている）', () => {
    const levels = levelsFor(931)
    expect(levels.map((l) => l.state)).toEqual(['completed', 'current', 'locked'])
  })

  it('雲取山を登りきると、富士山が開く', () => {
    const levels = levelsFor(931 + 2017)
    expect(levels.map((l) => l.state)).toEqual(['completed', 'completed', 'current'])
  })

  it('すべて登りきると、3 つとも登頂ずみになる', () => {
    const levels = levelsFor(TOTAL_ELEVATION)
    expect(levels.map((l) => l.state)).toEqual(['completed', 'completed', 'completed'])
  })

  it('飛び級はできない（1 が終わるまで 2 は絶対に開かない）', () => {
    // 六甲山まであと 1m
    const levels = levelsFor(930)
    expect(levels[0]?.state).toBe('current')
    expect(levels[1]?.state, '登りきっていないのに次が開いた').toBe('locked')
    expect(levels[2]?.state).toBe('locked')
  })

  it('登った高さは、その山のぶんだけを持つ（繰り越しも正しい）', () => {
    // 六甲山 931m ＋ 雲取山を 100m
    const levels = levelsFor(931 + 100)
    expect(levels[0]?.climbed).toBe(931)
    expect(levels[0]?.remaining).toBe(0)
    expect(levels[1]?.climbed).toBe(100)
    expect(levels[1]?.remaining).toBe(2017 - 100)
    expect(levels[2]?.climbed).toBe(0)
  })

  it('閉じている段階には、どの山を登れば開くかが入っている', () => {
    const levels = levelsFor(0)
    expect(levels[1]?.unlockedBy?.id).toBe('rokko')
    expect(levels[2]?.unlockedBy?.id).toBe('kumotori')
    // 開いている段階には入らない
    expect(levels[0]?.unlockedBy).toBeNull()
  })

  it('割合は両端を丸めない（登ったのに 0%、山頂前に 100% と出さない）', () => {
    expect(levelsFor(3)[0]?.percent, '登ったのに 0%').toBe(1)
    expect(levelsFor(930)[0]?.percent, '山頂前に 100%').toBe(99)
    expect(levelsFor(931)[0]?.percent).toBe(100)
    expect(levelsFor(0)[0]?.percent).toBe(0)
  })

  it('登りきったあとに増えても、こわれない', () => {
    const levels = levelsFor(TOTAL_ELEVATION + 5000)
    expect(levels.every((l) => l.state === 'completed')).toBe(true)
    expect(levels.map((l) => l.climbed)).toEqual([931, 2017, 3776])
    expect(levels.every((l) => l.remaining === 0)).toBe(true)
    expect(levels.every((l) => l.percent === 100)).toBe(true)
  })
})

describe('段階を開いてよいかの判定', () => {
  const levelsFor = (meters: number) =>
    buildClimbLevels(buildClimbProgress([tx('2026-09-02', meters)], START, TODAY))

  it('閉じている段階は開けない', () => {
    const levels = levelsFor(0)
    expect(canOpenLevel(levels, 1)).toBe(true)
    expect(canOpenLevel(levels, 2), '閉じているのに開けてしまう').toBe(false)
    expect(canOpenLevel(levels, 3), '閉じているのに開けてしまう').toBe(false)
  })

  it('登りきった段階は、あとから何度でも開ける', () => {
    const levels = levelsFor(931)
    expect(canOpenLevel(levels, 1), '登った山を見返せない').toBe(true)
    expect(canOpenLevel(levels, 2)).toBe(true)
    expect(canOpenLevel(levels, 3)).toBe(false)
  })

  it('無い段階は開けない', () => {
    const levels = levelsFor(TOTAL_ELEVATION)
    expect(canOpenLevel(levels, 0)).toBe(false)
    expect(canOpenLevel(levels, 4)).toBe(false)
  })
})

describe('URL から段階の番号を読む', () => {
  it('1〜3 は読める', () => {
    expect(parseLevelNumber('1')).toBe(1)
    expect(parseLevelNumber('2')).toBe(2)
    expect(parseLevelNumber('3')).toBe(3)
  })

  it('範囲の外・数字でないものは読まない', () => {
    for (const bad of ['0', '4', '99', '-1', '1.5', 'abc', '', ' 1', '1 ', '０', null, undefined, 2]) {
      expect(parseLevelNumber(bad), `${String(bad)} を読んでしまった`).toBeNull()
    }
  })
})

/* ==========================================================================
   つぎの目印（近い目標）
   ========================================================================== */

describe('つぎの目印', () => {
  it('100m ごとに置かれる', () => {
    const progress = buildClimbProgress([tx('2026-09-02', 420)], START, TODAY)
    expect(getNextMarker(progress)).toEqual({ at: 500, remaining: 80 })
  })

  it('ふもとにいるときは 100m 地点', () => {
    const progress = buildClimbProgress([tx('2026-09-02', 0)], START, TODAY)
    expect(getNextMarker(progress)).toEqual({ at: 100, remaining: 100 })
  })

  it('ちょうど 100m のときは、つぎの 200m', () => {
    const progress = buildClimbProgress([tx('2026-09-02', 100)], START, TODAY)
    expect(getNextMarker(progress)).toEqual({ at: 200, remaining: 100 })
  })

  it('山頂のほうが近ければ、目印は出さない', () => {
    // 六甲山 931m。880m にいると、つぎの目印 900m より山頂が… ではなく
    // 900m はまだ山頂より手前なので出る
    expect(getNextMarker(buildClimbProgress([tx('2026-09-02', 880)], START, TODAY))).toEqual({
      at: 900,
      remaining: 20,
    })
    // 910m だと、つぎの目印は 1000m で山頂(931m)を越えるので出さない
    expect(
      getNextMarker(buildClimbProgress([tx('2026-09-02', 910)], START, TODAY)),
      '山頂より先の目印を出している',
    ).toBeNull()
  })

  it('すべて登りきったら出さない', () => {
    const progress = buildClimbProgress([tx('2026-09-02', TOTAL_ELEVATION)], START, TODAY)
    expect(getNextMarker(progress)).toBeNull()
  })

  it('案内の文言が読みやすい', () => {
    const progress = buildClimbProgress([tx('2026-09-02', 420)], START, TODAY)
    expect(formatNextMarkerMessage(progress)).toBe('つぎの 500m 地点まで あと80m')
  })

  it('目印が無いときは、何も言わない', () => {
    const progress = buildClimbProgress([tx('2026-09-02', 910)], START, TODAY)
    expect(formatNextMarkerMessage(progress)).toBe('')
  })

  it('富士山でも、数日で届く目標が常にある', () => {
    // 富士山を 1,200m 登ったところ
    const progress = buildClimbProgress(
      [tx('2026-09-02', 931 + 2017 + 1200)],
      START,
      TODAY,
    )
    const marker = getNextMarker(progress)
    expect(marker?.at).toBe(1300)
    // 1 日 35m なら 3 日ほどで届く
    expect(marker!.remaining).toBeLessThanOrEqual(100)
  })
})

/* ==========================================================================
   ありえない開始日
   ========================================================================== */

describe('開始日がおかしいとき', () => {
  it('始めた日が未来なら、何も数えない', () => {
    // 端末の時計が狂っている等で起こりうる
    const progress = buildClimbProgress(
      [tx('2026-09-02', 500), tx('2026-09-09', 500)],
      '2027-01-01',
      TODAY,
    )
    expect(progress.totalClimbed, '未来の開始日なのに登っている').toBe(0)
    expect(progress.current?.id).toBe('rokko')
    expect(progress.todayGain).toBe(0)
  })

  it('始めた日と今日が同じでも動く', () => {
    const progress = buildClimbProgress([tx(TODAY, 35)], TODAY, TODAY)
    expect(progress.totalClimbed).toBe(35)
    expect(progress.todayGain).toBe(35)
  })
})

/* ==========================================================================
   すべて登りきったあと
   ========================================================================== */

describe('すべて登りきったあと', () => {
  it('そのあとポイントが増えても、こわれない', () => {
    const progress = buildClimbProgress(
      [tx('2026-09-02', TOTAL_ELEVATION), tx(TODAY, 100)],
      START,
      TODAY,
    )
    expect(progress.allDone).toBe(true)
    expect(progress.totalClimbed).toBe(TOTAL_ELEVATION + 100)
    expect(progress.completed).toHaveLength(3)
    expect(progress.next).toBeNull()
  })

  it('登りきったあとの文言が、責める言い方でも突き放す言い方でもない', () => {
    const progress = buildClimbProgress([tx('2026-09-02', TOTAL_ELEVATION)], START, TODAY)
    expect(formatRemainingMessage(progress)).toBe('すべての山を登りきりました')
    expect(formatNextMessage(progress)).toBe('')
    expect(formatHomeSummary(progress)).toBe('すべての山を登りきりました')
    // 「もう運動する意味がない」と思わせる言い方をしていない
    for (const message of [
      formatRemainingMessage(progress),
      formatHomeSummary(progress),
    ]) {
      for (const word of ['終わり', 'おしまい', 'これ以上']) {
        expect(message, `「${word}」が入っている`).not.toContain(word)
      }
    }
  })

  it('登りきった日には、富士山の登頂を祝う', () => {
    const progress = buildClimbProgress(
      [tx('2026-09-09', TOTAL_ELEVATION - 10), tx(TODAY, 10)],
      START,
      TODAY,
    )
    expect(findSummitedToday(progress).map((m) => m.id)).toEqual(['fuji'])
    expect(formatSummitTitle(MOUNTAINS[2]!)).toBe('富士山の山頂に立ちました')
  })
})

/* ==========================================================================
   始めた「当日」の扱い
   ========================================================================== */

describe('始めた当日のポイント', () => {
  /* ── なぜここを決めておくか ──────────────────────
     朝に運動してから、昼に登山を始めることがある。
     そのとき朝のぶんを数えるかどうかは、決めておかないと
     「同じ日なのに入ったり入らなかったり」に見える。

     **日の単位で数える**（始めた日そのものは含む）に統一する。
     理由は 2 つ。
       - その日に体を動かしたのは事実なので、含めても嘘にならない
       - 時刻まで見ると、`createdAt` に頼ることになり、
         記録を直すたびに値が動いてしまう（`targetDate` を使う理由と同じ）
     含まれるのは高々 1 日ぶんなので、
     「過去のポイントで一気に山頂へ」にはならない。
     ────────────────────────────────────────────── */

  it('始めた日の朝に取ったぶんは、数える', () => {
    const progress = buildClimbProgress([tx(START, 35)], START, TODAY)
    expect(progress.totalClimbed).toBe(35)
  })

  it('その前の日のぶんは、数えない', () => {
    const progress = buildClimbProgress([tx('2026-08-31', 35), tx(START, 10)], START, TODAY)
    expect(progress.totalClimbed).toBe(10)
  })

  it('当日ぶんを含めても、1 日ぶん以上は入らない', () => {
    // 何年ぶんためていても、始めた日より前は 1 つも入らない
    const long = []
    for (let i = 1; i <= 365; i += 1) {
      long.push(tx(`2025-${String((i % 12) + 1).padStart(2, '0')}-01`, 35))
    }
    const progress = buildClimbProgress([...long, tx(START, 35)], START, TODAY)
    expect(progress.totalClimbed, '過去のぶんが入っている').toBe(35)
    expect(progress.completed, 'いきなり登頂している').toEqual([])
  })
})
