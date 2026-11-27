/**
 * 記録が増えても重くならないことの見張り。
 *
 * ── なぜ必要か ──────────────────────────────────
 * レベル・バッジの進み具合・今月できたこと・おかえりは、
 * **保存せず毎回すべての記録から計算し直す**方式にしてある
 * （新しい保存領域も migration も増やさないため）。
 *
 * この方式の弱点は、記録が増えたときに効いてくること。
 * 母は毎日つけるので、2 年で 700 日を超える。
 * うっかり「記録ごとに全記録を舐める」書き方をすると、
 * 700 日で 49 万回の計算になり、画面が固まる。
 *
 * ── 測り方について ──────────────────────────────
 * **かかった時間そのものは固定しない。** 機械の速さで変わるため、
 * 遅いパソコンで落ちるテストになってしまう。
 *
 * 代わりに **増え方**を見る。件数を 4 倍にしたとき、
 * かかる時間が 4 倍前後で済んでいれば素直な実装。
 * 16 倍に伸びていたら「記録ごとに全記録を舐める」形になっている。
 * ──────────────────────────────────────────────
 */

import { describe, expect, it } from 'vitest'
import { buildBadgeProgressList, evaluateBadges } from './badges'
import {
  buildLifetimeTotals,
  buildMonthlyAchievement,
  calculateLevel,
  detectComeback,
} from './gamification'
import { buildClimbLevels, buildClimbProgress, findSummitedToday } from './climb'
import { makeDayRecord } from '@/test/factories'
import type { DayRecord, PointTransaction } from './types'

/** 登山が見るのは「いつのぶんか」と「何点か」だけ（climb.ts と同じ形） */
type ClimbTransaction = Pick<PointTransaction, 'points' | 'targetDate'>

/** 連続した日付を作る（3 日に 1 日は休む、実際に近い形） */
function buildRecords(days: number): DayRecord[] {
  const records: DayRecord[] = []
  const start = new Date(2024, 0, 1)

  for (let i = 0; i < days; i += 1) {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate(),
    ).padStart(2, '0')}`

    // 3 日に 1 日は休む
    const resting = i % 3 === 2
    records.push(
      makeDayRecord(date, {
        walkingMinutes: resting ? 0 : 30,
        trampolineMinutes: resting ? 0 : 30,
        dumbbellMinutes: i % 5 === 0 ? 30 : 0,
        ateSweets: i % 7 === 0,
      }),
    )
  }
  return records
}

function lastDate(records: readonly DayRecord[]): string {
  return records[records.length - 1]!.date
}

/** 一連の派生計算をひととおり回す（画面を 1 回描くのに必要な分） */
function runAllDerivations(records: DayRecord[]): void {
  const today = lastDate(records)
  const context = { records, today, goals: [] }

  buildLifetimeTotals(records)
  buildMonthlyAchievement(records, [], [], today)
  detectComeback(records, today)
  calculateLevel(records.length * 10)
  const earned = evaluateBadges(context)
  buildBadgeProgressList(context, new Set<string>(earned))
}

function measure(days: number): number {
  const records = buildRecords(days)

  // 一度空回しして、初回だけ遅くなる分を除く
  runAllDerivations(records)

  const start = performance.now()
  for (let i = 0; i < 3; i += 1) runAllDerivations(records)
  return (performance.now() - start) / 3
}

/** 3 回まわした平均（ms） */
function averageOf(records: DayRecord[]): number {
  const start = performance.now()
  for (let i = 0; i < 3; i += 1) runAllDerivations(records)
  return (performance.now() - start) / 3
}

/**
 * 小さい件数と大きい件数を **交互に** 何度か測り、それぞれの **いちばん速かった回** を返す。
 *
 * ── なぜ交互に・いちばん速い回で比べるか（2026-09-14）──────────
 * 全テストを並列で走らせると、ほかのファイルの重い画面テストと重なった瞬間だけ遅くなる。
 * 以前は「小さい方をまとめて測る → 大きい方をまとめて測る」だったので、
 * **片方だけが重なる** と比が大きく振れた。
 * 実際、テストが 73 ファイルに増えた全体実行で 9.3 倍・9.9 倍と出て落ち、
 * このファイルだけを走らせると毎回通った。記録を読む回数（上のテスト）は変わっていなかった。
 *
 * 交互に測れば、両方が同じ時間帯の混み具合を受ける。
 * よそのテストで遅くなるのは「足される」方向だけなので、いちばん速い回がいちばん実力に近い。
 *
 * ⚠️ **比べる基準（8 倍未満）は変えていない。** 測り方のぶれを減らしただけ。
 */
function measurePair(smallDays: number, largeDays: number): { small: number; large: number } {
  const smallRecords = buildRecords(smallDays)
  const largeRecords = buildRecords(largeDays)

  // 一度空回しして、初回だけ遅くなる分を除く
  runAllDerivations(smallRecords)
  runAllDerivations(largeRecords)

  let small = Number.POSITIVE_INFINITY
  let large = Number.POSITIVE_INFINITY
  for (let round = 0; round < 5; round += 1) {
    small = Math.min(small, averageOf(smallRecords))
    large = Math.min(large, averageOf(largeRecords))
  }
  return { small, large }
}

/**
 * 記録を **何回読んだか** を数える（時間ではなく回数で見る）。
 *
 * ⚠️ 下の「かかる時間は 4 倍前後」は、速い機械では
 * `if (small < 0.5) return` の逃げ道に入って **比べずに終わる**。
 * 実際、`buildLifetimeTotals` をわざと「1 件ごとに全件を舐める」形に
 * 書き換えても **全部緑のままだった**（2026-09-10 に発覚）。
 *
 * 回数は機械の速さに左右されない。
 */
function countRecordReads(days: number): { 件数: number; 読んだ回数: number } {
  const records = buildRecords(days)
  let 読んだ回数 = 0

  const 見張り = new Proxy(records, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && /^\d+$/.test(prop)) 読んだ回数 += 1
      return Reflect.get(target, prop, receiver)
    },
  })

  runAllDerivations(見張り)
  return { 件数: records.length, 読んだ回数 }
}

describe('記録が増えても重くならない', () => {
  it('1 件あたりに記録を読む回数が、件数で増えない', () => {
    const 小 = countRecordReads(180)
    const 大 = countRecordReads(720)

    // 前提: 4 倍の件数になっていること
    expect(大.件数 / 小.件数, '4 倍になっていない').toBe(4)

    const 小の1件あたり = 小.読んだ回数 / 小.件数
    const 大の1件あたり = 大.読んだ回数 / 大.件数

    /* 派生計算は何種類もあるので「1 件あたり」は 1 回では済まない。
       大事なのは **件数を増やしても、その回数が変わらない** こと。
       「1 件ごとに全件を舐める」形なら、ここが件数に比例して増える。 */
    expect(
      大の1件あたり / 小の1件あたり,
      `件数を 4 倍にしたら 1 件あたりの読み回数が ${(大の1件あたり / 小の1件あたり).toFixed(1)} 倍になった`,
    ).toBeLessThan(2)
  })

  it('2 年分（730 日）でも計算できる', () => {
    const records = buildRecords(730)
    expect(records).toHaveLength(730)

    const totals = buildLifetimeTotals(records)
    // 3 日に 1 日休むので、達成日はおよそ 3 分の 2
    expect(totals.achievedDays).toBeGreaterThan(400)
    expect(totals.totalMinutes).toBeGreaterThan(20000)
  })

  it('件数を 4 倍にしても、かかる時間は 4 倍前後に収まる', () => {
    const { small, large } = measurePair(180, 720)

    // 測定のばらつきを避けるため、小さい方が速すぎるときは比べない
    if (small < 0.5) {
      expect(large).toBeLessThan(200)
      return
    }

    const ratio = large / small
    // 素直な実装なら 4 倍前後。8 倍を超えていたら
    // 「記録ごとに全記録を舐める」形になっている疑いが強い。
    // 実測（2026-08-19 / 開発機）: 4 倍の件数で 約3.1 倍。線形より良い。
    expect(ratio, `4倍の件数で ${ratio.toFixed(1)} 倍になっている`).toBeLessThan(8)
  })

  it('2 年分の派生計算が、画面を描くのに困らない速さで終わる', () => {
    // 機械差があるので、ここは「明らかに遅い」ときだけ落ちるゆるい線にする
    const elapsed = measure(730)
    // 実測（2026-08-19 / 開発機）: 730 日で 約25ms
    expect(elapsed, `${elapsed.toFixed(1)}ms かかっている`).toBeLessThan(500)
  })
})

/* ==========================================================================
   登山チャレンジ

   登った高さは **保存していない**。ポイント履歴から毎回計算し直す。
   これは「二重に持たない」ための設計だが、そのぶん
   **履歴が伸びるほど毎回の計算が重くなる**。

   しかも登山の計算は、ホーム・えらぶ画面・山の詳細の
   3 か所で走る（母は毎日ホームを開く）。

   ⚠️ この見張りが無かったため、2026-09-10 まで
   登山だけ「重くならないこと」を誰も確かめていなかった。
   ========================================================================== */

/** ポイント履歴を作る（1 日 35pt = 3 種目そろえた日） */
function buildTransactions(days: number): ClimbTransaction[] {
  const rows: ClimbTransaction[] = []
  const start = new Date(2024, 0, 1)

  for (let i = 0; i < days; i += 1) {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate(),
    ).padStart(2, '0')}`
    // 実際と同じく、1 日に複数件つく（種目ごと＋ボーナス）
    rows.push({ targetDate: date, points: 10 })
    rows.push({ targetDate: date, points: 10 })
    rows.push({ targetDate: date, points: 10 })
    rows.push({ targetDate: date, points: 5 })
  }
  return rows
}

/** 画面を 1 回描くのに必要な登山の計算をひととおり回す */
function runClimbDerivations(rows: ClimbTransaction[], today: string): void {
  const progress = buildClimbProgress(rows, '2024-01-01', today)
  buildClimbLevels(progress)
  findSummitedToday(progress)
}

function measureClimb(days: number): number {
  const rows = buildTransactions(days)
  const today = rows[rows.length - 1]!.targetDate

  runClimbDerivations(rows, today)

  const start = performance.now()
  for (let i = 0; i < 3; i += 1) runClimbDerivations(rows, today)
  return (performance.now() - start) / 3
}

/**
 * 履歴を **何回読んだか** を数える。
 *
 * ── なぜ時間で測らないか（2026-09-10 に発覚）──────
 * 上の「4 倍の件数で 4 倍前後」は、時間で測っている。
 * ところが速い機械では小さい方が 0.5ms 未満になり、
 * `if (small < 0.5) return` の逃げ道に入って **比べずに終わる**。
 *
 * 実際、`buildClimbProgress` をわざと
 * 「1 件ごとに全件を舐める」形（`indexOf`）に書き換えても
 * **8 件すべて緑のままだった**。時間の見張りは空振りしていた。
 *
 * そこで、配列の添字が読まれた回数を数える。
 * これは機械の速さに左右されない。
 *   素直な実装 …… 1 件あたり数回（何回なめるか）
 *   全件を舐める形 …… 1 件あたり件数に比例して増える
 */
function countReads(days: number): { 件数: number; 読んだ回数: number } {
  const rows = buildTransactions(days)
  const today = rows[rows.length - 1]!.targetDate
  let 読んだ回数 = 0

  const 見張り = new Proxy(rows, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && /^\d+$/.test(prop)) 読んだ回数 += 1
      return Reflect.get(target, prop, receiver)
    },
  })

  runClimbDerivations(見張り, today)
  return { 件数: rows.length, 読んだ回数 }
}

describe('登山も、履歴が増えて重くならない', () => {
  it('2 年分（730 日・2,920 件）でも計算できる', () => {
    const rows = buildTransactions(730)
    expect(rows).toHaveLength(730 * 4)

    const progress = buildClimbProgress(rows, '2024-01-01', '2025-12-30')
    // 730 日 × 35pt = 25,550m。3 つの山（6,724m）はとうに越えている
    expect(progress.totalClimbed).toBe(730 * 35)
    expect(progress.allDone, '3 つとも登りきっているはず').toBe(true)
  })

  it('1 件あたりに履歴を読む回数が、件数で増えない', () => {
    const 小 = countReads(180)
    const 大 = countReads(720)

    // 前提: 4 倍の件数になっていること（ここがずれると比較に意味が無い）
    expect(大.件数 / 小.件数, '4 倍になっていない').toBe(4)

    const 小の1件あたり = 小.読んだ回数 / 小.件数
    const 大の1件あたり = 大.読んだ回数 / 大.件数

    /* 素直な実装は履歴を決まった回数だけなめる（いまは合計と今日ぶんの 2 回）。
       件数が増えても「1 件あたり」は変わらない。
       「1 件ごとに全件を舐める」形なら、ここが件数に比例して増える。 */
    expect(
      大の1件あたり,
      `1 件あたり ${大の1件あたり.toFixed(1)} 回も読んでいる（全件を舐めている疑い）`,
    ).toBeLessThan(10)

    expect(
      大の1件あたり / 小の1件あたり,
      `件数を 4 倍にしたら 1 件あたりの読み回数が ${(大の1件あたり / 小の1件あたり).toFixed(1)} 倍になった`,
    ).toBeLessThan(2)
  })

  it('件数を 4 倍にしても、かかる時間が跳ね上がらない', () => {
    /* ⚠️ こちらは補助。機械の速さに左右されるので、
       これ **だけ** を頼りにしない（上の読み回数のほうが確実）。 */
    const 小 = measureClimb(180)
    const 大 = measureClimb(720)

    if (小 < 0.5) {
      expect(大).toBeLessThan(200)
      return
    }
    const ratio = 大 / 小
    expect(ratio, `4倍の件数で ${ratio.toFixed(1)} 倍になっている`).toBeLessThan(8)
  })

  it('2 年分の登山計算が、画面を描くのに困らない速さで終わる', () => {
    const elapsed = measureClimb(730)
    expect(elapsed, `${elapsed.toFixed(1)}ms かかっている`).toBeLessThan(500)
  })
})

describe('派生計算の結果が件数によらず正しい', () => {
  it('休みを挟んでも、達成日は数え落とさない', () => {
    for (const days of [30, 180, 730]) {
      const records = buildRecords(days)
      const totals = buildLifetimeTotals(records)
      // 3 種目のどれか 1 つでも目標（既定 30分）に届いた日
      const expected = records.filter(
        (record) =>
          record.walkingMinutes >= 30 ||
          record.trampolineMinutes >= 30 ||
          record.dumbbellMinutes >= 30,
      ).length
      expect(totals.achievedDays, `${days}日`).toBe(expected)
    }
  })

  it('記録が空でも落ちない', () => {
    const totals = buildLifetimeTotals([])
    expect(totals.achievedDays).toBe(0)
    expect(totals.totalMinutes).toBe(0)
    expect(() => buildMonthlyAchievement([], [], [], '2026-08-19')).not.toThrow()
    expect(() => detectComeback([], '2026-08-19')).not.toThrow()
  })
})
