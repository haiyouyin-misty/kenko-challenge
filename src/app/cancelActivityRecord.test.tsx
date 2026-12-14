/**
 * 運動の時間を取り消したら、その日は「記録する前」に戻る（2026-12-14・ご本人の指示）。
 *
 * ── 何が困っていたか ────────────────────────────
 * ホームで「ウォーキング 30分」を押し、同じボタンで取り消すと、
 * 運動は 0 分・ポイントも元どおりなのに、設定の「記録した日数」が 1 日多いままだった。
 * 取り消しが「0 分の記録」を保存していたため、中身が空の 1 日分の記録が残っていた
 * （設定の日数は記録の件数）。記録の無い週で同じことをすると、
 * 空の記録だけで甘いもの週ボーナス（+20pt）まで付いていた。
 *
 * ── いまの形 ────────────────────────────────────
 * 時間ボタンが作っただけの日（目印 `createdByActivityButton`）で、その日の記録が **すべて空**
 * （運動 0 分・甘いもの「食べなかった」・体調なし・痛みなし・体重なし・メモなし・おやすみなし）
 * になったときだけ、その日の記録を消す。ほかに 1 つでも入っていれば、これまでどおり残す。
 * 「今日を記録する」「この日を記録する」の保存は変えていない。
 * 本人が保存した日・目印の無い日を消さないことは `keepExplicitDayRecord.test.tsx`。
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
import { addDays, startOfWeek, todayJst } from '@/domain/date'
import { createEmptyDayRecordInput } from '@/domain/types'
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

async function minutesOn(date: string, activityId: string): Promise<number> {
  const record = await readDay(date)
  return record ? getActivityMinutes(record, activityId) : 0
}

async function allPoints(): Promise<string[]> {
  const db = await getDB()
  return (await db.getAll('pointTransactions'))
    .map((row) => `${row.targetDate}:${row.transactionKey}:${row.points}`)
    .sort()
}

async function badgeIds(): Promise<string[]> {
  const db = await getDB()
  return (await db.getAll('userBadges')).map((row) => row.badgeId).sort()
}

/** 時間ボタンを押し、保存が終わるまで待つ（お祝いが出たら閉じる） */
async function press(user: User, date: string, activityId: string, label: string, expected: number) {
  await user.click(screen.getByRole('button', { name: label }))
  await waitFor(async () => expect(await minutesOn(date, activityId)).toBe(expected))
  await waitFor(() =>
    expect(screen.getByRole('button', { name: label })).toHaveAttribute(
      'aria-pressed',
      String(expected > 0),
    ),
  )
  await closeCelebrations(user)
}

/** 設定の「記録した日数」を読む */
async function recordedDaysInSettings(): Promise<string> {
  go('/settings')
  const label = await screen.findByText('記録した日数')
  const row = label.closest('div')
  if (!row) throw new Error('記録した日数の行が見つかりません')
  return within(row).getByText(/日$/).textContent ?? ''
}

/** 開き直す（画面を作り直し、保存庫の接続も閉じてから読み込み直す） */
async function reopen(unmount: () => void) {
  unmount()
  await closeDB()
  window.history.pushState({}, '', '/')
  const next = render(<App />)
  await screen.findByText(/テスト花子さん/)
  return next
}

describe('運動の時間を取り消すと、その日は記録する前に戻る', () => {
  it('ホームで 30分 → 取り消し: 記録した日数・記録・ポイントが押す前と同じ（開き直しても）', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)

    // 1. 押す前
    expect(await recordedDaysInSettings()).toBe('0日')
    expect(await allDays()).toHaveLength(0)
    const pointsBefore = await allPoints()

    // 2. 30分を押したあと
    await openHome()
    await press(user, TODAY, 'walking', 'ウォーキング 30分', 30)
    const badgesAfterRecord = await badgeIds()
    expect(await recordedDaysInSettings()).toBe('1日')

    // 3. 取り消した直後
    await openHome()
    await press(user, TODAY, 'walking', 'ウォーキング 30分', 0)
    expect(await readDay(TODAY)).toBeUndefined()
    expect(await allPoints()).toEqual(pointsBefore)

    // 4. 設定を開き直したあと
    expect(await recordedDaysInSettings()).toBe('0日')

    // 一度取ったバッジは、取り消しても無くならない（これまでどおりの仕様）
    expect(await badgeIds()).toEqual(badgesAfterRecord)

    // 5. 開き直したあと
    const second = await reopen(first.unmount)
    expect(await recordedDaysInSettings()).toBe('0日')
    expect(await allDays()).toHaveLength(0)
    expect(await allPoints()).toEqual(pointsBefore)
    second.unmount()
  })

  it('取り消したあと、もう一度記録できる（ポイントは 1 回分だけ）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await press(user, TODAY, 'walking', 'ウォーキング 30分', 30)
    await press(user, TODAY, 'walking', 'ウォーキング 30分', 0)
    await press(user, TODAY, 'walking', 'ウォーキング 30分', 30)

    expect(await allDays()).toHaveLength(1)
    expect(await allPoints()).toEqual([`${TODAY}:${TODAY}:walking30:10`])
    expect(await recordedDaysInSettings()).toBe('1日')
  })

  it('別の運動が残っている日は消さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await press(user, TODAY, 'walking', 'ウォーキング 30分', 30)
    await press(user, TODAY, 'trampoline', 'トランポリン 30分', 30)
    await press(user, TODAY, 'walking', 'ウォーキング 30分', 0)

    const day = await readDay(TODAY)
    expect(day).toBeDefined()
    expect(getActivityMinutes(day!, 'trampoline')).toBe(30)
    expect(await recordedDaysInSettings()).toBe('1日')
  })

  it('メモ・甘いもの・体調などを保存してある日は、運動を取り消しても消さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // くわしい記録の画面で、甘いもの「食べた」と体調を保存する
    go('/record')
    await screen.findByRole('button', { name: '今日を記録する' })
    await user.click(screen.getByRole('button', { name: /^食べた/ }))
    await user.click(screen.getByRole('button', { name: /少し疲れた/ }))
    await user.click(screen.getByRole('button', { name: '今日を記録する' }))
    await waitFor(async () => expect((await readDay(TODAY))?.ateSweets).toBe(true))
    await closeCelebrations(user)

    await openHome()
    await press(user, TODAY, 'walking', 'ウォーキング 30分', 30)
    await press(user, TODAY, 'walking', 'ウォーキング 30分', 0)

    const day = await readDay(TODAY)
    expect(day).toBeDefined()
    expect(day!.ateSweets).toBe(true)
    expect(day!.condition).toBe('tired')
    expect(await recordedDaysInSettings()).toBe('1日')
  })

  it('おやすみの日は、運動を取り消しても消さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    go('/record')
    await screen.findByRole('button', { name: '今日を記録する' })
    await user.click(screen.getByRole('button', { name: /今日はおやすみ/ }))
    await user.click(screen.getByRole('button', { name: '今日を記録する' }))
    await waitFor(async () => expect((await readDay(TODAY))?.isLightMode).toBe(true))
    await closeCelebrations(user)

    await openHome()
    await press(user, TODAY, 'walking', 'ウォーキング 30分', 30)
    await press(user, TODAY, 'walking', 'ウォーキング 30分', 0)

    expect((await readDay(TODAY))?.isLightMode).toBe(true)
    expect(await recordedDaysInSettings()).toBe('1日')
  })

  it('取り消しで、ほかの日の記録・ポイントは 1 つも変わらない', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)

    // 架空の過去の記録を 2 日分入れておく
    const profile = await localRepository.getAnyProfile()
    const dayA = addDays(TODAY, -2)
    const dayB = addDays(TODAY, -1)
    await localRepository.saveDayRecord(profile!.id, {
      ...createEmptyDayRecordInput(dayA),
      activityMinutes: { walking: 30, trampoline: 0, dumbbell: 0 },
      memo: '架空のメモ',
    })
    await localRepository.saveDayRecord(profile!.id, {
      ...createEmptyDayRecordInput(dayB),
      activityMinutes: { walking: 0, trampoline: 0, dumbbell: 0 },
      weight: 55.5,
    })
    await reopen(first.unmount)

    const othersBefore = (await allDays()).filter((d) => d.date !== TODAY)
    const pointsBefore = (await allPoints()).filter((p) => !p.startsWith(`${TODAY}:`))

    await press(user, TODAY, 'walking', 'ウォーキング 30分', 30)
    await press(user, TODAY, 'walking', 'ウォーキング 30分', 0)

    expect((await allDays()).filter((d) => d.date !== TODAY)).toEqual(othersBefore)
    expect((await allPoints()).filter((p) => !p.startsWith(`${TODAY}:`))).toEqual(pointsBefore)
    expect(await readDay(TODAY)).toBeUndefined()
    // 体重だけの日（dayB）も「記録した日」のまま
    expect(await recordedDaysInSettings()).toBe('2日')
  })

  it('記録の無い過去の週で入れて取り消しても、甘いもの週ボーナスが残らない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 先々週の水曜（その週は 1 件も記録が無い）
    const pastDay = addDays(startOfWeek(TODAY), -12)
    go(`/record/${pastDay}`)
    await screen.findByRole('button', { name: 'この日を記録する' })
    const pointsBefore = await allPoints()

    await press(user, pastDay, 'walking', 'ウォーキング 30分', 30)
    await press(user, pastDay, 'walking', 'ウォーキング 30分', 0)

    expect(await readDay(pastDay)).toBeUndefined()
    expect(await allPoints()).toEqual(pointsBefore)
  })
})
