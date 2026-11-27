/**
 * 山の絵の中で、目印・人物・吹き出しを **重ねる順番と置き場所**（2026-09-14）。
 *
 * ── なぜ要るか ──────────────────────────────────
 * つづら折りは、折り返しの縦の間隔が狭い
 * （六甲山 20〜22・雲取山 14〜18・富士山 10〜14。240×190 の中）。
 * 人物の背は約 25 あるので、下の段を歩いているとき、頭が上の段の目印にかかる。
 *
 * 計算で調べると、3 つの山すべてで「これから向かうチェックポイント」や山頂の印が
 * 人物か吹き出しに隠れる区間があった（`avatarOcclusion.test.ts`）。
 * **次の目標が見えない**のは、この画面のいちばんの目的に反する。
 *
 * そこで次のように決めた。
 *
 *   1. チェックポイントと山頂の印は、人物より **上に** 描く。
 *      地図の目印として読めることを優先する（ゲームの地図でも印は人物の上に出る）。
 *      ただし **いま着こうとしている／通り過ぎたばかり** の印は、
 *      人物が「その上に立っている」ように見せたいので、人物の下に描く。
 *   2. 高さの吹き出しはいちばん上に描き、目印に重ならない場所を候補から選ぶ。
 *
 * ここにあるのは見た目の配置だけで、進み具合の計算やデータには関係しない。
 */

export interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

/** 絵の大きさ（viewBox） */
export const MAP_WIDTH = 240
export const MAP_HEIGHT = 190

/**
 * 人物の外枠（足元が原点・道の中の単位）。
 * 実ブラウザで測った大きさ（360px 幅で約 10.6×26、1920px 幅のアウトドアで約 12.5×27）に
 * ゆとりを足した。
 */
export const FIGURE_BOX: Box = { left: -7, right: 7, top: -28, bottom: 1 }

/** 道の上でこれより近い印は「いま着く／着いたばかり」として人物の下に描く */
export const NEAR_ON_ROUTE = 14

/** 吹き出しの高さ */
export const BUBBLE_HEIGHT = 13

/** 吹き出しの幅（文字数から決める。MountainView と同じ式をここにだけ置く） */
export function bubbleWidth(text: string): number {
  return 10 + text.length * 4.4
}

export function boxAround(x: number, y: number, radius: number): Box {
  return { left: x - radius, right: x + radius, top: y - radius, bottom: y + radius }
}

export function boxesOverlap(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

/**
 * 「山頂 2,017m」の文字のおおよその外枠。
 * 文字は山頂の印の左に、右端をそろえて置いている（`textAnchor="end"`・大きさ 7）。
 * 数字と記号は細く、漢字は太いので、字の種類で幅を見積もる。
 */
export function summitLabelBox(end: { x: number; y: number }, text: string): Box {
  let width = 0
  for (const char of text) width += /[\x20-\x7e]/.test(char) ? 4.2 : 7.2
  const right = end.x - 12 + 1.5
  return { left: right - width - 3, right, top: end.y - 6 - 8, bottom: end.y - 6 + 3 }
}

export interface Offset {
  dx: number
  dy: number
}

export interface Obstacle {
  box: Box
  /** 重なったときの困り具合（これから向かう目印ほど大きい） */
  weight: number
}

/** 足元と候補のずらし方から、吹き出しの外枠を出す */
export function bubbleBox(feet: { x: number; y: number }, text: string, offset: Offset): Box {
  const width = bubbleWidth(text)
  const cx = feet.x + offset.dx
  const cy = feet.y + offset.dy
  return {
    left: cx - width / 2,
    right: cx + width / 2,
    top: cy - BUBBLE_HEIGHT / 2,
    bottom: cy + BUBBLE_HEIGHT / 2,
  }
}

/** 絵からはみ出したときの困り具合（目印 1 つを隠すより悪く、2 つより軽い） */
const OUTSIDE_PENALTY = 15

/**
 * 吹き出しを、足元からどれだけずらして置くか。
 *
 * 候補を順に試し、よけたい物にいちばん重ならず、絵からはみ出さないものを選ぶ。
 * 同じ点数なら **先の候補**:
 *   進む向きのうしろ → まえ → 頭の上 → 足元のうしろ → 足元のまえ
 * （うしろを先にするのは、これから歩く道を隠さないため）
 *
 * 人物そのものには、どの候補も重ならない（横は人物の半分の幅より外、上は頭より上）。
 */
export function placeBubble(
  feet: { x: number; y: number; facing: 1 | -1 },
  text: string,
  obstacles: readonly Obstacle[],
): Offset {
  const side = bubbleWidth(text) / 2 + 9
  const candidates: Offset[] = [
    { dx: -feet.facing * side, dy: -17 },
    { dx: feet.facing * side, dy: -17 },
    { dx: 0, dy: FIGURE_BOX.top - BUBBLE_HEIGHT / 2 - 2 },
    { dx: -feet.facing * side, dy: -3 },
    { dx: feet.facing * side, dy: -3 },
  ]

  let best = candidates[0]!
  let bestScore = Number.POSITIVE_INFINITY
  for (const candidate of candidates) {
    const box = bubbleBox(feet, text, candidate)
    const outside =
      box.left < 0 || box.right > MAP_WIDTH || box.top < 0 || box.bottom > MAP_HEIGHT
    let score = outside ? OUTSIDE_PENALTY : 0
    for (const obstacle of obstacles) {
      if (boxesOverlap(box, obstacle.box)) score += obstacle.weight
    }
    if (score < bestScore) {
      best = candidate
      bestScore = score
    }
  }
  return best
}
