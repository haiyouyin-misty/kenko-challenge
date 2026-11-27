/**
 * 登山道の形の見張り（2026-09-14）。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P0 道が **山の外（空）にはみ出さない**。はみ出すと、アバターが宙に浮いて見える
 * P0 道の始まりはふもと、終わりは山頂のすぐ下
 * P1 3 つの山で同じ道を使い回さない。後の山ほど道が長い（折り返しが多い）
 * P1 チェックポイントは、道の上に登る順で並ぶ
 *
 * ⚠️ 山の輪郭は `MountainView.tsx` の THEMES にある（見た目のファイル）。
 * ここではその文字列をそのまま読み、曲線を細かい線に直して、
 * 道の各点が **輪郭の内側にあり、輪郭から一定以上離れている** ことを計算で確かめる。
 *
 * 実ブラウザでも同じことを `isPointInFill` と輪郭までの距離で測った。
 * （`isPointInFill` は輪郭の線の上の点を「外」と言うことがある。罠 6-D）
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MOUNTAINS } from '@/domain/climb'
import {
  buildSwitchbackRoute,
  MOUNTAIN_ROUTES,
  ROUTE_TURNS,
  type MountainTheme,
  type RoutePoint,
} from './routeGeometry'

const THEME_ORDER: MountainTheme[] = ['forest', 'alpine', 'fuji']

/** MountainView.tsx から、3 つの山の輪郭（body）を読み出す */
function readBodies(): Record<MountainTheme, string> {
  const view = readFileSync('src/ui/components/MountainView.tsx', 'utf8')
  const block = view.match(/const THEMES = \{[\s\S]*?\n\} as const/)?.[0] ?? ''
  const found = [...block.matchAll(/\n\s{4}body:([\s\S]*?)',\n/g)].map(([, raw]) =>
    raw.replace(/['+\n]/g, ' ').replace(/\s+/g, ' ').trim(),
  )
  expect(found.length, '輪郭が 3 つ読めない').toBe(3)
  return { forest: found[0]!, alpine: found[1]!, fuji: found[2]! }
}

/** 絶対座標の M / L / Q / C / Z だけで書かれた path を、細かい多角形にする */
function flatten(d: string): RoutePoint[] {
  const tokens = d.match(/[MLQCZ]|-?\d+(?:\.\d+)?/g) ?? []
  const points: RoutePoint[] = []
  let i = 0
  let command = ''
  let current: RoutePoint = { x: 0, y: 0 }
  const num = () => Number(tokens[i++])

  while (i < tokens.length) {
    if (/[MLQCZ]/.test(tokens[i]!)) command = tokens[i++]!
    if (command === 'Z') break
    if (command === 'M' || command === 'L') {
      current = { x: num(), y: num() }
      points.push(current)
    } else if (command === 'Q') {
      const c = { x: num(), y: num() }
      const e = { x: num(), y: num() }
      for (let s = 1; s <= 24; s += 1) {
        const t = s / 24
        const m = 1 - t
        points.push({
          x: m * m * current.x + 2 * m * t * c.x + t * t * e.x,
          y: m * m * current.y + 2 * m * t * c.y + t * t * e.y,
        })
      }
      current = e
    } else if (command === 'C') {
      const c1 = { x: num(), y: num() }
      const c2 = { x: num(), y: num() }
      const e = { x: num(), y: num() }
      for (let s = 1; s <= 24; s += 1) {
        const t = s / 24
        const m = 1 - t
        points.push({
          x: m * m * m * current.x + 3 * m * m * t * c1.x + 3 * m * t * t * c2.x + t * t * t * e.x,
          y: m * m * m * current.y + 3 * m * m * t * c1.y + 3 * m * t * t * c2.y + t * t * t * e.y,
        })
      }
      current = e
    } else {
      throw new Error(`読めない命令: ${command}`)
    }
  }
  return points
}

function inside(polygon: RoutePoint[], p: RoutePoint): boolean {
  let hit = false
  for (let a = 0, b = polygon.length - 1; a < polygon.length; b = a, a += 1) {
    const pa = polygon[a]!
    const pb = polygon[b]!
    if (pa.y > p.y !== pb.y > p.y && p.x < ((pb.x - pa.x) * (p.y - pa.y)) / (pb.y - pa.y) + pa.x) {
      hit = !hit
    }
  }
  return hit
}

/**
 * 輪郭の **空との境目** までの距離。
 *
 * ⚠️ ふもとの地面（y = 174）に接する辺は数えない。道の始まりは地面の近くにあって当然で、
 * そこは山の「外」ではないため。
 * 点を先に取り除いてから輪にすると、左下と右下を **まっすぐ横切る偽の辺** ができ、
 * 山の真ん中を通る道が「輪郭すれすれ」と判定されてしまう（実際に 0.02 と出た）。
 * だから辺は元の輪郭のまま作り、地面に接する辺だけを飛ばす。
 */
function distanceToEdges(polygon: RoutePoint[], p: RoutePoint): number {
  let best = Infinity
  for (let a = 0, b = polygon.length - 1; a < polygon.length; b = a, a += 1) {
    const pa = polygon[a]!
    const pb = polygon[b]!
    if (pa.y >= 173.5 || pb.y >= 173.5) continue
    const dx = pb.x - pa.x
    const dy = pb.y - pa.y
    const length2 = dx * dx + dy * dy
    const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - pa.x) * dx + (p.y - pa.y) * dy) / length2))
    best = Math.min(best, Math.hypot(p.x - (pa.x + t * dx), p.y - (pa.y + t * dy)))
  }
  return best
}

/**
 * 輪郭から最低これだけ離す（viewBox の単位）。
 * 登った道は太さ 9（半分で 4.5）。ふもとの地面（y 174）との境目は輪郭の辺として数えるので、
 * ここでは「空との境目」からの距離が、線の半分ほどあることを求める。
 */
const MIN_MARGIN = 4

describe('登山道は、山の内側を通る', () => {
  const bodies = readBodies()

  for (const theme of THEME_ORDER) {
    it(`${theme}: 道のどの点も、山の外にはみ出さない`, () => {
      const polygon = flatten(bodies[theme])
      expect(polygon.length, '輪郭が読めていない（検査が空振りする）').toBeGreaterThan(10)

      const route = MOUNTAIN_ROUTES[theme]
      const outside: string[] = []
      let smallest = Infinity
      for (let step = 0; step <= 400; step += 1) {
        const p = route.pointAt(step / 400)
        // ふもとの地面の辺（y = 174）は空との境目ではないので、距離の計算で飛ばす
        const margin = inside(polygon, p) ? distanceToEdges(polygon, p) : -1
        smallest = Math.min(smallest, margin)
        if (margin < MIN_MARGIN) outside.push(`${(step / 4).toFixed(2)}% (${p.x.toFixed(1)}, ${p.y.toFixed(1)}) 余白 ${margin.toFixed(2)}`)
      }
      expect(outside, `はみ出し・輪郭すれすれ（最小 ${smallest.toFixed(2)}）`).toEqual([])
    })

    it(`${theme}: ふもとから始まり、山頂のすぐ下で終わる`, () => {
      const route = MOUNTAIN_ROUTES[theme]
      expect(route.start.y, 'ふもとから始まっていない').toBeGreaterThanOrEqual(165)
      expect(Math.abs(route.end.x - 150), '山頂（x=150）の真下にない').toBeLessThanOrEqual(2)
      expect(route.end.y, '山頂の印が山頂より上（空の中）にある').toBeGreaterThanOrEqual(36)
      expect(route.end.y, '山頂から遠すぎる').toBeLessThanOrEqual(44)

      const first = route.pointAt(0)
      const last = route.pointAt(1)
      expect(first.x).toBeCloseTo(route.start.x, 5)
      expect(first.y).toBeCloseTo(route.start.y, 5)
      expect(last.x).toBeCloseTo(route.end.x, 5)
      expect(last.y).toBeCloseTo(route.end.y, 5)
    })
  }
})

describe('3 つの山で、道を使い回さない', () => {
  it('道の形が 3 つとも違う', () => {
    const shapes = new Set(THEME_ORDER.map((theme) => MOUNTAIN_ROUTES[theme].d))
    expect(shapes.size).toBe(3)
  })

  it('後の山ほど、折り返しが多く道が長い（旅が大きくなる）', () => {
    const turns = THEME_ORDER.map((theme) => ROUTE_TURNS[theme].length)
    expect(turns[0]!).toBeLessThan(turns[1]!)
    expect(turns[1]!).toBeLessThan(turns[2]!)

    const lengths = THEME_ORDER.map((theme) => MOUNTAIN_ROUTES[theme].length)
    expect(lengths[0]!).toBeLessThan(lengths[1]!)
    expect(lengths[1]!).toBeLessThan(lengths[2]!)
  })

  it('つづら折りになっている（右と左へ交互に進む）', () => {
    for (const theme of THEME_ORDER) {
      const points = ROUTE_TURNS[theme]
      // 最後の短い上りを除き、区間ごとに横の向きが入れ替わる
      for (let i = 1; i < points.length - 2; i += 1) {
        const before = Math.sign(points[i]!.x - points[i - 1]!.x)
        const after = Math.sign(points[i + 1]!.x - points[i]!.x)
        expect(after, `${theme} の ${i} 番目で折り返していない`).toBe(-before)
      }
      // 上へ登り続ける（下り区間を作らない）
      for (let i = 1; i < points.length; i += 1) {
        expect(points[i]!.y, `${theme} の ${i} 番目で下っている`).toBeLessThan(points[i - 1]!.y)
      }
    }
  })
})

describe('道の上の位置', () => {
  it('割合が増えるほど、道の先へ進む（戻らない）', () => {
    for (const theme of THEME_ORDER) {
      const route = MOUNTAIN_ROUTES[theme]
      let previousY = Infinity
      let lowestSoFar = Infinity
      for (let step = 0; step <= 100; step += 1) {
        const p = route.pointAt(step / 100)
        lowestSoFar = Math.min(lowestSoFar, p.y)
        // 高さは区間の中でわずかに揺れてもよいが、大きく下らない
        expect(p.y, `${theme} ${step}% で大きく下っている`).toBeLessThanOrEqual(lowestSoFar + 1.5)
        previousY = p.y
      }
      expect(previousY).toBeCloseTo(route.end.y, 5)
    }
  })

  it('範囲の外の値でも、道の端に立つ（NaN にならない）', () => {
    const route = MOUNTAIN_ROUTES.forest
    for (const bad of [-1, 2, Number.NaN, Number.POSITIVE_INFINITY]) {
      const p = route.pointAt(bad)
      expect(Number.isFinite(p.x) && Number.isFinite(p.y), `${bad}`).toBe(true)
    }
    expect(route.pointAt(-1).y).toBeCloseTo(route.start.y, 5)
    expect(route.pointAt(2).y).toBeCloseTo(route.end.y, 5)
  })

  it('チェックポイントは、道の上に登る順で並ぶ', () => {
    for (const mountain of MOUNTAINS) {
      const route = MOUNTAIN_ROUTES[mountain.theme]
      const heights = mountain.checkpoints.map(
        (at) => route.pointAt(at / mountain.elevation).y,
      )
      for (let i = 1; i < heights.length; i += 1) {
        expect(heights[i]!, `${mountain.name} の ${i + 1} 番目が前より低い`).toBeLessThan(
          heights[i - 1]! + 0.01,
        )
      }
    }
  })

  it('道は 2 地点以上ないと作らない', () => {
    expect(() => buildSwitchbackRoute([{ x: 0, y: 0 }])).toThrow()
  })
})
