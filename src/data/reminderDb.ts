/**
 * メールリマインドの、端末の中の保存（2026-10-19 追加）。
 *
 * ── 健康の記録とは **別のデータベース** ────────────────
 * 健康の記録（`mother-health-app`）には 1 行も足さない・版も上げない。
 * リマインドのためのものは、ここ（`mother-health-reminder`）にだけ置く。
 *
 *   - 健康の記録の移行・控え（バックアップ）・計算に、一切入り込まない
 *   - 控えの JSON にメールアドレスや端末の合言葉が混ざらない
 *   - リマインドをやめたら、このデータベースごと消せる
 *
 * ── 置くもの ──────────────────────────────────────
 *   device   … この端末の id と合言葉（サーバーで本人の端末だと確かめるため）
 *   settings … 人ごとの送り先・時間帯・ON/OFF（だれの設定かは固定の id）
 *   outbox   … サーバーへまだ届いていない「記録した」の目印（日付と はい/いいえ だけ）
 * ──────────────────────────────────────────────
 */

import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { ReminderOutboxRow, ReminderPersonId } from '@/domain/reminder'

export const REMINDER_DB_NAME = 'mother-health-reminder'
export const REMINDER_DB_VERSION = 1

/** サーバーから見た状態 */
export type ReminderRemoteStatus = 'none' | 'pending' | 'active' | 'stopped'

export interface ReminderDevice {
  id: 'this-device'
  installationId: string
  secret: string
  /** サーバーに登録できたか */
  registered: boolean
  createdAt: string
}

export interface LocalReminderSetting {
  personId: ReminderPersonId
  /** この人のリマインドを使っているか（サーバーに設定がある） */
  enabled: boolean
  email: string
  /** メールの宛名として最後にサーバーへ渡した名前 */
  displayName: string
  startMinutes: number
  endMinutes: number
  intervalMinutes: number
  timeZone: string
  remoteStatus: ReminderRemoteStatus
  /** 送る情報の説明を読んで、始めた日時 */
  consentedAt: string | null
  updatedAt: string
}

interface ReminderDBSchema extends DBSchema {
  device: { key: string; value: ReminderDevice }
  settings: { key: string; value: LocalReminderSetting }
  outbox: { key: string; value: ReminderOutboxRow }
}

type ReminderDB = IDBPDatabase<ReminderDBSchema>

let dbPromise: Promise<ReminderDB> | null = null

export function getReminderDB(): Promise<ReminderDB> {
  if (!dbPromise) {
    dbPromise = openDB<ReminderDBSchema>(REMINDER_DB_NAME, REMINDER_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('device')) db.createObjectStore('device', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'personId' })
        }
        if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'key' })
      },
      terminated() {
        dbPromise = null
      },
    })
  }
  return dbPromise
}

export async function closeReminderDB(): Promise<void> {
  if (!dbPromise) return
  try {
    ;(await dbPromise).close()
  } catch {
    // 開けていない接続は閉じる必要がない
  } finally {
    dbPromise = null
  }
}

export async function getDevice(): Promise<ReminderDevice | null> {
  return (await (await getReminderDB()).get('device', 'this-device')) ?? null
}

export async function saveDevice(device: ReminderDevice): Promise<void> {
  await (await getReminderDB()).put('device', device)
}

export async function listReminderSettings(): Promise<LocalReminderSetting[]> {
  return (await getReminderDB()).getAll('settings')
}

export async function saveReminderSetting(setting: LocalReminderSetting): Promise<void> {
  await (await getReminderDB()).put('settings', setting)
}

export async function listOutbox(): Promise<ReminderOutboxRow[]> {
  return (await getReminderDB()).getAll('outbox')
}

export async function putOutboxRows(rows: readonly ReminderOutboxRow[]): Promise<void> {
  if (rows.length === 0) return
  const db = await getReminderDB()
  const tx = db.transaction('outbox', 'readwrite')
  for (const row of rows) await tx.store.put(row)
  await tx.done
}

export async function deleteOutboxRows(keys: readonly string[]): Promise<void> {
  if (keys.length === 0) return
  const db = await getReminderDB()
  const tx = db.transaction('outbox', 'readwrite')
  for (const key of keys) await tx.store.delete(key)
  await tx.done
}

/**
 * このデータベースをまるごと消す（「すべての記録を消す」から呼ぶ）。
 * ほかのタブが開いたままだと消し終わらないことがあるので、待つのは少しだけにする。
 */
export async function deleteReminderDatabase(timeoutMs = 3000): Promise<boolean> {
  await closeReminderDB()
  return Promise.race([
    deleteDB(REMINDER_DB_NAME).then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs)),
  ])
}
