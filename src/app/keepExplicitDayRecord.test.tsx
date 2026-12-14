/**
 * 本人が明示的に保存した日は、運動を取り消しても消さない（2026-12-14・ご本人の指示）。
 *
 * ── 何が困っていたか ────────────────────────────
 * 取り消しで空の記録を残さないようにした直後の形では、「空かどうか」だけで消していた。
 * そのため、甘いもの「食べていない」だけを本人が保存した日（中身はすべて既定値）も、
 * その日に運動を押して取り消すと消えていた。データ上「未入力」と区別できなかったため。
 *
 * ── いまの形 ────────────────────────────────────
 * 運動の時間ボタンが **記録の無い日に新しく作った** 記録にだけ、目印（`createdByActivityButton`）を付ける。
 * 消してよいのは、この目印があって、中身が空に戻ったときだけ。
 * - 本人が保存した（「食べていない」「今日を記録する」など）時点で目印は外れる
 * - 目印の無い記録（これまでの記録・作られた経緯が分からない記録）は消さない
 *
 * 実際の IndexedDB 実装（テストでは fake-indexeddb）を通して、画面から操作して確かめる。
 * テストの「今日」は水曜の昼に固定してある（src/test/setup.ts）。使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME, getDB } from '@/data/db'
import { localRepository } from '@/data/localRepository'
import { getActivityMinutes } from '@/domain/activities'
import { todayJst } from '@/domain/date'
import type { DayRecord } from '@/domain/types'

type User = ReturnType<typeof userEvent.setup>

let TODAY = ''

beforeEach(async () => {
  TODAY = todayJst()
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
})

afterEach(async () => {
  await closeDB()
})

async function completeOnboarding(user: User) {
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

async function openHome() {
  go('/')
  await screen.findByText(/テスト花子さん/)
}

async function closeCelebrations(user: User) {
  for (let i = 0; i < 20; i += 1) {
    const close = screen.queryByRole('button', { name: 'やった！' })
    if (!close) return
    await user.click(close)
  }
  throw new Error('お祝いが閉じきれませんでした')
}

async function allDays(): Promise<DayRecord[]> {
  const db = await getDB()
  return db.getAll('dayRecords')
}

async function readDay(date: string): Promise<DayRecord | undefined> {
  return (await allDays()).find((record) => record.date === date)
}

async function allPoints(): Promise<string[]> {
  const db = await getDB()
  return (await db.getAll('pointTransactions'))
    .map((row) => `${row.targetDate}:${row.transactionKey}:${row.points}`)
    .sort()
}

/** 時間ボタンを押し、保存が終わるまで待つ（お祝いが出たら閉じる） */
async function press(user: User, label: string, expected: number) {
  await user.click(screen.getByRole('button', { name: label }))
  await waitFor(async () => {
    const day = await readDay(TODAY)
    expect(day ? getActivityMinutes(day, 'walking') : 0).toBe(expected)
  })
  await waitFor(() =>
    expect(screen.getByRole('button', { name: label })).toHaveAttribute(
      'aria-pressed',
      String(expected > 0),
    ),
  )
  await closeCelebrations(user)
}

async function recordedDaysInSettings(): Promise<string> {
  go('/settings')
  const label = await screen.findByText('記録した日数')
  const row = label.closest('div')
  if (!row) throw new Error('記録した日数の行が見つかりません')
  return within(row).getByText(/日$/).textContent ?? ''
}

async function reopen(unmount: () => void) {
  unmount()
  await closeDB()
  window.history.pushState({}, '', '/')
  const next = render(<App />)
  await screen.findByText(/テスト花子さん/)
  return next
}

/** 保存の知らせが出るまで待つ（保存が終わった合図） */
async function waitSaved(date: string) {
  await waitFor(async () => expect(await readDay(date)).toBeDefined())
}

describe('本人が明示的に保存した日は、運動を取り消しても消さない', () => {
  it('ホームで甘いもの「食べていない」だけを保存した日: 30分 → 取り消し でも残る（開き直しても）', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: /食べていない/ }))
    await waitSaved(TODAY)
    await closeCelebrations(user)
    const pointsBefore = await allPoints()
    expect(await recordedDaysInSettings()).toBe('1日')

    await openHome()
    await press(user, 'ウォーキング 30分', 30)
    await press(user, 'ウォーキング 30分', 0)

    const day = await readDay(TODAY)
    expect(day).toBeDefined()
    expect(day!.ateSweets).toBe(false)
    expect(await allPoints()).toEqual(pointsBefore)
    expect(await recordedDaysInSettings()).toBe('1日')

    const second = await reopen(first.unmount)
    expect(await recordedDaysInSettings()).toBe('1日')
    expect(await readDay(TODAY)).toBeDefined()
    second.unmount()
  })

  it('くわしい記録で何も変えずに「今日を記録する」を押した日も残る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    go('/record')
    await user.click(await screen.findByRole('button', { name: '今日を記録する' }))
    await waitSaved(TODAY)
    await closeCelebrations(user)

    await openHome()
    await press(user, 'ウォーキング 30分', 30)
    await press(user, 'ウォーキング 30分', 0)

    expect(await readDay(TODAY)).toBeDefined()
    expect(await recordedDaysInSettings()).toBe('1日')
  })

  it('運動で記録したあとに「今日を記録する」で保存した日も、本人の記録として残る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await press(user, 'ウォーキング 30分', 30)

    go('/record')
    await user.click(await screen.findByRole('button', { name: '今日を記録する' }))
    await waitFor(async () =>
      expect((await readDay(TODAY))?.createdByActivityButton).toBeUndefined(),
    )
    await closeCelebrations(user)

    await openHome()
    await press(user, 'ウォーキング 30分', 0)

    expect(await readDay(TODAY)).toBeDefined()
    expect(await recordedDaysInSettings()).toBe('1日')
  })

  it('運動で記録 → 開き直す → 取り消し: 記録する前に戻る（目印が保存されている）', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const pointsBefore = await allPoints()

    await press(user, 'ウォーキング 30分', 30)
    const second = await reopen(first.unmount)
    await press(user, 'ウォーキング 30分', 0)

    expect(await readDay(TODAY)).toBeUndefined()
    expect(await allPoints()).toEqual(pointsBefore)
    expect(await recordedDaysInSettings()).toBe('0日')
    second.unmount()
  })

  it('作られた経緯が分からない空の記録（目印なし）は、推測で消さない', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)

    // これまでのアプリが残した、中身が空の記録（目印なし）を置く
    const profile = await localRepository.getAnyProfile()
    const db = await getDB()
    await db.put('dayRecords', {
      id: 'legacy-empty-day',
      userId: profile!.id,
      date: TODAY,
      activityMinutes: { walking: 0, trampoline: 0, dumbbell: 0 },
      activityTargets: {},
      walkingMinutes: 0,
      trampolineMinutes: 0,
      dumbbellMinutes: 0,
      ateSweets: false,
      condition: null,
      hasPain: false,
      painNote: '',
      memo: '',
      weight: null,
      isLightMode: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })
    await reopen(first.unmount)

    await press(user, 'ウォーキング 30分', 30)
    await press(user, 'ウォーキング 30分', 0)

    const day = await readDay(TODAY)
    expect(day?.id).toBe('legacy-empty-day')
    expect(day?.createdByActivityButton).toBeUndefined()
    expect(await recordedDaysInSettings()).toBe('1日')
  })
})
