/**
 * 「すべての記録を消す」の見張り。
 *
 * ── なぜ念入りにやるか ──────────────────────────
 * このアプリで **取り返しがつかない操作はこれだけ**。
 * 何か月も続けた記録が、一度の押し間違いで消える。
 * クラウドに控えは無いので、消えたら本当に戻らない。
 *
 * ここで守りたいこと:
 *   1. 一度押しただけでは消えない（確認をはさむ）
 *   2. 「やめる」で本当に何も消えない
 *   3. 消す前に **控えを取れる**（取り返しがつかない操作の直前が、
 *      いちばん控えが必要になる場所）
 *   4. 消せなかったときは、そう伝える（黙って成功に見せない）
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME, getDB } from '@/data/db'
import { localRepository } from '@/data/localRepository'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
})

afterEach(() => {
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

/** 記録を 1 つ作って、消える対象がある状態にする */
async function recordSomething(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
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

async function goToSettings(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('link', { name: /せってい/ }))
  await screen.findByRole('heading', { name: '設定' })
}

async function countRecords(): Promise<number> {
  const db = await getDB()
  return (await db.getAll('dayRecords')).length
}

describe('すべて消すと、本当に 1 つも残らない', () => {
  it('どの store にも 1 件も残らない（作業時間と登山もふくむ）', async () => {
    /* ── 実際にあった不具合（2026-09-10 に発見）──────────
       `clearAll()` は消す store を **手で書き並べて** いた。
       あとから足した `workLogs`（v4・作業時間）と
       `climbChallenges`（v5・登山の開始日）が書き足されておらず、
       **「すべての記録を消す」を押しても残っていた**。

       母は「すべての記録が消えます。元にはもどせません。」という
       確認を読んで押している。残るのは、その約束を破ることになる。

       ⚠️ store の名前を書き並べて確かめないこと。
       それでは同じ間違い（書き足し忘れ）を繰り返す。
       **データベースが持っている store を全部** 見る。 */
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordSomething(user)

    // 消える対象を増やす（あとから足した 2 つを必ず含める）
    const profile = await localRepository.getAnyProfile()
    await localRepository.saveWorkMinutes(profile!.id, '2026-08-18', 450)
    await localRepository.startClimbChallenge(profile!.id, '2026-08-01')

    const 中身のあるstore = async () => {
      const db = await getDB()
      const out: Record<string, number> = {}
      for (const name of Array.from(db.objectStoreNames)) {
        const rows = await db.getAll(name)
        if (rows.length > 0) out[name] = rows.length
      }
      return out
    }

    const before = await 中身のあるstore()
    // 前提: あとから足した 2 つに中身がある（無いと、この検査は空振りする）
    expect(before.workLogs, '作業時間が入っていない').toBeGreaterThan(0)
    expect(before.climbChallenges, '登山の開始日が入っていない').toBeGreaterThan(0)

    await goToSettings(user)
    await user.click(screen.getByRole('button', { name: 'すべての記録を消す' }))
    await screen.findByText('すべての記録が消えます。元にはもどせません。よろしいですか？')
    await user.click(screen.getByRole('button', { name: 'すべて消す' }))

    await waitFor(async () => {
      expect(Object.keys(await 中身のあるstore())).toEqual([])
    })
  }, 30000)
})

describe('すべて消す操作', () => {
  it('一度押しただけでは消えない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordSomething(user)
    await goToSettings(user)

    const before = await countRecords()
    expect(before).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: 'すべての記録を消す' }))
    await screen.findByText('すべての記録が消えます。元にはもどせません。よろしいですか？')

    // 確認が出ただけで、まだ何も消えていない
    expect(await countRecords()).toBe(before)
  })

  it('「やめる」を押すと、何も消えない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordSomething(user)
    await goToSettings(user)

    const before = await countRecords()

    await user.click(screen.getByRole('button', { name: 'すべての記録を消す' }))
    await screen.findByText('すべての記録が消えます。元にはもどせません。よろしいですか？')
    await user.click(screen.getByRole('button', { name: 'やめる' }))

    expect(await countRecords()).toBe(before)

    // 確認の文言も消えている（押し間違いで消えない状態に戻る）
    await waitFor(() => {
      expect(
        screen.queryByText('すべての記録が消えます。元にはもどせません。よろしいですか？'),
      ).not.toBeInTheDocument()
    })
  })

  it('消す前に、控えを取る道が用意されている', async () => {
    // 取り返しがつかない操作の直前が、いちばん控えが要る場所
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await goToSettings(user)

    await user.click(screen.getByRole('button', { name: 'すべての記録を消す' }))
    await screen.findByText('すべての記録が消えます。元にはもどせません。よろしいですか？')

    expect(screen.getByText('心配なときは、先に控えを取っておくと安心です。')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '先に記録を書き出す' })).toBeInTheDocument()
  })

  it('控えを取っても、記録は消えない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordSomething(user)
    await goToSettings(user)

    const before = await countRecords()

    await user.click(screen.getByRole('button', { name: 'すべての記録を消す' }))
    await screen.findByText('すべての記録が消えます。元にはもどせません。よろしいですか？')

    // 書き出しはブラウザのダウンロード機能を使うので、そこだけ差し替える
    const created: string[] = []
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: (blob: Blob) => {
        created.push(String(blob.size))
        return 'blob:test'
      },
      revokeObjectURL: () => undefined,
    })

    await user.click(screen.getByRole('button', { name: '先に記録を書き出す' }))

    await waitFor(() => expect(created.length).toBeGreaterThan(0))
    expect(await countRecords()).toBe(before)

    vi.unstubAllGlobals()
  })

  it('確認したうえで押せば、記録は消える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordSomething(user)
    await goToSettings(user)

    expect(await countRecords()).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: 'すべての記録を消す' }))
    await screen.findByText('すべての記録が消えます。元にはもどせません。よろしいですか？')
    await user.click(screen.getByRole('button', { name: 'すべて消す' }))

    // 記録が消え、はじめての画面に戻る
    await waitFor(async () => {
      expect(await countRecords()).toBe(0)
    })
    expect(await screen.findByLabelText('なんとお呼びしますか？')).toBeInTheDocument()
  })

  it('消せなかったときは、そう伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordSomething(user)
    await goToSettings(user)

    const before = await countRecords()
    vi.spyOn(localRepository, 'clearAll').mockRejectedValue(new Error('失敗'))

    await user.click(screen.getByRole('button', { name: 'すべての記録を消す' }))
    await screen.findByText('すべての記録が消えます。元にはもどせません。よろしいですか？')
    await user.click(screen.getByRole('button', { name: 'すべて消す' }))

    expect(
      await screen.findByText('削除できませんでした。もう一度お試しください。'),
    ).toBeInTheDocument()

    // 消えていないことも確かめる（消えたのに失敗と言う、の逆も困る）
    expect(await countRecords()).toBe(before)

    const body = document.body.textContent ?? ''
    for (const word of ['Error', 'undefined', 'IndexedDB']) {
      expect(body, `「${word}」が画面に出ている`).not.toContain(word)
    }
  })
})
