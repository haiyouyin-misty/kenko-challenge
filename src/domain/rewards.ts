/**
 * ご褒美。
 *
 * 2026-08-05 に家族共有機能を廃止したため、
 * ご褒美は **本人が自分で決めるもの** だけになった。
 * 「誰が設定したか」「参加を承諾したか」という概念は無い。
 */

import type { Reward } from './types'

/** 最初から使える初期のご褒美（オンボーディング時に作成する） */
export const DEFAULT_REWARDS: readonly Pick<
  Reward,
  'title' | 'requiredPoints' | 'description'
>[] = [
  { title: 'ちょっとしたご褒美', requiredPoints: 100, description: '好きな飲みものやお菓子など' },
  { title: '欲しかった小物', requiredPoints: 300, description: '前から気になっていたもの' },
  { title: '映画・お出かけ', requiredPoints: 500, description: '行きたかった場所へ' },
  { title: '特別なご褒美', requiredPoints: 1000, description: '自分へのごほうび' },
] as const

/** まだ受け取っていないご褒美か */
export function isRewardActive(reward: Reward): boolean {
  return !reward.redeemed
}

/** 画面に出す対象を、必要ポイントの少ない順に返す */
export function getActiveRewards(rewards: readonly Reward[]): Reward[] {
  return [...rewards]
    .filter(isRewardActive)
    .sort((a, b) => a.requiredPoints - b.requiredPoints)
}

export function isRewardAchieved(reward: Reward, totalPoints: number): boolean {
  return totalPoints >= reward.requiredPoints
}

export interface RewardProgress {
  reward: Reward
  currentPoints: number
  /** あと何ポイントで届くか（達成済みなら 0） */
  remainingPoints: number
  /** 進捗（0〜1） */
  progressRate: number
  achieved: boolean
}

export function buildRewardProgress(reward: Reward, totalPoints: number): RewardProgress {
  const achieved = isRewardAchieved(reward, totalPoints)
  const remainingPoints = Math.max(0, reward.requiredPoints - totalPoints)
  const progressRate =
    reward.requiredPoints <= 0 ? 1 : Math.min(1, totalPoints / reward.requiredPoints)

  return { reward, currentPoints: totalPoints, remainingPoints, progressRate, achieved }
}

/**
 * 「次のご褒美まであと○pt」に使う、いちばん近いご褒美。
 * すべて達成済みなら null。
 */
export function getNextReward(
  rewards: readonly Reward[],
  totalPoints: number,
): Reward | null {
  const upcoming = getActiveRewards(rewards).filter(
    (reward) => !isRewardAchieved(reward, totalPoints),
  )
  return upcoming[0] ?? null
}

/** 達成したがまだ受け取っていないご褒美（お祝い表示の対象） */
export function getUnclaimedRewards(
  rewards: readonly Reward[],
  totalPoints: number,
): Reward[] {
  return getActiveRewards(rewards).filter((reward) => isRewardAchieved(reward, totalPoints))
}

/** ホームに出す一言。達成済みならお祝い、まだなら残りを示す。 */
export function formatNextRewardLabel(
  rewards: readonly Reward[],
  totalPoints: number,
): string {
  const next = getNextReward(rewards, totalPoints)
  if (!next) {
    const unclaimed = getUnclaimedRewards(rewards, totalPoints)
    if (unclaimed.length > 0) return '🎉 ご褒美達成！'
    return 'ご褒美を決めると、目標がわかりやすくなります'
  }
  const progress = buildRewardProgress(next, totalPoints)
  return `次のご褒美まで あと${progress.remainingPoints}pt`
}

/** 新しいご褒美を作るときの入力チェック */
export interface RewardDraft {
  title: string
  requiredPoints: number
  description: string
}

export function validateRewardDraft(draft: RewardDraft): string | null {
  if (draft.title.trim().length === 0) return 'ご褒美の名前を入力してください'
  if (draft.title.length > 40) return 'ご褒美の名前は40文字までにしてください'
  if (!Number.isFinite(draft.requiredPoints)) return '必要ポイントを入力してください'
  if (!Number.isInteger(draft.requiredPoints)) return '必要ポイントは整数で入力してください'
  if (draft.requiredPoints < 10) return '必要ポイントは10以上にしてください'
  if (draft.requiredPoints > 100000) return '必要ポイントが大きすぎます'
  if (draft.description.length > 200) return '説明は200文字までにしてください'
  return null
}
