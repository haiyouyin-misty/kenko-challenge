/**
 * 文字の読みやすさ（コントラスト）の見張り。
 *
 * ── なぜ必要か ──────────────────────────────────
 * 利用者は 50代。薄い文字は本人には読みにくく、
 * しかも作っている側は気づきにくい。
 *
 * 実際に測ったところ、次の 3 か所が基準（4.5:1）に届いていなかった。
 *   - 主ボタン（白文字 on brand-500）      … 3.28
 *   - 選択中のチップ（白文字 on brand-500） … 3.28
 *   - カレンダーの前月・翌月の日付（ink-300）… 2.11
 *
 * 直したあと、また薄い色へ戻ってしまわないように、
 * ここで「使ってよい濃さ」を固定しておく。
 * ──────────────────────────────────────────────
 *
 * 色の値そのものを検算するので、ブラウザが無くても確かめられる。
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

function read(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8')
}

const css = read('../index.css')
const primitives = read('./components/primitives.tsx')
const calendar = read('./screens/CalendarScreen.tsx')

/* ==========================================================================
   コントラスト比の計算（WCAG の定義どおり）
   ========================================================================== */

function channel(value: number): number {
  const v = value / 255
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

function luminance(hex: string): number {
  const clean = hex.replace('#', '')
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export function contrastRatio(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

/** `--color-xxx: #rrggbb;` を CSS から読み出す */
function token(name: string): string {
  const match = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`))
  if (!match) throw new Error(`色が見つかりません: ${name}`)
  return match[1]
}

const WHITE = '#ffffff'
const CREAM = () => token('cream')

/** 普通の文字に必要な比 */
const NORMAL_TEXT = 4.5

/* ==========================================================================
   計算そのものの確認
   ========================================================================== */

describe('コントラスト比の計算', () => {
  it('白と黒はいちばん高い（21:1）', () => {
    expect(Math.round(contrastRatio('#ffffff', '#000000'))).toBe(21)
  })

  it('同じ色どうしは 1:1', () => {
    expect(contrastRatio('#4a9d7a', '#4a9d7a')).toBeCloseTo(1, 5)
  })
})

/* ==========================================================================
   実際に使っている配色
   ========================================================================== */

describe('ボタンの文字が読める濃さである', () => {
  it('主ボタン（白文字）の背景が基準を満たす', () => {
    // .btn-primary の背景として使っている色
    expect(contrastRatio(WHITE, token('brand-600'))).toBeGreaterThanOrEqual(NORMAL_TEXT)
  })

  it('主ボタンに brand-500 を使っていない（薄すぎる）', () => {
    // かつてここが 3.28 で基準に届いていなかった
    expect(contrastRatio(WHITE, token('brand-500'))).toBeLessThan(NORMAL_TEXT)
    const rule = css.match(/\.btn-primary\s*\{[^}]*\}/)?.[0] ?? ''
    expect(rule).toContain('bg-brand-600')
    expect(rule).not.toContain('bg-brand-500')
  })

  it('押したときの色も基準を満たす', () => {
    expect(contrastRatio(WHITE, token('brand-700'))).toBeGreaterThanOrEqual(NORMAL_TEXT)
  })
})

describe('選んだチップの文字が読める濃さである', () => {
  it('選択中の背景が基準を満たす', () => {
    expect(contrastRatio(WHITE, token('brand-600'))).toBeGreaterThanOrEqual(NORMAL_TEXT)
  })

  it('選択中に brand-500 を使っていない', () => {
    expect(primitives).toContain('bg-brand-600 text-white')
    expect(primitives).not.toContain('bg-brand-500 text-white')
  })

  it('選ばれていないチップも読める', () => {
    expect(contrastRatio(token('ink-700'), WHITE)).toBeGreaterThanOrEqual(NORMAL_TEXT)
  })
})

describe('カレンダーの日付が読める濃さである', () => {
  it('前月・翌月の日付に薄すぎる色を使わない', () => {
    // これらは押せるボタンなので、薄くしすぎてはいけない
    expect(contrastRatio(token('ink-300'), WHITE)).toBeLessThan(NORMAL_TEXT)
    expect(contrastRatio(token('ink-400'), WHITE)).toBeLessThan(NORMAL_TEXT)
    expect(calendar).not.toContain("'text-ink-300'")
    expect(calendar).not.toContain("'text-ink-400'")
  })

  it('いま使っている色は基準を満たす', () => {
    expect(contrastRatio(token('ink-500'), WHITE)).toBeGreaterThanOrEqual(NORMAL_TEXT)
  })
})

describe('本文の色が読める濃さである', () => {
  it('よく使う文字色が、白とクリームの両方で基準を満たす', () => {
    for (const name of ['ink-900', 'ink-700', 'ink-500']) {
      expect(contrastRatio(token(name), WHITE), name).toBeGreaterThanOrEqual(NORMAL_TEXT)
      expect(contrastRatio(token(name), CREAM()), name).toBeGreaterThanOrEqual(
        NORMAL_TEXT,
      )
    }
  })

  it('小さい文字に使う強調色が基準を満たす', () => {
    // 「あと90pt」「あと2日」などに使う色
    expect(contrastRatio(token('accent-700'), WHITE)).toBeGreaterThanOrEqual(NORMAL_TEXT)
    expect(contrastRatio(token('brand-700'), WHITE)).toBeGreaterThanOrEqual(NORMAL_TEXT)
  })

  it('accent-600 は小さい文字には薄い（大きい文字だけに使う）', () => {
    expect(contrastRatio(token('accent-600'), WHITE)).toBeLessThan(NORMAL_TEXT)
  })
})

describe('やさしい配色の上でも読める', () => {
  it('目標日カード（brand-50 の上の brand-800）', () => {
    expect(contrastRatio(token('brand-800'), token('brand-50'))).toBeGreaterThanOrEqual(
      NORMAL_TEXT,
    )
  })

  it('ごほうびカード（accent-50 の上の accent-700）', () => {
    expect(contrastRatio(token('accent-700'), token('accent-50'))).toBeGreaterThanOrEqual(
      NORMAL_TEXT,
    )
  })

  it('やすみの案内（calm-100 の上の calm-700）', () => {
    expect(contrastRatio(token('calm-700'), token('calm-100'))).toBeGreaterThanOrEqual(
      NORMAL_TEXT,
    )
  })
})

/* ==========================================================================
   山の絵（文字ではない図形）

   進み具合を伝える線と印は、**読めないと意味が無い**。
   文字ではないので必要な比は 3:1。
   ========================================================================== */

/** 文字以外の図形に必要な比 */
const GRAPHIC = 3

describe('山の絵の線が、岩の上で見える', () => {
  const view = read('./components/MountainView.tsx')

  /** 山の岩の色（濃淡 2 色 × 3 種類）を、絵の定義から読み出す */
  function rockColours(): string[] {
    const block = view.match(/const THEMES = \{[\s\S]*?\n\} as const/)?.[0] ?? ''
    expect(block, '山の色が見つからない').not.toBe('')
    const rocks = [...block.matchAll(/rock: \[([^\]]+)\]/g)]
    expect(rocks.length, '山が 3 種類ない').toBe(3)
    return rocks.flatMap(([, pair]) => [...pair.matchAll(/#[0-9a-fA-F]{6}/g)].map((m) => m[0]))
  }

  it('岩の色を 6 つ読み出せる', () => {
    expect(rockColours()).toHaveLength(6)
  })

  it('登った道のふちどり（白）が、どの山の岩の上でも見える', () => {
    /* 橙（#f0a04b）を岩に直接置くと、実測で最小 1.70 しかない。
       そこで白でふちどっている。見えているのは白の側。 */
    for (const rock of rockColours()) {
      expect(contrastRatio('#ffffff', rock), `白 × ${rock}`).toBeGreaterThanOrEqual(GRAPHIC)
    }
  })

  it('これからの道（白い点線）も、どの山の岩の上でも見える', () => {
    for (const rock of rockColours()) {
      expect(contrastRatio('#ffffff', rock), `白 × ${rock}`).toBeGreaterThanOrEqual(GRAPHIC)
    }
  })

  it('橙を岩に直接置いていない（ふちどり無しでは足りないため）', () => {
    // 白いふちどりの線が、橙の線より先に描かれていること。
    // 書き方の細かい違いで落ちないよう、道を引いている部分だけを見る。
    const routes = [...view.matchAll(/className="climb-route"[\s\S]*?\/>/g)].map((m) => m[0])
    expect(routes.length, '道を引いている部分が 2 つない').toBe(2)
    expect(routes[0], '先に引くのがふちどりでない').toContain('#ffffff')
    expect(routes[1], '後に引くのが道の本体でない').toContain('#f0a04b')
  })

  /* ── 山ごとに輪郭が違うこと（2026-09-10） ──────────
     それまで 3 つとも **まったく同じ輪郭**で、色と空だけが違っていた。
     色違いの同じ山に見え、いちばん最後の富士山も富士山らしくなかった。

     ここは色ではなく形の話だが、山の絵の定義を読む道具がそろっているので
     この場所に置く。 */

  /** 山の輪郭（3 種類 × 大小）を、絵の定義から読み出す */
  function shapes(key: 'body' | 'thumbBody'): string[] {
    const block = view.match(/const THEMES = \{[\s\S]*?\n\} as const/)?.[0] ?? ''
    expect(block, '山の定義が見つからない').not.toBe('')
    // 文字列を + でつないでいるので、行をまたいで拾う
    const found = [...block.matchAll(new RegExp(`\\n\\s{4}${key}:([\\s\\S]*?)',\\n`, 'g'))].map(
      ([, body]) => body.replace(/['\s+]/g, ''),
    )
    expect(found.length, `${key} が 3 つない`).toBe(3)
    return found
  }

  it('3 つの山は、それぞれ違う輪郭を持っている', () => {
    for (const key of ['body', 'thumbBody'] as const) {
      const [a, b, c] = shapes(key)
      expect(a, `${key}: 1 と 2 が同じ形`).not.toBe(b)
      expect(b, `${key}: 2 と 3 が同じ形`).not.toBe(c)
      expect(a, `${key}: 1 と 3 が同じ形`).not.toBe(c)
    }
  })

  it('どの山も、山頂を道の終わりに合わせている', () => {
    /* 道の終わりは (150, 44)。山頂を (150, 26) 付近に置かないと、
       道が山からはみ出して空に浮く。
       実ブラウザでは道の 41 点すべてが山の内側にあることを確認済み。 */
    // 読み出すときに空白を落としているので「150 26」は「15026」になる
    for (const shape of shapes('body')) {
      expect(shape, `山頂が (150,26) にない: ${shape.slice(0, 40)}…`).toMatch(/[,A-Z]15026[A-Z]/)
    }
  })

  /** 空の色（濃淡 2 色 × 3 種類）を、絵の定義から読み出す */
  function skyColours(): string[] {
    const block = view.match(/const THEMES = \{[\s\S]*?\n\} as const/)?.[0] ?? ''
    const skies = [...block.matchAll(/sky: \[([^\]]+)\]/g)]
    expect(skies.length, '空が 3 種類ない').toBe(3)
    return skies.flatMap(([, pair]) => [...pair.matchAll(/#[0-9a-fA-F]{6}/g)].map((m) => m[0]))
  }

  it('山頂の旗が、空の上でも形が分かる', () => {
    /* 旗は「登りきった」ことを伝える大事な印。
       布の橙（#f0a04b）と空の差は実測で最小 1.70 しかないので、
       濃い色（#6b6459）で縁取って形を出している。 */
    /* 2026-09-14 に道は山ごとの形になり、旗は道の終わり（`route.end`）に立つ。
       座標は変数になったので、「旗の布の三角形に濃い縁取りがあること」を見る。 */
    const flag = view.match(/className="climb-flag-anim"[\s\S]*?<\/g>/)?.[0] ?? ''
    expect(flag, '旗が見つからない').not.toBe('')
    expect(flag, '旗の布（三角形）が無い').toMatch(/d=\{`M \$\{route\.end\.x \+ 1\}[\s\S]*?Z`\}/)
    expect(flag, '旗に縁取りが無い').toMatch(/Z`\}[\s\S]{0,80}stroke="#6b6459"/)

    for (const sky of skyColours()) {
      expect(contrastRatio('#6b6459', sky), `縁取り × ${sky}`).toBeGreaterThanOrEqual(
        GRAPHIC,
      )
    }
  })

  it('旗の布だけでは足りないことを、数字で残しておく', () => {
    // ここが 3 を超えたなら、縁取りは不要になる（そのときに見直す）
    for (const sky of skyColours()) {
      expect(contrastRatio('#f0a04b', sky), `布 × ${sky}`).toBeLessThan(GRAPHIC)
    }
  })

  /** 山の中に描く色（陰・尾根すじ・森の帯）を、絵の定義から読み出す */
  function surfaceColours(): { name: string; color: string }[] {
    const block = view.match(/const THEMES = \{[\s\S]*?\n\} as const/)?.[0] ?? ''
    const found: { name: string; color: string }[] = []
    for (const key of ['shade', 'ridge', 'forest']) {
      for (const match of block.matchAll(new RegExp(`${key}: '(#[0-9a-fA-F]{6})'`, 'g'))) {
        found.push({ name: `${key} ${match[1]}`, color: match[1]! })
      }
    }
    return found
  }

  it('山の中に描く色を読み出せる（空振りしていない）', () => {
    // 陰 3 つ・尾根 3 つ・森 1 つ
    expect(surfaceColours().length).toBeGreaterThanOrEqual(7)
  })

  it('山の中に足した色の上でも、白い道が見える', () => {
    /* ⚠️ 2026-09-10 に山を層で描くようにしたとき、
       森の尾根すじ（#7fa070）が白に対して **2.93** しかなく、
       図形の基準 3:1 を下回っていた。道はこの線の上を通る。
       明るい色を足すときは、必ずここで確かめること。 */
    for (const { name, color } of surfaceColours()) {
      expect(contrastRatio('#ffffff', color), `白い道 × ${name}`).toBeGreaterThanOrEqual(
        GRAPHIC,
      )
    }
  })

  it('いまいる場所の印は、白い丸で岩から浮かせている', () => {
    // 橙のふちだけだと岩に対して最小 1.02。中を白で塗ることで見える
    for (const rock of rockColours()) {
      expect(contrastRatio('#ffffff', rock), `印の白 × ${rock}`).toBeGreaterThanOrEqual(
        GRAPHIC,
      )
    }
    // 印のふちと中の差も確保しておく（丸の形が分かるように）
    expect(contrastRatio('#c8621f', '#ffffff')).toBeGreaterThanOrEqual(GRAPHIC)
  })
})

/* ==========================================================================
   バッジの段階（銅・銀・金）
   ========================================================================== */

describe('バッジの段階の文字が読める濃さである', () => {
  it('段階のラベル（白文字の帯）が基準を満たす', () => {
    // かつて銅だけ bronze-500 を使っていて 4.08 で基準に届かなかった
    for (const name of ['bronze-700', 'silver-700', 'gold-700']) {
      expect(contrastRatio(WHITE, token(name)), name).toBeGreaterThanOrEqual(
        NORMAL_TEXT,
      )
    }
  })

  it('ラベルの帯に -500 を使っていない（薄すぎる）', () => {
    expect(contrastRatio(WHITE, token('bronze-500'))).toBeLessThan(NORMAL_TEXT)
    const tier = read('./badgeTier.ts')
    expect(tier).not.toContain('bg-bronze-500 text-white')
    expect(tier).not.toContain('bg-silver-500 text-white')
    expect(tier).not.toContain('bg-gold-500 text-white')
  })

  it('段階ごとの背景の上でも本文が読める', () => {
    // カードの背景（-50）の上に置く濃い文字（-700）
    const pairs: [string, string][] = [
      ['bronze-700', 'bronze-50'],
      ['silver-700', 'silver-50'],
      ['gold-700', 'gold-50'],
    ]
    for (const [fg, bg] of pairs) {
      expect(contrastRatio(token(fg), token(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(
        NORMAL_TEXT,
      )
    }
  })

  it('段階の背景の上でも、本文の ink-900 / ink-700 が読める', () => {
    for (const bg of ['bronze-50', 'silver-50', 'gold-50']) {
      for (const fg of ['ink-900', 'ink-700']) {
        expect(contrastRatio(token(fg), token(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(
          NORMAL_TEXT,
        )
      }
    }
  })
})

/* ==========================================================================
   キーボードで操作したときの「いまここ」の印
   ========================================================================== */

/**
 * 母は Windows パソコンで使う。マウスが使いにくいときは Tab キーで移動する。
 * そのとき **いまどこにいるか** が見えないと操作できない。
 *
 * WCAG は文字以外の見分け（焦点の輪郭など）に **3:1 以上** を求めている。
 *
 * ⚠️ 実機で確かめるときの注意:
 * `element.focus()` をプログラムから呼んでも Chromium は `:focus-visible` に
 * **一致させない**。輪郭が出ないように見えて誤診する。
 * 確認は **実際に Tab キーを押して** 行うこと。
 * （2026-08-19 に一度この罠を踏んだ。`docs/VERIFICATION_TRAPS.md` 参照）
 */
const NON_TEXT = 3

describe('キーボードの焦点がはっきり見える', () => {
  it('焦点の輪郭が CSS に定義されている', () => {
    const rule = css.match(/:focus-visible\s*\{[^}]*\}/)?.[0] ?? ''
    expect(rule, ':focus-visible の定義が無い').not.toBe('')
    expect(rule).toContain('outline-brand-600')
    // 細すぎる輪郭は見えない
    expect(rule).toContain('outline-2')
    // 要素にぴったり付くと背景に紛れる
    expect(rule).toContain('outline-offset-2')
  })

  it('輪郭の色が、白とクリームの上で基準を満たす', () => {
    expect(contrastRatio(token('brand-600'), WHITE)).toBeGreaterThanOrEqual(NON_TEXT)
    expect(contrastRatio(token('brand-600'), CREAM())).toBeGreaterThanOrEqual(NON_TEXT)
  })

  it('輪郭の色が、段階ごとの背景の上でも見える', () => {
    // 獲得済みバッジは押せる。銅・銀・金それぞれの背景の上で確かめる。
    for (const bg of ['bronze-50', 'silver-50', 'gold-50']) {
      expect(contrastRatio(token('brand-600'), token(bg)), bg).toBeGreaterThanOrEqual(
        NON_TEXT,
      )
    }
  })

  it('輪郭を消してよいのは、押せないところ（本文の入れもの）だけ', () => {
    /* `outline: none` を足すと、キーボードで使えなくなる。
       だから原則として書かない。

       ── ただ 1 つの例外（2026-09-10）──────────────
       `<main>` は画面を切り替えたときに焦点を受け取る
       （`src/app/App.tsx` の `FocusOnNavigate`。読み上げソフトに
       「画面が変わった」ことを伝えるため）。
       `tabIndex={-1}` なので **Tab の順番には入らない**＝押せるところではない。
       ここに輪郭を出すと、**本文ぜんたいが枠で囲まれる**だけで、
       「いまどこにいるか」の役には立たない。

       実ブラウザで確認済み: 切り替えた直後は `<main>` に輪郭が出ず、
       その次の Tab でリンクに 2px の輪郭が出る。

       ⚠️ 例外を増やすときは、**本当に押せないところか**を確かめること。
       押せるところの輪郭を消すのは、この検査が守りたかったことそのもの。 */
    const 消している = [...css.matchAll(/([^\n{}]+)\{[^}]*outline:\s*(none|0)[^-]/g)].map(
      ([, selector]) => selector.trim(),
    )
    expect(消している, `輪郭を消している: ${消している.join(' / ')}`).toEqual([
      'main:focus-visible',
    ])
  })

  it('作業時間の入力欄が、輪郭を打ち消していない', () => {
    /* `:focus-visible` は要素を選ばない全体の指定なので、
       打ち消していなければ選択欄にもそのまま効く。
       （実際に Tab を押しての確認は `<a>` と `<input>` で済ませてある。
         `docs/VERIFICATION_TRAPS.md` 罠 7 のとおり、
         `focus()` では確かめられない点に注意） */
    const card = read('./components/WorkTimeCard.tsx')
    expect(card).not.toContain('outline-none')
    expect(card).not.toContain('focus:outline-none')
    expect(card).not.toContain('outline: none')
  })

  it('作業時間の入力欄が、押しやすい大きさである', () => {
    // `tap-target` は 44px 以上を保証するための共通指定
    const card = read('./components/WorkTimeCard.tsx')
    const selectCount = (card.match(/<select/g) ?? []).length
    const tapTargetCount = (card.match(/tap-target/g) ?? []).length
    expect(selectCount, '選択欄が 2 つ（時間・分）ある').toBe(2)
    expect(tapTargetCount, '選択欄すべてに tap-target が付いている').toBe(selectCount)
  })
})
