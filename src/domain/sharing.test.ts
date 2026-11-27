/**
 * 家族共有機能が完全に廃止されたことの回帰テスト。
 *
 * かつてこのファイルには「応援者に見せてよい項目だけを渡す」テストがあった。
 * 2026-08-05 に家族共有そのものを廃止したため、
 * 「共有の入口が二度と復活していないこと」を確かめる内容に置き換えた。
 *
 * 共有機能を復活させたくなった場合は、このテストを消すのではなく、
 * まず `docs/PRODUCT_SPEC.md` と `docs/PRIVACY_SECURITY.md` を更新すること。
 */

import { describe, expect, it } from 'vitest'
import * as sharing from './sharing'
import * as types from './types'
import * as rewards from './rewards'
import { evaluateBadges } from './badges'
import { createEmptyDayRecordInput } from './types'
import { makeDayRecord } from '@/test/factories'

describe('家族共有機能の廃止', () => {
  it('共有モジュールは何も公開していない', () => {
    expect(Object.keys(sharing)).toHaveLength(0)
  })

  it('共有・家族・ロールに関する型や定数が残っていない', () => {
    const forbidden = [
      'USER_ROLES',
      'DEFAULT_SHARING',
      'SHAREABLE_FIELDS',
      'SUPPORT_MESSAGE_PRESETS',
    ]
    for (const name of forbidden) {
      expect(Object.keys(types)).not.toContain(name)
    }
  })

  it('ご褒美から「誰が設定したか」の概念が消えている', () => {
    const forbidden = [
      'SUPPORTER_REWARD_SUGGESTIONS',
      'isRewardActiveForMother',
      'getPendingFamilyChallenges',
    ]
    for (const name of forbidden) {
      expect(Object.keys(rewards)).not.toContain(name)
    }
  })

  it('日々の記録に共有フラグが含まれない', () => {
    const input = createEmptyDayRecordInput('2026-08-05')
    const record = makeDayRecord('2026-08-05')
    const forbidden = [
      'sharedWith',
      'shareActivity',
      'sharePoints',
      'familyGroupId',
      'supporterId',
      'role',
    ]
    for (const key of forbidden) {
      expect(input).not.toHaveProperty(key)
      expect(record).not.toHaveProperty(key)
    }
  })

  it('バッジに家族チャレンジが残っていない', () => {
    expect(types.BADGE_IDS).not.toContain('familyChallenge')
    expect(types.BADGE_DEFINITIONS.map((badge) => badge.id)).not.toContain(
      'familyChallenge',
    )

    const earned = evaluateBadges({
      records: [makeDayRecord('2026-08-05', { walkingMinutes: 30 })],
      today: '2026-08-05',
      goals: [],
    })
    expect(earned).not.toContain('familyChallenge')
  })

  it('保存層に共有・家族・応援メッセージの入口が無い', async () => {
    const { LocalHealthRepository } = await import('@/data/localRepository')
    const repository = new LocalHealthRepository()

    const forbidden = [
      'getSharingSettings',
      'saveSharingSettings',
      'listSupportMessages',
      'saveSupportMessage',
      'getFamilyGroup',
      'saveFamilyGroup',
      'findFamilyGroupByInviteCode',
    ]
    for (const method of forbidden) {
      expect(repository).not.toHaveProperty(method)
    }
  })

  it('ID 生成に招待コードが残っていない', async () => {
    const ids = await import('@/data/ids')
    expect(Object.keys(ids)).not.toContain('createInviteCode')
    expect(Object.keys(ids)).not.toContain('normalizeInviteCode')
  })

  it('ご褒美は本人のものだけで、承諾フラグを持たない', () => {
    const reward: types.Reward = {
      id: 'reward-1',
      userId: 'user-1',
      title: 'ちょっとしたご褒美',
      requiredPoints: 100,
      description: '',
      redeemed: false,
      redeemedAt: null,
      createdAt: '2026-08-05T00:00:00.000Z',
      updatedAt: '2026-08-05T00:00:00.000Z',
    }
    expect(reward).not.toHaveProperty('acceptedByMother')
    expect(reward).not.toHaveProperty('createdByRole')
    expect(reward).not.toHaveProperty('familyGroupId')
    expect(rewards.isRewardActive(reward)).toBe(true)
  })
})
