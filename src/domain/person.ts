/**
 * 2 人分のカレンダー（2026-09-20 追加・記録項目は 2026-09-20 に確定）。
 *
 * ── 何のための仕組みか ──────────────────────────
 * カレンダーを 2 人分（1 人目・2 人目）並べて出し、
 * **日々の記録をそれぞれ独立して持つ**ための、名前と記録の形を決める。
 *
 * ⚠️ これは家族で記録を見せ合う機能では **ない**。
 * 記録は端末の中から一歩も出ない（CLAUDE.md §6 のまま）。
 * 共有・招待・クラウド同期は作らない。
 *
 * ── 決めごと ────────────────────────────────────
 * - **中の id は固定**（`mother` / `son`）。画面に出す名前とは別物。
 *   名前を何度変えても、記録の持ち主は変わらない
 * - **表示名を鍵にしない。** 2 人が同じ名前でも、記録は混ざらない
 * - 1 人目は **これまでの記録そのもの**（`dayRecords`）。1 件も作り変えない
 * - 2 人目は **別の入れ物**（`personRecords`）に持つ
 *
 * ── 2 人目の記録は 4 つだけ ──────────────────────
 *   腕立て伏せ（回）・腹筋（回）・握力トレーニング（回）・作業時間（分）
 *
 * 1 日 1 件。同じ日を書き直すときは **その日の 1 件だけ**を更新する。
 * ポイント・バッジ・ごほうび・登山・連続日数には **一切つながらない**。
 * 作業時間も、母の作業時間（`workLogs`）とは **別の入れ物**に入る。
 */

import type { BusinessDate } from './date'
import {
  formatWorkHoursShort,
  formatWorkTime,
  formatWorkTimeLabel,
  normalizeWorkMinutes,
} from './workTime'

/** 記録の持ち主。**画面に出す名前ではない。** */
export type PersonId = 'mother' | 'son'

export const PERSON_IDS: readonly PersonId[] = ['mother', 'son']

/** 1 人目。これまでの記録（`dayRecords`）の持ち主 */
export const FIRST_PERSON_ID: PersonId = 'mother'

/** 2 人目。今回足した、独立した記録の持ち主 */
export const SECOND_PERSON_ID: PersonId = 'son'

/** 最初に出す名前。いつでも変えられる */
export const DEFAULT_PERSON_NAMES: Readonly<Record<PersonId, string>> = {
  mother: '母',
  son: '息子',
}

/** 名前の長さの上限。カレンダーの見出しに収まる範囲 */
export const PERSON_NAME_MAX_LENGTH = 20

/**
 * 回数の上限。
 * 上限そのものが目的ではなく、**こわれた値を弾くため**の線。
 * ふつうの回数を制限しない広さにしてある。
 */
export const PERSON_COUNT_MAX = 9999

/** 1 日に入れられる作業時間の上限（24 時間） */
export const PERSON_WORK_MINUTES_MAX = 1440

/** 画面に出す名前。**記録とは別に持つ**（名前を変えても記録は動かない） */
export interface PersonName {
  personId: PersonId
  displayName: string
  updatedAt: string
}

/** 2 人目の、その日の記録（4 項目） */
export interface PersonDayValues {
  /** 腕立て伏せ（回） */
  pushUps: number
  /** 腹筋（回） */
  sitUps: number
  /** 握力トレーニング（回）。ハンドグリップなどの回数で、握力計の kg ではない */
  gripReps: number
  /** 作業時間（分）。**分の整数で持つ**（1.5 時間のような小数で持たない） */
  workMinutes: number
}

/** 保存されている 1 日ぶん */
export interface PersonDayRecord extends PersonDayValues {
  id: string
  personId: PersonId
  date: BusinessDate
  createdAt: string
  updatedAt: string
}

export const EMPTY_PERSON_DAY: PersonDayValues = {
  pushUps: 0,
  sitUps: 0,
  gripReps: 0,
  workMinutes: 0,
}

/** 回数の 3 項目。画面の並び順もこの順にする */
export const PERSON_COUNT_FIELDS = [
  { key: 'pushUps', label: '腕立て伏せ', short: '腕', quick: [10, 20, 30, 50] },
  { key: 'sitUps', label: '腹筋', short: '腹', quick: [10, 20, 30, 50] },
  { key: 'gripReps', label: '握力トレーニング', short: '握', quick: [20, 50, 100] },
] as const

export type PersonCountKey = (typeof PERSON_COUNT_FIELDS)[number]['key']

/**
 * 作業時間の、よく使う長さ（分）。
 * 7時間・8時間のような「1 日ぶん」まで入れてあるので、
 * ふだんの日はボタン 1 つで終わる（選ぶ操作を増やさない）。
 */
export const PERSON_WORK_QUICK_MINUTES = [30, 60, 120, 240, 360, 420, 480] as const

export function isPersonId(value: unknown): value is PersonId {
  return value === 'mother' || value === 'son'
}

/**
 * 保存庫や控えから読んだ名前を、画面に出せる形にする。
 * 空・こわれた値は **既定の名前** として読むだけで、書き戻さない。
 */
export function normalizePersonName(value: unknown, personId: PersonId): string {
  if (typeof value !== 'string') return DEFAULT_PERSON_NAMES[personId]
  const trimmed = value.trim()
  if (trimmed.length === 0) return DEFAULT_PERSON_NAMES[personId]
  return trimmed.slice(0, PERSON_NAME_MAX_LENGTH)
}

export type PersonNameCheck = { ok: true; value: string } | { ok: false; message: string }

/**
 * 入力された名前を確かめる。
 *
 * 責める言い方はしない（CLAUDE.md §1・§10）。
 * 前後の空白は取り除く。空白だけは名前として扱わない。
 */
export function checkPersonName(input: string): PersonNameCheck {
  const trimmed = input.trim()
  if (trimmed.length === 0) {
    return { ok: false, message: '名前を入れてください' }
  }
  if (trimmed.length > PERSON_NAME_MAX_LENGTH) {
    return {
      ok: false,
      message: `名前は${PERSON_NAME_MAX_LENGTH}文字までにしてください`,
    }
  }
  return { ok: true, value: trimmed }
}

/**
 * 保存されている回数を、安全な形に整える。
 * こわれた値（文字・NaN・負の数・大きすぎる数）は落として 0 にする。
 */
export function normalizePersonCount(value: unknown): number {
  const count = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(count) || count <= 0) return 0
  return Math.min(Math.trunc(count), PERSON_COUNT_MAX)
}

/**
 * 保存庫や控えから読んだ 1 日ぶんを、画面に出せる形にする。
 *
 * ⚠️ 欄が無い・こわれている場合は **その欄だけ 0** にする。
 * 1 つのせいでその日の記録ごと消さない。
 */
export function normalizePersonDayValues(value: unknown): PersonDayValues {
  if (typeof value !== 'object' || value === null) return { ...EMPTY_PERSON_DAY }
  const raw = value as Partial<Record<keyof PersonDayValues, unknown>>
  return {
    pushUps: normalizePersonCount(raw.pushUps),
    sitUps: normalizePersonCount(raw.sitUps),
    gripReps: normalizePersonCount(raw.gripReps),
    workMinutes: normalizeWorkMinutes(raw.workMinutes),
  }
}

/**
 * いま保存されている値に、**書き換えたい欄だけ**を重ねる。
 *
 * ⚠️ これが「腕立てだけ直したら、腹筋と作業時間が消えた」を防ぐ仕組み。
 * 渡されなかった欄は、そのまま残る。
 */
export function mergePersonDayValues(
  base: PersonDayValues,
  patch: Partial<PersonDayValues>,
): PersonDayValues {
  const merged = { ...base }
  if (patch.pushUps !== undefined) merged.pushUps = normalizePersonCount(patch.pushUps)
  if (patch.sitUps !== undefined) merged.sitUps = normalizePersonCount(patch.sitUps)
  if (patch.gripReps !== undefined) merged.gripReps = normalizePersonCount(patch.gripReps)
  if (patch.workMinutes !== undefined) {
    merged.workMinutes = normalizeWorkMinutes(patch.workMinutes)
  }
  return merged
}

/** 4 項目とも 0（＝その日は「記録なし」） */
export function isPersonDayEmpty(values: PersonDayValues): boolean {
  return (
    values.pushUps === 0 &&
    values.sitUps === 0 &&
    values.gripReps === 0 &&
    values.workMinutes === 0
  )
}

export type PersonCountCheck = { ok: true; value: number } | { ok: false; message: string }

/**
 * 入力された回数を確かめる。
 * 空欄は 0（＝入れていない）として扱う。
 */
export function checkPersonCount(input: string, label: string): PersonCountCheck {
  const trimmed = input.trim()
  if (trimmed.length === 0) return { ok: true, value: 0 }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, message: `${label}は、0 以上の整数で入れてください` }
  }
  const count = Number(trimmed)
  if (!Number.isFinite(count)) {
    return { ok: false, message: `${label}は、0 以上の整数で入れてください` }
  }
  if (count > PERSON_COUNT_MAX) {
    return { ok: false, message: `${label}は${PERSON_COUNT_MAX}回までにしてください` }
  }
  return { ok: true, value: count }
}

export type PersonWorkCheck = { ok: true; value: number } | { ok: false; message: string }

/** 入力された作業時間（時間・分）を確かめる */
export function checkPersonWorkMinutes(hours: number, minutes: number): PersonWorkCheck {
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || hours < 0 || minutes < 0) {
    return { ok: false, message: '作業時間を入れてください' }
  }
  const total = Math.trunc(hours) * 60 + Math.trunc(minutes)
  if (total > PERSON_WORK_MINUTES_MAX) {
    return { ok: false, message: '作業時間は24時間までにしてください' }
  }
  return { ok: true, value: total }
}

/**
 * 読み上げ用の説明。印だけに頼らない（CLAUDE.md §8）。
 * 「腕立て伏せ30回、腹筋20回、握力トレーニング50回、作業時間 7時間30分」
 */
export function describePersonDay(values: PersonDayValues): string {
  const parts: string[] = []
  for (const field of PERSON_COUNT_FIELDS) {
    const count = values[field.key]
    if (count > 0) parts.push(`${field.label}${count}回`)
  }
  const work = formatWorkTimeLabel(values.workMinutes)
  if (work) parts.push(work)
  return parts.length > 0 ? parts.join('、') : '記録なし'
}

/**
 * カレンダーのマスに出す、回数の短い表示。
 * 「30・20・50」のように、入っているものだけを決まった順で並べる。
 */
export function formatPersonCounts(values: PersonDayValues): string {
  return PERSON_COUNT_FIELDS.map((field) => values[field.key])
    .filter((count) => count > 0)
    .join('・')
}

/** カレンダーのマスに出す、作業時間の短い表示（7H / 7.5H） */
export function formatPersonWorkShort(minutes: number): string {
  return formatWorkHoursShort(normalizeWorkMinutes(minutes))
}

/** 詳しい画面に出す作業時間（7時間30分） */
export function formatPersonWorkTime(minutes: number): string {
  return formatWorkTime(normalizeWorkMinutes(minutes))
}

/** その日の記録を探す（無ければ null） */
export function findPersonRecord(
  records: readonly PersonDayRecord[],
  date: BusinessDate,
): PersonDayRecord | null {
  return records.find((record) => record.date === date) ?? null
}

/** その日の値（記録が無ければ 4 項目とも 0） */
export function personDayValues(record: PersonDayRecord | null): PersonDayValues {
  if (!record) return { ...EMPTY_PERSON_DAY }
  return {
    pushUps: record.pushUps,
    sitUps: record.sitUps,
    gripReps: record.gripReps,
    workMinutes: record.workMinutes,
  }
}
