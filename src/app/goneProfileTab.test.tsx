/**
 * 別のタブで記録を消したあとの、消す前のままの画面（2026-12-17）。
 *
 * この画面は開いたまま、**別の接続**（＝別のタブ）で全部消す・別の人で始め直す。
 * そのあと、この画面で保存・書き出しをする。
 *
 * ── 守ること ──────────────────────────────────
 * 1. 保存されていないのに「達成」「保存しました」「お祝い」「+10pt」を出さない
 * 2. 「もう一度お試しください」ではなく、**この画面を開き直す** ことを伝える
 *    （何度押しても保存できないため）。その案内は、読み終わる前に消さない
 * 3. 保存庫は 1 行も変わらない
 * 4. ふつうの保存の失敗・読み直しだけの失敗とは、取り違えない
 * ──────────────────────────────────────────────
 *
 * 保存庫の側の決めごとは `src/data/profileGone.test.ts`。
 * 本物の 2 つのタブでの確認は、これとは別にブラウザで行う。使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB, openDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME, getDB, type HealthDB, type HealthDBSchema } from '@/data/db'
import { LocalHealthRepository, localRepository } from '@/data/localRepository'
import { todayJst } from '@/domain/date'

type User = ReturnType<typeof userEvent.setup>

const REOPEN = /ほかの画面（タブ）で、記録が消されたか、新しく始められています。この画面を開き直してください。/
const SUCCESS = /達成！|保存しました|追加しました|消しました|もどしました|書き出しました|やった！|\+\d+pt/

let TODAY = ''
let userId = ''
let connection: HealthDB | null = null
let otherTab: LocalHealthRepository

const person = (displayName: string) => ({
  displayName,
  periodTrackingEnabled: true,
  createDefaultRewards: true,
  goal: { title: '架空の検診', date: '2026-10-01', type: 'healthCheckup' as const },
})

beforeEach(async () => {
  TODAY = todayJst()
  await closeDB()
  await deleteDB(DB_NAME)
  userId = (await localRepository.setupNewUser(person('テスト花子'))).id
  await localRepository.saveGoalEvent({
    id: 'g2', userId, title: '架空の旅行', date: '2026-12-01', type: 'trip', memo: '',
    isPrimary: false, createdAt: '2026-08-01T00:00:00.000Z', updatedAt: '2026-08-01T00:00:00.000Z',
  })
  connection = await openDB<HealthDBSchema>(DB_NAME)
  otherTab = new LocalHealthRepository(async () => connection as HealthDB)
})

afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  connection?.close()
  connection = null
  await closeDB()
})

async function open(path: string, ready: string | RegExp): Promise<User> {
  window.history.pushState({}, '', path)
  render(<App />)
  await screen.findAllByText(ready)
  return userEvent.setup()
}

async function snapshot(): Promise<Record<string, string[]>> {
  const db = await getDB()
  const out: Record<string, string[]> = {}
  for (const store of Array.from(db.objectStoreNames)) {
    out[store] = (await db.getAll(store)).map((row) => JSON.stringify(row)).sort()
  }
  return out
}

const press = (user: User, name: string | RegExp, n = 0) =>
  user.click(screen.getAllByRole('button', { name })[n])
const bodyText = () => document.body.textContent ?? ''

/** 別のタブで全部消す。`restart` なら、続けて別の人で始める */
async function clearInOtherTab(restart: boolean) {
  await otherTab.clearAll()
  if (!restart) return
  const now = (await otherTab.setupNewUser(person('始め直した人'))).id
  await otherTab.saveDayRecord(now, { date: TODAY, activityMinutes: { trampoline: 30 } })
}

describe('運動を記録したとき', () => {
  it.each([
    ['ホーム・すべて消されたあと', '/', /テスト花子さん/, false],
    ['ホーム・別の人で始め直されたあと', '/', /テスト花子さん/, true],
    ['くわしい記録・すべて消されたあと', '/record', /さんの記録/, false],
    ['くわしい記録・別の人で始め直されたあと', '/record', /さんの記録/, true],
  ])('%s: 達成と出さず、開き直すことを伝える', async (_name, path, ready, restart) => {
    const user = await open(path, ready)
    await clearInOtherTab(restart)
    const before = await snapshot()

    await press(user, 'ウォーキング 30分')
    await screen.findByText(REOPEN)
    expect(bodyText()).toContain('保存できませんでした。')
    expect(bodyText()).not.toMatch(SUCCESS)
    expect(screen.getByRole('button', { name: '開き直す' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(await snapshot()).toEqual(before)
  })

  it('案内は、ふだんの知らせが消える時間を過ぎても残る', async () => {
    const user = await open('/', /テスト花子さん/)
    await clearInOtherTab(false)
    await press(user, 'ウォーキング 30分')
    await screen.findByText(REOPEN)
    await act(() => new Promise((resolve) => setTimeout(resolve, 3600)))
    expect(screen.getByText(REOPEN)).toBeInTheDocument()
  })

  it('書いたメモは、画面に残る（写してから開き直せる）', async () => {
    const user = await open('/record', /さんの記録/)
    await user.type(screen.getByLabelText('ひとことメモ'), '架空のメモ')
    await clearInOtherTab(true)
    const before = await snapshot()
    await press(user, '今日を記録する')
    await screen.findByText(REOPEN)
    expect(screen.getByLabelText('ひとことメモ')).toHaveValue('架空のメモ')
    expect(window.location.pathname).toBe('/record')
    expect(await snapshot()).toEqual(before)
  })

  it('開き直すと、いまの人の画面になり、ふつうに記録できる', async () => {
    await clearInOtherTab(true)
    const user = await open('/', /始め直した人さん/)
    await press(user, 'ウォーキング 30分')
    await screen.findByText('ウォーキング達成！', { exact: false })
    expect(bodyText()).not.toMatch(REOPEN)
  })
})

describe('ほかの保存・書き出し', () => {
  type Case = [string, string, string | RegExp, (user: User) => Promise<unknown>]
  const CASES: Case[] = [
    ['目標を足す', '/goals', /架空の旅行/, async (user) => {
      await press(user, '目標の日を追加する')
      fireEvent.change(screen.getByLabelText('いつですか？'), { target: { value: '2026-11-11' } })
      await press(user, '追加する')
    }],
    ['目標をホームに表示', '/goals', /架空の旅行/, (user) => press(user, 'ホームに表示')],
    ['ごほうびを変える', '/rewards', /ごほうび/, async (user) => {
      await press(user, /を変える$/)
      await user.type(screen.getByLabelText('ひとこと（任意）'), '架空')
      await press(user, 'この内容にする')
    }],
    ['運動を足す', '/activities', /トランポリン/, async (user) => {
      await user.type(screen.getByLabelText('運動の名前'), '体操')
      await press(user, '追加する')
    }],
    ['運動を変える', '/activities', /トランポリン/, async (user) => {
      await press(user, '変える', 1)
      await user.type(screen.getByDisplayValue('トランポリン'), '2')
      await press(user, '保存する')
    }],
    ['運動を消す', '/activities', /トランポリン/, async (user) => {
      await press(user, 'トランポリンを消す')
      await press(user, '消す')
    }],
    ['からだの記録を使わない', '/settings', '設定', (user) =>
      press(user, 'からだの記録を使わない')],
    ['からだの記録', '/period', 'からだの記録', async (user) => {
      await press(user, /記録を追加/)
      fireEvent.change(screen.getByLabelText('はじまった日'), { target: { value: TODAY } })
      await press(user, '記録する')
    }],
    ['作業時間', '/record', /さんの記録/, async (user) => {
      await user.selectOptions(screen.getByLabelText('作業時間（時間）'), '7')
      await press(user, '作業時間を保存する')
    }],
    ['登山を始める', '/climb', /登山を始める/, (user) => press(user, '登山を始める')],
    ['アバター', '/climb/avatar', /ナチュラル/, (user) => press(user, 'ナチュラル（女性）')],
    ['控えの書き出し', '/settings', '設定', (user) => press(user, '記録を書き出す')],
  ]

  it.each(CASES)('%s', async (_name, path, ready, operate) => {
    const createObjectURL = vi.fn(() => 'blob:x')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }))
    const user = await open(path, ready)
    await clearInOtherTab(true)
    const before = await snapshot()

    await operate(user)
    await screen.findByText(REOPEN)
    expect(bodyText()).not.toMatch(SUCCESS)
    expect(await snapshot()).toEqual(before)
    // 戻せない控えのファイルを作っていない
    expect(createObjectURL).not.toHaveBeenCalled()
  })

  it('消した運動をもどす', async () => {
    await localRepository.archiveActivity('trampoline', userId)
    const user = await open('/activities', /消した運動/)
    await clearInOtherTab(true)
    const before = await snapshot()
    await press(user, 'もどす')
    await screen.findByText(REOPEN)
    expect(bodyText()).not.toMatch(SUCCESS)
    expect(await snapshot()).toEqual(before)
  })
})

describe('ほかの失敗と取り違えない', () => {
  it('ふつうの保存の失敗では「もう一度お試しください」のまま。知らせは自動で消える', async () => {
    const user = await open('/', /テスト花子さん/)
    vi.spyOn(localRepository, 'saveDayRecord').mockRejectedValue(new Error('架空の失敗'))
    await press(user, 'ウォーキング 30分')
    await screen.findByText('保存できませんでした。もう一度お試しください。')
    expect(screen.queryByRole('button', { name: '開き直す' })).not.toBeInTheDocument()
    expect(bodyText()).not.toMatch(REOPEN)
    await waitFor(() => expect(screen.queryByText(/保存できませんでした/)).not.toBeInTheDocument(), {
      timeout: 4500,
    })
  })

  it('保存できたあとの読み直しのときに消されていたら、「保存できませんでした」とは言わない', async () => {
    const user = await open('/', /テスト花子さん/)
    const { listActivities } = localRepository
    vi.spyOn(localRepository, 'listActivities').mockImplementation(async (id) => {
      await clearInOtherTab(false)
      return listActivities.call(localRepository, id)
    })
    await press(user, 'ウォーキング 30分')
    await screen.findByText('データを読み込めませんでした')
    expect(bodyText()).not.toContain('保存できませんでした')
    expect(Object.values(await snapshot()).flat()).toEqual([])
  })
})

describe('持ち主の分からない控えを読み込んだとき', () => {
  it('「もどしました」と出さず、保存庫は 1 行も変わらない', async () => {
    const backup = await localRepository.exportAll(userId)
    const file = {
      ...backup,
      profile: null,
      dayRecords: [{ id: 'x', userId: '消された人', date: TODAY, walkingMinutes: 30 }],
    }
    const user = await open('/settings', '設定')
    const before = await snapshot()
    await user.upload(
      screen.getByLabelText('書き出した記録のファイルを選ぶ'),
      new File([JSON.stringify(file)], 'backup.json', { type: 'application/json' }),
    )
    expect((await screen.findByRole('status')).textContent).toBe(
      'この控えは、だれの記録かが分からないため、読み込みませんでした。いまの記録はそのままです。',
    )
    expect(bodyText()).not.toContain('もどしました')
    expect(await snapshot()).toEqual(before)
  })
})
