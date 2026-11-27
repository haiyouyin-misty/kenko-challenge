import type { ReactNode } from 'react'

/* ==========================================================================
   画面の骨組み
   ========================================================================== */

/**
 * 画面の入れもの。
 *
 * `wide` を付けると、パソコンで横幅を広く使う（ホームのように
 * 左右 2 列に分けたい画面向け）。付けなければ読みやすい幅に収める。
 * スマートフォンでは、どちらも今までどおり 1 列。
 */
export function Screen({
  children,
  wide = false,
}: {
  children: ReactNode
  wide?: boolean
}) {
  const width = wide ? 'max-w-lg md:max-w-3xl xl:max-w-6xl' : 'max-w-lg md:max-w-2xl'
  /* `<main>` にしてある。読み上げ機能が「本文はここから」と分かるようにするため。
     1 画面に 1 つだけ置く決まりなので、`Screen` は入れ子にしない。

     `tabIndex={-1}` は **Tab の順番には入らない**。
     画面を切り替えたあと、ここへ焦点を移すためだけに付けてある
     （`src/app/App.tsx` の `FocusOnNavigate`）。
     こうしないと、リンクを押した瞬間にそのリンクが消え、
     焦点が body へ落ちて **読み上げソフトに画面が変わったことが伝わらない**。 */
  return (
    <main tabIndex={-1} className={`page safe-top pt-4 md:pt-6 ${width}`}>
      {children}
    </main>
  )
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="mb-2 text-lg font-bold text-ink-700">{children}</h2>
}

export function Card({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return <section className={`card ${className}`}>{children}</section>
}

/* ==========================================================================
   進捗バー
   ========================================================================== */

interface ProgressBarProps {
  /** 0〜1 */
  value: number
  label: string
  tone?: 'brand' | 'accent'
}

export function ProgressBar({ value, label, tone = 'brand' }: ProgressBarProps) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100)
  const fill = tone === 'accent' ? 'bg-accent-400' : 'bg-brand-500'

  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-label={label}
      className="h-3 w-full overflow-hidden rounded-full bg-ink-100"
    >
      <div className={`h-full rounded-full ${fill}`} style={{ width: `${percent}%` }} />
    </div>
  )
}

/* ==========================================================================
   選択チップ（大きなタップ領域）
   ========================================================================== */

interface ChoiceChipProps {
  selected: boolean
  onClick: () => void
  children: ReactNode
  disabled?: boolean
  /** aria-label（表示テキストだけでは意味が伝わらない場合） */
  label?: string
}

export function ChoiceChip({
  selected,
  onClick,
  children,
  disabled,
  label,
}: ChoiceChipProps) {
  // 色だけで状態を示さないよう、選ばれたものには枠線とチェック記号も付ける。
  // `min-w-0` が無いと、中身の文字幅で flex アイテムが縮まず横スクロールの原因になる。
  const base =
    'inline-flex min-h-14 min-w-0 flex-1 items-center justify-center gap-1 rounded-2xl px-2 text-center text-base font-bold transition-transform duration-100 active:scale-[0.97] disabled:opacity-50'
  const style = selected
    // 白い文字とのコントラストを 4.5:1 以上にするため brand-600 を使う
    // （brand-500 では 3.3 程度しかなく、50代の利用者には読みにくい）
    ? 'bg-brand-600 text-white ring-2 ring-brand-700'
    : 'bg-white text-ink-700 ring-2 ring-ink-200'

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      aria-label={label}
      className={`${base} ${style}`}
    >
      {selected && <span aria-hidden="true">✓</span>}
      {children}
    </button>
  )
}

/* ==========================================================================
   達成の見出し
   ========================================================================== */

// 段落の中に置くため span を使う（p の入れ子は不正な HTML になる）
export function AchievedBadge({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-brand-100 px-3 py-1 text-base font-bold text-brand-700">
      {children}
    </span>
  )
}

/* ==========================================================================
   注意書き（責めない色を使う）
   ========================================================================== */

export function GentleNotice({
  emoji,
  children,
}: {
  emoji: string
  children: ReactNode
}) {
  return (
    <p className="flex items-start gap-2 rounded-2xl bg-calm-100 px-4 py-3 text-base text-calm-700">
      <span aria-hidden="true">{emoji}</span>
      <span>{children}</span>
    </p>
  )
}
