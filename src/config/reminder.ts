/**
 * このビルドで、メールリマインドを使えるか。
 *
 * サーバーの場所はビルドのときに `VITE_REMINDER_API_ORIGIN` で決まる。
 * 何も設定しなければ null で、アプリは今までどおり **どこにも通信しない**。
 * （設定の手順は docs/REMINDER_SETUP.md）
 */

import { parseReminderApiOrigin } from './reminderOrigin'

export const REMINDER_API_ORIGIN: string | null = parseReminderApiOrigin(
  import.meta.env.VITE_REMINDER_API_ORIGIN,
)
