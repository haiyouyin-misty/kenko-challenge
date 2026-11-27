/**
 * 登山のアバターと、チェックポイントを、画面から使ったときのテスト（2026-09-14）。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P0 アバターを選んでも・変えても、既存のデータ（記録・ポイント・バッジ・
 *    ごほうび・登山の開始日）が 1 件も変わらない
 * P0 選んだアバターは、開き直しても残る
 * P1 マウスでも、キーボード（Enter / Space）でも選べる。選んだことが伝わる
 * P1 選んだアバターが、山の絵に反映される
 * P1 次のチェックポイントまでの残りが出る。今日着いたらお知らせが出る
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME, getDB } from '@/data/db'
import { localRepository } from '@/data/localRepository'
import type { DayRecordInput } from '@/domain/types'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
})

afterEach(async () => {
  await closeDB()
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

function go(path: string) {
  window.history.pushState({}, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

async function openAvatarScreen() {
  go('/climb/avatar')
  await screen.findByRole('heading', { level: 1, name: 'いっしょに登るアバター' })
}

/** ウォーキング30分を記録する（10pt = 10m） */
async function recordWalking(user: ReturnType<typeof userEvent.setup>) {
  go('/')
  const button = await screen.findByRole('button', { name: 'ウォーキング 30分' })
  await user.click(button)
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })
  for (let i = 0; i < 8; i += 1) {
    const close = screen.queryByRole('button', { name: 'やった！' })
    if (!close) break
    await user.click(close)
  }
}

/** アバター以外の全 store の中身（store 名は書き並べない。足し忘れを防ぐ） */
async function snapshotExceptAvatar(): Promise<Record<string, unknown[]>> {
  const db = await getDB()
  const out: Record<string, unknown[]> = {}
  for (const name of Array.from(db.objectStoreNames)) {
    if (name === 'climbAvatars') continue
    const rows = (await db.getAll(name as never)) as unknown[]
    out[name] = rows
      .map((row) => JSON.parse(JSON.stringify(row)) as unknown)
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  }
  return out
}

describe('アバターを選ぶ', () => {
  it('入口がある（始める前も、始めたあとも）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    go('/climb')
    await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' })
    expect(screen.getByRole('link', { name: 'アバターをえらぶ' })).toHaveAttribute(
      'href',
      '/climb/avatar',
    )

    await user.click(screen.getByRole('button', { name: /登山を始める/ }))
    expect(await screen.findByRole('link', { name: 'アバターを変える' })).toHaveAttribute(
      'href',
      '/climb/avatar',
    )
  })

  it('押すと選ばれ、選んだことが文字と aria-pressed で伝わる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openAvatarScreen()

    const buttons = screen.getAllByRole('button', { pressed: false })
    expect(buttons.length, '選べるアバターが 3 人以上いない').toBeGreaterThanOrEqual(3)
    // 最初は既定のアバター 1 人だけが選ばれている
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1)

    const outdoor = screen.getByRole('button', { name: 'アウトドア（男性）' })
    await user.click(outdoor)

    await waitFor(() => expect(outdoor).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1)
    // 読み上げの名前は型の名前だけ。「えらんでいます」は aria-pressed で伝わるので名前に混ぜない
    // 男性版と女性版で名前（型）が同じなので、読み上げでは男性・女性まで言う
    expect(outdoor).toHaveAccessibleName('アウトドア（男性）')
    expect(outdoor).toHaveAccessibleDescription('大きなリュックとストックで、本格的に')
    // 読み上げソフトにも伝わる場所（role="status"）に出す。保存の通知と並んでもよい
    const notices = screen.getAllByRole('status').map((el) => el.textContent ?? '')
    expect(notices.some((text) => text.includes('「アウトドア（男性）」にしました'))).toBe(true)
  })

  it('キーボードだけで選べる（Enter でも Space でも）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openAvatarScreen()

    const active = screen.getByRole('button', { name: 'アクティブ（男性）' })
    active.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(active).toHaveAttribute('aria-pressed', 'true'))

    const casual = screen.getByRole('button', { name: 'カジュアル（男性）' })
    casual.focus()
    await user.keyboard(' ')
    await waitFor(() => expect(casual).toHaveAttribute('aria-pressed', 'true'))
    expect(active).toHaveAttribute('aria-pressed', 'false')
  })

  it('選んだアバターは、アプリを開き直しても残る', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    await openAvatarScreen()
    await user.click(screen.getByRole('button', { name: 'カジュアル（男性）' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'カジュアル（男性）' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    )
    first.unmount()
    await closeDB()

    window.history.pushState({}, '', '/climb/avatar')
    render(<App />)
    const casual = await screen.findByRole('button', { name: 'カジュアル（男性）' }, { timeout: 10000 })
    expect(casual).toHaveAttribute('aria-pressed', 'true')
  })

  it('選んだアバターが、山の絵に反映される', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    go('/climb')
    await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' })
    await user.click(screen.getByRole('button', { name: /登山を始める/ }))
    await screen.findByRole('link', { name: 'アバターを変える' })

    await openAvatarScreen()
    await user.click(screen.getByRole('button', { name: 'アウトドア（男性）' }))
    await screen.findByText('「アウトドア（男性）」にしました')

    go('/climb/1')
    await screen.findByRole('heading', { level: 1, name: /LEVEL 1/ })
    const svg = document.querySelector('svg[role="img"]')
    expect(svg?.getAttribute('aria-label'), '絵の説明にアバターが無い').toContain('アウトドア')
    expect(document.querySelector('.climb-avatar'), 'アバターが描かれていない').not.toBeNull()
  })
})

describe('女性のアバター（2026-09-14 追加）', () => {
  const FEMALE = ['ナチュラル（女性）', 'アクティブ（女性）', 'カジュアル（女性）', 'アウトドア（女性）']
  const MALE = ['ナチュラル（男性）', 'アクティブ（男性）', 'カジュアル（男性）', 'アウトドア（男性）']

  async function startClimb(user: ReturnType<typeof userEvent.setup>) {
    go('/climb')
    await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' })
    await user.click(screen.getByRole('button', { name: /登山を始める/ }))
    await screen.findByRole('link', { name: 'アバターを変える' })
  }

  it('「男性」「女性」の見出しで 4 人ずつ並び、合わせて 8 人から選べる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openAvatarScreen()

    const male = screen.getByRole('region', { name: '男性' })
    const female = screen.getByRole('region', { name: '女性' })
    expect(within(male).getAllByRole('button')).toHaveLength(4)
    expect(within(female).getAllByRole('button')).toHaveLength(4)
    for (const name of MALE) expect(within(male).getByRole('button', { name })).toBeInTheDocument()
    for (const name of FEMALE) expect(within(female).getByRole('button', { name })).toBeInTheDocument()
    // 既定はこれまでどおり男性のナチュラル
    expect(within(male).getByRole('button', { name: 'ナチュラル（男性）' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('女性の 4 人を順に選べ、選んだことが伝わり、山の絵と文字にも反映される', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startClimb(user)
    await openAvatarScreen()

    for (const name of FEMALE) {
      const button = screen.getByRole('button', { name })
      await user.click(button)
      await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
      expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1)
      expect(await screen.findByText(`「${name}」にしました`)).toBeInTheDocument()
    }

    go('/climb/1')
    await screen.findByRole('heading', { level: 1, name: /LEVEL 1/ })
    const svg = document.querySelector('svg[role="img"]')
    expect(svg?.getAttribute('aria-label')).toContain('「アウトドア（女性）」')
    expect(document.querySelector('.climb-avatar .avatar-figure')).not.toBeNull()
    expect(screen.getByText('いっしょに登るアバター：アウトドア（女性）')).toBeInTheDocument()
  })

  it('女性のアバターも、キーボードだけで選べる（Enter でも Space でも）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openAvatarScreen()

    const natural = screen.getByRole('button', { name: 'ナチュラル（女性）' })
    natural.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(natural).toHaveAttribute('aria-pressed', 'true'))

    const active = screen.getByRole('button', { name: 'アクティブ（女性）' })
    active.focus()
    await user.keyboard(' ')
    await waitFor(() => expect(active).toHaveAttribute('aria-pressed', 'true'))
    expect(natural).toHaveAttribute('aria-pressed', 'false')
    expect(active).toHaveAccessibleDescription('サンバイザーとスポーツウェアで、軽やかに')
  })

  it('選んだ女性のアバターは、アプリを開き直しても残る', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    await openAvatarScreen()
    await user.click(screen.getByRole('button', { name: 'カジュアル（女性）' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'カジュアル（女性）' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    )
    first.unmount()
    await closeDB()

    window.history.pushState({}, '', '/climb/avatar')
    render(<App />)
    const casual = await screen.findByRole(
      'button',
      { name: 'カジュアル（女性）' },
      { timeout: 10000 },
    )
    await waitFor(() => expect(casual).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.getByRole('button', { name: 'カジュアル（男性）' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })
})

describe('【最重要】アバターを変えても、既存のデータは 1 件も変わらない', () => {
  it('記録・ポイント・バッジ・ごほうび・登山の開始日・登った高さがそのまま', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    go('/climb')
    await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' })
    await user.click(screen.getByRole('button', { name: /登山を始める/ }))
    await screen.findByRole('link', { name: 'アバターを変える' })
    await recordWalking(user)

    go('/climb/1')
    await screen.findByText('山頂まで あと921m')

    const before = await snapshotExceptAvatar()
    // 前提: 比べる中身がある（空同士を比べない）
    expect(before.dayRecords!.length).toBeGreaterThan(0)
    expect(before.pointTransactions!.length).toBeGreaterThan(0)
    expect(before.climbChallenges!.length).toBe(1)

    await openAvatarScreen()
    // 8 人すべてを 1 回ずつ選び、最後に既定（ナチュラル・男性）へ戻す
    for (const name of [
      'アウトドア（男性）',
      'アクティブ（男性）',
      'カジュアル（男性）',
      'ナチュラル（女性）',
      'アクティブ（女性）',
      'カジュアル（女性）',
      'アウトドア（女性）',
      'ナチュラル（男性）',
    ]) {
      const button = screen.getByRole('button', { name })
      await user.click(button)
      await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    }

    expect(await snapshotExceptAvatar(), 'アバターを変えたら、ほかのデータが変わった').toEqual(
      before,
    )

    go('/climb/1')
    expect(await screen.findByText('山頂まで あと921m'), '登った高さが変わった').toBeInTheDocument()
  }, 30000)
})

describe('チェックポイント', () => {
  it('次のチェックポイントまでの残りと、道の区切りの一覧が出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    go('/climb')
    await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' })
    await user.click(screen.getByRole('button', { name: /登山を始める/ }))
    await screen.findByRole('link', { name: 'アバターを変える' })
    await recordWalking(user)

    // 母がふだん開くホームにも、次の区切りまでの残りが出る
    expect(await screen.findByText('チェックポイント1（150m）まで あと140m')).toBeInTheDocument()

    go('/climb/1')
    await screen.findByRole('heading', { level: 1, name: /LEVEL 1/ })
    expect(screen.getByText('チェックポイント1（150m）まで あと140m')).toBeInTheDocument()

    const list = screen.getByRole('list', { name: '六甲山のチェックポイント' })
    // 5 か所 + 山頂
    expect(list.querySelectorAll('li')).toHaveLength(6)
    expect(list.textContent).toContain('山頂：931m')
    // 100m ごとの目印のほうが近いので、両方出る（同じ場所を 2 回言っていない）
    expect(screen.getByText('つぎの 100m 地点まで あと90m')).toBeInTheDocument()
  })

  it('今日の登りでチェックポイントに着いたら、お知らせが出る（保存しない）', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()

    // きのうまでに 140m（ウォーキングだけの日を 14 日）
    const start = new Date('2026-08-05T00:00:00.000Z')
    for (let i = 0; i < 14; i += 1) {
      const date = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10)
      await localRepository.saveDayRecord(profile!.id, {
        date,
        activityMinutes: { walking: 30, trampoline: 0, dumbbell: 0 },
        walkingMinutes: 30,
        trampolineMinutes: 0,
        dumbbellMinutes: 0,
        ateSweets: true,
        condition: null,
        hasPain: false,
        painNote: '',
        memo: '',
        weight: null,
        isLightMode: false,
      } as DayRecordInput)
    }
    await localRepository.startClimbChallenge(profile!.id, '2026-08-05')
    const points = await localRepository.listPointTransactions(profile!.id)
    expect(points.reduce((sum, p) => sum + p.points, 0), '前提の高さがずれている').toBe(140)
    first.unmount()

    window.history.pushState({}, '', '/')
    render(<App />)
    await screen.findByText(/テスト太郎さん/, {}, { timeout: 15000 })
    await recordWalking(user)

    // ホームでも伝わる（登山の画面を開かない日でも気づける）
    expect(await screen.findByText(/チェックポイント1（150m）に着きました/)).toBeInTheDocument()
    expect(screen.getByText('チェックポイント2（300m）まで あと150m')).toBeInTheDocument()

    go('/climb/1')
    await screen.findByRole('heading', { level: 1, name: /LEVEL 1/ })
    expect(screen.getByText('チェックポイント到着！')).toBeInTheDocument()
    expect(screen.getByText(/チェックポイント1（150m）に着きました/)).toBeInTheDocument()
    expect(screen.getByText('チェックポイント2（300m）まで あと150m')).toBeInTheDocument()
  }, 30000)
})
