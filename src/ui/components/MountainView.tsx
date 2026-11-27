/**
 * 山の絵と、いまどこにいるか。
 *
 * ── なぜこの形か ────────────────────────────────
 * 「あと何をすればよいか」が一目で分かることを最優先にした。
 *
 *   1. 山全体が見えている（ゴールが最初から見えている）
 *   2. スタートと山頂が見えている
 *   3. 登る道が **折り返しながら** 山頂まで続いている
 *   4. 道の途中にチェックポイントがあり、次の区切りが見える
 *   5. いまいる場所に **自分の分身（アバター）** が立っている
 *   6. どこまで来たかが、線の色と形（実線／点線）で分かる
 *
 * 絵だけに頼らない。**数字も必ず出す**（現在 / 山頂 / 残り / 割合）。
 * 色が見えにくい人にも伝わるようにする。
 *
 * ── 参考にした考え方（2026-09-14）──────────────
 * 運動ゲームの「登山」画面を参考資料として観察し、
 * **次の考え方だけ**を取り入れた（絵・人物・色・配置は写していない）。
 *
 *   - 分身が道の上にいると、数字を読まなくても「自分が登っている」と感じる
 *   - 道がつづら折りだと、折り返しごとに小さなゴールが生まれる
 *   - 歩いたところと、これからのところが、はっきり分かれている
 *   - 途中の地点が点で示され、次の点がいつも少し先に見える
 *   - 高さの吹き出しは人物の横に置き、人物に重ねない
 *
 * ── 外の画像は使わない ──────────────────────────
 * 山の絵もアバターも、すべて SVG で描く。外の画像を読みに行かない。
 * 電波が無くても開けるようにするため、そして誰かの絵を持ち込まないため。
 *
 * ── 動きは控えめに ──────────────────────────────
 * 動かすのは `transform`・`opacity` と、道に沿って進む距離だけ。
 * 位置を毎フレーム計算するような処理は書かない。
 * ぼかし・影・合成のような重い指定は使わない。
 * 動きを減らす設定のときは、動かさない。
 *
 * ── 層で描く（2026-09-10） ──────────────────────
 *   空 → 陽 → 遠くの山なみ → 雲 → 山本体 → 陰の面
 *   → 尾根すじ → 雪 / 森 → ふもとの地面 → 道
 *   → 足元の目印 → アバター → これから／通り過ぎた目印 → 山頂の文字 → 高さの吹き出し
 *   （目印を人物より上に描く理由は `mapLayout.ts`）
 */

import { useEffect, useId, useState } from 'react'
import type { CSSProperties } from 'react'
import { climbPercent, formatMeters, listCheckpoints } from '@/domain/climb'
import type { Mountain } from '@/domain/climb'
import { DEFAULT_AVATAR_ID, findAvatar, formatAvatarLabel, type AvatarId } from '@/domain/avatar'
import { ClimberFigure } from './ClimberAvatar'
import { MOUNTAIN_ROUTES, type Route } from './routeGeometry'
import {
  bubbleWidth,
  boxAround,
  NEAR_ON_ROUTE,
  placeBubble,
  summitLabelBox,
  type Obstacle,
} from './mapLayout'

interface Props {
  mountain: Mountain
  /** いまの山をどれくらい登ったか（0〜1） */
  rate: number
  /** 山頂まで登りきったか */
  summited: boolean
  /** 置き場所に合わせた見た目の調整（高さの上限など） */
  className?: string
  /** 道を登るアバター。選んでいなければ既定のアバター */
  avatarId?: AvatarId
  /**
   * 今日の登りを始める前の位置（0〜1）。
   * 渡されると、そこから今の位置まで **アバターが歩いて進む**。
   * 動きを減らす設定のときは歩かず、最初から今の位置に立つ。
   */
  fromRate?: number
  /** 今日この山の山頂に着いた（山頂で光を広げる） */
  celebrate?: boolean
}

/**
 * 山ごとの色・雰囲気・**輪郭**。
 *
 * 3 つの山で「別の場所へ来た」と感じられるようにしつつ、
 * アプリ全体の色づかいからは離れすぎない。
 *
 *   forest … 緑の低山。明るい空。はじめの一歩
 *   alpine … 岩と雲の高山。青が深い。本格的な登り
 *   fuji   … 朝焼けの富士山。最後の目標
 *
 * ── 輪郭も山ごとに変える（2026-09-10） ──────────
 *   forest … なだらかで肩のある稜線（曲線）。低くて長い山
 *   alpine … 角ばった岩稜。切れ込みと小突起（直線）
 *   fuji   … 裾が広がる円錐（内側に反った曲線）。山頂は少し平ら
 *
 * ⚠️ **どの輪郭も、山頂を (150, 26) 付近に置くこと。**
 *    道の終わり（山頂の印）は (150, 40〜42) にある。
 *    道の折り返し地点は `routeGeometry.ts` の `ROUTE_TURNS` にあり、
 *    輪郭を変えたら、道がはみ出していないかを必ず測り直すこと。
 */
const THEMES = {
  forest: {
    sky: ['#dff1ff', '#f4fbff'],
    rock: ['#6f8f63', '#4d6b46'],
    far: '#b9d3c2',
    snow: null as string | null,
    /** 陰になる面 */
    shade: '#41603c',
    /* 尾根すじ。
       ⚠️ 明るくしすぎない。この線の上を白い道が通るので、
       白との差が 3 を切ると道が読みにくくなる。
       実測: #7fa070 は 2.93 で不足。#79996a は 3.19。 */
    ridge: '#79996a',
    /** 森の帯（低山だけ） */
    forest: '#5c7d52',
    /** 陽・雲 */
    glow: '#fff6d8',
    cloud: '#ffffff',
    label: '緑の山',
    /** なだらかな稜線。左に低い肩をひとつ置いて「長い山」に見せる */
    body:
      'M 0 174 Q 18 170, 34 160 Q 50 150, 62 152 Q 74 154, 86 136 ' +
      'Q 100 116, 112 100 Q 126 74, 138 50 Q 145 36, 150 26 ' +
      'Q 160 44, 172 68 Q 186 96, 200 124 Q 216 152, 240 174 Z',
    shadeFace:
      'M 150 26 Q 160 44, 172 68 Q 186 96, 200 124 Q 216 152, 240 174 L 150 174 Z',
    ridgeLines: ['M 148 34 Q 140 70, 134 108', 'M 152 36 Q 164 72, 174 108'],
    snowCap: null as string | null,
    /** 森の帯（下の斜面をなぞる） */
    forestBand:
      'M 0 174 Q 18 170, 34 160 Q 50 150, 62 152 Q 74 154, 86 136 ' +
      'L 94 146 Q 72 160, 54 174 Z',
    /* 一覧のカードに出す縮小版（viewBox 0 0 240 110・山頂は 120,16）。
       3 つが横に並ぶので、ここでも形の違いが見えるようにする。 */
    thumbBody:
      'M 0 96 Q 18 92, 34 84 Q 48 77, 60 79 Q 74 81, 86 64 Q 102 42, 120 16 ' +
      'Q 138 44, 156 66 Q 176 86, 200 92 Q 220 96, 240 96 Z',
    thumbShade: 'M 120 16 Q 138 44, 156 66 Q 176 86, 200 92 Q 220 96, 240 96 L 120 96 Z',
    thumbSnow: null as string | null,
    thumbForest: 'M 0 96 Q 18 92, 34 84 Q 48 77, 60 79 L 68 86 Q 44 92, 24 96 Z',
  },
  alpine: {
    sky: ['#d5e8fb', '#f2f8ff'],
    rock: ['#6d7f96', '#495b73'],
    far: '#b3c4d6',
    snow: '#f4f8fb',
    shade: '#3d4d63',
    ridge: '#8395aa',
    forest: null as string | null,
    glow: '#ffffff',
    cloud: '#ffffff',
    label: '高い山',
    /* 角ばった岩稜。切れ込み（コル）を 3 か所と、双耳のような小突起を入れる。
       富士山のなめらかな円錐と並べても、ひと目で別の山と分かる形にする
       （実測: なめらかなままだと輪郭の平均差が 5.3 しかなかった）。 */
    body:
      'M 0 174 L 18 156 L 30 140 L 42 148 L 54 128 L 66 116 L 76 124 ' +
      'L 86 100 L 98 92 L 106 76 L 116 82 L 124 58 L 134 44 L 142 34 L 150 26 ' +
      'L 156 40 L 164 30 L 170 50 L 180 44 L 190 76 L 202 106 L 212 128 ' +
      'L 224 150 L 240 174 Z',
    shadeFace:
      'M 150 26 L 156 40 L 164 30 L 170 50 L 180 44 L 190 76 L 202 106 ' +
      'L 212 128 L 224 150 L 240 174 L 150 174 Z',
    ridgeLines: [
      'M 150 30 L 140 60 L 136 92 L 128 128',
      'M 152 38 L 164 64 L 174 98 L 182 126',
      'M 116 88 L 106 112 L 98 136',
      'M 128 64 L 120 96 L 114 124',
    ],
    snowCap:
      'M 150 26 L 156 40 L 164 30 L 170 50 L 162 46 L 156 56 L 150 46 ' +
      'L 142 56 L 136 46 L 130 50 L 140 36 Z',
    forestBand: null as string | null,
    thumbBody:
      'M 0 96 L 16 84 L 28 74 L 38 80 L 50 62 L 62 54 L 70 62 L 82 44 ' +
      'L 92 38 L 100 26 L 110 32 L 120 16 L 128 30 L 136 22 L 142 36 L 152 30 ' +
      'L 162 56 L 176 74 L 196 86 L 218 92 L 240 96 Z',
    thumbShade:
      'M 120 16 L 128 30 L 136 22 L 142 36 L 152 30 L 162 56 L 176 74 ' +
      'L 196 86 L 218 92 L 240 96 L 120 96 Z',
    thumbSnow:
      'M 120 16 L 128 30 L 136 22 L 141 34 L 134 32 L 129 40 L 122 32 ' +
      'L 116 40 L 110 30 L 105 34 Z',
    thumbForest: null as string | null,
  },
  fuji: {
    sky: ['#ffe6d2', '#fff6ec'],
    rock: ['#7b7391', '#544d6b'],
    far: '#c9bcd0',
    snow: '#fdfdff',
    shade: '#463f5c',
    ridge: '#8d84a3',
    forest: null as string | null,
    glow: '#ffd9a8',
    cloud: '#fff2e4',
    label: '富士山',
    /* 裾が外へ広がる円錐。まっすぐな三角形ではなく、
       内側へ反った曲線にすることで富士山らしくなる。
       山頂は (146,28)〜(156,29) で少し平ら（火口のふち）。 */
    body:
      'M 0 174 C 34 170, 66 150, 92 114 C 110 88, 128 52, 146 28 ' +
      'L 150 26 L 156 29 C 172 50, 190 88, 206 118 C 220 144, 230 162, 240 174 Z',
    shadeFace:
      'M 150 26 L 156 29 C 172 50, 190 88, 206 118 C 220 144, 230 162, 240 174 ' +
      'L 150 174 Z',
    /** 山頂から放射状に伸びる筋。富士山の見え方の特徴 */
    ridgeLines: [
      'M 149 30 L 140 70 L 133 110 L 128 148',
      'M 152 31 L 158 70 L 164 110 L 168 146',
      'M 146 32 L 128 68 L 114 104',
      'M 155 33 L 172 68 L 186 104',
    ],
    /** 広めの雪。裾を波打たせて雪渓のように見せる */
    snowCap:
      'M 146 28 L 150 26 L 156 29 L 168 52 L 162 49 L 158 62 L 152 52 ' +
      'L 148 64 L 143 51 L 137 56 L 133 48 Z',
    forestBand: null as string | null,
    thumbBody:
      'M 0 96 C 26 92, 54 80, 76 58 C 92 42, 108 26, 117 17 L 120 16 L 124 18 ' +
      'C 138 32, 156 54, 176 72 C 198 90, 220 95, 240 96 Z',
    thumbShade:
      'M 120 16 L 124 18 C 138 32, 156 54, 176 72 C 198 90, 220 95, 240 96 L 120 96 Z',
    thumbSnow:
      'M 117 17 L 120 16 L 124 18 L 134 34 L 129 32 L 126 41 L 121 34 ' +
      'L 118 42 L 114 33 L 109 36 Z',
    thumbForest: null as string | null,
  },
} as const

/**
 * ブラウザが「道に沿わせる指定」を使えるか。
 *
 * 使えるなら、そちらに任せる。**道の上にぴったり乗る。**
 * Windows の Chrome / Edge は使える（母が使うのはこちら）。
 * 使えない場合は、下の `pointOnRoute` で位置を置く。
 */
const SUPPORTS_OFFSET_PATH =
  typeof CSS !== 'undefined' &&
  typeof CSS.supports === 'function' &&
  CSS.supports('offset-path', `path('${MOUNTAIN_ROUTES.forest.d}')`)

/**
 * 道の上で、進み具合 0〜1 に対応する点を返す（控え）。
 *
 * 道の形を細かく刻んで長さを数えた表から引く（`routeGeometry.ts`）。
 * 「道に沿わせる指定」が使えないブラウザでも、道の上に立つ。
 * ただし歩く動きは折り返しで角を曲がらず、まっすぐ進む。
 */
function pointOnRoute(route: Route, rate: number): { x: number; y: number } {
  return route.pointAt(rate)
}

/** 道の上の、その割合の場所に置くための指定 */
function placeOnRoute(route: Route, rate: number): CSSProperties {
  if (SUPPORTS_OFFSET_PATH) {
    return {
      offsetPath: `path('${route.d}')`,
      offsetDistance: `${Math.min(100, Math.max(0, rate * 100))}%`,
      // 道の傾きに合わせて回さない（人が斜めに倒れて見えるため）
      offsetRotate: '0deg',
    }
  }
  const here = pointOnRoute(route, rate)
  return { transform: `translate(${here.x}px, ${here.y}px)` }
}

/** 山の中でのアバターの大きさ（アバターの背の高さ約 63 → 山の中で約 25） */
const AVATAR_SCALE = 0.4

/** 歩き出すまでの待ち時間と、歩く時間（`.climb-avatar` の transition と合わせる） */
const WALK_DELAY_MS = 350
const WALK_MS = 1250

/** 動きを減らす設定になっていないか（確かめられない環境では動かさない） */
function motionAllowed(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

type WalkPhase = 'waiting' | 'walking' | 'done'

export function MountainView({
  mountain,
  rate,
  summited,
  className = '',
  avatarId = DEFAULT_AVATAR_ID,
  fromRate,
  celebrate = false,
}: Props) {
  const id = useId()
  const theme = THEMES[mountain.theme]
  const route = MOUNTAIN_ROUTES[mountain.theme]
  const safeRate = Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 0
  const safeFrom =
    fromRate !== undefined && Number.isFinite(fromRate)
      ? Math.min(safeRate, Math.max(0, fromRate))
      : safeRate

  /* ---- 今日の登りを「歩いて」見せる ----
     最初は今日の前の位置に立ち、少し待ってから今の位置まで歩く。
     歩き終えたら止まる（ずっと動かし続けない）。
     ⚠️ 「見た」印は保存しない。開くたびに歩く（日が変われば今日ぶんが 0 になり歩かない）。 */
  const [startsWalking] = useState(() => safeFrom < safeRate - 0.0005 && motionAllowed())
  const [phase, setPhase] = useState<WalkPhase>(startsWalking ? 'waiting' : 'done')

  useEffect(() => {
    if (!startsWalking) return
    const begin = window.setTimeout(() => setPhase('walking'), WALK_DELAY_MS)
    const end = window.setTimeout(() => setPhase('done'), WALK_DELAY_MS + WALK_MS)
    return () => {
      window.clearTimeout(begin)
      window.clearTimeout(end)
    }
  }, [startsWalking])

  const shownRate = phase === 'waiting' ? safeFrom : safeRate
  const here = route.pointAt(shownRate)
  const shownMeters = Math.round(shownRate * mountain.elevation)

  /* 読み上げる割合も、画面の文字と同じ規則で出す
     （山頂前に 100 パーセント、登ったのに 0 パーセントと言わない） */
  const percent = climbPercent(safeRate)
  const checkpoints = listCheckpoints(mountain, safeRate * mountain.elevation)
  const reachedCount = checkpoints.filter((checkpoint) => checkpoint.reached).length
  const avatar = findAvatar(avatarId)

  /**
   * 塗る長さ。
   *
   * ⚠️ **属性ではなく style で渡すこと。**
   * JSX の props として直に渡すと SVG の表示属性になり、
   * `transition` が効いていると描画が更新されない（実ブラウザで確認）。
   */
  const drawnStyle: CSSProperties = { strokeDashoffset: 100 - shownRate * 100 }

  const skyId = `${id}-sky`
  const rockId = `${id}-rock`

  /* ── 目印を重ねる順番（2026-09-14） ──
     人物の足元にある目印（いま着く／着いたばかり）だけを人物の下に描き、
     ほかは人物の上に描く。上の段の「次の目印」が頭に隠れないようにするため（mapLayout.ts）。 */
  const isNear = (fraction: number) =>
    Math.abs(fraction - shownRate) * route.length < NEAR_ON_ROUTE
  const markers = checkpoints.map((checkpoint) => {
    const fraction = checkpoint.at / mountain.elevation
    return {
      checkpoint,
      point: route.pointAt(fraction),
      reached: shownMeters >= checkpoint.at,
      near: isNear(fraction),
    }
  })
  const summitNear = isNear(1)
  const summitLabel = `山頂 ${formatMeters(mountain.elevation)}`

  /* 高さの吹き出し。人物に重ねず、目印にも重ならない場所を選ぶ。
     まず進む向きの **うしろ側**（前に置くと、これから歩く道を隠す）。 */
  const bubbleText = formatMeters(shownMeters)
  const bubbleW = bubbleWidth(bubbleText)
  const obstacles: Obstacle[] = [
    ...markers.map((marker) => ({
      box: boxAround(marker.point.x, marker.point.y, 6.2),
      weight: marker.reached ? 3 : 10,
    })),
    { box: boxAround(route.end.x, route.end.y, 7), weight: 10 },
    { box: summitLabelBox(route.end, summitLabel), weight: 10 },
  ]
  const bubbleOffset = placeBubble(here, bubbleText, obstacles)

  /* チェックポイントの丸。着いたものは橙、まだのものは白。
     色だけでなく、白地に灰色の縁／橙地に濃い縁、と縁でも分ける。
     番号は小さな画面ではつぶれるので、同じ内容を絵の下に文字でも出す。 */
  const renderMarker = (marker: (typeof markers)[number]) => (
    <g
      key={marker.checkpoint.index}
      className="climb-checkpoint"
      data-checkpoint={marker.checkpoint.index}
      transform={`translate(${marker.point.x} ${marker.point.y})`}
    >
      <circle
        cx="0"
        cy="0"
        r="5.4"
        fill={marker.reached ? '#f0a04b' : '#ffffff'}
        stroke={marker.reached ? '#7a3c12' : '#6b6459'}
        strokeWidth="1.4"
      />
      <text
        x="0"
        y="0"
        dy="0.36em"
        textAnchor="middle"
        fontSize="6.6"
        fontWeight="700"
        fill={marker.reached ? '#4a2a0c' : '#4f4a44'}
      >
        {marker.checkpoint.index}
      </text>
    </g>
  )

  /* 山頂の印。登りきったら橙（旗は形で変える） */
  const summitMarker = (
    <circle
      className="climb-summit"
      cx={route.end.x}
      cy={route.end.y}
      r="6"
      fill={summited ? '#f0a04b' : '#ffffff'}
      stroke="#6b6459"
      strokeWidth="2"
    />
  )

  return (
    <svg
      viewBox="0 0 240 190"
      className={`h-auto w-full ${className}`}
      role="img"
      aria-label={
        `${mountain.name}の山の絵。スタートから山頂まで折り返しながら続く道の、` +
        `${percent}パーセントまで登っています。` +
        `チェックポイント${checkpoints.length}か所のうち${reachedCount}か所に着いています。` +
        `アバターは「${formatAvatarLabel(avatar)}」です`
      }
    >
      <defs>
        <linearGradient id={skyId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={theme.sky[0]} />
          <stop offset="100%" stopColor={theme.sky[1]} />
        </linearGradient>
        <linearGradient id={rockId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={theme.rock[0]} />
          <stop offset="100%" stopColor={theme.rock[1]} />
        </linearGradient>
      </defs>

      {/* ── 空 ── */}
      <rect width="240" height="190" fill={`url(#${skyId})`} />

      {/* ── 陽 ──
          富士山は朝焼け、ほかは高い空の明るみ。
          ぼかしは使わず、薄い円を重ねて広がりを出す。 */}
      <circle cx="196" cy="34" r="34" fill={theme.glow} opacity="0.35" />
      <circle cx="196" cy="34" r="20" fill={theme.glow} opacity="0.55" />
      <circle cx="196" cy="34" r="10" fill={theme.glow} opacity="0.85" />

      {/* ── 遠くの山なみ ──
          手前ほど濃く。3 枚重ねるだけで奥行きが出る。 */}
      <path d="M -10 150 L 30 104 L 62 132 L 92 100 L 124 150 Z" fill={theme.far} opacity="0.45" />
      <path d="M 96 150 L 138 108 L 168 138 L 200 96 L 240 150 L 96 150 Z" fill={theme.far} opacity="0.4" />
      <path d="M 0 152 L 44 116 L 84 152 Z" fill={theme.far} opacity="0.7" />
      <path d="M 168 152 L 214 108 L 240 152 Z" fill={theme.far} opacity="0.6" />

      {/* ── 雲の帯 ──
          高い山ほど「雲より上」を感じさせる。低山には出さない。 */}
      {mountain.theme !== 'forest' && (
        <g fill={theme.cloud} opacity="0.55">
          <ellipse cx="52" cy="118" rx="30" ry="5" />
          <ellipse cx="86" cy="124" rx="20" ry="4" />
          <ellipse cx="192" cy="112" rx="26" ry="5" />
        </g>
      )}

      {/* ── 山の本体 ── 山ごとに輪郭を変える（THEMES を参照） */}
      <path d={theme.body} fill={`url(#${rockId})`} />

      {/* 右側の面を暗くして、立体に見せる（光は左上から） */}
      <path d={theme.shadeFace} fill={theme.shade} opacity="0.55" />

      {/* 尾根すじ。本数と向きも山ごとに変える（富士山は山頂から放射状）。 */}
      <g stroke={theme.ridge} strokeWidth="1.5" fill="none" opacity="0.5" strokeLinecap="round">
        {theme.ridgeLines.map((line) => (
          <path key={line} d={line} />
        ))}
      </g>

      {/* ── 雪をかぶった山頂 ── */}
      {theme.snow && theme.snowCap && <path d={theme.snowCap} fill={theme.snow} />}

      {/* ── 森の帯（低山だけ） ── */}
      {theme.forest && theme.forestBand && (
        <path d={theme.forestBand} fill={theme.forest} opacity="0.55" />
      )}

      {/* ── 山にかかる雲（高い山だけ） ── */}
      {mountain.theme !== 'forest' && (
        <g fill={theme.cloud} opacity="0.3">
          <ellipse cx="196" cy="134" rx="34" ry="6" />
          <ellipse cx="222" cy="146" rx="22" ry="5" />
        </g>
      )}

      {/* ── ふもとの地面 ── */}
      <rect x="0" y="174" width="240" height="16" fill="#e7e2d8" />
      <path d="M 0 174 Q 60 170 120 174 T 240 174 L 240 178 L 0 178 Z" fill="#d8d2c4" opacity="0.7" />

      {/* ── 手前の草地・岩 ── */}
      <path
        d="M 0 182 Q 24 176 48 182 T 96 182 T 144 181 T 192 183 T 240 181 L 240 190 L 0 190 Z"
        fill={theme.forest ?? theme.far}
        opacity="0.35"
      />
      <ellipse cx="206" cy="184" rx="12" ry="4" fill="#c8c1b0" opacity="0.5" />
      <ellipse cx="20" cy="186" rx="9" ry="3" fill="#c8c1b0" opacity="0.45" />

      {/* ── 登る道（まだのところ） ──
          点線にして「これから」を表す。
          下に薄い影を敷く。雪の上（白の上）でも道の位置が分かるようにするため。 */}
      <path
        d={route.d}
        fill="none"
        stroke="#4a4238"
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.22"
      />
      <path
        d={route.d}
        fill="none"
        stroke="#ffffff"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeDasharray="6 5"
        opacity="0.95"
      />

      {/* ── 登った道 ──
          実線にして「歩いた」ことを表す。点線と実線という **形の違い**でも分かる。

          ── 塗る長さの決め方 ──────────────────────
          `pathLength` で道の長さを 100 として数え直し、
          進み具合のぶんだけ線を引く。アバターも同じ道の同じ割合に立つので、
          **線の先とアバターの足元が必ず一致する**。

          ── 白でふちどる理由 ──────────────────────
          山の岩の色に対して、橙の線は最小 1.70 しか差がない（実測）。
          図形は 3:1 必要なので、下に白い線を敷いてふちどる。 */}
      <path
        className="climb-route"
        d={route.d}
        pathLength={100}
        strokeDasharray="100"
        style={drawnStyle}
        fill="none"
        stroke="#ffffff"
        strokeWidth="9"
        strokeLinecap="round"
      />
      <path
        className="climb-route"
        d={route.d}
        pathLength={100}
        strokeDasharray="100"
        style={drawnStyle}
        fill="none"
        stroke="#f0a04b"
        strokeWidth="5"
        strokeLinecap="round"
      />

      {/* ── 足元の目印（いま着く／着いたばかり）── 人物の下に描く */}
      {markers.filter((marker) => marker.near).map(renderMarker)}
      {summitNear && summitMarker}

      {/* ── スタート ── */}
      <circle cx={route.start.x} cy={route.start.y} r="4.6" fill="#ffffff" stroke="#6b6459" strokeWidth="1.8" />
      <text
        x={route.start.x}
        y="185.5"
        textAnchor="middle"
        fontSize="7"
        fontWeight="700"
        fill="#4f4a44"
      >
        スタート
      </text>

      {/* ── 山頂 ── 登りきったら旗を立てる（色ではなく形で変える）。
          印と文字は、人物より上に描く（下の「これからの目印」を参照） */}

      {/* 今日この山頂に着いたときだけ、光を一度広げる（保存しない） */}
      {summited && celebrate && phase === 'done' && (
        <g
          className="climb-burst-anim"
          stroke="#f0a04b"
          strokeWidth="1.6"
          strokeLinecap="round"
        >
          {Array.from({ length: 8 }, (_, i) => {
            const angle = (i / 8) * Math.PI * 2
            return (
              <line
                key={i}
                x1={route.end.x + Math.cos(angle) * 9}
                y1={route.end.y + Math.sin(angle) * 9}
                x2={route.end.x + Math.cos(angle) * 15}
                y2={route.end.y + Math.sin(angle) * 15}
              />
            )
          })}
        </g>
      )}

      {/* 旗はアバターが山頂に着いてから立てる（歩いている途中に立つと順番が逆に見える） */}
      {summited && phase === 'done' && (
        <g className="climb-flag-anim">
          <rect x={route.end.x - 1} y={route.end.y - 20} width="2" height="18" fill="#6b6459" />
          {/* 旗の布は空の上に描かれる。柱と同じ濃い色で縁取って形を出す
              （縁取りと空の差は 4.67）。 */}
          <path
            d={`M ${route.end.x + 1} ${route.end.y - 19} L ${route.end.x + 16} ${route.end.y - 14} L ${route.end.x + 1} ${route.end.y - 9} Z`}
            fill="#f0a04b"
            stroke="#6b6459"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </g>
      )}

      {/* ── いまいるところ（アバター） ──
          原点（0, 0）を足元にして、そこから道に沿って動かす。
          こうすると「道に沿わせる指定」と「控えの位置指定」の
          どちらでも、足元が道の上に乗る。
          足元の小さな点が、道の上の正確な位置。 */}
      <g className="climb-marker climb-avatar" style={placeOnRoute(route, shownRate)}>
        <circle cx="0" cy="0" r="2.2" fill="#c8621f" stroke="#ffffff" strokeWidth="1.1" />
        <g transform={`scale(${here.facing * AVATAR_SCALE} ${AVATAR_SCALE})`}>
          <ClimberFigure avatarId={avatarId} walking={phase === 'walking'} />
        </g>
      </g>

      {/* ── これから向かう目印・通り過ぎた目印 ──
          人物より上に描く。下の段を歩いているとき、上の段の目印が頭に隠れないように。 */}
      {markers.filter((marker) => !marker.near).map(renderMarker)}
      {!summitNear && summitMarker}

      <text
        x={route.end.x - 12}
        y={route.end.y - 6}
        textAnchor="end"
        fontSize="7"
        fontWeight="700"
        fill="#3a342c"
        stroke="#ffffff"
        strokeWidth="2.4"
        strokeLinejoin="round"
        paintOrder="stroke"
      >
        山頂 {formatMeters(mountain.elevation)}
      </text>

      {/* ── 高さの吹き出し ── いちばん上。人物と同じ道の同じ場所から、目印をよけてずらす。
          人物と同じ名前（`climb-marker climb-avatar`）を持たせ、同じ速さで一緒にすべらせる。 */}
      {!summited && (
        <g
          className="climb-marker climb-avatar climb-avatar-bubble"
          style={placeOnRoute(route, shownRate)}
        >
          <g transform={`translate(${bubbleOffset.dx} ${bubbleOffset.dy})`}>
            <rect
              x={-bubbleW / 2}
              y="-6.5"
              width={bubbleW}
              height="13"
              rx="6.5"
              fill="#ffffff"
              stroke="#d9823f"
              strokeWidth="1.2"
            />
            <text
              x="0"
              y="0"
              dy="0.35em"
              textAnchor="middle"
              fontSize="7.4"
              fontWeight="700"
              fill="#9a3f17"
            >
              {bubbleText}
            </text>
          </g>
        </g>
      )}
    </svg>
  )
}

/**
 * カード用の小さな山の絵。
 *
 * ── なぜ本体と分けるか ──────────────────────────
 * 段階をえらぶ画面では山を 3 つ並べる。
 * そこに本体（道・アバター・旗）をそのまま 3 つ描くと、
 *
 *   1. 描くものが 3 倍になって重い（§ 動きは控えめに）
 *   2. 道の要素が画面に 6 本できて、「いまどこにいるか」が
 *      かえって読み取りにくくなる
 *
 * カードには **進み具合バーと数字**が別に出ているので、
 * 絵は「どの山か」が分かれば足りる。道とアバターは詳細画面に任せる。
 *
 * 文字で同じことを伝えているので、絵そのものは読み上げから隠す。
 */
export function MountainThumb({
  mountain,
  summited = false,
  className = '',
}: {
  mountain: Mountain
  summited?: boolean
  /** 角を丸めるなど、置き場所に合わせた見た目の調整 */
  className?: string
}) {
  const id = useId()
  const theme = THEMES[mountain.theme]
  const skyId = `${id}-thumb-sky`
  const rockId = `${id}-thumb-rock`

  return (
    <svg
      viewBox="0 0 240 110"
      className={`h-auto w-full ${className}`}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={skyId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={theme.sky[0]} />
          <stop offset="100%" stopColor={theme.sky[1]} />
        </linearGradient>
        <linearGradient id={rockId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={theme.rock[0]} />
          <stop offset="100%" stopColor={theme.rock[1]} />
        </linearGradient>
      </defs>

      <rect width="240" height="110" fill={`url(#${skyId})`} />

      <circle cx="200" cy="24" r="20" fill={theme.glow} opacity="0.4" />
      <circle cx="200" cy="24" r="9" fill={theme.glow} opacity="0.8" />

      {/* 奥の山なみ */}
      <path d="M -6 92 L 34 58 L 70 92 Z" fill={theme.far} opacity="0.6" />
      <path d="M 160 92 L 208 52 L 246 92 Z" fill={theme.far} opacity="0.5" />

      {/* 主役の山。**山ごとに形が違う**（THEMES の thumbBody）。 */}
      <path d={theme.thumbBody} fill={`url(#${rockId})`} />
      <path d={theme.thumbShade} fill={theme.shade} opacity="0.5" />

      {theme.snow && theme.thumbSnow && <path d={theme.thumbSnow} fill={theme.snow} />}

      {theme.forest && theme.thumbForest && (
        <path d={theme.thumbForest} fill={theme.forest} opacity="0.55" />
      )}

      <rect x="0" y="96" width="240" height="14" fill="#e7e2d8" />

      {/* 登りきった山には旗を立てる（色ではなく形で違いを出す）。 */}
      {summited && (
        <g>
          <rect x="119" y="0" width="2" height="18" fill="#6b6459" />
          <path
            d="M 121 1 L 136 6 L 121 11 Z"
            fill="#f0a04b"
            stroke="#6b6459"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </g>
      )}
    </svg>
  )
}
