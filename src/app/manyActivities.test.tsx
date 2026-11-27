/**
 * 運動をたくさん増やしたときの見張り。
 *
 * ── なぜ必要か ──────────────────────────────────
 * 本人が自由に運動を増やせるようにした結果、
 * 上限（12 種目）まで増える可能性がある。
 * ところが **上限まわりのテストが 1 件も無かった**。
 *
 * 気にしたいこと:
 *   - 12 種目でも画面が壊れない（横スクロールを出さない・全部並ぶ）
 *   - 13 種目めは断る。そのとき **やさしい言葉で理由と次の手** を伝える
 *   - 断られたあとも、これまでの運動は無事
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
import { LocalHealthRepository } from '@/data/localRepository'
import { MAX_ACTIVE_ACTIVITIES } from '@/domain/types'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
})

afterEach(async () => {
  await closeDB()
})

/** 上限いっぱいまで運動が入っている状態を作る */
async function seedFullOfActivities(): Promise<{ userId: string; names: string[] }> {
  const repo = new LocalHealthRepository()
  const profile = await repo.setupNewUser({
    displayName: 'テストさん',
    goal: null,
    periodTrackingEnabled: false,
    createDefaultRewards: true,
  })

  const existing = (await repo.listActivities(profile.id)).filter((a) => !a.archived)
  const names = existing.map((activity) => activity.name)

  // 既定の 3 種目に足して、上限まで埋める
  let index = 1
  while (names.length < MAX_ACTIVE_ACTIVITIES) {
    const name = `じぶんの運動${index}`
    await repo.addActivity(profile.id, { name, targetMinutes: 15 })
    names.push(name)
    index += 1
  }

  return { userId: profile.id, names }
}

describe('上限いっぱいの運動があるとき', () => {
  it('下ごしらえが効いている（12 種目ある）', async () => {
    const { userId } = await seedFullOfActivities()
    const repo = new LocalHealthRepository()
    const active = (await repo.listActivities(userId)).filter((a) => !a.archived)
    expect(active).toHaveLength(MAX_ACTIVE_ACTIVITIES)
  })

  it('ホームに全部並ぶ（どれも欠けない）', async () => {
    const { names } = await seedFullOfActivities()
    await closeDB()

    render(<App />)
    await screen.findByText('今日の運動')

    for (const name of names) {
      expect(
        screen.getAllByRole('heading', { name: new RegExp(name) }).length,
        `「${name}」が出ていない`,
      ).toBeGreaterThan(0)
    }
  })

  it('今日のミッションにも全部並ぶ', async () => {
    const { names } = await seedFullOfActivities()
    await closeDB()

    render(<App />)
    await screen.findByText('今日のミッション')

    const body = document.body.textContent ?? ''
    for (const name of names) {
      expect(body, `ミッションに「${name}」が無い`).toContain(name)
    }
  })

  it('画面が壊れない（NaN や undefined を出さない）', async () => {
    await seedFullOfActivities()
    await closeDB()

    render(<App />)
    await screen.findByText('今日の運動')

    const body = document.body.textContent ?? ''
    expect(body).not.toContain('NaN')
    expect(body).not.toContain('undefined')
  })

  it('カレンダーとレポートも開ける', async () => {
    await seedFullOfActivities()
    await closeDB()

    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('今日の運動')

    await user.click(screen.getByRole('link', { name: /カレンダー/ }))
    expect(await screen.findByText('印の見かた')).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: /レポート/ }))
    expect(await screen.findByText('今月できたこと')).toBeInTheDocument()
  })
})

describe('上限を超えて増やそうとしたとき', () => {
  it('やさしい言葉で、次にどうすればよいかを伝える', async () => {
    const { userId } = await seedFullOfActivities()
    const repo = new LocalHealthRepository()

    await expect(
      repo.addActivity(userId, { name: 'あふれる運動', targetMinutes: 20 }),
    ).rejects.toThrow('ACTIVITY_LIMIT')

    await closeDB()

    // 画面から追加しようとすると、案内が出る
    const user = userEvent.setup()
    window.history.pushState({}, '', '/activities')
    render(<App />)
    await screen.findByText('いまの運動')

    await user.type(screen.getByLabelText('運動の名前'), 'あふれる運動')
    await user.click(screen.getByRole('button', { name: '追加する' }))

    expect(
      await screen.findByText(
        '運動はこれ以上ふやせません。使っていないものを消してからお試しください。',
      ),
    ).toBeInTheDocument()
  })

  it('断られても、これまでの運動は無事', async () => {
    const { userId, names } = await seedFullOfActivities()
    const repo = new LocalHealthRepository()

    await repo
      .addActivity(userId, { name: 'あふれる運動', targetMinutes: 20 })
      .catch(() => undefined)

    const active = (await repo.listActivities(userId)).filter((a) => !a.archived)
    expect(active).toHaveLength(MAX_ACTIVE_ACTIVITIES)
    expect(active.map((a) => a.name).sort()).toEqual([...names].sort())
  })

  it('責める言い方をしない', async () => {
    const { userId } = await seedFullOfActivities()
    const repo = new LocalHealthRepository()
    await repo
      .addActivity(userId, { name: 'あふれる運動', targetMinutes: 20 })
      .catch(() => undefined)
    await closeDB()

    const user = userEvent.setup()
    window.history.pushState({}, '', '/activities')
    render(<App />)
    await screen.findByText('いまの運動')

    await user.type(screen.getByLabelText('運動の名前'), 'あふれる運動')
    await user.click(screen.getByRole('button', { name: '追加する' }))
    await screen.findByText(/これ以上ふやせません/)

    const body = document.body.textContent ?? ''
    for (const word of ['エラー', '失敗', 'ダメ', '不正']) {
      expect(body, `「${word}」が出ている`).not.toContain(word)
    }
  })
})
