/**
 * 登山チャレンジ — 挑戦する山をえらぶ画面（`/climb`）。
 *
 * ── この画面の役割 ──────────────────────────────
 * 3 つの山を「段階」として並べ、
 *
 *   いまどこまで来たか
 *   次はどの山か
 *   その山はまだ開いていないのか
 *
 * を一目で分かるようにする。山ひとつ分の細かい数字は
 * `/climb/:level`（山の詳細）で見せる。
 *
 * ── 解放の状態は保存していない ──────────────────
 * 「開いた／閉じている」は、既存のポイント履歴から毎回計算している。
 * 解放フラグを保存すると、登った高さと二重に持つことになり、
 * ずれたときに直せなくなる。
 *
 * ── 閉じている山も、少しは見せる ────────────────
 * 真っ黒に塗りつぶすと「次に行きたい」と思えない。
 * 山の形と名前は見せて、開く条件を言葉で伝える。
 */

import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Check, Flag, Lock, Mountain as MountainIcon } from 'lucide-react'
import {
  buildClimbLevels,
  buildClimbProgress,
  climbPercent,
  findSummitedToday,
  formatMeters,
  MOUNTAINS,
  TOTAL_ELEVATION,
  type ClimbLevel,
} from '@/domain/climb'
import { Card, ProgressBar, Screen, SectionTitle } from '../components/primitives'
import { MountainThumb } from '../components/MountainView'
import { AvatarPortrait } from '../components/ClimberAvatar'
import { findAvatar, formatAvatarLabel, type AvatarId } from '@/domain/avatar'
import { useAppData } from '../state/appData'

export function ClimbScreen() {
  const { today, transactions, climbChallenge, climbAvatarId, startClimbChallenge, saving } =
    useAppData()

  const progress = useMemo(
    () =>
      climbChallenge
        ? buildClimbProgress(transactions, climbChallenge.startedDate, today)
        : null,
    [climbChallenge, today, transactions],
  )

  const levels = useMemo(() => (progress ? buildClimbLevels(progress) : []), [progress])

  /* ---- まだ始めていないとき ---- */
  if (!climbChallenge || !progress) {
    return (
      <Screen wide>
        <h1 className="mb-4 text-2xl font-bold text-ink-900 md:text-3xl">登山チャレンジ</h1>

        <Card className="mb-4">
          <SectionTitle>ためたポイントで、山を登ります</SectionTitle>
          <p className="mb-4 text-base text-ink-700">
            体を動かして 1ポイント ためるごとに、山を 1メートル 登ります。
            <br />
            ウォーキングを30分すると 10ポイント なので、10メートル 進みます。
          </p>

          {/* これから登る 3 つの山を、**姿が見える形**で並べる。
              文字だけの一覧だと、始める前のこの画面だけが弱くなる。
              ここは母がこの機能を最初に見る場所なので、
              「どんな山を登るのか」が絵で伝わるようにする。

              ⚠️ 角を丸めるのに、はみ出しを隠す指定を使わないこと。
              この画面はスクロールの見張りの対象になっている
              （過去 2 回スクロールを壊しているため）。
              絵そのものに丸みを付ける。 */}
          <ul className="mb-4 grid gap-3 md:grid-cols-3">
            {MOUNTAINS.map((mountain, index) => (
              <li
                key={mountain.id}
                className="rounded-2xl border border-ink-100 bg-white"
              >
                <MountainThumb mountain={mountain} className="rounded-t-2xl" />
                <div className="px-4 py-3">
                  <p className="text-base font-bold text-ink-500">LEVEL {index + 1}</p>
                  <p className="text-lg font-bold text-ink-900">{mountain.name}</p>
                  <p className="text-base text-ink-700">
                    {formatMeters(mountain.elevation)}・{mountain.area}
                  </p>
                </div>
              </li>
            ))}
          </ul>

          <p className="mb-4 text-base text-ink-700">
            始めた日から、あたらしくためたポイントで登ります。
            <br />
            休んだ日に山を下ることはありません。いつでも続きから登れます。
          </p>

          <button
            type="button"
            onClick={() => void startClimbChallenge()}
            disabled={saving}
            className="btn btn-primary min-h-16 w-full text-xl"
          >
            <MountainIcon size={22} aria-hidden="true" />
            登山を始める
          </button>
        </Card>

        {/* 始める前から選べる。選ばなくても始められる（既定のアバターで登る） */}
        <AvatarEntry avatarId={climbAvatarId} started={false} />
      </Screen>
    )
  }

  /* 今日の登りで山頂に届いた山があれば、その次の山が「今日開いた」ことになる。
     どちらも保存していない（日が変われば自然に消える）。 */
  const summitedToday = findSummitedToday(progress)
  const unlockedToday = summitedToday
    .map((mountain) => {
      const index = MOUNTAINS.findIndex((item) => item.id === mountain.id)
      return { summited: mountain, next: MOUNTAINS[index + 1] ?? null, level: index + 2 }
    })
    .filter((entry) => entry.next !== null)

  const overallPercent = climbPercent(progress.overallRate)

  return (
    <Screen wide>
      <h1 className="mb-1 text-2xl font-bold text-ink-900 md:text-3xl">登山チャレンジ</h1>
      <p className="mb-4 text-base text-ink-500">挑戦する山をえらびます</p>

      {/* ── 新しい山が開いたお知らせ ──
          今日の登りで山頂に届いたときだけ出る。派手にしない。 */}
      {unlockedToday.map((entry) => (
        <Card
          key={entry.summited.id}
          className="climb-summit-anim mb-4 border-accent-200 bg-accent-50"
        >
          <div className="flex items-start gap-3">
            <Flag size={24} aria-hidden="true" className="mt-1 shrink-0 text-accent-700" />
            <div className="min-w-0">
              <p className="text-base text-ink-700">
                {entry.summited.name}を登りきりました
              </p>
              <h2 className="mt-1 text-xl font-bold text-accent-700 md:text-2xl">
                新しい山が開きました
              </h2>
              <p className="mt-1 text-lg font-bold text-ink-900">
                LEVEL {entry.level} {entry.next?.name}（
                {formatMeters(entry.next?.elevation ?? 0)}）
              </p>
              <p className="mt-2 text-base text-ink-700">{entry.next?.description}</p>
              <Link
                to={`/climb/${entry.level}`}
                className="btn btn-primary mt-3 w-full text-base"
              >
                次の山を見る
              </Link>
            </div>
          </div>
        </Card>
      ))}

      {/* ── すべて登りきったとき ──
          カードは 3 つとも「登頂ずみ」になるが、それだけだと
          旅が終わったことが伝わらない。ここで一度きちんと祝う。
          そのうえで「これからも積み重なる」と伝え、
          もう運動する意味がない、と思わせない。 */}
      {progress.allDone && (
        <Card className="mb-4 border-brand-200 bg-brand-50 text-center">
          <h2 className="text-2xl font-bold text-ink-900">
            <span aria-hidden="true">🏔 </span>
            すべての山を登りきりました
          </h2>
          <p className="mt-2 text-lg text-ink-700">
            ここまで {formatMeters(progress.totalClimbed)} 登りました
          </p>
          <p className="mt-3 text-base text-ink-700">
            これからためるポイントも、そのまま積み重なっていきます。
          </p>
        </Card>
      )}

      {/* ── 旅の全体 ──

          ⚠️ 登りきったあとは「6,765m / 6,724m」と書かない。
          ためたポイントはその後も増えるので、**分母より分子が大きくなる**。
          「○ / ○」は「上限のうち、いまここ」と読む形なので、
          分子のほうが大きいと壊れて見える（実測: 6,765m / 6,724m）。
          しかも、ここは何か月も続けた先で最後に見る画面。

          登りきったあとは割り算をやめ、
          登った高さと「合計を登りきった」ことを別々に書く。
          積み重なった余りは隠さない（§1「ゼロ扱いしない」）。 */}
      <Card className="mb-4">
        <SectionTitle>3つの山ぜんたい</SectionTitle>
        <p className="text-lg text-ink-900">
          {progress.allDone
            ? formatMeters(progress.totalClimbed)
            : `${formatMeters(progress.totalClimbed)} / ${formatMeters(TOTAL_ELEVATION)}`}
        </p>
        <div className="mt-2">
          <ProgressBar
            value={overallPercent / 100}
            label="3つの山ぜんたいの進み具合"
          />
        </div>
        <p className="mt-1 text-base text-ink-700">
          {progress.allDone
            ? `3つの山の合計 ${formatMeters(TOTAL_ELEVATION)} を登りきりました`
            : `ぜんたいの ${overallPercent}% まで登りました`}
        </p>

        {/* ── まだ 1m も登っていないとき ──
            始める前の画面には「始めた日から、あたらしくためたポイントで登ります」と
            書いてあるが、**始めたとたんに消えていた**。

            実測（使い捨ての 4174・始めた日＝今日）:
              ホーム …… 「六甲山 0m」の真下に「ためたポイント 6,775pt」
              えらぶ … 「3つの山ぜんたい 0m / 6,724m」
            どこにも理由が書かれていない。
            6,775pt あるのに 0m だと、ふつうは「数えられていない」と読む。

            0m のあいだだけ出す。1m でも登れば消えるので、じゃまにならない。 */}
        {progress.totalClimbed === 0 && (
          <p className="mt-2 text-base text-ink-700">
            始めた日から、あたらしくためたポイントで登ります。
            <br />
            これまでのポイントは、ごほうびにそのまま使えます。
          </p>
        )}

        {/* 段階のつながりを、線ではなく言葉と印で示す */}
        <ol className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
          {levels.map((entry, index) => (
            <li key={entry.mountain.id} className="flex items-center gap-2">
              {index > 0 && (
                <span aria-hidden="true" className="text-ink-500">
                  →
                </span>
              )}
              <span
                className={[
                  'text-base',
                  entry.state === 'completed'
                    ? 'font-bold text-brand-700'
                    : entry.state === 'current'
                      ? 'font-bold text-ink-900'
                      : 'text-ink-500',
                ].join(' ')}
              >
                {entry.mountain.name}
                {entry.state === 'completed' && '（登頂ずみ）'}
                {entry.state === 'current' && '（挑戦中）'}
                {entry.state === 'locked' && '（まだ開いていません）'}
              </span>
            </li>
          ))}
        </ol>
      </Card>

      <AvatarEntry avatarId={climbAvatarId} started />

      {/* ── 段階のカード ── */}
      <div className="grid gap-4 xl:grid-cols-3">
        {levels.map((entry) => (
          <LevelCard key={entry.mountain.id} entry={entry} todayGain={progress.todayGain} />
        ))}
      </div>

      <Link to="/" className="btn btn-quiet mt-4 w-full text-base">
        ホームへもどる
      </Link>
    </Screen>
  )
}

/* ==========================================================================
   段階ひとつ分のカード
   ========================================================================== */

function LevelCard({ entry, todayGain }: { entry: ClimbLevel; todayGain: number }) {
  const { mountain, state, climbed, remaining, percent, level } = entry
  const locked = state === 'locked'
  const completed = state === 'completed'

  const label = completed ? '登頂ずみ' : locked ? 'まだ開いていません' : '挑戦中'

  const body = (
    <Card
      className={[
        'h-full',
        completed ? 'border-brand-200' : '',
        locked ? 'border-ink-200 bg-ink-100/25' : '',
      ].join(' ')}
    >
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <p className="text-base font-bold text-ink-500">LEVEL {level}</p>
        <p
          className={[
            'flex shrink-0 items-center gap-1 text-base font-bold',
            completed ? 'text-brand-700' : locked ? 'text-ink-500' : 'text-accent-700',
          ].join(' ')}
        >
          {completed && <Check size={18} aria-hidden="true" />}
          {locked && <Lock size={18} aria-hidden="true" />}
          {label}
        </p>
      </div>

      <h2 className="text-xl font-bold text-ink-900">{mountain.name}</h2>
      <p className="text-base text-ink-500">
        {mountain.reading}・{mountain.area}・山頂 {formatMeters(mountain.elevation)}
      </p>

      {/* 閉じている山も、形と名前は見せる。
          真っ黒に塗ると「次に行きたい」と思えないため。

          ⚠️ 色を抜いて灰色にしない。それは「使えない」の見た目で、
          「あそこへ行きたい」にはならない。
          **霧の向こうにある山**として、薄く見せるだけにする
          （色を抜く指定は描画も重くなる）。

          カードには道と現在地の印を描かない（詳細画面に任せる）。
          3 つ分の道が並ぶと、かえってどこにいるか読めなくなる。 */}
      <div className={locked ? 'mt-3 opacity-60' : 'mt-3'}>
        <MountainThumb mountain={mountain} summited={completed} />
      </div>

      {locked ? (
        <p className="mt-3 text-base text-ink-700">
          {entry.unlockedBy
            ? `LEVEL ${level - 1} ${entry.unlockedBy.name}を登りきると開きます`
            : '前の山を登りきると開きます'}
        </p>
      ) : (
        <>
          <div className="mt-3">
            <ProgressBar
              value={percent / 100}
              label={`${mountain.name}の進み具合`}
            />
          </div>
          <p className="mt-1 text-base text-ink-700">
            {formatMeters(climbed)} / {formatMeters(mountain.elevation)}（{percent}%）
          </p>
          {completed ? (
            <p className="mt-1 text-base text-brand-700">登りきりました</p>
          ) : (
            <>
              <p className="mt-1 text-base text-ink-700">
                山頂まで あと{formatMeters(remaining)}
              </p>
              {todayGain > 0 && (
                <p className="mt-1 text-base text-accent-700">
                  今日 +{formatMeters(todayGain)}
                </p>
              )}
            </>
          )}
        </>
      )}
    </Card>
  )

  if (locked) {
    // 押せないことを、見た目だけでなく作りでも示す（リンクにしない）
    return body
  }

  return (
    <Link
      to={`/climb/${level}`}
      className="block rounded-3xl focus-visible:outline-2"
      aria-label={`LEVEL ${level} ${mountain.name} ${label} をひらく`}
    >
      {body}
    </Link>
  )
}

/* ==========================================================================
   いっしょに登るアバター
   ========================================================================== */

/**
 * 選んでいるアバターと、選び直す入口。
 * 絵だけでなく型の名前を文字でも出す（絵は読み上げから隠してある）。
 */
function AvatarEntry({ avatarId, started }: { avatarId: AvatarId; started: boolean }) {
  const avatar = findAvatar(avatarId)
  return (
    <Card className="mb-4">
      <div className="flex items-center gap-4">
        <div className="w-20 shrink-0 md:w-24">
          <AvatarPortrait avatarId={avatarId} className="rounded-2xl" />
        </div>
        <div className="min-w-0 flex-1">
          <SectionTitle>いっしょに登るアバター</SectionTitle>
          <p className="text-lg font-bold text-ink-900">{formatAvatarLabel(avatar)}</p>
          <p className="text-base text-ink-700">{avatar.description}</p>
        </div>
      </div>
      <Link to="/climb/avatar" className="btn btn-secondary mt-3 w-full text-base">
        {started ? 'アバターを変える' : 'アバターをえらぶ'}
      </Link>
    </Card>
  )
}
