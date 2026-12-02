import { useCallback, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Clock } from 'lucide-react'
import {
  addDays,
  endOfMonth,
  formatJapaneseMonth,
  getMonthKey,
  startOfMonth,
  type BusinessDate,
} from '@/domain/date'
import {
  countsTowardContinuity,
  hasAnyActivity,
  isAchievementDay,
  isBothAchieved,
  isRestDay,
} from '@/domain/achievement'
import { isActivityGoalAchieved } from '@/domain/activities'
import { formatWorkHoursShort, formatWorkTimeLabel } from '@/domain/workTime'
import {
  describePersonDay,
  FIRST_PERSON_ID,
  formatPersonCounts,
  formatPersonWorkShort,
  isPersonDayEmpty,
  personDayValues,
  SECOND_PERSON_ID,
} from '@/domain/person'
import type { ActivitySetting, DayRecord } from '@/domain/types'
import { Card, Screen, SectionTitle } from '../components/primitives'
import { PersonCalendar, type PersonDayCell } from '../components/PersonCalendar'
import { useAppData } from '../state/appData'

/**
 * 1 日ぶんの印。
 *
 * ウォーキングとトランポリンの両方ができた日は 👑 にまとめる
 * （この扱いは運動を自由に足せるようになったあとも変えない）。
 * それ以外は、達成した運動の絵文字をそのまま並べる。
 * 狭い画面でも読めるよう、最大 3 つまでにする。
 */
function dayMarks(
  record: DayRecord | undefined,
  activities: readonly ActivitySetting[],
): string[] {
  if (!record) return []
  const marks: string[] = []

  const both = isBothAchieved(record, activities)
  if (both) marks.push('👑')

  for (const activity of activities) {
    // 👑 にまとめた 2 種目は重ねて出さない
    if (both && (activity.id === 'walking' || activity.id === 'trampoline')) continue
    if (isActivityGoalAchieved(record, activity)) marks.push(activity.emoji)
  }

  /* 目標に届かなくても、動いた日には印を残す。
     ここで何も付けないと、20分 歩いた日が
     **何もしなかった日と見分けが付かなくなる**。
     それは「30分未満をゼロ扱いしない」（CLAUDE.md §1）に反する。
     読み上げ用の説明（`marksLabel`）は以前から「少し運動」と言っていたので、
     目に見える印のほうだけが取り残されていた。 */
  if (marks.length === 0 && hasAnyActivity(record, activities)) marks.push('🌱')

  /* 🌿 は「本人が運動をせずにおやすみにした日」だけ（2026-12-01）。
     おやすみを選んでいても運動を記録した日は、上の運動の印（🌱 など）だけを出す。 */
  if (isRestDay(record, activities)) marks.push('🌿')
  if (record.ateSweets) marks.push('🍰')
  return marks.slice(0, 3)
}

/**
 * その日のマスを読み上げるときの説明。
 *
 * 印そのもの（絵文字と 7H）は `aria-hidden` にしてあるので、
 * **意味はすべてここに集める**。色や形だけで伝えない。
 *
 * 作業時間は運動の記録が無くても入れられるので、
 * 「記録なし」で早く返してしまわないよう最後にまとめて組み立てる。
 */
function marksLabel(
  record: DayRecord | undefined,
  activities: readonly ActivitySetting[],
  workMinutes = 0,
): string {
  const parts: string[] = []

  if (record) {
    for (const activity of activities) {
      if (isActivityGoalAchieved(record, activity)) {
        parts.push(`${activity.name}達成`)
      }
    }
    if (!isAchievementDay(record, activities) && hasAnyActivity(record, activities)) {
      parts.push('少し運動')
    }
    if (isRestDay(record, activities)) parts.push('おやすみの日')
    if (record.ateSweets) parts.push('甘いもの')
    if (parts.length === 0) parts.push('記録あり')
  }

  // 「7H」だけでは何の数字か分からないので、言葉にして添える
  const work = formatWorkTimeLabel(workMinutes)
  if (work) parts.push(work)

  return parts.length > 0 ? parts.join('、') : '記録なし'
}

/**
 * カレンダーの画面（2026-09-20 に 2 人分へ）。
 *
 * ── 2 人分を同時に出す ──────────────────────────
 * 開いた瞬間に 2 人分のカレンダーが並ぶ。切り替えの操作は要らない。
 * パソコンでは左右 2 列、狭い画面では上下に並ぶ。
 *
 * ⚠️ **2 人の記録は別々の入れ物に入っている。**
 * 1 人目はこれまでの記録（`records`）、2 人目は `personRecords`。
 * 片方を書いても、もう片方は 1 件も動かない。
 * ポイント・バッジ・ごほうび・登山は **1 人目だけ**のもので、2 人目には作っていない。
 */
export function CalendarScreen() {
  const {
    today,
    records,
    activities,
    visibleActivities,
    workMinutesByDate,
    personNames,
    personRecords,
    personRecordsByDate,
    savePersonName,
  } = useAppData()
  const navigate = useNavigate()
  const [monthAnchor, setMonthAnchor] = useState<BusinessDate>(today)

  const recordsByDate = useMemo(() => {
    const map = new Map<BusinessDate, DayRecord>()
    for (const record of records) map.set(record.date, record)
    return map
  }, [records])

  const monthStart = startOfMonth(monthAnchor)
  const monthEnd = endOfMonth(monthAnchor)
  const monthKey = getMonthKey(monthAnchor)

  /* 「○月は X日 積み重ねました」。ホームの「今月」・レポートの「今月 積み重ねた日」と
     同じ数え方（`countsTowardContinuity`：少しでも動いた日と、おやすみの日）にそろえた（2026-12-01）。
     おやすみの日（🌿）は運動 0 分なので、動いた日だけを数えていると、
     おやすみの日があるたびに画面ごとの日数が食い違うため。 */
  const activeDays = useMemo(
    () =>
      records.filter(
        (record) =>
          getMonthKey(record.date) === monthKey && countsTowardContinuity(record, activities),
      ).length,
    [activities, records, monthKey],
  )

  /** 印の見かた。消した運動は説明に出さない（画面が長くなるため）。 */
  const showsCrown = useMemo(
    () =>
      visibleActivities.some((activity) => activity.id === 'walking') &&
      visibleActivities.some((activity) => activity.id === 'trampoline'),
    [visibleActivities],
  )

  /* 1 人目のマス。これまでの記録（運動・おやすみ・甘いもの・作業時間）。 */
  const describeFirstPerson = useCallback(
    (date: BusinessDate): PersonDayCell => {
      const record = recordsByDate.get(date)
      const workMinutes = workMinutesByDate.get(date) ?? 0
      return {
        marks: dayMarks(record, activities),
        note: formatWorkHoursShort(workMinutes),
        label: marksLabel(record, activities, workMinutes),
        // 先の日でも、見えている作業時間は読み上げる
        visibleWhenFuture: formatWorkTimeLabel(workMinutes),
      }
    },
    [activities, recordsByDate, workMinutesByDate],
  )

  /* 2 人目のマス。腕立て・腹筋・握力の回数と、作業時間。
     マスは狭いので **短く出し、詳しくは押したときの画面**で見せる。
       1 行目 … 💪（広い画面では回数も。腕・腹・握の順。入っているものだけ）
       2 行目 … 作業時間（7H / 7.5H）
     ⚠️ 1 人目の記録は **見に行かない**（混ざらないように）。 */
  const describeSecondPerson = useCallback(
    (date: BusinessDate): PersonDayCell => {
      const record = personRecordsByDate.get(date)
      const values = personDayValues(record ?? null)
      if (isPersonDayEmpty(values)) {
        return { marks: [], label: '記録なし' }
      }
      const counts = formatPersonCounts(values)
      return {
        marks: counts ? ['💪'] : [],
        // 数字はパソコンなど広い画面でだけ。狭い画面では 💪 だけにする
        detail: counts || undefined,
        note: formatPersonWorkShort(values.workMinutes),
        label: describePersonDay(values),
      }
    },
    [personRecordsByDate],
  )

  return (
    <Screen wide>
      <h1 className="mb-4 text-2xl font-bold text-ink-900 md:text-3xl">カレンダー</h1>

      {/* ── 月の切り替え ──
          1 つだけ置き、**2 人分がいっしょに動く**。
          同じ月を見比べられるほうが分かりやすい。 */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setMonthAnchor(addDays(monthStart, -1))}
          aria-label="前の月"
          className="btn btn-quiet px-3"
        >
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <p className="text-xl font-bold text-ink-900">{formatJapaneseMonth(monthKey)}</p>
        <button
          type="button"
          onClick={() => setMonthAnchor(addDays(monthEnd, 1))}
          aria-label="次の月"
          className="btn btn-quiet px-3"
        >
          <ChevronRight size={22} aria-hidden="true" />
        </button>
      </div>

      {/* パソコンでは左右 2 列、狭い画面では上下に並ぶ。
          どちらの場合も **2 人分が同じページにある**。 */}
      <div className="xl:grid xl:grid-cols-2 xl:items-start xl:gap-6">
        <PersonCalendar
          personId={FIRST_PERSON_ID}
          displayName={personNames[FIRST_PERSON_ID]}
          monthAnchor={monthAnchor}
          today={today}
          describeDay={describeFirstPerson}
          onSelectDate={(date) => navigate(`/record/${date}`)}
          onRename={(name) => savePersonName(FIRST_PERSON_ID, name)}
        />

        <PersonCalendar
          personId={SECOND_PERSON_ID}
          displayName={personNames[SECOND_PERSON_ID]}
          monthAnchor={monthAnchor}
          today={today}
          describeDay={describeSecondPerson}
          onSelectDate={(date) => navigate(`/person/${SECOND_PERSON_ID}/record/${date}`)}
          onRename={(name) => savePersonName(SECOND_PERSON_ID, name)}
          emptyMessage={
            personRecords.length === 0
              ? 'まだ記録はありません。日付を押すと書けます。'
              : null
          }
        />
      </div>

      <div className="xl:grid xl:grid-cols-2 xl:items-start xl:gap-6">
        {/* ── 印の説明（1 人目のカレンダー） ── */}
        <Card className="mb-4">
          <p className="text-base font-bold text-ink-900">印の見かた</p>
          <p className="mb-2 text-base text-ink-500">
            {personNames[FIRST_PERSON_ID]}さんのカレンダーの印です
          </p>
          <ul className="space-y-1 text-base text-ink-700">
            {showsCrown && (
              <li>
                <span aria-hidden="true">👑</span> ウォーキングとトランポリンの両方
              </li>
            )}
            {visibleActivities.map((activity) => (
              <li key={activity.id}>
                <span aria-hidden="true">{activity.emoji}</span> {activity.name}
                {activity.targetMinutes}分
              </li>
            ))}
            <li>
              <span aria-hidden="true">🌱</span> 少し積み重ねた日（目標まで届かなくても）
            </li>
            <li>
              <span aria-hidden="true">🌿</span> おやすみの日（運動を休むと本人が決めた日）
            </li>
            <li>
              <span aria-hidden="true">🍰</span> 甘いものを楽しんだ日
            </li>
            {/* 数字だけでは何のことか分からないので、見かたを書いておく。
                絵文字ではなく文字で出しているぶん、説明も文字で示す。 */}
            <li className="flex items-center gap-1">
              <Clock size={16} aria-hidden="true" className="shrink-0 text-brand-700" />
              <span>
                <span className="font-bold text-brand-700">7H</span>{' '}
                その日の作業時間（7時間30分なら 7.5H）
              </span>
            </li>
            {/* 文の途中で行を折り返すと、その場所に空白が入ってしまう。
                日本語の文は 1 つの文字列にまとめて渡す。 */}
            <li>
              <span aria-hidden="true">💪</span>{' '}
              {`${personNames[SECOND_PERSON_ID]}さんの回数を書いた日（画面が広いときは、腕立て伏せ・腹筋・握力トレーニングの回数をこの順で出します）`}
            </li>
            <li>
              <span className="font-bold text-brand-700">7H</span>{' '}
              {`${personNames[SECOND_PERSON_ID]}さんの作業時間（7時間30分なら 7.5H）。日付を押すと、4 つの記録を書いたり直したりできます`}
            </li>
          </ul>
        </Card>

        <Card className="mb-4">
          <SectionTitle>{personNames[FIRST_PERSON_ID]}さんのまとめ</SectionTitle>
          <p className="text-base text-ink-700">
            {formatJapaneseMonth(monthKey)}は{' '}
            <span className="text-xl font-bold text-brand-700">{activeDays}日</span>{' '}
            積み重ねました
          </p>
          <p className="mt-2 text-base text-ink-500">
            日付をタップすると、その日の記録を見たり書いたりできます
          </p>
        </Card>
      </div>
    </Screen>
  )
}
