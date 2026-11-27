/**
 * 山の絵の「状態ごとの見え方」の見張り（2026-09-14）。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P0 アバターは、登った割合と **同じ道の同じ場所** に立つ（0% / 25% / 50% /
 *    チェックポイント手前・ちょうど / 山頂の 1m 手前 / 山頂）。3 つの山すべて
 * P0 山頂の 1m 手前では旗を立てない。山頂に着いたら旗を立て、吹き出しを消す
 * P1 チェックポイントの丸は「着いた数」だけ橙になる（ちょうどの高さで着いた扱い）
 * P1 アバターを変えても、立つ場所は変わらない
 * P1 今日登ったぶんを歩いて見せる。歩き終えたら止まる。動きを減らす設定では歩かない
 * ──────────────────────────────────────────────
 *
 * 実ブラウザで同じ位置関係を測れるのは、手元にある状態（使い捨て 4174）だけ。
 * 高さを自由に変えた状態は、ここで **絵の部品そのもの** を確かめる。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { MountainView } from './MountainView'
import { climbPercent, formatMeters, MOUNTAINS, type Mountain } from '@/domain/climb'
import { AVATARS, formatAvatarLabel } from '@/domain/avatar'
import { MOUNTAIN_ROUTES } from './routeGeometry'

const [ROKKO, KUMOTORI, FUJI] = MOUNTAINS as [Mountain, Mountain, Mountain]

/* ---------- 読み出し ---------- */

function avatarGroup(container: HTMLElement): SVGGElement {
  const group = container.querySelector<SVGGElement>('.climb-avatar')
  expect(group, 'アバターが描かれていない').not.toBeNull()
  return group!
}

/** アバターの足元が、道の何 % / どの座標に置かれているか */
function avatarPlacement(container: HTMLElement): { x: number; y: number } | { distance: number } {
  const group = avatarGroup(container)
  const style = group.getAttribute('style') ?? ''
  const translate = style.match(/translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/)
  if (translate) return { x: Number(translate[1]), y: Number(translate[2]) }
  const distance = style.match(/offset-distance:\s*(-?[\d.]+)%/)
  expect(distance, `アバターの置き方が読めない: "${style}"`).not.toBeNull()
  return { distance: Number(distance![1]) }
}

function expectOnRoute(container: HTMLElement, mountain: Mountain, rate: number) {
  const placed = avatarPlacement(container)
  const route = MOUNTAIN_ROUTES[mountain.theme]
  if ('distance' in placed) {
    expect(placed.distance).toBeCloseTo(rate * 100, 6)
  } else {
    const expected = route.pointAt(rate)
    expect(placed.x, `${mountain.name} ${rate} の x`).toBeCloseTo(expected.x, 6)
    expect(placed.y, `${mountain.name} ${rate} の y`).toBeCloseTo(expected.y, 6)
  }
}

/** 高さの吹き出し（山頂では出さない）。2026-09-14 から人物とは別の、いちばん上の層にある */
function bubbleText(container: HTMLElement): string | null {
  const bubble = container.querySelector('.climb-avatar-bubble')
  return bubble ? (bubble.querySelector('text')?.textContent ?? '') : null
}

/** 橙になっているチェックポイントの丸の数 */
function reachedDots(container: HTMLElement): number {
  return [...container.querySelectorAll('circle[r="5.4"]')].filter(
    (circle) => circle.getAttribute('fill') === '#f0a04b',
  ).length
}

function hasFlag(container: HTMLElement): boolean {
  return container.querySelector('.climb-flag-anim') !== null
}

function isWalking(container: HTMLElement): boolean {
  return container.querySelector('.avatar-walking') !== null
}

/* ---------- 状態の表 ---------- */

interface State {
  label: string
  meters: number
}

function statesFor(mountain: Mountain): State[] {
  const e = mountain.elevation
  const firstCheckpoint = mountain.checkpoints[0]!
  return [
    { label: '0%', meters: 0 },
    { label: '25%', meters: Math.floor(e * 0.25) },
    { label: '50%', meters: Math.floor(e * 0.5) },
    { label: 'チェックポイント1 の 1m 手前', meters: firstCheckpoint - 1 },
    { label: 'チェックポイント1 ちょうど', meters: firstCheckpoint },
    { label: '山頂の 1m 手前', meters: e - 1 },
    { label: '山頂', meters: e },
  ]
}

describe('登った高さごとに、アバター・吹き出し・チェックポイント・旗がそろう', () => {
  for (const mountain of [ROKKO, KUMOTORI, FUJI]) {
    for (const state of statesFor(mountain)) {
      it(`${mountain.name}（${state.label} = ${state.meters}m）`, () => {
        const rate = state.meters / mountain.elevation
        const summited = state.meters >= mountain.elevation
        const { container } = render(
          <MountainView mountain={mountain} rate={rate} summited={summited} />,
        )

        // アバターは道の上の同じ割合の場所
        expectOnRoute(container, mountain, rate)

        // 吹き出しは登った高さ。山頂では消える（旗と山頂の文字に場所をゆずる）
        if (summited) {
          expect(bubbleText(container), '山頂なのに吹き出しが残っている').toBeNull()
        } else {
          expect(bubbleText(container)).toBe(formatMeters(state.meters))
        }

        // チェックポイントは、ちょうどの高さで「着いた」
        const expectedReached = mountain.checkpoints.filter((at) => at <= state.meters).length
        expect(reachedDots(container), '着いたチェックポイントの数').toBe(expectedReached)

        // 旗は山頂に着いたときだけ（1m 手前では立てない）
        expect(hasFlag(container), '旗').toBe(summited)

        // 読み上げも同じ内容
        const label = container.querySelector('svg[role="img"]')?.getAttribute('aria-label') ?? ''
        expect(label).toContain(`${climbPercent(rate)}パーセント`)
        expect(label).toContain(
          `チェックポイント${mountain.checkpoints.length}か所のうち${expectedReached}か所`,
        )

        // 進む向き（左右）に合わせて人物の向きを変える
        const facing = MOUNTAIN_ROUTES[mountain.theme].pointAt(rate).facing
        const figure = avatarGroup(container).querySelector('g[transform^="scale("]')
        const sx = Number(figure?.getAttribute('transform')?.match(/scale\((-?[\d.]+)/)?.[1])
        expect(Math.sign(sx), '人物の向き').toBe(facing)

        expect(container.innerHTML).not.toMatch(/NaN|undefined|Infinity/)
      })
    }
  }

  it('山頂の 1m 手前は 99%（100% と言わない）、山頂は 100%', () => {
    const before = render(
      <MountainView mountain={ROKKO} rate={930 / 931} summited={false} />,
    )
    expect(before.container.querySelector('svg')?.getAttribute('aria-label')).toContain('99パーセント')
    before.unmount()
    const top = render(<MountainView mountain={ROKKO} rate={1} summited />)
    expect(top.container.querySelector('svg')?.getAttribute('aria-label')).toContain('100パーセント')
  })

  it('おかしな値でも、ふもとに立つ（NaN を描かない）', () => {
    const { container } = render(
      <MountainView mountain={FUJI} rate={Number.NaN} summited={false} fromRate={Number.NaN} />,
    )
    expectOnRoute(container, FUJI, 0)
    expect(container.innerHTML).not.toMatch(/NaN|undefined|Infinity/)
  })
})

describe('アバターを変えても、立つ場所は変わらない', () => {
  it('8 人（男性 4・女性 4）とも同じ位置・同じ吹き出しで、見た目だけが違う', () => {
    expect(AVATARS, '8 人いない（検査が空振りする）').toHaveLength(8)
    const rate = 1200 / KUMOTORI.elevation
    const figures = new Set<string>()
    const placements = new Set<string>()
    for (const avatar of AVATARS) {
      const { container, unmount } = render(
        <MountainView mountain={KUMOTORI} rate={rate} summited={false} avatarId={avatar.id} />,
      )
      placements.add(JSON.stringify(avatarPlacement(container)) + bubbleText(container))
      figures.add(avatarGroup(container).querySelector('.avatar-figure')!.innerHTML)
      expect(container.querySelector('svg')?.getAttribute('aria-label')).toContain(`「${formatAvatarLabel(avatar)}」`)
      unmount()
    }
    expect(placements.size, '選んだアバターで位置が変わった').toBe(1)
    expect(figures.size, '見た目が同じアバターがいる').toBe(AVATARS.length)
  })

  it('8 人とも、3 つの山のどの高さでも、同じ場所・同じ向き・同じ吹き出しで立つ', () => {
    for (const mountain of [ROKKO, KUMOTORI, FUJI]) {
      const heights = [
        0,
        Math.floor(mountain.elevation / 3),
        mountain.checkpoints[2]!,
        mountain.elevation - 1,
      ]
      for (const meters of heights) {
        const rate = meters / mountain.elevation
        const seen = new Set<string>()
        for (const avatar of AVATARS) {
          const { container, unmount } = render(
            <MountainView mountain={mountain} rate={rate} summited={false} avatarId={avatar.id} />,
          )
          const group = avatarGroup(container)
          const scale = group.querySelector('g[transform^="scale("]')?.getAttribute('transform')
          seen.add(`${JSON.stringify(avatarPlacement(container))}|${scale}|${bubbleText(container)}`)
          expect(group.querySelector('.avatar-figure'), `${mountain.name} ${avatar.id}`).not.toBeNull()
          expect(container.innerHTML, `${mountain.name} ${avatar.id}`).not.toMatch(/NaN|undefined/)
          unmount()
        }
        expect(seen.size, `${mountain.name} ${meters}m で、アバターによって位置か向きが変わった`).toBe(1)
      }
    }
  })
})

/* ---------- 歩く ---------- */

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia')

function setReducedMotion(reduce: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: reduce && query.includes('reduce'),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

describe('今日登ったぶんを、歩いて見せる', () => {
  beforeEach(() => {
    setReducedMotion(false)
  })

  afterEach(() => {
    if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia)
    else delete (window as { matchMedia?: unknown }).matchMedia
  })

  it('きのうの場所から歩き出し、チェックポイントに着くと丸が橙になり、歩き終えたら止まる', async () => {
    const from = 140 / ROKKO.elevation
    const to = 150 / ROKKO.elevation
    const { container } = render(
      <MountainView mountain={ROKKO} rate={to} summited={false} fromRate={from} />,
    )

    // はじめは、きのうの場所（まだチェックポイント手前）
    expectOnRoute(container, ROKKO, from)
    expect(bubbleText(container)).toBe('140m')
    expect(reachedDots(container)).toBe(0)
    expect(isWalking(container)).toBe(false)

    // 歩いている（足を動かす）あいだに、今日の場所へ進む
    await waitFor(() => expect(isWalking(container)).toBe(true))
    expectOnRoute(container, ROKKO, to)
    expect(bubbleText(container)).toBe('150m')
    expect(reachedDots(container)).toBe(1)

    // 歩き終えたら止まる（ずっと動かし続けない）
    await waitFor(() => expect(isWalking(container)).toBe(false), { timeout: 4000 })
    expectOnRoute(container, ROKKO, to)
  })

  it('今日山頂に着いたら、着いてから旗と光を出す（歩いている途中には出さない）', async () => {
    const { container } = render(
      <MountainView
        mountain={ROKKO}
        rate={1}
        summited
        fromRate={925 / ROKKO.elevation}
        celebrate
      />,
    )
    expect(hasFlag(container), '歩き出す前に旗が立っている').toBe(false)
    expect(container.querySelector('.climb-burst-anim')).toBeNull()

    await waitFor(() => expect(isWalking(container)).toBe(true))
    expect(hasFlag(container), '歩いている途中に旗が立っている').toBe(false)

    await waitFor(() => expect(hasFlag(container)).toBe(true), { timeout: 4000 })
    expect(container.querySelector('.climb-burst-anim'), '山頂の光が出ない').not.toBeNull()
    expectOnRoute(container, ROKKO, 1)
  })

  it('今日まだ登っていなければ、歩かない', async () => {
    const rate = 300 / KUMOTORI.elevation
    const { container } = render(
      <MountainView mountain={KUMOTORI} rate={rate} summited={false} fromRate={rate} />,
    )
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(isWalking(container)).toBe(false)
    expectOnRoute(container, KUMOTORI, rate)
  })

  it('動きを減らす設定では、歩かずに最初から今日の場所に立つ', async () => {
    setReducedMotion(true)
    const to = 150 / ROKKO.elevation
    const { container } = render(
      <MountainView mountain={ROKKO} rate={1} summited fromRate={to} celebrate />,
    )
    expectOnRoute(container, ROKKO, 1)
    expect(hasFlag(container), '動きを減らす設定で旗がすぐ立たない').toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(isWalking(container)).toBe(false)
  })
})
