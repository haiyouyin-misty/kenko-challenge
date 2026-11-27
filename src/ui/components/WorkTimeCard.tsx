/**
 * その日の作業時間を入れるところ。
 *
 * ── 健康の記録とは別に保存する ──────────────────
 * このカードの「保存」は **作業時間だけ**を書く。
 * 運動・体調・体重・メモには一切触れない。
 *
 * 画面の下にある「この日を記録する」とは別にしてあるのは、
 * 作業時間を入れただけのつもりで、母がすでに入れた記録が
 * 書き直されることを避けるため。
 * どちらのボタンが何を保存するかも、はっきり分かれる。
 *
 * ── 入力の形 ────────────────────────────────────
 * 時間と分を選ぶだけ。分は 0 と 30 の 2 つしかない。
 * 開始時刻と終了時刻を両方入れさせるようなことはしない。
 * 母が知りたいのは「今日は何時間やったか」だけ。
 */

import { useEffect, useId, useState } from 'react'
import { Clock } from 'lucide-react'
import type { BusinessDate } from '@/domain/date'
import {
  formatWorkTime,
  MAX_WORK_MINUTES,
  splitWorkMinutes,
  toWorkMinutes,
  WORK_MINUTE_STEPS,
} from '@/domain/workTime'
import { Card, SectionTitle } from './primitives'

interface Props {
  date: BusinessDate
  /** 今日の記録か（過去の日なら説明を「この日」にする。表示だけ。2026-11-26） */
  isToday?: boolean
  /** いま保存されている分数（無ければ 0） */
  savedMinutes: number
  onSave: (date: BusinessDate, minutes: number) => Promise<string | null>
}

const MAX_HOURS = MAX_WORK_MINUTES / 60

export function WorkTimeCard({ date, isToday = true, savedMinutes, onSave }: Props) {
  const hourId = useId()
  const minuteId = useId()

  const initial = splitWorkMinutes(savedMinutes)
  const [hours, setHours] = useState(initial.hours)
  const [minutes, setMinutes] = useState(initial.minutes)
  const [notice, setNotice] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  /* 保存されている値に合わせる。
     読み込みが終わってから届くこともあるので、`savedMinutes` にも追従する。 */
  useEffect(() => {
    const next = splitWorkMinutes(savedMinutes)
    setHours(next.hours)
    setMinutes(next.minutes)
  }, [date, savedMinutes])

  /* 知らせを消すのは **日が変わったときだけ**。
     ── なぜ分けるか ──────────────────────────────
     はじめは上の effect でまとめて消していた。すると保存した直後に
     `savedMinutes` が変わり、この effect が走って
     **「保存しました」が出た瞬間に消えて**しまっていた。
     母から見れば「押したのに何も起きない」。 */
  useEffect(() => {
    setNotice(null)
  }, [date])

  const pending = toWorkMinutes(hours, minutes)
  const changed = pending !== savedMinutes

  const handleSave = async () => {
    setSaving(true)
    setNotice(null)
    const error = await onSave(date, pending)
    setSaving(false)
    setNotice(
      error ??
        (pending > 0 ? `作業時間を ${formatWorkTime(pending)} で保存しました` : '作業時間を消しました'),
    )
  }

  return (
    <Card className="mb-4">
      <SectionTitle>
        <span className="inline-flex items-center gap-2">
          <Clock size={20} aria-hidden="true" />
          作業時間（任意）
        </span>
      </SectionTitle>

      <p className="mb-3 text-base text-ink-700">
        {isToday ? '今日' : 'この日'}どれくらい作業したかを残せます。ポイントには関係ありません。
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={hourId} className="sr-only">
          作業時間（時間）
        </label>
        <select
          id={hourId}
          value={hours}
          onChange={(event) => setHours(Number(event.target.value))}
          className="tap-target rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
        >
          {Array.from({ length: MAX_HOURS + 1 }, (_, index) => index).map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
        <span className="text-lg text-ink-900">時間</span>

        <label htmlFor={minuteId} className="sr-only">
          作業時間（分）
        </label>
        <select
          id={minuteId}
          value={minutes}
          onChange={(event) => setMinutes(Number(event.target.value))}
          className="tap-target rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
        >
          {WORK_MINUTE_STEPS.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
        <span className="text-lg text-ink-900">分</span>
      </div>

      {/* いま何時間ぶんを保存しようとしているかを、言葉でも見せる */}
      <p className="mt-3 text-base text-ink-700">
        {pending > 0 ? `いまの入力: ${formatWorkTime(pending)}` : '0 のままだと、記録なしになります'}
      </p>

      <button
        type="button"
        onClick={() => void handleSave()}
        disabled={saving || !changed}
        className="btn btn-secondary mt-3 min-h-14 w-full text-lg"
      >
        {saving ? '保存しています…' : '作業時間を保存する'}
      </button>

      {/* 読み上げにも届くようにする（見た目だけで伝えない） */}
      <p role="status" aria-live="polite" className="mt-2 min-h-6 text-base text-ink-700">
        {notice ?? ''}
      </p>
    </Card>
  )
}
