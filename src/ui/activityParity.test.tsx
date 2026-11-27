/**
 * 運動どうしを対等に扱うことの見張り（CLAUDE.md §8）。
 *
 * ── なぜ必要か ──────────────────────────────────
 * 「3 種目は **同じ大きさ・同じ形・同じ順番** で並べる。
 *   どれか 1 つだけが目立つ配置にしない」と決めてある。
 *
 * 1 つだけ目立たせると、そこに書かれた運動が「本命」に見える。
 * 本人が自由に決めた運動が格下に見えるのは、この製品の考え方に反する。
 *
 * いまは同じ部品（`ActivityInput`）を使っているので自然に揃っているが、
 * あとから「ウォーキングだけ強調しよう」と 1 行足すのは簡単で、
 * そのとき **誰も気づけない**。だからここで固定する。
 *
 * ── 実測（2026-08-19 / 1366px）────────────────────
 * 3 枚とも 幅 728px・左端 124px・背景・枠・影・見出しの大きさ・
 * 選べる時間の数（5 個）まで一致していた。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from '@/app/App'
import { closeDB, DB_NAME } from '@/data/db'
import { ACTIVITY_DEFINITIONS } from '@/domain/types'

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

/** 運動カード（見出しに運動名を持つもの）を並び順で取り出す */
function activityCards(): HTMLElement[] {
  return [...document.querySelectorAll('section')].filter((section) => {
    const heading = section.querySelector('h3')
    return Boolean(
      heading &&
        ACTIVITY_DEFINITIONS.some((definition) =>
          heading.textContent?.includes(definition.label),
        ),
    )
  }) as HTMLElement[]
}

describe('3 種目を対等に並べる', () => {
  it('カードが 3 枚ある（検査が空振りしていない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    expect(activityCards()).toHaveLength(3)
  })

  it('見た目の指定がすべて同じ', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const classes = activityCards().map((card) => card.className)
    expect(new Set(classes).size, `カードの指定が揃っていない: ${classes.join(' / ')}`).toBe(
      1,
    )
  })

  it('見出しの見た目もすべて同じ', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const headings = activityCards().map((card) => card.querySelector('h3')?.className)
    expect(new Set(headings).size).toBe(1)
  })

  it('選べる時間の数が同じ', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const counts = activityCards().map(
      (card) => card.querySelectorAll('button[aria-pressed]').length,
    )
    expect(new Set(counts).size, `選択肢の数が違う: ${counts.join(',')}`).toBe(1)
    expect(counts[0]).toBeGreaterThan(0)
  })

  it('中の作りが同じ（要素の数と種類）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const shapes = activityCards().map((card) =>
      [...card.querySelectorAll('*')].map((element) => element.tagName).join(','),
    )
    expect(new Set(shapes).size, 'カードの中身の作りが違う').toBe(1)
  })

  it('決めた順番どおりに並ぶ', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const names = activityCards().map((card) => card.querySelector('h3')?.textContent ?? '')
    for (const [index, definition] of ACTIVITY_DEFINITIONS.entries()) {
      expect(names[index], `${index + 1} 番目が違う`).toContain(definition.label)
    }
  })
})

describe('特定の運動を名指しで飾らない', () => {
  it('画面のソースに、運動 id で見た目を変える書き方が無い', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')

    for (const file of ['HomeScreen.tsx', 'RecordScreen.tsx']) {
      const code = readFileSync(
        join(process.cwd(), 'src', 'ui', 'screens', file),
        'utf8',
      )

      // 例: activity.id === 'walking' ? 'ring-2' : ''
      const decorations = [
        ...code.matchAll(/activity\.id\s*===\s*'(\w+)'\s*\?\s*'([^']*)'/g),
      ]
      for (const [, id, className] of decorations) {
        expect(
          className,
          `${file}: 「${id}」だけ見た目を変えている（${className}）`,
        ).not.toMatch(/bg-|border|ring|shadow|text-|scale|w-|h-/)
      }
    }
  })

  it('カードの部品は 1 つだけ（種目ごとに分けていない）', async () => {
    const { readdirSync } = await import('node:fs')
    const { join } = await import('node:path')
    const components = readdirSync(join(process.cwd(), 'src', 'ui', 'components'))

    // WalkingInput.tsx のような、種目専用の部品を作っていないこと
    for (const definition of ACTIVITY_DEFINITIONS) {
      const kind = definition.kind
      const named = components.filter((file) =>
        file.toLowerCase().startsWith(kind.toLowerCase()),
      )
      expect(named, `${kind} 専用の部品がある: ${named.join(',')}`).toEqual([])
    }
  })
})
