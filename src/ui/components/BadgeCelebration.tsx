import { useCallback, useEffect, useRef, useState } from 'react'
import { BADGE_DEFINITIONS, type BadgeId } from '@/domain/types'
import { useAppData } from '../state/appData'
import { BadgeModal } from './BadgeModal'

interface BadgeCelebrationProps {
  /** お祝いをすべて閉じたとき、その保存の番号（`feedback.id`）を受け取る */
  onFinished: (feedbackId: number) => void
}

/**
 * 「いま獲得した」バッジのお祝い。
 *
 * ── いつ出すか（ここがいちばん大事） ──────────────
 * 出すのは **保存した結果、新しく増えたバッジだけ**。
 *
 * `feedback.newBadges` は、記録を保存したときに
 * データ層（`runReconcile`）が「すでに持っているものを除いて」
 * 新しく足したバッジだけを返している。
 * つまり **今回の操作で初めて手に入ったもの** しか入らない。
 *
 * アプリを開いた・再読み込みした・控えから戻した、では
 * `feedback` 自体が作られないので、お祝いは出ない。
 *
 * ── 保存はしない ────────────────────────────────
 * 「もう見た」という印を IndexedDB に足したりしない。
 * 出したかどうかは、この画面が開いているあいだの記憶（React state）だけで管理する。
 * これにより **母のデータへ一切書き込まない**。
 *
 * ── 保存の知らせとの順番（2026-12-02） ─────────────
 * お祝いをすべて閉じたら `onFinished` でその保存の番号を知らせ、
 * 保存の知らせ（`SaveToast`・「+10pt」など）はそこから出る。
 * 同時に出すと、知らせがお祝いの後ろで消えてしまうため。
 * ──────────────────────────────────────────────
 */
export function BadgeCelebration({ onFinished }: BadgeCelebrationProps) {
  const { feedback, badges } = useAppData()

  /** これから順番に見せるバッジ */
  const [queue, setQueue] = useState<BadgeId[]>([])
  /** 何個中の何個目かを出すための、そのときの総数 */
  const [total, setTotal] = useState(0)
  /** いま並んでいるお祝いが、どの保存のものか（すべて閉じたら知らせる） */
  const [celebratingFeedbackId, setCelebratingFeedbackId] = useState<number | null>(null)

  /* 同じ保存結果を二度キューに入れないための目印。
     `feedback.id` は保存のたびに増える連番。 */
  const handledFeedbackId = useRef<number | null>(null)

  useEffect(() => {
    if (!feedback) return
    if (handledFeedbackId.current === feedback.id) return
    handledFeedbackId.current = feedback.id

    if (feedback.newBadges.length === 0) return

    // 同じバッジが二重に並ばないようにしておく
    const unique = [...new Set(feedback.newBadges)]
    setQueue(unique)
    setTotal(unique.length)
    setCelebratingFeedbackId(feedback.id)
  }, [feedback])

  /* 最後のお祝いを閉じたら、保存の知らせに順番を渡す */
  useEffect(() => {
    if (queue.length > 0 || celebratingFeedbackId === null) return
    onFinished(celebratingFeedbackId)
    setCelebratingFeedbackId(null)
  }, [queue, celebratingFeedbackId, onFinished])

  const handleClose = useCallback(() => {
    setQueue((previous) => previous.slice(1))
  }, [])

  const currentId = queue[0]
  if (!currentId) return null

  const badge = BADGE_DEFINITIONS.find((item) => item.id === currentId)
  if (!badge) return null

  // 獲得した日は、保存後に読み直した一覧から拾う（新しく書き込まない）
  const earnedDate = badges.find((item) => item.badgeId === currentId)?.earnedDate ?? null

  return (
    <BadgeModal
      key={currentId}
      badge={badge}
      mode="earned"
      earnedDate={earnedDate}
      position={{ index: total - queue.length + 1, total }}
      onClose={handleClose}
    />
  )
}
