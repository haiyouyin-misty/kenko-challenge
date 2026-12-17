import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { formatJapaneseDateWithYear } from '@/domain/date'
import { localRepository } from '@/data/localRepository'
import { createId, nowIso } from '@/data/ids'
import { validateBackup } from '@/data/repository'
import { Card, ChoiceChip, Screen, SectionTitle } from '../components/primitives'
import { ReminderSettings } from '../components/ReminderSettings'
import { useAppData } from '../state/appData'
import { failureMessage } from '../state/failureMessage'
import { useReminder } from '../state/reminder'

type Notice = { tone: 'ok' | 'info'; text: string } | null

export function SettingsScreen() {
  const { profile, settings, records, totalPoints, today, reload } = useAppData()
  const reminder = useReminder()
  const [notice, setNotice] = useState<Notice>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  /** メールリマインドを止める連絡が届かなかったとき、それでも消すかを選べるようにする */
  const [reminderForgetFailed, setReminderForgetFailed] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const periodTrackingEnabled = settings?.periodTrackingEnabled === true

  /**
   * 任意機能なので、本人が明示的に ON にしたときだけ画面を出す。
   * 押し間違いで切り替わらないよう、値を反転させず「使う / 使わない」を直接指定する。
   */
  const handleSetPeriodTracking = async (enabled: boolean) => {
    if (!profile || enabled === periodTrackingEnabled) return
    try {
      await localRepository.saveAppSettings({
        id: settings?.id ?? createId(),
        userId: profile.id,
        periodTrackingEnabled: enabled,
        onboardingCompleted: settings?.onboardingCompleted ?? true,
        updatedAt: nowIso(),
      })
      await reload()
    } catch (error) {
      setNotice({ tone: 'info', text: failureMessage(error, '設定を変えられませんでした。') })
    }
  }

  const handleExport = async () => {
    if (!profile) return
    try {
      const data = await localRepository.exportAll(profile.id)
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `健康チャレンジ-バックアップ-${today}.json`
      link.click()
      URL.revokeObjectURL(url)
      setNotice({ tone: 'ok', text: 'バックアップを書き出しました' })
    } catch (error) {
      setNotice({ tone: 'info', text: failureMessage(error, '書き出せませんでした。') })
    }
  }

  const handleImportFile = async (file: File) => {
    let parsed: unknown
    try {
      parsed = JSON.parse(await file.text())
    } catch {
      setNotice({ tone: 'info', text: 'このファイルは、記録の控えではないようです' })
      return
    }
    // 取り込む前に必ず調べる。こわれた控えを入れてしまわないため。
    const checked = validateBackup(parsed)
    if (!checked.ok) {
      setNotice({ tone: 'info', text: checked.message })
      return
    }
    try {
      const result = await localRepository.importAll(checked.data)
      if (!result.applied) {
        setNotice({
          tone: 'info',
          text: 'この控えは、いまの記録とは別に始めた記録のものです。いまの記録を守るため、読み込みませんでした。いまの記録はそのままです。',
        })
        return
      }
    } catch {
      // 途中まで入ることはない（丸ごと取り消される）ので、そのことも伝える
      setNotice({
        tone: 'info',
        text: '控えを読み込めませんでした。いまの記録はそのままです。もう一度お試しください。',
      })
      return
    }
    await reload()
    setNotice({ tone: 'ok', text: '控えから記録をもどしました' })
  }

  const handleDeleteAll = async (forceReminder = false) => {
    /* メールリマインドを使っていれば、先にサーバーへ「止めて・消して」と伝える。
       端末の記録だけ消すと、サーバーがメールを送り続けてしまうため。
       届かなかったときは消さずに知らせ、それでも消すかを選んでもらう。 */
    const forgotten = await reminder.forgetEverything(forceReminder)
    if (!forgotten.ok) {
      setReminderForgetFailed(true)
      setNotice({ tone: 'info', text: forgotten.message })
      return
    }
    try {
      await localRepository.clearAll()
      await reload()
    } catch {
      setNotice({ tone: 'info', text: '削除できませんでした。もう一度お試しください。' })
    }
  }

  return (
    <Screen>
      <h1 className="mb-4 text-2xl font-bold text-ink-900">設定</h1>

      {notice && (
        <p
          role="status"
          className="mb-4 rounded-2xl bg-brand-100 px-4 py-3 text-base font-bold text-brand-800"
        >
          {notice.text}
        </p>
      )}

      {/* ── 利用状況 ── */}
      <Card className="mb-4">
        <SectionTitle>いまの記録</SectionTitle>
        <dl className="space-y-1 text-base">
          <div className="flex justify-between">
            <dt className="text-ink-500">お名前</dt>
            <dd className="font-bold text-ink-900">{profile?.displayName ?? '—'}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-ink-500">記録した日数</dt>
            <dd className="font-bold text-ink-900">{records.length}日</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-ink-500">ためたポイント</dt>
            <dd className="font-bold text-ink-900">{totalPoints}pt</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-ink-500">今日</dt>
            <dd className="font-bold text-ink-900">
              {formatJapaneseDateWithYear(today)}
            </dd>
          </div>
        </dl>
      </Card>

      {/* ── 運動の設定 ── */}
      <Link
        to="/activities"
        className="btn btn-secondary mb-4 w-full justify-between px-5 text-lg"
      >
        <span>運動をきめる</span>
        <ChevronRight size={22} aria-hidden="true" />
      </Link>

      {/* ── 目標の日 ── */}
      <Link
        to="/goals"
        className="btn btn-secondary mb-4 w-full justify-between px-5 text-lg"
      >
        <span>目標にする日を決める</span>
        <ChevronRight size={22} aria-hidden="true" />
      </Link>

      {/* ── からだの記録（任意機能・既定 OFF） ── */}
      <Card className="mb-4">
        <SectionTitle>からだの記録</SectionTitle>
        <p className="mb-3 text-base text-ink-700">
          生理の記録を使うかどうかを選べます。使わなくても他の記録には影響しません。
        </p>
        <div className="flex gap-2">
          <ChoiceChip
            selected={!periodTrackingEnabled}
            onClick={() => void handleSetPeriodTracking(false)}
            label="からだの記録を使わない"
          >
            使わない
          </ChoiceChip>
          <ChoiceChip
            selected={periodTrackingEnabled}
            onClick={() => void handleSetPeriodTracking(true)}
            label="からだの記録を使う"
          >
            使う
          </ChoiceChip>
        </div>

        {periodTrackingEnabled && (
          <Link
            to="/period"
            className="btn btn-secondary mt-3 w-full justify-between px-5 text-lg"
          >
            <span>からだの記録をひらく</span>
            <ChevronRight size={22} aria-hidden="true" />
          </Link>
        )}
      </Card>

      {/* ── バックアップ ── */}
      <Card className="mb-4">
        <SectionTitle>バックアップ</SectionTitle>
        <p className="mb-3 text-base text-ink-700">
          記録はこのブラウザ内に保存されています。念のため控えを取っておけます。
          別のアドレスや別の端末へ移るときにも、この控えを使います。
        </p>

        <button
          type="button"
          onClick={() => void handleExport()}
          className="btn btn-secondary mb-2 w-full"
        >
          記録を書き出す
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="btn btn-secondary w-full"
        >
          書き出した記録を読み込む
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          aria-label="書き出した記録のファイルを選ぶ"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void handleImportFile(file)
            event.target.value = ''
          }}
        />
      </Card>

      {/* ── メールリマインド（使えるビルドのときだけ出る） ── */}
      <ReminderSettings />

      {/* ── プライバシー ── */}
      <Card className="mb-4">
        <SectionTitle>プライバシー</SectionTitle>
        <ul className="space-y-2 text-base text-ink-700">
          <li className="flex gap-2">
            <span aria-hidden="true">🔒</span>
            <span>記録はこのブラウザ内に保存され、アプリから外部へ自動送信されません。</span>
          </li>
          {reminder.available && (
            <li className="flex gap-2">
              <span aria-hidden="true">✉</span>
              <span>
                {'メールリマインドを使う人の分だけ、送り先のメールアドレス・宛名・時間帯と、その日に記録したかどうか（はい／いいえ）をリマインド用のサーバーへ送ります。記録の中身は送りません。'}
              </span>
            </li>
          )}
          <li className="flex gap-2">
            <span aria-hidden="true">🙈</span>
            <span>
              家族などと記録を自動で共有する機能はありません。週の報告文は、ご自身の操作でコピー・共有できます。
            </span>
          </li>
          <li className="flex gap-2">
            <span aria-hidden="true">📵</span>
            <span>インターネットに繋がっていなくても記録できます。</span>
          </li>
          <li className="flex gap-2">
            <span aria-hidden="true">👤</span>
            <span>お名前は本名でなくて大丈夫です。</span>
          </li>
          <li className="flex gap-2">
            <span aria-hidden="true">📱</span>
            <span>端末に画面ロックをかけておくと、より安心です。</span>
          </li>
        </ul>
      </Card>

      {/* ── 全削除 ── */}
      <Card className="mb-6">
        <SectionTitle>すべての記録を消す</SectionTitle>
        {confirmingDelete ? (
          <>
            <p className="mb-3 text-base text-ink-900">
              すべての記録が消えます。元にはもどせません。よろしいですか？
            </p>
            {reminder.hasRemoteData && (
              <p className="mb-3 text-base text-ink-700">
                {'メールリマインドも止めて、サーバーに預けたメールアドレスを消します（インターネットにつながっている必要があります）。'}
              </p>
            )}

            {/* 消す前に控えを取れるようにしておく。
                取り返しがつかない操作の直前が、いちばん必要になる場所。
                ここから離れずに書き出せるようにする。 */}
            <p className="mb-2 text-base text-ink-700">
              心配なときは、先に控えを取っておくと安心です。
            </p>
            <button
              type="button"
              onClick={() => void handleExport()}
              className="btn btn-secondary mb-4 w-full"
            >
              先に記録を書き出す
            </button>

            <button
              type="button"
              onClick={() => void handleDeleteAll()}
              className="btn mb-2 w-full bg-ink-700 text-white"
            >
              すべて消す
            </button>
            {reminderForgetFailed && (
              <button
                type="button"
                onClick={() => void handleDeleteAll(true)}
                className="btn btn-secondary mb-2 w-full"
              >
                メールのことは後で止める（メールの「止める」からも止められます）。記録は今すぐ消す
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirmingDelete(false)}
              className="btn btn-secondary w-full"
            >
              やめる
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            className="btn btn-quiet w-full"
          >
            すべての記録を消す
          </button>
        )}
      </Card>
    </Screen>
  )
}
