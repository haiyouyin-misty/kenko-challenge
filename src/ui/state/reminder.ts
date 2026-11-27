/**
 * メールリマインドの状態（画面から見える形）。
 *
 * プロバイダーの外で使われたとき（メールリマインドを使わないビルドなど）は、
 * 何もしない値を返す。画面はそれを見て、リマインドの欄を出さない。
 */

import { createContext, useContext } from 'react'
import type { ReminderPersonId } from '@/domain/reminder'
import type { LocalReminderSetting } from '@/data/reminderDb'

export type ReminderActionResult = { ok: true; message: string } | { ok: false; message: string }

export interface ReminderForm {
  email: string
  startMinutes: number
  endMinutes: number
  intervalMinutes: number
}

export interface ReminderContextValue {
  /** このビルドでメールリマインドを使えるか */
  available: boolean
  /** 端末の中の設定を読み終えたか */
  loaded: boolean
  /** 端末の中の設定を読めなかったときの文言 */
  loadError: string | null
  settings: Record<ReminderPersonId, LocalReminderSetting | null>
  /** サーバーへまだ届いていない「記録した」の目印の数 */
  pendingMarkers: number
  /** いま操作中の人 */
  busy: ReminderPersonId | null
  /** サーバーに何か預けているか（「すべて消す」の説明に使う） */
  hasRemoteData: boolean
  refreshStatuses(): Promise<void>
  enable(personId: ReminderPersonId, form: ReminderForm): Promise<ReminderActionResult>
  disable(personId: ReminderPersonId): Promise<ReminderActionResult>
  sendTest(personId: ReminderPersonId): Promise<ReminderActionResult>
  /**
   * サーバーに預けたものと、端末の中のリマインドの保存を全部消す。
   * サーバーへ届かなかったときは、`force` が無ければ消さずに失敗を返す。
   */
  forgetEverything(force?: boolean): Promise<ReminderActionResult>
}

const OK: ReminderActionResult = { ok: true, message: '' }

export const INERT_REMINDER: ReminderContextValue = {
  available: false,
  loaded: true,
  loadError: null,
  settings: { mother: null, son: null },
  pendingMarkers: 0,
  busy: null,
  hasRemoteData: false,
  refreshStatuses: async () => undefined,
  enable: async () => OK,
  disable: async () => OK,
  sendTest: async () => OK,
  forgetEverything: async () => OK,
}

export const ReminderContext = createContext<ReminderContextValue>(INERT_REMINDER)

export function useReminder(): ReminderContextValue {
  return useContext(ReminderContext)
}

/** リマインドを使っている（サーバーに設定があり、止められていない）か */
export function isReminderOn(setting: LocalReminderSetting | null): boolean {
  return Boolean(
    setting?.enabled && (setting.remoteStatus === 'pending' || setting.remoteStatus === 'active'),
  )
}
