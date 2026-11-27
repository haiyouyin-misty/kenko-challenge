/**
 * 日付ユーティリティ（JST 固定）
 *
 * このアプリの「今日」は常に日本時間で判定する。
 *
 * 設計方針:
 *   日付は `yyyy-MM-dd` の文字列（BusinessDate）で持ち、
 *   計算は UTC 深夜に固定した Date を経由して行う。
 *   これにより、実行環境のタイムゾーンが何であっても結果が変わらない。
 *   （JS の Date をローカル時刻のまま加減算すると、夏時間やタイムゾーンで
 *     日付が 1 日ずれる。この層でその危険を封じ込める。）
 */

/** `yyyy-MM-dd` 形式の日付。アプリ内の日付キーは全てこの型で扱う。 */
export type BusinessDate = string

/** `yyyy-MM` 形式の月キー。 */
export type MonthKey = string

/** `yyyy-Www` 形式の ISO 週キー（月曜始まり）。 */
export type WeekKey = string

const JST_TIME_ZONE = 'Asia/Tokyo'
const MS_PER_DAY = 86_400_000
const BUSINESS_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

const jstParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: JST_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

/** 実時刻（Date）を日本時間の BusinessDate に変換する。 */
export function toBusinessDate(instant: Date = new Date()): BusinessDate {
  const parts = jstParts.formatToParts(instant)
  let year = ''
  let month = ''
  let day = ''
  for (const part of parts) {
    if (part.type === 'year') year = part.value
    else if (part.type === 'month') month = part.value
    else if (part.type === 'day') day = part.value
  }
  return `${year}-${month}-${day}`
}

/** 日本時間での「今日」。 */
export function todayJst(now: Date = new Date()): BusinessDate {
  return toBusinessDate(now)
}

/** BusinessDate として妥当な文字列か（存在しない日付も弾く）。 */
export function isValidBusinessDate(value: unknown): value is BusinessDate {
  if (typeof value !== 'string' || !BUSINESS_DATE_PATTERN.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const utc = new Date(Date.UTC(year, month - 1, day))
  // 2026-02-30 のような繰り上がる日付を検出する
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  )
}

function assertBusinessDate(value: BusinessDate): void {
  if (!isValidBusinessDate(value)) {
    throw new RangeError(`Invalid business date: ${String(value)}`)
  }
}

/** 内部計算用: BusinessDate → UTC 深夜のミリ秒。 */
function toUtcMillis(date: BusinessDate): number {
  assertBusinessDate(date)
  const [year, month, day] = date.split('-').map(Number)
  return Date.UTC(year, month - 1, day)
}

/** 内部計算用: UTC 深夜のミリ秒 → BusinessDate。 */
function fromUtcMillis(millis: number): BusinessDate {
  const utc = new Date(millis)
  return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`
}

/** 日数を加算する（負数で減算）。 */
export function addDays(date: BusinessDate, amount: number): BusinessDate {
  return fromUtcMillis(toUtcMillis(date) + amount * MS_PER_DAY)
}

/** `to - from` の日数差。to が未来なら正。 */
export function differenceInDays(from: BusinessDate, to: BusinessDate): number {
  return Math.round((toUtcMillis(to) - toUtcMillis(from)) / MS_PER_DAY)
}

/** 曜日番号。0=日曜 … 6=土曜。 */
export function getDayOfWeek(date: BusinessDate): number {
  return new Date(toUtcMillis(date)).getUTCDay()
}

/** その週の月曜日。 */
export function startOfWeek(date: BusinessDate): BusinessDate {
  const dayOfWeek = getDayOfWeek(date)
  // 日曜(0) は前の月曜まで 6 日戻る
  const offset = (dayOfWeek + 6) % 7
  return addDays(date, -offset)
}

/** その週の日曜日。 */
export function endOfWeek(date: BusinessDate): BusinessDate {
  return addDays(startOfWeek(date), 6)
}

/** 同じ週（月曜〜日曜）に属するか。 */
export function isSameWeek(a: BusinessDate, b: BusinessDate): boolean {
  return startOfWeek(a) === startOfWeek(b)
}

/** その月の 1 日。 */
export function startOfMonth(date: BusinessDate): BusinessDate {
  return `${date.slice(0, 7)}-01`
}

/** その月の末日（うるう年も正しく扱う）。 */
export function endOfMonth(date: BusinessDate): BusinessDate {
  const [year, month] = date.split('-').map(Number)
  // 翌月 0 日 = 当月末日
  return fromUtcMillis(Date.UTC(year, month, 0))
}

/** `yyyy-MM` の月キー。 */
export function getMonthKey(date: BusinessDate): MonthKey {
  assertBusinessDate(date)
  return date.slice(0, 7)
}

/** 同じ月か。 */
export function isSameMonth(a: BusinessDate, b: BusinessDate): boolean {
  return getMonthKey(a) === getMonthKey(b)
}

/**
 * ISO 8601 の週キー（`yyyy-Www`）。
 * 週の所属年は「その週の木曜日が属する年」で決まるため、
 * 年末年始で暦年とずれることがある（例: 2027-01-01 は 2026-W53）。
 */
export function getWeekKey(date: BusinessDate): WeekKey {
  const thursday = addDays(startOfWeek(date), 3)
  const isoYear = Number(thursday.slice(0, 4))
  const firstThursday = addDays(startOfWeek(`${isoYear}-01-04`), 3)
  const weekNumber = Math.round(differenceInDays(firstThursday, thursday) / 7) + 1
  return `${isoYear}-W${pad2(weekNumber)}`
}

/** from 〜 to（両端含む）の日付を昇順で返す。 */
export function eachDayOfInterval(from: BusinessDate, to: BusinessDate): BusinessDate[] {
  const total = differenceInDays(from, to)
  if (total < 0) return []
  const days: BusinessDate[] = []
  for (let offset = 0; offset <= total; offset += 1) {
    days.push(addDays(from, offset))
  }
  return days
}

/** date を含む週（月曜〜日曜）の 7 日分。 */
export function daysOfWeek(date: BusinessDate): BusinessDate[] {
  return eachDayOfInterval(startOfWeek(date), endOfWeek(date))
}

/** 文字列比較で足りるが、意図を明示するための比較関数。 */
export function compareBusinessDate(a: BusinessDate, b: BusinessDate): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export function isBefore(a: BusinessDate, b: BusinessDate): boolean {
  return a < b
}

export function isAfter(a: BusinessDate, b: BusinessDate): boolean {
  return a > b
}

const WEEKDAY_LABELS_JA = ['日', '月', '火', '水', '木', '金', '土'] as const

/** 「日」「月」… の 1 文字曜日ラベル。 */
export function getWeekdayLabelJa(date: BusinessDate): string {
  return WEEKDAY_LABELS_JA[getDayOfWeek(date)]
}

/* ==========================================================================
   月間カレンダーの並べ方（2026-09-14 追加）

   ⚠️ **ここは見た目だけの決めごと。**
   ポイント・バッジ・レポート・連続日数の「週」は、これまでどおり
   **月曜〜日曜**（`startOfWeek` / `endOfWeek`）。こちらを変えても、そちらは動かない。

   日本の月めくりカレンダーでふつうの **日曜日を左端** にする。
   以前は月曜始まりで、数え方の「週」と同じ並びにしていたが、
   母が見慣れた壁掛けカレンダーと並びが違うと、日付を探しにくい。
   ========================================================================== */

/** カレンダーの左端の曜日（0 = 日曜）。表示だけに使う */
export const CALENDAR_WEEK_START = 0

/** カレンダーの曜日見出し（左から）。左端の曜日から自動で並べる */
export const CALENDAR_WEEKDAY_LABELS: readonly string[] = Array.from(
  { length: 7 },
  (_, i) => WEEKDAY_LABELS_JA[(CALENDAR_WEEK_START + i) % 7]!,
)

/** その日が、カレンダーの左から何列目か（0〜6） */
export function getCalendarColumn(date: BusinessDate): number {
  return (getDayOfWeek(date) - CALENDAR_WEEK_START + 7) % 7
}

/**
 * 月間カレンダーに並べる日付。
 *
 * 1 日の前と末日のあとを、前の月・次の月の日で埋め、**7 の倍数** にそろえる。
 * 日曜始まりなので、1 日が日曜なら左端、月曜なら左から 2 列目、土曜なら右端。
 * 日付そのもの（`yyyy-MM-dd`）は変えない。並べる位置だけを決める。
 */
export function buildCalendarMonthDays(dateInMonth: BusinessDate): BusinessDate[] {
  const monthStart = startOfMonth(dateInMonth)
  const monthEnd = endOfMonth(dateInMonth)
  const gridStart = addDays(monthStart, -getCalendarColumn(monthStart))
  const gridEnd = addDays(monthEnd, 6 - getCalendarColumn(monthEnd))
  return eachDayOfInterval(gridStart, gridEnd)
}

/** 「8月3日(月)」形式。 */
export function formatJapaneseDate(date: BusinessDate): string {
  const [, month, day] = date.split('-').map(Number)
  return `${month}月${day}日(${getWeekdayLabelJa(date)})`
}

/** 「2026年8月3日(月)」形式。 */
export function formatJapaneseDateWithYear(date: BusinessDate): string {
  const year = Number(date.slice(0, 4))
  return `${year}年${formatJapaneseDate(date)}`
}

/** 「2026年8月」形式。 */
export function formatJapaneseMonth(month: MonthKey): string {
  const [year, monthNumber] = month.split('-').map(Number)
  return `${year}年${monthNumber}月`
}

/**
 * 目標日までの残り日数。
 * 当日なら 0、過ぎていれば負数を返す。
 */
export function getDaysUntil(target: BusinessDate, from: BusinessDate): number {
  return differenceInDays(from, target)
}
