import { memo, useId, useMemo, useState } from 'react'
import { buildMinuteOptions } from '@/domain/activities'
import { MAX_TARGET_MINUTES } from '@/domain/types'
import { AchievedBadge, Card, ChoiceChip, ProgressBar } from './primitives'

interface Props {
  /** どの運動かを表す id。押されたときにそのまま呼び出し側へ返す。 */
  activityId: string
  emoji: string
  title: string
  minutes: number
  /** この運動の目標時間（分）。本人が決めた値。 */
  target: number
  message: string
  achieved: boolean
  disabled?: boolean
  /**
   * 分数が変わったときに呼ぶ。
   *
   * `(minutes) => ...` ではなく **id を引数で受け取る形** にしてある。
   * こうしないと運動ごとに新しい関数が毎回作られ、`memo` が効かず、
   * 1 つ押すたびに全部の運動カードが描き直される。
   */
  onChangeMinutes: (activityId: string, minutes: number) => void
}

/**
 * 運動 1 種目の入力。
 *
 * 目標に届かなくてもゼロ扱いせず、「12 / 20分」と積み上げた分をそのまま表示する。
 * 同じ値をもう一度押すと取り消せる（押し間違いを直しやすくする）。
 *
 * 目標時間は本人が決めるので、押せる候補も目標に合わせて作る
 * （`buildMinuteOptions`）。目標そのものは必ず候補に入る。
 *
 * `memo` で包む理由は docs/PERFORMANCE_AUDIT.md 参照。
 * 1 つの運動を押したときに、他の運動カードまで描き直さないようにする。
 */
export const ActivityInput = memo(function ActivityInput({
  activityId,
  emoji,
  title,
  minutes,
  target,
  message,
  achieved,
  disabled,
  onChangeMinutes,
}: Props) {
  const [showDirectInput, setShowDirectInput] = useState(false)
  const [draft, setDraft] = useState('')
  const inputId = useId()

  const options = useMemo(() => buildMinuteOptions(target), [target])

  const handleChipClick = (value: number) => {
    // 同じ値を再度押したら取り消す
    onChangeMinutes(activityId, minutes === value ? 0 : value)
  }

  const handleDirectSubmit = () => {
    const parsed = Number(draft)
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= MAX_TARGET_MINUTES) {
      onChangeMinutes(activityId, Math.round(parsed))
      setShowDirectInput(false)
      setDraft('')
    }
  }

  return (
    <Card>
      {/* 「ダンベルトレーニング」のような長い名前でも、
          分数が押し出されたり横スクロールしたりしないようにする */}
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="min-w-0 text-lg font-bold text-ink-900">
          <span aria-hidden="true">{emoji}</span> {title}
        </h3>
        <p className="shrink-0 whitespace-nowrap text-2xl font-bold text-brand-700">
          {minutes}
          <span className="text-base font-normal text-ink-500"> / {target}分</span>
        </p>
      </div>

      <div className="mb-3">
        <ProgressBar value={minutes / target} label={`${title}の進み具合`} />
      </div>

      <p className="mb-3 text-base text-ink-700">
        {achieved ? <AchievedBadge>{message}</AchievedBadge> : message}
      </p>

      {/* 候補を 360px 幅に収める。gap を小さめにして 1 行に保つ */}
      <div className="flex gap-1.5">
        {options.map((option) => (
          <ChoiceChip
            key={option}
            selected={minutes === option}
            onClick={() => handleChipClick(option)}
            disabled={disabled}
            label={`${title} ${option}分`}
          >
            {option}分
          </ChoiceChip>
        ))}
      </div>

      {showDirectInput ? (
        <div className="mt-3 flex items-end gap-2">
          <div className="flex-1">
            <label htmlFor={inputId} className="mb-1 block text-base text-ink-700">
              分を入力
            </label>
            <input
              id={inputId}
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_TARGET_MINUTES}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              className="tap-target w-full rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
            />
          </div>
          <button
            type="button"
            onClick={handleDirectSubmit}
            disabled={disabled}
            className="btn btn-primary"
          >
            決定
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setShowDirectInput(true)}
          className="tap-target mt-2 w-full text-base font-bold text-brand-700 underline"
        >
          じぶんで入力する
        </button>
      )}
    </Card>
  )
})
