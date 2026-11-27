/**
 * 1 人分のカレンダー（2026-09-20 追加）。
 *
 * ── なぜ部品にしたか ────────────────────────────
 * カレンダーを 2 人分並べるので、**同じ部品を 2 回使う**。
 * 人ごとに別の部品を作ると、片方だけ直し忘れる。
 *
 * ── 中の id と、画面に出す名前は別物 ──────────────
 * 記録の持ち主は `personId`（`mother` / `son`）で、これは変わらない。
 * 名前（`displayName`）は表示のためだけに使う。
 * 名前を変えても、記録は 1 件も動かない。
 *
 * ── マスに何を出すかは、呼ぶ側が決める ──────────
 * 1 人目はこれまでの記録（運動・作業時間など）、
 * 2 人目はその日にしたことの合計。
 * どちらも `describeDay` で受け取るので、この部品は中身を知らない。
 */

import { useEffect, useId, useRef, useState } from 'react'
import { Pencil } from 'lucide-react'
import {
  buildCalendarMonthDays,
  CALENDAR_WEEKDAY_LABELS,
  getMonthKey,
  type BusinessDate,
} from '@/domain/date'
import { PERSON_NAME_MAX_LENGTH, type PersonId } from '@/domain/person'
import { Card } from './primitives'

/** 1 マスに出すもの */
export interface PersonDayCell {
  /** 絵文字の印（最大 3 つ。色だけに頼らないよう、読み上げは `label` に書く） */
  marks: string[]
  /**
   * 印のとなりに足す文字。**画面が広いときだけ出す**（md 以上）。
   *
   * ⚠️ 狭い画面のマスは 40px ほどしかなく、数字を並べると
   * 途中で切れて読めなくなる（360px で実測・`💪30・20・50` は 63px）。
   * 狭いときは印だけにして、**詳しくは日付を押したときの画面**で見せる。
   * 読み上げの `label` には、広い狭いに関わらず全部入れる。
   */
  detail?: string
  /** 印の下に出す短い文字（作業時間・その日の合計など） */
  note?: string
  /** 読み上げの説明。**見えているものは必ずここにも書く** */
  label: string
  /**
   * まだ先の日でも **見えているもの**（作業時間など）。
   *
   * ⚠️ 先の日は「まだ先の日です」と読み上げるが、
   * 控えを読み込むと先の日にも作業時間が出ることがある。
   * 見えているのに読み上げに入らないと、目で見ない人にだけ情報が届かない。
   */
  visibleWhenFuture?: string
}

interface Props {
  personId: PersonId
  displayName: string
  /** この日を含む月を出す */
  monthAnchor: BusinessDate
  today: BusinessDate
  describeDay: (date: BusinessDate) => PersonDayCell
  onSelectDate: (date: BusinessDate) => void
  /** 名前を変える。うまくいけば null、だめなら画面に出す文言を返す */
  onRename: (name: string) => Promise<string | null>
  /** 記録がまだ 1 件も無いときに出す言葉 */
  emptyMessage?: string | null
}

export function PersonCalendar({
  personId,
  displayName,
  monthAnchor,
  today,
  describeDay,
  onSelectDate,
  onRename,
  emptyMessage = null,
}: Props) {
  const idBase = useId()
  const headingId = `${idBase}-heading`
  const inputId = `${idBase}-name`

  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(displayName)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // 名前が外で変わったら（控えの読み込みなど）、入力欄もそろえる
  useEffect(() => {
    if (!editing) setDraft(displayName)
  }, [displayName, editing])

  // 「名前を変更」を押したら、すぐ書ける状態にする
  useEffect(() => {
    if (editing) inputRef.current?.focus()
  }, [editing])

  const monthKey = getMonthKey(monthAnchor)
  const days = buildCalendarMonthDays(monthAnchor)

  const submit = async () => {
    if (saving) return
    setSaving(true)
    const error = await onRename(draft)
    setSaving(false)
    if (error) {
      setMessage(error)
      return
    }
    setMessage(`名前を「${draft.trim()}」にしました`)
    setEditing(false)
  }

  return (
    <section aria-labelledby={headingId}>
      <Card className="mb-4 px-1 sm:px-2">
        {/* ── 名前 ──
            だれのカレンダーかを **文字で** 出す（色や並び順だけで区別させない）。
            「名前を変更」は鉛筆の絵だけにせず、言葉でも書く。 */}
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
          <h2 id={headingId} className="text-xl font-bold text-ink-900">
            {displayName}
          </h2>
          {!editing && (
            <button
              type="button"
              onClick={() => {
                setDraft(displayName)
                setMessage('')
                setEditing(true)
              }}
              className="inline-flex min-h-11 items-center gap-1 rounded-2xl px-3 text-base font-bold text-brand-700 underline"
            >
              <Pencil size={18} aria-hidden="true" />
              名前を変更
            </button>
          )}
        </div>

        {editing && (
          <div className="mb-3 rounded-2xl bg-ink-50 p-3">
            <label htmlFor={inputId} className="block text-base font-bold text-ink-900">
              名前
            </label>
            <input
              id={inputId}
              ref={inputRef}
              type="text"
              value={draft}
              maxLength={PERSON_NAME_MAX_LENGTH}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void submit()
                }
              }}
              className="mt-1 w-full rounded-2xl border-2 border-ink-200 px-3 py-2 text-base"
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void submit()}
                disabled={saving}
                className="btn btn-primary min-h-11 px-4 text-base"
              >
                保存
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraft(displayName)
                  setMessage('')
                  setEditing(false)
                }}
                className="btn btn-quiet min-h-11 px-4 text-base"
              >
                やめる
              </button>
            </div>
          </div>
        )}

        <p role="status" aria-live="polite" className="min-h-6 px-1 text-base text-brand-700">
          {message}
        </p>

        {/* ── 曜日（日曜始まり）── */}
        <div className="mb-1 grid grid-cols-7" data-testid={`calendar-weekdays-${personId}`}>
          {CALENDAR_WEEKDAY_LABELS.map((label) => (
            <div
              key={label}
              className={`py-1 text-center text-base ${
                label === '日' ? 'font-bold text-accent-700' : 'text-ink-500'
              }`}
            >
              {label}
            </div>
          ))}
        </div>

        {/* ── 日付 ── */}
        <div className="grid grid-cols-7 gap-0.5">
          {days.map((date) => {
            const inMonth = getMonthKey(date) === monthKey
            const isToday = date === today
            const isFuture = date > today
            const cell = describeDay(date)
            const dayNumber = Number(date.slice(8, 10))

            return (
              <button
                key={date}
                type="button"
                onClick={() => onSelectDate(date)}
                disabled={isFuture}
                aria-label={[
                  `${displayName} ${date.slice(5, 7)}月${dayNumber}日`,
                  isFuture
                    ? ['まだ先の日です', cell.visibleWhenFuture].filter(Boolean).join('、')
                    : cell.label,
                ].join(' ')}
                aria-current={isToday ? 'date' : undefined}
                className={[
                  'flex min-h-14 flex-col items-center justify-start rounded-xl px-0.5 py-1',
                  isFuture || !inMonth ? 'text-ink-500' : 'text-ink-900',
                  isToday ? 'bg-brand-50 ring-2 ring-brand-500' : 'active:bg-ink-100',
                  isFuture ? 'cursor-default' : '',
                ].join(' ')}
              >
                <span className={`text-base ${isToday ? 'font-bold text-brand-700' : ''}`}>
                  {dayNumber}
                </span>
                <span
                  aria-hidden="true"
                  className="w-full truncate text-center text-[0.7rem] leading-tight"
                >
                  {cell.marks.join('')}
                  {cell.detail && <span className="hidden md:inline">{cell.detail}</span>}
                </span>
                {cell.note && (
                  <span
                    aria-hidden="true"
                    className="w-full truncate text-center text-[0.8rem] font-bold leading-tight text-brand-700 tabular-nums md:text-[0.875rem]"
                  >
                    {cell.note}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {emptyMessage && (
          <p className="mt-2 px-1 text-base text-ink-700">{emptyMessage}</p>
        )}
      </Card>
    </section>
  )
}
