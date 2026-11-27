/**
 * 進み具合の割合を、どの画面でも同じ物差しで出すことのテスト。
 *
 * ── なぜ要るか（実測した不具合・2026-09-10）──────
 * `ProgressBar` は渡された値を `Math.round(値 × 100)` する。
 * そのため **生の割合をそのまま渡すと両端が丸まる**。
 *
 * 実ブラウザ（使い捨ての 4174・六甲山 930m / 931m）で、
 * ホームは次のようになっていた:
 *
 *   文字 …… 「山頂まで あと1m。もう少しです」
 *   バー …… **100%**（読み上げも「100」）
 *
 * 山頂の 1m 手前なのに「登りきった」と読める。
 * 逆に富士山（3,776m）を 5m 登った直後は、生の割合だと 0% になり、
 * 登ったのに何も進んでいないように見える。
 *
 * `climbPercent()` は **山頂前は 99% どまり・少しでも登れば 1% 以上** にする。
 * 登山の画面はこれを通していたが、**ホームだけ通っていなかった**。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P0 「あと1m」と「100%」を同時に出さない
 * P0 ホームと山の詳細で、同じ数字を出す
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME } from '@/data/db'
import { localRepository } from '@/data/localRepository'
import { MOUNTAINS } from '@/domain/climb'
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

/**
 * 六甲山（931m）の **1m 手前**（930m）まで登った状態を作る。
 *
 * ウォーキングだけの日を 93 日 = 930pt。
 * 別の種目を混ぜると「両方達成ボーナス（+5）」が乗って端数がずれるので混ぜない。
 * 甘いものは毎日食べたことにして、週のボーナス（+20）を乗せない。
 * 日を空けないので「休み明け復帰（+5）」も乗らない。
 */
async function climbTo930(userId: string) {
  const start = new Date('2026-05-18T00:00:00.000Z')
  for (let i = 0; i < 93; i += 1) {
    const date = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10)
    await localRepository.saveDayRecord(userId, {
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
  await localRepository.startClimbChallenge(userId, '2026-05-18')

  /* 前提そのものを確かめる。ここがずれると、以降の判定に意味が無くなる。
     930 / 931 は「切り上げれば 100% になるが、まだ山頂ではない」位置。 */
  const points = await localRepository.listPointTransactions(userId)
  const total = points
    .filter((p) => p.targetDate >= '2026-05-18')
    .reduce((sum, p) => sum + p.points, 0)
  expect(total, '930m ちょうどになっていない（前提が崩れている）').toBe(930)
  expect(MOUNTAINS[0].elevation, '六甲山の高さが変わっている').toBe(931)
  expect(
    Math.round((total / 931) * 100),
    'まるめても 100 にならない位置（この検査に意味が無い）',
  ).toBe(100)
}

describe('山頂の 1m 手前で「100%」と言わない', () => {
  it('ホームのバーは 99% で、文字と食い違わない', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbTo930(profile!.id)
    first.unmount()

    window.history.pushState({}, '', '/')
    render(<App />)
    await screen.findByText(/テスト太郎さん/, {}, { timeout: 15000 })

    const bar = await screen.findByRole(
      'progressbar',
      { name: '六甲山の進み具合' },
      { timeout: 15000 },
    )
    expect(bar, '山頂の手前なのに 100% と読み上げている').toHaveAttribute(
      'aria-valuenow',
      '99',
    )

    const text = document.querySelector('main')?.textContent ?? ''
    expect(text, '残りの案内が出ていない').toContain('山頂まで あと1m')
  }, 30000)

  it('ホームと山の詳細が、同じ数字を出す', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbTo930(profile!.id)
    first.unmount()

    window.history.pushState({}, '', '/')
    render(<App />)
    await screen.findByText(/テスト太郎さん/, {}, { timeout: 15000 })
    const home = (
      await screen.findByRole(
        'progressbar',
        { name: '六甲山の進み具合' },
        { timeout: 15000 },
      )
    ).getAttribute('aria-valuenow')

    window.history.pushState({}, '', '/climb/1')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await screen.findByRole('heading', { level: 1, name: /LEVEL 1/ })
    const detail = screen
      .getByRole('progressbar', { name: '六甲山の進み具合' })
      .getAttribute('aria-valuenow')

    expect(home, 'ホームと詳細で数字が食い違っている').toBe(detail)
    expect(home).toBe('99')
  }, 30000)
})
