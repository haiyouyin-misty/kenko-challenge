/**
 * 登山道の形を作る（2026-09-14）。
 *
 * ── なぜ作り直したか ────────────────────────────
 * それまでの道は、ふもとから山頂まで **1 本の曲線** だった。
 * 見た目が関数のグラフのようで、「山道を登っている」感じにならない。
 *
 * 実際の山道は、急な斜面をまっすぐ登らず、
 * 右へ、左へと **折り返しながら（つづら折り）** 登る。
 * 折り返すたびに「ひと区切り」が生まれ、
 * 次の折り返しまで行こう、という小さな目標が見える。
 *
 * ── 作り方 ──────────────────────────────────────
 * 折り返す地点を並べるだけで、道を作る。
 *
 *   - 地点と地点のあいだは 3 次ベジェ 1 本
 *   - 折り返す地点では、道の向きが **真上** になるようにする
 *     （右から来て、いったん上を向き、左へ曲がる＝丸いヘアピン）
 *   - 横方向の位置は、地点のあいだで行き過ぎない
 *     （x の制御点が両端と同じなので、x は単調に動く）
 *     だから **折り返し地点が山の内側にあれば、道も山からはみ出さない**
 *
 * ── 同じ形を 1 つだけ持つ ────────────────────────
 * ここで作った `d` を、線を引くのにも、アバターを置くのにも使う。
 * 形を 2 か所に書くと、線とアバターがずれる（`docs/VERIFICATION_TRAPS.md` 罠 10）。
 *
 * このファイルは React にもブラウザにも依存しない。テストで形を確かめられる。
 */

export interface RoutePoint {
  x: number
  y: number
}

export interface RouteSample {
  x: number
  y: number
  /** 進む向き。右へ進んでいれば 1、左なら -1 */
  facing: 1 | -1
}

export interface Route {
  /** SVG の `d`。線を引くのにも、`offset-path` にも使う */
  d: string
  start: RoutePoint
  end: RoutePoint
  /** 道のおおよその長さ（viewBox の単位） */
  length: number
  /** 道の長さの割合（0〜1）にあたる場所 */
  pointAt: (fraction: number) => RouteSample
}

interface Segment {
  p0: RoutePoint
  c1: RoutePoint
  c2: RoutePoint
  p3: RoutePoint
  /** この区間で横にどちらへ進むか */
  facing: 1 | -1
}

/** 1 区間を細かく刻む数。多すぎると重く、少ないと長さの見積もりが粗くなる */
const STEPS_PER_SEGMENT = 48

function bezier(t: number, a: number, b: number, c: number, d: number): number {
  const m = 1 - t
  return m * m * m * a + 3 * m * m * t * b + 3 * m * t * t * c + t * t * t * d
}

function round(value: number): string {
  return String(Math.round(value * 100) / 100)
}

/**
 * 折り返し地点を順に通る道を作る。
 *
 * @param turns ふもと → 折り返し … → 山頂 の順。2 地点以上
 * @param bend  折り返しの丸み（地点から真上へ伸ばす長さ）
 */
export function buildSwitchbackRoute(turns: readonly RoutePoint[], bend = 9): Route {
  if (turns.length < 2) {
    throw new Error('道には 2 地点以上が必要です')
  }

  const segments: Segment[] = []
  for (let i = 0; i < turns.length - 1; i += 1) {
    const a = turns[i]!
    const b = turns[i + 1]!
    const facing: 1 | -1 = b.x >= a.x ? 1 : -1
    const rise = Math.max(1, a.y - b.y)
    // 登りが短い区間で丸みを大きくしすぎると、上下に波打つので控えめにする
    const k = Math.min(bend, rise * 0.6)

    // ふもとは横向きに歩き出す。折り返し地点は真上を向く。
    const c1 = i === 0 ? { x: a.x + facing * k, y: a.y } : { x: a.x, y: a.y - k }
    const c2 = { x: b.x, y: b.y + k }
    segments.push({ p0: a, c1, c2, p3: b, facing })
  }

  const d =
    `M ${round(turns[0]!.x)} ${round(turns[0]!.y)} ` +
    segments
      .map(
        (s) =>
          `C ${round(s.c1.x)} ${round(s.c1.y)}, ${round(s.c2.x)} ${round(s.c2.y)}, ` +
          `${round(s.p3.x)} ${round(s.p3.y)}`,
      )
      .join(' ')

  /* ---- 長さの表を作る（位置を割合で引けるように） ---- */
  const xs: number[] = []
  const ys: number[] = []
  const facings: (1 | -1)[] = []
  const lengths: number[] = []
  let total = 0

  segments.forEach((s, index) => {
    for (let step = index === 0 ? 0 : 1; step <= STEPS_PER_SEGMENT; step += 1) {
      const t = step / STEPS_PER_SEGMENT
      const x = bezier(t, s.p0.x, s.c1.x, s.c2.x, s.p3.x)
      const y = bezier(t, s.p0.y, s.c1.y, s.c2.y, s.p3.y)
      if (xs.length > 0) {
        total += Math.hypot(x - xs[xs.length - 1]!, y - ys[ys.length - 1]!)
      }
      xs.push(x)
      ys.push(y)
      facings.push(s.facing)
      lengths.push(total)
    }
  })

  const pointAt = (fraction: number): RouteSample => {
    const f = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0
    const target = f * total

    // 二分探索で、その長さを含む刻みを探す
    let lo = 0
    let hi = lengths.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (lengths[mid]! < target) lo = mid + 1
      else hi = mid
    }
    const i = Math.max(1, lo)
    const span = lengths[i]! - lengths[i - 1]!
    const u = span > 0 ? (target - lengths[i - 1]!) / span : 0

    return {
      x: xs[i - 1]! + (xs[i]! - xs[i - 1]!) * u,
      y: ys[i - 1]! + (ys[i]! - ys[i - 1]!) * u,
      facing: facings[i]!,
    }
  }

  return {
    d,
    start: turns[0]!,
    end: turns[turns.length - 1]!,
    length: total,
    pointAt,
  }
}

/* ==========================================================================
   3 つの山の道（viewBox 0 0 240 190 の中）

   ⚠️ 折り返し地点は **山の輪郭の内側** に置くこと。
   道の太さ（ふちどり 9）とアバターのぶん、輪郭から 8 ほど離してある。
   輪郭の左右の端は、実ブラウザで測った値を元にした（2026-09-14）:

     六甲山 y=108 … x 107〜192 ／ y=84 … 121〜180 ／ y=60 … 133〜167
     雲取山 y=120 … x 62〜208 ／ y=84 … 102〜193 ／ y=52 … 129〜182
     富士山 y=134 … x 76〜214 ／ y=92 … 107〜192 ／ y=52 … 130〜170

   道が山からはみ出していないことは、`routeGeometry.test.ts` で
   輪郭の形そのものを使って確かめている。

   ── 山ごとに道を変える ────────────────────────
   同じ道を 3 つの山で使い回さない。
     六甲山 … 折り返し 5 回。はばの広い、ゆったりした道（はじめの山）
     雲取山 … 折り返し 7 回。長く、岩のあいだを細かく登る
     富士山 … 折り返し 9 回。いちばん長いつづら折り。上のほうは雪の中
   ========================================================================== */

export type MountainTheme = 'forest' | 'alpine' | 'fuji'

export const ROUTE_TURNS: Record<MountainTheme, readonly RoutePoint[]> = {
  forest: [
    { x: 56, y: 170 },
    { x: 200, y: 150 },
    { x: 104, y: 128 },
    { x: 182, y: 106 },
    { x: 130, y: 84 },
    { x: 160, y: 62 },
    { x: 150, y: 42 },
  ],
  alpine: [
    { x: 40, y: 170 },
    { x: 210, y: 156 },
    { x: 70, y: 138 },
    { x: 198, y: 120 },
    { x: 100, y: 102 },
    { x: 184, y: 84 },
    { x: 130, y: 66 },
    { x: 160, y: 54 },
    { x: 150, y: 42 },
  ],
  fuji: [
    { x: 64, y: 170 },
    { x: 214, y: 160 },
    { x: 80, y: 148 },
    { x: 206, y: 134 },
    { x: 96, y: 120 },
    { x: 190, y: 106 },
    { x: 116, y: 92 },
    { x: 174, y: 78 },
    { x: 132, y: 64 },
    { x: 162, y: 52 },
    { x: 150, y: 40 },
  ],
}

/** 山ごとの道（読み込み時に 1 回だけ作る） */
export const MOUNTAIN_ROUTES: Record<MountainTheme, Route> = {
  forest: buildSwitchbackRoute(ROUTE_TURNS.forest),
  alpine: buildSwitchbackRoute(ROUTE_TURNS.alpine),
  fuji: buildSwitchbackRoute(ROUTE_TURNS.fuji),
}
