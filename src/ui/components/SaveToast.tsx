import { useEffect } from 'react'
import { useAppData } from '../state/appData'

const AUTO_DISMISS_MS = 3200

/**
 * 保存できたことを伝える控えめな通知。
 * 過度な演出はしない。画面下ナビの上に重ならない位置に出す。
 */
export function SaveToast() {
  const { feedback, dismissFeedback } = useAppData()

  useEffect(() => {
    if (!feedback) return
    const timer = window.setTimeout(dismissFeedback, AUTO_DISMISS_MS)
    return () => window.clearTimeout(timer)
  }, [feedback, dismissFeedback])

  if (!feedback) return null

  const returnBonusPoints = feedback.returnBonusPoints ?? 0

  return (
    <div
      role="status"
      aria-live="polite"
      className="safe-bottom pointer-events-none fixed inset-x-0 bottom-20 z-30 flex justify-center px-4"
    >
      <div className="pointer-events-auto w-full max-w-md rounded-2xl bg-brand-700 px-4 py-3 text-white shadow-lg">
        <p className="text-base font-bold">
          {feedback.message}
          {feedback.earnedPoints > 0 && (
            <span className="ml-2 rounded-full bg-white/20 px-2 py-0.5">
              +{feedback.earnedPoints}pt
            </span>
          )}
          {/* おかえりボーナスは、運動のポイントと合わせずに別に出す（2026-12-01）。
              合わせると「+15pt」になり、戻ってきたことに点が付いたと伝わりにくいため。
              ホームには、その日のあいだ残る知らせも出る（HomeScreen）。 */}
          {returnBonusPoints > 0 && (
            <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-white/20 px-2 py-0.5">
              おかえりボーナス +{returnBonusPoints}pt
            </span>
          )}
        </p>

        {/* 今日できたことの手ごたえ。1 回の保存につき 1 行だけ。 */}
        {feedback.highlight && (
          <p className="mt-1 text-base">{feedback.highlight}</p>
        )}

        {/* バッジの獲得は、これとは別に大きなお祝い画面で伝える
            （BadgeCelebration）。ここで二重に出さない。 */}
      </div>
    </div>
  )
}
