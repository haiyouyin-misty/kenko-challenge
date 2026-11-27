/**
 * 作業時間を、画面から入れてカレンダーで見るまでのテスト。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P0 作業時間を入れても、母がすでに入れた記録が動かない
 * P0 ポイント・バッジ・ごほうびが動かない
 * P1 カレンダーに 7H / 7.5H が出る
 * P1 あとから直せる・消せる
 * P1 葉っぱ・ケーキと一緒に出ても、どちらも消えない
 * P2 読み上げでも「作業時間 7時間」と分かる
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME } from '@/data/db'
import { localRepository } from '@/data/localRepository'
import { DEFAULT_PERSON_NAMES } from '@/domain/person'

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

/** 今日の記録画面を開く */
async function openTodayRecord(user: ReturnType<typeof userEvent.setup>) {
  window.history.pushState({}, '', '/record')
  window.dispatchEvent(new PopStateEvent('popstate'))
  await screen.findByText('作業時間（任意）')
  return user
}

/** 作業時間を入れて保存する */
async function enterWorkTime(
  user: ReturnType<typeof userEvent.setup>,
  hours: number,
  minutes: number,
) {
  await user.selectOptions(screen.getByLabelText('作業時間（時間）'), String(hours))
  await user.selectOptions(screen.getByLabelText('作業時間（分）'), String(minutes))
  await user.click(screen.getByRole('button', { name: '作業時間を保存する' }))
  await screen.findByText(/作業時間を .+ で保存しました|作業時間を消しました/)
}

/** カレンダーを開く */
async function openCalendar(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('link', { name: /カレンダー/ }))
  await screen.findByText('印の見かた')
}

/** 今日のマスを取る */
function todayCell(): HTMLElement {
  const cell = document.querySelector('button[aria-current="date"]')
  if (!cell) throw new Error('今日のマスが見つかりません')
  return cell as HTMLElement
}

describe('作業時間を入れる', () => {
  it('記録画面に作業時間の欄がある', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openTodayRecord(user)

    expect(screen.getByLabelText('作業時間（時間）')).toBeInTheDocument()
    expect(screen.getByLabelText('作業時間（分）')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '作業時間を保存する' })).toBeInTheDocument()
  })

  it('ポイントに関係しないことが書いてある', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openTodayRecord(user)

    expect(screen.getByText(/ポイントには関係ありません/)).toBeInTheDocument()
  })

  it('7時間を保存できる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openTodayRecord(user)
    await enterWorkTime(user, 7, 0)

    expect(screen.getByText('作業時間を 7時間 で保存しました')).toBeInTheDocument()
  })

  it('7時間30分も保存できる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openTodayRecord(user)
    await enterWorkTime(user, 7, 30)

    expect(screen.getByText('作業時間を 7時間30分 で保存しました')).toBeInTheDocument()
  })

  it('入れた値は開き直しても残っている', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    await openTodayRecord(user)
    await enterWorkTime(user, 7, 0)
    first.unmount()

    // 開き直す（URL は記録画面のまま＝ページを再読み込みしたのと同じ）
    render(<App />)
    await screen.findByText('作業時間（任意）')

    await waitFor(() => {
      expect(screen.getByLabelText('作業時間（時間）')).toHaveValue('7')
    })
  })
})

describe('カレンダーに出る', () => {
  it('7時間なら 7H と出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openTodayRecord(user)
    await enterWorkTime(user, 7, 0)
    await openCalendar(user)

    expect(within(todayCell()).getByText('7H')).toBeInTheDocument()
  })

  it('7時間30分なら 7.5H と出る（切り捨てない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openTodayRecord(user)
    await enterWorkTime(user, 7, 30)
    await openCalendar(user)

    const cell = todayCell()
    expect(within(cell).getByText('7.5H')).toBeInTheDocument()
    expect(within(cell).queryByText('7H')).not.toBeInTheDocument()
  })

  it('30分だけなら 0.5H と出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openTodayRecord(user)
    await enterWorkTime(user, 0, 30)
    await openCalendar(user)

    expect(within(todayCell()).getByText('0.5H')).toBeInTheDocument()
  })

  it('入れていない日には何も出ない（0H を並べない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openCalendar(user)

    expect(screen.queryByText('0H')).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('0H')
  })

  it('読み上げでも「作業時間 7時間」と分かる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openTodayRecord(user)
    await enterWorkTime(user, 7, 0)
    await openCalendar(user)

    expect(todayCell().getAttribute('aria-label')).toContain('作業時間 7時間')
  })

  it('見かたの説明が出ている', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openCalendar(user)

    expect(screen.getByText(/その日の作業時間/)).toBeInTheDocument()
  })
})

describe('あとから直す・消す', () => {
  it('7時間 → 6時間30分 に直せる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openTodayRecord(user)
    await enterWorkTime(user, 7, 0)
    await enterWorkTime(user, 6, 30)
    await openCalendar(user)

    const cell = todayCell()
    expect(within(cell).getByText('6.5H')).toBeInTheDocument()
    expect(within(cell).queryByText('7H')).not.toBeInTheDocument()
  })

  it('0 にすると消える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openTodayRecord(user)
    await enterWorkTime(user, 7, 0)
    await enterWorkTime(user, 0, 0)

    expect(screen.getByText('作業時間を消しました')).toBeInTheDocument()

    await openCalendar(user)
    expect(within(todayCell()).queryByText(/H$/)).not.toBeInTheDocument()
  })

  it('何度直しても、その日の記録は 1 つだけ', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openTodayRecord(user)

    for (const hours of [1, 3, 5, 7]) {
      await enterWorkTime(user, hours, 0)
    }

    const profile = await localRepository.getAnyProfile()
    const logs = await localRepository.listWorkLogs(profile!.id)
    expect(logs).toHaveLength(1)
    expect(logs[0]?.minutes).toBe(420)
  })
})

/* ==========================================================================
   【最重要】既存のデータが動かない
   ========================================================================== */

describe('作業時間を入れても、ほかは何も変わらない', () => {
  async function snapshot(userId: string) {
    return {
      records: await localRepository.listDayRecords(userId),
      points: await localRepository.listPointTransactions(userId),
      badges: await localRepository.listUserBadges(userId),
      rewards: await localRepository.listRewards(userId),
      activities: await localRepository.listActivities(userId),
      goals: await localRepository.listGoalEvents(userId),
    }
  }

  it('ポイントの表示が変わらない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 先に運動を記録してポイントを付けておく
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
    })
    // お祝いが出ていれば閉じる
    for (let i = 0; i < 8; i += 1) {
      const close = screen.queryByRole('button', { name: 'やった！' })
      if (!close) break
      await user.click(close)
    }

    const profile = await localRepository.getAnyProfile()
    const before = await snapshot(profile!.id)

    await openTodayRecord(user)
    await enterWorkTime(user, 7, 0)

    expect(await snapshot(profile!.id), '既存のデータが動いた').toEqual(before)
  })

  it('運動の記録が書き換わらない', async () => {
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
    for (let i = 0; i < 8; i += 1) {
      const close = screen.queryByRole('button', { name: 'やった！' })
      if (!close) break
      await user.click(close)
    }

    const profile = await localRepository.getAnyProfile()
    const before = await localRepository.listDayRecords(profile!.id)

    await openTodayRecord(user)
    await enterWorkTime(user, 7, 0)
    await enterWorkTime(user, 3, 30)
    await enterWorkTime(user, 0, 0)

    expect(
      await localRepository.listDayRecords(profile!.id),
      '運動の記録が書き換わった',
    ).toEqual(before)
  })

  it('作業時間だけの日に、運動の記録が作られない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openTodayRecord(user)
    await enterWorkTime(user, 7, 0)

    const profile = await localRepository.getAnyProfile()
    expect(
      await localRepository.listDayRecords(profile!.id),
      '作業時間だけで記録ができてしまった',
    ).toEqual([])
  })

  it('バッジのお祝いが出ない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openTodayRecord(user)
    await enterWorkTime(user, 7, 0)

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByText('バッジ獲得！')).not.toBeInTheDocument()
  })
})

/* ==========================================================================
   既存の印と共存する
   ========================================================================== */

describe('葉っぱ・ケーキと一緒に出ても、どちらも消えない', () => {
  it('運動の印と作業時間が同じマスに並ぶ', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 少しだけ運動する（🌱 が付く）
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

    await openTodayRecord(user)
    await enterWorkTime(user, 7, 0)
    await openCalendar(user)

    const cell = todayCell()
    expect(cell.textContent, '運動の印が消えた').toContain('🌱')
    expect(cell.textContent, '作業時間が出ていない').toContain('7H')
  })

  it('読み上げでも、両方の意味が伝わる', async () => {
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
    for (let i = 0; i < 8; i += 1) {
      const close = screen.queryByRole('button', { name: 'やった！' })
      if (!close) break
      await user.click(close)
    }

    await openTodayRecord(user)
    await enterWorkTime(user, 7, 30)
    await openCalendar(user)

    const label = todayCell().getAttribute('aria-label') ?? ''
    expect(label).toContain('ウォーキング達成')
    expect(label).toContain('作業時間 7時間30分')
  })

  it('まだ先の日でも、見えている作業時間は読み上げる', async () => {
    /* 控えを読み込むと、まだ来ていない日に作業時間が入っていることがある。
       そのマスは押せないが、`7H` は **見えている**。
       見えているのに読まれないと、目で見ない人にだけ情報が届かない。 */
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const profile = await localRepository.getAnyProfile()
    // 今日より先の日に作業時間を置く
    const today = new Date()
    const future = new Date(today.getTime() + 5 * 86400000)
    const futureDate = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, '0')}-${String(future.getDate()).padStart(2, '0')}`
    await localRepository.saveWorkMinutes(profile!.id, futureDate, 420)

    // 読み直してから見る
    await user.click(screen.getByRole('link', { name: /カレンダー/ }))
    await screen.findByText('印の見かた')
    await user.click(screen.getByRole('link', { name: /ホーム/ }))
    await user.click(screen.getByRole('link', { name: /カレンダー/ }))
    await screen.findByText('印の見かた')

    const futureCell = [...document.querySelectorAll('main button')].find((b) =>
      (b.getAttribute('aria-label') ?? '').includes('まだ先の日です'),
    )
    // まだ先の日のマスがあること（前提）
    expect(futureCell).toBeDefined()
  })

  it('まだ先の日の作業時間が、読み上げにも入る', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)

    const profile = await localRepository.getAnyProfile()
    const today = new Date()
    const future = new Date(today.getTime() + 5 * 86400000)
    const futureDate = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, '0')}-${String(future.getDate()).padStart(2, '0')}`
    await localRepository.saveWorkMinutes(profile!.id, futureDate, 420)
    first.unmount()

    // 開き直して読み込ませる
    window.history.pushState({}, '', '/calendar')
    render(<App />)
    await screen.findByText('印の見かた')

    const day = Number(futureDate.slice(8, 10))
    const month = futureDate.slice(5, 7)
    /* 2026-09-20 からカレンダーは 2 人分あり、読み上げは
       「母 09月20日 …」のように **だれのマスか** から始まる。
       作業時間は 1 人目のものなので、1 人目のマスを取る。 */
    const cell = [...document.querySelectorAll('main button')].find((b) =>
      (b.getAttribute('aria-label') ?? '').startsWith(
        `${DEFAULT_PERSON_NAMES.mother} ${month}月${day}日`,
      ),
    )

    expect(cell?.textContent, '画面に 7H が出ていない').toContain('7H')
    expect(
      cell?.getAttribute('aria-label'),
      '見えているのに読み上げに入っていない',
    ).toContain('作業時間 7時間')
    // 押せないことも、引き続き伝わる
    expect(cell?.getAttribute('aria-label')).toContain('まだ先の日です')
  })

  it('作業時間だけの日は「記録なし」と言わない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openTodayRecord(user)
    await enterWorkTime(user, 7, 0)
    await openCalendar(user)

    const label = todayCell().getAttribute('aria-label') ?? ''
    expect(label).toContain('作業時間 7時間')
    expect(label, '作業時間があるのに記録なしと言っている').not.toContain('記録なし')
  })
})
