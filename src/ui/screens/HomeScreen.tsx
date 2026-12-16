import { useCallback, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Flag } from 'lucide-react'
import { isRestDay } from '@/domain/achievement'
import {
  buildActivityProgressMessage,
  getActivityMinutes,
  getEffectiveTarget,
  isActivityGoalAchieved,
} from '@/domain/activities'
import { formatJapaneseDate } from '@/domain/date'
import {
  buildGoalProgress,
  formatGoalEncouragement,
  getPrimaryGoal,
} from '@/domain/goals'
import {
  buildMissions,
  getComebackMessage,
  getGreeting,
  getRestDayMessage,
  getCareAdvice,
  isMissionComplete,
  MISSION_COMPLETE_MESSAGE,
} from '@/domain/messages'
import { getPointsForDate, getReturnBonusPointsForDate } from '@/domain/points'
import {
  buildRewardProgress,
  formatNextRewardLabel,
  getNextReward,
} from '@/domain/rewards'
import { getSweetsMessage, getWeeklySweetCount } from '@/domain/sweets'
import { buildContinuityStats } from '@/domain/streak'
import {
  buildBadgeProgressList,
  getClosestBadge,
  resolveBadgeLabel,
} from '@/domain/badges'
import {
  calculateLevel,
  detectComeback,
  formatStreakDisplay,
} from '@/domain/gamification'
import {
  BADGE_DEFINITIONS,
  createEmptyDayRecordInput,
  POINT_REASON_EMOJI,
  POINT_REASON_LABELS,
} from '@/domain/types'
import { ActivityInput } from '../components/ActivityInput'
import {
  Card,
  ChoiceChip,
  GentleNotice,
  ProgressBar,
  SectionTitle,
  Screen,
} from '../components/primitives'
import {
  buildClimbProgress,
  climbPercent,
  findCheckpointNoticesToday,
  formatCheckpointName,
  formatNextCheckpointMessage,
  findSummitedToday,
  formatMeters,
  formatRemainingMessage,
  formatSummitTitle,
} from '@/domain/climb'
import { useAppData } from '../state/appData'

/** 日付から決まる安定した種。同じ日は同じ文言になる。 */
function seedFromDate(date: string): number {
  let seed = 0
  for (let i = 0; i < date.length; i += 1) seed += date.charCodeAt(i)
  return seed
}

export function HomeScreen() {
  const {
    profile,
    today,
    todayRecord,
    records,
    transactions,
    totalPoints,
    rewards,
    goals,
    saving,
    saveToday,
    activities,
    visibleActivities,
    saveActivityMinutes,
    badges,
    climbChallenge,
  } = useAppData()

  // 今日まだ記録が無くても、同じ形で扱えるようにしておく
  const activityRecord = todayRecord ?? createEmptyDayRecordInput(today)
  const ateSweets = todayRecord?.ateSweets ?? false
  // 本人が運動をせずに「おやすみ」にした日か（運動を記録したら、おやすみの日ではなくなる）
  const restDay = todayRecord ? isRestDay(todayRecord, activities) : false

  const seed = seedFromDate(today)

  const handleActivityChange = useCallback(
    (activityId: string, value: number) => {
      void saveActivityMinutes(today, activityId, value)
    },
    [saveActivityMinutes, today],
  )

  /* 記録すべてを走査する集計。依存が変わったときだけ計算し直す。
     詳細は docs/PERFORMANCE_AUDIT.md */
  const sweetCount = useMemo(() => getWeeklySweetCount(records, today), [records, today])
  const todayPoints = useMemo(
    () => getPointsForDate(transactions, today),
    [transactions, today],
  )
  /* 今日付いた「おかえりボーナス」（2026-12-01）。
     運動のポイントと合わせずに、別の知らせとして出す。
     記録から導出されたポイントを読むだけで、何も保存しない。 */
  const returnBonusToday = useMemo(
    () => getReturnBonusPointsForDate(transactions, today),
    [transactions, today],
  )
  const stats = useMemo(
    () => buildContinuityStats(records, today, activities),
    [activities, records, today],
  )

  const primaryGoal = getPrimaryGoal(goals, today)
  const goalProgress = useMemo(
    () =>
      primaryGoal ? buildGoalProgress(primaryGoal, records, today, activities) : null,
    [activities, primaryGoal, records, today],
  )

  const nextReward = getNextReward(rewards, totalPoints)
  const rewardProgress = nextReward ? buildRewardProgress(nextReward, totalPoints) : null

  const care = getCareAdvice({
    condition: todayRecord?.condition ?? null,
    hasPain: todayRecord?.hasPain ?? false,
  })
  // 体調が悪い日・痛みがある日・おやすみの日は、どのカードでも運動へ誘わない
  const needsRest = care.shouldRest || restDay

  const missions = buildMissions(todayRecord, todayRecord !== null, visibleActivities)
  const missionComplete = isMissionComplete(missions)

  /* ── ゲーム的な見せ方 ──
     どちらも **既存データから計算するだけ**。保存はしない。 */
  const levelInfo = useMemo(() => calculateLevel(totalPoints), [totalPoints])

  /* お休みのあとに戻ってきたところか。記録の有無に関わらず判定する。 */
  const comeback = useMemo(
    () => detectComeback(records, today, activities),
    [records, today, activities],
  )

  /* 登山チャレンジの 1 行。まだ始めていなければ出さない。
     ここでは **読むだけ**。ポイントには一切触れない。

     ⚠️ 進み具合は必ず `climbPercent()` を通すこと。
     `ProgressBar` は渡された値を `Math.round(値 × 100)` するので、
     生の割合をそのまま渡すと **両端が丸まる**。

     実測（4174・六甲山 930m / 931m）:
       文字 …… 「山頂まで あと1m」
       バー …… **100%**（読み上げも「100」）
     山頂の手前なのに「登りきった」と読める状態だった。
     逆に富士山（3,776m）で 5m 登った直後は、
     生の割合だと 0% になり、登ったのに何も進んでいないように見える。

     詳しくは docs/PRODUCT_SPEC.md「割合は、両端を丸めない」。 */
  const climbSummary = useMemo(() => {
    if (!climbChallenge) return null
    const progress = buildClimbProgress(transactions, climbChallenge.startedDate, today)
    if (!progress.current) {
      return {
        mountainName: 'すべての山',
        climbed: progress.totalClimbed,
        remaining: 'すべての山を登りきりました',
        percent: 100,
        todayGain: progress.todayGain,
        summitedToday: findSummitedToday(progress),
        nextCheckpoint: '',
        checkpointsToday: [],
        まだ登り始めていない: false,
      }
    }
    return {
      mountainName: progress.current.name,
      climbed: progress.climbedOnCurrent,
      remaining: formatRemainingMessage(progress),
      percent: climbPercent(progress.currentRate),
      todayGain: progress.todayGain,
      /* 今日の登りで山頂に届いた山（保存しない。日が変われば消える）。

         ⚠️ これが無いと、登りきった日にホームがこうなる（実測・4174）:
              きのう … 六甲山 910m / 山頂まで あと21m
              きょう … 雲取山  14m / 山頂まで あと2,003m
         登りきったことに触れないどころか、**数字が後退して見える**。
         お祝いは登山の画面にしか出ないので、その日に開かなければ
         **一生気づけない**（お祝いは「その日だけ」なので翌日には消える）。 */
      summitedToday: findSummitedToday(progress),
      /* つぎのチェックポイントまでの残り（2026-09-14）。
         山頂はまだ遠くても「まず次の区切りまで」と思えるように、
         母がふだん開くホームにも出す（登山の画面だけだと、開かない日は目に入らない）。 */
      nextCheckpoint: formatNextCheckpointMessage(progress.current, progress.climbedOnCurrent),
      /* 今日の登りで着いたチェックポイント（保存しない。日が変われば消える）。
         山頂に着いた日は山頂のほうを伝える（同じカードで 2 つ祝わない）。 */
      checkpointsToday: findCheckpointNoticesToday(progress),
      /* 3 つの山を通してまだ 1m も登っていないか。
         `climbedOnCurrent` ではないことに注意。
         六甲山を登りきって雲取山の 0m にいるときは「まだ 0m」ではない。 */
      まだ登り始めていない: progress.totalClimbed === 0,
    }
  }, [climbChallenge, today, transactions])

  const nextGoalLine = useMemo(() => {
    const earnedIds = new Set(badges.map((badge) => badge.badgeId))
    const closest = getClosestBadge(
      buildBadgeProgressList({ records, today, goals, activities }, earnedIds),
    )

    const rewardLine = rewardProgress
      ? `${rewardProgress.reward.title}まで あと${rewardProgress.remainingPoints}pt`
      : null

    const definition = closest
      ? BADGE_DEFINITIONS.find((item) => item.id === closest.badgeId)
      : undefined
    const badgeLine =
      closest && definition && closest.remainingLabel
        ? // 運動の名前を変えていたら、こちらの表示も合わせる
          `「${resolveBadgeLabel(definition, activities).name}」まで ${closest.remainingLabel}`
        : null

    /* ごほうびとバッジのうち、**より近いほうを 1 つだけ** 出す。
       いくつも並べると急かされている感じになるため。

       同じくらいのときは **バッジを選ぶ**。
       はじめて使う日はどちらも進み具合 0 だが、
       バッジは「今日記録すれば届く」のに対し、
       ごほうびは 100pt（10日ほど）先にある。
       ここでごほうびを出すと、初日から遠い目標を突きつけることになる。 */
    if (rewardLine && badgeLine && closest) {
      const badgeRate = closest.target > 0 ? closest.current / closest.target : 0
      return rewardProgress!.progressRate > badgeRate ? rewardLine : badgeLine
    }
    return rewardLine ?? badgeLine
  }, [activities, badges, goals, records, rewardProgress, today])

  return (
    <Screen wide>
      {/* ── あいさつ ── */}
      <header className="mb-4">
        <p className="text-base text-ink-500">
          {formatJapaneseDate(today)}
          {profile && ` ・ ${profile.displayName}さん`}
        </p>
        <h1 className="mt-1 text-2xl font-bold text-ink-900 md:text-3xl">
          {getGreeting(seed)}
        </h1>
      </header>

      {/* ── 目標日（押すと管理画面へ） ── */}
      {goalProgress && (
        <Link to="/goals" className="mb-4 block">
          <Card className="border-brand-200 bg-brand-50">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 text-xl font-bold text-brand-800">
                <span aria-hidden="true">🎯</span>{' '}
                {goalProgress.isToday
                  ? `今日は${goalProgress.goal.title}の日です`
                  : goalProgress.isPast
                    ? `${goalProgress.goal.title}から ${Math.abs(goalProgress.daysUntil)}日`
                    : `${goalProgress.goal.title}まで あと${goalProgress.daysUntil}日`}
              </p>
              <ChevronRight
                size={22}
                aria-hidden="true"
                className="mt-1 shrink-0 text-brand-700"
              />
            </div>
            <p className="mt-1 text-base text-brand-700">
              {formatGoalEncouragement(goalProgress, needsRest)}
            </p>
          </Card>
        </Link>
      )}

      {/* ── おかえり（お休みのあとに戻ってきた日だけ） ──
          連続が途切れたことは責めない。
          戻ってきたこと自体を成果として、いちばん先に伝える。
          記録する前から出すので、開いた瞬間に迎えられる。 */}
      {comeback.isComeback && (
        <Card className="mb-4 border-accent-200 bg-accent-50">
          <p className="text-xl font-bold text-accent-700">
            <span aria-hidden="true">🌈</span> {getComebackMessage(seed)}
          </p>
          <p className="mt-1 text-base text-accent-700">
            {comeback.daysAway}日ぶりです。ここからまた積み重ねていきましょう
          </p>
        </Card>
      )}

      {/* ── おかえりボーナス（今日ついた日だけ・2026-12-01） ──
          運動のポイントと合わせて「+15pt」と出すと、戻ってきたこと自体に点が付いたと
          伝わりにくい。そこで別の知らせにして、その日のあいだはホームに残す
          （保存したときのお知らせは数秒で消え、バッジのお祝いが重なると見えないため）。
          ポイントは読むだけ。記録を消してボーナスが外れれば、この知らせも消える。 */}
      {returnBonusToday > 0 && (
        <Card className="mb-4 border-brand-200 bg-brand-50">
          <p className="text-xl font-bold text-brand-800">
            <span aria-hidden="true">{POINT_REASON_EMOJI.returnBonus}</span>{' '}
            {POINT_REASON_LABELS.returnBonus} +{returnBonusToday}pt
          </p>
          <p className="mt-1 text-base text-brand-700">
            戻ってきたことが素晴らしいです。今日のポイントに入っています
          </p>
        </Card>
      )}

      {/* ── 体調への配慮（該当日のみ） ── */}
      {care.shouldRest && (
        <div className="mb-4 space-y-2">
          <GentleNotice emoji="🌿">{care.message}</GentleNotice>
          {care.medicalNote && (
            <p className="px-1 text-base text-ink-700">{care.medicalNote}</p>
          )}
        </div>
      )}

      {restDay && !care.shouldRest && (
        <div className="mb-4">
          <GentleNotice emoji="🌿">{getRestDayMessage()}</GentleNotice>
        </div>
      )}

      {/*
        パソコンでは左右 2 列に分ける。
          左（広い） … 今日の入力（運動・甘いもの）＝ いちばん触るもの
          右（狭い） … 今の状況（ミッション・ポイント・積み重ね）
        スマートフォンでは grid を使わないので、今までどおり縦 1 列に積む。
        どちらの並びでも **同じ要素を 1 回だけ** 描く（出し分けをしない）。
      */}
      <div className="xl:grid xl:grid-cols-3 xl:items-start xl:gap-6">
        {/* ── 左: 今日の入力 ── */}
        <div className="xl:col-span-2">
          {/* ── 運動 ──
              本人が決めた運動を、同じ大きさ・同じ形・決めた順番で並べる。
              どれか1つが目立つことがないようにする。 */}
          <h2 className="mb-2 text-lg font-bold text-ink-700">今日の運動</h2>
          {visibleActivities.map((activity) => {
            const minutes = getActivityMinutes(activityRecord, activity.id)
            const target = getEffectiveTarget(activityRecord, activity)
            return (
              <div key={activity.id} className="mb-4">
                <ActivityInput
                  activityId={activity.id}
                  emoji={activity.emoji}
                  title={activity.name}
                  minutes={minutes}
                  target={target}
                  message={buildActivityProgressMessage(
                    activity.name,
                    minutes,
                    target,
                    // 痛み・体調不良・おやすみの日は運動を促さない（CLAUDE.md §9）
                    needsRest,
                  )}
                  achieved={isActivityGoalAchieved(activityRecord, activity)}
                  disabled={saving}
                  onChangeMinutes={handleActivityChange}
                />
              </div>
            )
          })}

          {/* 運動がひとつも無いとき（すべて消したとき）の案内 */}
          {visibleActivities.length === 0 && (
            <Card className="mb-4">
              <p className="mb-3 text-base text-ink-700">
                記録する運動がまだありません。好きな運動と目標の時間を決められます。
              </p>
              <Link to="/activities" className="btn btn-primary w-full">
                運動を決める
              </Link>
            </Card>
          )}

          {/* ── 運動の設定へ ── */}
          <Link
            to="/activities"
            className="btn btn-secondary mb-4 w-full justify-between px-5 text-base"
          >
            <span>運動を追加・変更する</span>
            <ChevronRight size={22} aria-hidden="true" />
          </Link>

          {/* ── 甘いもの ── */}
          <Card className="mb-4">
            <h3 className="mb-2 text-lg font-bold text-ink-900">
              <span aria-hidden="true">🍰</span> 甘いもの
            </h3>
            <p className="mb-3 text-base text-ink-700">今日は甘いものを食べましたか？</p>
            <div className="flex gap-2">
              <ChoiceChip
                selected={!ateSweets}
                onClick={() => void saveToday({ ateSweets: false })}
                disabled={saving}
              >
                食べていない
              </ChoiceChip>
              <ChoiceChip
                selected={ateSweets}
                onClick={() => void saveToday({ ateSweets: true })}
                disabled={saving}
              >
                食べた
              </ChoiceChip>
            </div>
            <p className="mt-3 text-base text-sweet-700">
              {getSweetsMessage(sweetCount)}
            </p>
          </Card>

          {/* ── くわしい記録へ ── */}
          <Link
            to="/record"
            className="btn btn-secondary mb-4 w-full justify-between px-5 text-lg"
          >
            <span>今日の記録をくわしく書く</span>
            <ChevronRight size={22} aria-hidden="true" />
          </Link>
        </div>

        {/* ── 右: 今の状況 ── */}
        <aside>
          {/* ── 今日のミッション ── */}
          <Card className="mb-4">
            <SectionTitle>今日のミッション</SectionTitle>
            <ul className="space-y-1">
              {missions.map((mission) => (
                <li key={mission.id} className="flex items-center gap-2 text-base">
                  <span aria-hidden="true" className="text-xl">
                    {mission.done ? '✅' : '⬜'}
                  </span>
                  <span className={mission.done ? 'text-brand-700' : 'text-ink-700'}>
                    {mission.label}
                  </span>
                </li>
              ))}
            </ul>
            {missionComplete && (
              <p className="mt-3 rounded-2xl bg-accent-100 px-4 py-2 text-base font-bold text-accent-700">
                <span aria-hidden="true">🎉</span> {MISSION_COMPLETE_MESSAGE}
              </p>
            )}
          </Card>

          {/* ── いまのレベル ──
              ためたポイントから計算して見せるだけ。
              新しい通貨は増やさないし、ポイントを書き換えることもしない。
              レベルで機能を制限したりもしない（成長が見えるだけの飾り）。 */}
          <Card className="mb-4">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h3 className="text-lg font-bold text-ink-900">
                <span aria-hidden="true">🌱</span> いまのレベル
              </h3>
              <p className="shrink-0 whitespace-nowrap text-2xl font-bold text-brand-700">
                Lv.{levelInfo.level}
              </p>
            </div>
            <ProgressBar
              value={levelInfo.progressRate}
              label={`レベル${levelInfo.level + 1}までの進み具合`}
            />
            <p className="mt-1 text-base text-ink-700">
              次のレベルまで あと{levelInfo.pointsToNext}pt
            </p>
          </Card>

          {/* ── 次の目標（1つだけ） ──
              いくつも同時に見せると急かされている感じになるので、
              いちばん近いものを 1 つだけ出す。 */}
          {nextGoalLine && (
            <Card className="mb-4 border-accent-200 bg-accent-50">
              <p className="text-base text-accent-700">つぎの目標</p>
              <p className="mt-1 text-lg font-bold text-accent-700">{nextGoalLine}</p>
            </Card>
          )}

          {/* ── 登山チャレンジ（進み具合だけの小さなカード） ──
              毎日ひらく理由をひとつ増やす。
              情報を増やしすぎないよう、**いまの山と残りだけ**にする。

              ⚠️ 2026-09-10 に「登山」はメニューへ独立させた。
              **主な入口はメニューのほう**で、ここは進み具合を見せる場所。
              始めていない人にはここへ何も出さない
              （メニューから入れるので、ホームに 2 つ目の入口を作らない）。 */}
          {climbSummary && (
            <Card className="mb-4">
              {/* ── 今日、山頂に届いた ──
                  いちばん伝えたいことなので、いちばん上に置く。
                  演出は足さない（§1「控えめに」）。言葉で伝えるだけ。

                  ⚠️ ここが無いと、登りきった日にこのカードは
                  「雲取山 14m / 山頂まで あと2,003m」だけになり、
                  きのうの「六甲山 910m」より **数字が減ったように見える**。 */}
              {climbSummary.summitedToday.map((mountain) => (
                <p
                  key={mountain.id}
                  className="mb-2 text-base font-bold text-accent-700"
                >
                  <Flag size={18} aria-hidden="true" className="mr-1 inline align-text-bottom" />
                  {formatSummitTitle(mountain)}（{formatMeters(mountain.elevation)}）
                </p>
              ))}

              {/* ── 今日、チェックポイントに着いた ── 山頂と同じく言葉だけで伝える */}
              {climbSummary.checkpointsToday.length > 0 && (
                <p className="mb-2 text-base font-bold text-accent-700">
                  <Flag size={18} aria-hidden="true" className="mr-1 inline align-text-bottom" />
                  {climbSummary.checkpointsToday
                    .map((item) => `${formatCheckpointName(item.index)}（${formatMeters(item.at)}）`)
                    .join('、')}
                  に着きました
                </p>
              )}

              <div className="mb-2 flex items-baseline justify-between gap-2">
                <h3 className="text-lg font-bold text-ink-900">
                  <span aria-hidden="true">🏔</span>{' '}
                  {climbSummary.summitedToday.length > 0 && climbSummary.mountainName !== 'すべての山'
                    ? `つぎは ${climbSummary.mountainName}`
                    : climbSummary.mountainName}
                </h3>
                {climbSummary.todayGain > 0 && (
                  <p className="shrink-0 text-base font-bold text-accent-700">
                    今日 +{formatMeters(climbSummary.todayGain)}
                  </p>
                )}
              </div>

              <p className="text-2xl font-bold text-brand-700">
                {formatMeters(climbSummary.climbed)}
              </p>
              <p className="mt-1 text-base text-ink-700">{climbSummary.remaining}</p>
              {climbSummary.nextCheckpoint && (
                <p className="mt-1 text-base font-bold text-accent-700">
                  {climbSummary.nextCheckpoint}
                </p>
              )}

              {/* ⚠️ ここが無いと、始めた初日は
                  「六甲山 0m」の真下に「ためたポイント 6,775pt」が並ぶ（実測・4174）。
                  理由がどこにも書かれておらず、
                  ふつうは「これまでのポイントが数えられていない」と読む。
                  1m でも登れば消えるので、じゃまにならない。 */}
              {climbSummary.まだ登り始めていない && (
                <p className="mt-1 text-base text-ink-500">
                  始めた日から、あたらしくためたポイントで登ります
                </p>
              )}

              <div className="mt-2">
                <ProgressBar
                  value={climbSummary.percent / 100}
                  label={`${climbSummary.mountainName}の進み具合`}
                />
              </div>

              <Link to="/climb" className="btn btn-secondary mt-3 w-full text-base">
                登山を見る
              </Link>
            </Card>
          )}

          {/* ── ポイントとご褒美 ── */}
          <Card className="mb-4">
            <div className="mb-3 flex items-baseline justify-between">
              <h3 className="text-lg font-bold text-ink-900">
                <span aria-hidden="true">🏆</span> 今日のポイント
              </h3>
              <p className="text-2xl font-bold text-accent-600">{todayPoints}pt</p>
            </div>

            <p className="mb-2 text-base text-ink-700">
              ためたポイント{' '}
              <span className="font-bold text-ink-900">{totalPoints}pt</span>
            </p>

            {rewardProgress ? (
              <>
                <p className="mb-2 text-base font-bold text-ink-900">
                  {formatNextRewardLabel(rewards, totalPoints)}
                </p>
                <ProgressBar
                  value={rewardProgress.progressRate}
                  label="次のご褒美までの進み具合"
                  tone="accent"
                />
                <p className="mt-1 text-base text-ink-500">
                  {rewardProgress.reward.title}（{rewardProgress.reward.requiredPoints}
                  pt）
                </p>
              </>
            ) : (
              <p className="text-base text-ink-700">
                {formatNextRewardLabel(rewards, totalPoints)}
              </p>
            )}
          </Card>

          {/* ── 続けている記録 ── */}
          <Card className="mb-4">
            <SectionTitle>積み重ね</SectionTitle>
            <dl className="grid grid-cols-3 gap-2 text-center">
              <div>
                <dt className="text-base text-ink-500">つづけて</dt>
                {/* 途切れた日に「0日」と出さない。
                    戻ってきた人に「ふりだしに戻った」と突きつけないため。 */}
                <dd className="text-xl font-bold text-brand-700">
                  {formatStreakDisplay(stats.currentStreak)}
                </dd>
              </div>
              <div>
                <dt className="text-base text-ink-500">今月</dt>
                <dd className="text-xl font-bold text-brand-700">
                  {stats.monthActiveDays}日
                </dd>
              </div>
              <div>
                <dt className="text-base text-ink-500">これまで</dt>
                <dd className="text-xl font-bold text-brand-700">
                  {stats.totalActiveDays}日
                </dd>
              </div>
            </dl>
          </Card>
        </aside>
      </div>
    </Screen>
  )
}
