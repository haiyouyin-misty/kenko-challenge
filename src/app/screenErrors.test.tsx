/**
 * 各画面の「できませんでした」を伝えられているかの見張り。
 *
 * ── なぜ必要か ──────────────────────────────────
 * 調べたところ、5 つの画面で `try { … } finally { … }` になっていて
 * **`catch` が無かった**。保存に失敗しても本人には何も伝わらない。
 *
 * とくに次の 2 つは害が大きい。
 *
 *   1. はじめてのセットアップ
 *      「今日から始める」を押して失敗すると、何も起きない。
 *      母は最初の画面から一歩も進めず、壊れていると思ってしまう。
 *
 *   2. 消した運動を「もどす」
 *      結果を待たずに「もどしました」と表示していた。
 *      失敗しても **成功したことになっていた**。
 *
 * ここでは、失敗したときに
 *   - やさしい言葉で伝わること
 *   - 技術的な言葉が出ないこと（CLAUDE.md §10）
 *   - できていないのに「できました」と言わないこと
 * を担保する。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME } from '@/data/db'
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

/** 画面に技術的な言葉が出ていないこと */
function expectNoTechnicalWords() {
  const body = document.body.textContent ?? ''
  for (const word of ['Error', 'QuotaExceeded', 'undefined', 'null', 'IndexedDB']) {
    expect(body, `「${word}」が画面に出ている`).not.toContain(word)
  }
}

/* ==========================================================================
   はじめてのセットアップ
   ========================================================================== */

describe('はじめてのセットアップに失敗したとき', () => {
  async function reachLastStep(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByText('健康チャレンジ')
    await user.type(screen.getByLabelText('なんとお呼びしますか？'), 'テスト太郎')
    await user.click(screen.getByRole('button', { name: 'つぎへ' }))
    await screen.findByText('はじめは、この4つから')
    await user.click(screen.getByRole('button', { name: 'つぎへ' }))
    await screen.findByText('目標にする日はありますか？')
  }

  it('黙って止まらず、もう一度試すよう伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await reachLastStep(user)

    vi.spyOn(localRepository, 'setupNewUser').mockRejectedValue(new Error('QuotaExceeded'))
    await user.click(screen.getByRole('button', { name: '今日から始める' }))

    expect(
      await screen.findByText('保存できませんでした。もう一度お試しください。'),
    ).toBeInTheDocument()
    expectNoTechnicalWords()
  })

  it('入力した名前は消えない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await reachLastStep(user)

    vi.spyOn(localRepository, 'setupNewUser').mockRejectedValue(new Error('失敗'))
    await user.click(screen.getByRole('button', { name: '今日から始める' }))
    await screen.findByText('保存できませんでした。もう一度お試しください。')

    // 戻れば、入力した名前がそのまま残っている
    await user.click(screen.getByRole('button', { name: 'もどる' }))
    await user.click(screen.getByRole('button', { name: 'もどる' }))
    expect(screen.getByLabelText('なんとお呼びしますか？')).toHaveValue('テスト太郎')
  })

  it('もう一度押せば、今度は先に進める', async () => {
    const user = userEvent.setup()
    render(<App />)
    await reachLastStep(user)

    const spy = vi
      .spyOn(localRepository, 'setupNewUser')
      .mockRejectedValue(new Error('失敗'))
    await user.click(screen.getByRole('button', { name: '今日から始める' }))
    await screen.findByText('保存できませんでした。もう一度お試しください。')

    spy.mockRestore()
    await user.click(screen.getByRole('button', { name: '今日から始める' }))
    expect(await screen.findByText(/テスト太郎さん/)).toBeInTheDocument()
  })
})

/* ==========================================================================
   運動をきめる画面
   ========================================================================== */

describe('運動の操作に失敗したとき', () => {
  it('消せなかったのに「消しました」と言わない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /せってい/ }))
    await user.click(await screen.findByRole('link', { name: /運動をきめる/ }))
    await screen.findByText('いまの運動')

    vi.spyOn(localRepository, 'archiveActivity').mockRejectedValue(new Error('失敗'))

    const removeButtons = await screen.findAllByRole('button', { name: /を消す$/ })
    await user.click(removeButtons[0]!)
    await user.click(await screen.findByRole('button', { name: '消す' }))

    expect(
      await screen.findByText('消せませんでした。もう一度お試しください。'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/を消しました/)).not.toBeInTheDocument()
    expectNoTechnicalWords()
  })

  it('もどせなかったのに「もどしました」と言わない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /せってい/ }))
    await user.click(await screen.findByRole('link', { name: /運動をきめる/ }))
    await screen.findByText('いまの運動')

    // まず 1 つ消す（成功させる）
    const removeButtons = await screen.findAllByRole('button', { name: /を消す$/ })
    await user.click(removeButtons[0]!)
    await user.click(await screen.findByRole('button', { name: '消す' }))
    await screen.findByText('消した運動')

    // もどすときに失敗させる
    vi.spyOn(localRepository, 'restoreActivity').mockRejectedValue(new Error('失敗'))
    await user.click(screen.getByRole('button', { name: 'もどす' }))

    expect(
      await screen.findByText('もどせませんでした。もう一度お試しください。'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/をもどしました/)).not.toBeInTheDocument()
  })
})

/* ==========================================================================
   ごほうび画面
   ========================================================================== */

describe('ごほうびの操作に失敗したとき', () => {
  it('追加できなかったことを伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await user.click(await screen.findByRole('button', { name: 'ごほうびを追加する' }))

    await user.type(screen.getByLabelText('なにをごほうびにしますか？'), 'おいしいお茶')
    const points = screen.getByLabelText('何ポイントで受け取りますか？')
    await user.clear(points)
    await user.type(points, '50')

    vi.spyOn(localRepository, 'saveReward').mockRejectedValue(new Error('失敗'))
    await user.click(screen.getByRole('button', { name: '追加する' }))

    expect(
      await screen.findByText('保存できませんでした。もう一度お試しください。'),
    ).toBeInTheDocument()
    expectNoTechnicalWords()

    // 入力した内容は消えない（もう一度押せばよい）
    expect(screen.getByLabelText('なにをごほうびにしますか？')).toHaveValue('おいしいお茶')
  })

  it('受け取りの印が付かなかったことを伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 10 ポイントで受け取れるごほうびを作る
    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await user.click(await screen.findByRole('button', { name: 'ごほうびを追加する' }))
    await user.type(screen.getByLabelText('なにをごほうびにしますか？'), 'おいしいお茶')
    const pointsInput = screen.getByLabelText('何ポイントで受け取りますか？')
    await user.clear(pointsInput)
    await user.type(pointsInput, '10')
    await user.click(screen.getByRole('button', { name: '追加する' }))
    await screen.findByText('おいしいお茶')

    // ウォーキング 30分 で +10pt 貯める
    await user.click(screen.getByRole('link', { name: /ホーム/ }))
    await user.click(await screen.findByRole('button', { name: 'ウォーキング 30分' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
    })
    // お祝いが出ていたら閉じる
    for (let i = 0; i < 8; i += 1) {
      const close = screen.queryByRole('button', { name: 'やった！' })
      if (!close) break
      await user.click(close)
    }

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    const receive = await screen.findAllByRole('button', { name: /受け取/ })
    expect(receive.length, '受け取りボタンが出ていない（検査が空振りする）').toBeGreaterThan(
      0,
    )

    vi.spyOn(localRepository, 'saveReward').mockRejectedValue(new Error('失敗'))
    await user.click(receive[0]!)

    expect(
      await screen.findByText('保存できませんでした。もう一度お試しください。'),
    ).toBeInTheDocument()
    expectNoTechnicalWords()
  })
})

/* ==========================================================================
   目標にする日の画面
   ========================================================================== */

describe('目標にする日の操作に失敗したとき', () => {
  it('追加できなかったことを伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /せってい/ }))
    await user.click(await screen.findByRole('link', { name: /目標にする日を決める/ }))
    await screen.findByRole('heading', { name: '目標にする日' })

    await user.click(screen.getByRole('button', { name: '目標の日を追加する' }))

    vi.spyOn(localRepository, 'saveGoalEvent').mockRejectedValue(new Error('失敗'))

    const dateInput = screen.getByLabelText('いつですか？')
    await user.type(dateInput, '2027-01-01')
    await user.click(screen.getByRole('button', { name: '追加する' }))

    expect(
      await screen.findByText('保存できませんでした。もう一度お試しください。'),
    ).toBeInTheDocument()
    expectNoTechnicalWords()
  })
})

/* ==========================================================================
   全体の決めごと
   ========================================================================== */

describe('画面の作り', () => {
  it('保存を扱うすべての画面が catch を持っている', async () => {
    const { readdirSync, readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const dir = join(process.cwd(), 'src', 'ui', 'screens')

    const offenders: string[] = []
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.tsx')) continue
      const code = readFileSync(join(dir, file), 'utf8')
      const tries = (code.match(/\btry\s*\{/g) ?? []).length
      const catches = (code.match(/\}\s*catch\b/g) ?? []).length
      // ActivitiesScreen はプロバイダ側がメッセージを返す作りなので、
      // try の数と catch の数は一致しない（それでも catch は在る）。
      if (tries > 0 && catches === 0) offenders.push(file)
    }

    expect(
      offenders,
      `catch の無い画面: ${offenders.join(', ')}。失敗が本人に伝わらない。`,
    ).toEqual([])
  })

  it('画面を数えられている（空振りしていない）', async () => {
    const { readdirSync } = await import('node:fs')
    const { join } = await import('node:path')
    const files = readdirSync(join(process.cwd(), 'src', 'ui', 'screens')).filter((f) =>
      f.endsWith('.tsx'),
    )
    expect(files.length).toBeGreaterThan(5)
  })
})

/* ==========================================================================
   保存を預かるところ（AppDataProvider）の作り

   ⚠️ 実際に起きた欠陥の見張り（2026-09-09）。

   登山を始める処理は `try` も `catch` も持っていたが、
   catch の中が **コメントだけ** だった。
   失敗しても何も出ないので、母には
   「押しても何も起きない画面」に見えていた。

   `catch` の有無を見る検査では見つからない。
   **catch の中で、本人に伝えているか**を見る必要がある。
   ========================================================================== */

describe('保存を預かるところの作り', () => {
  /** `catch { … }` の中身だけを取り出す */
  function catchBodies(code: string): string[] {
    const bodies: string[] = []
    const opener = /\}\s*catch\s*(\([^)]*\))?\s*\{/g
    while (opener.exec(code) !== null) {
      const start = opener.lastIndex
      let depth = 1
      let i = start
      while (i < code.length && depth > 0) {
        if (code[i] === '{') depth += 1
        else if (code[i] === '}') depth -= 1
        i += 1
      }
      bodies.push(code.slice(start, i - 1))
      // 中身の分だけ進めておく（同じ catch を二度数えない）
      opener.lastIndex = i
    }
    return bodies
  }

  async function readProvider(): Promise<string> {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    return readFileSync(
      join(process.cwd(), 'src', 'ui', 'state', 'AppDataProvider.tsx'),
      'utf8',
    )
  }

  it('失敗を握りつぶしている場所が無い', async () => {
    const bodies = catchBodies(await readProvider())

    /* 伝え方は 3 通りある:
         setFeedback … 画面に知らせを出す
         setStatus   … 読み込み失敗としてエラー画面へ
         return '…'  … 呼んだ側へ文言を返す（画面が出す） */
    const tells = /setFeedback|setStatus|return\s+'/

    const silent = bodies.filter((body) => !tells.test(body))
    expect(
      silent.map((b) => b.trim().slice(0, 60)),
      '失敗しても本人に何も伝えていない catch がある',
    ).toEqual([])
  })

  it('検査そのものが働く（黙っている catch を見逃さない）', () => {
    // コメントしか書いていない catch は、必ず引っかかること
    const sample = "try {\n  save()\n} catch {\n  // 技術的なエラー文字列は画面に出さない\n}"
    const bodies = catchBodies(sample)
    expect(bodies, '中身を取り出せていない').toHaveLength(1)
    expect(
      /setFeedback|setStatus|return\s+'/.test(bodies[0] ?? ''),
      '黙っている catch を見逃している',
    ).toBe(false)
  })

  it('catch を数えられている（空振りしていない）', async () => {
    const bodies = catchBodies(await readProvider())
    expect(bodies.length, 'catch を 1 つも見つけられていない').toBeGreaterThanOrEqual(5)
  })

  it('取り出した中身が本物である（括弧の数え違いをしていない）', async () => {
    // 中身に「保存できませんでした」がある catch が実在すること
    const bodies = catchBodies(await readProvider())
    expect(
      bodies.some((b) => b.includes('保存できませんでした。もう一度お試しください。')),
      '中身を取り出せていない（数え方が壊れている）',
    ).toBe(true)
  })
})
