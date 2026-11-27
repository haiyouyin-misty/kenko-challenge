/**
 * Android のスクロールが重い問題に対する、コード側の見張り。
 *
 * ── このテストの立場 ────────────────────────────
 * これは **コードが意図した形になっていること** を確かめるだけのテスト。
 * 母親の Android 実機で体感が良くなったことは、これでは確かめられない。
 * 実機での確認は docs/ANDROID_PERF_INVESTIGATION.md の手順で別途行う。
 *
 * それでも書く理由は、いちど直した形が、あとから何気ない編集で
 * 元に戻ってしまうのを防ぐため。
 * ──────────────────────────────────────────────
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

function read(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8')
}

/** 説明文（コメント）の中の語に反応しないよう、取り除いてから調べる */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1')
}

const css = read('../index.css')
const bottomNav = read('./components/BottomNav.tsx')
const saveToast = read('./components/SaveToast.tsx')
const primitives = read('./components/primitives.tsx')
const indexHtml = read('../../index.html')

const cssWithoutComments = stripComments(css)

/**
 * `src/` のソース（テストを除く）をすべて集める。
 * 「CSS を通らない動きを作っていない」ことを調べるために使う。
 */
function collectSources(): { path: string; code: string }[] {
  // プロジェクトの根から数える（`import.meta.url` は環境によって解決できない）
  const root = join(process.cwd(), 'src')
  const found: { path: string; code: string }[] = []

  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) {
        walk(full)
        continue
      }
      if (!/\.tsx?$/.test(entry)) continue
      if (/\.test\.tsx?$/.test(entry)) continue
      found.push({
        path: full.slice(root.length).replace(/\\/g, '/'),
        code: stripComments(readFileSync(full, 'utf8')),
      })
    }
  }
  walk(root)
  return found
}

/**
 * `セレクタ { ... }` の中身を取り出す。
 *
 * - 同じセレクタが複数あることがあるため、**すべて**つなげて返す
 * - `html, body { ... }` のような **まとめ書きも拾う**
 *   （拾えないと「指定が無い」と誤判定してしまう）
 */
function ruleBody(selector: string): string {
  // `@layer components { .card { ... } }` のような入れ子は、
  // 外側の囲みを外してから中の規則を探す（囲みごと飲み込んでしまわないため）
  const flattened = cssWithoutComments.replace(/@(layer|media|supports)[^{]*\{/g, '')

  const bodies: string[] = []
  for (const match of flattened.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selectors = match[1]
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
    if (selectors.includes(selector)) bodies.push(match[2])
  }
  return bodies.join('\n')
}

/* ==========================================================================
   スクロールする箱を増やさない（いちばん効く可能性がある対策）
   ========================================================================== */

describe('ページ全体のスクロール構造', () => {
  /**
   * ⚠️ 2026-08-18 に本番で起きた事故を繰り返さないための見張り。
   *
   * 根っこ（html）へ `overflow-x: clip` を指定したところ、
   * iPhone では縦スクロールできるのに、Android と Windows では
   * **縦スクロールが一切できなくなった**（操作不能）。
   *
   * 速さのための工夫より、確実に操作できることを優先する。
   */
  it('根っこの要素に overflow: clip を使わない', () => {
    const html = ruleBody('html')
    expect(html).not.toMatch(/overflow[^:]*:\s*clip/)

    const body = ruleBody('body')
    expect(body).not.toMatch(/overflow[^:]*:\s*clip/)
  })

  /**
   * ⚠️ 2026-08-18 に Windows で起きた「マウスホイールが効かない」事故の再発防止。
   *
   * `body` に overflow を付けると、もう一方の軸が `visible` でいられなくなり、
   * **body が「スクロールの箱」になる**。body の高さは中身と同じなので
   * 動かせる余地はゼロ。そこへ `overscroll-behavior` で
   * 「スクロールを親へ渡さない」と指定すると、
   * マウスホイールは body で受け止められたまま捨てられる。
   *
   * このテストは **CSS にその組み合わせを書かせない** ためのもの。
   * `scrollTop` を書き換えて確かめるテストは、
   * ユーザーがホイールで操作できる証明にはならないので作らない。
   */
  it('body に overflow を書かない（body をスクロールの箱にしない）', () => {
    expect(ruleBody('body')).not.toMatch(/overflow-[xy]?\s*:/)
  })

  it('body に overscroll-behavior を書かない（スクロールの受け渡しを妨げない）', () => {
    expect(ruleBody('body')).not.toMatch(/overscroll-behavior/)
  })

  it('横あふれ止めは html 側だけに置く', () => {
    expect(ruleBody('html')).toMatch(/overflow-x:\s*hidden/)
  })

  it('CSS 全体を通しても、根っこに clip を持ち込まない', () => {
    // `html, body { ... }` のようにまとめて書かれた場合も拾う
    const rootRules = cssWithoutComments.match(/(^|\n)\s*(html|body)[^{]*\{[^}]*\}/gm) ?? []
    for (const rule of rootRules) {
      expect(rule).not.toMatch(/overflow[^:]*:\s*clip/)
    }
  })

  it('横スクロール防止そのものを落としていない', () => {
    expect(ruleBody('html')).toMatch(/max-width:\s*100%/)
    expect(ruleBody('body')).toMatch(/max-width:\s*100%/)
  })

  it('縦スクロールを塞ぐ指定を置かない', () => {
    // overflow-y: hidden や overflow: hidden を根っこに置くと、
    // ページ全体がスクロールできなくなる。
    const rootRules = cssWithoutComments.match(/(^|\n)\s*(html|body)[^{]*\{[^}]*\}/gm) ?? []
    for (const rule of rootRules) {
      expect(rule).not.toMatch(/overflow-y:\s*hidden/)
      expect(rule).not.toMatch(/overflow:\s*hidden/)
    }
  })
})

/* ==========================================================================
   毎フレームの描き直しを増やさない
   ========================================================================== */

describe('描画を重くする指定を持ち込まない', () => {
  const sources = [css, bottomNav, saveToast].map(stripComments)

  it('backdrop-filter を使わない', () => {
    for (const source of sources) {
      expect(source).not.toMatch(/backdrop-filter/)
      // Tailwind のクラス名でも入れない
      expect(source).not.toMatch(/backdrop-blur/)
    }
  })

  it('画面下ナビの背景を半透明にしない', () => {
    // 半透明にすると、背後の内容をスクロール中ずっと合成し直すことになる
    const nav = stripComments(bottomNav)
    expect(nav).toMatch(/bg-white/)
    expect(nav).not.toMatch(/bg-white\/\d/)
  })

  it('カードに影を 2 枚重ねない', () => {
    const card = ruleBody('.card')
    expect(card).toMatch(/border/)
    // ring-* は box-shadow として描かれるため、shadow と併用しない
    expect(card).not.toMatch(/ring-/)
  })

  it('will-change や translateZ をばらまかない', () => {
    // 効かないまま層だけ増やすと、かえって遅くなることがある
    for (const source of sources) {
      expect(source).not.toMatch(/will-change/)
      expect(source).not.toMatch(/translateZ/)
    }
  })
})

/* ==========================================================================
   スクロール中に JavaScript を動かさない
   ========================================================================== */

describe('スクロール中に走る処理を持たない', () => {
  const uiSources = [bottomNav, saveToast, primitives].map(stripComments)

  it('scroll / touchmove / wheel を購読しない', () => {
    for (const source of uiSources) {
      expect(source).not.toMatch(/addEventListener\(\s*['"](scroll|touchmove|wheel)/)
      expect(source).not.toMatch(/onScroll|onWheel|onTouchMove/)
    }
  })

  it('requestAnimationFrame のループを持たない', () => {
    for (const source of uiSources) {
      expect(source).not.toMatch(/requestAnimationFrame/)
    }
  })
})

/* ==========================================================================
   表示領域の設定
   ========================================================================== */

describe('表示領域の指定', () => {
  it('端末の幅で表示する（勝手に縮小させない）', () => {
    expect(indexHtml).toMatch(/width=device-width/)
    expect(indexHtml).toMatch(/initial-scale=1/)
  })

  it('ノッチのある端末でも画面いっぱいに使える', () => {
    expect(indexHtml).toMatch(/viewport-fit=cover/)
  })

  it('拡大を禁止していない（文字を大きくできる余地を残す）', () => {
    expect(indexHtml).not.toMatch(/user-scalable\s*=\s*no/)
    expect(indexHtml).not.toMatch(/maximum-scale\s*=\s*1/)
  })
})

/* ==========================================================================
   動きを減らす設定を尊重する
   ========================================================================== */

describe('押せるところの大きさ（CLAUDE.md §8）', () => {
  /* 実測（2026-08-19 / 360px 幅）:
     6 画面の押せる要素 141 個すべてが 44px 以上だった。
     ここでは、その土台になっている指定が消えないよう見張る。 */

  it('押せるところの最低の高さが 44px 以上ある', () => {
    const rule = css.match(/@utility tap-target \{[^}]*\}/)?.[0]
    expect(rule, 'tap-target の指定が見つからない').toBeTruthy()

    const minHeight = rule!.match(/min-height:\s*([\d.]+)rem/)?.[1]
    expect(minHeight, 'min-height が読み取れない').toBeTruthy()
    // 1rem = 16px。3rem = 48px。
    expect(Number(minHeight) * 16).toBeGreaterThanOrEqual(44)
  })

  it('ボタンはその指定を必ず通る', () => {
    const rule = css.match(/\.btn \{[\s\S]*?\}/)?.[0]
    expect(rule).toBeTruthy()
    expect(rule, '.btn が tap-target を使っていない').toContain('tap-target')
  })

  it('時間の選択肢も十分な高さがある', () => {
    // ChoiceChip は .btn を使わないので、別に指定している
    expect(primitives, 'ChoiceChip の高さ指定が見当たらない').toMatch(/min-h-1[4-9]/)
  })
})

describe('動きを減らす設定', () => {
  it('prefers-reduced-motion に対応している', () => {
    expect(css).toMatch(/prefers-reduced-motion/)
  })

  it('その場合はスクロールの補間も切る', () => {
    expect(css).toMatch(/scroll-behavior:\s*auto\s*!important/)
  })

  it('待ち時間（delay）も 0 に戻す', () => {
    // duration だけ潰すと、`animation-delay` と `fill-mode: both` を
    // 併用している箇所で「遅延のあいだ opacity: 0 のまま」が残る。
    // 動きを減らしたい人にこそ、消えてからパッと出る演出が見えてしまう。
    const block = css.match(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n {2}\}/)?.[0]
    expect(block).toBeTruthy()
    expect(block).toMatch(/animation-delay:[^;]*!important/)
    expect(block).toMatch(/transition-delay:[^;]*!important/)
  })

  it('遅延つきのアニメーションは fill-mode を伴っている（途中で見切れないこと）', () => {
    // `animation: … 80ms;` のように遅延を書いたら、`both` などで
    // 開始前の見た目を固定しておく。そうしないと一瞬だけ完成形が見える。
    const delayed = [...css.matchAll(/@utility ([\w-]+) \{\s*animation:([^;]+);/g)].filter(
      ([, , value]) => /\d+m?s\s+\d+m?s/.test(value) || /\)\s+\d+ms/.test(value),
    )
    for (const [, name, value] of delayed) {
      expect(value, `${name} は遅延を持つので fill-mode が必要`).toMatch(
        /\b(both|backwards)\b/,
      )
    }
  })

  /* ── CSS で止められない動きを作らない（2026-09-10） ──────────
     「動きを減らす」は CSS の `@media (prefers-reduced-motion: reduce)` で
     `*` に `!important` をかけて止めている。
     つまり **CSS を通らない動きは止まらない**。

     配信されている CSS を実ブラウザで調べたところ、
     止める指定は `*, ::before, ::after` に効いており、
     `!important` はこの塊の中にしか無かった（＝上書きされない）。
     動くものも全部 CSS 由来だった。

     この状態を保つための見張り。次のどれかが入ると、
     設定を尊重したつもりで **実際には動き続ける**:
       - SVG の `<animate>`（SMIL。CSS の指定が効かない）
       - `requestAnimationFrame` や `Element.animate()` による動き
       - 止める塊の **外** に書いた `!important`（打ち消されてしまう） */
  const sources = collectSources()

  /* ⚠️ ソースを `expect(code).not.toMatch(...)` で調べると、
     落ちたときに **ファイル全文** が出て読めなくなる（罠 5）。
     真偽だけを比べて、どのファイルかはメッセージで伝える。 */
  const 見つけたファイル = (pattern: RegExp): string[] =>
    sources.filter(({ code }) => pattern.test(code)).map(({ path }) => path)

  it('CSS を通らない動き（SMIL）を作っていない', () => {
    expect(sources.length, '走査対象が無い（空振りしている）').toBeGreaterThan(30)

    const smil = 見つけたファイル(/<animate(Transform|Motion)?[\s/>]/)
    expect(smil, `SMIL で動かしている: ${smil.join(', ')}`).toEqual([])
  })

  it('JavaScript で動かしていない', () => {
    const raf = 見つけたファイル(/requestAnimationFrame/)
    expect(raf, `requestAnimationFrame で動かしている: ${raf.join(', ')}`).toEqual([])

    const webAnim = 見つけたファイル(/\.animate\(\s*\[/)
    expect(webAnim, `Element.animate で動かしている: ${webAnim.join(', ')}`).toEqual([])
  })

  it('!important は「動きを減らす」の中にしか無い', () => {
    const block =
      css.match(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n {2}\}/)?.[0] ?? ''
    expect(block, '止める塊が見つからない').not.toBe('')

    const 全部 = (css.match(/!important/g) ?? []).length
    const 塊の中 = (block.match(/!important/g) ?? []).length
    expect(塊の中, '止める塊に !important が無い').toBeGreaterThan(0)
    expect(
      全部,
      `!important が塊の外に ${全部 - 塊の中} 個ある（止める指定を打ち消す）`,
    ).toBe(塊の中)
  })
})

/* ==========================================================================
   登山チャレンジの動き
   ========================================================================== */

/**
 * 登山の印は位置が変わるとすべって動く。
 * 動きを減らす設定の人には、動かないようにする。
 *
 * ⚠️ ここは **構造で確かめている**。
 * `prefers-reduced-motion` は JavaScript から強制できないため、
 * ブラウザで実際に動かして確かめることができない。
 * 代わりに「全体の指定が `!important` で transition を潰していること」と
 * 「登山の印がその指定の対象になる書き方であること」を固定する。
 */
describe('登山チャレンジの動き', () => {
  it('印は transform と道沿いの距離だけで動かす（位置の計算を毎フレームしない）', () => {
    const rule = css.match(/\.climb-marker\s*\{[^}]*\}/)?.[0] ?? ''
    expect(rule, '.climb-marker の指定が無い').not.toBe('')
    expect(rule).toContain('transition: transform')
    // 道に沿って動くほうも、すべって動くようにしておく
    expect(rule, '道沿いの動きがぱっと飛ぶ').toContain('offset-distance')
    // top / left / width などを動かすと、そのたびに配置し直しになる
    expect(rule).not.toMatch(/transition:[^;]*\b(top|left|width|height)\b/)
  })

  /**
   * ⚠️ 実ブラウザで見つけた落とし穴（2026-09-10）。
   *
   * `.climb-route` に `transition: stroke-dashoffset` を書くと、
   * この環境では **値そのものが更新されなくなる**。
   * すべって伸びないどころか、進んでも道が古いまま残る。
   *
   *   transition あり … 塗る長さを 71.8 → 20 にしても道は伸びない
   *   transition なし … すぐ反映される
   *
   * 絵が数字と食い違うのがいちばん避けたいことなので、
   * ここには動きを付けない。
   */
  it('道の線に transition を書かない（書くと道が描き変わらなくなる）', () => {
    const rule = css.match(/\.climb-route\s*\{[^}]*\}/)?.[0] ?? ''
    expect(rule, '.climb-route の指定が無い').not.toBe('')
    expect(rule, '道に transition を書くと、進んでも道が更新されない').not.toContain(
      'transition',
    )
  })

  it('動きを減らす設定で、印の動きが止まる', () => {
    const reduced = css.match(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\n {2}\}/)?.[0] ?? ''
    expect(reduced, '動きを減らす指定が無い').not.toBe('')
    // 全要素に効く指定で、transition を潰していること
    expect(reduced).toContain('transition-duration: 0.01ms !important')
    expect(reduced).toContain('*')
  })

  it('登山の演出に、重い指定を使っていない', () => {
    const climbRules = css.match(/\/\* =+\n {3}登山チャレンジ[\s\S]*?(?=\/\* =|$)/)?.[0] ?? ''
    expect(climbRules, '登山の指定が見つからない').not.toBe('')
    for (const heavy of ['filter:', 'backdrop-filter', 'box-shadow 0', 'blur(']) {
      expect(climbRules, `${heavy} は重い`).not.toContain(heavy)
    }
  })

  it('山の絵が、文字を大きくしても幅からはみ出さない', () => {
    /* 母は読みやすくするために、ブラウザの文字サイズを上げることがある。
       固定の幅（`w-[500px]` など）で描くと、そこだけ広がってはみ出す。

       ⚠️ ここは **書き方** を固定している。
       実際に 150% にした見た目は、ブラウザで測って確かめた
       （SVG 506×401 → 760×602。はみ出し 0・横スクロールなし）。 */
    const view = readFileSync('src/ui/components/MountainView.tsx', 'utf8')
    expect(view, '幅いっぱいに追従していない').toContain('w-full')
    expect(view, '高さを自動にしていない').toContain('h-auto')
    expect(view, '拡大縮小できる形で描いていない').toContain('viewBox')
    // 固定幅・固定高さを持たせない
    expect(view).not.toMatch(/className="[^"]*\bw-\[\d/)
    expect(view).not.toMatch(/className="[^"]*\bh-\[\d/)
  })

  /**
   * ⚠️ 実ブラウザで見つけた不具合（2026-09-10）。
   *
   * 1366×768 のノートパソコンでも、ブラウザのバーで
   * 実際に使えるのは 600px ほどしかない。
   * そこで山の絵の高さを決めずに置くと、
   *
   *   実測: 山の絵は 234〜706 に描かれ、
   *         **現在地の印の中心が Y=614** で折り返しの外にあった。
   *
   * いちばん大事な「いまどこにいるか」が、開いた瞬間に見えない。
   * 画面の高さに合わせて縮める指定を必ず入れる。
   *
   * ⚠️ `h-screen` のように **高さを固定** してはいけない
   * （§14 のスクロール事故につながる）。上限だけを決める。
   */
  it('山の絵は、縦に狭い画面で高さを抑える', () => {
    const detail = readFileSync('src/ui/screens/MountainDetailScreen.tsx', 'utf8')
    expect(detail, '高さの上限を決めていない').toMatch(/max-h-\[\d+vh\]/)
    expect(detail, '高さを固定している（スクロール事故のもと）').not.toMatch(/\bh-screen\b/)
  })

  it('山の絵に、外から読む画像を使っていない', () => {
    // jsdom では import.meta.url が file URL にならない（罠 7 と同じ）。
    // vitest はプロジェクトの根で動くので、そこからの相対で読む。
    const view = readFileSync('src/ui/components/MountainView.tsx', 'utf8')
    // 外部の画像を読みに行くと、電波が無いときに描けなくなる
    expect(view).not.toContain('<img')
    expect(view).not.toContain('url(http')
    expect(view).not.toContain('https://')
    expect(view).not.toContain('background-image')
  })

  /**
   * いまいる場所の印は、**道の上に乗っていないと意味がない**。
   * 線から浮いていると「どこまで来たか」が読めなくなる。
   *
   * ⚠️ ここは **書き方** を固定している。
   * jsdom には道の形を測る機能（`getPointAtLength`）も
   * 「道に沿わせる指定」も無いので、ここでは実測できない。
   *
   * 実測はブラウザで行った（雲取山・240×190 の中でのずれ）:
   *
   *   道に沿わせる指定 … 0% 0.00 ／ 25% 0.01 ／ 50% 0.04 ／
   *                      75% 0.09（最大）／ 100% 0.00
   *   控えの近似       … 0% 0    ／ 50% 2.1  ／ 80% 3.5（最大）／ 100% 0
   *
   * 近似のほうもマーカーの半径 9 に収まるので、控えとしては足りる。
   */
  it('いまいる場所の印を、道そのものに沿わせている', () => {
    const view = readFileSync('src/ui/components/MountainView.tsx', 'utf8')
    // 道の形をそのまま使う（別に書いた近似を主にしない）
    expect(view, '道に沿わせていない').toContain('offsetPath')
    /* 2026-09-14 に道は山ごとの形（`route.d`）になった。
       線を引く `d` と同じものを使っていること。 */
    expect(view, '道の形を別に書き写している').toMatch(/offsetPath: `path\('\$\{route\.d\}'\)`/)
    expect(view, '線と同じ道を引いていない').toContain('d={route.d}')
    expect(view, '進み具合を道沿いの距離にしていない').toContain('offsetDistance')
  })

  it('道に沿わせられないブラウザ向けの控えが残っている', () => {
    const view = readFileSync('src/ui/components/MountainView.tsx', 'utf8')
    // 使えるかどうかを確かめてから使う（使えないと原点に落ちてしまう）
    expect(view, '使えるか確かめていない').toContain("CSS.supports('offset-path'")
    expect(view, '控えが無い').toContain('pointOnRoute')
    expect(view, '控えのときに位置を置いていない').toMatch(/transform: `translate\(/)
  })

  /**
   * このプロジェクトは、根っこの overflow をいじって
   * **2 回** 縦スクロールを壊している（§14 の警告）。
   * 登山の画面が新しい「スクロールする箱」を持ち込まないよう見張る。
   *
   * ⚠️ 実ブラウザで実測した（360×740・2026-09-09）:
   * ホイールで 0 → 579（下端）→ 0 まで動く。横スクロールなし。
   * html は overflow-x:hidden / overflow-y:auto、body は無指定のまま。
   * ただし **実機での確認ではない**。
   */
  it('登山の画面が、スクロールする箱を増やしていない', () => {
    const files: [string, string][] = [
      ['登山の画面', readFileSync('src/ui/screens/ClimbScreen.tsx', 'utf8')],
      ['山の絵', readFileSync('src/ui/components/MountainView.tsx', 'utf8')],
    ]
    for (const [name, source] of files) {
      expect(source, `${name} が縦スクロールの箱を作っている`).not.toMatch(
        /overflow-y-(auto|scroll)/,
      )
      expect(source, `${name} が画面の高さに貼り付けている`).not.toMatch(/\bh-screen\b/)
      expect(source, `${name} が overscroll を触っている`).not.toMatch(/overscroll/)
      expect(source, `${name} が縦スクロールを塞いでいる`).not.toMatch(/overflow-hidden/)
    }
  })

  /**
   * ⚠️ 実ブラウザで見つけた落とし穴（2026-09-10）。
   *
   * 塗る長さを `strokeDashoffset={...}` と書くと、SVG の **表示属性**になる。
   * `.climb-route` には `transition: stroke-dashoffset` が効いているため、
   * **属性を変えても描画がまったく更新されない**。
   *   属性を 71.8 → 20 に変えても道は伸びず、
   *   `transition: none` にした瞬間に反映された。
   *
   * つまり「道が伸びる」どころか、進んでも道が変わらない状態になりうる。
   * style で渡すと本物の CSS の値になり、ちゃんと伸びる。
   */
  it('塗る長さは style で渡す（属性だと道が伸びない）', () => {
    const view = readFileSync('src/ui/components/MountainView.tsx', 'utf8')
    expect(view, 'style で渡していない').toMatch(/strokeDashoffset:\s/)
    expect(view, '属性で渡している（描画が更新されない）').not.toMatch(
      /strokeDashoffset=\{/,
    )
  })

  it('道は横帯の切り抜きで塗らない（絵が数字より進んで見える）', () => {
    /* 横帯で切り抜くと、道の高さ（44〜172）と帯の高さ（0〜190）が
       合わないため、進み具合より先まで塗られてしまう。
       実測で 28.2% のときに 41.6% まで塗られていた。 */
    const view = readFileSync('src/ui/components/MountainView.tsx', 'utf8')
    expect(view, '切り抜きが残っている').not.toContain('clipPath')
    expect(view, '長さで塗っていない').toContain('strokeDashoffset')
    expect(view, '道の長さを数え直していない').toContain('pathLength')
  })

  it('印は原点に描く（どちらの置き方でも中心が道に乗るように）', () => {
    const view = readFileSync('src/ui/components/MountainView.tsx', 'utf8')
    // 2026-09-14 から印はアバターになり、`climb-marker climb-avatar` の 2 つの名前を持つ
    const marker = view.match(/<g className="climb-marker[^"]*"[\s\S]*?<\/g>/)?.[0] ?? ''
    expect(marker, '印が見つからない').not.toBe('')
    // cx / cy がずれていると、道からその分だけ離れて描かれる
    for (const circle of marker.match(/<circle[^/]*\/>/g) ?? []) {
      expect(circle, '印の丸が原点にない').toContain('cx="0"')
      expect(circle, '印の丸が原点にない').toContain('cy="0"')
    }
  })
})
