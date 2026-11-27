/**
 * メールリマインド（2026-10-19 追加）の決めごと。純粋関数だけ。
 *
 * ── このファイルの立場 ────────────────────────────
 * アプリ（ブラウザ）と、メールを送るサーバー（`reminder-worker/`）の
 * **両方が同じこの 1 つを使う**。
 * 「いつ送るか」「何を書くか」「どんな値を受け付けるか」を 2 か所に書くと、
 * 片方だけ直して食い違うので、ここに 1 つだけ置く。
 *
 * サーバーは Node / Cloudflare Workers でそのまま読み込むため、
 * **実行時に読み込む import を持たない**（型だけの import は消えるので可）。
 *
 * ── 健康データとの関係 ────────────────────────────
 * ここで扱うのは
 *   ・だれ（`mother` / `son` の固定 id）
 *   ・送り先のメールアドレス
 *   ・送る時間帯と間かく
 *   ・その日に「記録したか（はい / いいえ）」
 * だけ。運動の中身・回数・時間・体重・体調・ポイントは **型にも出てこない**。
 * ──────────────────────────────────────────────
 */

import type { PersonId } from './person'

export type ReminderPersonId = PersonId

export const REMINDER_PERSON_IDS: readonly ReminderPersonId[] = ['mother', 'son']

/**
 * リマインドの日付と時刻を数えるタイムゾーン。
 *
 * ⚠️ **アプリの「今日」（JST 固定・CLAUDE.md §5）と必ずそろえる。**
 * 「記録した」の目印は、アプリが JST で数えた日付で送られる。
 * サーバーが別のタイムゾーンで「今日」を数えると、
 * 記録したのに「まだ」と判定してメールを送ってしまう。
 * そのため、選べるのは今のところ Asia/Tokyo だけにしてある。
 */
export const REMINDER_TIME_ZONE = 'Asia/Tokyo'
export const SUPPORTED_REMINDER_TIME_ZONES: readonly string[] = [REMINDER_TIME_ZONE]

/** 2 通目以降の間かく（分）。5 分ごとのような細かい間かくは作らない */
export const REMINDER_INTERVAL_OPTIONS: readonly number[] = [60, 120, 180, 240]

/** 選べる時刻（深夜・早朝には送らない） */
export const REMINDER_EARLIEST_MINUTES = 6 * 60
export const REMINDER_LATEST_MINUTES = 23 * 60 + 30
export const REMINDER_TIME_STEP_MINUTES = 30

/** 1 人 1 日に送るのはここまで（しつこくしない） */
export const REMINDER_MAX_SLOTS_PER_DAY = 6

/**
 * 予定の時刻から、どれだけ遅れても送ってよいか（分）。
 * サーバーの定期実行は 15 分ごと。何回か止まっても拾えるが、
 * 予定から大きく遅れたメール（深夜など）は送らない。
 */
export const REMINDER_SEND_GRACE_MINUTES = 45

/** 前のリマインドから、少なくともこれだけ空ける（設定を途中で変えたときの連続送信を防ぐ） */
export const REMINDER_MIN_SPACING_MINUTES = 50

export const REMINDER_EMAIL_MAX_LENGTH = 254
export const REMINDER_NAME_MAX_LENGTH = 20

export interface ReminderSchedule {
  /** 最初に送る時刻（0 時からの分） */
  startMinutes: number
  /** これより後には送らない（0 時からの分。最初の時刻と同じなら 1 回だけ） */
  endMinutes: number
  /** 2 通目以降の間かく（分） */
  intervalMinutes: number
  timeZone: string
}

export const REMINDER_DEFAULT_SCHEDULE: ReminderSchedule = {
  startMinutes: 18 * 60,
  endMinutes: 22 * 60,
  intervalMinutes: 120,
  timeZone: REMINDER_TIME_ZONE,
}

export type ReminderCheck<T> = { ok: true; value: T } | { ok: false; message: string }

export function isReminderPersonId(value: unknown): value is ReminderPersonId {
  return value === 'mother' || value === 'son'
}

/* ==========================================================================
   時刻と間かく
   ========================================================================== */

/** 選べる時刻の一覧（06:00〜23:30・30 分きざみ） */
export function reminderTimeOptions(): number[] {
  const options: number[] = []
  for (
    let minutes = REMINDER_EARLIEST_MINUTES;
    minutes <= REMINDER_LATEST_MINUTES;
    minutes += REMINDER_TIME_STEP_MINUTES
  ) {
    options.push(minutes)
  }
  return options
}

/** 18:00 の形 */
export function formatReminderClock(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return `${String(hours).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
}

/** 2時間ごと の形 */
export function formatReminderInterval(intervalMinutes: number): string {
  return `${intervalMinutes / 60}時間ごと`
}

function isWholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

/** その日に送る時刻の一覧（最初の時刻から、終わりの時刻まで） */
export function listReminderSlots(schedule: ReminderSchedule): number[] {
  const slots: number[] = []
  if (schedule.intervalMinutes <= 0) return [schedule.startMinutes]
  for (
    let minutes = schedule.startMinutes;
    minutes <= schedule.endMinutes;
    minutes += schedule.intervalMinutes
  ) {
    slots.push(minutes)
  }
  return slots
}

/** 18:00・20:00・22:00 の形 */
export function describeReminderSlots(schedule: ReminderSchedule): string {
  return listReminderSlots(schedule).map(formatReminderClock).join('・')
}

/**
 * 送る時間帯と間かくを確かめる。
 * 受け取った値は信用しない（サーバーへ届いた値もここを通す）。
 */
export function checkReminderSchedule(input: unknown): ReminderCheck<ReminderSchedule> {
  if (typeof input !== 'object' || input === null) {
    return { ok: false, message: '時刻を選んでください' }
  }
  const raw = input as Record<string, unknown>
  const options = reminderTimeOptions()

  if (!isWholeNumber(raw.startMinutes) || !options.includes(raw.startMinutes)) {
    return { ok: false, message: '最初のリマインドの時刻を選んでください' }
  }
  if (!isWholeNumber(raw.endMinutes) || !options.includes(raw.endMinutes)) {
    return { ok: false, message: '終わりの時刻を選んでください' }
  }
  if (raw.endMinutes < raw.startMinutes) {
    return { ok: false, message: '終わりの時刻は、最初の時刻と同じか、あとにしてください' }
  }
  if (!isWholeNumber(raw.intervalMinutes) || !REMINDER_INTERVAL_OPTIONS.includes(raw.intervalMinutes)) {
    return { ok: false, message: '間かくを選んでください' }
  }
  const timeZone = raw.timeZone === undefined ? REMINDER_TIME_ZONE : raw.timeZone
  if (typeof timeZone !== 'string' || !SUPPORTED_REMINDER_TIME_ZONES.includes(timeZone)) {
    return { ok: false, message: 'タイムゾーンを確かめてください' }
  }

  const schedule: ReminderSchedule = {
    startMinutes: raw.startMinutes,
    endMinutes: raw.endMinutes,
    intervalMinutes: raw.intervalMinutes,
    timeZone,
  }
  if (listReminderSlots(schedule).length > REMINDER_MAX_SLOTS_PER_DAY) {
    return {
      ok: false,
      message: `1日に送るのは${REMINDER_MAX_SLOTS_PER_DAY}回までにしてください。間かくを広げるか、時間を短くしてください`,
    }
  }
  return { ok: true, value: schedule }
}

/* ==========================================================================
   メールアドレス・名前
   ========================================================================== */

/** 制御文字（改行など）。メールのヘッダーに入ると、ほかの欄を作れてしまう */
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/
/** 名前から取り除く文字（制御文字と、山かっこ） */
// eslint-disable-next-line no-control-regex
const NAME_UNSAFE_CHARACTERS = /[\u0000-\u001f\u007f<>]/g

/**
 * メールアドレスの形を確かめる（巨大な正規表現は使わない）。
 * 前後の空白を取り除き、「何か@何か.何か」の形で、空白・区切り記号が無いこと。
 */
export function checkReminderEmail(input: unknown): ReminderCheck<string> {
  if (typeof input !== 'string') return { ok: false, message: 'メールアドレスを入れてください' }
  const value = input.trim()
  if (value.length === 0) return { ok: false, message: 'メールアドレスを入れてください' }
  if (
    value.length > REMINDER_EMAIL_MAX_LENGTH ||
    CONTROL_CHARACTERS.test(value) ||
    /[\s,;<>()[\]"\\]/.test(value) ||
    !/^[^@]+@[^@]+\.[^@.]+$/.test(value) ||
    value.startsWith('.') ||
    value.includes('..')
  ) {
    return {
      ok: false,
      message: 'メールアドレスの形を確かめてください（例: name@example.com）',
    }
  }
  return { ok: true, value }
}

/** メールの宛名に使う名前。制御文字を落とし、長さをそろえる */
export function sanitizeReminderName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const cleaned = Array.from(value.replace(NAME_UNSAFE_CHARACTERS, '').trim())
    .slice(0, REMINDER_NAME_MAX_LENGTH)
    .join('')
  return cleaned.length > 0 ? cleaned : fallback
}

/* ==========================================================================
   「今日」と「いま何時か」
   ========================================================================== */

const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export function isLocalDate(value: unknown): value is string {
  if (typeof value !== 'string' || !LOCAL_DATE_PATTERN.test(value)) return false
  const [year, month, day] = value.split('-').map(Number) as [number, number, number]
  const utc = new Date(Date.UTC(year, month - 1, day))
  return (
    utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day
  )
}

/** 日付をずらす（月末・年末・うるう年も正しく扱う） */
export function shiftLocalDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number]
  const shifted = new Date(Date.UTC(year, month - 1, day) + days * 86_400_000)
  return [
    shifted.getUTCFullYear(),
    String(shifted.getUTCMonth() + 1).padStart(2, '0'),
    String(shifted.getUTCDate()).padStart(2, '0'),
  ].join('-')
}

export interface ZonedNow {
  /** その地域の日付（yyyy-MM-dd） */
  localDate: string
  /** その地域の 0 時からの分 */
  minutes: number
}

/**
 * ある瞬間が、そのタイムゾーンで「何日の何時何分か」。
 *
 * ⚠️ UTC に 9 時間を足すような書き方はしない。
 * サーバーの定期実行は UTC で動くので、日付の切り替わりで
 * 「10/19 の記録が 10/20 扱い」になる事故を、ここで封じ込める。
 */
export function toZonedNow(instant: Date, timeZone: string): ZonedNow {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant)
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00'
  const hour = Number(get('hour')) % 24
  return {
    localDate: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: hour * 60 + Number(get('minute')),
  }
}

/* ==========================================================================
   送るかどうか（サーバーの定期実行が使う）
   ========================================================================== */

/**
 * いまが、どの予定の時刻にあたるか。
 * 予定の時刻を過ぎていて、遅れが許す範囲なら、その時刻。なければ null。
 */
export function findDueSlot(
  schedule: ReminderSchedule,
  minutes: number,
  graceMinutes = REMINDER_SEND_GRACE_MINUTES,
): number | null {
  let due: number | null = null
  for (const slot of listReminderSlots(schedule)) {
    if (slot <= minutes) due = slot
  }
  if (due === null) return null
  return minutes - due <= graceMinutes ? due : null
}

export type ReminderDecision =
  | { send: true; slot: number }
  | {
      send: false
      reason: 'outside-window' | 'recorded' | 'already-sent' | 'too-soon'
    }

export interface ReminderDecisionInput {
  schedule: ReminderSchedule
  now: ZonedNow
  /** その日（`now.localDate`）に記録したか */
  recorded: boolean
  /** その日にすでに扱った（送った・送りかけた）予定の時刻 */
  handledSlots: readonly number[]
  /** その日に最後にリマインドを送った時刻（0 時からの分）。無ければ null */
  lastSentMinutes: number | null
}

/**
 * いま、この人にリマインドを送るか。
 *
 * 送らない理由は 4 つ:
 *   - 時間帯の外（まだ早い・遅れすぎ）
 *   - **その日はもう記録している**（いちばん大事な決め）
 *   - その時刻の分はもう扱った（同じメールを 2 通送らない）
 *   - 前のリマインドから近すぎる
 */
export function decideReminder(input: ReminderDecisionInput): ReminderDecision {
  const slot = findDueSlot(input.schedule, input.now.minutes)
  if (slot === null) return { send: false, reason: 'outside-window' }
  if (input.recorded) return { send: false, reason: 'recorded' }
  if (input.handledSlots.includes(slot)) return { send: false, reason: 'already-sent' }
  if (
    input.lastSentMinutes !== null &&
    input.now.minutes - input.lastSentMinutes < REMINDER_MIN_SPACING_MINUTES
  ) {
    return { send: false, reason: 'too-soon' }
  }
  return { send: true, slot }
}

/** 同じメールを 2 通送らないための鍵（定期実行が何回走っても同じになる） */
export function reminderSendKey(
  installationId: string,
  personId: ReminderPersonId,
  localDate: string,
  slot: number,
): string {
  return `${installationId}:${personId}:${localDate}:${slot}`
}

/* ==========================================================================
   メールの文面
   ========================================================================== */

export type ReminderMailKind = 'reminder' | 'test' | 'confirm'

export interface ReminderMailInput {
  kind: ReminderMailKind
  personId: ReminderPersonId
  displayName: string
  /** 「止める」ページ（リマインド・テスト） */
  stopUrl?: string
  /** 「始める」ページ（確認） */
  confirmUrl?: string
}

export interface ReminderMail {
  subject: string
  text: string
}

const MAIL_SIGNATURE = '健康チャレンジ'

/**
 * メールの文面を作る。
 *
 * ── 書かないもの ──────────────────────────────────
 * 運動の内容・回数・時間・体重・体調・ポイント・連続日数。
 * メールはロック画面や他人の目に触れることがあるので、**健康の中身は 1 つも書かない**。
 * そもそもサーバーはそれらを知らない（受け取っていない）。
 *
 * ── 言い方 ──────────────────────────────────────
 * 責めない・急かさない（CLAUDE.md §1）。
 * 「途切れます」「してください！」のような言い方はしない。
 * 体調がすぐれない日は休んでよいことも書く（§9）。
 */
export function buildReminderMail(input: ReminderMailInput): ReminderMail {
  const name = sanitizeReminderName(input.displayName, input.personId === 'mother' ? '母' : '息子')
  const footer = [
    '',
    '――',
    'このメールは、健康チャレンジの「メールリマインド」を設定した方にお送りしています。',
    'リマインドは、アプリの「設定」からいつでも止められます。',
    ...(input.stopUrl ? ['このメールから止める場合は、こちらを開いてください。', input.stopUrl] : []),
    '',
    MAIL_SIGNATURE,
  ]

  if (input.kind === 'confirm') {
    return {
      subject: '健康チャレンジ：メールリマインドの確認',
      text: [
        `${name}さん`,
        '',
        '健康チャレンジの「メールリマインド」に、このメールアドレスが登録されました。',
        'リマインドを受け取る場合は、下のページを開いて「リマインドを受け取る」を押してください。',
        input.confirmUrl ?? '',
        '',
        '心当たりがない場合は、このメールは気にせず、そのままにしてください。',
        'ボタンを押さなければ、リマインドは届きません。',
        '',
        MAIL_SIGNATURE,
      ].join('\n'),
    }
  }

  if (input.kind === 'test') {
    return {
      subject: '健康チャレンジ：テストメール',
      text: [
        `${name}さん`,
        '',
        'これはテストメールです。',
        'メールリマインドは、このメールアドレスに届きます。',
        '記録がまだの日だけ、設定した時刻にお知らせします。',
        ...footer,
      ].join('\n'),
    }
  }

  const body =
    input.personId === 'son'
      ? [
          '今日はまだ記録が確認できていません。',
          '腕立て伏せ・腹筋・握力トレーニング・作業時間など、時間があるときに今日の分を入れておきましょう。',
        ]
      : [
          '今日はまだ健康チャレンジの記録が確認できていません。',
          '時間があるときに、記録してみましょう。',
          '体調がすぐれない日は、無理せずお休みしても大丈夫です。',
        ]

  return {
    subject: '健康チャレンジ：今日の記録のお知らせ',
    text: [
      `${name}さん`,
      '',
      ...body,
      '',
      '記録済みの場合は、このメールは気にしないでください。',
      ...footer,
    ].join('\n'),
  }
}

/* ==========================================================================
   「記録した」の目印（アプリが使う）
   ========================================================================== */

/**
 * サーバーへ送る目印。**これがアプリからサーバーへ出る記録の情報のすべて。**
 * 中身は「だれが・何日に・記録したか（はい / いいえ）」だけ。
 */
export interface RecordedMarker {
  personId: ReminderPersonId
  localDate: string
  recorded: boolean
}

/** 送りそこねた目印の控え（端末の中だけに置く） */
export interface ReminderOutboxRow extends RecordedMarker {
  key: string
  /** サーバーが受け取ったか */
  synced: boolean
  attempts: number
  /** 次に送ってよい時刻（ミリ秒）。0 ならすぐ */
  nextAttemptAt: number
}

export function outboxKey(personId: ReminderPersonId, localDate: string): string {
  return `${personId}:${localDate}`
}

export interface MarkerPlanPerson {
  personId: ReminderPersonId
  /** この人のリマインドが ON か（OFF の人については何も送らない） */
  enabled: boolean
  /** 今日の記録があるか */
  recordedToday: boolean
}

/**
 * 今日の目印のうち、新しく送る必要があるもの。
 *
 * - リマインドが OFF の人のぶんは **何も作らない**（送らない）
 * - 記録していない日は、何も送らない（「まだです」をわざわざ知らせない）
 * - 送ったあとで記録が消えたときだけ「記録なし」に直す
 * - 前の日の状態を、次の日へ持ち越さない（鍵に日付が入っている）
 */
export function planMarkerUpserts(input: {
  today: string
  persons: readonly MarkerPlanPerson[]
  outbox: readonly ReminderOutboxRow[]
}): ReminderOutboxRow[] {
  const byKey = new Map(input.outbox.map((row) => [row.key, row]))
  const upserts: ReminderOutboxRow[] = []
  for (const person of input.persons) {
    if (!person.enabled) continue
    const key = outboxKey(person.personId, input.today)
    const existing = byKey.get(key)
    if (!existing && !person.recordedToday) continue
    if (existing && existing.recorded === person.recordedToday) continue
    upserts.push({
      key,
      personId: person.personId,
      localDate: input.today,
      recorded: person.recordedToday,
      synced: false,
      attempts: 0,
      nextAttemptAt: 0,
    })
  }
  return upserts
}

/** 送りそこねたときの待ち時間（1 分・2 分・4 分… 最大 30 分） */
export function nextRetryDelayMs(attempts: number): number {
  const base = 60_000 * 2 ** Math.max(0, attempts)
  return Math.min(base, 30 * 60_000)
}

/** もう送っても意味のない古い目印か（サーバーは昨日より前を受け取らない） */
export function isStaleMarkerDate(localDate: string, today: string): boolean {
  return localDate < shiftLocalDate(today, -1)
}
