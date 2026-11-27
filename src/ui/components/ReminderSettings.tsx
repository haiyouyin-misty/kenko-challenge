/**
 * 設定の画面の「メールリマインド」（2026-10-19 追加）。
 *
 * 1 人目・2 人目を **別々に** 設定する（ON / OFF・送り先・時刻・間かく）。
 * 見出しはカレンダーと同じ名前（変えられる名前）を使い、中の id は固定のまま。
 *
 * ── 決めごと ──────────────────────────────────────
 * - 最初は OFF。本人が「メールで知らせてもらう」を押すまで何も送らない
 * - 初めて始めるときは、サーバーで使う情報を先に読んでもらう
 * - 送り先には確認メールが届き、その中のボタンを押すまで始まらない
 *   （打ち間違えたアドレスや、他人のアドレスへ送り続けないため）
 * - 状態は色だけで見せない（文字と記号を付ける）
 */

import { useEffect, useId, useRef, useState } from 'react'
import {
  describeReminderSlots,
  formatReminderClock,
  formatReminderInterval,
  REMINDER_DEFAULT_SCHEDULE,
  REMINDER_INTERVAL_OPTIONS,
  REMINDER_PERSON_IDS,
  reminderTimeOptions,
  type ReminderPersonId,
} from '@/domain/reminder'
import type { LocalReminderSetting } from '@/data/reminderDb'
import { useAppData } from '../state/appData'
import { isReminderOn, useReminder, type ReminderForm } from '../state/reminder'
import { Card, SectionTitle } from './primitives'

const TIME_OPTIONS = reminderTimeOptions()

/** サーバーで使う情報の説明（実装と同じ内容にしておくこと） */
export const REMINDER_PRIVACY_NOTE =
  'メールで知らせるために、送り先のメールアドレス・宛名（カレンダーの名前）・時間帯と間かく・その日に記録したかどうか（はい／いいえ）だけを、リマインド用のサーバーで使います。運動の内容・回数・時間・体重・体調などの記録は送りません。'

function statusText(setting: LocalReminderSetting | null): { icon: string; text: string } {
  if (setting?.remoteStatus === 'stopped') return { icon: '⏸', text: 'メールから止めています' }
  if (!setting || !isReminderOn(setting)) return { icon: '—', text: '使っていません' }
  if (setting.remoteStatus === 'pending') return { icon: '✉', text: '確認待ち（メールのボタンを押すと始まります）' }
  return { icon: '✓', text: 'リマインド中' }
}

function formFrom(setting: LocalReminderSetting | null): ReminderForm {
  return {
    email: setting?.email ?? '',
    startMinutes: setting?.startMinutes ?? REMINDER_DEFAULT_SCHEDULE.startMinutes,
    endMinutes: setting?.endMinutes ?? REMINDER_DEFAULT_SCHEDULE.endMinutes,
    intervalMinutes: setting?.intervalMinutes ?? REMINDER_DEFAULT_SCHEDULE.intervalMinutes,
  }
}

function PersonReminder({ personId }: { personId: ReminderPersonId }) {
  const { personNames } = useAppData()
  const reminder = useReminder()
  const setting = reminder.settings[personId]
  const name = personNames[personId]
  const idBase = useId()

  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<ReminderForm>(() => formFrom(setting))
  const [message, setMessage] = useState('')

  const on = isReminderOn(setting)
  const status = statusText(setting)
  const busy = reminder.busy === personId
  const firstTime = !setting?.consentedAt

  /* メールのボタンで始まった・メールから止められた、のように
     **この画面の外で** 状態が変わったら、前の知らせ（「確認メールを送りました」など）を下げる。
     この画面で押した結果の知らせは残す。 */
  const remoteStatus = setting?.remoteStatus ?? 'none'
  const previousStatus = useRef(remoteStatus)
  useEffect(() => {
    const before = previousStatus.current
    previousStatus.current = remoteStatus
    if (before === remoteStatus) return
    if (remoteStatus === 'active' || remoteStatus === 'stopped') {
      if (before === 'pending' || before === 'active') setMessage('')
    }
  }, [remoteStatus])

  const openForm = () => {
    setForm(formFrom(setting))
    setMessage('')
    setEditing(true)
  }

  const save = async () => {
    const result = await reminder.enable(personId, form)
    setMessage(result.message)
    if (result.ok) setEditing(false)
  }

  const stop = async () => {
    const result = await reminder.disable(personId)
    setMessage(result.message)
    if (result.ok) setEditing(false)
  }

  const test = async () => {
    const result = await reminder.sendTest(personId)
    setMessage(result.message)
  }

  const preview = describeReminderSlots({ ...form, timeZone: REMINDER_DEFAULT_SCHEDULE.timeZone })

  return (
    <div className="rounded-2xl bg-ink-50 p-4" data-testid={`reminder-${personId}`}>
      <h3 className="text-lg font-bold text-ink-900">{name}さん</h3>
      <p className="mt-1 text-base text-ink-700">
        <span aria-hidden="true">{status.icon}</span> {status.text}
      </p>

      {on && setting && !editing && (
        <dl className="mt-2 space-y-1 text-base text-ink-700">
          <div>
            <dt className="inline">送り先：</dt>
            <dd className="inline break-all font-bold text-ink-900">{setting.email}</dd>
          </div>
          <div>
            <dt className="inline">時刻：</dt>
            <dd className="inline font-bold text-ink-900">{describeReminderSlots(setting)}</dd>
          </div>
          <div className="text-ink-500">記録がまだの日だけ送ります。記録したら、その日はもう送りません。</div>
        </dl>
      )}

      {editing ? (
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor={`${idBase}-email`} className="block text-base font-bold text-ink-900">
              送り先のメールアドレス
            </label>
            <input
              id={`${idBase}-email`}
              type="email"
              inputMode="email"
              autoComplete="email"
              value={form.email}
              maxLength={254}
              onChange={(event) => setForm((previous) => ({ ...previous, email: event.target.value }))}
              className="mt-1 w-full rounded-2xl border-2 border-ink-200 px-3 py-2 text-base"
            />
          </div>

          <div className="flex flex-wrap gap-3">
            <div>
              <label htmlFor={`${idBase}-start`} className="block text-base font-bold text-ink-900">
                最初のリマインド
              </label>
              <select
                id={`${idBase}-start`}
                value={form.startMinutes}
                onChange={(event) => {
                  const startMinutes = Number(event.target.value)
                  setForm((previous) => ({
                    ...previous,
                    startMinutes,
                    endMinutes: Math.max(previous.endMinutes, startMinutes),
                  }))
                }}
                className="mt-1 min-h-11 rounded-2xl border-2 border-ink-200 px-3 py-2 text-base"
              >
                {TIME_OPTIONS.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {formatReminderClock(minutes)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${idBase}-interval`} className="block text-base font-bold text-ink-900">
                その後
              </label>
              <select
                id={`${idBase}-interval`}
                value={form.intervalMinutes}
                onChange={(event) =>
                  setForm((previous) => ({ ...previous, intervalMinutes: Number(event.target.value) }))
                }
                className="mt-1 min-h-11 rounded-2xl border-2 border-ink-200 px-3 py-2 text-base"
              >
                {REMINDER_INTERVAL_OPTIONS.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {formatReminderInterval(minutes)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${idBase}-end`} className="block text-base font-bold text-ink-900">
                終わり
              </label>
              <select
                id={`${idBase}-end`}
                value={form.endMinutes}
                onChange={(event) =>
                  setForm((previous) => ({ ...previous, endMinutes: Number(event.target.value) }))
                }
                className="mt-1 min-h-11 rounded-2xl border-2 border-ink-200 px-3 py-2 text-base"
              >
                {TIME_OPTIONS.filter((minutes) => minutes >= form.startMinutes).map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {formatReminderClock(minutes)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <p className="text-base text-ink-700">
            {preview} に、その日の記録がまだのときだけ送ります。記録したら、その日はもう送りません。
          </p>

          {firstTime && (
            <p className="rounded-2xl bg-white px-4 py-3 text-base text-ink-700">
              <span aria-hidden="true">🔒</span> {REMINDER_PRIVACY_NOTE}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void save()}
              disabled={busy}
              className="btn btn-primary min-h-12 px-4 text-base"
            >
              {setting?.remoteStatus === 'active' ? '保存する' : 'この内容で始める（確認メールを送る）'}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false)
                setMessage('')
              }}
              disabled={busy}
              className="btn btn-quiet min-h-12 px-4 text-base"
            >
              やめる
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {!on && (
            <button
              type="button"
              onClick={openForm}
              disabled={busy}
              className="btn btn-secondary min-h-12 px-4 text-base"
            >
              メールで知らせてもらう
            </button>
          )}
          {on && setting?.remoteStatus === 'active' && (
            <button
              type="button"
              onClick={() => void test()}
              disabled={busy}
              className="btn btn-secondary min-h-12 px-4 text-base"
            >
              テストメールを送る
            </button>
          )}
          {on && (
            <button
              type="button"
              onClick={openForm}
              disabled={busy}
              className="btn btn-quiet min-h-12 px-4 text-base"
            >
              {setting?.remoteStatus === 'pending' ? '確認メールを送り直す・設定を変える' : '設定を変える'}
            </button>
          )}
          {(on || setting?.remoteStatus === 'stopped') && (
            <button
              type="button"
              onClick={() => void stop()}
              disabled={busy}
              className="btn btn-quiet min-h-12 px-4 text-base"
            >
              リマインドを止める
            </button>
          )}
        </div>
      )}

      <p role="status" aria-live="polite" className="mt-2 min-h-6 text-base font-bold text-brand-700">
        {message}
      </p>
    </div>
  )
}

export function ReminderSettings() {
  const reminder = useReminder()
  const { refreshStatuses } = reminder

  /* 画面を開いたとき・この画面に戻ってきたときに、
     確認メールのボタンが押されたか等を確かめ直す
     （スマートフォンでメールのボタンを押して、パソコンに戻ってくる流れを想定） */
  useEffect(() => {
    if (!reminder.available || !reminder.loaded) return
    void refreshStatuses()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshStatuses()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [reminder.available, reminder.loaded, refreshStatuses])

  if (!reminder.available) return null

  return (
    <Card className="mb-4">
      <SectionTitle>メールリマインド</SectionTitle>
      <p className="mb-3 text-base text-ink-700">
        {'その日の記録がまだのときだけ、決めた時刻にメールでお知らせします。1 人ずつ、別々に決められます。'}
      </p>
      {reminder.loadError && <p className="mb-3 text-base text-ink-900">{reminder.loadError}</p>}
      {reminder.pendingMarkers > 0 && (
        <p className="mb-3 text-base text-ink-700" data-testid="reminder-pending">
          <span aria-hidden="true">📶</span>{' '}
          {'インターネットにつながったら、今日の記録が済んだことをお知らせ用のサーバーへ伝えます。それまでは、記録していてもメールが届くことがあります。'}
        </p>
      )}
      <div className="space-y-3">
        {REMINDER_PERSON_IDS.map((personId) => (
          <PersonReminder key={personId} personId={personId} />
        ))}
      </div>
    </Card>
  )
}
