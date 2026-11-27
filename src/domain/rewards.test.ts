import { describe, expect, it } from 'vitest'
import {
  buildRewardProgress,
  DEFAULT_REWARDS,
  formatNextRewardLabel,
  getActiveRewards,
  getNextReward,
  getUnclaimedRewards,
  isRewardAchieved,
  isRewardActive,
  validateRewardDraft,
} from './rewards'
import { makeReward } from '@/test/factories'

describe('初期のご褒美', () => {
  it('仕様どおりの4段階', () => {
    expect(DEFAULT_REWARDS.map((reward) => reward.requiredPoints)).toEqual([
      100, 300, 500, 1000,
    ])
  })
})

describe('isRewardActive', () => {
  it('まだ受け取っていないものは有効', () => {
    expect(isRewardActive(makeReward())).toBe(true)
  })

  it('受け取り済みは対象外', () => {
    expect(isRewardActive(makeReward({ redeemed: true }))).toBe(false)
  })
})

describe('getActiveRewards', () => {
  const rewards = [
    makeReward({ id: 'a', requiredPoints: 500 }),
    makeReward({ id: 'b', requiredPoints: 100 }),
    makeReward({ id: 'd', requiredPoints: 200 }),
    makeReward({ id: 'e', requiredPoints: 50, redeemed: true }),
  ]

  it('有効なものを必要ポイント順に返す', () => {
    expect(getActiveRewards(rewards).map((reward) => reward.id)).toEqual(['b', 'd', 'a'])
  })
})

describe('達成判定と進捗', () => {
  const reward = makeReward({ requiredPoints: 100 })

  it('必要ポイントに届けば達成', () => {
    expect(isRewardAchieved(reward, 99)).toBe(false)
    expect(isRewardAchieved(reward, 100)).toBe(true)
    expect(isRewardAchieved(reward, 150)).toBe(true)
  })

  it('残りポイントと進捗率を返す', () => {
    const progress = buildRewardProgress(reward, 60)
    expect(progress.remainingPoints).toBe(40)
    expect(progress.progressRate).toBeCloseTo(0.6)
    expect(progress.achieved).toBe(false)
  })

  it('達成後は残り0・進捗は1を超えない', () => {
    const progress = buildRewardProgress(reward, 250)
    expect(progress.remainingPoints).toBe(0)
    expect(progress.progressRate).toBe(1)
    expect(progress.achieved).toBe(true)
  })
})

describe('getNextReward', () => {
  const rewards = [
    makeReward({ id: 'a', requiredPoints: 100 }),
    makeReward({ id: 'b', requiredPoints: 300 }),
    makeReward({ id: 'c', requiredPoints: 500 }),
  ]

  it('まだ届いていない中でいちばん近いものを返す', () => {
    expect(getNextReward(rewards, 0)?.id).toBe('a')
    expect(getNextReward(rewards, 100)?.id).toBe('b')
    expect(getNextReward(rewards, 350)?.id).toBe('c')
  })

  it('すべて達成したら null', () => {
    expect(getNextReward(rewards, 500)).toBeNull()
  })

  it('受け取り済みのご褒美は対象にしない', () => {
    const withRedeemed = [
      ...rewards,
      makeReward({ id: 'x', requiredPoints: 50, redeemed: true }),
    ]
    expect(getNextReward(withRedeemed, 0)?.id).toBe('a')
  })
})

describe('getUnclaimedRewards', () => {
  it('達成済みのご褒美を返す', () => {
    const rewards = [
      makeReward({ id: 'a', requiredPoints: 100 }),
      makeReward({ id: 'b', requiredPoints: 300 }),
    ]
    expect(getUnclaimedRewards(rewards, 150).map((r) => r.id)).toEqual(['a'])
  })
})

describe('formatNextRewardLabel', () => {
  const rewards = [makeReward({ requiredPoints: 100 })]

  it('残りポイントを示す', () => {
    expect(formatNextRewardLabel(rewards, 40)).toBe('次のご褒美まで あと60pt')
  })

  it('達成したらお祝いにする', () => {
    expect(formatNextRewardLabel(rewards, 100)).toBe('🎉 ご褒美達成！')
  })

  it('ご褒美が無いときは設定を促す', () => {
    expect(formatNextRewardLabel([], 0)).toContain('ご褒美を決めると')
  })
})

describe('validateRewardDraft', () => {
  const base = {
    title: 'ごほうび',
    requiredPoints: 100,
    description: '',
  }

  it('正しい入力は通る', () => {
    expect(validateRewardDraft(base)).toBeNull()
  })

  it('名前が空なら案内を返す', () => {
    expect(validateRewardDraft({ ...base, title: '  ' })).toBe('ご褒美の名前を入力してください')
  })

  it('ポイントが小さすぎる・大きすぎる場合を弾く', () => {
    expect(validateRewardDraft({ ...base, requiredPoints: 5 })).not.toBeNull()
    expect(validateRewardDraft({ ...base, requiredPoints: 200000 })).not.toBeNull()
  })

  it('整数でなければ弾く', () => {
    expect(validateRewardDraft({ ...base, requiredPoints: 10.5 })).toBe(
      '必要ポイントは整数で入力してください',
    )
  })

  it('長すぎる入力を弾く', () => {
    expect(validateRewardDraft({ ...base, title: 'あ'.repeat(41) })).not.toBeNull()
    expect(validateRewardDraft({ ...base, description: 'あ'.repeat(201) })).not.toBeNull()
  })
})
