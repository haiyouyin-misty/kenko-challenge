import { useId, useMemo, useState } from 'react'
import { Check, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import {
  BADGE_CATEGORIES,
  BADGE_CATEGORY_LABELS,
  BADGE_DEFINITIONS,
  type BadgeId,
  type Reward,
} from '@/domain/types'
import {
  buildBadgeProgressList,
  getClosestBadge,
  resolveBadgeLabel,
} from '@/domain/badges'
import { formatJapaneseDateWithYear } from '@/domain/date'
import {
  buildRewardProgress,
  formatNextRewardLabel,
  getActiveRewards,
  isRewardAchieved,
  validateRewardDraft,
} from '@/domain/rewards'
import { localRepository } from '@/data/localRepository'
import { createId, nowIso } from '@/data/ids'
import { Card, ProgressBar, Screen, SectionTitle } from '../components/primitives'
import { BadgeModal } from '../components/BadgeModal'
import { getBadgeTierPresentation, LOCKED_BADGE_CLASS } from '../badgeTier'
import { useAppData } from '../state/appData'
import { failureMessage } from '../state/failureMessage'

/** 何を書けばよいか迷わないための例。押すと入力欄に入る。 */
const SUGGESTIONS: readonly { title: string; requiredPoints: number }[] = [
  { title: '好きなケーキ', requiredPoints: 100 },
  { title: '新しい服', requiredPoints: 300 },
  { title: '温泉に行く', requiredPoints: 500 },
  { title: '旅行', requiredPoints: 1000 },
] as const

interface DraftState {
  /** 編集中のご褒美の、**開いたときの内容**。新規追加なら null。 */
  original: Reward | null
  title: string
  points: string
  description: string
}

const EMPTY_DRAFT: DraftState = {
  original: null,
  title: '',
  points: '',
  description: '',
}

export function RewardsScreen() {
  const {
    profile,
    rewards,
    badges,
    totalPoints,
    reload,
    records,
    today,
    goals,
    activities,
  } = useAppData()

  const [draft, setDraft] = useState<DraftState>(EMPTY_DRAFT)
  const [showForm, setShowForm] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /* 一覧側の操作（受け取り・取り消し・削除）で失敗したときの案内。
     入力フォームの `error` とは出す場所が違うので分けてある。 */
  const [actionError, setActionError] = useState<string | null>(null)
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  /* 一覧から押して、もう一度見ているバッジ。
   **画面の状態だけ**。保存も獲得処理も一切しない。 */
  const [replayBadgeId, setReplayBadgeId] = useState<BadgeId | null>(null)

  const titleId = useId()
  const pointsId = useId()
  const descriptionId = useId()

  const activeRewards = getActiveRewards(rewards)
  const redeemedRewards = [...rewards]
    .filter((reward) => reward.redeemed)
    .sort((a, b) => ((a.redeemedAt ?? '') < (b.redeemedAt ?? '') ? 1 : -1))
  const earnedBadgeIds = useMemo(
    () => new Set(badges.map((badge) => badge.badgeId)),
    [badges],
  )

  /* バッジの進み具合は **既存の記録から数えるだけ**。保存はしない。
     記録が増えたときだけ計算し直す。 */
  const badgeProgress = useMemo(
    () => buildBadgeProgressList({ records, today, goals, activities }, earnedBadgeIds),
    [records, today, goals, activities, earnedBadgeIds],
  )
  const badgeProgressById = useMemo(
    () => new Map(badgeProgress.map((item) => [item.badgeId, item])),
    [badgeProgress],
  )
  // 急かさないよう、次に近いバッジは 1 つだけ出す
  const closestBadge = useMemo(() => getClosestBadge(badgeProgress), [badgeProgress])

  /* もう一度見るバッジ。獲得済みのものだけを対象にする。 */
  const replayBadge = replayBadgeId
    ? (BADGE_DEFINITIONS.find((item) => item.id === replayBadgeId) ?? null)
    : null
  const replayEarnedDate = replayBadgeId
    ? (badges.find((item) => item.badgeId === replayBadgeId)?.earnedDate ?? null)
    : null

  const closeForm = () => {
    setDraft(EMPTY_DRAFT)
    setShowForm(false)
    setError(null)
  }

  const openAddForm = () => {
    setDraft(EMPTY_DRAFT)
    setError(null)
    setShowForm(true)
  }

  const openEditForm = (reward: Reward) => {
    setDraft({
      original: reward,
      title: reward.title,
      points: String(reward.requiredPoints),
      description: reward.description,
    })
    setError(null)
    setShowForm(true)
  }

  const handleSubmit = async () => {
    if (!profile || saving) return

    const candidate = {
      title: draft.title.trim(),
      requiredPoints: Number(draft.points),
      description: draft.description.trim(),
    }
    const message = validateRewardDraft(candidate)
    if (message) {
      setError(message)
      return
    }

    setSaving(true)
    try {
      const { original } = draft
      if (original) {
        /* **開いたときから変えた欄だけ** を保存する（2026-12-16）。
           いまの一覧ではなく「開いたとき」と比べる。一覧と比べると、
           入力しているあいだに別のタブで変えた欄まで、入力欄に残った古い値で戻してしまう。
           受け取りの印も渡さない（別のタブで受け取っていれば、そのまま残る）。 */
        const changed = (['title', 'requiredPoints', 'description'] as const).filter(
          (key) => candidate[key] !== original[key],
        )
        await localRepository.saveReward({ ...original, ...candidate }, changed)
      } else {
        await localRepository.saveReward({
          id: createId(),
          userId: profile.id,
          ...candidate,
          redeemed: false,
          redeemedAt: null,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        })
      }
      await reload()
      closeForm()
    } catch (error) {
      // 保存できなかったことを必ず伝える。
      // 黙って閉じないので、入力した内容はそのまま残る。
      setError(failureMessage(error))
    } finally {
      setSaving(false)
    }
  }

  /** 受け取り済みにする / 受け取りを取り消す */
  const handleSetRedeemed = async (rewardId: string, redeemed: boolean) => {
    const reward = rewards.find((item) => item.id === rewardId)
    if (!reward || saving) return

    setSaving(true)
    setActionError(null)
    try {
      await localRepository.saveReward(
        { ...reward, redeemed, redeemedAt: redeemed ? nowIso() : null },
        ['redeemed', 'redeemedAt'],
      )
      await reload()
    } catch (error) {
      // 受け取りの印が付かなかったことを伝える。
      // 黙って何も変わらないと、押し間違えたと思わせてしまう。
      setActionError(failureMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (rewardId: string) => {
    if (saving) return
    setSaving(true)
    setActionError(null)
    try {
      await localRepository.deleteReward(rewardId)
      await reload()
      setConfirmingDeleteId(null)
    } catch {
      setActionError('消せませんでした。もう一度お試しください。')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Screen wide>
      <h1 className="mb-4 text-2xl font-bold text-ink-900 md:text-3xl">ごほうび</h1>

      {/* ── ポイント ── */}
      <Card className="mb-4 border-accent-200 bg-accent-50">
        <p className="text-base text-accent-700">ためたポイント</p>
        <p className="text-4xl font-bold text-accent-600">{totalPoints}pt</p>
        <p className="mt-2 text-base font-bold text-accent-700">
          {formatNextRewardLabel(rewards, totalPoints)}
        </p>
      </Card>

      {/*
        パソコンでは左右 2 列。
          左 … ごほうび（決める・進み具合・受け取る）
          右 … バッジ（集まり具合）
        1 列のままだと縦に 3000px を超え、バッジが下端に埋もれてしまう。
        スマートフォンでは grid を使わないので、今までどおり縦 1 列。
      */}
      <div className="xl:grid xl:grid-cols-2 xl:items-start xl:gap-6">
        <div>
          {/* ── 目標にしているごほうび ── */}
          <SectionTitle>目標にしているごほうび</SectionTitle>

          {actionError && (
            <p
              role="alert"
              className="mb-3 rounded-2xl bg-calm-100 px-4 py-3 text-base font-bold text-calm-700"
            >
              {actionError}
            </p>
          )}
          {activeRewards.length === 0 ? (
            <Card className="mb-4">
              <p className="text-base text-ink-700">
                まだごほうびがありません。下のボタンから、好きなものを自由に決められます。
              </p>
            </Card>
          ) : (
            <ul className="mb-4 space-y-3">
              {activeRewards.map((reward) => {
                const progress = buildRewardProgress(reward, totalPoints)
                const achieved = isRewardAchieved(reward, totalPoints)
                const isConfirming = confirmingDeleteId === reward.id

                return (
                  <li key={reward.id}>
                    <Card className={achieved ? 'border-brand-200 bg-brand-50' : ''}>
                      <div className="mb-2 flex items-baseline justify-between gap-2">
                        <h3 className="min-w-0 text-lg font-bold text-ink-900">
                          {achieved && <span aria-hidden="true">🎉 </span>}
                          {reward.title}
                        </h3>
                        <p className="shrink-0 whitespace-nowrap text-base font-bold text-ink-700">
                          {reward.requiredPoints}pt
                        </p>
                      </div>

                      {reward.description.length > 0 && (
                        <p className="mb-2 text-base text-ink-500">
                          {reward.description}
                        </p>
                      )}

                      <ProgressBar
                        value={progress.progressRate}
                        label={`${reward.title}までの進み具合`}
                        tone="accent"
                      />

                      {/* 「いくつ持っていて、あといくつか」を数字でも必ず出す。
                      進捗バーの長さだけに意味を持たせない。 */}
                      <div className="mt-2 flex items-baseline justify-between gap-2">
                        <p className="text-base text-ink-700">
                          いま {totalPoints}pt / {reward.requiredPoints}pt
                        </p>
                        <p className="shrink-0 text-base font-bold text-accent-700">
                          {achieved
                            ? '交換できます'
                            : `あと ${progress.remainingPoints}pt`}
                        </p>
                      </div>

                      {achieved && (
                        <p className="mt-1 text-base text-brand-700">
                          <span aria-hidden="true">🎉</span>{' '}
                          受け取ったら下のボタンを押してください
                        </p>
                      )}

                      {achieved && (
                        <button
                          type="button"
                          onClick={() => void handleSetRedeemed(reward.id, true)}
                          disabled={saving}
                          className="btn btn-primary mt-3 w-full"
                        >
                          <Check size={20} aria-hidden="true" />
                          受け取りました
                        </button>
                      )}

                      {/* ── 変更・削除 ── */}
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          onClick={() => openEditForm(reward)}
                          disabled={saving}
                          aria-label={`${reward.title}を変える`}
                          className="btn btn-secondary flex-1"
                        >
                          <Pencil size={18} aria-hidden="true" />
                          変える
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingDeleteId(reward.id)}
                          disabled={saving}
                          aria-label={`${reward.title}を消す`}
                          className="btn btn-quiet px-4"
                        >
                          <Trash2 size={18} aria-hidden="true" />
                          消す
                        </button>
                      </div>

                      {isConfirming && (
                        <div className="mt-3 rounded-2xl bg-ink-100 p-3">
                          <p className="mb-2 text-base text-ink-900">
                            「{reward.title}」を消しますか？
                            <br />
                            ためたポイントは減りません。
                          </p>
                          <button
                            type="button"
                            onClick={() => void handleDelete(reward.id)}
                            disabled={saving}
                            className="btn mb-2 w-full bg-ink-700 text-white"
                          >
                            消す
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmingDeleteId(null)}
                            className="btn btn-secondary w-full"
                          >
                            やめる
                          </button>
                        </div>
                      )}
                    </Card>
                  </li>
                )
              })}
            </ul>
          )}

          {/* ── 追加・変更フォーム ── */}
          {showForm ? (
            <Card className="mb-6">
              <SectionTitle>
                {draft.original ? 'ごほうびを変える' : 'ごほうびを追加'}
              </SectionTitle>

              {draft.original === null && (
                <>
                  <p className="mb-2 text-base text-ink-700">
                    例から選ぶこともできます（あとから変えられます）
                  </p>
                  <div className="mb-4 flex flex-wrap gap-2">
                    {SUGGESTIONS.map((suggestion) => (
                      <button
                        key={suggestion.title}
                        type="button"
                        onClick={() =>
                          setDraft((previous) => ({
                            ...previous,
                            title: suggestion.title,
                            points: String(suggestion.requiredPoints),
                          }))
                        }
                        className="tap-target rounded-2xl bg-white px-4 text-base font-bold text-ink-700 ring-2 ring-ink-200"
                      >
                        {suggestion.title}
                      </button>
                    ))}
                  </div>
                </>
              )}

              <label htmlFor={titleId} className="mb-1 block text-base text-ink-700">
                なにをごほうびにしますか？
              </label>
              <input
                id={titleId}
                type="text"
                value={draft.title}
                onChange={(event) =>
                  setDraft((previous) => ({ ...previous, title: event.target.value }))
                }
                maxLength={40}
                placeholder="好きなケーキ"
                className="tap-target mb-3 w-full rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
              />

              <label htmlFor={pointsId} className="mb-1 block text-base text-ink-700">
                何ポイントで受け取りますか？
              </label>
              <input
                id={pointsId}
                type="number"
                inputMode="numeric"
                value={draft.points}
                onChange={(event) =>
                  setDraft((previous) => ({ ...previous, points: event.target.value }))
                }
                placeholder="200"
                className="tap-target mb-3 w-full rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
              />

              <label
                htmlFor={descriptionId}
                className="mb-1 block text-base text-ink-700"
              >
                ひとこと（任意）
              </label>
              <input
                id={descriptionId}
                type="text"
                value={draft.description}
                onChange={(event) =>
                  setDraft((previous) => ({
                    ...previous,
                    description: event.target.value,
                  }))
                }
                maxLength={200}
                placeholder="前から気になっていたもの"
                className="tap-target mb-3 w-full rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
              />

              {error && <p className="mb-2 text-base text-ink-900">{error}</p>}

              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={saving}
                className="btn btn-primary mb-2 w-full"
              >
                {draft.original ? 'この内容にする' : '追加する'}
              </button>
              <button
                type="button"
                onClick={closeForm}
                className="btn btn-secondary w-full"
              >
                やめる
              </button>
            </Card>
          ) : (
            <button
              type="button"
              onClick={openAddForm}
              className="btn btn-secondary mb-6 w-full"
            >
              <Plus size={20} aria-hidden="true" />
              ごほうびを追加する
            </button>
          )}

          {/* ── 受け取ったごほうび ──
          「使ってしまったもの」ではなく、
          **続けた結果として手に入れたもの** として見せる。 */}
          {redeemedRewards.length > 0 && (
            <>
              <SectionTitle>これまでに手に入れたごほうび</SectionTitle>
              <Card className="mb-3 border-accent-200 bg-accent-50">
                <p className="text-base text-accent-700">
                  続けた結果、これまでに{' '}
                  <span className="text-2xl font-bold text-accent-600">
                    {redeemedRewards.length}個
                  </span>{' '}
                  受け取りました
                </p>
              </Card>
              <ul className="mb-6 space-y-2">
                {redeemedRewards.map((reward) => (
                  <li key={reward.id}>
                    <Card>
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="min-w-0 text-base font-bold text-ink-900">
                          <span aria-hidden="true">🎁</span> {reward.title}
                        </p>
                        <p className="shrink-0 whitespace-nowrap text-base text-ink-500">
                          {reward.requiredPoints}pt
                        </p>
                      </div>
                      {reward.redeemedAt && (
                        <p className="mt-1 text-base text-ink-500">
                          {formatJapaneseDateWithYear(reward.redeemedAt.slice(0, 10))}{' '}
                          に受け取りました
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleSetRedeemed(reward.id, false)}
                        disabled={saving}
                        aria-label={`${reward.title}をもう一度目標にする`}
                        className="btn btn-quiet mt-2 w-full"
                      >
                        <RotateCcw size={18} aria-hidden="true" />
                        もう一度目標にする
                      </button>
                    </Card>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        <div>
          {/* ── バッジ ── */}
          <SectionTitle>あつめたバッジ</SectionTitle>
          <Card className="mb-6">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <p className="text-base text-ink-700">
                <span className="text-2xl font-bold text-brand-700">
                  {earnedBadgeIds.size}
                </span>{' '}
                / {BADGE_DEFINITIONS.length} 個
              </p>
              {closestBadge && (
                <p className="text-base text-ink-700">
                  次のバッジまで{' '}
                  <span className="font-bold text-accent-700">
                    {closestBadge.remainingLabel}
                  </span>
                </p>
              )}
            </div>
            <div className="mb-4">
              <ProgressBar
                value={earnedBadgeIds.size / BADGE_DEFINITIONS.length}
                label="バッジを集めた割合"
              />
            </div>

            {/* まだ 1 つも無いときは、鍵ばかりの画面が壁に見えてしまう。
            最初の 1 つがすぐ手に入ることを先に伝える。 */}
            {earnedBadgeIds.size === 0 && (
              <p className="mb-4 rounded-2xl bg-brand-50 px-4 py-3 text-base text-brand-700">
                今日の記録をつけると、さっそく最初のバッジがもらえます。
              </p>
            )}

            {/* カテゴリごとにまとめて並べる。どこまで集まったか分かりやすくする。 */}
            {BADGE_CATEGORIES.map((category) => {
              const inCategory = BADGE_DEFINITIONS.filter(
                (badge) => badge.category === category,
              )
              if (inCategory.length === 0) return null
              const earnedHere = inCategory.filter((badge) =>
                earnedBadgeIds.has(badge.id),
              ).length

              return (
                <section key={category} className="mb-5 last:mb-0">
                  <h3 className="mb-2 flex items-baseline justify-between gap-2 text-base font-bold text-ink-700">
                    <span>{BADGE_CATEGORY_LABELS[category]}</span>
                    <span className="shrink-0 text-base font-normal text-ink-500">
                      {earnedHere} / {inCategory.length}
                    </span>
                  </h3>
                  <ul className="grid grid-cols-2 gap-2">
                    {inCategory.map((badge) => {
                      const earned = earnedBadgeIds.has(badge.id)
                      const progress = badgeProgressById.get(badge.id)
                      // 運動の名前を変えていたら、バッジの表示もそれに合わせる
                      const label = resolveBadgeLabel(badge, activities)
                      const tier = getBadgeTierPresentation(badge.tier)
                      const earnedDate =
                        badges.find((item) => item.badgeId === badge.id)?.earnedDate ??
                        null

                      /* 獲得済みは押すともう一度見られる（**獲得処理は走らない**）。
                         未獲得は押せるようにせず、条件と進み具合だけを出す。 */
                      const inner = (
                        <>
                          {/* 色だけで状態を示さない。
                              獲得済みは絵文字、未獲得は鍵で形も変える。 */}
                          <p
                            className={earned ? 'text-3xl' : 'text-3xl grayscale'}
                            aria-hidden="true"
                          >
                            {earned ? badge.emoji : '🔒'}
                          </p>
                          <p className="mt-1 text-base font-bold text-ink-900">
                            {label.name}
                          </p>

                          {/* レア度は「メダル＋日本語＋英字」で、色に頼らず示す */}
                          {earned ? (
                            <p
                              className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-sm font-bold ${tier.labelClass}`}
                            >
                              <span aria-hidden="true">{tier.medal}</span>
                              {tier.fullLabel}
                            </p>
                          ) : (
                            <p className="mt-1 text-sm text-ink-500">
                              {tier.medal} {tier.fullLabel}
                            </p>
                          )}

                          {earned ? (
                            <>
                              <p className="mt-1 text-sm font-bold text-brand-700">
                                <span aria-hidden="true">✓</span> 獲得ずみ
                              </p>
                              {earnedDate && (
                                <p className="mt-0.5 text-sm text-ink-500">
                                  {formatJapaneseDateWithYear(earnedDate)}
                                </p>
                              )}
                              <p className="mt-1 text-sm text-ink-500">
                                押すと大きく見られます
                              </p>
                            </>
                          ) : (
                            <>
                              <p className="mt-1 text-sm text-ink-500">
                                {label.description}
                              </p>
                              {progress && progress.target > 1 && (
                                <div className="mt-2">
                                  <ProgressBar
                                    value={progress.current / progress.target}
                                    label={`${label.name}の進み具合`}
                                  />
                                  <p className="mt-1 text-sm font-bold text-accent-700">
                                    {progress.remainingLabel}
                                  </p>
                                </div>
                              )}
                            </>
                          )}
                        </>
                      )

                      return (
                        <li key={badge.id}>
                          {earned ? (
                            <button
                              type="button"
                              onClick={() => setReplayBadgeId(badge.id)}
                              aria-label={`${label.name}を大きく見る`}
                              className={`w-full cursor-pointer rounded-2xl p-3 text-center transition-transform hover:brightness-[0.97] active:scale-[0.98] ${tier.cardClass}`}
                            >
                              {inner}
                            </button>
                          ) : (
                            <div
                              className={`rounded-2xl p-3 text-center ${LOCKED_BADGE_CLASS}`}
                            >
                              {inner}
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )
            })}
          </Card>
        </div>
      </div>

      {/* ── もう一度見る ──
          一覧のバッジを押したときに出す。**獲得のやり直しではない。**
          画面の状態だけで動き、データには一切書き込まない。 */}
      {replayBadge && (
        <BadgeModal
          badge={replayBadge}
          mode="replay"
          earnedDate={replayEarnedDate}
          onClose={() => setReplayBadgeId(null)}
        />
      )}
    </Screen>
  )
}
