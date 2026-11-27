/**
 * 体調が悪い日に、運動を促していないことの見張り（CLAUDE.md §9）。
 *
 * ── なぜ必要か ──────────────────────────────────
 * 「痛み・強い疲労・めまい等が入力されたら運動を促さず、
 *   『今日は無理せず休みましょう』と表示する」と決めてある。
 *
 * ところが実際の画面では、案内を出しながら **すぐ下で運動を勧めていた**。
 *
 *   🌿 今日は無理せず休みましょう
 *   痛みが続く場合は医療機関へ相談してください
 *
 *   今日の運動
 *   🚶 ウォーキング  0 / 30分
 *   10分だけでも ウォーキングしてみませんか？   ← 促している
 *
 * 言っていることが食い違っていて、しかも痛みのある人に運動を勧めている。
 *
 * ── 直し方の考え ────────────────────────────────
 * 入力そのものは残す。実際に動けた日は記録できたほうがよい。
 * **変えるのは言葉だけ**にする。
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

/** くわしい記録画面で「痛みがある」を選んで保存する */
async function recordPain(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('link', { name: /今日の記録をくわしく書く/ }))
  await screen.findByText('痛み・違和感')

  await user.click(screen.getByRole('button', { name: 'ある' }))
  await user.click(screen.getByRole('button', { name: '今日を記録する' }))

  await screen.findByText('今日のミッション')
}

/** 促す言い方が画面に出ていないこと */
function expectNoUrging() {
  const body = document.body.textContent ?? ''
  for (const phrase of ['してみませんか', 'あと10分です', 'あと20分です']) {
    expect(body, `「${phrase}」が出ている（運動を促している）`).not.toContain(phrase)
  }
}

describe('痛みがある日', () => {
  it('休むよう伝え、医療機関の案内も添える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordPain(user)

    expect(screen.getByText('今日は無理せず休みましょう')).toBeInTheDocument()
    expect(
      screen.getByText('痛みが続く場合は医療機関へ相談してください'),
    ).toBeInTheDocument()
  })

  it('運動を促す言い方をしない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordPain(user)

    expectNoUrging()
  })

  it('代わりに、休んでよいと伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordPain(user)

    expect(screen.getAllByText('今日は休んで大丈夫です').length).toBeGreaterThan(0)
  })

  it('運動の入力そのものは残る（動けた日は記録できる）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordPain(user)

    // ボタンは押せる状態のまま
    const walking = screen.getByRole('button', { name: 'ウォーキング 30分' })
    expect(walking).toBeInTheDocument()
    expect(walking).not.toBeDisabled()
  })

  it('動けた日は、その分をちゃんと認める', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordPain(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 10分' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'ウォーキング 10分' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
    })
    for (let i = 0; i < 8; i += 1) {
      const close = screen.queryByRole('button', { name: 'やった！' })
      if (!close) break
      await user.click(close)
    }

    expect(screen.getByText('10分 動けました。今日は無理をしないでください')).toBeInTheDocument()
    expectNoUrging()
  })

  it('目標に届いた日は、体調が悪くても素直に祝う', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordPain(user)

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

    expect(screen.getByText('✓ ウォーキング達成！')).toBeInTheDocument()
  })

  it('責める言い方をしない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordPain(user)

    const body = document.body.textContent ?? ''
    for (const word of ['失敗', '未達成', 'サボ', 'ダメ']) {
      expect(body, `「${word}」が出ている`).not.toContain(word)
    }
  })
})

describe('体調がふつうの日', () => {
  it('これまでどおり、やさしく促す', async () => {
    // 配慮のための変更が、ふつうの日の体験を変えていないこと
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const body = document.body.textContent ?? ''
    expect(body).toContain('してみませんか')
    expect(body).not.toContain('今日は休んで大丈夫です')
  })
})
