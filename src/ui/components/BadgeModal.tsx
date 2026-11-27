import { useEffect, useRef } from 'react'
import { formatJapaneseDateWithYear } from '@/domain/date'
import type { BadgeDefinition } from '@/domain/types'
import { getBadgeTierPresentation } from '../badgeTier'

/**
 * バッジを大きく見せる画面。
 *
 * ── 2 つの使い方 ────────────────────────────────
 * `mode="earned"` … いま獲得した瞬間のお祝い
 * `mode="replay"` … 一覧から押して、もう一度見る（**獲得処理は走らない**）
 *
 * 見た目は共通で、見出しだけ変える。
 * 同じ画面を 2 つ別々に作らないための作り。
 * ──────────────────────────────────────────────
 *
 * ⚠️ スクロールについて
 * この画面を出しているあいだも **body の overflow を触らない**。
 * 過去に `body` の overflow / overscroll-behavior をいじって、
 * Windows で縦スクロールが効かなくなった事故がある。
 * 背面が少し動いても実害は無いので、確実さを優先する。
 * 詳細は src/index.css の注意書きを参照。
 */
interface Props {
  badge: BadgeDefinition
  mode: 'earned' | 'replay'
  /** 獲得した日（分かるときだけ） */
  earnedDate?: string | null
  /** 何個中の何個目か（続けて出すときだけ） */
  position?: { index: number; total: number }
  onClose: () => void
}

export function BadgeModal({ badge, mode, earnedDate, position, onClose }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const tier = getBadgeTierPresentation(badge.tier)

  /* Esc で閉じられるようにする。
     開いたら「とじる」に focus を移し、閉じたら元の場所へ戻す。

     Tab はこの中から出さない（focus trap）。
     出られると、背後の見えないボタンに focus が移ってしまい、
     Enter を押したときに何が起きるか分からなくなる。 */
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    closeButtonRef.current?.focus()

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }

      if (event.key !== 'Tab') return

      const dialog = dialogRef.current
      if (!dialog) return

      const focusable = [
        ...dialog.querySelectorAll<HTMLElement>(
          'button:not([tabindex="-1"]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((element) => !element.hasAttribute('disabled'))

      if (focusable.length === 0) {
        event.preventDefault()
        return
      }

      const first = focusable[0]!
      const last = focusable[focusable.length - 1]!
      const active = document.activeElement

      // 端まで来たら反対の端へ回す。中に 1 つしか無いときはその場に留める。
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', handleKey)

    return () => {
      window.removeEventListener('keydown', handleKey)
      previouslyFocused?.focus?.()
    }
  }, [onClose])

  const isEarned = mode === 'earned'
  const headingId = `badge-modal-title-${badge.id}`

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 flex items-center justify-center px-4 py-8"
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
    >
      {/* 背景を少し暗くして、カードへ視線を集める。
          押しても閉じられるようにする（母が迷わないように）。

          読み上げからは外す（`aria-hidden`）。
          すぐ下に「とじる」ボタンがあるので、
          同じ案内が 2 つあると、どちらを押せばよいか分からなくなる。
          focus も当たらないようにしてあるので、隠しても取り残されない。
          マウスで押して閉じられることは変わらない。 */}
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        className="badge-backdrop-anim absolute inset-0 h-full w-full cursor-default bg-ink-900/50"
      />

      <div
        className={`badge-card-anim relative w-full max-w-md rounded-[var(--radius-card)] p-6 text-center md:max-w-lg md:p-8 ${tier.cardClass}`}
      >
        {/* ── 見出し ──
            獲得したときと、見直しているときで言葉を変える。 */}
        <p className={`text-base font-bold ${tier.textClass}`}>
          {isEarned ? (
            <>
              <span aria-hidden="true">🏅</span> バッジ獲得！
            </>
          ) : (
            <>
              <span aria-hidden="true">📖</span> あつめたバッジ
            </>
          )}
        </p>

        {/* 続けて出すときは「1 / 2」を添えて、あと何個あるか分かるようにする */}
        {position && position.total > 1 && (
          <p className={`mt-1 text-base ${tier.textClass}`}>
            {position.index} / {position.total} 個目
          </p>
        )}

        {/* ── バッジ本体 ── */}
        <div className="mt-4 flex justify-center">
          <div
            className={`badge-emblem-anim relative flex h-28 w-28 items-center justify-center rounded-full md:h-32 md:w-32 ${tier.emblemClass}`}
          >
            <span className="text-6xl md:text-7xl" aria-hidden="true">
              {badge.emoji}
            </span>
            {/* 金だけの、ひかえめな輝き */}
            {tier.showsSparkle && (
              <span aria-hidden="true" className="absolute -right-1 -top-1 text-2xl">
                ✨
              </span>
            )}
          </div>
        </div>

        <h2 id={headingId} className="mt-4 text-2xl font-bold text-ink-900 md:text-3xl">
          {badge.name}
        </h2>

        {/* ── レア度 ──
            色だけに頼らないよう、メダル・日本語・英字の 3 つを並べる。 */}
        <p className="mt-3 flex items-center justify-center gap-2">
          <span
            className={`inline-flex items-center gap-2 rounded-full px-4 py-1 text-base font-bold ${tier.labelClass}`}
          >
            <span aria-hidden="true">{tier.medal}</span>
            {tier.fullLabel}
          </span>
        </p>

        <p className="mt-4 text-base text-ink-700">{badge.description}</p>

        {earnedDate && (
          <p className="mt-3 text-base text-ink-500">
            獲得した日: {formatJapaneseDateWithYear(earnedDate)}
          </p>
        )}

        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          className="btn btn-primary mt-6 min-h-14 w-full text-lg"
        >
          {isEarned ? 'やった！' : 'とじる'}
        </button>
      </div>
    </div>
  )
}
