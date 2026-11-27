import { BarChart3, CalendarDays, Gift, Home, Mountain, Settings } from 'lucide-react'
import { NavLink } from 'react-router-dom'

/**
 * メニューの並び。
 *
 * **登山は「レポート」と「ごほうび」の間**（2026-09-10）。
 * それまで登山への入口はホームのカードの中だけにあり、
 * 主要機能なのに見つけにくかった。
 *
 * ⚠️ 項目を増やすときは、**360px 幅で 1 項目あたり何 px になるか**を必ず測る。
 * 6 項目なら 60px。「カレンダー」は 5 文字あるので、
 * 文字を 12px まで下げてようやく収まる（実測してある）。
 */
const ITEMS = [
  { to: '/', label: 'ホーム', Icon: Home },
  { to: '/calendar', label: 'カレンダー', Icon: CalendarDays },
  { to: '/report', label: 'レポート', Icon: BarChart3 },
  { to: '/climb', label: '登山', Icon: Mountain },
  { to: '/rewards', label: 'ごほうび', Icon: Gift },
  { to: '/settings', label: 'せってい', Icon: Settings },
] as const

/**
 * メインメニュー。
 *
 * ── 置き場所を画面の広さで変える（2026-08-18） ──────────
 * スマートフォン … これまでどおり **画面の下**（片手で届く位置）
 * パソコン       … **画面の上**（マウスで狙いやすく、横幅も使える）
 *
 * ⚠️ メニューは **この 1 つだけ**。
 *    パソコン用とスマートフォン用を別々に描いて出し分けると、
 *    読み上げソフトやテストから「同じリンクが 2 つある」状態に見え、
 *    母が迷う原因にもなる。**同じ要素の見た目だけを変える。**
 *
 * 背景は不透明にする。半透明 + backdrop-blur にすると、固定された
 * この要素の背後をスクロールの 1 フレームごとにぼかし直すことになり、
 * 実機でスクロールが目に見えて重くなる。
 * 詳細は docs/PERFORMANCE_AUDIT.md
 * ──────────────────────────────────────────────
 */
export function BottomNav() {
  return (
    <nav
      aria-label="メインメニュー"
      className={[
        // スマートフォン: 画面の下に固定
        'safe-bottom fixed inset-x-0 bottom-0 z-20 border-t border-ink-100 bg-white',
        // パソコン: 画面の上に貼り付く（固定ではなく sticky。
        // 独自のスクロールの箱を作らないので、スクロールに影響しない）
        'md:sticky md:inset-x-auto md:bottom-auto md:top-0 md:border-t-0 md:border-b md:shadow-sm',
      ].join(' ')}
    >
      {/* ⚠️ 横のゆとりは **広い画面になってから** 付けること。
          6 項目を横並びにすると、768px（タブレット）では入りきらない。
          実測: px-5 のままだと「せってい」が 18px はみ出し、横スクロールが出た。 */}
      <ul className="mx-auto flex w-full max-w-lg md:max-w-3xl md:gap-1 md:px-2 lg:gap-2 lg:px-6 xl:max-w-6xl">
        {ITEMS.map(({ to, label, Icon }) => (
          <li key={to} className="flex-1 md:flex-none">
            <NavLink
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                [
                  'flex min-h-16 flex-col items-center justify-center gap-0.5 text-sm font-bold',
                  // パソコンでは横並び（アイコンと文字を左右に）にして、
                  // クリックできる範囲をはっきり広くとる
                  'md:min-h-14 md:flex-row md:gap-1.5 md:rounded-2xl md:px-2.5 md:text-base',
                  'lg:gap-2 lg:px-5',
                  isActive
                    ? 'text-brand-700 md:bg-brand-50'
                    : 'text-ink-500 md:hover:bg-ink-100',
                ].join(' ')
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    size={24}
                    aria-hidden="true"
                    strokeWidth={isActive ? 2.5 : 2}
                  />
                  {/* 6 項目を 360px 幅に収めるため、いちばん狭いときだけ 12px。
                      「カレンダー」5 文字 × 12px = 60px で、1 項目ぶん（60px）に
                      ちょうど収まる。字間を少し詰めて余裕を作る。
                      画面が広がれば、読みやすさを優先して大きくする。 */}
                  <span className="whitespace-nowrap text-xs tracking-tight sm:text-[0.8125rem] sm:tracking-normal md:text-base">
                    {label}
                  </span>
                  {/* 色だけで現在地を示さないよう、下線も併用する */}
                  <span
                    aria-hidden="true"
                    className={`h-1 w-8 rounded-full md:hidden ${
                      isActive ? 'bg-brand-500' : 'bg-transparent'
                    }`}
                  />
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
