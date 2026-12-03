/**
 * くわしい記録の画面でも、運動の時間は「押した瞬間に保存」（2026-12-03・ご本人の指示）。
 *
 * ── 何が困っていたか ────────────────────────────
 * ホームの時間ボタンは押した瞬間に保存される。
 * ところが「今日の記録をくわしく書く」の画面と、カレンダーから開いた日では、
 * **同じ見た目のボタン**を押すと「✓ 達成！」と出るのに保存されていなかった。
 * 下の「今日を記録する」「この日を記録する」を押さずに離れると、消えていた。
 *
 * ── いまの形 ────────────────────────────────────
 *   - 時間ボタンと「じぶんで入力する」→「決定」は、押した瞬間に保存する
 *     （ホームと同じ `saveActivityMinutes`）。同じボタンをもう一度押すと取り消す
 *   - 保存中は押せない（ホームと同じ）
 *   - 甘いもの・体調・痛み・おやすみ・体重・メモは、これまでどおり下のボタンで保存する
 *   - 運動を保存しても、まだ保存していない体調・メモなどは消えない
 *   - 下のボタンは、運動の分数を **渡さない**（古い分数で上書きしない）
 *
 * 実際の IndexedDB 実装（テストでは fake-indexeddb）を通して、画面から操作して確かめる。
 * テストの「今日」は 2026-08-19（水）に固定してある（src/test/setup.ts）。
 * 使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME, getDB } from '@/data/db'
import { getActivityMinutes } from '@/domain/activities'
import { addDays, todayJst } from '@/domain/date'
import type { DayRecord } from '@/domain/types'

type User = ReturnType<typeof userEvent.setup>

/* ⚠️ ファイルを読み込んだ時点ではなく、各テストの前に決める。
   「今日」の固定（src/test/setup.ts）は読み込みのあとに効くため、
   ここで先に計算すると本当の日付になり、アプリの「今日」とずれる。 */
let TODAY = ''
let PAST_DAY = ''

beforeEach(async () => {
  TODAY = todayJst()
  PAST_DAY = addDays(TODAY, -3)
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

/** くわしい記録の画面を開く（今日は `/record`、ほかの日は `/record/日付`） */
async function openRecord(date: string) {
  go(date === TODAY ? '/record' : `/record/${date}`)
  await screen.findByRole('button', { name: date === TODAY ? '今日を記録する' : 'この日を記録する' })
}

async function openHome() {
  go('/')
  await screen.findByText(/テスト花子さん/)
}

/** バッジのお祝いが出ていたら、すべて閉じる */
async function closeCelebrations(user: User) {
  for (let i = 0; i < 20; i += 1) {
    const close = screen.queryByRole('button', { name: 'やった！' })
    if (!close) return
    await user.click(close)
  }
  throw new Error('お祝いが閉じきれませんでした')
}

async function readDay(date: string): Promise<DayRecord | undefined> {
  const db = await getDB()
  return (await db.getAll('dayRecords')).find((record) => record.date === date)
}

async function minutesOn(date: string, activityId: string): Promise<number> {
  const record = await readDay(date)
  return record ? getActivityMinutes(record, activityId) : 0
}

/** その日のポイント（並べ替えた「鍵:点数」の一覧） */
async function pointsOn(date: string): Promise<string[]> {
  const db = await getDB()
  return (await db.getAll('pointTransactions'))
    .filter((row) => row.targetDate === date)
    .map((row) => `${row.transactionKey}:${row.points}`)
    .sort()
}

async function totalPointsOn(date: string): Promise<number> {
  const db = await getDB()
  return (await db.getAll('pointTransactions'))
    .filter((row) => row.targetDate === date)
    .reduce((sum, row) => sum + row.points, 0)
}

/**
 * 時間ボタンを押し、**保存が終わるまで**待つ（下のボタンは押さない）。
 * 保存が終わると、そのボタンが選ばれた状態（aria-pressed）になる。
 * お祝いが出たら閉じる（お祝いのあいだは画面が覆われるため）。
 */
async function pressMinutes(
  user: User,
  date: string,
  activityId: string,
  label: string,
  expectedMinutes: number,
) {
  await user.click(screen.getByRole('button', { name: label }))
  await waitFor(async () => expect(await minutesOn(date, activityId)).toBe(expectedMinutes))
  await waitFor(() =>
    expect(screen.getByRole('button', { name: label })).toHaveAttribute(
      'aria-pressed',
      String(expectedMinutes > 0),
    ),
  )
  await closeCelebrations(user)
}

describe('くわしい記録: 運動の時間は押した瞬間に保存する', () => {
  it('今日: 時間ボタンを押すだけで保存され、下のボタンを押さずに離れても残る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openRecord(TODAY)
    await pressMinutes(user, TODAY, 'walking', 'ウォーキング 30分', 30)
    expect(await totalPointsOn(TODAY)).toBe(10)

    // 下のボタンを押さずに「もどる」
    await user.click(screen.getByRole('button', { name: 'もどる' }))
    await openHome()
    expect(await screen.findByText('✓ ウォーキング達成！')).toBeInTheDocument()
    expect(await minutesOn(TODAY, 'walking')).toBe(30)
  }, 60000)

  it('過去の日: 時間ボタンを押すだけで保存され、開き直しても選ばれたまま', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openRecord(PAST_DAY)
    await pressMinutes(user, PAST_DAY, 'trampoline', 'トランポリン 20分', 20)

    // 別の画面へ行ってから開き直す
    await openHome()
    await openRecord(PAST_DAY)
    expect(screen.getByRole('button', { name: 'トランポリン 20分' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(await minutesOn(PAST_DAY, 'trampoline')).toBe(20)
  }, 60000)

  it('同じボタンをもう一度押すと取り消す（今日・過去の日）。ポイントも外れる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    for (const date of [TODAY, PAST_DAY]) {
      await openRecord(date)
      await pressMinutes(user, date, 'walking', 'ウォーキング 30分', 30)
      expect(await totalPointsOn(date), `${date} 押したあと`).toBe(10)

      await pressMinutes(user, date, 'walking', 'ウォーキング 30分', 0)
      expect(await totalPointsOn(date), `${date} 取り消したあと`).toBe(0)
    }
  }, 60000)

  it('「じぶんで入力する」→「決定」も、押した瞬間に保存する（過去の日）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openRecord(PAST_DAY)
    // 運動ごとに「じぶんで入力する」がある。いちばん上（ウォーキング）を使う
    await user.click(screen.getAllByRole('button', { name: 'じぶんで入力する' })[0]!)
    await user.type(screen.getByLabelText('分を入力'), '25')
    await user.click(screen.getByRole('button', { name: '決定' }))

    await waitFor(async () => expect(await minutesOn(PAST_DAY, 'walking')).toBe(25))
    // 画面も保存後の記録に変わる（保存が終わってから、お祝いを閉じる）
    expect(await screen.findByText('25分 積み重ねました。あと5分です！')).toBeInTheDocument()
    await closeCelebrations(user)

    // 下のボタンを押さずに離れても残る
    await user.click(screen.getByRole('button', { name: 'もどる' }))
    await openRecord(PAST_DAY)
    expect(await minutesOn(PAST_DAY, 'walking')).toBe(25)
  }, 60000)

  it('保存中は、時間ボタンも下のボタンも押せない（ホームと同じ）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openRecord(TODAY)
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))

    // 保存しているあいだ: ほかの時間ボタンも、下のボタンも押せない
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'トランポリン 30分' })).toBeDisabled()
      expect(screen.getByRole('button', { name: '保存しています…' })).toBeDisabled()
    })

    // 終わると、また押せる
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    )
    await closeCelebrations(user)
    expect(screen.getByRole('button', { name: 'トランポリン 30分' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '今日を記録する' })).toBeEnabled()
  }, 60000)
})

describe('くわしい記録: 運動以外の欄は、これまでどおり下のボタンで保存する', () => {
  it('運動を保存しても、まだ保存していない体調・痛み・おやすみ・体重・メモ・甘いものは消えない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openRecord(TODAY)
    await user.click(screen.getByRole('button', { name: '食べた' }))
    await user.click(screen.getByRole('button', { name: /とても良い/ }))
    await user.click(screen.getByRole('button', { name: 'ある' }))
    await user.type(screen.getByLabelText('どこが気になりますか？（任意）'), 'ひざ')
    await user.click(screen.getByRole('button', { name: '今日はおやすみ' }))
    await user.type(screen.getByLabelText('はかった日だけで大丈夫です'), '60.5')
    await user.type(screen.getByLabelText('ひとことメモ'), 'テストのメモ')

    // ここで運動を押す（保存される → 記録が新しくなる）
    await pressMinutes(user, TODAY, 'walking', 'ウォーキング 10分', 10)

    // 書きかけの欄はそのまま
    expect(screen.getByRole('button', { name: '食べた' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /とても良い/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByRole('button', { name: 'ある' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('どこが気になりますか？（任意）')).toHaveValue('ひざ')
    expect(screen.getByRole('button', { name: '今日はおやすみ' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByLabelText('はかった日だけで大丈夫です')).toHaveValue(60.5)
    expect(screen.getByLabelText('ひとことメモ')).toHaveValue('テストのメモ')

    // 運動以外は、まだ保存されていない（これまでどおり下のボタンで保存する）
    const before = await readDay(TODAY)
    expect(before?.memo).toBe('')
    expect(before?.condition).toBeNull()
    expect(before?.ateSweets).toBe(false)

    await user.click(screen.getByRole('button', { name: '今日を記録する' }))
    await waitFor(async () => expect((await readDay(TODAY))?.memo).toBe('テストのメモ'))
    const saved = await readDay(TODAY)
    expect(saved?.ateSweets).toBe(true)
    expect(saved?.condition).toBe('great')
    expect(saved?.hasPain).toBe(true)
    expect(saved?.painNote).toBe('ひざ')
    expect(saved?.isLightMode).toBe(true)
    expect(saved?.weight).toBe(60.5)
    // 運動は押したときの 10 分のまま
    expect(getActivityMinutes(saved!, 'walking')).toBe(10)
  }, 60000)

  it('下のボタンは、運動の分数を古い値で上書きしない（取り消し → 下のボタン でも 0 分のまま）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 過去の日に 30 分を入れておく
    await openRecord(PAST_DAY)
    await pressMinutes(user, PAST_DAY, 'walking', 'ウォーキング 30分', 30)
    await openHome()

    // 開き直して、先にメモを書く（書きかけ）→ 運動を取り消す → 別の運動を入れる → 下のボタン
    await openRecord(PAST_DAY)
    await user.type(screen.getByLabelText('ひとことメモ'), 'あとで書いたメモ')
    await pressMinutes(user, PAST_DAY, 'walking', 'ウォーキング 30分', 0)
    await pressMinutes(user, PAST_DAY, 'dumbbell', 'ダンベルトレーニング 20分', 20)

    await user.click(screen.getByRole('button', { name: 'この日を記録する' }))
    await waitFor(async () => expect((await readDay(PAST_DAY))?.memo).toBe('あとで書いたメモ'))

    const saved = await readDay(PAST_DAY)
    expect(getActivityMinutes(saved!, 'walking'), '取り消したウォーキングが戻っている').toBe(0)
    expect(getActivityMinutes(saved!, 'dumbbell'), '押したダンベルトレーニングが消えている').toBe(
      20,
    )
    expect(await totalPointsOn(PAST_DAY)).toBe(0)
  }, 60000)
})

describe('くわしい記録: ポイント・目標・おかえりボーナスは、ホームから保存したときと同じ', () => {
  it('30分 → 0分 → 30分 と押し直しても、ポイントは増えない（3 種目それぞれ・今日と過去の日）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    for (const date of [TODAY, PAST_DAY]) {
      await openRecord(date)
      for (const [activityId, name] of [
        ['walking', 'ウォーキング'],
        ['trampoline', 'トランポリン'],
        ['dumbbell', 'ダンベルトレーニング'],
      ] as const) {
        const label = `${name} 30分`
        await pressMinutes(user, date, activityId, label, 30)
        await pressMinutes(user, date, activityId, label, 0)
        await pressMinutes(user, date, activityId, label, 30)
      }
      // 10 × 3 種目 ＋ ウォーキングとトランポリンの両方 5 ＝ 35。押し直しても増えない
      expect(await totalPointsOn(date), `${date} の合計`).toBe(35)
      const keys = await pointsOn(date)
      expect(new Set(keys).size, `${date} に同じポイントが二重に入っている`).toBe(keys.length)
    }
  }, 120000)

  it('過去の日は、その日の目標のまま（あとで目標を変えても、その日の判定とポイントは動かない）', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)

    // 過去の日に 10 分（目標 30 分のとき）
    await openRecord(PAST_DAY)
    await pressMinutes(user, PAST_DAY, 'walking', 'ウォーキング 10分', 10)
    expect((await readDay(PAST_DAY))?.activityTargets?.walking).toBe(30)

    // あとからウォーキングの目標を 45 分に変える
    first.unmount()
    const db = await getDB()
    const walking = (await db.getAll('activitySettings')).find((row) => row.id === 'walking')
    expect(walking, '前提: ウォーキングの設定がある').toBeDefined()
    await db.put('activitySettings', { ...walking!, targetMinutes: 45 })
    await closeDB()
    render(<App />)
    // 閉じる前と同じ、その日のくわしい記録の画面から始まる
    await screen.findByRole('button', { name: 'この日を記録する' })

    // その日を開くと、目標は 30 分のまま。30 分で達成になり、ポイントも付く
    await openRecord(PAST_DAY)
    const walkingHeading = screen.getByRole('heading', { name: /ウォーキング/ })
    expect(walkingHeading.parentElement).toHaveTextContent('10 / 30分')
    await pressMinutes(user, PAST_DAY, 'walking', 'ウォーキング 30分', 30)
    expect((await readDay(PAST_DAY))?.activityTargets?.walking).toBe(30)
    expect(await totalPointsOn(PAST_DAY)).toBe(10)
  }, 60000)

  it('休み明けの今日に記録すると、ホームから押したときと同じ記録・ポイント（おかえりボーナスも）になる', async () => {
    /** 4 日前に記録しておき、今日ウォーキング 30 分を `where` から押す。今日の記録とポイントを返す */
    const runOnce = async (where: 'home' | 'record') => {
      const user = userEvent.setup()
      const view = render(<App />)
      await completeOnboarding(user)

      const fourDaysAgo = addDays(TODAY, -4)
      await openRecord(fourDaysAgo)
      await pressMinutes(user, fourDaysAgo, 'walking', 'ウォーキング 30分', 30)

      if (where === 'home') await openHome()
      else await openRecord(TODAY)
      await pressMinutes(user, TODAY, 'walking', 'ウォーキング 30分', 30)

      const record = await readDay(TODAY)
      const points = await pointsOn(TODAY)
      view.unmount()
      await closeDB()
      await deleteDB(DB_NAME)
      window.history.pushState({}, '', '/')
      return {
        activityMinutes: record?.activityMinutes,
        activityTargets: record?.activityTargets,
        ateSweets: record?.ateSweets,
        condition: record?.condition,
        hasPain: record?.hasPain,
        isLightMode: record?.isLightMode,
        memo: record?.memo,
        weight: record?.weight,
        points,
      }
    }

    const fromHome = await runOnce('home')
    const fromRecord = await runOnce('record')

    expect(fromHome.points.some((key) => key.includes('returnBonus')), '前提: ホームでおかえりボーナスが付く').toBe(true)
    expect(fromRecord).toEqual(fromHome)
  }, 120000)
})
