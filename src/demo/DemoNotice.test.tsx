/**
 * 審査用デモの帯（`DemoNotice.tsx`）の見張り。
 *
 *   - 架空のデータであることを、はっきり書いている
 *   - 「架空のデータに戻す」は 1 回押しただけでは戻らない（確かめてから）
 *   - 「やめる」で本当に何も起きない
 *   - 戻せなかったときは、そう伝える（黙って止まらない）
 */

import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DemoNotice } from './DemoNotice'

describe('審査用デモの帯', () => {
  it('審査用のデモで、記録はすべて架空だと書いてある', () => {
    render(<DemoNotice preparation="seeded" onReset={vi.fn()} />)
    const notice = screen.getByRole('complementary', { name: '審査用デモについて' })
    expect(notice).toHaveTextContent('審査用のデモです。')
    expect(notice).toHaveTextContent('すべて架空のデータです')
    expect(notice).toHaveTextContent('記録はこのブラウザ内に保存され、アプリから外部へ自動送信されません。')
  })

  it('1 回押しただけでは戻らない。「やめる」で何も起きない', async () => {
    const user = userEvent.setup()
    const onReset = vi.fn().mockResolvedValue(undefined)
    render(<DemoNotice preparation="seeded" onReset={onReset} />)

    await user.click(screen.getByRole('button', { name: '架空のデータに戻す' }))
    expect(onReset).not.toHaveBeenCalled()
    expect(screen.getByRole('group', { name: '架空のデータに戻すかの確認' })).toHaveTextContent(
      'いまの記録を消して、最初の架空のデータに戻します。',
    )
    // うっかり Enter で進まないよう、焦点は「やめる」
    expect(screen.getByRole('button', { name: 'やめる' })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'やめる' }))
    expect(onReset).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '架空のデータに戻す' })).toHaveFocus()
  })

  it('確かめてから「戻す」を押すと、1 回だけ戻す', async () => {
    const user = userEvent.setup()
    const onReset = vi.fn(() => new Promise<void>(() => {}))
    render(<DemoNotice preparation="seeded" onReset={onReset} />)

    await user.click(screen.getByRole('button', { name: '架空のデータに戻す' }))
    await user.click(screen.getByRole('button', { name: '戻す' }))

    expect(onReset).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status')).toHaveTextContent('架空のデータに戻しています…')
    expect(screen.queryByRole('button', { name: '戻す' })).not.toBeInTheDocument()
  })

  it('戻せなかったときは、そう伝えて、もう一度ためせる', async () => {
    const user = userEvent.setup()
    const onReset = vi.fn().mockRejectedValue(new Error('quota'))
    render(<DemoNotice preparation="seeded" onReset={onReset} />)

    await user.click(screen.getByRole('button', { name: '架空のデータに戻す' }))
    await user.click(screen.getByRole('button', { name: '戻す' }))

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('戻せませんでした。もう一度お試しください。')
    })
    await user.click(screen.getByRole('button', { name: 'もう一度ためす' }))
    expect(screen.getByRole('group', { name: '架空のデータに戻すかの確認' })).toBeInTheDocument()
  })

  it('開いたときに用意できなかったら、戻すボタンで用意できると伝える', () => {
    render(<DemoNotice preparation="failed" onReset={vi.fn()} />)
    expect(screen.getByRole('status')).toHaveTextContent('架空のデータを用意できませんでした。')
  })

  it('責める言い方・技術的な言葉を使っていない', () => {
    const { container } = render(<DemoNotice preparation="failed" onReset={vi.fn()} />)
    const text = container.textContent ?? ''
    for (const word of ['失敗', 'エラー', 'Error', 'IndexedDB']) {
      expect(text).not.toContain(word)
    }
  })
})
