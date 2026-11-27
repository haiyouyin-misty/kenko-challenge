/**
 * 保存まわりの関数が「作り直されない」ことを見張るテスト。
 *
 * ── なぜこれを見張るのか ────────────────────────
 * 運動カード（`ActivityInput`）は `memo` で包んである。
 * しかし渡す関数が保存のたびに新しくなると `memo` は効かず、
 * 1 つ押すだけで **並んでいる運動カードが全部描き直される**。
 *
 * 運動を 6 個・8 個と増やせるようになったので、ここが効くかどうかで
 * 描画の重さが変わる。Android のように描画が苦しい端末では体感に出る。
 *
 * ⚠️ これは「関数が作り直されないこと」を確かめるテスト。
 *    母親の Android で軽くなったことの確認にはならない。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切書かない。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import { deleteDB } from 'idb'
import { closeDB, DB_NAME } from '@/data/db'
import { LocalHealthRepository } from '@/data/localRepository'
import { AppDataProvider } from './AppDataProvider'
import { useAppData } from './appData'

const FIXED_NOW = new Date('2026-08-03T03:00:00.000Z')

/** 描画のたびに、渡ってきた関数の同一性を記録する見張り役 */
interface Captured {
  saveActivityMinutes: unknown[]
  saveRecord: unknown[]
  saveToday: unknown[]
  addActivity: unknown[]
  renderCount: number
}

let captured: Captured

function Probe() {
  const data = useAppData()

  if (data.status === 'ready') {
    captured.renderCount += 1
    captured.saveActivityMinutes.push(data.saveActivityMinutes)
    captured.saveRecord.push(data.saveRecord)
    captured.saveToday.push(data.saveToday)
    captured.addActivity.push(data.addActivity)
  }

  return (
    <div>
      <span data-testid="status">{data.status}</span>
      <span data-testid="points">{data.totalPoints}</span>
      <button
        type="button"
        onClick={() => void data.saveActivityMinutes(data.today, 'walking', 30)}
      >
        ウォーキングを記録
      </button>
      <button
        type="button"
        onClick={() => void data.saveActivityMinutes(data.today, 'trampoline', 30)}
      >
        トランポリンを記録
      </button>
    </div>
  )
}

/** 同じ関数がずっと使い回されているか */
function allSame(list: unknown[]): boolean {
  return list.every((item) => item === list[0])
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(FIXED_NOW)
  await closeDB()
  await deleteDB(DB_NAME)

  const repo = new LocalHealthRepository()
  await repo.setupNewUser({
    displayName: 'テストさん',
    periodTrackingEnabled: false,
    createDefaultRewards: false,
  })

  captured = {
    saveActivityMinutes: [],
    saveRecord: [],
    saveToday: [],
    addActivity: [],
    renderCount: 0,
  }
  /* ⚠️ ここで `vi.useRealTimers()` を呼ばないこと。
     共通設定（`src/test/setup.ts`）が「今日」を水曜に固定しているのを
     打ち消してしまう。本物の日付に戻すと、**日曜日だけ** 甘いものの
     週ボーナス（+20）が乗り、`points` が 10 ではなく 30 になって、
     この 3 件が待ちぼうけのまま時間切れになる。
     実際に 2026-08-23（日）でそうなった。 */
})

afterEach(async () => {
  await closeDB()
  vi.useRealTimers()
})

describe('保存の関数が作り直されないこと', () => {
  it('記録を保存しても、保存の関数は同じまま', async () => {
    render(
      <AppDataProvider>
        <Probe />
      </AppDataProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('status')).toHaveTextContent('ready')
    })

    const rendersBefore = captured.renderCount

    await act(async () => {
      screen.getByRole('button', { name: 'ウォーキングを記録' }).click()
    })

    // 保存が反映されるまで待つ
    await waitFor(() => {
      expect(screen.getByTestId('points')).toHaveTextContent('10')
    })

    // 保存によって描画は起きている（＝テストが素通りしていない）
    expect(captured.renderCount).toBeGreaterThan(rendersBefore)

    // それでも関数は作り直されていない
    expect(allSame(captured.saveActivityMinutes)).toBe(true)
    expect(allSame(captured.saveRecord)).toBe(true)
    expect(allSame(captured.addActivity)).toBe(true)
  })

  it('続けて 2 回保存しても、関数は同じまま', async () => {
    render(
      <AppDataProvider>
        <Probe />
      </AppDataProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('status')).toHaveTextContent('ready')
    })

    await act(async () => {
      screen.getByRole('button', { name: 'ウォーキングを記録' }).click()
    })
    await waitFor(() => {
      expect(screen.getByTestId('points')).toHaveTextContent('10')
    })

    await act(async () => {
      screen.getByRole('button', { name: 'トランポリンを記録' }).click()
    })
    // 10 + 10 + 両方ボーナス 5
    await waitFor(() => {
      expect(screen.getByTestId('points')).toHaveTextContent('25')
    })

    expect(allSame(captured.saveActivityMinutes)).toBe(true)
    expect(allSame(captured.saveRecord)).toBe(true)
    expect(allSame(captured.saveToday)).toBe(true)
  })

  it('保存の関数は、記録が増えても中身が古くならない', async () => {
    render(
      <AppDataProvider>
        <Probe />
      </AppDataProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('status')).toHaveTextContent('ready')
    })

    // 1 回目：ウォーキング
    await act(async () => {
      screen.getByRole('button', { name: 'ウォーキングを記録' }).click()
    })
    await waitFor(() => {
      expect(screen.getByTestId('points')).toHaveTextContent('10')
    })

    /* 2 回目：トランポリン。
       関数が使い回されていても、**最新の記録を見て** 合算されること。
       ここが壊れると「片方を押すともう片方が消える」ことになる。 */
    await act(async () => {
      screen.getByRole('button', { name: 'トランポリンを記録' }).click()
    })
    await waitFor(() => {
      expect(screen.getByTestId('points')).toHaveTextContent('25')
    })
  })
})
