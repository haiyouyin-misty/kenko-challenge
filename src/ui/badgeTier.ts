/**
 * バッジの段階（銅・銀・金）の見せ方。
 *
 * ── 決めごと ────────────────────────────────────
 * **色だけでレア度を伝えない。** 次の 4 つを必ず組み合わせる。
 *
 *   1. 色       … 銅は暖色でマット、銀は明るく光沢、金ははっきりした金色
 *   2. メダル   … 🥉 / 🥈 / 🥇（**形が違う**ので色が見えにくくても分かる）
 *   3. 文字     … 「銅 BRONZE」「銀 SILVER」「金 GOLD」
 *   4. 枠の太さ … 銅 2px → 銀 2px + 内側の線 → 金 3px（**手ざわりが違う**）
 *
 * 金だけは「いちばんレア」とすぐ分かるように、
 * 控えめな輝き（薄い影）と ✨ を足す。
 * ただしネオンにはしない。健康アプリの落ち着きを保つ。
 *
 * 背景はどれも明るく、文字は濃い色にしてある。
 * 文字と背景のコントラストは 4.5:1 以上（`src/ui/contrast.test.ts` で担保）。
 * ──────────────────────────────────────────────
 */

import {
  BADGE_TIER_EN,
  BADGE_TIER_LABELS,
  BADGE_TIER_MEDAL,
  type BadgeTier,
} from '@/domain/types'

export interface BadgeTierPresentation {
  tier: BadgeTier
  /** 「銅」「銀」「金」 */
  label: string
  /** 「BRONZE」「SILVER」「GOLD」 */
  labelEn: string
  /** 🥉 / 🥈 / 🥇 */
  medal: string
  /** 「銅 BRONZE」のように、色に頼らず読める 1 行 */
  fullLabel: string
  /** カード全体（背景・枠） */
  cardClass: string
  /** バッジの絵文字を載せる丸 */
  emblemClass: string
  /** 段階のラベル（帯） */
  labelClass: string
  /** 見出しなどの文字色 */
  textClass: string
  /** 金だけ ✨ を出す */
  showsSparkle: boolean
  /** どれくらい目立たせるか（1〜4）。テストと説明のための目安。 */
  emphasis: number
}

const PRESENTATIONS: Record<BadgeTier, Omit<BadgeTierPresentation, 'tier'>> = {
  /* 銅: 落ち着いた暖色。マットで、装飾はいちばん控えめ。 */
  bronze: {
    label: BADGE_TIER_LABELS.bronze,
    labelEn: BADGE_TIER_EN.bronze,
    medal: BADGE_TIER_MEDAL.bronze,
    fullLabel: `${BADGE_TIER_LABELS.bronze} ${BADGE_TIER_EN.bronze}`,
    cardClass: 'border-2 border-bronze-500 bg-bronze-50',
    emblemClass: 'border-2 border-bronze-200 bg-white',
    // 白文字とのコントラストを 4.5:1 以上にするため -700 を使う
    // （bronze-500 では 4.08 で基準に届かない）
    labelClass: 'bg-bronze-700 text-white',
    textClass: 'text-bronze-700',
    showsSparkle: false,
    emphasis: 2,
  },

  /* 銀: 明るいシルバー。内側にもう 1 本線を入れて、銅より上位に見せる。 */
  silver: {
    label: BADGE_TIER_LABELS.silver,
    labelEn: BADGE_TIER_EN.silver,
    medal: BADGE_TIER_MEDAL.silver,
    fullLabel: `${BADGE_TIER_LABELS.silver} ${BADGE_TIER_EN.silver}`,
    // 内側の白い線（ring）で、うっすら光沢があるように見せる
    cardClass: 'border-2 border-silver-500 bg-silver-50 ring-2 ring-inset ring-white',
    emblemClass: 'border-2 border-silver-200 bg-white shadow-sm',
    labelClass: 'bg-silver-700 text-white',
    textClass: 'text-silver-700',
    showsSparkle: false,
    emphasis: 3,
  },

  /* 金: いちばん特別。枠を太くし、控えめな輝きと ✨ を足す。
     ただし大きさは他と同じにする（並べたときに崩れないため）。 */
  gold: {
    label: BADGE_TIER_LABELS.gold,
    labelEn: BADGE_TIER_EN.gold,
    medal: BADGE_TIER_MEDAL.gold,
    fullLabel: `${BADGE_TIER_LABELS.gold} ${BADGE_TIER_EN.gold}`,
    cardClass:
      'border-[3px] border-gold-500 bg-gold-50 ring-2 ring-inset ring-gold-200 shadow-md',
    emblemClass: 'border-[3px] border-gold-200 bg-white shadow-md',
    labelClass: 'bg-gold-700 text-white',
    textClass: 'text-gold-700',
    showsSparkle: true,
    emphasis: 4,
  },
}

export function getBadgeTierPresentation(tier: BadgeTier): BadgeTierPresentation {
  return { tier, ...PRESENTATIONS[tier] }
}

/**
 * 未獲得のバッジの見せ方。
 * 段階の色は出さず、落ち着いた灰色にする（集めたくなる差を作るため）。
 * ただし条件は読める濃さを保つ。
 */
export const LOCKED_BADGE_CLASS = 'border-2 border-ink-200 bg-ink-100/50'
