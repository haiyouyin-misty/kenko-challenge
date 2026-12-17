import { useCallback, useEffect, useId, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { formatJapaneseDateWithYear, isValidBusinessDate, todayJst } from '@/domain/date'
import type { BusinessDate } from '@/domain/date'
import {
  PERIOD_SYMPTOMS,
  PERIOD_SYMPTOM_LABELS,
  type PeriodRecord,
  type PeriodSymptom,
} from '@/domain/types'
import { localRepository } from '@/data/localRepository'
import { createId, nowIso } from '@/data/ids'
import { Card, ChoiceChip, GentleNotice, Screen, SectionTitle } from '../components/primitives'
import { useAppData } from '../state/appData'
import { failureMessage } from '../state/failureMessage'

/**
 * 生理の記録（任意機能）。
 *
 * ── 医療上の配慮 ────────────────────────────────
 * 診断も予測もしない。
 * 「この日は痩せる」「この日は太る」「この日は運動すべき」などの
 * 断定的な表示は絶対に作らない。
 * 本人が自分の体調を理解するための、ただの記録帳として作る。
 * ──────────────────────────────────────────────
 *
 * この画面を開いたときだけ記録を読み込む。
 * 他の画面では読み込まないため、必要のない場面でメモリに載ることがない。
 */
export function PeriodScreen() {
  const { profile } = useAppData()

  const [records, setRecords] = useState<PeriodRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [startDate, setStartDate] = useState<BusinessDate>('')
  const [endDate, setEndDate] = useState<BusinessDate>('')
  const [symptoms, setSymptoms] = useState<PeriodSymptom[]>([])
  const [memo, setMemo] = useState('')
  const [error, setError] = useState<string | null>(null)
  /* 一覧側の操作（削除）で失敗したときの案内。
     フォームの `error` はフォームを開いていないと見えないため分けてある。 */
  const [actionError, setActionError] = useState<string | null>(null)
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const startId = useId()
  const endId = useId()
  const memoId = useId()

  const load = useCallback(async () => {
    if (!profile) return
    const rows = await localRepository.listPeriodRecords(profile.id)
    // 新しいものを上に出す
    setRecords([...rows].reverse())
    setLoading(false)
  }, [profile])

  useEffect(() => {
    void load()
  }, [load])

  const resetForm = () => {
    setStartDate('')
    setEndDate('')
    setSymptoms([])
    setMemo('')
    setError(null)
    setShowForm(false)
  }

  const toggleSymptom = (symptom: PeriodSymptom) => {
    setSymptoms((previous) =>
      previous.includes(symptom)
        ? previous.filter((item) => item !== symptom)
        : [...previous, symptom],
    )
  }

  const handleAdd = async () => {
    if (!profile || saving) return

    if (!isValidBusinessDate(startDate)) {
      setError('はじまった日を選んでください')
      return
    }
    if (endDate.length > 0 && !isValidBusinessDate(endDate)) {
      setError('終わった日をもう一度選んでください')
      return
    }
    if (endDate.length > 0 && endDate < startDate) {
      setError('終わった日は、はじまった日より後にしてください')
      return
    }

    setSaving(true)
    try {
      await localRepository.savePeriodRecord({
        id: createId(),
        userId: profile.id,
        startDate,
        endDate: endDate.length > 0 ? endDate : null,
        cycleLengthDays: null,
        symptoms,
        memo: memo.trim(),
        createdAt: nowIso(),
        updatedAt: nowIso(),
      })
      await load()
      resetForm()
    } catch (error) {
      // 失敗したときは黙って閉じない。入力した内容もそのまま残す。
      setError(failureMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (saving) return
    setSaving(true)
    setActionError(null)
    try {
      await localRepository.deletePeriodRecord(id)
      await load()
      setConfirmingDeleteId(null)
    } catch {
      setActionError('消せませんでした。もう一度お試しください。')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Screen>
      <h1 className="mb-1 text-2xl font-bold text-ink-900">からだの記録</h1>
      <p className="mb-4 text-base text-ink-500">
        書きたいときだけで大丈夫です。書かなくても他の記録には影響しません。
      </p>

      <div className="mb-4">
        <GentleNotice emoji="🔒">
          この記録はブラウザ内に保存され、アプリから外部へ自動送信されません。
        </GentleNotice>
      </div>

      {actionError && (
        <p
          role="alert"
          className="mb-3 rounded-2xl bg-calm-100 px-4 py-3 text-base font-bold text-calm-700"
        >
          {actionError}
        </p>
      )}

      {/* ── 一覧 ── */}
      {loading ? (
        <Card className="mb-4">
          <p className="text-base text-ink-500">よみこんでいます…</p>
        </Card>
      ) : records.length === 0 ? (
        <Card className="mb-4">
          <p className="text-base text-ink-700">
            まだ記録がありません。下のボタンから追加できます。
          </p>
        </Card>
      ) : (
        <ul className="mb-4 space-y-3">
          {records.map((record) => (
            <li key={record.id}>
              <Card>
                <p className="text-lg font-bold text-ink-900">
                  {formatJapaneseDateWithYear(record.startDate)}
                  {record.endDate && ` 〜 ${formatJapaneseDateWithYear(record.endDate)}`}
                </p>

                {record.symptoms.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {record.symptoms.map((symptom) => (
                      <li
                        key={symptom}
                        className="rounded-full bg-cycle-100 px-3 py-1 text-base text-cycle-700"
                      >
                        {PERIOD_SYMPTOM_LABELS[symptom]}
                      </li>
                    ))}
                  </ul>
                )}

                {record.memo.length > 0 && (
                  <p className="mt-2 text-base text-ink-700">{record.memo}</p>
                )}

                <button
                  type="button"
                  onClick={() => setConfirmingDeleteId(record.id)}
                  disabled={saving}
                  aria-label={`${record.startDate}の記録を消す`}
                  className="btn btn-quiet mt-3 w-full"
                >
                  <Trash2 size={18} aria-hidden="true" />
                  この記録を消す
                </button>

                {confirmingDeleteId === record.id && (
                  <div className="mt-3 rounded-2xl bg-ink-100 p-3">
                    <p className="mb-2 text-base text-ink-900">
                      この記録を消しますか？ 元にはもどせません。
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleDelete(record.id)}
                      disabled={saving}
                      className="btn mb-2 w-full bg-ink-700 text-white"
                    >
                      消す
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingDeleteId(null)}
                      className="btn btn-secondary w-full"
                    >
                      やめる
                    </button>
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}

      {/* ── 追加 ── */}
      {showForm ? (
        <Card className="mb-6">
          <SectionTitle>記録を追加</SectionTitle>

          <label htmlFor={startId} className="mb-1 block text-base text-ink-700">
            はじまった日
          </label>
          <input
            id={startId}
            type="date"
            value={startDate}
            max={todayJst()}
            onChange={(event) => setStartDate(event.target.value)}
            className="tap-target mb-3 w-full rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
          />

          <label htmlFor={endId} className="mb-1 block text-base text-ink-700">
            終わった日（まだなら空のままで大丈夫です）
          </label>
          <input
            id={endId}
            type="date"
            value={endDate}
            max={todayJst()}
            onChange={(event) => setEndDate(event.target.value)}
            className="tap-target mb-3 w-full rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
          />

          <p className="mb-2 text-base text-ink-700">気になったこと（任意）</p>
          <div className="mb-3 grid grid-cols-2 gap-2">
            {PERIOD_SYMPTOMS.map((symptom) => (
              <ChoiceChip
                key={symptom}
                selected={symptoms.includes(symptom)}
                onClick={() => toggleSymptom(symptom)}
              >
                {PERIOD_SYMPTOM_LABELS[symptom]}
              </ChoiceChip>
            ))}
          </div>

          <label htmlFor={memoId} className="mb-1 block text-base text-ink-700">
            ひとことメモ（任意）
          </label>
          <textarea
            id={memoId}
            value={memo}
            onChange={(event) => setMemo(event.target.value)}
            maxLength={500}
            rows={3}
            className="mb-3 w-full rounded-2xl bg-white p-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
          />

          {error && <p className="mb-2 text-base text-ink-900">{error}</p>}

          <button
            type="button"
            onClick={() => void handleAdd()}
            disabled={saving}
            className="btn btn-primary mb-2 w-full"
          >
            記録する
          </button>
          <button type="button" onClick={resetForm} className="btn btn-secondary w-full">
            やめる
          </button>
        </Card>
      ) : (
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="btn btn-secondary mb-4 w-full"
        >
          <Plus size={20} aria-hidden="true" />
          記録を追加する
        </button>
      )}

      {/* 医学的な断定はしない。判断材料としてだけ使ってもらう。 */}
      <Card className="mb-6">
        <p className="text-base text-ink-700">
          このアプリは体調を診断しません。記録はご自身の振り返りのためのものです。
          <br />
          つらい症状が続くときは、医療機関へ相談してください。
        </p>
      </Card>
    </Screen>
  )
}
