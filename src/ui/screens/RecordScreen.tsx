import { useCallback, useEffect, useId, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { formatJapaneseDate, isValidBusinessDate } from '@/domain/date'
import { CONDITION_OPTIONS, type ConditionLevel } from '@/domain/types'
import {
  buildActivityProgressMessage,
  getEffectiveTarget,
  normalizeActivityMinutes,
  sanitizeMinutes,
} from '@/domain/activities'
import { getCareAdvice } from '@/domain/messages'
import { FIRST_PERSON_ID } from '@/domain/person'
import { validateWeight } from '@/domain/weight'
import { ActivityInput } from '../components/ActivityInput'
import { WorkTimeCard } from '../components/WorkTimeCard'
import {
  Card,
  ChoiceChip,
  GentleNotice,
  Screen,
  SectionTitle,
} from '../components/primitives'
import { useAppData } from '../state/appData'

interface Draft {
  /** 運動 id → 分数 */
  activityMinutes: Record<string, number>
  ateSweets: boolean
  condition: ConditionLevel | null
  hasPain: boolean
  painNote: string
  memo: string
  weightText: string
  isLightMode: boolean
}

const EMPTY_DRAFT: Draft = {
  activityMinutes: {},
  ateSweets: false,
  condition: null,
  hasPain: false,
  painNote: '',
  memo: '',
  weightText: '',
  isLightMode: false,
}

/**
 * 今日の記録をまとめて書く画面。
 * 必須入力は無い。書きたいところだけ書いて保存できる。
 */
export function RecordScreen() {
  const {
    today,
    records,
    saving,
    saveRecord,
    visibleActivities,
    workMinutesByDate,
    saveWorkMinutes,
    personNames,
  } = useAppData()
  const navigate = useNavigate()
  const params = useParams<{ date?: string }>()

  // URL で日付が指定されていればその日、無ければ今日
  const targetDate = params.date && isValidBusinessDate(params.date) ? params.date : today
  const isToday = targetDate === today
  /* 見出しや問いかけの言い方（2026-11-26）。表示だけを変える。
     過去の日を開いたときに「今日の体調」と出ると、対象の日と食い違うため。
     保存する値・保存のしかたは、今日でも過去の日でも同じ。 */
  const dayWord = isToday ? '今日' : 'この日'
  const existingRecord = records.find((record) => record.date === targetDate) ?? null

  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [weightError, setWeightError] = useState<string | null>(null)

  const memoId = useId()
  const weightId = useId()
  const painNoteId = useId()

  // 既存の記録を読み込む
  useEffect(() => {
    if (!existingRecord) {
      setDraft(EMPTY_DRAFT)
      return
    }
    setDraft({
      activityMinutes: normalizeActivityMinutes(existingRecord),
      ateSweets: existingRecord.ateSweets,
      condition: existingRecord.condition,
      hasPain: existingRecord.hasPain,
      painNote: existingRecord.painNote,
      memo: existingRecord.memo,
      weightText: existingRecord.weight === null ? '' : String(existingRecord.weight),
      isLightMode: existingRecord.isLightMode,
    })
  }, [existingRecord])

  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((previous) => ({ ...previous, [key]: value }))
  }

  const updateActivityMinutes = useCallback((activityId: string, value: number) => {
    setDraft((previous) => ({
      ...previous,
      activityMinutes: {
        ...previous.activityMinutes,
        [activityId]: sanitizeMinutes(value),
      },
    }))
  }, [])

  const care = getCareAdvice({ condition: draft.condition, hasPain: draft.hasPain })
  const draftHasActivity = Object.values(draft.activityMinutes).some((minutes) => minutes > 0)

  const handleSubmit = async () => {
    let weight: number | null = null
    const trimmed = draft.weightText.trim()
    if (trimmed.length > 0) {
      const parsed = Number(trimmed)
      const error = validateWeight(parsed)
      if (error) {
        setWeightError(error)
        return
      }
      weight = parsed
    }
    setWeightError(null)

    await saveRecord(targetDate, {
      activityMinutes: draft.activityMinutes,
      ateSweets: draft.ateSweets,
      condition: draft.condition,
      hasPain: draft.hasPain,
      painNote: draft.painNote.trim(),
      memo: draft.memo.trim(),
      weight,
      isLightMode: draft.isLightMode,
    })

    navigate(-1)
  }

  return (
    <Screen wide>
      <header className="mb-4">
        {/* カレンダーが 2 人分になったので、**だれの記録か**を文字で出す（2026-09-20） */}
        <p className="text-base font-bold text-brand-700">
          {personNames[FIRST_PERSON_ID]}さんの記録
        </p>
        <h1 className="text-2xl font-bold text-ink-900 md:text-3xl">
          {isToday ? '今日の記録' : 'この日の記録'}
        </h1>
        <p className="mt-1 text-base text-ink-500">{formatJapaneseDate(targetDate)}</p>
      </header>

      {/*
        パソコンでは左右 2 列。
          左 … 運動（いちばん項目が多い）
          右 … 甘いもの・体調・痛み・すごし方・体重・メモ
        保存ボタンは 2 列の下に、横いっぱいで置く（見失わないように）。
        スマートフォンでは grid を使わないので縦 1 列のまま。
      */}
      <div className="xl:grid xl:grid-cols-2 xl:items-start xl:gap-6">
        <div>
          {/* 運動を同じ形で並べる。順番も表示の大きさも揃える。 */}
          {visibleActivities.map((activity) => {
            const minutes = draft.activityMinutes[activity.id] ?? 0
            // 過去日を書き直すときも、その日の判定に使った目標をそのまま使う
            const target = getEffectiveTarget(existingRecord ?? {}, activity)
            return (
              <div key={activity.id} className="mb-4">
                <ActivityInput
                  activityId={activity.id}
                  emoji={activity.emoji}
                  title={activity.name}
                  minutes={minutes}
                  target={target}
                  message={buildActivityProgressMessage(
                    activity.name,
                    minutes,
                    target,
                    // 痛み・体調不良の日は運動を促さない（CLAUDE.md §9）
                    care.shouldRest,
                  )}
                  achieved={minutes >= target}
                  onChangeMinutes={updateActivityMinutes}
                />
              </div>
            )
          })}
        </div>

        <div>
          {/* ── 甘いもの ── */}
          <Card className="mb-4">
            <SectionTitle>甘いもの</SectionTitle>
            <p className="mb-3 text-base text-ink-700">{dayWord}は甘いものを食べましたか？</p>
            <div className="flex gap-2">
              <ChoiceChip
                selected={!draft.ateSweets}
                onClick={() => update('ateSweets', false)}
              >
                食べていない
              </ChoiceChip>
              <ChoiceChip
                selected={draft.ateSweets}
                onClick={() => update('ateSweets', true)}
              >
                食べた
              </ChoiceChip>
            </div>
          </Card>

          {/* ── 体調 ── */}
          <Card className="mb-4">
            <SectionTitle>{dayWord}の体調</SectionTitle>
            <div className="grid grid-cols-2 gap-2">
              {CONDITION_OPTIONS.map((option) => (
                <ChoiceChip
                  key={option.value}
                  selected={draft.condition === option.value}
                  onClick={() =>
                    update(
                      'condition',
                      draft.condition === option.value ? null : option.value,
                    )
                  }
                >
                  <span aria-hidden="true">{option.emoji}</span> {option.label}
                </ChoiceChip>
              ))}
            </div>
          </Card>

          {/* ── 痛み・違和感 ── */}
          <Card className="mb-4">
            <SectionTitle>痛み・違和感</SectionTitle>
            <div className="mb-3 flex gap-2">
              <ChoiceChip
                selected={!draft.hasPain}
                onClick={() => update('hasPain', false)}
              >
                とくにない
              </ChoiceChip>
              <ChoiceChip
                selected={draft.hasPain}
                onClick={() => update('hasPain', true)}
              >
                ある
              </ChoiceChip>
            </div>

            {draft.hasPain && (
              <div>
                <label htmlFor={painNoteId} className="mb-1 block text-base text-ink-700">
                  どこが気になりますか？（任意）
                </label>
                <input
                  id={painNoteId}
                  type="text"
                  value={draft.painNote}
                  onChange={(event) => update('painNote', event.target.value)}
                  maxLength={100}
                  placeholder="ひざ、こしなど"
                  className="tap-target w-full rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
                />
              </div>
            )}
          </Card>

          {care.shouldRest && (
            <div className="mb-4 space-y-2">
              <GentleNotice emoji="🌿">{care.message}</GentleNotice>
              {care.medicalNote && (
                <p className="px-1 text-base text-ink-700">{care.medicalNote}</p>
              )}
            </div>
          )}

          {/* ── おやすみ（2026-12-01。以前の「軽めに」。保存の形は同じ isLightMode） ── */}
          <Card className="mb-4">
            <SectionTitle>{dayWord}のすごし方</SectionTitle>
            <div className="flex gap-2">
              <ChoiceChip
                selected={!draft.isLightMode}
                onClick={() => update('isLightMode', false)}
              >
                いつもどおり
              </ChoiceChip>
              <ChoiceChip
                selected={draft.isLightMode}
                onClick={() => update('isLightMode', true)}
              >
                <span aria-hidden="true">🌿</span> {dayWord}はおやすみ
              </ChoiceChip>
            </div>
            <p className="mt-2 text-base text-ink-500">
              運動を休む日です。おやすみの日も、続けている日として数えます
            </p>
            {/* おやすみを選んでも運動を記録した日は、カレンダーに 🌿 が付かない（isRestDay）。
                理由が分からないままにしないよう、そのときだけ一言添える。 */}
            {draft.isLightMode && draftHasActivity && (
              <p className="mt-1 text-base text-ink-500">
                運動を記録した日は、カレンダーにはおやすみの印（🌿）ではなく、運動の印が付きます
              </p>
            )}
          </Card>

          {/* ── 体重（任意） ── */}
          <Card className="mb-4">
            <SectionTitle>体重（任意）</SectionTitle>
            <label htmlFor={weightId} className="mb-1 block text-base text-ink-700">
              はかった日だけで大丈夫です
            </label>
            <div className="flex items-center gap-2">
              <input
                id={weightId}
                type="number"
                inputMode="decimal"
                step="0.1"
                value={draft.weightText}
                onChange={(event) => update('weightText', event.target.value)}
                placeholder="65.0"
                className="tap-target w-full rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
              />
              <span className="text-lg text-ink-700">kg</span>
            </div>
            {weightError && <p className="mt-2 text-base text-ink-900">{weightError}</p>}
          </Card>

          {/* ── 作業時間 ──
              健康の記録とは別に保存する。カード内の専用ボタンで完結させ、
              下の「この日を記録する」では触らない。 */}
          <WorkTimeCard
            date={targetDate}
            isToday={isToday}
            savedMinutes={workMinutesByDate.get(targetDate) ?? 0}
            onSave={saveWorkMinutes}
          />

          {/* ── メモ ── */}
          <Card className="mb-6">
            <SectionTitle>ひとことメモ（任意）</SectionTitle>
            <label htmlFor={memoId} className="sr-only">
              ひとことメモ
            </label>
            <textarea
              id={memoId}
              value={draft.memo}
              onChange={(event) => update('memo', event.target.value)}
              maxLength={500}
              rows={3}
              placeholder={`${dayWord}はいい天気でした`}
              className="w-full rounded-2xl bg-white p-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
            />
          </Card>
        </div>
      </div>

      {/* ── 保存 ──
          2 列の下に、横いっぱいで置く。書いたあとに必ず目に入るようにする。 */}
      <button
        type="button"
        onClick={() => void handleSubmit()}
        disabled={saving}
        className="btn btn-primary mb-3 min-h-16 w-full text-xl"
      >
        {saving ? '保存しています…' : isToday ? '今日を記録する' : 'この日を記録する'}
      </button>

      <button
        type="button"
        onClick={() => navigate(-1)}
        className="tap-target w-full text-base font-bold text-ink-500"
      >
        もどる
      </button>
    </Screen>
  )
}
