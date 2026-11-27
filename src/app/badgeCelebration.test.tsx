/**
 * バッジ獲得の演出と、あとから見直す（リプレイ）のテスト。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P0  演出を見ただけで、母のデータが 1 バイトも変わらない
 * P0  獲得済みバッジを見直しても「再獲得」にならない
 * P1  「いま獲得した」ときだけお祝いを出す
 * P1  開き直しただけでは出さない
 * P1  複数まとめて獲得したら 1 つずつ順番に出す
 * P2  銅・銀・金が色以外でも見分けられる
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME, getDB } from '@/data/db'
import { localRepository } from '@/data/localRepository'
import type { BadgeId } from '@/domain/types'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function completeOnboarding(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText('健康チャレンジ')
  await user.type(screen.getByLabelText('なんとお呼びしますか？'), 'テスト太郎')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('はじめは、この4つから')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('目標にする日はありますか？')
  await user.click(screen.getByRole('button', { name: '今日から始める' }))
  await screen.findByText(/テスト太郎さん/)
}

/** 守るべき store をまるごと取り出す */
async function snapshotStores(): Promise<Record<string, unknown[]>> {
  const db = await getDB()
  const stores = [
    'profiles',
    'dayRecords',
    'pointTransactions',
    'periodRecords',
    'goalEvents',
    'rewards',
    'userBadges',
    'notificationSettings',
    'appSettings',
    'activitySettings',
  ] as const

  const snapshot: Record<string, unknown[]> = {}
  for (const store of stores) {
    const rows = (await db.getAll(store)) as unknown[]
    snapshot[store] = rows
      .map((row) => JSON.parse(JSON.stringify(row)) as unknown)
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  }
  return snapshot
}

/* ==========================================================================
   獲得の瞬間だけお祝いする
   ========================================================================== */

describe('バッジ獲得の演出', () => {
  it('記録して新しくバッジを獲得すると、お祝いが出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('バッジ獲得！')).toBeInTheDocument()
    expect(within(dialog).getByText('はじめの一歩')).toBeInTheDocument()
  })

  it('お祝いはレア度を色以外でも示す', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    const dialog = await screen.findByRole('dialog')

    // 「銅 BRONZE」のように、日本語と英字の両方を出す
    expect(within(dialog).getByText(/銅 BRONZE/)).toBeInTheDocument()
  })

  it('「やった！」で閉じられる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    const dialog = await screen.findByRole('dialog')
    const firstName = within(dialog).getByRole('heading', { level: 2 }).textContent

    await user.click(screen.getByRole('button', { name: 'やった！' }))

    // まとめて獲得したときは次のバッジが出るので、
    // 「いま見ていたバッジが消えたこと」で閉じられたと判断する
    await waitFor(() => {
      const next = screen.queryByRole('dialog')
      if (!next) return
      expect(within(next).getByRole('heading', { level: 2 }).textContent).not.toBe(
        firstName,
      )
    })
  })

  it('Esc でも閉じられる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    const dialog = await screen.findByRole('dialog')
    const firstName = within(dialog).getByRole('heading', { level: 2 }).textContent

    await user.keyboard('{Escape}')

    await waitFor(() => {
      const next = screen.queryByRole('dialog')
      if (!next) return
      expect(within(next).getByRole('heading', { level: 2 }).textContent).not.toBe(
        firstName,
      )
    })
  })

  it('Esc を続けて押すと、最後には全部閉じる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByRole('dialog')

    for (let i = 0; i < 8; i += 1) {
      if (!screen.queryByRole('dialog')) break
      await user.keyboard('{Escape}')
    }

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })

  it('複数まとめて獲得したら、1 つずつ順番に出す', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 1 回の保存で「はじめの一歩」と「はじめての達成」が同時に付く
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))

    const first = await screen.findByRole('dialog')
    // 何個中の何個目かが分かる
    expect(within(first).getByText(/1 \/ \d+ 個目/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'やった！' }))

    // 閉じると次のバッジが出る
    const second = await screen.findByRole('dialog')
    expect(within(second).getByText(/2 \/ \d+ 個目/)).toBeInTheDocument()
  })

  it('同じバッジを二重に出さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByRole('dialog')

    const seen: string[] = []
    // 出てくるバッジ名を順に集める
    for (let i = 0; i < 6; i += 1) {
      const dialog = screen.queryByRole('dialog')
      if (!dialog) break
      const heading = within(dialog).getByRole('heading', { level: 2 })
      seen.push(heading.textContent ?? '')
      await user.click(screen.getByRole('button', { name: 'やった！' }))
      await waitFor(() => {
        const next = screen.queryByRole('dialog')
        if (next) {
          expect(within(next).getByRole('heading', { level: 2 }).textContent).not.toBe(
            seen[seen.length - 1],
          )
        }
      })
    }

    expect(seen.length).toBeGreaterThan(0)
    expect(new Set(seen).size).toBe(seen.length)
  })
})

/* ==========================================================================
   過去のバッジではお祝いしない
   ========================================================================== */

describe('過去に獲得したバッジではお祝いしない', () => {
  it('アプリを開いただけでは出ない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('記録したあと開き直しても、もう一度は出ない', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByRole('dialog')
    await user.click(screen.getByRole('button', { name: 'やった！' }))
    first.unmount()

    // 開き直す（＝ページ再読み込みと同じ状態）
    render(<App />)
    await screen.findByText('今日のミッション')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('すでに持っているバッジは、同じ日にもう一度記録しても出ない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByRole('dialog')
    // 出ているぶんをすべて閉じる
    for (let i = 0; i < 6; i += 1) {
      const close = screen.queryByRole('button', { name: 'やった！' })
      if (!close) break
      await user.click(close)
    }
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    // もう一度おなじ運動を押す（新しいバッジは増えない）
    await user.click(screen.getByRole('button', { name: 'ウォーキング 45分' }))
    await waitFor(() => {
      expect(screen.getByText('✓ ウォーキング達成！')).toBeInTheDocument()
    })

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('カレンダーやレポートを見ても出ない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByRole('dialog')
    for (let i = 0; i < 6; i += 1) {
      const close = screen.queryByRole('button', { name: 'やった！' })
      if (!close) break
      await user.click(close)
    }

    await user.click(screen.getByRole('link', { name: /カレンダー/ }))
    await screen.findByText('印の見かた')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: /レポート/ }))
    await screen.findByText('今月できたこと')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('控えの読み込みでは出ない（持っていないバッジが入っていても）', async () => {
    // Android から PC へ引っ越すときに通る道。
    // 控えの中には、いま画面に出ていないバッジが入っていることがある。
    // それを「いま取った」ことにして祝ってはいけない。
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const before = await snapshotStores()
    expect(before.userBadges).toHaveLength(0)

    const userId = (before.profiles as { id: string }[])[0]!.id
    const backup = await localRepository.exportAll(userId)

    // 控えに「まだ持っていないバッジ」を混ぜる
    const restored = {
      ...backup,
      userBadges: [
        {
          id: 'b1',
          userId,
          badgeId: 'firstStep',
          earnedAt: '2026-08-01T00:00:00.000Z',
          earnedDate: '2026-08-01',
        },
        {
          id: 'b2',
          userId,
          badgeId: 'sevenDays',
          earnedAt: '2026-08-02T00:00:00.000Z',
          earnedDate: '2026-08-02',
        },
        {
          id: 'b3',
          userId,
          badgeId: 'thirtyDays',
          earnedAt: '2026-08-03T00:00:00.000Z',
          earnedDate: '2026-08-03',
        },
        // 廃止した id は取り込まない（古い控えを入れても壊れないこと）
        {
          id: 'b4',
          userId,
          badgeId: 'familyChallenge',
          earnedAt: '2026-08-04T00:00:00.000Z',
          earnedDate: '2026-08-04',
        },
      ],
    }

    // 母が実際に通る道で読み込む（設定 → ファイルを選ぶ）。
    // この道は読み込んだあとに画面を再読み込みするので、
    // もし獲得判定が走る作りだと、ここでお祝いが出てしまう。
    await user.click(screen.getByRole('link', { name: /せってい/ }))
    const input = await screen.findByLabelText('書き出した記録のファイルを選ぶ')
    const file = new File([JSON.stringify(restored)], 'backup.json', {
      type: 'application/json',
    })
    await user.upload(input, file)

    const notice = await screen.findByRole('status')
    expect(notice.textContent).toBe('控えから記録をもどしました')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    // 読み込んだバッジは「獲得ずみ」として並んでいる（取り込み自体は効いている）
    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    const earned = await screen.findAllByText(/獲得ずみ/)
    expect(earned).toHaveLength(3)

    // 一覧を開いてもお祝いは出ない
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    // 廃止した id は取り込まれていない
    const badges = await snapshotStores()
    const ids = (badges.userBadges as { badgeId: string }[]).map((b) => b.badgeId)
    expect(ids).not.toContain('familyChallenge')
    expect(ids.sort()).toEqual(['firstStep', 'sevenDays', 'thirtyDays'])
  })
})

/* ==========================================================================
   あとから見直す（リプレイ）
   ========================================================================== */

describe('獲得済みバッジをもう一度見る', () => {
  /** 記録して、お祝いをすべて閉じた状態にする */
  async function earnBadgesAndDismiss(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByRole('dialog')
    for (let i = 0; i < 8; i += 1) {
      const close = screen.queryByRole('button', { name: 'やった！' })
      if (!close) break
      await user.click(close)
    }
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  }

  it('一覧から押すと、もう一度見られる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await earnBadgesAndDismiss(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('あつめたバッジ')

    await user.click(screen.getByRole('button', { name: 'はじめの一歩を大きく見る' }))

    const dialog = await screen.findByRole('dialog')
    // 「獲得！」ではなく、見直しだと分かる言葉にする
    expect(within(dialog).getByText('あつめたバッジ')).toBeInTheDocument()
    expect(within(dialog).queryByText('バッジ獲得！')).not.toBeInTheDocument()
    expect(within(dialog).getByRole('heading', { level: 2 })).toHaveTextContent(
      'はじめの一歩',
    )
  })

  it('獲得した日も出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await earnBadgesAndDismiss(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('あつめたバッジ')
    await user.click(screen.getByRole('button', { name: 'はじめの一歩を大きく見る' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/獲得した日:/)).toBeInTheDocument()
  })

  it('レア度の見せ方は獲得時と同じ', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await earnBadgesAndDismiss(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('あつめたバッジ')
    await user.click(screen.getByRole('button', { name: 'はじめの一歩を大きく見る' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/銅 BRONZE/)).toBeInTheDocument()
  })

  it('キーボード（Enter）でも開ける', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await earnBadgesAndDismiss(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('あつめたバッジ')

    const button = screen.getByRole('button', { name: 'はじめの一歩を大きく見る' })
    button.focus()
    await user.keyboard('{Enter}')

    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('キーボード（Space）でも開ける', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await earnBadgesAndDismiss(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('あつめたバッジ')

    const button = screen.getByRole('button', { name: 'はじめの一歩を大きく見る' })
    button.focus()
    await user.keyboard(' ')

    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('Esc で閉じられる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await earnBadgesAndDismiss(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('あつめたバッジ')
    await user.click(screen.getByRole('button', { name: 'はじめの一歩を大きく見る' }))
    await screen.findByRole('dialog')

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })

  it('Tab を押しても、演出の外へ focus が出ていかない', async () => {
    // 外へ出ると、背後の見えないボタンに focus が移り、
    // Enter を押したときに何が起きるか分からなくなる。
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await earnBadgesAndDismiss(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    const card = (await screen.findAllByRole('button', { name: /を大きく見る$/ }))[0]!
    await user.click(card)

    const dialog = await screen.findByRole('dialog')
    const close = within(dialog).getByRole('button', { name: 'とじる' })
    expect(close).toHaveFocus()

    // 何度押しても中に留まる
    for (let i = 0; i < 5; i += 1) {
      await user.tab()
      expect(dialog).toContainElement(document.activeElement as HTMLElement)
    }

    // 逆向きも同じ
    for (let i = 0; i < 5; i += 1) {
      await user.tab({ shift: true })
      expect(dialog).toContainElement(document.activeElement as HTMLElement)
    }
  })

  it('背景は読み上げにも Tab にも出てこない（案内が二重にならない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await earnBadgesAndDismiss(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    const card = (await screen.findAllByRole('button', { name: /を大きく見る$/ }))[0]!
    await user.click(card)

    const dialog = await screen.findByRole('dialog')

    // 読み上げに見えるボタンは「とじる」1 つだけ
    expect(within(dialog).getAllByRole('button', { name: 'とじる' })).toHaveLength(1)

    // 背景は押せば閉じるが、focus は当たらない
    const backdrop = dialog.querySelector('button[aria-hidden="true"]')
    expect(backdrop).not.toBeNull()
    expect(backdrop).toHaveAttribute('tabindex', '-1')
  })

  it('背景を押しても閉じられる（外したつもりでも戻れる）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await earnBadgesAndDismiss(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    const card = (await screen.findAllByRole('button', { name: /を大きく見る$/ }))[0]!
    await user.click(card)

    const dialog = await screen.findByRole('dialog')
    const backdrop = dialog.querySelector('button[aria-hidden="true"]')!
    await user.click(backdrop)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('閉じたあと、focus は押したバッジへ戻る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await earnBadgesAndDismiss(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    const card = (await screen.findAllByRole('button', { name: /を大きく見る$/ }))[0]!
    await user.click(card)

    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'とじる' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(card).toHaveFocus()
  })

  it('未獲得のバッジは押せない（獲得演出を出さない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('あつめたバッジ')

    // まだ何も獲得していないので「大きく見る」ボタンは 1 つも無い
    expect(screen.queryAllByRole('button', { name: /を大きく見る$/ })).toHaveLength(0)
    // 条件は読める
    expect(screen.getByText('はじめて記録をつけると もらえます')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

/* ==========================================================================
   段階ごとの見せ方（銅・銀・金それぞれ）
   ========================================================================== */

/**
 * 銅は最初の記録で取れるが、銀（14日）と金（30日）は
 * 実際に積み重ねないと取れない。
 * ここは **見せ方** の確認なので、獲得済みの印だけを直接置いて確かめる。
 * （記録そのものは作らない。ポイントの計算には触れない。）
 */
async function markBadgeEarned(badgeId: BadgeId, earnedDate: string) {
  const db = await getDB()
  const profile = await localRepository.getAnyProfile()
  await db.put('userBadges', {
    id: `test-${badgeId}`,
    userId: profile!.id,
    badgeId,
    earnedAt: `${earnedDate}T09:00:00.000Z`,
    earnedDate,
  })
}

/**
 * はじめての設定を済ませ、獲得済みの印を置いてから **開き直す**。
 *
 * 画面を移動しても IndexedDB は読み直さない（React の state を使う）ため、
 * 印を置いただけでは一覧に出てこない。開き直して読ませる。
 * ついでに「開き直してもお祝いは出ない」ことの確認にもなる。
 */
async function setupWithEarnedBadges(
  user: ReturnType<typeof userEvent.setup>,
  badges: [BadgeId, string][],
) {
  const first = render(<App />)
  await completeOnboarding(user)
  for (const [badgeId, earnedDate] of badges) {
    await markBadgeEarned(badgeId, earnedDate)
  }
  first.unmount()

  render(<App />)
  await screen.findByText(/テスト太郎さん/)
  // 開き直しただけなので、お祝いは出ない
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
}

describe('もう一度見るときも、段階の違いが保たれる', () => {
  const CASES: [string, BadgeId, string, string][] = [
    ['金', 'thirtyDays', '30日達成', '金 GOLD'],
    ['銀', 'fourteenDays', '14日達成', '銀 SILVER'],
    ['銅', 'firstStep', 'はじめの一歩', '銅 BRONZE'],
  ]

  for (const [tierLabel, badgeId, badgeName, expectedLabel] of CASES) {
    it(`${tierLabel}のバッジを押すと、${tierLabel}の見せ方で出る`, async () => {
      const user = userEvent.setup()
      await setupWithEarnedBadges(user, [[badgeId, '2026-08-19']])

      await user.click(screen.getByRole('link', { name: /ごほうび/ }))
      await screen.findByText('あつめたバッジ')

      const card = await screen.findByRole('button', {
        name: `${badgeName}を大きく見る`,
      })
      await user.click(card)

      const dialog = await screen.findByRole('dialog')
      // 文字でも段階が読める（色だけに頼らない）
      expect(within(dialog).getByText(new RegExp(expectedLabel))).toBeInTheDocument()
      // 見直しであって「獲得！」ではない
      expect(within(dialog).queryByText('バッジ獲得！')).not.toBeInTheDocument()
      expect(within(dialog).getByText('あつめたバッジ')).toBeInTheDocument()
    })
  }

  it('金だけが、いちばん特別な印を持つ', async () => {
    const user = userEvent.setup()
    await setupWithEarnedBadges(user, [
      ['thirtyDays', '2026-08-19'],
      ['fourteenDays', '2026-08-19'],
    ])

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('あつめたバッジ')

    await user.click(screen.getByRole('button', { name: '30日達成を大きく見る' }))
    const goldDialog = await screen.findByRole('dialog')
    expect(within(goldDialog).getByText('✨')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: '14日達成を大きく見る' }))
    const silverDialog = await screen.findByRole('dialog')
    expect(within(silverDialog).queryByText('✨')).not.toBeInTheDocument()
  })
})

/* ==========================================================================
   【最重要】見るだけではデータが変わらない
   ========================================================================== */

describe('演出を見てもデータは変わらない', () => {
  async function setup(user: ReturnType<typeof userEvent.setup>) {
    await completeOnboarding(user)
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByRole('dialog')
    for (let i = 0; i < 8; i += 1) {
      const close = screen.queryByRole('button', { name: 'やった！' })
      if (!close) break
      await user.click(close)
    }
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('あつめたバッジ')
  }

  it('10 回開いて閉じても、守るべき store が完全に一致する', async () => {
    const user = userEvent.setup()
    render(<App />)
    await setup(user)

    const before = await snapshotStores()

    for (let i = 0; i < 10; i += 1) {
      await user.click(screen.getByRole('button', { name: 'はじめの一歩を大きく見る' }))
      await screen.findByRole('dialog')
      await user.keyboard('{Escape}')
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      })
    }

    const after = await snapshotStores()
    for (const store of Object.keys(before)) {
      expect(after[store], `${store} が変化しています`).toEqual(before[store])
    }
  })

  it('見ているあいだ、書き込み用の接続を一度も開かない', async () => {
    /* store の中身を比べるだけでは
       「同じ内容を書き直した」場合に気づけない。
       ここは **書き込みそのものが起きていないこと** を直接確かめる。

       IndexedDB は書き込むとき必ず readwrite の取引を開くので、
       その回数を数えれば、書いたかどうかが分かる。 */
    const user = userEvent.setup()
    render(<App />)
    await setup(user)

    const opened: string[] = []
    const original = IDBDatabase.prototype.transaction
    const spy = vi
      .spyOn(IDBDatabase.prototype, 'transaction')
      .mockImplementation(function (this: IDBDatabase, stores, mode, options) {
        opened.push(mode ?? 'readonly')
        return original.call(this, stores, mode, options)
      })

    try {
      for (let i = 0; i < 5; i += 1) {
        await user.click(screen.getByRole('button', { name: 'はじめの一歩を大きく見る' }))
        await screen.findByRole('dialog')
        await user.keyboard('{Escape}')
        await waitFor(() => {
          expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        })
      }
      const writes = opened.filter((mode) => mode === 'readwrite')
      expect(writes, `書き込みが ${writes.length} 回起きています`).toHaveLength(0)

      /* ここまでが本題。
         ただし「数え損ねていただけ」でも同じ結果になってしまう。
         計測器が生きていることを、**わざと書き込んで**確かめる。
         これが無いと、この検査は常に緑になる（空振りするテスト）。 */
      opened.length = 0
      await user.click(screen.getByRole('link', { name: /ホーム/ }))
      await user.click(screen.getByRole('button', { name: 'トランポリン 30分' }))
      await waitFor(() => {
        expect(opened.filter((mode) => mode === 'readwrite').length).toBeGreaterThan(0)
      })
    } finally {
      spy.mockRestore()
    }
  })

  it('見てもポイントが増えない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await setup(user)

    const readPoints = () =>
      screen.getByText('ためたポイント').parentElement?.textContent ?? ''
    const before = readPoints()

    for (let i = 0; i < 3; i += 1) {
      await user.click(screen.getByRole('button', { name: 'はじめの一歩を大きく見る' }))
      await screen.findByRole('dialog')
      await user.keyboard('{Escape}')
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      })
    }

    expect(readPoints()).toBe(before)
  })

  it('見ても獲得日とバッジの数が変わらない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await setup(user)

    const db = await getDB()
    const before = await db.getAll('userBadges')

    for (let i = 0; i < 5; i += 1) {
      await user.click(screen.getByRole('button', { name: 'はじめの一歩を大きく見る' }))
      await screen.findByRole('dialog')
      await user.keyboard('{Escape}')
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      })
    }

    const after = await getDB().then((d) => d.getAll('userBadges'))
    expect(after).toHaveLength(before.length)
    for (const badge of before) {
      const kept = after.find((item) => item.badgeId === badge.badgeId)
      expect(kept?.earnedAt).toBe(badge.earnedAt)
      expect(kept?.earnedDate).toBe(badge.earnedDate)
      expect(kept?.id).toBe(badge.id)
    }
  })
})
