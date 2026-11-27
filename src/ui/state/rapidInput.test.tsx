/**
 * 続けて押したときに、入力が取りこぼされないかの見張り。
 *
 * ── 調べたこと ──────────────────────────────────
 * 保存中の操作は 2 段で守られている。
 *
 *   1. 運動のボタンが `disabled` になる（画面側）
 *   2. 保存は順番待ちにする（`AppDataProvider`）
 *
 * 以前は 2 が「保存中なら捨てる」だった。
 * 同じボタンの二重押しは防げるが、**捨てた分は本人に何も伝わらない**。
 * いまは捨てずに順番待ちにしてある。
 *
 * ── 実測（2026-08-19 / 記録 33 件）────────────────
 * ボタンが無効になっている時間は **約 51ms**。
 * 人が別々のボタンを 51ms 以内に押すことはできない
 * （狙いを移すだけで 200ms 以上かかる）ため、
 * 「別の運動が消える」ことは実際には起きない。
 *
 * ── なぜ `disabled` を外さないか ──────────────────
 * 外すと、**同じボタンを 2 回押したときに 30分 → 0分 に戻る**
 * （もう一度押すと取り消す仕様のため）。
 * 母は Windows に慣れているぶん、習慣でダブルクリックすることがある。
 * こちらのほうが起こりやすく、しかも本人は取り消したつもりがない。
 * だから `disabled` は残す。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from '@/app/App'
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

function chip(name: string): HTMLElement {
  return screen.getByRole('button', { name })
}

async function waitPressed(name: string, pressed: boolean) {
  await waitFor(
    () => {
      expect(chip(name)).toHaveAttribute('aria-pressed', String(pressed))
    },
    { timeout: 3000 },
  )
}

/** 保存を遅くして、押した瞬間が重なる状況を作る */
function slowDownSaving(ms: number) {
  const original = localRepository.saveDayRecord.bind(localRepository)
  return vi
    .spyOn(localRepository, 'saveDayRecord')
    .mockImplementation(async (...args: Parameters<typeof original>) => {
      await new Promise((resolve) => setTimeout(resolve, ms))
      return original(...args)
    })
}

describe('うっかり 2 回押しても取り消されない', () => {
  it('同じ運動をすばやく 2 回押しても、30分 のまま残る', async () => {
    // Windows に慣れた人は習慣でダブルクリックすることがある。
    // 「もう一度押すと取り消し」が意図せず効いてしまうと、
    // 押したのに 0 分になり、本人は気づかない。
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    slowDownSaving(120)

    const walking = chip('ウォーキング 30分')
    void user.click(walking)
    await new Promise((resolve) => setTimeout(resolve, 20))
    void user.click(chip('ウォーキング 30分'))

    await waitPressed('ウォーキング 30分', true)

    // 落ち着いたあとも 30分 のまま
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(chip('ウォーキング 30分')).toHaveAttribute('aria-pressed', 'true')
  })

  it('ポイントが二重に入らない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    slowDownSaving(120)

    void user.click(chip('ウォーキング 30分'))
    await new Promise((resolve) => setTimeout(resolve, 20))
    void user.click(chip('ウォーキング 30分'))

    await waitPressed('ウォーキング 30分', true)
    await new Promise((resolve) => setTimeout(resolve, 400))

    const profile = await localRepository.getAnyProfile()
    const transactions = await localRepository.listPointTransactions(profile!.id)
    const keys = transactions.map((row) => row.transactionKey)
    expect(new Set(keys).size, '同じ transactionKey が重複している').toBe(keys.length)
  })
})

describe('人の速さで続けて押したとき', () => {
  it('別々の運動を続けて押すと、両方とも残る', async () => {
    // 狙いを移すだけで 200ms 以上かかる。実際の使い方に近い間隔で確かめる。
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(chip('ウォーキング 30分'))
    await waitPressed('ウォーキング 30分', true)

    await user.click(chip('トランポリン 30分'))
    await waitPressed('トランポリン 30分', true)

    // 先に入れたほうも消えていない
    expect(chip('ウォーキング 30分')).toHaveAttribute('aria-pressed', 'true')
  })

  it('3 種目すべて続けて押しても、すべて残る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    for (const name of [
      'ウォーキング 30分',
      'トランポリン 30分',
      'ダンベルトレーニング 30分',
    ]) {
      await user.click(chip(name))
      await waitPressed(name, true)
    }

    for (const name of [
      'ウォーキング 30分',
      'トランポリン 30分',
      'ダンベルトレーニング 30分',
    ]) {
      expect(chip(name), name).toHaveAttribute('aria-pressed', 'true')
    }
  })
})

describe('保存は捨てずに順番待ちにする', () => {
  it('続けて出した保存が、どれも失われない', async () => {
    // 画面の `disabled` を通らない道（他の画面や取り消し操作）でも
    // 保存が消えないことを、記録の中身で確かめる。
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const profile = await localRepository.getAnyProfile()
    expect(profile).not.toBeNull()

    await user.click(chip('ウォーキング 30分'))
    await waitPressed('ウォーキング 30分', true)
    await user.click(chip('トランポリン 30分'))
    await waitPressed('トランポリン 30分', true)

    const records = await localRepository.listDayRecords(profile!.id)
    const today = records[records.length - 1]!
    expect(today.walkingMinutes).toBe(30)
    expect(today.trampolineMinutes).toBe(30)
  })

  it('保存中に押せないあいだも、画面は固まらない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    slowDownSaving(120)
    void user.click(chip('ウォーキング 30分'))

    // 保存中でも別の画面へは移れる
    await user.click(screen.getByRole('link', { name: /カレンダー/ }))
    expect(await screen.findByText('印の見かた')).toBeInTheDocument()
  })
})
