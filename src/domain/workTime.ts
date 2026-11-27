/**
 * 作業時間。
 *
 * ── これは何か ──────────────────────────────────
 * 「その日に何時間 作業したか」を残すためだけの記録。
 *
 * ── 健康の記録とは切り離してある ──────────────────
 * 作業時間は **ポイント・バッジ・ごほうび・連続日数に一切つながらない**。
 * 運動の記録（`DayRecord`）とも別の場所に置く。
 *
 * 理由は 2 つ。
 *   1. 母がすでに入れた記録を、この機能のために書き換えたくない
 *   2. 作業を頑張った日に「運動していない」と責められる形にしたくない
 *
 * 作業時間は **見えるだけ**。評価しない。
 * ──────────────────────────────────────────────
 *
 * ── 分で持つ ────────────────────────────────────
 * 中では必ず **分の整数** で持つ。
 * 7時間 = 420、7時間30分 = 450。
 * 小数の時間で持つと 7.1 + 0.2 のような誤差が出るため。
 */

import type { BusinessDate } from './date'

/** 1 日ぶんとして受け付ける上限（24 時間） */
export const MAX_WORK_MINUTES = 24 * 60

/** 入力で選べる「分」の刻み。母が迷わないよう 2 つだけにする。 */
export const WORK_MINUTE_STEPS = [0, 30] as const

/**
 * 作業時間の記録。
 *
 * `dayRecords` とは **別の store** に置く。
 * 同じ日に 1 件だけ持つ（`(userId, date)` を一意にする）。
 */
export interface WorkLog {
  id: string
  userId: string
  date: BusinessDate
  /** その日の作業時間（分・整数） */
  minutes: number
  createdAt: string
  updatedAt: string
}

/**
 * 保存してよい分数か調べる。
 *
 * 0 は「記録なし」と同じ扱いにするので、ここでは通す
 * （呼ぶ側が「0 なら消す」を選べるようにするため）。
 */
export function validateWorkMinutes(minutes: number): string | null {
  if (!Number.isFinite(minutes)) return '作業時間を入れてください'
  if (!Number.isInteger(minutes)) return '作業時間は分の単位で入れてください'
  if (minutes < 0) return '作業時間を入れてください'
  if (minutes > MAX_WORK_MINUTES) return '作業時間は24時間までにしてください'
  return null
}

/** 時間と分から、合計の分を作る */
export function toWorkMinutes(hours: number, minutes: number): number {
  const h = Number.isFinite(hours) ? Math.trunc(hours) : 0
  const m = Number.isFinite(minutes) ? Math.trunc(minutes) : 0
  return Math.max(0, h) * 60 + Math.max(0, m)
}

/** 合計の分を、時間と分に分ける */
export function splitWorkMinutes(minutes: number): { hours: number; minutes: number } {
  const safe = Number.isFinite(minutes) && minutes > 0 ? Math.trunc(minutes) : 0
  return { hours: Math.floor(safe / 60), minutes: safe % 60 }
}

/** 記録として意味のある値か（0 は「記録なし」と同じ） */
export function hasWorkTime(minutes: number | null | undefined): boolean {
  return typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0
}

/**
 * カレンダーのマスに出す短い表示。
 *
 * ── 決めごと ────────────────────────────────────
 * **勝手に丸めない。** 端数を切り捨てて「7H」と出すと、
 * 7時間30分 働いた日が 7時間 に見えてしまう。
 *
 *   ちょうど      7時間      → 7H
 *   30分の端数    7時間30分  → 7.5H
 *   それ以外      7時間20分  → 7H20
 *
 * 3 つめは、入力からは作れない（分は 0 か 30 しか選べない）。
 * 手で書き換えた控えなど、外から入ってきた値のための逃げ道。
 * ここで 7.3H のような **嘘の数字を出さない** ことを優先する。
 */
export function formatWorkHoursShort(minutes: number): string {
  if (!hasWorkTime(minutes)) return ''
  const { hours, minutes: rest } = splitWorkMinutes(minutes)
  if (rest === 0) return `${hours}H`
  if (rest === 30) return `${hours}.5H`
  return `${hours}H${rest}`
}

/**
 * 読み上げや詳細に出す、ふつうの言い方。
 *
 *   420 → 「7時間」
 *   450 → 「7時間30分」
 *    30 → 「30分」
 */
export function formatWorkTime(minutes: number): string {
  if (!hasWorkTime(minutes)) return ''
  const { hours, minutes: rest } = splitWorkMinutes(minutes)
  if (hours === 0) return `${rest}分`
  if (rest === 0) return `${hours}時間`
  return `${hours}時間${rest}分`
}

/** カレンダーの読み上げに足す一言 */
export function formatWorkTimeLabel(minutes: number): string {
  if (!hasWorkTime(minutes)) return ''
  return `作業時間 ${formatWorkTime(minutes)}`
}

/** 保存されている値を、壊れていても安全な形に整える */
export function normalizeWorkMinutes(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  const rounded = Math.trunc(value)
  if (rounded < 0) return 0
  if (rounded > MAX_WORK_MINUTES) return MAX_WORK_MINUTES
  return rounded
}

/** 日付から作業時間を引ける形にまとめる */
export function buildWorkMinutesByDate(
  logs: readonly WorkLog[],
): Map<BusinessDate, number> {
  const map = new Map<BusinessDate, number>()
  for (const log of logs) {
    const minutes = normalizeWorkMinutes(log.minutes)
    if (!hasWorkTime(minutes)) continue
    map.set(log.date, minutes)
  }
  return map
}

/** 期間内の合計（レポートなどで使えるように。いまは表示していない） */
export function sumWorkMinutes(logs: readonly WorkLog[]): number {
  return logs.reduce((sum, log) => sum + normalizeWorkMinutes(log.minutes), 0)
}
