/**
 * アプリを開いたまま日付をまたいだときの見張り。
 *
 * ── なぜ必要か ──────────────────────────────────
 * 母は寝る前にアプリを開いたままにすることがある。
 * 「今日」を読み込んだときに一度だけ決めてしまうと、
 * 日付が変わったあとに押した記録が **前の日に入ってしまう**。
 *
 * `AppDataProvider` は 60 秒ごとに「今日」を取り直すことで、これを防いでいる。
 * この仕組みは画面に出ないので、**消えても誰も気づかない**。
 * だからここで固定しておく。
 *
 * ── 60 秒の遅れについて ────────────────────────
 * 0:00:00〜0:00:59 に押した記録は、前の日に入る。
 * これは直さない。夜に運動して日付が変わってから押す場合、
 * **前の日として数えるほうがむしろ自然**なため。
 *
 * ── このテストの限界（正直に書く）────────────────
 * 「実際に日付をまたがせて、記録先が変わること」までは確かめていない。
 * 偽の時計（fake timers）と IndexedDB を混ぜると不安定になり、
 * **たまに落ちるテスト**になってしまうため。
 * 壊れやすいテストは、無いより悪い（誰も信じなくなる）。
 *
 * そこでここでは
 *   1. 取り直しの仕組みがソースに在ること
 *   2. 間隔が長すぎないこと
 *   3. 日付の計算そのものが日本時間であること
 * の 3 つを固定する。1 と 2 が消えたら、このテストが落ちる。
 * ──────────────────────────────────────────────
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { todayJst } from '@/domain/date'

const provider = readFileSync(
  join(process.cwd(), 'src', 'ui', 'state', 'AppDataProvider.tsx'),
  'utf8',
)

describe('日付をまたいでも「今日」がずれない', () => {
  it('「今日」を取り直す仕組みがある', () => {
    expect(provider).toContain('setInterval')
    // 取り直した値を state に反映していること
    expect(provider).toMatch(/setToday\(/)
  })

  it('取り直しの間隔が 60 秒以内である', () => {
    const match = provider.match(/setInterval\([\s\S]*?,\s*([\d_]+)\s*\)/)
    expect(match, 'setInterval の間隔が読み取れない').toBeTruthy()

    const interval = Number(match![1]!.replace(/_/g, ''))
    expect(interval).toBeGreaterThan(0)
    // 長すぎると「日付が変わったのに前の日に入る」時間が延びる
    expect(interval, `${interval}ms は長すぎる`).toBeLessThanOrEqual(60_000)
  })

  it('取り直しに使うのは日本時間の日付である', () => {
    // `new Date()` を直に使うと UTC でずれる
    expect(provider).toContain('todayJst')
  })

  it('片付けを忘れていない（画面を閉じたら止める）', () => {
    // 止め忘れると、画面を切り替えるたびに時計が増えていく
    expect(provider).toMatch(/clearInterval/)
  })
})

/* ==========================================================================
   登山チャレンジの「今日」

   登頂のお祝いは「今日の登りで山頂を越えたか」で決まる。
   **「見た」印は保存していない**（日が変われば自然に消える設計）。

   ところが画面が自分で `todayJst()` を呼んでいると、
   その値は最初の一度きりで、日付が変わっても更新されない。
   **お祝いが翌日も出たままになる**（開き直すまで消えない）。

   プロバイダの「今日」を受け取っていれば、60 秒以内に消える。
   ========================================================================== */

describe('登山の「今日」もずれない', () => {
  const screens: [string, string][] = [
    ['登山の画面', 'ClimbScreen.tsx'],
    ['ホーム', 'HomeScreen.tsx'],
  ]

  for (const [label, file] of screens) {
    const source = readFileSync(join(process.cwd(), 'src', 'ui', 'screens', file), 'utf8')

    it(`${label} は「今日」を自分で数えない`, () => {
      expect(source, `${label} が todayJst() を呼んでいる`).not.toContain('todayJst')
    })

    it(`${label} は受け取った「今日」で登山を計算する`, () => {
      // buildClimbProgress(..., today) の形で渡していること
      expect(source, `${label} が登山の計算をしていない`).toContain('buildClimbProgress')
      expect(source, `${label} が「今日」を渡していない`).toMatch(
        /buildClimbProgress\([\s\S]{0,120}?today\)/,
      )
    })
  }

  it('プロバイダが「今日」を配っている（受け取れる形になっている）', () => {
    expect(provider, '「今日」を state で持っていない').toMatch(/const \[today, setToday\]/)
    expect(provider, '「今日」を配っていない').toContain('today,')
  })
})

describe('日付そのものの計算', () => {
  it('yyyy-MM-dd の形を返す', () => {
    expect(todayJst()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('日本時間で数えている（現地の日付と一致する）', () => {
    // 開発機は日本時間。UTC とは一致しないことがある（それが正しい）。
    const now = new Date()
    const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate(),
    ).padStart(2, '0')}`

    expect(todayJst()).toBe(localDate)
  })
})
