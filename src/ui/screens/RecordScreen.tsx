import { useCallback, useEffect, useId, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { formatJapaneseDate, isValidBusinessDate, type BusinessDate } from '@/domain/date'
import { CONDITION_OPTIONS, type ConditionLevel, type DayRecord } from '@/domain/types'
import {
  buildActivityProgressMessage,
  getEffectiveTarget,
  normalizeActivityMinutes,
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

/**
 * 下の「今日を記録する」「この日を記録する」でまとめて保存する欄。
 *
 * ⚠️ 運動の分数は **ここに入れない**（2026-12-03）。
 * 運動はホームと同じく、時間ボタン・「決定」を押した瞬間に保存する。
 * ここに持たせると、下のボタンが **古い分数で上書き** してしまう。
 */
interface Draft {
  ateSweets: boolean
  condition: ConditionLevel | null
  hasPain: boolean
  painNote: string
  memo: string
  weightText: string
  isLightMode: boolean
}

const EMPTY_DRAFT: Draft = {
  ateSweets: false,
  condition: null,
  hasPain: false,
  painNote: '',
  memo: '',
  weightText: '',
  isLightMode: false,
}

/** 保存済みの記録から、下のボタンで保存する欄の初期値を作る */
function draftFromRecord(record: DayRecord | null): Draft {
  if (!record) return EMPTY_DRAFT
  return {
    ateSweets: record.ateSweets,
    condition: record.condition,
    hasPain: record.hasPain,
    painNote: record.painNote,
    memo: record.memo,
    weightText: record.weight === null ? '' : String(record.weight),
    isLightMode: record.isLightMode,
  }
}

/**
 * 本人が **手を入れた欄だけ** を、「どの日の書きかけか」と一緒に持つ（2026-12-16）。
 *
 * - 手を入れた欄 … 運動を保存して記録（existingRecord）が新しくなっても、書きかけのまま残す
 * - 手を入れていない欄 … いつも記録の内容をそのまま見せ、保存のときも渡さない
 *
 * 手を入れていない欄まで保存に渡すと、別のタブで書いたメモや体重を、
 * この画面が覚えている古い値で消してしまうため。
 */
interface DraftState {
  date: BusinessDate
  edits: Partial<Draft>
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
    saveActivityMinutes,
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

  const [draftState, setDraftState] = useState<DraftState>({ date: targetDate, edits: {} })
  // 別の日を開いた直後の描画でも、前の日の書きかけを見せない
  const edits = draftState.date === targetDate ? draftState.edits : {}
  const draft: Draft = { ...draftFromRecord(existingRecord), ...edits }
  const [weightError, setWeightError] = useState<string | null>(null)

  const memoId = useId()
  const weightId = useId()
  const painNoteId = useId()

  /* 別の日を開いたら、書きかけは捨てる。
     残しておくと、元の日に戻ったときに、忘れていた書きかけが戻ってきてしまう。 */
  useEffect(() => {
    setDraftState((previous) =>
      previous.date === targetDate ? previous : { date: targetDate, edits: {} },
    )
  }, [targetDate])

  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraftState((previous) => ({
      ...previous,
      edits: { ...previous.edits, [key]: value },
    }))
  }

  /* 運動は、押した瞬間に保存する（2026-12-03。ホームと同じ）。
     保存の中身はホームとまったく同じ入口（saveActivityMinutes）を通るので、
     その日の目標の控え・ポイントの付け直し・おかえりボーナスもホームと同じになる。 */
  const handleActivityChange = useCallback(
    (activityId: string, value: number) => {
      void saveActivityMinutes(targetDate, activityId, value)
    },
    [saveActivityMinutes, targetDate],
  )

  // 画面に出す運動の分数は、保存済みの記録そのもの
  const savedActivityMinutes = normalizeActivityMinutes(existingRecord ?? {})

  const care = getCareAdvice({ condition: draft.condition, hasPain: draft.hasPain })
  const hasSavedActivity = Object.values(savedActivityMinutes).some((minutes) => minutes > 0)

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

    /* **手を入れた欄だけ** を渡す。渡さなかった欄は、保存のときに
       記録にある最新の内容がそのまま残る（運動の分数も同じ。押した瞬間に保存済み）。
       何も変えずに押したときも、本人が記録した日として保存する。 */
    const { weightText, ...changed } = edits
    if (changed.painNote !== undefined) changed.painNote = changed.painNote.trim()
    if (changed.memo !== undefined) changed.memo = changed.memo.trim()
    const saved = await saveRecord(
      targetDate,
      weightText === undefined ? changed : { ...changed, weight },
    )

    // 保存できなかったときは画面を移らない（書いた内容を残して、もう一度押せるように）
    if (!saved) return
    /* 保存できた欄は、もう書きかけではない。戻る先が無くてこの画面に残ったときに、
       次の保存で同じ欄をもう一度書いてしまわないよう、空に戻す
       （保存を待つあいだに書き足していたら、そのまま残す）。 */
    setDraftState((previous) =>
      previous.edits === edits ? { date: targetDate, edits: {} } : previous,
    )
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
            const minutes = savedActivityMinutes[activity.id] ?? 0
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
                    // 痛み・体調不良・おやすみの日は運動を促さない（CLAUDE.md §9）
                    care.shouldRest || (draft.isLightMode && !hasSavedActivity),
                  )}
                  achieved={minutes >= target}
                  // 保存中は押せない（ホームと同じ）
                  disabled={saving}
                  onChangeMinutes={handleActivityChange}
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
            {draft.isLightMode && hasSavedActivity && (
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
