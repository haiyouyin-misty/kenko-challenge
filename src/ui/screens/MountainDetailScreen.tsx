/**
 * 山ひとつ分の詳細（`/climb/:level`）。
 *
 * ── この画面で答えること ────────────────────────
 *   いまどこにいるか（何m）
 *   山頂まであとどれくらいか
 *   今日どれだけ登ったか
 *   全体のどのあたりか
 *
 * 山の絵は大きく見せるが、**絵だけに頼らない**。
 * 現在地・山頂・残り・割合・今日ぶんは、必ず数字でも出す。
 *
 * ── 閉じている段階を開かせない ──────────────────
 * `/climb/3` のように URL を直接入力されても、
 * 前の山を登りきっていなければ詳細を出さない。
 *
 * ⚠️ そのとき **データは 1 件も書き換えない**。
 * 追い返すのは表示だけの判断で、保存には一切触れない。
 */

import { useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ChevronLeft, Flag, Lock } from 'lucide-react'
import {
  buildClimbLevels,
  buildClimbProgress,
  canOpenLevel,
  climbPercent,
  findCheckpointsReachedToday,
  findSummitedToday,
  formatCheckpointName,
  formatMeters,
  formatNextCheckpointMessage,
  formatNextMarkerMessage,
  formatNextMessage,
  formatSummitTitle,
  getNextCheckpoint,
  getNextMarker,
  listCheckpoints,
  MOUNTAINS,
  parseLevelNumber,
  TOTAL_ELEVATION,
} from '@/domain/climb'
import { findAvatar, formatAvatarLabel } from '@/domain/avatar'
import { Card, ProgressBar, Screen, SectionTitle } from '../components/primitives'
import { MountainView } from '../components/MountainView'
import { useAppData } from '../state/appData'

export function MountainDetailScreen() {
  const { level: levelParam } = useParams()
  const { today, transactions, climbChallenge, climbAvatarId } = useAppData()

  const progress = useMemo(
    () =>
      climbChallenge
        ? buildClimbProgress(transactions, climbChallenge.startedDate, today)
        : null,
    [climbChallenge, today, transactions],
  )

  const levels = useMemo(() => (progress ? buildClimbLevels(progress) : []), [progress])

  const levelNumber = parseLevelNumber(levelParam)
  const entry = levelNumber ? levels.find((item) => item.level === levelNumber) : undefined

  /* ---- まだ始めていない / 段階が読めない ---- */
  if (!progress || !levelNumber || !entry) {
    return (
      <Screen wide>
        <h1 className="mb-4 text-2xl font-bold text-ink-900 md:text-3xl">登山チャレンジ</h1>
        <Card className="mb-4">
          <p className="text-base text-ink-700">この山はまだ開いていません。</p>
          <Link to="/climb" className="btn btn-primary mt-4 w-full text-base">
            挑戦する山をえらぶ
          </Link>
        </Card>
      </Screen>
    )
  }

  /* ---- 閉じている段階（URL 直接入力を含む） ---- */
  if (!canOpenLevel(levels, levelNumber)) {
    return (
      <Screen wide>
        <h1 className="mb-4 text-2xl font-bold text-ink-900 md:text-3xl">登山チャレンジ</h1>
        <Card className="mb-4 border-ink-200 bg-ink-100/40">
          <div className="flex items-start gap-3">
            <Lock size={24} aria-hidden="true" className="mt-1 shrink-0 text-ink-500" />
            <div>
              <h2 className="text-xl font-bold text-ink-900">
                LEVEL {entry.level} {entry.mountain.name} は、まだ開いていません
              </h2>
              <p className="mt-2 text-base text-ink-700">
                {entry.unlockedBy
                  ? `LEVEL ${entry.level - 1} ${entry.unlockedBy.name}（${formatMeters(
                      entry.unlockedBy.elevation,
                    )}）を登りきると開きます。`
                  : '前の山を登りきると開きます。'}
              </p>
              <p className="mt-2 text-base text-ink-700">
                いま登っている山から、ひとつずつ進みましょう。
              </p>
            </div>
          </div>
          <Link to="/climb" className="btn btn-primary mt-4 w-full text-base">
            挑戦する山をえらぶ
          </Link>
        </Card>
      </Screen>
    )
  }

  const { mountain, state, climbed, remaining, percent } = entry
  const isCurrent = state === 'current'
  const isCompleted = state === 'completed'

  // 今日の登りでこの山の山頂に届いたか（保存はしない。日が変われば消える）
  const summitedToday = findSummitedToday(progress).some((item) => item.id === mountain.id)

  /* 今日ぶんは「いま登っている山」と「今日登りきった山」にだけ出す。
     ずっと前に登りきった山を見返しているときに「今日 +30m」と出すと、
     その山がまだ進んでいるように読めてしまう。
     逆に、今日登りきった山で 0m と出すのも嘘になる。 */
  const todayGain = isCurrent || summitedToday ? progress.todayGain : 0

  /** この山を登りきったことで開いた、次の山 */
  const unlockedByThisSummit = MOUNTAINS[entry.level] ?? null

  const nextMarkerMessage = isCurrent ? formatNextMarkerMessage(progress) : ''

  /* ---- チェックポイント（2026-09-14）----
     山頂より手前の「次の区切り」を見せる。保存はしない。 */
  const checkpoints = listCheckpoints(mountain, climbed)
  const nextCheckpoint = isCurrent ? getNextCheckpoint(mountain, climbed) : null
  const nextCheckpointMessage = isCurrent ? formatNextCheckpointMessage(mountain, climbed) : ''
  const nextMarker = isCurrent ? getNextMarker(progress) : null
  /* 100m ごとの目印は、チェックポイントより **近いときだけ** 出す。
     同じ場所を「つぎの 300m 地点」「チェックポイント2（300m）」と 2 回言わないため。 */
  const showMarker =
    nextMarkerMessage !== '' &&
    (nextCheckpoint === null || (nextMarker !== null && nextMarker.at < nextCheckpoint.at))

  /* 今日の登りで着いたチェックポイント（山頂に着いた日は、山頂のお祝いを優先する） */
  const checkpointsToday = summitedToday
    ? []
    : findCheckpointsReachedToday(progress).filter((item) => item.mountain.id === mountain.id)

  /* アバターが歩きはじめる位置（今日ぶんを引いた場所）。今日登っていなければ歩かない */
  const fromRate =
    todayGain > 0 ? Math.max(0, climbed - todayGain) / mountain.elevation : undefined

  const avatar = findAvatar(climbAvatarId)

  return (
    <Screen wide>
      <Link
        to="/climb"
        className="mb-3 inline-flex min-h-11 items-center gap-1 text-base font-bold text-brand-700"
      >
        <ChevronLeft size={20} aria-hidden="true" />
        挑戦する山をえらぶ
      </Link>

      <h1 className="mb-1 text-2xl font-bold text-ink-900 md:text-3xl">
        LEVEL {entry.level} {mountain.name}
      </h1>
      <p className="mb-4 text-base text-ink-500">
        {mountain.reading}・{mountain.area}・山頂 {formatMeters(mountain.elevation)}
      </p>

      {/* ── 登頂のお祝い ──
          今日の登りで山頂に届いたときだけ出す。
          「見た」印は保存しない（日が変われば自然に消える）。 */}
      {summitedToday && (
        <Card className="climb-summit-anim mb-4 border-accent-200 bg-accent-50 text-center">
          <p className="text-base font-bold text-accent-700">
            <Flag size={18} aria-hidden="true" className="mr-1 inline align-text-bottom" />
            LEVEL {entry.level} 登頂
          </p>
          <h2 className="mt-1 text-2xl font-bold text-accent-700 md:text-3xl">
            {formatSummitTitle(mountain)}
          </h2>
          <p className="mt-1 text-lg font-bold text-ink-900">
            {formatMeters(mountain.elevation)}
          </p>
          <p className="mt-2 text-base text-ink-700">{mountain.summitNote}</p>
          {/* 次の山があるなら、そこへ行けることを添える。
              「登りきって終わり」にせず、旅が続く感じを残す。

              ⚠️ `progress.next` を使わないこと。
              あれは **いま登っている山の次**。六甲山を登りきった直後は
              いま登っているのが雲取山なので、`progress.next` は富士山になり、
              「次の山が開きました — 富士山」という嘘になる（実際に出た）。
              ここで要るのは **この山の次**。 */}
          {unlockedByThisSummit && (
            <p className="mt-3 text-base text-accent-700">
              次の山が開きました — {unlockedByThisSummit.name}
            </p>
          )}
        </Card>
      )}

      {/* ── チェックポイントに着いたお知らせ ──
          今日の登りで着いたときだけ出る。山頂より控えめにする（小さな区切りなので）。
          「見た」印は保存しない。 */}
      {checkpointsToday.length > 0 && (
        <Card className="climb-summit-anim mb-4 border-accent-200 bg-accent-50">
          <p className="flex items-center gap-2 text-lg font-bold text-accent-700">
            <Flag size={20} aria-hidden="true" />
            チェックポイント到着！
          </p>
          <p className="mt-1 text-base text-ink-900">
            {checkpointsToday
              .map((item) => `${formatCheckpointName(item.index)}（${formatMeters(item.at)}）`)
              .join('、')}
            に着きました
          </p>
        </Card>
      )}

      {/* パソコンでは左右 2 列。
          左 … 山の絵（主役として大きく）
          右 … 数字
          1 画面で「どこにいるか」と「あとどれくらいか」が同時に見える。 */}
      <div className="xl:grid xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] xl:items-start xl:gap-6">
        <div>
          <Card className="mb-4">
            {/* ⚠️ 縦に狭い画面では、山の絵の高さを抑える。
                1366×768 のノートパソコンでも、ブラウザのバーで
                実際に使えるのは 600px ほどしかない。

                実測（1366×600・高さの上限なし）:
                  山の絵は 234〜706 に描かれ、
                  **現在地の印の中心が Y=614** で折り返しの外にあった。
                  いちばん大事な「いまどこにいるか」が最初に見えない。

                画面の高さに合わせて縮める。広い画面では効かない
                （1920×1080 では上限のほうが大きいので、そのままの大きさ）。 */}
            <MountainView
              key={mountain.id}
              mountain={mountain}
              rate={entry.rate}
              summited={isCompleted}
              avatarId={climbAvatarId}
              fromRate={fromRate}
              celebrate={summitedToday}
              className="max-h-[52vh]"
            />
            <p className="mt-3 text-base text-ink-700">{mountain.description}</p>

            {/* 絵の中の番号は小さな画面ではつぶれるので、同じ内容を文字でも並べる */}
            <ol
              className="mt-3 flex flex-wrap gap-2"
              aria-label={`${mountain.name}のチェックポイント`}
            >
              {checkpoints.map((checkpoint) => (
                <li
                  key={checkpoint.index}
                  className={[
                    'rounded-full border px-3 py-1 text-base',
                    checkpoint.reached
                      ? 'border-accent-200 bg-accent-50 font-bold text-accent-700'
                      : 'border-ink-200 bg-white text-ink-700',
                  ].join(' ')}
                >
                  {checkpoint.reached && <span aria-hidden="true">✓ </span>}
                  {checkpoint.index}：{formatMeters(checkpoint.at)}
                  <span className="sr-only">{checkpoint.reached ? '（到着）' : '（これから）'}</span>
                </li>
              ))}
              <li
                className={[
                  'rounded-full border px-3 py-1 text-base',
                  isCompleted
                    ? 'border-accent-200 bg-accent-50 font-bold text-accent-700'
                    : 'border-ink-200 bg-white text-ink-700',
                ].join(' ')}
              >
                {isCompleted && <span aria-hidden="true">✓ </span>}
                山頂：{formatMeters(mountain.elevation)}
              </li>
            </ol>

            <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-ink-700">
              <span>いっしょに登るアバター：{formatAvatarLabel(avatar)}</span>
              <Link
                to="/climb/avatar"
                className="inline-flex min-h-11 items-center font-bold text-brand-700 underline"
              >
                アバターを変える
              </Link>
            </p>
          </Card>
        </div>

        <div>
          <Card className="mb-4">
            <SectionTitle>{isCompleted ? 'この山の記録' : 'いまの場所'}</SectionTitle>

            <p className="text-3xl font-bold text-brand-700">{formatMeters(climbed)}</p>

            <p className="mt-1 text-lg text-ink-900">
              {isCompleted
                ? '登りきりました'
                : remaining > 0
                  ? `山頂まで あと${formatMeters(remaining)}`
                  : 'まもなく山頂です'}
            </p>

            {nextCheckpointMessage && (
              <p className="mt-1 text-base font-bold text-accent-700">{nextCheckpointMessage}</p>
            )}
            {showMarker && (
              <p className="mt-1 text-base text-accent-700">{nextMarkerMessage}</p>
            )}

            <div className="mt-3">
              {/* バーにも同じ値を渡す。バーと文字が食い違わないようにするため */}
              <ProgressBar value={percent / 100} label={`${mountain.name}の進み具合`} />
              <p className="mt-1 text-base text-ink-700">
                {mountain.name} の {percent}% まで登りました
              </p>
            </div>

            {/* 絵とバーだけに頼らず、要点は数字でも並べる */}
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-base">
              <dt className="text-ink-700">現在</dt>
              <dd className="text-right font-bold text-ink-900">{formatMeters(climbed)}</dd>
              <dt className="text-ink-700">山頂</dt>
              <dd className="text-right font-bold text-ink-900">
                {formatMeters(mountain.elevation)}
              </dd>
              <dt className="text-ink-700">残り</dt>
              <dd className="text-right font-bold text-ink-900">
                {formatMeters(remaining)}
              </dd>
              <dt className="text-ink-700">今日</dt>
              <dd className="text-right font-bold text-accent-700">
                {todayGain > 0 ? `+${formatMeters(todayGain)}` : formatMeters(0)}
              </dd>
            </dl>
          </Card>

          {isCurrent && (
            <Card className="mb-4">
              <SectionTitle>今日</SectionTitle>
              {progress.todayGain > 0 ? (
                <p className="climb-gain-anim text-2xl font-bold text-accent-700">
                  +{formatMeters(progress.todayGain)}
                </p>
              ) : null}
              <p className="mt-1 text-base text-ink-700">
                {progress.todayGain > 0
                  ? `今日 +${formatMeters(progress.todayGain)} 登りました`
                  : '山はここで待っています。いつでも続きから'}
              </p>
            </Card>
          )}

          {/* 次の山を見せておく。
              いま登っている山だけだと、旅の先が見えず気持ちが続かない。 */}
          {isCurrent && (
            <Card className="mb-4">
              <SectionTitle>この先</SectionTitle>
              <p className="text-base text-ink-900">{formatNextMessage(progress)}</p>
              {progress.next && (
                <p className="mt-1 text-base text-ink-700">{progress.next.description}</p>
              )}
            </Card>
          )}

          {/* ⚠️ 登りきったあとは「6,765m / 6,724m」と書かない。
              ためたポイントはその後も増えるので、分母より分子が大きくなり、
              壊れて見える。えらぶ画面と同じ書き分けにする。 */}
          <Card className="mb-4">
            <SectionTitle>3つの山ぜんたい</SectionTitle>
            <p className="text-lg text-ink-900">
              {progress.allDone
                ? formatMeters(progress.totalClimbed)
                : `${formatMeters(progress.totalClimbed)} / ${formatMeters(TOTAL_ELEVATION)}`}
            </p>
            <div className="mt-2">
              <ProgressBar
                value={climbPercent(progress.overallRate) / 100}
                label="3つの山ぜんたいの進み具合"
              />
            </div>
            {progress.allDone && (
              <p className="mt-1 text-base text-ink-700">
                3つの山の合計 {formatMeters(TOTAL_ELEVATION)} を登りきりました
              </p>
            )}
          </Card>

          <Link to="/climb" className="btn btn-quiet w-full text-base">
            挑戦する山をえらぶ
          </Link>
        </div>
      </div>
    </Screen>
  )
}
