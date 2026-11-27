/**
 * 銅・銀・金の見せ方のテスト。
 *
 * ── ここで守りたいこと ──────────────────────────
 * - **色だけでレア度を判別させない**（メダル・文字・枠でも示す）
 * - 銅 → 銀 → 金 の順に、はっきり特別感が上がる
 * - 金だけが「いちばんレア」と分かる
 * - どの段階でも文字が読める（コントラストは contrast.test.ts で担保）
 * ──────────────────────────────────────────────
 */

import { describe, expect, it } from 'vitest'
import { getBadgeTierPresentation, LOCKED_BADGE_CLASS } from './badgeTier'
import { BADGE_TIERS, type BadgeTier } from '@/domain/types'

const ALL: readonly BadgeTier[] = BADGE_TIERS

describe('レア度の表し方', () => {
  it('3 段階そろっている', () => {
    expect(ALL).toEqual(['bronze', 'silver', 'gold'])
  })

  it('日本語のラベルが付く', () => {
    expect(getBadgeTierPresentation('bronze').label).toBe('銅')
    expect(getBadgeTierPresentation('silver').label).toBe('銀')
    expect(getBadgeTierPresentation('gold').label).toBe('金')
  })

  it('英字のラベルも付く', () => {
    expect(getBadgeTierPresentation('bronze').labelEn).toBe('BRONZE')
    expect(getBadgeTierPresentation('silver').labelEn).toBe('SILVER')
    expect(getBadgeTierPresentation('gold').labelEn).toBe('GOLD')
  })

  it('日本語と英字を並べた 1 行を持つ', () => {
    expect(getBadgeTierPresentation('gold').fullLabel).toBe('金 GOLD')
    expect(getBadgeTierPresentation('silver').fullLabel).toBe('銀 SILVER')
    expect(getBadgeTierPresentation('bronze').fullLabel).toBe('銅 BRONZE')
  })

  it('段階ごとに形の違うメダルを持つ', () => {
    const medals = ALL.map((tier) => getBadgeTierPresentation(tier).medal)
    expect(medals).toEqual(['🥉', '🥈', '🥇'])
    // 同じ絵柄を使い回さない（形でも見分けられるようにするため）
    expect(new Set(medals).size).toBe(3)
  })
})

/* ==========================================================================
   色だけに頼らない
   ========================================================================== */

describe('色だけでレア度を判別させない', () => {
  it('どの段階も、文字だけで読み取れる情報を持つ', () => {
    for (const tier of ALL) {
      const presentation = getBadgeTierPresentation(tier)
      expect(presentation.label.length).toBeGreaterThan(0)
      expect(presentation.labelEn.length).toBeGreaterThan(0)
      expect(presentation.medal.length).toBeGreaterThan(0)
    }
  })

  it('枠の太さでも差を付けている（金がいちばん太い）', () => {
    // 金だけ 3px。色が見えなくても手ざわりが違う。
    expect(getBadgeTierPresentation('gold').cardClass).toContain('border-[3px]')
    expect(getBadgeTierPresentation('bronze').cardClass).toContain('border-2')
    expect(getBadgeTierPresentation('silver').cardClass).toContain('border-2')
  })

  it('銀には内側の線があり、銅より上位に見える', () => {
    expect(getBadgeTierPresentation('silver').cardClass).toContain('ring')
    expect(getBadgeTierPresentation('bronze').cardClass).not.toContain('ring')
  })
})

/* ==========================================================================
   金の特別感
   ========================================================================== */

describe('金の特別感', () => {
  it('金だけ ✨ が付く', () => {
    expect(getBadgeTierPresentation('gold').showsSparkle).toBe(true)
    expect(getBadgeTierPresentation('silver').showsSparkle).toBe(false)
    expect(getBadgeTierPresentation('bronze').showsSparkle).toBe(false)
  })

  it('目立ち具合が 銅 < 銀 < 金 の順になっている', () => {
    const bronze = getBadgeTierPresentation('bronze').emphasis
    const silver = getBadgeTierPresentation('silver').emphasis
    const gold = getBadgeTierPresentation('gold').emphasis

    expect(bronze).toBeLessThan(silver)
    expect(silver).toBeLessThan(gold)
  })

  it('金でも大きさは変えない（並べたときに崩れないため）', () => {
    // 大きさに関する指定（w-/h-/text-）を段階ごとに変えていないこと
    for (const tier of ALL) {
      const card = getBadgeTierPresentation(tier).cardClass
      expect(card).not.toMatch(/\bw-\d/)
      expect(card).not.toMatch(/\bh-\d/)
      expect(card).not.toMatch(/scale-/)
    }
  })

  it('ネオンのような派手すぎる指定を使わない', () => {
    for (const tier of ALL) {
      const presentation = getBadgeTierPresentation(tier)
      const all = `${presentation.cardClass} ${presentation.emblemClass} ${presentation.labelClass}`
      expect(all).not.toContain('animate-pulse')
      expect(all).not.toContain('animate-bounce')
      expect(all).not.toContain('blur')
    }
  })
})

/* ==========================================================================
   未獲得の見せ方
   ========================================================================== */

describe('未獲得のバッジ', () => {
  it('段階の色を出さない（集めたくなる差を作る）', () => {
    expect(LOCKED_BADGE_CLASS).not.toContain('gold')
    expect(LOCKED_BADGE_CLASS).not.toContain('silver')
    expect(LOCKED_BADGE_CLASS).not.toContain('bronze')
  })

  it('条件が読めるよう、薄すぎる背景にしない', () => {
    expect(LOCKED_BADGE_CLASS).toContain('ink-')
  })
})
