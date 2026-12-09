/**
 * 記録画面の「今日 / この日」の言い方（2026-11-26）。
 *
 * ── ここで守りたいこと ──────────────────────────
 * 過去の日を開いたときに、見出しや問いかけが「今日の体調」のように
 * **対象の日と食い違う言い方にならない**こと（「この日の体調」と出す）。
 * 今日の記録では、これまでどおり「今日」と出すこと。
 *
 * 変えたのは **表示だけ**。言い方が変わっても、
 * 保存される値（日付・体調・おやすみ（以前の軽めの日）・運動の分数）は同じであることも見る。
 *
 * テストの「今日」は 2026-08-19（水）に固定してある（src/test/setup.ts）。
 * 使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME, getDB } from '@/data/db'

/** 今日（2026-08-19）より前の日 */
const PAST_DAY = '2026-08-16'

/** 対象の日に合わせて切り替わる言い方（今日 / この日） */
function wordingFor(word: '今日' | 'この日') {
  return {
    sweets: `${word}は甘いものを食べましたか？`,
    condition: `${word}の体調`,
    howSpent: `${word}のすごし方`,
    rest: `${word}はおやすみ`,
    workTime: `${word}どれくらい作業したかを残せます。ポイントには関係ありません。`,
    memoExample: `${word}はいい天気でした`,
  }
}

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
  await user.type(screen.getByLabelText('なんとお呼びしますか？'), 'テスト花子')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('はじめは、この4つから')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('目標にする日はありますか？')
  await user.click(screen.getByRole('button', { name: '今日から始める' }))
  await screen.findByText(/テスト花子さん/)
}

function go(path: string) {
  window.history.pushState({}, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

function expectWording(word: '今日' | 'この日') {
  const wording = wordingFor(word)
  expect(screen.getByRole('heading', { level: 2, name: wording.condition })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: wording.howSpent })).toBeInTheDocument()
  expect(screen.getByText(wording.sweets)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: wording.rest })).toBeInTheDocument()
  expect(screen.getByText(wording.workTime)).toBeInTheDocument()
  expect(screen.getByPlaceholderText(wording.memoExample)).toBeInTheDocument()
}

function expectNoWording(word: '今日' | 'この日') {
  const wording = wordingFor(word)
  expect(screen.queryByRole('heading', { level: 2, name: wording.condition })).toBeNull()
  expect(screen.queryByRole('heading', { level: 2, name: wording.howSpent })).toBeNull()
  expect(screen.queryByText(wording.sweets)).toBeNull()
  expect(screen.queryByRole('button', { name: wording.rest })).toBeNull()
  expect(screen.queryByText(wording.workTime)).toBeNull()
  expect(screen.queryByPlaceholderText(wording.memoExample)).toBeNull()
}

describe('記録画面の「今日 / この日」の言い方', () => {
  it('過去の日を開くと「この日の体調」などと出し、「今日の体調」とは出さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    go(`/record/${PAST_DAY}`)
    await screen.findByRole('button', { name: 'この日を記録する' })

    expectWording('この日')
    expectNoWording('今日')
  }, 60000)

  it('今日の記録では、これまでどおり「今日の体調」などと出す', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    go('/record')
    await screen.findByRole('button', { name: '今日を記録する' })

    expectWording('今日')
    expectNoWording('この日')
  }, 60000)

  it('言い方が変わっても、過去の日に保存される値は変わらない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    go(`/record/${PAST_DAY}`)
    await screen.findByRole('button', { name: 'この日を記録する' })
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    /* 運動の時間は押した瞬間に保存される（2026-12-03）。保存のあいだ下のボタンは
       「保存しています…」になり押せないので、保存が終わる（選ばれた状態になる）のを待つ。
       お祝いが出たら閉じる。 */
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    )
    for (let i = 0; i < 8; i += 1) {
      const close = screen.queryByRole('button', { name: 'やった！' })
      if (!close) break
      await user.click(close)
    }
    await user.click(screen.getByRole('button', { name: '良い' }))
    await user.click(screen.getByRole('button', { name: 'この日はおやすみ' }))
    await user.click(screen.getByRole('button', { name: 'この日を記録する' }))

    const db = await getDB()
    /* 運動の保存で記録はもう 1 件あるので、件数ではなく
       下のボタンで保存した欄（体調）が入るまで待つ */
    await waitFor(async () => {
      const rows = await db.getAll('dayRecords')
      expect(rows).toHaveLength(1)
      expect(rows[0]?.condition).toBe('good')
    })
    const [record] = await db.getAll('dayRecords')
    expect(record.date).toBe(PAST_DAY)
    expect(record.condition).toBe('good')
    expect(record.isLightMode).toBe(true)
    expect(record.walkingMinutes).toBe(30)
    expect(record.ateSweets).toBe(false)
  }, 60000)
})
