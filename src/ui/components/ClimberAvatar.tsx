/**
 * 登山道を登るアバターの絵（2026-09-14）。
 *
 * ── 形の決めごと ────────────────────────────────
 * - **横向きで、斜面を登っている姿**。正面を向いて立っている絵にしない。
 *   前の足を上げ、体を少し前へ傾け、腕を振る
 * - 頭と体の割合は **おとなの比率**（頭は背の 5 分の 1 ほど）。
 *   頭を大きくすると子どもっぽくなり、分身として選びにくい
 * - 顔は点の目と小さな口だけ。似顔絵にしない
 * - 4 人は服の色だけでなく、**帽子・髪・荷物・持ち物で輪郭が違う**
 *
 * ── 山の上で見えるように ────────────────────────
 * 山は緑・青・紫・雪の白と、色がまるで違う。
 * どの山でも人の形が埋もれないよう、**白いふちどり**を付け、
 * 足元に薄い影を落として、道の上に「立っている」ように見せる。
 *
 * ── 座標 ────────────────────────────────────────
 * 足元を原点 (0, 0) に置き、上へ向かって描く（背の高さは約 63）。
 * 置く側は原点を道の上に合わせるだけでよい。右向きに描いてあり、
 * 左へ進むときは置く側で左右を反転する。
 *
 * ── 歩く動き ────────────────────────────────────
 * 手足の形を **2 通り** 用意し、歩いている間だけ交互に見せる。
 * 回転の中心を計算しないので、ずれない。
 * 動かすのは `opacity` と `transform`（上下のゆれ）だけ。
 * 止まっているときは何も動かない（CPU を使わない）。
 * 動きを減らす設定のときは、全体の指定で止まる（src/index.css）。
 *
 * すべて自前の図形。外の画像も、既存のゲームのキャラクターも使っていない。
 *
 * ── 女性版（2026-09-14）─────────────────────────
 * これまでの 4 人（男性）と **同じ骨組み・同じ手足の動き** を使い、
 * 型ごとのテーマと配色をそろえたまま、次の部品だけを足している。
 *
 *   ナチュラル … すそが垂れたつば広の帽子とリボン・低い位置のまとめ髪・
 *                首元のスカーフ・すそが少し広がる長めの上着
 *   アクティブ … サンバイザー（頭の上が開いて短い髪が見える）・えりのファスナー・
 *                タイツの上に短いパンツ
 *   カジュアル … あごまでのボブと横に流した前髪・髪留め・丸いえり・
 *                幅のあるパンツ・大きめの肩掛けかばん
 *   アウトドア … クリーム色の帯のニット帽・えり足の短い髪・ネックゲイター・
 *                タイツの上に山歩き用のスカート
 *
 * ⚠️ **男性 4 人の絵は、ご本人の判断なしに 1 本の線も変えない。**
 * 女性版の部品は、男性の id では何も描かない（`null` を返す）ようにしてあり、
 * 描いた SVG の文字列を `avatarGolden.test.tsx` で固定している。
 * 背負う荷物とストックは型ごとに共通（`avatarStyleOf`）。
 *
 * ── 男性のナチュラルとアクティブの髪（2026-12-01・ご本人の判断）──
 * 前は、ナチュラルが「肩にかかる長さ」、アクティブが「後ろで結んだ髪と赤い髪留め」で、
 * ご本人から「男性のアクティブが女性に見える」と言われた（取り違えではなく、髪型のため）。
 * 2 人とも **帽子の下からのぞく短い髪**（耳より後ろ・えり足より上で止める）にした。
 * 変えたのは髪だけで、帽子・服・荷物・手足・id・名前は前のまま。
 * 女性版 4 人と、男性のカジュアル・アウトドアは変えていない。
 */

import type { ReactNode } from 'react'
import { avatarStyleOf, type AvatarId } from '@/domain/avatar'

/** 肌の色。4 人とも同じにして、服装だけで違いを出す */
const SKIN = '#f1c7a3'
const SKIN_SHADE = '#e3ab86'
/** 耳。肌よりほんの少しだけ濃い */
const SKIN_EAR = '#e9b894'
/** ふちどりの白 */
const EDGE = '#ffffff'
/** 目・細い線 */
const INK = '#3a2d26'

interface Look {
  jacket: string
  pants: string
  shoes: string
  hair: string
  /** 脚の太さ（パンツの幅）。指定が無ければ 4.8 */
  legWidth?: number
  /** 脚の上に重ねる服（スカート・短いパンツ）の色 */
  over?: string
}

const LOOKS: Record<AvatarId, Look> = {
  natural: { jacket: '#3f8f86', pants: '#34405a', shoes: '#6b4a2e', hair: '#4a3426' },
  active: { jacket: '#3a82cc', pants: '#2f3440', shoes: '#e2654d', hair: '#3a2a20' },
  casual: { jacket: '#e0a238', pants: '#a8916f', shoes: '#6f7b8a', hair: '#6b4a36' },
  outdoor: { jacket: '#e2702a', pants: '#56663f', shoes: '#4a3a2a', hair: '#3a2c22' },
  /* 女性版。上着・靴の色は同じ型の男性版とそろえる */
  'female-natural': { jacket: '#3f8f86', pants: '#34405a', shoes: '#6b4a2e', hair: '#5a3b2c' },
  'female-active': {
    jacket: '#3a82cc',
    pants: '#2f3440',
    shoes: '#e2654d',
    hair: '#3a2a20',
    over: '#2d5f9a',
  },
  'female-casual': {
    jacket: '#e0a238',
    pants: '#a8916f',
    shoes: '#6f7b8a',
    hair: '#6b4a36',
    legWidth: 6.2,
  },
  'female-outdoor': {
    jacket: '#e2702a',
    pants: '#3b3f38',
    shoes: '#4a3a2a',
    hair: '#3a2c22',
    over: '#56663f',
  },
}

type Pts = readonly (readonly [number, number])[]

/** 手足 1 本。白いふちどりの上に、色の線を重ねる */
function Limb({ points, color, width }: { points: Pts; color: string; width: number }) {
  const value = points.map(([x, y]) => `${x},${y}`).join(' ')
  return (
    <>
      <polyline
        points={value}
        fill="none"
        stroke={EDGE}
        strokeWidth={width + 2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polyline
        points={value}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  )
}

interface Pose {
  farLeg: Pts
  farFoot: Pts
  nearLeg: Pts
  nearFoot: Pts
  farArm: Pts
  nearArm: Pts
  /** 近いほうの手の位置（ストックを持つ） */
  hand: readonly [number, number]
  /** 遠いほうの手の位置 */
  farHand: readonly [number, number]
}

/* 右足を踏み出した姿と、左足を踏み出した姿。
   坂を登るので、前の足は少し高い位置に着く。 */
const POSE_A: Pose = {
  farLeg: [
    [-1.5, -25],
    [-5, -13.5],
    [-8, -3.5],
  ],
  farFoot: [
    [-8.5, -2.4],
    [-4, -1.6],
  ],
  nearLeg: [
    [2.5, -25],
    [8.8, -15.5],
    [8.4, -6],
  ],
  nearFoot: [
    [8, -5],
    [12.6, -4.4],
  ],
  farArm: [
    [0, -42],
    [-4.6, -35.5],
    [-5.6, -29.5],
  ],
  nearArm: [
    [3.6, -42],
    [8, -36.5],
    [11.2, -33],
  ],
  hand: [11.4, -32.6],
  farHand: [-5.6, -29.2],
}

const POSE_B: Pose = {
  farLeg: [
    [-1.5, -25],
    [3.8, -15],
    [3.4, -5.5],
  ],
  farFoot: [
    [3, -4.6],
    [7.6, -4],
  ],
  nearLeg: [
    [2.5, -25],
    [0.2, -13.5],
    [-3.8, -3],
  ],
  nearFoot: [
    [-4.2, -2],
    [0.4, -1.2],
  ],
  farArm: [
    [0, -42],
    [3.6, -36],
    [7.4, -32],
  ],
  nearArm: [
    [3.6, -42],
    [-0.6, -35.6],
    [-2.6, -30],
  ],
  hand: [-2.6, -29.6],
  farHand: [7.6, -31.6],
}

function FarLimbs({ pose, look }: { pose: Pose; look: Look }) {
  return (
    <>
      <Limb points={pose.farArm} color={look.jacket} width={3.8} />
      <circle cx={pose.farHand[0]} cy={pose.farHand[1]} r="1.6" fill={SKIN_SHADE} />
      <Limb points={pose.farLeg} color={look.pants} width={look.legWidth ?? 4.8} />
      <Limb points={pose.farFoot} color={look.shoes} width={3.8} />
    </>
  )
}

function NearLimbs({
  pose,
  look,
  pole,
  overLegs,
}: {
  pose: Pose
  look: Look
  pole: boolean
  /** 脚の上・腕の下に重ねる服（スカートなど）。男性版は無し */
  overLegs?: ReactNode
}) {
  return (
    <>
      <Limb points={pose.nearLeg} color={look.pants} width={look.legWidth ?? 4.8} />
      <Limb points={pose.nearFoot} color={look.shoes} width={3.8} />
      {overLegs}
      <Limb points={pose.nearArm} color={look.jacket} width={3.8} />
      {pole && (
        // 登山用のストック。手から地面へ
        <line
          x1={pose.hand[0]}
          y1={pose.hand[1]}
          x2={pose.hand[0] + 4}
          y2={-0.5}
          stroke="#4a4f57"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
      )}
      <circle cx={pose.hand[0]} cy={pose.hand[1]} r="1.7" fill={SKIN} stroke={EDGE} strokeWidth="1" paintOrder="stroke" />
    </>
  )
}

/** 背中の荷物（体より奥に描く）。型ごとに共通（女性版も同じ荷物） */
function Pack({ avatarId }: { avatarId: AvatarId }) {
  switch (avatarStyleOf(avatarId)) {
    case 'natural':
      return (
        <path
          d="M -10.5 -44 Q -12 -31 -8 -26.5 L -2.5 -27.5 L -2.5 -45 Q -7.5 -46.5 -10.5 -44 Z"
          fill="#c8955a"
          stroke={EDGE}
          strokeWidth="2"
          strokeLinejoin="round"
          paintOrder="stroke"
        />
      )
    case 'active':
      return (
        <path
          d="M -8.5 -43 Q -9.5 -35 -6.5 -31.5 L -2.5 -32.5 L -2.5 -44 Q -6 -45 -8.5 -43 Z"
          fill="#9aa4b1"
          stroke={EDGE}
          strokeWidth="2"
          strokeLinejoin="round"
          paintOrder="stroke"
        />
      )
    case 'casual':
      return null
    case 'outdoor':
      return (
        <g stroke={EDGE} strokeWidth="2" strokeLinejoin="round" paintOrder="stroke">
          <path
            d="M -13.5 -46.5 Q -15.2 -30 -9.5 -23.5 L -2.5 -25.5 L -2.5 -46 Q -9 -48.8 -13.5 -46.5 Z"
            fill="#3d6b4f"
          />
          {/* 上に載せた寝袋。リュックの幅に収め、頭まで伸ばさない
              （長くすると、大きな絵で「肩に板を担いでいる」ように見えた） */}
          <path
            d="M -12.4 -51.4 L -6.4 -51.4 Q -4.2 -51.4 -4.2 -49.2 Q -4.2 -47 -6.4 -47 L -12.4 -47 Q -14.6 -47 -14.6 -49.2 Q -14.6 -51.4 -12.4 -51.4 Z"
            fill="#d8c7a0"
          />
          <path d="M -9.4 -51.4 L -9.4 -47" stroke="#a8946a" strokeWidth="0.9" />
        </g>
      )
  }
}

/** 髪（帽子より奥・頭より手前に出る部分） */
function HairBack({ avatarId, color }: { avatarId: AvatarId; color: string }) {
  switch (avatarId) {
    case 'natural':
      // 短い髪は頭の上に描く（HeadTop）。後ろへ垂れる髪は無い
      return null
    case 'active':
      // 短い髪は頭の上に描く（HeadTop）。後ろへ垂れる髪は無い
      return null
    case 'casual':
      return null
    case 'outdoor':
      return <path d="M -2.4 -51 Q -3 -46.4 0.4 -45.2 L 1.6 -48.4 Z" fill={color} />
    case 'female-natural':
      // 低い位置でまとめた髪（帽子のつばの下に見える）
      return (
        <>
          <path d="M -2.2 -54.2 Q -3.4 -49.6 -0.8 -47.6 L 1.4 -50 Z" fill={color} />
          <circle
            cx="-2.6"
            cy="-47.4"
            r="2.8"
            fill={color}
            stroke={EDGE}
            strokeWidth="1.2"
            paintOrder="stroke"
          />
        </>
      )
    case 'female-active':
      // あごまでの短い髪（サンバイザーの下）
      return <path d="M -2.4 -55 Q -4.6 -48.6 -1.6 -45 Q 0.6 -46.4 1.4 -48.6 Z" fill={color} />
    case 'female-casual':
      // ボブの後ろ側（頭の上の部分は HeadTop で描く）
      return (
        <path
          d="M -2.8 -55.4 Q -5.4 -49.2 -3.2 -44.4 Q -0.4 -43.6 1.6 -44.8 L 1.8 -52 Z"
          fill={color}
          stroke={EDGE}
          strokeWidth="1.4"
          strokeLinejoin="round"
          paintOrder="stroke"
        />
      )
    case 'female-outdoor':
      // えり足にかかる短い髪
      return <path d="M -2.8 -52.4 Q -4.4 -47.2 -1.6 -44.8 L 1.2 -47.4 Z" fill={color} />
  }
}

/** 頭のてっぺん（帽子か、前髪） */
function HeadTop({ avatarId, color }: { avatarId: AvatarId; color: string }) {
  switch (avatarId) {
    case 'natural':
      // つばの広い日よけ帽子と、その下からのぞく短い髪（耳より後ろ・えり足より上で止める）
      return (
        <g stroke={EDGE} strokeWidth="1.8" strokeLinejoin="round" paintOrder="stroke">
          <path d="M -2.7 -53.4 Q -3 -50.4 -2 -48.8 Q -0.6 -48.6 0 -49.6 L 0.4 -53.2 Z" fill={color} strokeWidth="1.2" />
          <path d="M -1.2 -55.4 Q -0.8 -62.2 4.4 -62.2 Q 9.6 -62.2 9.8 -55.4 Z" fill="#e7d3a7" />
          <ellipse cx="4.4" cy="-55.6" rx="10.6" ry="2.3" fill="#e7d3a7" />
          <path d="M -0.9 -57.6 L 9.5 -57.6 L 9.7 -55.9 L -1.1 -55.9 Z" fill="#9b6f45" strokeWidth="0" />
        </g>
      )
    case 'active':
      // キャップと、その下からのぞく短い髪（耳より後ろ・えり足より上で止める）
      return (
        <g stroke={EDGE} strokeWidth="1.8" strokeLinejoin="round" paintOrder="stroke">
          <path d="M -2.7 -52.8 Q -3 -50.4 -2 -48.8 Q -0.6 -48.6 0 -49.6 L 0.4 -52.6 Z" fill={color} strokeWidth="1.2" />
          <path d="M -2 -53.2 Q -1.8 -60.6 4.4 -60.6 Q 10.2 -60.2 10.4 -53.8 Z" fill="#e2654d" />
          <path d="M 8.6 -54.4 Q 13.8 -55 15 -53 Q 12.4 -52.4 8.6 -53 Z" fill="#b94a37" />
        </g>
      )
    case 'casual':
      // 前髪のある短い髪
      return (
        <path
          d="M -2.6 -50.4 Q -3.4 -58.6 4 -59 Q 10.8 -58.6 10.8 -52.6 Q 7.4 -55.6 3.2 -54.2 Q 1.2 -50.4 1.6 -46 Q -1.6 -45.6 -2.6 -50.4 Z"
          fill={color}
          stroke={EDGE}
          strokeWidth="1.8"
          strokeLinejoin="round"
          paintOrder="stroke"
        />
      )
    case 'outdoor':
      // ニット帽
      return (
        <g stroke={EDGE} strokeWidth="1.8" strokeLinejoin="round" paintOrder="stroke">
          <path d="M -2.4 -52.4 Q -2.6 -61.2 4 -61.6 Q 10.6 -61.2 10.6 -52.8 Z" fill="#c8473d" />
          <path d="M -2.6 -55 L 10.8 -55 L 10.8 -52.2 L -2.6 -52.2 Z" fill="#9e3830" />
          <circle cx="4" cy="-63" r="2" fill="#efe6d2" />
        </g>
      )
    case 'female-natural':
      // すそが少し垂れた、つば広の帽子。うしろにリボン
      return (
        <g stroke={EDGE} strokeWidth="1.8" strokeLinejoin="round" paintOrder="stroke">
          <path d="M -0.8 -60.2 L -3.8 -54.2 L -1.8 -53.8 Z" fill="#c98f7a" />
          <path d="M -0.8 -55.6 Q -0.4 -62 4.4 -62 Q 9.4 -62 9.6 -55.6 Z" fill="#e7d3a7" />
          <path
            d="M -6.6 -54.6 Q 4.4 -58.4 15.4 -54.6 Q 13.6 -52.2 10 -53.2 Q 4.4 -54.6 -1.2 -53.2 Q -4.8 -52.2 -6.6 -54.6 Z"
            fill="#e7d3a7"
          />
          <path d="M -0.6 -57.4 L 9.4 -57.4 L 9.6 -55.8 L -0.8 -55.8 Z" fill="#c98f7a" strokeWidth="0" />
        </g>
      )
    case 'female-active':
      // サンバイザー。頭の上が開いていて、横に流した短い髪が見える
      return (
        <g stroke={EDGE} strokeWidth="1.8" strokeLinejoin="round" paintOrder="stroke">
          <path
            d="M -2.4 -52.2 Q -2.8 -60.2 4.2 -59.8 Q 10.6 -59.4 10.6 -53.8 Q 7.2 -56.8 3.4 -56 Q 0.4 -55.2 -0.4 -51.4 Z"
            fill={color}
          />
          <path d="M -2.2 -55.8 L 10.4 -55.8 L 10.4 -53.6 L -2.2 -53.6 Z" fill="#e2654d" />
          <path d="M 8.8 -55 Q 14.6 -55.8 16 -53.4 Q 12.8 -52.8 8.8 -53.4 Z" fill="#b94a37" />
        </g>
      )
    case 'female-casual':
      // あごまでのボブ。前髪は横に流し、髪留めを 1 つ
      return (
        <>
          <path
            d="M -3 -49.6 Q -4.2 -59.4 4.2 -59.6 Q 11.8 -59.2 11 -52.4 Q 9 -55.8 5 -55.6 Q 2.4 -55.2 1.8 -51.8 Q 1.4 -47.8 1.8 -45 Q -1.8 -45 -3 -49.6 Z"
            fill={color}
            stroke={EDGE}
            strokeWidth="1.8"
            strokeLinejoin="round"
            paintOrder="stroke"
          />
          <rect
            x="5.4"
            y="-57.4"
            width="3.6"
            height="1.5"
            rx="0.75"
            fill="#e2654d"
            transform="rotate(-18 7.2 -56.6)"
          />
        </>
      )
    case 'female-outdoor':
      // ニット帽。帯はクリーム色（男性版は濃い赤）
      return (
        <g stroke={EDGE} strokeWidth="1.8" strokeLinejoin="round" paintOrder="stroke">
          <path d="M -2.4 -52.4 Q -2.6 -61.2 4 -61.6 Q 10.6 -61.2 10.6 -52.8 Z" fill="#c8473d" />
          <path d="M -2.6 -55 L 10.8 -55 L 10.8 -52.2 L -2.6 -52.2 Z" fill="#efe6d2" />
          <path d="M 0 -53.6 L 8.4 -53.6" stroke="#c8473d" strokeWidth="0.8" strokeDasharray="1.2 1.2" />
          <circle cx="4" cy="-63" r="2" fill="#efe6d2" />
        </g>
      )
  }
}

/** 胸まわりの飾り（服の型の違いを小さく足す） */
function Garnish({ avatarId }: { avatarId: AvatarId }) {
  switch (avatarId) {
    case 'active':
      // スポーツウェアの白い線
      return <path d="M -3.6 -37 L 7.4 -39" stroke="#ffffff" strokeWidth="1.3" strokeLinecap="round" />
    case 'casual':
      // えりもと・肩掛けのかばん
      return (
        <>
          <path d="M 1 -44.6 L 3.4 -40.6 L 5.8 -44.4 Z" fill="#ffffff" />
          <path d="M 6.2 -43.6 L -3 -29" stroke="#6b3a2c" strokeWidth="1.2" strokeLinecap="round" />
          <rect x="-6.6" y="-30.4" width="6.4" height="5" rx="1.2" fill="#9b4d3a" stroke={EDGE} strokeWidth="1.2" paintOrder="stroke" />
        </>
      )
    case 'outdoor':
      // 胸のファスナー
      return <path d="M 2.6 -44 L 3.6 -26.6" stroke="#b8561c" strokeWidth="1" strokeLinecap="round" />
    case 'natural':
      return <path d="M -4.2 -30.4 L 7.6 -31.4" stroke="#2f6f67" strokeWidth="1.2" strokeLinecap="round" />
    case 'female-natural':
      // 首元のスカーフと、腰のリボン
      return (
        <>
          <path
            d="M 0 -46.2 Q 3.8 -43.4 7.8 -45.8 L 7.6 -43.4 Q 3.8 -41 -0.2 -43.8 Z"
            fill="#efe0bf"
            stroke={EDGE}
            strokeWidth="1"
            strokeLinejoin="round"
            paintOrder="stroke"
          />
          <path d="M 0.8 -43.8 L -1.8 -38.4 L 1.4 -38.8 Z" fill="#efe0bf" />
          <path d="M -4.4 -31.6 L 8 -32.6" stroke="#2f6f67" strokeWidth="1.2" strokeLinecap="round" />
        </>
      )
    case 'female-active':
      // えりのファスナーと、スポーツウェアの白い線
      return (
        <>
          <path d="M 1.2 -45.2 L 3.8 -41.4 L 6.4 -45.2" fill="none" stroke="#ffffff" strokeWidth="1.1" strokeLinejoin="round" />
          <path d="M -3.6 -35 L 7.8 -37.2" stroke="#ffffff" strokeWidth="1.3" strokeLinecap="round" />
        </>
      )
    case 'female-casual':
      // 丸いえりと、大きめの肩掛けかばん
      return (
        <>
          <path d="M 0.6 -45 Q 3.4 -41.6 6.2 -44.8" fill="none" stroke="#ffffff" strokeWidth="1.3" strokeLinecap="round" />
          <path d="M 6 -43.8 L -2.2 -27.4" stroke="#6b3a2c" strokeWidth="1.1" strokeLinecap="round" />
          <path
            d="M -7.4 -29 L 0.8 -29 L 1.6 -21.8 L -8 -21.8 Z"
            fill="#9b4d3a"
            stroke={EDGE}
            strokeWidth="1.2"
            strokeLinejoin="round"
            paintOrder="stroke"
          />
        </>
      )
    case 'female-outdoor':
      // ネックゲイターと胸のファスナー
      return (
        <>
          <path d="M 0.2 -46.4 L 7.4 -46.4 L 7.6 -43.2 L 0 -43.2 Z" fill="#56663f" />
          <path d="M 2.8 -43 L 3.6 -26.6" stroke="#b8561c" strokeWidth="1" strokeLinecap="round" />
        </>
      )
  }
}

/**
 * 体（上着）の形。
 * 女性版のナチュラルとカジュアルは、すそが少し長く広がる上着にする（服の型の違い）。
 * ほかはこれまでと同じ形。
 */
function torsoPath(avatarId: AvatarId): string {
  switch (avatarId) {
    case 'female-natural':
      return 'M -4.6 -45 Q 2.6 -47.6 7.8 -43.2 L 9.6 -23 Q 1.4 -19.6 -6.6 -22.6 Z'
    case 'female-casual':
      return 'M -4.6 -45 Q 2.6 -47.6 7.8 -43.2 L 8.8 -24.4 Q 1.4 -20.8 -5.8 -23.6 Z'
    default:
      return 'M -4.6 -45 Q 2.6 -47.6 7.8 -43.2 L 8.4 -26.4 Q 1.4 -22.4 -5.2 -25.2 Z'
  }
}

/**
 * 脚の上・腕の下に重ねる服（女性版のアクティブとアウトドアだけ）。
 * 動いても形を変えない（すそが脚にかぶさるだけ）。
 */
function OverLegs({ avatarId, look }: { avatarId: AvatarId; look: Look }) {
  switch (avatarId) {
    case 'female-active':
      // タイツの上に短いパンツ
      return (
        <path
          d="M -5.2 -25.6 L 8.4 -26.2 L 9.8 -19.4 L 3.2 -18.8 L 1.8 -21.6 L 0.4 -18.8 L -6.4 -19.4 Z"
          fill={look.over}
          stroke={EDGE}
          strokeWidth="1.6"
          strokeLinejoin="round"
          paintOrder="stroke"
        />
      )
    case 'female-outdoor':
      // 山歩き用のスカート（ひざ上まで）
      return (
        <path
          d="M -5.2 -25.2 L 8.4 -25.8 L 11.4 -15.6 Q 2.4 -13.4 -8 -15.8 Z"
          fill={look.over}
          stroke={EDGE}
          strokeWidth="1.8"
          strokeLinejoin="round"
          paintOrder="stroke"
        />
      )
    default:
      return null
  }
}

interface FigureProps {
  avatarId: AvatarId
  /** 歩いているあいだだけ true（手足を交互に動かす） */
  walking?: boolean
  /**
   * 足元の影を描くか。
   * 選ぶ画面の大きな絵では、坂の傾きに合わせた影を置く側で描くので false にする
   * （水平な影のままだと、坂より上に灰色の雲のように浮いて見えた）。
   */
  shadow?: boolean
}

/**
 * アバター本体。足元が原点・右向き。
 * SVG の中に置く `<g>` を返す（大きさは置く側で `scale` する）。
 */
export function ClimberFigure({ avatarId, walking = false, shadow = true }: FigureProps) {
  const look = LOOKS[avatarId]
  const pole = avatarStyleOf(avatarId) === 'outdoor'
  const overLegs = <OverLegs avatarId={avatarId} look={look} />

  return (
    <g className={walking ? 'avatar-figure avatar-walking' : 'avatar-figure'}>
      {/* 足元の影。道の上に立っていることを示す */}
      {shadow && <ellipse cx="1.5" cy="0" rx="11" ry="2.6" fill="#2d2a26" opacity="0.22" />}

      <g className="avatar-bob">
        {/* ---- 奥の手足（体の後ろ） ---- */}
        <g className="avatar-pose-a">
          <FarLimbs pose={POSE_A} look={look} />
        </g>
        <g className="avatar-pose-b">
          <FarLimbs pose={POSE_B} look={look} />
        </g>

        <Pack avatarId={avatarId} />

        {/* ---- 体（少し前へ傾ける） ---- */}
        <path
          d={torsoPath(avatarId)}
          fill={look.jacket}
          stroke={EDGE}
          strokeWidth="2.2"
          strokeLinejoin="round"
          paintOrder="stroke"
        />
        <Garnish avatarId={avatarId} />

        {/* ---- 頭 ---- */}
        <rect x="1.6" y="-47.6" width="3.6" height="3.6" rx="1" fill={SKIN_SHADE} />
        <HairBack avatarId={avatarId} color={look.hair} />
        <circle cx="4.2" cy="-51" r="6.2" fill={SKIN} stroke={EDGE} strokeWidth="2" paintOrder="stroke" />
        {/* 耳。小さく、肌との差を弱くする（濃い丸にすると、大きな絵で「しみ」に見えた） */}
        <circle cx="2" cy="-50.4" r="1" fill={SKIN_EAR} />
        <HeadTop avatarId={avatarId} color={look.hair} />
        {/* 目・ほお・口（小さくしても表情がつぶれない最小限） */}
        <circle cx="7.4" cy="-51.4" r="0.95" fill={INK} />
        <ellipse cx="6.8" cy="-48.9" rx="1.4" ry="0.85" fill="#ef9f8a" opacity="0.65" />
        <path d="M 7.6 -47.4 Q 8.7 -46.7 9.6 -47.6" fill="none" stroke="#a5534a" strokeWidth="0.75" strokeLinecap="round" />

        {/* ---- 手前の手足（体の前） ---- */}
        <g className="avatar-pose-a">
          <NearLimbs pose={POSE_A} look={look} pole={pole} overLegs={overLegs} />
        </g>
        <g className="avatar-pose-b">
          <NearLimbs pose={POSE_B} look={look} pole={pole} overLegs={overLegs} />
        </g>
      </g>
    </g>
  )
}

/**
 * 選ぶ画面などに出す、アバター単体の絵。
 * 小さな坂道の上に立たせて、山に置いたときの姿が想像できるようにする。
 * 文字（型の名前）を必ず横に出すので、絵は読み上げから隠す。
 */
export function AvatarPortrait({
  avatarId,
  className = '',
}: {
  avatarId: AvatarId
  className?: string
}) {
  return (
    <svg
      viewBox="-34 -72 68 80"
      className={`h-auto w-full ${className}`}
      aria-hidden="true"
      focusable="false"
    >
      {/* 空と坂道 */}
      <rect x="-34" y="-72" width="68" height="80" fill="#e8f3ec" />
      <path d="M -34 8 L -34 4 Q 0 -1 34 -8 L 34 8 Z" fill="#9fc29a" />
      <path d="M -34 4.6 Q 0 -0.4 34 -7.4" fill="none" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" strokeDasharray="4 3" />
      {/* 足元は坂の上（x=0 で y は約 -1.5）。影も坂と同じ向きに傾ける（約 -10 度） */}
      <ellipse
        cx="1.5"
        cy="-1.3"
        rx="11"
        ry="2.4"
        fill="#2d2a26"
        opacity="0.18"
        transform="rotate(-10 1.5 -1.3)"
      />
      <g transform="translate(0 -1.4)">
        <ClimberFigure avatarId={avatarId} shadow={false} />
      </g>
    </svg>
  )
}
