import { useId, useState } from 'react'
import { todayJst } from '@/domain/date'
import type { BusinessDate } from '@/domain/date'
import { ERROR_MESSAGES } from '@/domain/messages'
import { GOAL_EVENT_TYPE_LABELS, type GoalEventType } from '@/domain/types'
import { Card, ChoiceChip, Screen } from '../components/primitives'
import { useAppData } from '../state/appData'

const GOAL_TYPES: GoalEventType[] = [
  'healthCheckup',
  'fullCheckup',
  'trip',
  'birthday',
  'familyEvent',
  'other',
]

/**
 * 初回のセットアップ。
 * 長い説明はしない。3 画面で終わらせる。
 */
export function OnboardingScreen() {
  const { completeOnboarding } = useAppData()
  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [goalTitle, setGoalTitle] = useState('健康診断')
  const [goalType, setGoalType] = useState<GoalEventType>('healthCheckup')
  const [goalDate, setGoalDate] = useState<BusinessDate>('')
  const [submitting, setSubmitting] = useState(false)
  /* 準備に失敗したときの案内。
     ここで黙って止まると、母は最初の画面から一歩も進めない。
     何が起きたか分からないまま「壊れている」と思わせないこと。 */
  const [startError, setStartError] = useState<string | null>(null)

  const nameId = useId()
  const goalTitleId = useId()
  const goalDateId = useId()

  const trimmedName = name.trim()

  const handleStart = async () => {
    if (submitting) return
    setSubmitting(true)
    setStartError(null)
    try {
      await completeOnboarding({
        displayName: trimmedName.length > 0 ? trimmedName : 'わたし',
        goal:
          goalDate.length > 0
            ? { title: goalTitle.trim() || '大切な日', date: goalDate, type: goalType }
            : null,
        periodTrackingEnabled: false,
        createDefaultRewards: true,
      })
    } catch {
      // 技術的な言葉は出さない（CLAUDE.md §10）。
      // 入力した内容はそのまま残るので、押し直せばよいことを伝える。
      setStartError(ERROR_MESSAGES.saveFailed)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Screen>
      <div className="screen-hero flex flex-col justify-center py-8">
        {/* ── 1. 名前 ── */}
        {step === 0 && (
          <div>
            <h1 className="mb-2 text-3xl font-bold text-brand-700">健康チャレンジ</h1>
            <p className="mb-6 text-lg text-ink-700">
              毎日の小さな積み重ねを、いっしょに記録していきましょう。
            </p>

            <Card className="mb-6">
              <label htmlFor={nameId} className="mb-2 block text-lg font-bold text-ink-900">
                なんとお呼びしますか？
              </label>
              <input
                id={nameId}
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={20}
                placeholder="おかあさん"
                autoComplete="off"
                className="tap-target w-full rounded-2xl bg-white px-4 text-xl ring-2 ring-ink-200 focus:ring-brand-500"
              />
              <p className="mt-2 text-base text-ink-500">
                本名でなくて大丈夫です。この端末の中だけで使います。
              </p>
            </Card>

            <button
              type="button"
              onClick={() => setStep(1)}
              className="btn btn-primary min-h-16 w-full text-xl"
            >
              つぎへ
            </button>
          </div>
        )}

        {/* ── 2. 毎日の習慣 ── */}
        {step === 1 && (
          <div>
            <h1 className="mb-2 text-2xl font-bold text-ink-900">
              はじめは、この4つから
            </h1>
            {/* 運動は本人が決められるようになった（2026-08-18）。
                「決められたものをやらされる」印象にならないよう、
                最初の画面でそのことを伝える。 */}
            <p className="mb-6 text-base text-ink-700">
              運動の種類と時間は、あとから自由に変えられます。
              ヨガやストレッチなど、好きな運動を足すこともできます。
            </p>

            <Card className="mb-3">
              <p className="text-xl font-bold text-ink-900">
                <span aria-hidden="true">🚶</span> 1日 30分 ウォーキング
              </p>
              <p className="mt-1 text-base text-ink-700">
                30分は目安です。歩いた分だけそのまま記録されます。時間は変えられます
              </p>
            </Card>

            <Card className="mb-3">
              <p className="text-xl font-bold text-ink-900">
                <span aria-hidden="true">⭐</span> 1日 30分 トランポリン
              </p>
              <p className="mt-1 text-base text-ink-700">
                こちらも、できた分だけで大丈夫です
              </p>
            </Card>

            <Card className="mb-3">
              <p className="text-xl font-bold text-ink-900">
                <span aria-hidden="true">🏋️</span> 1日 30分 ダンベルトレーニング
              </p>
              <p className="mt-1 text-base text-ink-700">
                軽いダンベルで大丈夫です。短い時間でも記録に残ります
              </p>
            </Card>

            <Card className="mb-6">
              <p className="text-xl font-bold text-ink-900">
                <span aria-hidden="true">🍰</span> 甘いものは 1週間に2回まで
              </p>
              <p className="mt-1 text-base text-ink-700">
                食べた日も、そのまま記録するだけです
              </p>
            </Card>

            <button
              type="button"
              onClick={() => setStep(2)}
              className="btn btn-primary mb-2 min-h-16 w-full text-xl"
            >
              つぎへ
            </button>
            <button
              type="button"
              onClick={() => setStep(0)}
              className="tap-target w-full text-base font-bold text-ink-500"
            >
              もどる
            </button>
          </div>
        )}

        {/* ── 3. 目標日 ── */}
        {step === 2 && (
          <div>
            <h1 className="mb-2 text-2xl font-bold text-ink-900">
              目標にする日はありますか？
            </h1>
            <p className="mb-4 text-base text-ink-700">
              あとから変えられます。決めなくても始められます。
            </p>

            <Card className="mb-4">
              <label
                htmlFor={goalTitleId}
                className="mb-1 block text-base font-bold text-ink-900"
              >
                なんの日ですか？
              </label>
              <input
                id={goalTitleId}
                type="text"
                value={goalTitle}
                onChange={(event) => setGoalTitle(event.target.value)}
                maxLength={20}
                className="tap-target mb-3 w-full rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
              />

              <div className="mb-3 grid grid-cols-2 gap-2">
                {GOAL_TYPES.map((type) => (
                  <ChoiceChip
                    key={type}
                    selected={goalType === type}
                    onClick={() => {
                      setGoalType(type)
                      setGoalTitle(GOAL_EVENT_TYPE_LABELS[type])
                    }}
                  >
                    {GOAL_EVENT_TYPE_LABELS[type]}
                  </ChoiceChip>
                ))}
              </div>

              <label
                htmlFor={goalDateId}
                className="mb-1 block text-base font-bold text-ink-900"
              >
                いつですか？
              </label>
              <input
                id={goalDateId}
                type="date"
                value={goalDate}
                min={todayJst()}
                onChange={(event) => setGoalDate(event.target.value)}
                className="tap-target w-full rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
              />
            </Card>

            {startError && (
              <p
                role="alert"
                className="mb-3 rounded-2xl bg-calm-100 px-4 py-3 text-base font-bold text-calm-700"
              >
                {startError}
              </p>
            )}

            <button
              type="button"
              onClick={() => void handleStart()}
              disabled={submitting}
              className="btn btn-primary mb-2 min-h-16 w-full text-xl"
            >
              {submitting ? '準備しています…' : '今日から始める'}
            </button>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="tap-target w-full text-base font-bold text-ink-500"
            >
              もどる
            </button>
          </div>
        )}
      </div>
    </Screen>
  )
}
