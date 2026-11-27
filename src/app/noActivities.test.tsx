/**
 * 運動をぜんぶ消してしまったときの調査。
 *
 * ── なぜここを見るか ────────────────────────────
 * 運動は本人が消せる。3 つとも消すことも、操作としてはできる。
 * 「いらないから」「作り直したいから」で全部消すのは十分ありうる。
 *
 * そのとき画面が壊れると、**戻す手立ても無くなる**。
 * 追加する画面までたどり着けなければ、母は詰んでしまう。
 *
 * データ層では「消してもポイントが減らない」ことを確かめてある。
 * ここでは **画面が生きているか** を見る。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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

/** 3 種目すべてを消す */
async function archiveAll() {
  const profile = await localRepository.getAnyProfile()
  const activities = await localRepository.listActivities(profile!.id)
  for (const activity of activities) {
    await localRepository.archiveActivity(activity.id)
  }
}

describe('運動をぜんぶ消したあと', () => {
  it('ホームが開ける（真っ白にならない）', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    await archiveAll()
    first.unmount()

    render(<App />)
    await screen.findByText(/テスト太郎さん/)

    expect(document.querySelector('main')).toBeInTheDocument()
    expect(document.body.textContent?.trim().length ?? 0).toBeGreaterThan(50)
  })

  it('おかしな数字（NaN など）を出さない', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    await archiveAll()
    first.unmount()

    render(<App />)
    await screen.findByText(/テスト太郎さん/)

    const body = document.body.textContent ?? ''
    for (const word of ['NaN', 'undefined', 'null', 'Infinity']) {
      expect(body, `「${word}」が出ている`).not.toContain(word)
    }
  })

  it('運動をきめる画面へたどり着ける（戻す道が残っている）', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    await archiveAll()
    first.unmount()

    render(<App />)
    await screen.findByText(/テスト太郎さん/)

    await user.click(screen.getByRole('link', { name: /せってい/ }))

    // 「運動をきめる」への入口が残っていること
    const link = await screen.findByRole('link', { name: '運動をきめる' })
    expect(link).toBeInTheDocument()

    // 実際に開けて、追加できる状態であること
    await user.click(link)
    expect(await screen.findByRole('button', { name: '追加する' })).toBeInTheDocument()
  })

  it('ほかの画面も開ける', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    await archiveAll()
    first.unmount()

    render(<App />)
    await screen.findByText(/テスト太郎さん/)

    for (const [name, marker] of [
      [/カレンダー/, '印の見かた'],
      [/レポート/, '今週のまとめ'],
      [/ごほうび/, 'あつめたバッジ'],
    ] as const) {
      await user.click(screen.getByRole('link', { name }))
      expect(await screen.findByText(marker), String(name)).toBeInTheDocument()
      const body = document.body.textContent ?? ''
      expect(body, `${name} に NaN が出ている`).not.toContain('NaN')
    }
  })

  it('消す前の記録とポイントは残っている', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
    })

    const profile = await localRepository.getAnyProfile()
    const before = await localRepository.listPointTransactions(profile!.id)
    expect(before.length).toBeGreaterThan(0)

    await archiveAll()

    const after = await localRepository.listPointTransactions(profile!.id)
    expect(
      after.map((r) => r.transactionKey).sort(),
      '運動を消したらポイントが消えた',
    ).toEqual(before.map((r) => r.transactionKey).sort())
  })
})
