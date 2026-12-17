import { useId, useMemo, useState } from 'react'
import { Plus, Star, Trash2 } from 'lucide-react'
import { shouldPrioritizeRest } from '@/domain/achievement'
import { formatJapaneseDateWithYear, isValidBusinessDate, todayJst } from '@/domain/date'
import type { BusinessDate } from '@/domain/date'
import {
  buildGoalProgress,
  formatCountdownLabel,
  formatGoalEncouragement,
} from '@/domain/goals'
import {
  buildActivityBreakdown,
  formatMinutes,
  summarizeActivity,
} from '@/domain/streak'
import { formatWeightChange } from '@/domain/weight'
import {
  GOAL_EVENT_TYPE_EMOJI,
  GOAL_EVENT_TYPE_LABELS,
  type GoalEvent,
  type GoalEventType,
} from '@/domain/types'
import { localRepository } from '@/data/localRepository'
import { createId, nowIso } from '@/data/ids'
import { Card, ChoiceChip, Screen, SectionTitle } from '../components/primitives'
import { useAppData } from '../state/appData'
import { failureMessage } from '../state/failureMessage'

/** 選べる種類。結婚式は件数が多くないため、その他にまとめず残す。 */
const GOAL_TYPES: GoalEventType[] = [
  'healthCheckup',
  'fullCheckup',
  'trip',
  'birthday',
  'wedding',
  'familyEvent',
  'other',
]

/**
 * 目標日の管理。
 *
 * 「あと○kg 痩せないと間に合いません」のような不安を煽る表示はしない。
 * 積み重ねてきた事実を見せることが目的。
 */
export function GoalsScreen() {
  const { profile, goals, records, today, todayRecord, activities, reload } = useAppData()

  const [showForm, setShowForm] = useState(false)
  const [title, setTitle] = useState('健康診断')
  const [type, setType] = useState<GoalEventType>('healthCheckup')
  const [date, setDate] = useState<BusinessDate>('')
  const [error, setError] = useState<string | null>(null)
  /* 一覧側の操作（ホームに表示・削除）で失敗したときの案内。
     フォームの `error` はフォームを開いていないと見えないため分けてある。 */
  const [actionError, setActionError] = useState<string | null>(null)
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const titleId = useId()
  const dateId = useId()

  /**
   * 目標ごとの進み具合と、運動ごとの積み重ね。
   *
   * どちらも記録すべてを走査するため、毎回の描画で計算すると
   * 目標が増えるほど重くなる。記録か日付が変わったときだけ計算し直す。
   * 詳細は docs/PERFORMANCE_AUDIT.md
   */
  const goalCards = useMemo(
    () =>
      [...goals]
        .sort((a, b) => (a.date < b.date ? -1 : 1))
        .map((goal) => {
          // 運動の設定を渡さないと、本人が足した運動の日が数えられず、ホームの日数とずれる
          const progress = buildGoalProgress(goal, records, today, activities)
          return {
            goal,
            progress,
            breakdown: buildActivityBreakdown(
              summarizeActivity(records, progress.startDate, today),
            ),
          }
        }),
    [activities, goals, records, today],
  )
  // 体調が悪い日・痛みがある日・おやすみの日は、ここでも運動へ誘わない
  const needsRest = todayRecord ? shouldPrioritizeRest(todayRecord, activities) : false

  const resetForm = () => {
    setTitle('健康診断')
    setType('healthCheckup')
    setDate('')
    setError(null)
    setShowForm(false)
  }

  const handleAdd = async () => {
    if (!profile || saving) return

    const trimmed = title.trim()
    if (trimmed.length === 0) {
      setError('なんの日か入力してください')
      return
    }
    if (!isValidBusinessDate(date)) {
      setError('日付を選んでください')
      return
    }

    setSaving(true)
    try {
      await localRepository.saveGoalEvent({
        id: createId(),
        userId: profile.id,
        title: trimmed,
        date,
        type,
        memo: '',
        // 最初の 1 件は自動でメイン目標にする
        isPrimary: goals.length === 0,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      })
      await reload()
      resetForm()
    } catch (error) {
      // 失敗したときは黙って閉じない。入力した内容もそのまま残す。
      setError(failureMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleMakePrimary = async (goal: GoalEvent) => {
    if (saving) return
    setSaving(true)
    setActionError(null)
    try {
      // 変えるのは「ホームに表示」の印だけ。名前や日付は、保存庫にある最新のものを残す
      await localRepository.saveGoalEvent({ ...goal, isPrimary: true }, ['isPrimary'])
      await reload()
    } catch (error) {
      setActionError(failureMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (goalId: string) => {
    if (saving) return
    setSaving(true)
    setActionError(null)
    try {
      await localRepository.deleteGoalEvent(goalId)
      await reload()
      setConfirmingDeleteId(null)
    } catch {
      setActionError('消せませんでした。もう一度お試しください。')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Screen>
      <h1 className="mb-1 text-2xl font-bold text-ink-900">目標にする日</h1>
      <p className="mb-4 text-base text-ink-500">
        いくつでも登録できます。決めなくても記録は続けられます。
      </p>

      {actionError && (
        <p
          role="alert"
          className="mb-3 rounded-2xl bg-calm-100 px-4 py-3 text-base font-bold text-calm-700"
        >
          {actionError}
        </p>
      )}

      {/* ── 一覧 ── */}
      {goalCards.length === 0 ? (
        <Card className="mb-4">
          <p className="text-base text-ink-700">
            まだ目標の日がありません。下のボタンから追加できます。
          </p>
        </Card>
      ) : (
        <ul className="mb-4 space-y-3">
          {goalCards.map(({ goal, progress, breakdown }) => {
            const isConfirming = confirmingDeleteId === goal.id

            return (
              <li key={goal.id}>
                <Card className={goal.isPrimary ? 'border-brand-200 bg-brand-50' : ''}>
                  <div className="mb-1 flex items-baseline justify-between gap-2">
                    <h2 className="min-w-0 text-lg font-bold text-ink-900">
                      <span aria-hidden="true">{GOAL_EVENT_TYPE_EMOJI[goal.type]}</span>{' '}
                      {goal.title}
                    </h2>
                    {goal.isPrimary && (
                      <span className="shrink-0 rounded-full bg-brand-500 px-3 py-1 text-sm font-bold text-white">
                        ホームに表示中
                      </span>
                    )}
                  </div>

                  <p className="text-base text-ink-500">
                    {formatJapaneseDateWithYear(goal.date)}
                  </p>
                  <p className="mt-2 text-lg font-bold text-brand-700">
                    {formatCountdownLabel(goal, today)}
                  </p>
                  <p className="mt-1 text-base text-ink-700">
                    {formatGoalEncouragement(progress, needsRest)}
                  </p>

                  {progress.achievementDays > 0 && (
                    <>
                      <dl className="mt-3 grid grid-cols-2 gap-2 text-base">
                        <div className="rounded-2xl bg-ink-100/60 px-3 py-2">
                          <dt className="text-ink-500">積み重ねた日</dt>
                          <dd className="font-bold text-ink-900">
                            {progress.achievementDays}日
                          </dd>
                        </div>
                        <div className="rounded-2xl bg-ink-100/60 px-3 py-2">
                          <dt className="text-ink-500">1週間あたり</dt>
                          <dd className="font-bold text-ink-900">
                            {progress.averageWeeklyAchievedDays}日
                          </dd>
                        </div>
                      </dl>

                      {/* この目標を決めてからの、運動ごとの積み重ね */}
                      <dl className="mt-2 space-y-1 text-base">
                        {breakdown.map((item) => (
                          <div
                            key={item.kind}
                            className="flex items-baseline justify-between gap-2"
                          >
                            <dt className="min-w-0 text-ink-500">
                              <span aria-hidden="true">{item.emoji}</span> {item.label}
                            </dt>
                            <dd className="shrink-0 whitespace-nowrap font-bold text-ink-700">
                              {formatMinutes(item.totalMinutes)}
                            </dd>
                          </div>
                        ))}

                        {/* 体重の変化（任意）。
                            増減を評価せず、数値だけを他の指標と並べて示す。
                            体重だけで良し悪しを判断させないため、いちばん下に置く。 */}
                        {formatWeightChange(progress.weightChange) !== null && (
                          <div className="flex items-baseline justify-between gap-2">
                            <dt className="min-w-0 text-ink-500">体重の変化</dt>
                            <dd className="shrink-0 whitespace-nowrap font-bold text-ink-700">
                              {formatWeightChange(progress.weightChange)}
                            </dd>
                          </div>
                        )}
                      </dl>
                    </>
                  )}

                  <div className="mt-3 flex gap-2">
                    {!goal.isPrimary && (
                      <button
                        type="button"
                        onClick={() => void handleMakePrimary(goal)}
                        disabled={saving}
                        className="btn btn-secondary flex-1"
                      >
                        <Star size={18} aria-hidden="true" />
                        ホームに表示
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setConfirmingDeleteId(goal.id)}
                      disabled={saving}
                      aria-label={`${goal.title}を消す`}
                      className="btn btn-quiet px-4"
                    >
                      <Trash2 size={18} aria-hidden="true" />
                      消す
                    </button>
                  </div>

                  {isConfirming && (
                    <div className="mt-3 rounded-2xl bg-ink-100 p-3">
                      <p className="mb-2 text-base text-ink-900">
                        「{goal.title}」を消しますか？
                        <br />
                        毎日の記録は消えません。
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleDelete(goal.id)}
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

      {/* ── 追加 ── */}
      {showForm ? (
        <Card className="mb-6">
          <SectionTitle>目標の日を追加</SectionTitle>

          <label htmlFor={titleId} className="mb-1 block text-base text-ink-700">
            なんの日ですか？
          </label>
          <input
            id={titleId}
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={20}
            className="tap-target mb-3 w-full rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
          />

          <div className="mb-3 grid grid-cols-2 gap-2">
            {GOAL_TYPES.map((option) => (
              <ChoiceChip
                key={option}
                selected={type === option}
                onClick={() => {
                  setType(option)
                  setTitle(GOAL_EVENT_TYPE_LABELS[option])
                }}
              >
                <span aria-hidden="true">{GOAL_EVENT_TYPE_EMOJI[option]}</span>{' '}
                {GOAL_EVENT_TYPE_LABELS[option]}
              </ChoiceChip>
            ))}
          </div>

          <label htmlFor={dateId} className="mb-1 block text-base text-ink-700">
            いつですか？
          </label>
          <input
            id={dateId}
            type="date"
            value={date}
            min={todayJst()}
            onChange={(event) => setDate(event.target.value)}
            className="tap-target mb-3 w-full rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
          />

          {error && <p className="mb-2 text-base text-ink-900">{error}</p>}

          <button
            type="button"
            onClick={() => void handleAdd()}
            disabled={saving}
            className="btn btn-primary mb-2 w-full"
          >
            追加する
          </button>
          <button type="button" onClick={resetForm} className="btn btn-secondary w-full">
            やめる
          </button>
        </Card>
      ) : (
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="btn btn-secondary mb-6 w-full"
        >
          <Plus size={20} aria-hidden="true" />
          目標の日を追加する
        </button>
      )}
    </Screen>
  )
}
