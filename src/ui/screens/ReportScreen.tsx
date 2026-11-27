import { lazy, Suspense, useMemo, useState } from 'react'
import { Copy, Share2 } from 'lucide-react'
import { formatJapaneseDate } from '@/domain/date'
import { formatCountdownLabel, getPrimaryGoal } from '@/domain/goals'
import { buildShareText, buildWeeklyMessages, buildWeeklyReport } from '@/domain/report'
import {
  buildContinuityStats,
  formatMinutes,
  summarizePerActivity,
} from '@/domain/streak'
import { buildMonthlyAchievement, formatStreakDisplay } from '@/domain/gamification'
import { WEEKLY_SWEETS_LIMIT } from '@/domain/sweets'
import {
  buildWeightSeries,
  countWeightRecords,
  formatWeightSummary,
} from '@/domain/weight'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { Card, ProgressBar, Screen, SectionTitle } from '../components/primitives'
import { useAppData } from '../state/appData'

const WeightChart = lazy(() =>
  import('../components/WeightChart').then((module) => ({ default: module.WeightChart })),
)

export function ReportScreen() {
  const { today, records, transactions, goals, activities, badges, rewards } =
    useAppData()
  const [copyNotice, setCopyNotice] = useState<string | null>(null)

  /* 記録すべてを走査する集計。依存が変わったときだけ計算し直す。
     毎回の描画で計算すると、記録が増えるほど操作の反応が鈍くなる。
     詳細は docs/PERFORMANCE_AUDIT.md */
  const report = useMemo(
    () => buildWeeklyReport(records, transactions, today, today, activities),
    [activities, records, transactions, today],
  )
  const messages = useMemo(() => buildWeeklyMessages(report), [report])
  const stats = useMemo(
    () => buildContinuityStats(records, today, activities),
    [activities, records, today],
  )
  /* 本人が決めた運動ごとの内訳。
     消した運動も、その週に記録があれば出す（努力を無かったことにしない）。 */
  const breakdown = useMemo(
    () => summarizePerActivity(records, report.weekStart, report.weekEnd, activities),
    [activities, records, report.weekEnd, report.weekStart],
  )
  const weightSeries = useMemo(() => buildWeightSeries(records), [records])

  /* 今月の成果。既存データから数えるだけで、保存はしない。 */
  const monthly = useMemo(
    () => buildMonthlyAchievement(records, badges, rewards, today, activities),
    [records, badges, rewards, today, activities],
  )

  const primaryGoal = getPrimaryGoal(goals, today)
  const goalLine = primaryGoal ? `${formatCountdownLabel(primaryGoal, today)}！` : null

  const shareText = useMemo(
    () =>
      buildShareText(report, {
        goalLine,
        activityLines: breakdown.map((item) => ({
          emoji: item.activity.emoji,
          name: item.activity.name,
          achievedDays: item.achievedDays,
        })),
      }),
    [breakdown, report, goalLine],
  )

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareText)
      setCopyNotice('コピーしました')
    } catch {
      setCopyNotice('コピーできませんでした。文章を長押しで選んでコピーしてください。')
    }
  }

  const handleShare = async () => {
    try {
      await navigator.share({ text: shareText })
    } catch {
      // 利用者が共有をやめた場合も含む。何も表示しない。
    }
  }

  const canShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  return (
    <Screen wide>
      {/* ── 今月の成果 ──
          数字を並べるだけの統計にせず、「今月これだけできた」と
          言い切る形にする。すべて既存の記録から数えているだけで、
          新しい入力は求めない。 */}
      <Card className="mb-4 border-brand-200 bg-brand-50">
        <h2 className="mb-3 text-lg font-bold text-brand-800">
          <span aria-hidden="true">🌟</span> 今月できたこと
        </h2>

        {/* まだ何も無い月に「0日」を並べない。
            できたことを数える場所なので、0 を突きつけると
            はじめて開いた日にいちばん気落ちさせてしまう。 */}
        {monthly.recordedDays === 0 ? (
          <p className="text-base text-brand-700">
            今月はここからです。1日記録すると、できたことがここに増えていきます。
          </p>
        ) : (
          <dl className="grid grid-cols-2 gap-3">
            <AchievementCell label="目標に届いた日" value={`${monthly.achievedDays}日`} />
            <AchievementCell label="記録した日" value={`${monthly.recordedDays}日`} />
            <AchievementCell
              label="積み重ねた時間"
              value={formatMinutes(monthly.totalMinutes)}
            />
            <AchievementCell label="集めたバッジ" value={`${monthly.badgeCount}個`} />
          </dl>
        )}
        {monthly.rewardCount > 0 && (
          <p className="mt-3 rounded-2xl bg-accent-100 px-4 py-2 text-base font-bold text-accent-700">
            <span aria-hidden="true">🎁</span> 今月は ごほうびを
            {monthly.rewardCount}個 受け取りました
          </p>
        )}
      </Card>

      <h1 className="mb-1 text-2xl font-bold text-ink-900 md:text-3xl">今週のまとめ</h1>
      <p className="mb-4 text-base text-ink-500">
        {formatJapaneseDate(report.weekStart)} 〜 {formatJapaneseDate(report.weekEnd)}
      </p>

      {/*
        パソコンでは左右 2 列。
          左 … 今週の数字（達成日数・積み重ねた時間）
          右 … ことば・続けている記録・体重・共有
        1 列だと縦に 2000px 近くなり、下のほうが読まれない。
        スマートフォンでは grid を使わないので縦 1 列のまま。
      */}
      <div className="xl:grid xl:grid-cols-2 xl:items-start xl:gap-6">
        <div>
          {/* ── 今週の数字 ── */}
          <Card className="mb-4">
            <dl className="space-y-3">
              {breakdown.map((item) => (
                <ReportRow
                  key={item.activity.id}
                  emoji={item.activity.emoji}
                  label={item.activity.name}
                  value={`${item.achievedDays} / 7日`}
                  rate={item.achievedDays / 7}
                />
              ))}
              {report.bothAchievedDays > 0 && (
                <ReportRow
                  emoji="👑"
                  label="ウォーキングとトランポリン"
                  value={`${report.bothAchievedDays}日`}
                  rate={report.bothAchievedDays / 7}
                />
              )}
              <ReportRow
                emoji="🍰"
                label="甘いもの"
                value={`${report.sweetCount} / ${WEEKLY_SWEETS_LIMIT}回`}
                rate={Math.min(1, report.sweetCount / WEEKLY_SWEETS_LIMIT)}
              />
            </dl>

            <div className="mt-4 flex items-baseline justify-between border-t border-ink-100 pt-3">
              <p className="text-base text-ink-700">今週のポイント</p>
              <p className="text-2xl font-bold text-accent-600">{report.points}pt</p>
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <p className="min-w-0 text-base text-ink-700">今月の達成日数</p>
              <p className="shrink-0 whitespace-nowrap text-xl font-bold text-brand-700">
                {report.monthAchievementDays}日
              </p>
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <p className="min-w-0 text-base text-ink-700">今月のポイント</p>
              <p className="shrink-0 whitespace-nowrap text-xl font-bold text-accent-600">
                {report.monthPoints}pt
              </p>
            </div>
          </Card>

          {/* ── 今週 積み重ねた時間 ──
          達成日数だけだと、30分に届かなかった日の努力が見えない。
          積み上げた時間そのものを必ず出す。 */}
          <Card className="mb-4">
            <SectionTitle>今週 積み重ねた時間</SectionTitle>
            <dl className="space-y-2">
              {breakdown.map((item) => (
                <div
                  key={item.activity.id}
                  className="flex items-baseline justify-between gap-2"
                >
                  <dt className="min-w-0 text-base text-ink-700">
                    <span aria-hidden="true">{item.activity.emoji}</span>{' '}
                    {item.activity.name}
                  </dt>
                  <dd className="shrink-0 whitespace-nowrap text-lg font-bold text-brand-700">
                    {formatMinutes(item.totalMinutes)}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>

        <div>
          {/* ── ことば ── */}
          <Card className="mb-4 border-brand-200 bg-brand-50">
            <ul className="space-y-2">
              {messages.map((message) => (
                <li key={message} className="text-base text-brand-800">
                  {message}
                </li>
              ))}
            </ul>
          </Card>

          {/* ── 続けている記録 ── */}
          <Card className="mb-4">
            <SectionTitle>続けている記録</SectionTitle>
            <dl className="grid grid-cols-2 gap-3">
              {/* ホームと同じく、途切れた日に「0日」と出さない（2026-11-26）。
                  戻ってきた人に「ふりだしに戻った」と突きつけないため。 */}
              <StatCell label="いま続けて" value={formatStreakDisplay(stats.currentStreak)} />
              <StatCell label="いちばん長く" value={`${stats.longestStreak}日`} />
              {/* 分母は「その週の経過日数」。週初めに 14% と出て落ち込まないようにしてある */}
              <StatCell
                label="今週の達成率"
                value={`${Math.round(stats.weeklyAchievementRate * 100)}%`}
              />
              <StatCell label="今月 積み重ねた日" value={`${stats.monthActiveDays}日`} />
              <StatCell
                label="これまで 積み重ねた日"
                value={`${stats.totalActiveDays}日`}
              />
              <StatCell
                label="これまで 達成した日"
                value={`${stats.totalAchievementDays}日`}
              />
            </dl>
            {stats.comebackCount > 0 && (
              <p className="mt-3 rounded-2xl bg-accent-50 px-4 py-2 text-base text-accent-700">
                <span aria-hidden="true">💪</span> お休みのあとに {stats.comebackCount}回
                戻ってきています
              </p>
            )}
          </Card>

          {/* ── 体重 ── */}
          <Card className="mb-4">
            <SectionTitle>体重の記録</SectionTitle>
            <p className="mb-3 text-base text-ink-700">{formatWeightSummary(records)}</p>
            {countWeightRecords(records) >= 2 ? (
              /* グラフはあとから読み込む。読み込みに失敗しても
                 **この欄だけ**が代わりの文言になるようにする。
                 受け止めないと画面全体が真っ白になる（実機で確認済み）。 */
              <ErrorBoundary
                fallback={
                  <p className="py-6 text-center text-base text-ink-700">
                    グラフを表示できませんでした。
                    <br />
                    アプリを開き直すと見られることがあります。
                  </p>
                }
              >
                <Suspense
                  fallback={
                    <p className="py-8 text-center text-base text-ink-500">よみこみ中…</p>
                  }
                >
                  <WeightChart series={weightSeries} />
                </Suspense>
              </ErrorBoundary>
            ) : (
              <p className="text-base text-ink-500">
                2回以上はかると、変化のようすが見られます
              </p>
            )}
          </Card>

          {/* ── 共有 ── */}
          <Card className="mb-6">
            <SectionTitle>今週の報告</SectionTitle>
            <pre className="mb-3 overflow-x-auto whitespace-pre-wrap rounded-2xl bg-ink-100 p-4 font-sans text-base text-ink-900">
              {shareText}
            </pre>

            {copyNotice && (
              <p role="status" className="mb-2 text-base font-bold text-brand-700">
                {copyNotice}
              </p>
            )}

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="btn btn-secondary mb-2 w-full"
            >
              <Copy size={20} aria-hidden="true" />
              文章をコピーする
            </button>

            {canShare && (
              <button
                type="button"
                onClick={() => void handleShare()}
                className="btn btn-primary w-full"
              >
                <Share2 size={20} aria-hidden="true" />
                LINE などで送る
              </button>
            )}
          </Card>
        </div>
      </div>
    </Screen>
  )
}

function ReportRow({
  emoji,
  label,
  value,
  rate,
}: {
  emoji: string
  label: string
  value: string
  rate: number
}) {
  return (
    <div>
      {/* ラベルが長くても、狭い画面で数値が押し出されないようにする */}
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <dt className="min-w-0 text-base text-ink-700">
          <span aria-hidden="true">{emoji}</span> {label}
        </dt>
        <dd className="shrink-0 text-lg font-bold text-ink-900">{value}</dd>
      </div>
      <ProgressBar value={rate} label={`${label}の達成`} />
    </div>
  )
}

function AchievementCell({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-base text-brand-700">{label}</dt>
      <dd className="text-2xl font-bold text-brand-800">{value}</dd>
    </div>
  )
}

function StatCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-brand-50 px-3 py-2">
      <dt className="text-base text-ink-500">{label}</dt>
      <dd className="text-xl font-bold text-brand-700">{value}</dd>
    </div>
  )
}
