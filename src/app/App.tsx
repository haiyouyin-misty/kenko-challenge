import { useEffect, useRef, useState } from 'react'
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigationType,
} from 'react-router-dom'
import { isUpgradeBlocked, onUpgradeBlockedChange } from '@/data/db'
import { createReminderApi, type ReminderApi } from '@/data/reminderApi'
import { REMINDER_API_ORIGIN } from '@/config/reminder'
import { AppDataProvider } from '@/ui/state/AppDataProvider'
import { ReminderProvider } from '@/ui/state/ReminderProvider'
import { useAppData } from '@/ui/state/appData'
import { BottomNav } from '@/ui/components/BottomNav'
import { SaveToast } from '@/ui/components/SaveToast'
import { BadgeCelebration } from '@/ui/components/BadgeCelebration'
import { ErrorBoundary } from '@/ui/components/ErrorBoundary'
import { Screen } from '@/ui/components/primitives'
import { ActivitiesScreen } from '@/ui/screens/ActivitiesScreen'
import { CalendarScreen } from '@/ui/screens/CalendarScreen'
import { ClimbScreen } from '@/ui/screens/ClimbScreen'
import { MountainDetailScreen } from '@/ui/screens/MountainDetailScreen'
import { AvatarSelectScreen } from '@/ui/screens/AvatarSelectScreen'
import { GoalsScreen } from '@/ui/screens/GoalsScreen'
import { HomeScreen } from '@/ui/screens/HomeScreen'
import { OnboardingScreen } from '@/ui/screens/OnboardingScreen'
import { PeriodScreen } from '@/ui/screens/PeriodScreen'
import { RecordScreen } from '@/ui/screens/RecordScreen'
import { PersonRecordScreen } from '@/ui/screens/PersonRecordScreen'
import { ReportScreen } from '@/ui/screens/ReportScreen'
import { RewardsScreen } from '@/ui/screens/RewardsScreen'
import { SettingsScreen } from '@/ui/screens/SettingsScreen'

/**
 * 読み込み中の画面。
 *
 * ── ほかのタブに妨げられているとき ────────────────
 * データベースの版を上げた直後、**古い版を開いたままのタブ**があると、
 * 新しいタブは待たされ続ける（`blocked`）。
 * 画面は「よみこんでいます…」のまま止まって見える。
 *
 * 母から見れば、ただアプリが開かない。原因も直し方も分からない。
 * そこで、妨げられていることが分かったときだけ、
 * **何をすればよいか**を 1 つだけ足す。
 *
 * ふだんの読み込みでは出さない（ふつうは一瞬で終わるため）。
 */
function LoadingScreen() {
  const [blocked, setBlocked] = useState(() => isUpgradeBlocked())

  useEffect(() => onUpgradeBlockedChange(setBlocked), [])

  return (
    <Screen>
      <div className="screen-status flex flex-col items-center justify-center gap-4 text-center">
        <p className="text-lg text-ink-500">よみこんでいます…</p>

        {blocked && (
          <div className="rounded-2xl bg-brand-50 px-4 py-3">
            <p className="text-base text-brand-800">
              このアプリを開いている
              <strong>ほかのタブ（または別のウィンドウ）</strong>
              を閉じると、続きが読み込めます。
            </p>
            <p className="mt-2 text-base text-brand-800">
              <span aria-hidden="true">🔒</span> これまでの記録は消えていません。
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn btn-primary mt-3 min-h-14 px-8 text-lg"
            >
              閉じたら、ここを押す
            </button>
          </div>
        )}
      </div>
    </Screen>
  )
}

/**
 * 読み込みに失敗したときの画面。
 *
 * ── ここでいちばん大事なこと ────────────────────
 * 何か月も記録してきた人が「読み込めませんでした」とだけ言われると、
 * **記録が消えたと思って不安になる**。
 *
 * 実際には記録は端末の中に残っていて、読み出しに失敗しただけのことが多い。
 * まず「記録は消えていない」と伝え、そのうえで次にすることを 1 つ示す。
 * ──────────────────────────────────────────────
 */
function ErrorScreen() {
  return (
    <Screen>
      <div className="screen-status flex flex-col items-center justify-center gap-4 text-center">
        <p className="text-xl font-bold text-ink-900">
          データを読み込めませんでした
        </p>

        {/* 不安を先回りして打ち消す。ここがいちばん伝えたいこと。 */}
        <p className="rounded-2xl bg-brand-50 px-4 py-3 text-base text-brand-800">
          <span aria-hidden="true">🔒</span> これまでの記録は、この端末の中に残っています。
          <br />
          消えてはいません。
        </p>

        <p className="text-base text-ink-700">
          下のボタンで、もう一度開いてみてください。
        </p>

        <button
          type="button"
          onClick={() => window.location.reload()}
          className="btn btn-primary min-h-14 px-8 text-lg"
        >
          開き直す
        </button>

        <p className="text-base text-ink-500">
          それでも直らないときは、パソコンを再起動してからお試しください。
        </p>
      </div>
    </Screen>
  )
}

/**
 * 画面を切り替えたら、いちばん上から見せる。
 *
 * ── なぜ要るか（実測した不具合） ──────────────────
 * 登山が 2 階層になったことで、
 * 「一覧を下までスクロールして山を選ぶ」動きが生まれた。
 * ところが画面を切り替えてもスクロール位置はそのまま残るため、
 * 選んだ先の詳細が **途中から** 開いていた。
 *
 * 実測（360×640・一覧で 574px スクロールしてから LEVEL 2 を選ぶ）:
 *   詳細に着いた時点のスクロール位置 …… 574
 *   山の名前（見出し）の位置 …………… Y = -501（画面の外）
 *   山の絵 ……………………………………… -384 〜 -152（まるごと画面の外）
 *   最初に目に入る文字 ………………… 「山頂まで あと1,448m」
 *
 * つまり山の絵も名前もお祝いも飛ばされ、母は上へ戻さないと気づけない。
 * 人は下へは送るが、上へは戻さない。
 *
 * ── 触っていないもの ────────────────────────────
 * `html` / `body` の `overflow` と `overscroll-behavior` には **触れていない**。
 * ここは過去 2 回、Windows と Android で操作不能を出した場所
 * （src/index.css の注意書き）。位置を動かすだけで、仕組みは変えない。
 *
 * ── 2 つの決めごと ──────────────────────────────
 * 1. `behavior: 'instant'` にする。
 *    `html` に `scroll-behavior: smooth` が効いているため、
 *    既定のままだと画面を替えるたびに長い距離を滑って戻り、
 *    「勝手に動いた」ように見える。
 *
 * 2. 「戻る」「進む」(POP) では **何もしない**。
 *    ブラウザが元いた場所へ戻してくれるので、
 *    そこへ割り込むと、戻ったのに続きが読めない状態になる。
 */
function ScrollToTop() {
  const { pathname } = useLocation()
  const navigationType = useNavigationType()

  useEffect(() => {
    if (navigationType === 'POP') return

    /* ⚠️ `behavior: 'instant'` を知らない古いブラウザ（iPhone Safari 15.3 以前）は、
       ここで **例外を投げる**。`useEffect` の中で投げた例外は `ErrorBoundary` に届き、
       スクロール位置を直すはずが **アプリ全体がエラー画面**になる。
       §8 で iPhone Safari も対象にしているので、受け止めて古い書き方に落とす。
       そのときは CSS の smooth が効いて滑って戻るが、動かないよりはよい。 */
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    } catch {
      window.scrollTo(0, 0)
    }
  }, [navigationType, pathname])

  return null
}

/**
 * 画面を切り替えたら、本文へ焦点を移す。
 *
 * ── なぜ要るか（実測した不具合） ──────────────────
 * キーボードだけで登山を操作して確かめたところ、
 * 山のカードで Enter を押した瞬間、
 * **焦点が body に落ちて消えていた**（`document.activeElement === body`）。
 *
 * 押したリンクは、その操作の結果として画面から消える。
 * 焦点の置き場所も一緒に消えるので、行き先が無くなる。
 *
 * これで困ること:
 *   - 読み上げソフトに **画面が変わったことが伝わらない**。
 *     Enter を押したのに、何も読み上げられない
 *   - 目で見ている人も「いまどこにいるか」の輪郭を見失う
 *
 * ── なぜ `<main>` に移すか ──────────────────────
 * 見出し（h1）は画面ごとに別の場所で書かれているので、
 * 12 画面すべてに手を入れることになる。
 * `<main>` は `Screen` の 1 か所で作っているので、そこに `tabIndex={-1}` を置いた。
 * 読み上げソフトは「本文」と読んでから、続けて見出しを読む。
 *
 * ── 決めごと ────────────────────────────────────
 * - `preventScroll: true`。焦点を移すと既定でその要素まで送られるので、
 *   スクロールは `ScrollToTop` の担当のままにする（二重に動かさない）
 * - **最初の 1 回はしない**。アプリを開いた瞬間に焦点が動くのは不自然
 * - 「戻る」「進む」(POP) でも行う。焦点はブラウザが戻してくれないため
 *   （スクロール位置は戻してくれるので、そちらは POP を避けている）
 * - `tabIndex={-1}` なので **Tab の順番には入らない**。
 *   ここから Tab を押せば、これまでどおり本文の最初の押せるところへ進む
 */
function FocusOnNavigate() {
  const { pathname } = useLocation()
  const 最初 = useRef(true)

  useEffect(() => {
    if (最初.current) {
      最初.current = false
      return
    }
    const main = document.querySelector('main')
    if (main instanceof HTMLElement) main.focus({ preventScroll: true })
  }, [pathname])

  return null
}

/** 読み込み状態に応じて表示を切り替える */
function AppShell() {
  const { status } = useAppData()

  if (status === 'loading') return <LoadingScreen />
  if (status === 'error') return <ErrorScreen />
  if (status === 'onboarding') return <OnboardingScreen />

  return (
    <>
      {/* メニューは本文より前に置く。
          - パソコンでは画面の上に貼り付く（sticky）ため、前に無いと機能しない
          - スマートフォンでは画面下に固定されるので、見た目の位置は変わらない
          - 読み上げソフトでも「メニュー → 本文」の順になり自然 */}
      <BottomNav />
      {/* どこかの画面が描けなくなっても、**真っ白にはしない**。
          真っ白は母から見て「アプリが壊れた」であり、直し方も分からない。
          代わりに、記録が残っていることと開き直し方を伝える。 */}
      <ErrorBoundary fallback={<ErrorScreen />}>
      <Routes>
        <Route path="/" element={<HomeScreen />} />
        <Route path="/record" element={<RecordScreen />} />
        <Route path="/record/:date" element={<RecordScreen />} />
        <Route path="/calendar" element={<CalendarScreen />} />
        {/* 2 人目の記録（2026-09-20 追加）。1 人目はこれまでどおり `/record/:date` */}
        <Route path="/person/:personId/record/:date" element={<PersonRecordScreen />} />
        {/* 登山は 2 階層。
            /climb        … どの山に挑戦するかを選ぶ
            /climb/:level … 選んだ山の詳細（1〜3）
            閉じている段階の URL を直接開いても、詳細は出さずに選ぶ画面へ戻す
            （判定は `MountainDetailScreen` の中。**データは書き換えない**）。 */}
        <Route path="/climb" element={<ClimbScreen />} />
        {/* アバターを選ぶ画面。`/climb/:level` より具体的なので、こちらが先に選ばれる */}
        <Route path="/climb/avatar" element={<AvatarSelectScreen />} />
        <Route path="/climb/:level" element={<MountainDetailScreen />} />
        <Route path="/activities" element={<ActivitiesScreen />} />
        <Route path="/goals" element={<GoalsScreen />} />
        <Route path="/period" element={<PeriodScreen />} />
        <Route path="/report" element={<ReportScreen />} />
        <Route path="/rewards" element={<RewardsScreen />} />
        <Route path="/settings" element={<SettingsScreen />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </ErrorBoundary>
      <SaveNotices />
    </>
  )
}

/**
 * 保存したあとの知らせ（保存の知らせと、バッジのお祝い）。
 *
 * ── 順番（2026-12-02・ご本人の判断「アプリを直す」） ──
 * 新しくバッジを取った保存では、**お祝いを先に出し、すべて閉じてから**
 * 保存の知らせ（「+10pt」「おかえりボーナス +5pt」）を出す。数え始めるのも閉じてから。
 *
 * 以前は 2 つを同時に出していた。知らせは保存したときから約 3 秒で消えるので、
 * お祝いの文を読んでから閉じると、知らせはもう無かった
 * （審査用デモで実測。お祝いのあいだは後ろで暗く見えるだけ・`docs/VERIFICATION_TRAPS.md` 罠 15）。
 *
 * バッジの付かない保存は、これまでどおり知らせがすぐ出る。
 * 「お祝いを閉じ終えた」の印は画面の記憶（React state）だけで、**保存しない**。
 */
function SaveNotices() {
  /** お祝いを閉じ終えた保存の番号（`feedback.id`） */
  const [celebratedFeedbackId, setCelebratedFeedbackId] = useState<number | null>(null)

  return (
    <>
      <SaveToast celebratedFeedbackId={celebratedFeedbackId} />
      {/* いま獲得したバッジのお祝い（複数あれば 1 つずつ順番に） */}
      <BadgeCelebration onFinished={setCelebratedFeedbackId} />
    </>
  )
}

/**
 * メールリマインドのサーバー（2026-10-19 追加）。
 * ビルドのときに場所が決まっていなければ null で、**アプリはどこにも通信しない**。
 */
const DEFAULT_REMINDER_API: ReminderApi | null = REMINDER_API_ORIGIN
  ? createReminderApi(REMINDER_API_ORIGIN)
  : null

interface AppProps {
  /** テストから差し替える（null でメールリマインドを使わない） */
  reminderApi?: ReminderApi | null
}

export function App({ reminderApi }: AppProps = {}) {
  return (
    <AppDataProvider>
      {/* メールリマインドは、健康の記録の保存とはつながっていない。
          保存が済んだあとの画面の状態を見て「記録した」の目印だけを送る。 */}
      <ReminderProvider api={reminderApi === undefined ? DEFAULT_REMINDER_API : reminderApi}>
        <BrowserRouter>
          <ScrollToTop />
          <FocusOnNavigate />
          <AppShell />
        </BrowserRouter>
      </ReminderProvider>
    </AppDataProvider>
  )
}
