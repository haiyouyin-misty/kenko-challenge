import { useEffect } from 'react'
import { useAppData } from '../state/appData'

const AUTO_DISMISS_MS = 3200

interface SaveToastProps {
  /**
   * バッジのお祝いを閉じ終えた保存の番号（`feedback.id`）。`App.tsx` の `SaveNotices` が渡す。
   *
   * 新しくバッジを取った保存では、お祝いを閉じ終えるまで **出さず、数え始めもしない**（2026-12-02）。
   * 以前は同時に出していたので、この知らせはお祝いの後ろで数えて消え、
   * お祝いの文を読んでから閉じると、もう見えなかった（`docs/VERIFICATION_TRAPS.md` 罠 15）。
   */
  celebratedFeedbackId: number | null
}

/**
 * 保存できたことを伝える控えめな通知。
 * 過度な演出はしない。画面下ナビの上に重ならない位置に出す。
 */
export function SaveToast({ celebratedFeedbackId }: SaveToastProps) {
  const { feedback, dismissFeedback } = useAppData()

  /* 新しいバッジが付いた保存は、お祝いを閉じ終えるまで待つ。
     バッジの付かない保存（取り消し・保存できなかった知らせなど）は、これまでどおりすぐ出す */
  const waitingForCelebration =
    feedback !== null &&
    feedback.newBadges.length > 0 &&
    feedback.id !== celebratedFeedbackId

  useEffect(() => {
    // 開き直すまで保存できない知らせは、読み終わる前に消さない
    if (!feedback || waitingForCelebration || feedback.needsReopen) return
    const timer = window.setTimeout(dismissFeedback, AUTO_DISMISS_MS)
    return () => window.clearTimeout(timer)
  }, [feedback, waitingForCelebration, dismissFeedback])

  if (!feedback || waitingForCelebration) return null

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

        {feedback.needsReopen && (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="btn btn-secondary mt-3 w-full"
          >
            開き直す
          </button>
        )}

        {/* バッジの獲得は、これとは別に大きなお祝い画面で伝える
            （BadgeCelebration）。ここで二重に出さない。 */}
      </div>
    </div>
  )
}
