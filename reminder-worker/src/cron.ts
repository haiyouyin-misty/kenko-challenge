/**
 * 定期実行（Cron）。15 分ごとに、だれにリマインドを送るかを決めて送る。
 *
 * ── 送るのは、次がすべてそろったときだけ ──────────────
 *   1. 設定が「受け取る」（確認メールのボタンが押されている）
 *   2. いまが、予定の時刻を過ぎていて、遅れすぎていない
 *   3. **その日（その人の地域の日付）に、まだ記録していない**
 *   4. その時刻のぶんを、まだ送っていない（同じメールを 2 通送らない）
 *   5. 前のリマインドから近すぎない
 *   6. サービス全体の 1 日の上限を超えていない
 *
 * 1 人目と 2 人目は、設定も目印も別々に見る（片方の「記録した」を、もう片方に使わない）。
 */

import {
  buildReminderMail,
  checkReminderSchedule,
  decideReminder,
  REMINDER_TIME_ZONE,
  reminderSendKey,
  shiftLocalDate,
  toZonedNow,
} from '../../src/domain/reminder.ts'
import { numberSetting, type Env } from './env.ts'
import { MailSendError, type MailProvider } from './email.ts'
import { MAX_SEND_ATTEMPTS, ReminderStore, type ConfigRow } from './store.ts'

/** これより長く端末から連絡が無ければ、送らない（なくした端末などに送り続けない） */
export const STALE_INSTALLATION_DAYS = 30

export const DEFAULT_MAX_EMAILS_PER_DAY = 40

export interface CronResult {
  /** 送ったメールの数 */
  sent: number
  /** 送ろうとして送れなかった数 */
  failed: number
}

export function stopUrlFor(env: Env, config: Pick<ConfigRow, 'stop_token'>): string | undefined {
  if (!env.PUBLIC_ORIGIN || !config.stop_token) return undefined
  return `${env.PUBLIC_ORIGIN}/stop?t=${config.stop_token}`
}

async function handleConfig(
  config: ConfigRow,
  env: Env,
  store: ReminderStore,
  mail: MailProvider,
  now: Date,
  result: CronResult,
): Promise<void> {
  const checked = checkReminderSchedule({
    startMinutes: config.start_minutes,
    endMinutes: config.end_minutes,
    intervalMinutes: config.interval_minutes,
    timeZone: config.time_zone,
  })
  if (!checked.ok) return

  const zoned = toZonedNow(now, checked.value.timeZone)
  const [recorded, sends] = await Promise.all([
    store.isRecorded(config.installation_id, config.person_id, zoned.localDate),
    store.listSends(config.installation_id, config.person_id, zoned.localDate),
  ])

  const handledSlots = sends
    .filter((row) => row.status !== 'failed' || row.attempts >= MAX_SEND_ATTEMPTS)
    .map((row) => row.slot_minutes)
  const sentMinutes = sends
    .filter((row) => row.status === 'sent' && row.sent_minutes !== null)
    .map((row) => Number(row.sent_minutes))
  const decision = decideReminder({
    schedule: checked.value,
    now: zoned,
    recorded,
    handledSlots,
    lastSentMinutes: sentMinutes.length > 0 ? Math.max(...sentMinutes) : null,
  })
  if (!decision.send) return

  const claimed = await store.claimSend(
    config.installation_id,
    config.person_id,
    zoned.localDate,
    decision.slot,
    now,
  )
  if (!claimed) return

  const withinCap = await store.consume(
    'emails',
    zoned.localDate,
    numberSetting(env.MAX_EMAILS_PER_DAY, DEFAULT_MAX_EMAILS_PER_DAY),
  )
  if (!withinCap) {
    // 上限に達した日は、その時刻のぶんはあきらめる（あとで何通もまとめて届かないように）
    await store.finishSend(
      config.installation_id,
      config.person_id,
      zoned.localDate,
      decision.slot,
      { sent: false, giveUp: true },
      now,
    )
    return
  }

  const stopUrl = stopUrlFor(env, config)
  const content = buildReminderMail({
    kind: 'reminder',
    personId: config.person_id,
    displayName: config.display_name,
    stopUrl,
  })

  try {
    await mail.send({
      to: config.email,
      subject: content.subject,
      text: content.text,
      stopUrl,
      idempotencyKey: reminderSendKey(
        config.installation_id,
        config.person_id,
        zoned.localDate,
        decision.slot,
      ),
    })
    await store.finishSend(
      config.installation_id,
      config.person_id,
      zoned.localDate,
      decision.slot,
      { sent: true, minutes: zoned.minutes },
      now,
    )
    result.sent += 1
  } catch (error) {
    result.failed += 1
    await store.finishSend(
      config.installation_id,
      config.person_id,
      zoned.localDate,
      decision.slot,
      { sent: false, giveUp: !(error instanceof MailSendError) || error.permanent },
      now,
    )
  }
}

export async function runScheduled(
  env: Env,
  now: Date,
  mail: MailProvider,
): Promise<CronResult> {
  const store = new ReminderStore(env.DB)
  const result: CronResult = { sent: 0, failed: 0 }
  const lastSeenAfter = new Date(now.getTime() - STALE_INSTALLATION_DAYS * 86_400_000)
  const configs = await store.listActiveConfigs(lastSeenAfter)

  for (const config of configs) {
    try {
      await handleConfig(config, env, store, mail, now, result)
    } catch {
      // 1 人ぶんで何かあっても、ほかの人の分は止めない（中身はログに出さない）
      console.error('reminder: one schedule could not be processed')
    }
  }

  const today = toZonedNow(now, REMINDER_TIME_ZONE).localDate
  await store.cleanup(now, shiftLocalDate(today, -3))
  return result
}
