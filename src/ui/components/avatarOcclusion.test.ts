/**
 * アバターと高さの吹き出しが、**これから向かう目印を隠さない** かの見張り（2026-09-14）。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P1 まだ着いていないチェックポイントの番号と、山頂の印・山頂の文字が、
 *    人物や吹き出しの下に隠れない（「次はあそこ」が見えなくなるため）
 *
 * つづら折りは折り返しの縦の間隔が狭い（富士山で 10〜14）。
 * 人物の背は約 25 あるので、下の段にいるとき頭が上の段の目印にかかる。
 *
 * ⚠️ この検査を最初に書いたとき（人物の上に目印を描く前）、
 * 六甲山 227 件・雲取山・富士山 336 件の高さで「次の目印」が隠れていた。
 * そこで、目印を人物より上に描き、吹き出しは目印をよける場所を選ぶようにした（`mapLayout.ts`）。
 *
 * 実ブラウザでは高さを自由に変えた状態を作れないので、道の形と部品の大きさから計算で確かめる。
 * 目印に **いま着こうとしている** とき（同じ道の上で近いとき）は、足元に重なって当然なので数えない。
 * ──────────────────────────────────────────────
 */

import { createElement } from 'react'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { formatMeters, MOUNTAINS, type Mountain } from '@/domain/climb'
import { MOUNTAIN_ROUTES } from './routeGeometry'
import { MountainView } from './MountainView'
import {
  boxAround,
  boxesOverlap,
  bubbleBox,
  FIGURE_BOX,
  NEAR_ON_ROUTE,
  placeBubble,
  summitLabelBox,
  type Box,
} from './mapLayout'

/** チェックポイントの丸の半径 */
const DOT_RADIUS = 5.4

function contains(box: Box, x: number, y: number): boolean {
  return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
}

interface Target {
  label: string
  at: number
  x: number
  y: number
  radius: number
}

function targetsOf(mountain: Mountain): Target[] {
  const route = MOUNTAIN_ROUTES[mountain.theme]
  return [
    ...mountain.checkpoints.map((at, i) => {
      const point = route.pointAt(at / mountain.elevation)
      return { label: `チェックポイント${i + 1}`, at, x: point.x, y: point.y, radius: DOT_RADIUS }
    }),
    { label: '山頂', at: mountain.elevation, x: route.end.x, y: route.end.y, radius: 6 },
  ]
}

/** MountainView と同じ材料で、吹き出しの置き場所を決める */
function bubbleFor(mountain: Mountain, rate: number) {
  const route = MOUNTAIN_ROUTES[mountain.theme]
  const here = route.pointAt(rate)
  const meters = Math.round(rate * mountain.elevation)
  const text = formatMeters(meters)
  const obstacles = [
    ...mountain.checkpoints.map((at) => {
      const point = route.pointAt(at / mountain.elevation)
      return { box: boxAround(point.x, point.y, 6.2), weight: meters >= at ? 3 : 10 }
    }),
    { box: boxAround(route.end.x, route.end.y, 7), weight: 10 },
    {
      box: summitLabelBox(route.end, `山頂 ${formatMeters(mountain.elevation)}`),
      weight: 10,
    },
  ]
  return bubbleBox(here, text, placeBubble(here, text, obstacles))
}

describe('これから向かう目印が、吹き出しに隠れない', () => {
  for (const mountain of MOUNTAINS) {
    it(mountain.name, () => {
      const route = MOUNTAIN_ROUTES[mountain.theme]
      const labelBox = summitLabelBox(route.end, `山頂 ${formatMeters(mountain.elevation)}`)
      const hidden = new Set<string>()

      for (let step = 0; step < 1000; step += 1) {
        const rate = step / 1000
        const meters = Math.round(rate * mountain.elevation)
        const bubble = bubbleFor(mountain, rate)

        for (const target of targetsOf(mountain)) {
          if (target.at <= meters) continue
          if (boxesOverlap(bubble, boxAround(target.x, target.y, target.radius))) {
            hidden.add(`${meters}m の吹き出しが ${target.label}（${formatMeters(target.at)}）にかかる`)
          }
        }
        if (boxesOverlap(bubble, labelBox)) hidden.add(`${meters}m の吹き出しが 山頂の文字 にかかる`)
        if (bubble.left < 0 || bubble.right > 240 || bubble.top < 0 || bubble.bottom > 190) {
          hidden.add(`${meters}m の吹き出しが 絵からはみ出す`)
        }
      }
      expect([...hidden], `${hidden.size} 件`).toEqual([])
    })
  }
})

describe('人物の頭にかかる目印は、人物より上に描く', () => {
  /** 人物の外枠が、足元以外の目印にかかる高さを探す（検査が空振りしないように） */
  function overlappingStates(mountain: Mountain) {
    const route = MOUNTAIN_ROUTES[mountain.theme]
    const found: { rate: number; target: Target }[] = []
    for (let step = 0; step < 1000; step += 5) {
      const rate = step / 1000
      const here = route.pointAt(rate)
      const figure: Box = {
        left: here.x + FIGURE_BOX.left,
        right: here.x + FIGURE_BOX.right,
        top: here.y + FIGURE_BOX.top,
        bottom: here.y + FIGURE_BOX.bottom,
      }
      for (const target of targetsOf(mountain)) {
        const distance = Math.abs(target.at / mountain.elevation - rate) * route.length
        if (distance < NEAR_ON_ROUTE) continue
        if (contains(figure, target.x, target.y)) found.push({ rate, target })
      }
    }
    return found
  }

  for (const mountain of MOUNTAINS) {
    it(`${mountain.name}: 重なる場面で、目印が人物のあと（上）に描かれている`, () => {
      const states = overlappingStates(mountain)
      expect(states.length, '重なる場面が 1 つも無い（検査が空振りしている）').toBeGreaterThan(0)

      // 場面ごとに実際に描いて、重ねる順番を確かめる（間引いて 12 場面まで）
      const pick = states.filter((_, i) => i % Math.ceil(states.length / 12) === 0)
      for (const { rate, target } of pick) {
        const summited = rate >= 1
        const { container, unmount } = render(
          createElement(MountainView, { mountain, rate, summited }),
        )
        const avatar = container.querySelector('.climb-avatar:not(.climb-avatar-bubble)')!
        const node =
          target.label === '山頂'
            ? container.querySelector('.climb-summit')!
            : container.querySelector(`[data-checkpoint="${target.label.replace('チェックポイント', '')}"]`)!
        expect(node, `${target.label} が描かれていない`).not.toBeNull()
        const after = Boolean(avatar.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)
        expect(
          after,
          `${mountain.name} ${Math.round(rate * mountain.elevation)}m: ${target.label} が人物の下にある`,
        ).toBe(true)
        unmount()
      }
    })
  }

  it('足元の目印（いま着くところ）は、人物の下に描く', () => {
    const mountain = MOUNTAINS[0]!
    const at = mountain.checkpoints[0]!
    const { container } = render(
      createElement(MountainView, { mountain, rate: at / mountain.elevation, summited: false }),
    )
    const avatar = container.querySelector('.climb-avatar:not(.climb-avatar-bubble)')!
    const node = container.querySelector('[data-checkpoint="1"]')!
    const before = Boolean(avatar.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING)
    expect(before).toBe(true)
  })

  it('吹き出しは、いちばん上に描く', () => {
    const mountain = MOUNTAINS[1]!
    const { container } = render(
      createElement(MountainView, { mountain, rate: 0.4, summited: false }),
    )
    const svg = container.querySelector('svg')!
    const bubble = container.querySelector('.climb-avatar-bubble')!
    expect(svg.lastElementChild).toBe(bubble)
  })
})
