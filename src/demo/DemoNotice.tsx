import { useEffect, useRef, useState } from 'react'
import type { DemoPreparation } from './seedDemo'

/**
 * 審査用デモの帯（2026-11-27）。画面のいちばん上に出す。
 *
 * ⚠️ 本番用のビルドには入らない（入口が別。`src/demo/main.demo.tsx`）。
 *
 * ── 伝えること ──────────────────────────────────
 * - ここに出ている記録は **すべて架空** であること
 *   （実在の人の健康の記録だと受け取られないように）
 * - 記録はこのブラウザの中だけに保存され、どこにも送られないこと
 * - いつでも最初の架空のデータに戻せること（押したあと、確かめてから戻す）
 *
 * 見た目は、アプリがすでに使っている部品だけで組んである。
 * 新しい部品を足すと、本番用の見た目のファイルまで変わってしまうため。
 */

type Phase = 'idle' | 'confirming' | 'working' | 'failed'

interface Props {
  /** 開いたときに架空のデータを用意できたか */
  preparation: DemoPreparation
  /** 架空のデータに戻す（成功したら呼び出し側で開き直す） */
  onReset: () => Promise<void>
}

export function DemoNotice({ preparation, onReset }: Props) {
  const [phase, setPhase] = useState<Phase>('idle')
  const resetButton = useRef<HTMLButtonElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const 最初 = useRef(true)

  /* 押したボタンは次の表示で消えるので、焦点の行き先を決めておく。
     消す操作の確かめでは、うっかり Enter で進まないよう「やめる」に置く。 */
  useEffect(() => {
    if (最初.current) {
      最初.current = false
      return
    }
    if (phase === 'confirming') cancelButton.current?.focus()
    if (phase === 'idle') resetButton.current?.focus()
  }, [phase])

  const handleReset = async () => {
    setPhase('working')
    try {
      await onReset()
    } catch {
      setPhase('failed')
    }
  }

  return (
    <aside aria-label="審査用デモについて" className="safe-top bg-brand-50">
      <div className="mx-auto flex w-full max-w-lg flex-col items-start gap-2 px-4 py-3 md:max-w-3xl md:flex-row md:gap-4 xl:max-w-6xl">
        <div className="min-w-0 flex-1 text-base text-brand-800">
          <p>
            <strong>審査用のデモです。</strong>表示されている記録は、すべて架空のデータです。
          </p>
          <p>記録はこのブラウザ内に保存され、アプリから外部へ自動送信されません。</p>
          {preparation === 'failed' && phase === 'idle' && (
            <p role="status" className="mt-1 font-bold">
              架空のデータを用意できませんでした。「架空のデータに戻す」を押すと、もう一度用意します。
            </p>
          )}
        </div>

        {phase === 'idle' && (
          <button
            ref={resetButton}
            type="button"
            className="btn btn-secondary shrink-0"
            onClick={() => setPhase('confirming')}
          >
            架空のデータに戻す
          </button>
        )}

        {phase === 'confirming' && (
          <div role="group" aria-label="架空のデータに戻すかの確認" className="flex flex-col gap-2">
            <p className="text-base text-brand-800">
              いまの記録を消して、最初の架空のデータに戻します。
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary" onClick={() => void handleReset()}>
                戻す
              </button>
              <button
                ref={cancelButton}
                type="button"
                className="btn btn-quiet"
                onClick={() => setPhase('idle')}
              >
                やめる
              </button>
            </div>
          </div>
        )}

        {phase === 'working' && (
          <p role="status" className="text-base font-bold text-brand-800">
            架空のデータに戻しています…
          </p>
        )}

        {phase === 'failed' && (
          <div className="flex flex-col gap-2">
            <p role="status" className="text-base font-bold text-brand-800">
              戻せませんでした。もう一度お試しください。
            </p>
            <button
              type="button"
              className="btn btn-secondary shrink-0"
              onClick={() => setPhase('confirming')}
            >
              もう一度ためす
            </button>
          </div>
        )}
      </div>
    </aside>
  )
}
