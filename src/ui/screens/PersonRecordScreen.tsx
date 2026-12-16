/**
 * 2 人目の、その日の記録を書く画面（`/person/:personId/record/:date`・2026-09-20 追加）。
 *
 * ── この画面の決めごと ──────────────────────────
 * - **だれの記録かを、いちばん上に文字で出す**（2 つカレンダーが並ぶので取り違えを防ぐ）
 * - 持ち主が分からないときは **保存させない**。
 *   既定の人へ勝手に倒すと、記録が混ざる事故になる
 * - 書くのは 4 つだけ:
 *   腕立て伏せ（回）・腹筋（回）・握力トレーニング（回）・作業時間
 * - **1 画面で 4 つとも入る。** 数字を入れるだけで終わる（パソコンで使う）
 * - よく使う数はボタンでも押せる。押すとその数が入る（操作を増やさない）
 * - ポイント・バッジ・ごほうび・登山・連続日数には **一切つながらない**
 * - 作業時間は、母の作業時間（`workLogs`）とは **別の入れ物**に入る
 */

import { useEffect, useId, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { formatJapaneseDate, isValidBusinessDate } from '@/domain/date'
import {
  checkPersonCount,
  checkPersonWorkMinutes,
  describePersonDay,
  findPersonRecord,
  isPersonDayEmpty,
  isPersonId,
  personDayValues,
  PERSON_COUNT_FIELDS,
  PERSON_COUNT_MAX,
  PERSON_WORK_QUICK_MINUTES,
  SECOND_PERSON_ID,
  formatPersonWorkTime,
  type PersonCountKey,
  type PersonDayValues,
} from '@/domain/person'
import { Card, Screen, SectionTitle } from '../components/primitives'
import { useAppData } from '../state/appData'

type CountDraft = Record<PersonCountKey, string>

const EMPTY_DRAFT: CountDraft = { pushUps: '', sitUps: '', gripReps: '' }

/** 0 は空欄として出す（「入れていない」と「0回」を見た目で同じにしない） */
function toDraft(values: PersonDayValues): CountDraft {
  return {
    pushUps: values.pushUps > 0 ? String(values.pushUps) : '',
    sitUps: values.sitUps > 0 ? String(values.sitUps) : '',
    gripReps: values.gripReps > 0 ? String(values.gripReps) : '',
  }
}

export function PersonRecordScreen() {
  const params = useParams<{ personId?: string; date?: string }>()
  const { personNames, personRecords, savePersonRecord, deletePersonRecord } = useAppData()
  const navigate = useNavigate()

  const idBase = useId()

  /* 持ち主と日付を、**受け取った値から確かめる**。
     おかしければ下で保存させない（既定の人へは倒さない）。 */
  const personId = isPersonId(params.personId) ? params.personId : null
  const isSecondPerson = personId === SECOND_PERSON_ID
  const date = params.date && isValidBusinessDate(params.date) ? params.date : null

  const saved = personId && date ? findPersonRecord(personRecords, date) : null

  const [counts, setCounts] = useState<CountDraft>(EMPTY_DRAFT)
  const [hours, setHours] = useState(0)
  const [minutes, setMinutes] = useState(0)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)

  // 保存済みの内容を読み込む（画面を開いたときと、控えの読み込みなどで変わったとき）
  useEffect(() => {
    const values = personDayValues(saved)
    setCounts(toDraft(values))
    setHours(Math.floor(values.workMinutes / 60))
    setMinutes(values.workMinutes % 60)
  }, [saved])

  if (!personId || !isSecondPerson || !date) {
    /* ⚠️ ここで既定の人へ倒して保存してはいけない。
       だれの記録か分からないまま保存すると、2 人の記録が混ざる。 */
    return (
      <Screen>
        <h1 className="mb-2 text-2xl font-bold text-ink-900">記録の持ち主が分かりませんでした</h1>
        <p className="mb-4 text-base text-ink-700">
          カレンダーから、もう一度日付を選んでください。
        </p>
        <Link to="/calendar" className="btn btn-primary text-base">
          カレンダーへもどる
        </Link>
      </Screen>
    )
  }

  const displayName = personNames[personId]

  /** いま入力されている 4 項目（保存する形） */
  const readValues = (): PersonDayValues | string => {
    const next: PersonDayValues = { pushUps: 0, sitUps: 0, gripReps: 0, workMinutes: 0 }
    for (const field of PERSON_COUNT_FIELDS) {
      const checked = checkPersonCount(counts[field.key], field.label)
      if (!checked.ok) return checked.message
      next[field.key] = checked.value
    }
    const work = checkPersonWorkMinutes(hours, minutes)
    if (!work.ok) return work.message
    next.workMinutes = work.value
    return next
  }

  const save = async () => {
    if (saving) return
    const values = readValues()
    if (typeof values === 'string') {
      setMessage(values)
      return
    }
    setSaving(true)
    /* **この画面で変えた項目だけ** を渡す（2026-12-16）。渡した欄だけが変わる仕組みなので、
       変えていない項目は、保存庫にある最新の内容（別のタブで入れた分など）が残る。 */
    const before = personDayValues(saved)
    const patch: Partial<PersonDayValues> = {}
    for (const key of Object.keys(values) as (keyof PersonDayValues)[]) {
      if (values[key] !== before[key]) patch[key] = values[key]
    }
    const error = await savePersonRecord(personId, date, patch)
    setSaving(false)
    if (error) {
      setMessage(error)
      return
    }
    navigate('/calendar')
  }

  const removeDay = async () => {
    if (saving) return
    setSaving(true)
    const error = await deletePersonRecord(personId, date)
    setSaving(false)
    if (error) {
      setMessage(error)
      return
    }
    navigate('/calendar')
  }

  const preview = readValues()
  const summary =
    typeof preview === 'string' || isPersonDayEmpty(preview)
      ? 'まだ何も入っていません。'
      : describePersonDay(preview)

  return (
    <Screen>
      <Link
        to="/calendar"
        className="mb-3 inline-flex min-h-11 items-center gap-1 text-base font-bold text-brand-700"
      >
        <ChevronLeft size={20} aria-hidden="true" />
        カレンダーへもどる
      </Link>

      <header className="mb-4">
        {/* だれの記録かを、いちばん上に文字で出す */}
        <h1 className="text-2xl font-bold text-ink-900 md:text-3xl">
          {displayName}さんの記録
        </h1>
        <p className="mt-1 text-base text-ink-500">{formatJapaneseDate(date)}</p>
      </header>

      <Card className="mb-4">
        <SectionTitle>回数</SectionTitle>
        <div className="mt-2 space-y-4">
          {PERSON_COUNT_FIELDS.map((field) => {
            const inputId = `${idBase}-${field.key}`
            return (
              <div key={field.key}>
                <label htmlFor={inputId} className="block text-base font-bold text-ink-900">
                  {field.label}（回）
                </label>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <input
                    id={inputId}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={PERSON_COUNT_MAX}
                    value={counts[field.key]}
                    onChange={(event) =>
                      setCounts((previous) => ({ ...previous, [field.key]: event.target.value }))
                    }
                    className="w-28 rounded-2xl border-2 border-ink-200 px-3 py-2 text-base tabular-nums"
                  />
                  <span className="text-base text-ink-700">回</span>
                  {/* よく使う数。押すとその数が入る（入力欄はそのまま使える） */}
                  {field.quick.map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() =>
                        setCounts((previous) => ({ ...previous, [field.key]: String(count) }))
                      }
                      aria-label={`${field.label} ${count}回`}
                      className="btn btn-quiet min-h-11 px-3 text-base"
                    >
                      {count}
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      </Card>

      <Card className="mb-4">
        <SectionTitle>作業時間</SectionTitle>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor={`${idBase}-hours`} className="block text-base font-bold text-ink-900">
              作業時間（時間）
            </label>
            <select
              id={`${idBase}-hours`}
              value={hours}
              onChange={(event) => setHours(Number(event.target.value))}
              className="mt-1 min-h-11 rounded-2xl border-2 border-ink-200 px-3 py-2 text-base"
            >
              {Array.from({ length: 25 }, (_, hour) => (
                <option key={hour} value={hour}>
                  {hour}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor={`${idBase}-minutes`}
              className="block text-base font-bold text-ink-900"
            >
              作業時間（分）
            </label>
            <select
              id={`${idBase}-minutes`}
              value={minutes}
              onChange={(event) => setMinutes(Number(event.target.value))}
              className="mt-1 min-h-11 rounded-2xl border-2 border-ink-200 px-3 py-2 text-base"
            >
              <option value={0}>0</option>
              <option value={30}>30</option>
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {PERSON_WORK_QUICK_MINUTES.map((quick) => (
            <button
              key={quick}
              type="button"
              onClick={() => {
                setHours(Math.floor(quick / 60))
                setMinutes(quick % 60)
              }}
              className="btn btn-quiet min-h-11 px-3 text-base"
            >
              {formatPersonWorkTime(quick)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setHours(0)
              setMinutes(0)
            }}
            className="btn btn-quiet min-h-11 px-3 text-base"
          >
            なし
          </button>
        </div>
      </Card>

      <p className="mb-2 text-base text-ink-700">{summary}</p>

      <p role="status" aria-live="polite" className="mb-2 min-h-7 text-base font-bold text-brand-700">
        {message}
      </p>

      <button
        type="button"
        onClick={() => void save()}
        disabled={saving}
        className="btn btn-primary w-full text-base"
      >
        保存する
      </button>

      {saved && (
        <button
          type="button"
          onClick={() => void removeDay()}
          disabled={saving}
          className="btn btn-quiet mt-3 w-full text-base"
        >
          この日の記録を消す
        </button>
      )}
    </Screen>
  )
}
