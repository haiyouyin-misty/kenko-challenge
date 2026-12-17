import { useCallback, useId, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MAX_ACTIVITY_NAME_LENGTH, type ActivitySetting } from '@/domain/types'
import { Card, Screen, SectionTitle } from '../components/primitives'
import { useAppData } from '../state/appData'
import { failureMessage } from '../state/failureMessage'

/**
 * 運動をじぶんで決める画面。
 *
 * ── ここで守っていること ────────────────────────
 * - 入力は **名前と目標の時間だけ**。細かい設定は作らない。
 * - 「消す」を押しても、記録・ポイント・バッジは消えない
 *   （画面から隠すだけ。あとから戻せる）。
 * - 消す前に必ず確認を出す。押し間違いで消えないようにする。
 * - 目標を変えても、これまでの記録の判定は変わらない。
 * ──────────────────────────────────────────────
 */
export function ActivitiesScreen() {
  const {
    activities,
    visibleActivities,
    addActivity,
    updateActivity,
    archiveActivity,
    restoreActivity,
  } = useAppData()
  const navigate = useNavigate()

  /** 変えている運動の、**開いたときの内容** */
  const [editing, setEditing] = useState<ActivitySetting | null>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  /* 案内。うまくいったときと、できなかったときで見た目を変える。
     色だけで区別させないよう、文言そのものにも違いを持たせる。 */
  const [notice, setNotice] = useState<{ tone: 'ok' | 'info'; text: string } | null>(null)

  const archived = activities.filter((activity) => activity.archived)

  const handleAdded = useCallback((name: string) => {
    setNotice({ tone: 'ok', text: `「${name}」を追加しました` })
  }, [])

  return (
    <Screen wide>
      <header className="mb-4">
        <h1 className="text-2xl font-bold text-ink-900 md:text-3xl">運動をきめる</h1>
        <p className="mt-1 text-base text-ink-700">
          したい運動と、1日の目標の時間を自由に決められます。
        </p>
      </header>

      {notice && (
        <p
          role={notice.tone === 'ok' ? 'status' : 'alert'}
          className={`mb-4 rounded-2xl px-4 py-3 text-base font-bold ${
            notice.tone === 'ok'
              ? 'bg-brand-100 text-brand-800'
              : 'bg-calm-100 text-calm-700'
          }`}
        >
          {notice.text}
        </p>
      )}

      {/*
        パソコンでは左右 2 列。
          左 … いま使っている運動の一覧（見て・直す）
          右 … 追加フォームと、消した運動（足す・戻す）
        スマートフォンでは grid を使わないので縦 1 列のまま。
      */}
      <div className="xl:grid xl:grid-cols-2 xl:items-start xl:gap-6">
        <div>
          {/* ── いまの運動 ── */}
          <SectionTitle>いまの運動</SectionTitle>

          {visibleActivities.length === 0 && (
            <Card className="mb-4">
              {/* 追加フォームの位置は画面の広さで変わる（下 / 右）ので、
                  方向を指す言い方をしない */}
              <p className="text-base text-ink-700">
                まだ運動がありません。「運動をふやす」から追加できます。
              </p>
            </Card>
          )}

          {visibleActivities.map((activity) => (
            <div key={activity.id} className="mb-3">
              {editing?.id === activity.id ? (
                <ActivityForm
                  heading={`${activity.name} を変える`}
                  initialName={editing.name}
                  initialMinutes={editing.targetMinutes}
                  submitLabel="保存する"
                  onCancel={() => setEditing(null)}
                  onSubmit={async (name, minutes) => {
                    /* **開いたときから変えた欄だけ** を渡す（2026-12-16）。
                       変えていない欄まで渡すと、別のタブで変えた名前や目標時間を、
                       開いたときの古い値に戻してしまう。 */
                    const error = await updateActivity(activity.id, {
                      ...(name === editing.name ? {} : { name }),
                      ...(minutes === editing.targetMinutes ? {} : { targetMinutes: minutes }),
                    })
                    if (!error) {
                      setEditing(null)
                      setNotice({ tone: 'ok', text: `「${name}」を保存しました` })
                    }
                    return error
                  }}
                />
              ) : (
                <ActivityRow
                  activity={activity}
                  confirming={confirmingId === activity.id}
                  onEdit={() => {
                    setEditing(activity)
                    setConfirmingId(null)
                    setNotice(null)
                  }}
                  onAskRemove={() => setConfirmingId(activity.id)}
                  onCancelRemove={() => setConfirmingId(null)}
                  onRemove={async () => {
                    try {
                      await archiveActivity(activity.id)
                    } catch (error) {
                      // 消せていないのに「消しました」と言わない
                      setNotice({
                        tone: 'info',
                        text: failureMessage(error, '消せませんでした。'),
                      })
                      return
                    }
                    setConfirmingId(null)
                    setNotice({
                      tone: 'ok',
                      text: `「${activity.name}」を消しました。これまでの記録とポイントは残っています。`,
                    })
                  }}
                />
              )}
            </div>
          ))}
        </div>

        <div>
          {/* ── 追加 ── */}
          <div className="mb-4 mt-6 xl:mt-0">
            <SectionTitle>運動をふやす</SectionTitle>
            <ActivityForm
              heading="あたらしい運動"
              initialName=""
              initialMinutes={20}
              submitLabel="追加する"
              resetAfterSubmit
              onSubmit={async (name, minutes) => {
                const error = await addActivity(name, minutes)
                if (!error) handleAdded(name)
                return error
              }}
            />
          </div>

          {/* ── 消した運動（あるときだけ出す） ── */}
          {archived.length > 0 && (
            <Card className="mb-4">
              <SectionTitle>消した運動</SectionTitle>
              <p className="mb-3 text-base text-ink-700">
                これまでの記録は残っています。もう一度使うこともできます。
              </p>
              <ul className="space-y-2">
                {archived.map((activity) => (
                  <li
                    key={activity.id}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="min-w-0 text-base text-ink-700">
                      <span aria-hidden="true">{activity.emoji}</span> {activity.name}（
                      {activity.targetMinutes}分）
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        // ⚠️ 結果を待ってから伝える。
                        // 待たずに「もどしました」と出すと、
                        // 失敗しても成功したことになってしまう。
                        void (async () => {
                          try {
                            await restoreActivity(activity.id)
                          } catch (error) {
                            setNotice({
                              tone: 'info',
                              text: failureMessage(error, 'もどせませんでした。'),
                            })
                            return
                          }
                          setNotice({
                            tone: 'ok',
                            text: `「${activity.name}」をもどしました`,
                          })
                        })()
                      }}
                      className="btn btn-secondary shrink-0 px-4 text-base"
                    >
                      もどす
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => navigate(-1)}
        className="tap-target mb-2 w-full text-base font-bold text-ink-500"
      >
        もどる
      </button>
    </Screen>
  )
}

/* ==========================================================================
   1 行分の表示
   ========================================================================== */

interface RowProps {
  activity: ActivitySetting
  confirming: boolean
  onEdit: () => void
  onAskRemove: () => void
  onCancelRemove: () => void
  onRemove: () => void
}

function ActivityRow({
  activity,
  confirming,
  onEdit,
  onAskRemove,
  onCancelRemove,
  onRemove,
}: RowProps) {
  return (
    <Card>
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h3 className="min-w-0 break-words text-lg font-bold text-ink-900">
          <span aria-hidden="true">{activity.emoji}</span> {activity.name}
        </h3>
        <p className="shrink-0 whitespace-nowrap text-xl font-bold text-brand-700">
          {activity.targetMinutes}
          <span className="text-base font-normal text-ink-500">分</span>
        </p>
      </div>

      {confirming ? (
        <>
          <p className="mb-3 text-base text-ink-900">
            「{activity.name}」を消しますか？
            <br />
            これまでの記録とポイントは残ります。
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onRemove}
              className="btn flex-1 bg-ink-700 text-white"
            >
              消す
            </button>
            <button
              type="button"
              onClick={onCancelRemove}
              className="btn btn-secondary flex-1"
            >
              やめる
            </button>
          </div>
        </>
      ) : (
        <div className="flex gap-2">
          <button type="button" onClick={onEdit} className="btn btn-secondary flex-1">
            変える
          </button>
          <button
            type="button"
            onClick={onAskRemove}
            className="btn btn-quiet flex-1"
            aria-label={`${activity.name}を消す`}
          >
            消す
          </button>
        </div>
      )}
    </Card>
  )
}

/* ==========================================================================
   入力フォーム（追加と変更で共用）
   ========================================================================== */

interface FormProps {
  heading: string
  initialName: string
  initialMinutes: number
  submitLabel: string
  resetAfterSubmit?: boolean
  onCancel?: () => void
  /** 問題があれば画面に出す文言を返す。うまくいけば null。 */
  onSubmit: (name: string, minutes: number) => Promise<string | null>
}

function ActivityForm({
  heading,
  initialName,
  initialMinutes,
  submitLabel,
  resetAfterSubmit,
  onCancel,
  onSubmit,
}: FormProps) {
  const [name, setName] = useState(initialName)
  const [minutesText, setMinutesText] = useState(String(initialMinutes))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const nameId = useId()
  const minutesId = useId()

  const handleSubmit = async () => {
    if (busy) return
    setBusy(true)
    try {
      const minutes = Number(minutesText.trim())
      const message = await onSubmit(name, Math.round(minutes))
      setError(message)
      if (!message && resetAfterSubmit) {
        setName('')
        setMinutesText(String(initialMinutes))
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <SectionTitle>{heading}</SectionTitle>

      <label htmlFor={nameId} className="mb-1 block text-base text-ink-700">
        運動の名前
      </label>
      <input
        id={nameId}
        type="text"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={MAX_ACTIVITY_NAME_LENGTH}
        placeholder="ヨガ"
        className="tap-target mb-3 w-full rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
      />

      <label htmlFor={minutesId} className="mb-1 block text-base text-ink-700">
        1日の目標の時間
      </label>
      <div className="mb-3 flex items-center gap-2">
        <input
          id={minutesId}
          type="number"
          inputMode="numeric"
          min={1}
          max={600}
          value={minutesText}
          onChange={(event) => setMinutesText(event.target.value)}
          className="tap-target w-full rounded-2xl bg-white px-4 text-lg ring-2 ring-ink-200 focus:ring-brand-500"
        />
        <span className="shrink-0 text-lg text-ink-700">分</span>
      </div>

      {error && (
        <p role="alert" className="mb-3 text-base text-ink-900">
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void handleSubmit()}
          disabled={busy}
          className="btn btn-primary flex-1"
        >
          {busy ? '保存しています…' : submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn btn-secondary flex-1">
            やめる
          </button>
        )}
      </div>
    </Card>
  )
}
