/**
 * 「おやすみの日」🌿 を、画面から確かめるテスト（2026-12-01 ご本人の指示）。
 *
 * ── 決めたこと ──────────────────────────────────
 * 🌿 は「本人が運動をせずにおやすみにした日」。
 * くわしい記録で「今日はおやすみ」を選び、運動を 1 分も記録していない日だけに付く。
 * おやすみを選んでいても運動を記録した日は、運動の印（🌱 など）だけを出す。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P0 おやすみ（運動 0 分）→ カレンダーに 🌿・読み上げに「おやすみの日」
 * P0 そのあと運動を記録 → 🌿 は消え、運動の印になる。**記録は書き換えない**
 *    （おやすみの選択は残る。動いた分もそのまま残る）
 * P1 ホームの一言・ミッションが「休む」内容になり、運動したら元に戻る
 * P1 以前の言い方（軽め・コンディション調整）が画面に残っていない
 * P1 「今月 X日」が、ホーム・カレンダー・レポートで食い違わない（おやすみの日も同じように入る）
 *
 * テストの「今日」は 2026-08-19（水）に固定してある（src/test/setup.ts）。
 * 使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME, getDB } from '@/data/db'
import { getActivityMinutes } from '@/domain/activities'
import { DEFAULT_PERSON_NAMES } from '@/domain/person'

const REST_MESSAGE = '今日はおやすみの日です。ゆっくり休みましょう'
const REST_HELP = '運動を休む日です。おやすみの日も、続けている日として数えます'
const MOVED_HINT = '運動を記録した日は、カレンダーにはおやすみの印（🌿）ではなく、運動の印が付きます'
const LEGEND = 'おやすみの日（運動を休むと本人が決めた日）'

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

/** バッジのお祝いが出ていたら閉じる（順番待ちで複数出ることがある） */
async function closeCelebrations(user: ReturnType<typeof userEvent.setup>) {
  for (let i = 0; i < 8; i += 1) {
    const close = screen.queryByRole('button', { name: 'やった！' })
    if (!close) break
    await user.click(close)
  }
}

/** 1 人目のカレンダーの、今日（8月19日）のマス */
function todayCell(): HTMLElement {
  const calendar = screen.getByRole('region', { name: DEFAULT_PERSON_NAMES.mother })
  const cell = within(calendar)
    .getAllByRole('button')
    .find((button) =>
      (button.getAttribute('aria-label') ?? '').startsWith(
        `${DEFAULT_PERSON_NAMES.mother} 08月19日`,
      ),
    )
  if (!cell) throw new Error('今日のマスが見つからない')
  return cell
}

async function openCalendar() {
  go('/calendar')
  await screen.findByRole('heading', { level: 1, name: 'カレンダー' })
}

async function openHome() {
  go('/')
  await screen.findByText(/テスト花子さん/)
}

/** 今日を「おやすみ」（運動 0 分）で保存する。くわしい記録の画面から、本人と同じ操作で。 */
async function saveRestToday(user: ReturnType<typeof userEvent.setup>) {
  go('/record')
  await screen.findByRole('button', { name: '今日を記録する' })
  await user.click(screen.getByRole('button', { name: '今日はおやすみ' }))
  await user.click(screen.getByRole('button', { name: '今日を記録する' }))
  const db = await getDB()
  await waitFor(async () => expect(await db.getAll('dayRecords')).toHaveLength(1))
  await closeCelebrations(user)
}

describe('おやすみの日 🌿（運動をせずにおやすみにした日）', () => {
  it('【P0】おやすみ（0 分）は 🌿。あとで運動を記録すると 🌿 は消え、記録は書き換えない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await saveRestToday(user)

    const db = await getDB()
    const [saved] = await db.getAll('dayRecords')
    expect(saved!.isLightMode, '前提: おやすみを選んで保存した').toBe(true)
    expect(getActivityMinutes(saved!, 'walking'), '前提: 運動は 0 分').toBe(0)

    // ── カレンダー: 🌿 と「おやすみの日」 ──
    await openCalendar()
    expect(todayCell().getAttribute('aria-label')).toContain('おやすみの日')
    expect(todayCell().textContent).toContain('🌿')
    expect(todayCell().textContent).not.toContain('🌱')
    expect(screen.getByText(LEGEND)).toBeInTheDocument()

    // ── ホーム: 休む一言と「ゆっくり休む」 ──
    await openHome()
    expect(screen.getByText(REST_MESSAGE)).toBeInTheDocument()
    expect(screen.getByText('ゆっくり休む')).toBeInTheDocument()

    // ── そのあと、ホームでウォーキングを 10 分記録する ──
    await user.click(screen.getByRole('button', { name: 'ウォーキング 10分' }))
    await waitFor(async () => {
      const [record] = await db.getAll('dayRecords')
      expect(getActivityMinutes(record!, 'walking')).toBe(10)
    })
    await closeCelebrations(user)

    // 記録は書き換えない: おやすみの選択は残り、動いた 10 分もそのまま
    const [afterMove] = await db.getAll('dayRecords')
    expect(afterMove!.isLightMode, 'おやすみの選択を勝手に外していない').toBe(true)
    expect(getActivityMinutes(afterMove!, 'walking')).toBe(10)

    // ホーム: 休む一言は消え、ミッションも「休む」ではなくなる
    await waitFor(() => expect(screen.queryByText(REST_MESSAGE)).toBeNull())
    expect(screen.queryByText('ゆっくり休む')).toBeNull()

    // カレンダー: 🌿 は消え、少し運動（🌱）になる
    await openCalendar()
    const label = todayCell().getAttribute('aria-label') ?? ''
    expect(label).not.toContain('おやすみの日')
    expect(label).toContain('少し運動')
    expect(todayCell().textContent).not.toContain('🌿')
    expect(todayCell().textContent).toContain('🌱')
  }, 60000)

  it('くわしい記録: おやすみを選んで運動も入れたときだけ、🌿 が付かない理由を添える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    go('/record')
    await screen.findByRole('button', { name: '今日を記録する' })
    // おやすみを選ぶ前は、どちらの説明も 1 つずつだけ（理由の一言は出ない）
    expect(screen.getByText(REST_HELP)).toBeInTheDocument()
    expect(screen.queryByText(MOVED_HINT)).toBeNull()

    await user.click(screen.getByRole('button', { name: '今日はおやすみ' }))
    expect(screen.queryByText(MOVED_HINT), '運動 0 分なら理由の一言は要らない').toBeNull()

    /* 運動の時間ボタンは、押した瞬間に保存される（2026-12-03・ホームと同じ）。
       保存が終わる（ボタンが選ばれた状態になる）のを待ち、お祝いが出たら閉じてから次へ。
       保存中は押せないため。 */
    const pressWalking10 = async (expected: boolean) => {
      await user.click(screen.getByRole('button', { name: 'ウォーキング 10分' }))
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'ウォーキング 10分' })).toHaveAttribute(
          'aria-pressed',
          String(expected),
        ),
      )
      await closeCelebrations(user)
    }

    await pressWalking10(true)
    expect(screen.getByText(MOVED_HINT)).toBeInTheDocument()

    // 運動を取り消す（同じボタンをもう一度）と、理由の一言も消える
    await pressWalking10(false)
    expect(screen.queryByText(MOVED_HINT)).toBeNull()

    // 「いつもどおり」に戻して運動を入れても、理由の一言は出ない
    await user.click(screen.getByRole('button', { name: 'いつもどおり' }))
    await pressWalking10(true)
    expect(screen.queryByText(MOVED_HINT)).toBeNull()
  }, 60000)

  it('以前の言い方（軽め・コンディション調整）が、ホーム・記録・カレンダー・レポートに残っていない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await saveRestToday(user)

    const screens: Array<{ path: string; ready: () => Promise<unknown> }> = [
      { path: '/', ready: () => screen.findByText(/テスト花子さん/) },
      {
        path: '/record',
        ready: () => screen.findByRole('button', { name: '今日を記録する' }),
      },
      {
        path: '/calendar',
        ready: () => screen.findByRole('heading', { level: 1, name: 'カレンダー' }),
      },
      {
        path: '/report',
        ready: () => screen.findByRole('heading', { name: '今週のまとめ' }),
      },
    ]
    for (const { path, ready } of screens) {
      go(path)
      await ready()
      const text = document.body.textContent ?? ''
      for (const word of ['軽め', 'コンディション調整']) {
        expect(text, `${path} に「${word}」が残っている`).not.toContain(word)
      }
    }
  }, 60000)

  it('おやすみの日（0 分）は、ホーム・カレンダー・レポートの「今月」の日数に同じように入る', async () => {
    // 🌿 の日は運動 0 分。カレンダーだけ「動いた日」で数えると、画面ごとに日数が食い違っていた
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await saveRestToday(user)

    /** dt（見出し）のすぐあとの dd（値）を読む */
    const valueAfter = (label: string) => {
      const dt = screen.getAllByText(label).find((element) => element.tagName === 'DT')
      return dt?.nextElementSibling?.textContent
    }

    await openHome()
    expect(valueAfter('今月'), 'ホームの「今月」').toBe('1日')

    await openCalendar()
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === 'P' &&
          /^2026年8月は\s*1日\s*積み重ねました$/.test(element.textContent ?? ''),
      ),
      'カレンダーの「○月は X日 積み重ねました」',
    ).toBeInTheDocument()

    go('/report')
    await screen.findByRole('heading', { name: '今週のまとめ' })
    expect(valueAfter('今月 積み重ねた日'), 'レポートの「今月 積み重ねた日」').toBe('1日')
  }, 60000)

  it('レポート: おやすみにした日を、責めずに「上手に休めています」と伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await saveRestToday(user)

    go('/report')
    await screen.findByRole('heading', { name: '今週のまとめ' })
    expect(
      screen.getByText('おやすみにした日が1日 ありました。上手に休めています'),
    ).toBeInTheDocument()
  }, 60000)
})
