/**
 * 画面の目印（ランドマーク）の見張り。
 *
 * ── なぜ必要か ──────────────────────────────────
 * 読み上げ機能は `<nav>` `<main>` といった目印を使って、
 * 「メニューを読み飛ばして本文へ」という移動をする。
 *
 * このアプリには `<nav>` はあったが **`<main>` が無かった**。
 * そのため本文の始まりが機械には分からない状態だった。
 *
 * ついでに分かったこと: 画面の広さを調べる自作の検査が
 * `main *` を対象にしていたため、**本文をまったく見ていなかった**。
 * 目印が無いと、道具のほうも間違える。
 *
 * ── 決めごと ────────────────────────────────────
 * - `Screen` は `<main>` を出す
 * - 1 画面に `<main>` はちょうど 1 つ（入れ子にしない）
 * - `<nav>` は `<main>` の外に置く
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from '@/app/App'
import { closeDB, DB_NAME } from '@/data/db'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
})

afterEach(async () => {
  await closeDB()
})

async function completeOnboarding(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText('健康チャレンジ')
  await user.type(screen.getByLabelText('なんとお呼びしますか？'), 'テスト太郎')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('はじめは、この4つから')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('目標にする日はありますか？')
  await user.click(screen.getByRole('button', { name: '今日から始める' }))
  await screen.findByText(/テスト太郎さん/)
}

describe('本文の目印（main）', () => {
  it('はじめての画面にも本文の目印がある', async () => {
    render(<App />)
    await screen.findByText('健康チャレンジ')

    expect(document.querySelectorAll('main')).toHaveLength(1)
  })

  it('主要な画面すべてに、ちょうど 1 つある', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const pages: [RegExp, string | RegExp][] = [
      [/ホーム/, '今日のミッション'],
      [/カレンダー/, '印の見かた'],
      [/レポート/, '今月できたこと'],
      [/ごほうび/, '目標にしているごほうび'],
      [/せってい/, '設定'],
    ]

    for (const [link, marker] of pages) {
      await user.click(screen.getByRole('link', { name: link }))
      await screen.findByText(marker)

      const mains = document.querySelectorAll('main')
      expect(mains, `${String(link)} の画面`).toHaveLength(1)

      // 入れ子になっていないこと
      expect(mains[0]!.querySelector('main'), '入れ子の main がある').toBeNull()
    }
  })

  it('メニューは本文の外にある（読み飛ばせる）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const nav = document.querySelector('nav')
    const main = document.querySelector('main')

    expect(nav).not.toBeNull()
    expect(main).not.toBeNull()
    expect(main!.contains(nav!), 'メニューが本文の中にある').toBe(false)
  })

  it('メニューには名前が付いている', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const nav = document.querySelector('nav')
    expect(nav?.getAttribute('aria-label')).toBeTruthy()
  })
})

/* ==========================================================================
   メニューは常に 1 つ
   ========================================================================== */

/**
 * パソコンでは上に、スマホでは下にメニューを出す。
 * このとき **2 つ同時に出してはいけない**（どちらを押せばよいか分からなくなる）。
 *
 * ここは「幅ごとに出し分ける」のではなく、
 * **`<nav>` そのものを 1 つだけ置いて、貼り付く位置を変えている**。
 *
 *   スマホ: fixed  で画面の下
 *   パソコン: sticky で画面の上（md 以上）
 *
 * DOM に 1 つしか無いので、構造として 2 つ出ようがない。
 * この作りが崩れていないことを見張る。
 *
 * ── 実測（2026-08-19 / 実ブラウザ）────────────────
 *   768px → 上に 1 つ（sticky）
 *   767px → 下に 1 つ（fixed）
 * 境界で 2 つ出ることも、0 個になることも無いことを確認済み。
 */
describe('メニューは画面の広さによらず 1 つだけ', () => {
  it('DOM に `<nav>` はちょうど 1 つしかない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    expect(document.querySelectorAll('nav')).toHaveLength(1)
  })

  it('画面を移動しても 1 つのまま', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    for (const link of [/カレンダー/, /ごほうび/, /せってい/, /ホーム/]) {
      await user.click(screen.getByRole('link', { name: link }))
      expect(document.querySelectorAll('nav'), String(link)).toHaveLength(1)
    }
  })

  it('広さの出し分けを、同じ `<nav>` の中で行っている', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const nav = document.querySelector('nav')!
    const className = nav.className

    // スマホ: 画面の下に固定
    expect(className, 'スマホで下に固定されていない').toContain('fixed')
    expect(className).toContain('bottom-0')

    // パソコン: 画面の上に貼り付く
    expect(className, 'パソコンで上に来ていない').toContain('md:sticky')
    expect(className).toContain('md:top-0')
  })

  it('もう 1 つメニューを増やす書き方が入り込んでいない', async () => {
    // 「パソコン用のナビを別に作る」と 2 つ出る状態になりうる。
    // 部品の中に `<nav>` が 1 つしか無いことを、ソースでも押さえる。
    // jsdom で走るため `import.meta.url` は file URL にならない。
    // vitest は プロジェクトの根で動くので、そこからの相対で読む。
    const source = readFileSync('src/ui/components/BottomNav.tsx', 'utf8')
    expect(source.match(/<nav/g) ?? []).toHaveLength(1)
  })
})

/* ==========================================================================
   行き止まりを作らない

   ⚠️ ここは **実際に起きた欠陥** の見張り（2026-09-09）。

   `/climb`（登山チャレンジ）への唯一のリンクは、
   「始めたあとに出るカード」の中にあった。メニューにも登山は無い。
   つまり **始めないと入れない画面でしか始められない** 状態で、
   母はこの機能を一生見つけられなかった。

   テストは全部緑だった。**リンクが無いことは、誰も落としてくれない。**

   まっさら（記録ゼロ・登山も未開始）の状態で、
   メニューから行ける画面に出ているリンクを集め、
   すべての画面に入口があることを確かめる。
   ========================================================================== */

/* ==========================================================================
   メニューの並び

   登山は主要機能なので、メニューに独立して置く（2026-09-10）。
   場所は **レポートとごほうびの間**。
   ここが変わると、母が覚えた位置がずれる。
   ========================================================================== */

describe('メニューの並び', () => {
  // jsdom では import.meta.url が file URL にならない（罠 7 と同じ）。
  // vitest はプロジェクトの根で動くので、そこからの相対で読む。
  const nav = readFileSync('src/ui/components/BottomNav.tsx', 'utf8')

  it('6 つの項目が、決めた順番で並んでいる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const menu = document.querySelector('nav[aria-label="メインメニュー"]')
    const labels = [...(menu?.querySelectorAll('a') ?? [])].map((a) =>
      a.textContent?.trim(),
    )
    expect(labels).toEqual([
      'ホーム',
      'カレンダー',
      'レポート',
      '登山',
      'ごほうび',
      'せってい',
    ])
  })

  it('登山は、レポートとごほうびの間にある', () => {
    const order = ['/report', '/climb', '/rewards']
    const positions = order.map((path) => nav.indexOf(`to: '${path}'`))
    expect(positions.every((p) => p > -1), 'メニューの項目が見つからない').toBe(true)
    expect(positions[0], 'レポートより前に登山がある').toBeLessThan(positions[1]!)
    expect(positions[1], 'ごほうびより後に登山がある').toBeLessThan(positions[2]!)
  })

  it('アイコンだけに頼らず、「登山」の文字がある', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const menu = document.querySelector('nav[aria-label="メインメニュー"]')
    const climb = [...(menu?.querySelectorAll('a') ?? [])].find(
      (a) => a.getAttribute('href') === '/climb',
    )
    expect(climb?.textContent, '文字が無い').toContain('登山')
  })

  /**
   * ⚠️ 実ブラウザで見つけた不具合（2026-09-10）。
   *
   * パソコン向けの横並び（アイコンと文字を左右に並べる形）は、
   * **768px のタブレット幅では 6 項目が入りきらなかった**。
   *
   *   実測: 「せってい」の右端が 771px、画面は 753px
   *         → 18px はみ出し、横スクロールが出た
   *
   * 横のゆとりは **広い画面になってから** 付ける。
   *   md（768px〜） … 詰めた間隔
   *   lg（1024px〜）… ゆとりのある間隔
   *
   * 実際の見た目はブラウザで測って確かめること。
   */
  it('横のゆとりは、広い画面になってから付ける（タブレットではみ出さない）', () => {
    const link = nav.match(/className=\{\(\{ isActive \}\)[\s\S]*?\.join\(' '\)/)?.[0] ?? nav
    // md では詰める。ゆとりは lg から
    expect(link, 'md でゆとりを付けている（タブレットで入らない）').not.toMatch(
      /md:px-[5-9]/,
    )
    expect(link, 'lg でゆとりを戻していない').toMatch(/lg:px-\d/)
    // 一覧の左右余白も同じ考え方
    expect(nav, '一覧の余白を md で広く取っている').not.toMatch(/md:px-[4-9]"/)
    expect(nav, '一覧の余白を lg で戻していない').toMatch(/lg:px-\d/)
  })

  it('6 つでも入るよう、いちばん狭いときは文字を小さくしている', () => {
    /* ⚠️ 360px 幅では 1 項目 60px しかない。
       「カレンダー」は 5 文字なので、13px のままだと 65px になってはみ出す。
       実際の見た目はブラウザで測って確かめること。 */
    expect(nav, '狭いときの文字サイズを決めていない').toContain('text-xs')
    expect(nav, '画面が広いときに大きくしていない').toContain('md:text-base')
  })

  it('メニューは相変わらず 1 つだけ（パソコン用を別に作らない）', () => {
    expect(nav.match(/<nav/g) ?? []).toHaveLength(1)
  })
})

describe('行き止まりを作らない', () => {
  it('まっさらな状態でも、すべての画面に入口がある', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const found = new Set<string>()
    const collect = () => {
      for (const anchor of document.querySelectorAll('a[href]')) {
        found.add(anchor.getAttribute('href') ?? '')
      }
    }

    collect()

    // メニューから行ける画面をひと通り開いて、出ているリンクを集める
    const pages: [RegExp, string][] = [
      [/カレンダー/, '印の見かた'],
      [/ごほうび/, '目標にしているごほうび'],
      [/せってい/, '設定'],
    ]
    for (const [link, marker] of pages) {
      await user.click(screen.getByRole('link', { name: link }))
      await screen.findByText(marker)
      collect()
    }

    /* メニューに無い画面。ここに載っているものは、
       **データが何も無くても** どこかから行けなければならない。

       `/record/:date` は含めない（カレンダーの日を押して開くので、
       リンクとしては出てこない）。
       `/period` も含めない（既定では使わない設定で、
       設定画面の「使う」を押してから出る）。 */
    for (const path of ['/record', '/climb', '/activities', '/goals']) {
      expect([...found], `${path} への入口が、まっさらな状態ではどこにも無い`).toContain(
        path,
      )
    }
  })
})

describe('見出しの構造', () => {
  it('どの画面にも見出し（h1）がある', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const pages: [RegExp, string][] = [
      [/カレンダー/, '印の見かた'],
      [/ごほうび/, '目標にしているごほうび'],
      [/せってい/, '設定'],
    ]

    for (const [link, marker] of pages) {
      await user.click(screen.getByRole('link', { name: link }))
      await screen.findByText(marker)
      expect(
        document.querySelectorAll('h1').length,
        `${String(link)} に h1 が無い`,
      ).toBeGreaterThanOrEqual(1)
    }
  })
})
