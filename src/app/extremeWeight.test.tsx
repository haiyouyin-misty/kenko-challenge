/**
 * とんでもない体重の値が入っていたときの調査。
 *
 * ── なぜここを見るか ────────────────────────────
 * 画面から入れる体重は 20〜300 の範囲で確かめている。
 * けれど **控えの取り込みは体重を確かめていない**。
 *
 * 控えは人が触れるファイルなので、
 * 手で編集する / 別の道具で作る / 壊れる、のいずれでも
 * 範囲外の値が入りうる。
 *
 * 体重はグラフの縦軸になる。異常な値が 1 つあるだけで
 * 目盛りが壊れ、ほかの日の変化がまったく読めなくなる。
 * 最悪、画面が落ちる。
 *
 * ここでは
 *   - 画面が落ちない
 *   - `NaN` / `Infinity` を出さない
 *   - ほかの内容は読める
 * ことを確かめる。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME, getDB } from '@/data/db'
import { localRepository } from '@/data/localRepository'

const USER = 'weight-user'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
})

afterEach(async () => {
  await closeDB()
})

/** 体重だけがおかしい記録を直接置く（画面からは入れられない値） */
async function seedWeights(values: unknown[]) {
  await localRepository.saveProfile({
    id: USER,
    displayName: 'テストさん',
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
  })
  await localRepository.saveAppSettings({
    id: USER,
    userId: USER,
    periodTrackingEnabled: false,
    onboardingCompleted: true,
    updatedAt: '2026-08-01T00:00:00.000Z',
  })

  const db = await getDB()
  let day = 10
  for (const weight of values) {
    const date = `2026-08-${String(day).padStart(2, '0')}`
    await db.put('dayRecords', {
      id: `weird-${day}`,
      userId: USER,
      date,
      activityMinutes: { walking: 30 },
      activityTargets: { walking: 30 },
      walkingMinutes: 30,
      trampolineMinutes: 0,
      dumbbellMinutes: 0,
      ateSweets: false,
      condition: null,
      hasPain: false,
      painNote: '',
      memo: '',
      weight,
      isLightMode: false,
      createdAt: `${date}T00:00:00.000Z`,
      updatedAt: `${date}T00:00:00.000Z`,
    } as never)
    day += 1
  }
}

async function openReport(user: ReturnType<typeof userEvent.setup>) {
  render(<App />)
  await screen.findByText(/テストさん/)
  await user.click(screen.getByRole('link', { name: /レポート/ }))
  await screen.findByRole('heading', { level: 1 })
}

const CASES: [string, unknown[]][] = [
  ['とても大きい値', [99999, 100000]],
  ['負の値', [-50, -60]],
  ['0', [0, 0]],
  ['文字列', ['ろくじゅう', 'ななじゅう']],
  ['Infinity', [Number.POSITIVE_INFINITY, 60]],
  ['NaN', [Number.NaN, 60]],
  ['null と数値', [null, 60]],
  /* 桁が落ちる数をそのまま書くと lint に止められる。
     控えの中身は JSON（＝文字列）から来るので、同じように文字列から作る。 */
  ['小数がとても長い', [Number('55.123456789012345'), Number('56.987654321098765')]],
]

/* 1 ケースにつき 1 回だけ描く。
   ── なぜまとめたか ──────────────────────────────
   はじめは「落ちないこと」と「おかしな文字を出さないこと」を
   別々のテストにしていた。すると同じ画面を 2 回描くことになり、
   8 ケースで 16 回。1 件が **15 秒かかって時間切れ**になった。
   まれにしか落ちないテストは、無いより悪い（罠 5-B）。
   確かめる中身は減らさず、描く回数だけを半分にする。 */
describe('体重の値がおかしくても、レポートが開ける', () => {
  for (const [label, values] of CASES) {
    it(`${label} でも、落ちずに・おかしな文字も出ない`, async () => {
      await seedWeights(values)
      const user = userEvent.setup()
      await openReport(user)

      // 画面が生きている
      expect(document.querySelector('main')).toBeInTheDocument()
      const body = document.body.textContent ?? ''
      expect(body.trim().length).toBeGreaterThan(50)

      // 母に意味の分からない文字を見せない
      for (const word of ['NaN', 'Infinity', 'undefined', 'null']) {
        expect(body, `「${word}」が画面に出ている`).not.toContain(word)
      }
    })
  }
})

describe('体重の値がおかしくても、ほかの内容は読める', () => {
  it('今週のまとめは出る', async () => {
    await seedWeights([Number.NaN, Number.POSITIVE_INFINITY])
    const user = userEvent.setup()
    await openReport(user)

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('今週のまとめ')
    expect(screen.getByText('体重の記録')).toBeInTheDocument()
  })

  it('メニューが使える（ほかの画面へ移れる）', async () => {
    await seedWeights([99999, -50])
    const user = userEvent.setup()
    await openReport(user)

    await user.click(screen.getByRole('link', { name: /カレンダー/ }))
    expect(await screen.findByText('印の見かた')).toBeInTheDocument()
  })
})
