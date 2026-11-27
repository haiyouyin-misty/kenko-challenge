/**
 * サーバー側の保存（D1 / SQLite）。SQL はここにだけ書く。
 *
 * ⚠️ 健康データは扱わない。列そのものが無い（migrations/0001_init.sql）。
 */

import type { ReminderPersonId } from '../../src/domain/reminder.ts'
import type { D1Like } from './env.ts'

export type ConfigStatus = 'pending' | 'active' | 'stopped'

export interface InstallationRow {
  id: string
  secret_hash: string
  created_at: string
  last_seen_at: string
}

export interface ConfigRow {
  installation_id: string
  person_id: ReminderPersonId
  display_name: string
  email: string
  status: ConfigStatus
  start_minutes: number
  end_minutes: number
  interval_minutes: number
  time_zone: string
  confirm_token_hash: string | null
  confirm_expires_at: string | null
  stop_token: string | null
  updated_at: string
}

export interface SendRow {
  slot_minutes: number
  status: 'sending' | 'sent' | 'failed'
  attempts: number
  sent_minutes: number | null
}

/** 送りかけて失敗したものを、何回までやり直すか */
export const MAX_SEND_ATTEMPTS = 3

const DAY_MS = 86_400_000

export class ReminderStore {
  private readonly db: D1Like

  constructor(db: D1Like) {
    this.db = db
  }

  /* ---- 端末 ---- */

  getInstallation(id: string): Promise<InstallationRow | null> {
    return this.db.prepare('SELECT * FROM installations WHERE id = ?').bind(id).first<InstallationRow>()
  }

  async countInstallations(): Promise<number> {
    const row = await this.db
      .prepare('SELECT COUNT(*) AS count FROM installations')
      .first<{ count: number }>()
    return Number(row?.count ?? 0)
  }

  async createInstallation(id: string, secretHash: string, now: Date): Promise<void> {
    const iso = now.toISOString()
    await this.db
      .prepare(
        'INSERT INTO installations (id, secret_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?)',
      )
      .bind(id, secretHash, iso, iso)
      .run()
  }

  async touchInstallation(id: string, now: Date): Promise<void> {
    await this.db
      .prepare('UPDATE installations SET last_seen_at = ? WHERE id = ?')
      .bind(now.toISOString(), id)
      .run()
  }

  /** 端末に関わるものを全部消す（アプリの「すべて消す」から呼ばれる） */
  async deleteInstallation(id: string): Promise<void> {
    for (const table of ['reminder_configs', 'recorded_markers', 'reminder_sends']) {
      await this.db.prepare(`DELETE FROM ${table} WHERE installation_id = ?`).bind(id).run()
    }
    await this.db.prepare('DELETE FROM installations WHERE id = ?').bind(id).run()
  }

  /* ---- だれに・いつ送るか ---- */

  getConfig(installationId: string, personId: ReminderPersonId): Promise<ConfigRow | null> {
    return this.db
      .prepare('SELECT * FROM reminder_configs WHERE installation_id = ? AND person_id = ?')
      .bind(installationId, personId)
      .first<ConfigRow>()
  }

  async saveConfig(row: ConfigRow): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO reminder_configs (
           installation_id, person_id, display_name, email, status,
           start_minutes, end_minutes, interval_minutes, time_zone,
           confirm_token_hash, confirm_expires_at, stop_token, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (installation_id, person_id) DO UPDATE SET
           display_name = excluded.display_name,
           email = excluded.email,
           status = excluded.status,
           start_minutes = excluded.start_minutes,
           end_minutes = excluded.end_minutes,
           interval_minutes = excluded.interval_minutes,
           time_zone = excluded.time_zone,
           confirm_token_hash = excluded.confirm_token_hash,
           confirm_expires_at = excluded.confirm_expires_at,
           stop_token = excluded.stop_token,
           updated_at = excluded.updated_at`,
      )
      .bind(
        row.installation_id,
        row.person_id,
        row.display_name,
        row.email,
        row.status,
        row.start_minutes,
        row.end_minutes,
        row.interval_minutes,
        row.time_zone,
        row.confirm_token_hash,
        row.confirm_expires_at,
        row.stop_token,
        row.updated_at,
      )
      .run()
  }

  /** その人の設定と、目印・送った控えを消す（リマインドを OFF にしたとき） */
  async deleteConfig(installationId: string, personId: ReminderPersonId): Promise<void> {
    for (const table of ['reminder_configs', 'recorded_markers', 'reminder_sends']) {
      await this.db
        .prepare(`DELETE FROM ${table} WHERE installation_id = ? AND person_id = ?`)
        .bind(installationId, personId)
        .run()
    }
  }

  findConfigByConfirmHash(hash: string): Promise<ConfigRow | null> {
    return this.db
      .prepare('SELECT * FROM reminder_configs WHERE confirm_token_hash = ?')
      .bind(hash)
      .first<ConfigRow>()
  }

  findConfigByStopToken(token: string): Promise<ConfigRow | null> {
    return this.db
      .prepare('SELECT * FROM reminder_configs WHERE stop_token = ?')
      .bind(token)
      .first<ConfigRow>()
  }

  /**
   * メールから止められたとき。
   * 送り先のアドレスは **すぐ消す**（もう使わないので持たない）。
   * 行は残し、アプリに「メールから止まっている」と伝えられるようにする。
   */
  async stopConfig(installationId: string, personId: ReminderPersonId, now: Date): Promise<void> {
    await this.db
      .prepare(
        `UPDATE reminder_configs
           SET status = 'stopped', email = '', confirm_token_hash = NULL,
               confirm_expires_at = NULL, stop_token = NULL, updated_at = ?
         WHERE installation_id = ? AND person_id = ?`,
      )
      .bind(now.toISOString(), installationId, personId)
      .run()
    await this.db
      .prepare('DELETE FROM recorded_markers WHERE installation_id = ? AND person_id = ?')
      .bind(installationId, personId)
      .run()
  }

  /** 送ってよい人の一覧（しばらく端末から連絡が無いものは除く） */
  async listActiveConfigs(lastSeenAfter: Date): Promise<ConfigRow[]> {
    const { results } = await this.db
      .prepare(
        `SELECT c.* FROM reminder_configs c
           JOIN installations i ON i.id = c.installation_id
          WHERE c.status = 'active' AND i.last_seen_at >= ?`,
      )
      .bind(lastSeenAfter.toISOString())
      .all<ConfigRow>()
    return results
  }

  /* ---- その日に記録したか ---- */

  async putMarker(
    installationId: string,
    personId: ReminderPersonId,
    localDate: string,
    recorded: boolean,
    now: Date,
  ): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO recorded_markers (installation_id, person_id, local_date, recorded, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (installation_id, person_id, local_date) DO UPDATE SET
           recorded = excluded.recorded, updated_at = excluded.updated_at`,
      )
      .bind(installationId, personId, localDate, recorded ? 1 : 0, now.toISOString())
      .run()
  }

  async isRecorded(
    installationId: string,
    personId: ReminderPersonId,
    localDate: string,
  ): Promise<boolean> {
    const row = await this.db
      .prepare(
        `SELECT recorded FROM recorded_markers
          WHERE installation_id = ? AND person_id = ? AND local_date = ?`,
      )
      .bind(installationId, personId, localDate)
      .first<{ recorded: number }>()
    return Number(row?.recorded ?? 0) === 1
  }

  /* ---- 同じメールを 2 通送らない ---- */

  async listSends(
    installationId: string,
    personId: ReminderPersonId,
    localDate: string,
  ): Promise<SendRow[]> {
    const { results } = await this.db
      .prepare(
        `SELECT slot_minutes, status, attempts, sent_minutes FROM reminder_sends
          WHERE installation_id = ? AND person_id = ? AND local_date = ?`,
      )
      .bind(installationId, personId, localDate)
      .all<SendRow>()
    return results
  }

  /**
   * その時刻のぶんを「いまから送る」と押さえる。押さえられたときだけ true。
   *
   * 定期実行が同時に 2 回走っても、行の一意性（主キー）でどちらか一方しか押さえられない。
   * 送りかけて失敗したものは、決めた回数まではやり直せる。
   */
  async claimSend(
    installationId: string,
    personId: ReminderPersonId,
    localDate: string,
    slot: number,
    now: Date,
  ): Promise<boolean> {
    const iso = now.toISOString()
    const inserted = await this.db
      .prepare(
        `INSERT INTO reminder_sends
           (installation_id, person_id, local_date, slot_minutes, status, attempts, sent_minutes, updated_at)
         VALUES (?, ?, ?, ?, 'sending', 1, NULL, ?)
         ON CONFLICT (installation_id, person_id, local_date, slot_minutes) DO NOTHING`,
      )
      .bind(installationId, personId, localDate, slot, iso)
      .run()
    if (inserted.meta.changes === 1) return true

    const retried = await this.db
      .prepare(
        `UPDATE reminder_sends SET status = 'sending', attempts = attempts + 1, updated_at = ?
          WHERE installation_id = ? AND person_id = ? AND local_date = ? AND slot_minutes = ?
            AND status = 'failed' AND attempts < ?`,
      )
      .bind(iso, installationId, personId, localDate, slot, MAX_SEND_ATTEMPTS)
      .run()
    return retried.meta.changes === 1
  }

  async finishSend(
    installationId: string,
    personId: ReminderPersonId,
    localDate: string,
    slot: number,
    result: { sent: true; minutes: number } | { sent: false; giveUp?: boolean },
    now: Date,
  ): Promise<void> {
    if (result.sent) {
      await this.db
        .prepare(
          `UPDATE reminder_sends SET status = 'sent', sent_minutes = ?, updated_at = ?
            WHERE installation_id = ? AND person_id = ? AND local_date = ? AND slot_minutes = ?`,
        )
        .bind(result.minutes, now.toISOString(), installationId, personId, localDate, slot)
        .run()
      return
    }
    await this.db
      .prepare(
        `UPDATE reminder_sends SET status = 'failed',
                attempts = CASE WHEN ? THEN ? ELSE attempts END, updated_at = ?
          WHERE installation_id = ? AND person_id = ? AND local_date = ? AND slot_minutes = ?`,
      )
      .bind(
        result.giveUp ? 1 : 0,
        MAX_SEND_ATTEMPTS,
        now.toISOString(),
        installationId,
        personId,
        localDate,
        slot,
      )
      .run()
  }

  /* ---- 回数の上限 ---- */

  /**
   * 回数を 1 つ数え、上限以内なら true。
   * 数えてから比べるので、同時に呼ばれても上限を超えて許すことはない。
   */
  async consume(bucket: string, day: string, limit: number): Promise<boolean> {
    const row = await this.db
      .prepare(
        `INSERT INTO rate_counters (bucket, day, count) VALUES (?, ?, 1)
         ON CONFLICT (bucket, day) DO UPDATE SET count = count + 1
         RETURNING count`,
      )
      .bind(bucket, day)
      .first<{ count: number }>()
    return Number(row?.count ?? Number.POSITIVE_INFINITY) <= limit
  }

  /* ---- 片付け ---- */

  /**
   * もう要らないものを消す（データを持ちすぎない）。
   *   - 目印・送った控え・回数 … 3 日より前
   *   - 確認されないまま期限が切れた設定（メールアドレスごと）
   *   - 設定の無い端末（作って 2 日たったもの）
   *   - 60 日以上連絡の無い端末（設定ごと）
   */
  async cleanup(now: Date, oldestKeptDate: string): Promise<void> {
    await this.db
      .prepare('DELETE FROM recorded_markers WHERE local_date < ?')
      .bind(oldestKeptDate)
      .run()
    await this.db.prepare('DELETE FROM reminder_sends WHERE local_date < ?').bind(oldestKeptDate).run()
    await this.db.prepare('DELETE FROM rate_counters WHERE day < ?').bind(oldestKeptDate).run()
    await this.db
      .prepare(
        `DELETE FROM reminder_configs
          WHERE status = 'pending' AND confirm_expires_at IS NOT NULL AND confirm_expires_at < ?`,
      )
      .bind(now.toISOString())
      .run()

    const abandonedBefore = new Date(now.getTime() - 60 * DAY_MS).toISOString()
    const { results: abandoned } = await this.db
      .prepare('SELECT id FROM installations WHERE last_seen_at < ?')
      .bind(abandonedBefore)
      .all<{ id: string }>()
    for (const row of abandoned) await this.deleteInstallation(row.id)

    await this.db
      .prepare(
        `DELETE FROM installations
          WHERE created_at < ?
            AND NOT EXISTS (SELECT 1 FROM reminder_configs c WHERE c.installation_id = installations.id)`,
      )
      .bind(new Date(now.getTime() - 2 * DAY_MS).toISOString())
      .run()
  }
}
