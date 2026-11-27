/**
 * 2 人分のカレンダーを、画面から使ったときのテスト（2026-09-20）。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P0 2 人の記録が **混ざらない**（同じ日・同じ名前でも）
 * P0 【TEST B】1 項目だけ直しても、ほかの 3 項目が消えない
 * P0 【TEST C】2 人目の作業時間は、1 人目の作業時間（workLogs）に入らない
 * P0 【TEST D】片方を消しても、もう片方は 1 件も変わらない
 * P0 2 人目の記録を足しても、1 人目のポイント・バッジ・ごほうび・登山は変わらない
 * P0 持ち主が分からない URL では **保存させない**（既定の人へ倒さない）
 * P1 【TEST A】1 画面で 4 項目（腕立て・腹筋・握力・作業時間）を入れて保存できる
 * P1 【TEST F】開き直しても残る
 * P1 カレンダーを開くと 2 人分が並ぶ（切り替えの操作は要らない）
 * P1 名前は自由に変えられ、開き直しても残る。名前を変えても記録は動かない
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
import { DEFAULT_PERSON_NAMES } from '@/domain/person'

const TODAY = '08月19日'

/** 入れる 4 項目（作業時間は 時間 / 分 で選ぶ） */
interface FourItems {
  pushUps?: string
  sitUps?: string
  gripReps?: string
  hours?: number
  minutes?: number
}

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

async function openCalendar() {
  go('/calendar')
  await screen.findByRole('heading', { level: 1, name: 'カレンダー' })
}

function calendarOf(personName: string): HTMLElement {
  return screen.getByRole('region', { name: personName })
}

function dayCell(personName: string, day: string): HTMLElement {
  return within(calendarOf(personName))
    .getAllByRole('button')
    .find((button) =>
      (button.getAttribute('aria-label') ?? '').startsWith(`${personName} ${day}`),
    )!
}

/** 1 人目（母）の今日の記録をホームから入れる */
async function recordWalking(user: ReturnType<typeof userEvent.setup>) {
  go('/')
  const walking = await screen.findByRole('button', { name: 'ウォーキング 30分' })
  await user.click(walking)
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
      'aria-pressed',
      'true',
    ),
  )
  for (let i = 0; i < 8; i += 1) {
    const close = screen.queryByRole('button', { name: 'やった！' })
    if (!close) break
    await user.click(close)
  }
}

/** 2 人目の、その日の記録を書く画面を開く */
async function openSecondPersonDay(
  user: ReturnType<typeof userEvent.setup>,
  personName: string,
  day: string,
) {
  await openCalendar()
  await user.click(dayCell(personName, day))
  await screen.findByRole('heading', { level: 1, name: `${personName}さんの記録` })
}

/** 4 項目のうち、渡したものだけを入れ直す（渡さなかった欄は画面のまま） */
async function fillItems(user: ReturnType<typeof userEvent.setup>, items: FourItems) {
  const counts: [string, string | undefined][] = [
    ['腕立て伏せ（回）', items.pushUps],
    ['腹筋（回）', items.sitUps],
    ['握力トレーニング（回）', items.gripReps],
  ]
  for (const [label, value] of counts) {
    if (value === undefined) continue
    const input = screen.getByLabelText(label)
    await user.clear(input)
    if (value !== '') await user.type(input, value)
  }
  if (items.hours !== undefined) {
    await user.selectOptions(screen.getByLabelText('作業時間（時間）'), String(items.hours))
  }
  if (items.minutes !== undefined) {
    await user.selectOptions(screen.getByLabelText('作業時間（分）'), String(items.minutes))
  }
}

/** 2 人目の、その日の記録を画面から入れて保存する */
async function recordForSecondPerson(
  user: ReturnType<typeof userEvent.setup>,
  personName: string,
  day: string,
  items: FourItems,
) {
  await openSecondPersonDay(user, personName, day)
  await fillItems(user, items)
  await user.click(screen.getByRole('button', { name: '保存する' }))
  await screen.findByRole('heading', { level: 1, name: 'カレンダー' })
}

/** 渡した store 以外の全 store（store 名は書き並べない。足し忘れを防ぐ） */
async function snapshotExcept(skip: readonly string[]): Promise<Record<string, unknown[]>> {
  const db = await getDB()
  const out: Record<string, unknown[]> = {}
  for (const name of Array.from(db.objectStoreNames)) {
    if (skip.includes(name)) continue
    const rows = (await db.getAll(name as never)) as unknown[]
    out[name] = rows
      .map((row) => JSON.parse(JSON.stringify(row)) as unknown)
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  }
  return out
}

describe('カレンダーは 2 人分ならぶ', () => {
  it('開いた瞬間に 2 人分が出る（切り替えの操作は要らない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openCalendar()

    expect(calendarOf(DEFAULT_PERSON_NAMES.mother)).toBeInTheDocument()
    expect(calendarOf(DEFAULT_PERSON_NAMES.son)).toBeInTheDocument()

    // 2 人目はまだ記録が無い。1 人目の記録を例として出さない
    expect(
      within(calendarOf(DEFAULT_PERSON_NAMES.son)).getByText(
        'まだ記録はありません。日付を押すと書けます。',
      ),
    ).toBeInTheDocument()
  })

  it('名前を変えられ、開き直しても残る', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    await openCalendar()

    // 1 人目
    await user.click(
      within(calendarOf(DEFAULT_PERSON_NAMES.mother)).getByRole('button', {
        name: '名前を変更',
      }),
    )
    const motherInput = within(calendarOf(DEFAULT_PERSON_NAMES.mother)).getByLabelText('名前')
    await user.clear(motherInput)
    await user.type(motherInput, 'サンプル花子')
    await user.click(
      within(calendarOf(DEFAULT_PERSON_NAMES.mother)).getByRole('button', { name: '保存' }),
    )
    await screen.findByRole('heading', { level: 2, name: 'サンプル花子' })

    // 2 人目
    await user.click(
      within(calendarOf(DEFAULT_PERSON_NAMES.son)).getByRole('button', { name: '名前を変更' }),
    )
    const sonInput = within(calendarOf(DEFAULT_PERSON_NAMES.son)).getByLabelText('名前')
    await user.clear(sonInput)
    await user.type(sonInput, '太郎')
    await user.click(
      within(calendarOf(DEFAULT_PERSON_NAMES.son)).getByRole('button', { name: '保存' }),
    )
    await screen.findByRole('heading', { level: 2, name: '太郎' })

    first.unmount()
    await closeDB()

    window.history.pushState({}, '', '/calendar')
    render(<App />)
    expect(
      await screen.findByRole('heading', { level: 2, name: 'サンプル花子' }, { timeout: 10000 }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: '太郎' })).toBeInTheDocument()
  }, 30000)

  it('空の名前は断る（責める言い方はしない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openCalendar()

    const calendar = calendarOf(DEFAULT_PERSON_NAMES.son)
    await user.click(within(calendar).getByRole('button', { name: '名前を変更' }))
    const input = within(calendar).getByLabelText('名前')
    await user.clear(input)
    await user.type(input, '   ')
    await user.click(within(calendar).getByRole('button', { name: '保存' }))

    expect(await within(calendar).findByText('名前を入れてください')).toBeInTheDocument()
    // 名前は変わらない
    expect(screen.getByRole('heading', { level: 2, name: DEFAULT_PERSON_NAMES.son })).toBeInTheDocument()
  }, 20000)
})

describe('2 人目に書けるのは 4 項目だけ', () => {
  it('【TEST A】4 項目を 1 画面で入れて保存でき、カレンダーに出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openSecondPersonDay(user, DEFAULT_PERSON_NAMES.son, TODAY)

    // 書く欄は 4 つ。ラベルは置き字（placeholder）ではなく、ちゃんとした見出し
    for (const label of [
      '腕立て伏せ（回）',
      '腹筋（回）',
      '握力トレーニング（回）',
      '作業時間（時間）',
      '作業時間（分）',
    ]) {
      expect(screen.getByLabelText(label), label).toBeInTheDocument()
    }
    // 「ダンベル」のように略さない。握力は「回」で、握力計の kg ではない
    expect(screen.getByLabelText('握力トレーニング（回）')).toBeInTheDocument()
    expect(screen.queryByLabelText(/kg/)).toBeNull()

    await fillItems(user, {
      pushUps: '30',
      sitUps: '20',
      gripReps: '50',
      hours: 7,
      minutes: 30,
    })
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('heading', { level: 1, name: 'カレンダー' })

    const cell = dayCell(DEFAULT_PERSON_NAMES.son, TODAY)
    expect(cell.getAttribute('aria-label')).toContain(
      '腕立て伏せ30回、腹筋20回、握力トレーニング50回、作業時間 7時間30分',
    )
    /* マスは短く。💪 は狭い画面でも出し、
       回数（腕・腹・握の順）は広い画面だけ。作業時間は 7.5H */
    expect(cell.textContent).toContain('💪')
    const counts = within(cell).getByText('30・20・50')
    expect(within(cell).getByText('7.5H')).toBeInTheDocument()
    /* 狭い画面のマスは 40px ほどしかない。数字は広い画面だけに出す
       （切れて読めなくなるより、印だけのほうが分かる）。
       読み上げには広い狭いに関わらず全部入っている（上の aria-label）。 */
    expect(counts.className).toContain('hidden')
    expect(counts.className).toContain('md:inline')
  }, 40000)

  it('【TEST B】1 項目だけ直しても、ほかの 3 項目は消えない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordForSecondPerson(user, DEFAULT_PERSON_NAMES.son, TODAY, {
      pushUps: '30',
      sitUps: '20',
      gripReps: '50',
      hours: 7,
      minutes: 0,
    })

    // 開き直すと、保存した 4 項目が入っている
    await openSecondPersonDay(user, DEFAULT_PERSON_NAMES.son, TODAY)
    expect(screen.getByLabelText('腕立て伏せ（回）')).toHaveValue(30)
    expect(screen.getByLabelText('腹筋（回）')).toHaveValue(20)
    expect(screen.getByLabelText('握力トレーニング（回）')).toHaveValue(50)
    expect(screen.getByLabelText('作業時間（時間）')).toHaveValue('7')

    // 腕立てだけ直す
    await fillItems(user, { pushUps: '45' })
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('heading', { level: 1, name: 'カレンダー' })

    expect(dayCell(DEFAULT_PERSON_NAMES.son, TODAY).getAttribute('aria-label')).toContain(
      '腕立て伏せ45回、腹筋20回、握力トレーニング50回、作業時間 7時間',
    )

    // 作業時間だけ直しても、回数は残る
    await openSecondPersonDay(user, DEFAULT_PERSON_NAMES.son, TODAY)
    await fillItems(user, { hours: 8, minutes: 30 })
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('heading', { level: 1, name: 'カレンダー' })

    expect(dayCell(DEFAULT_PERSON_NAMES.son, TODAY).getAttribute('aria-label')).toContain(
      '腕立て伏せ45回、腹筋20回、握力トレーニング50回、作業時間 8時間30分',
    )
  }, 60000)

  it('1 つだけでも書ける。0 の項目はマスに出さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 作業時間だけ
    await recordForSecondPerson(user, DEFAULT_PERSON_NAMES.son, TODAY, { hours: 7, minutes: 0 })
    let cell = dayCell(DEFAULT_PERSON_NAMES.son, TODAY)
    expect(cell.getAttribute('aria-label')).toContain('作業時間 7時間')
    expect(cell.getAttribute('aria-label')).not.toContain('腕立て伏せ')
    expect(within(cell).getByText('7H')).toBeInTheDocument()

    // 回数だけ（作業時間を「なし」にする）
    await openSecondPersonDay(user, DEFAULT_PERSON_NAMES.son, TODAY)
    await fillItems(user, { sitUps: '20' })
    await user.click(screen.getByRole('button', { name: 'なし' }))
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('heading', { level: 1, name: 'カレンダー' })

    cell = dayCell(DEFAULT_PERSON_NAMES.son, TODAY)
    expect(cell.getAttribute('aria-label')).toContain('腹筋20回')
    expect(cell.getAttribute('aria-label')).not.toContain('作業時間')
    expect(cell.textContent).toContain('💪')
    expect(within(cell).getByText('20')).toBeInTheDocument()
    expect(within(cell).queryByText(/H$/)).toBeNull()
  }, 60000)

  it('よく使う数のボタンを押すと、その数が入る（入力は増えない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openSecondPersonDay(user, DEFAULT_PERSON_NAMES.son, TODAY)

    await user.click(screen.getByRole('button', { name: '腕立て伏せ 30回' }))
    expect(screen.getByLabelText('腕立て伏せ（回）')).toHaveValue(30)

    await user.click(screen.getByRole('button', { name: '握力トレーニング 50回' }))
    expect(screen.getByLabelText('握力トレーニング（回）')).toHaveValue(50)

    await user.click(screen.getByRole('button', { name: '7時間' }))
    expect(screen.getByLabelText('作業時間（時間）')).toHaveValue('7')
    expect(screen.getByLabelText('作業時間（分）')).toHaveValue('0')
  }, 30000)

  it('数でない回数は、責めずに書き直しをお願いする', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openSecondPersonDay(user, DEFAULT_PERSON_NAMES.son, TODAY)

    const input = screen.getByLabelText('腕立て伏せ（回）')
    await user.clear(input)
    await user.type(input, '-5')
    await user.click(screen.getByRole('button', { name: '保存する' }))

    expect(
      await screen.findByText('腕立て伏せは、0 以上の整数で入れてください'),
    ).toBeInTheDocument()
    // 保存されていない（カレンダーへ移らない）
    expect(
      screen.getByRole('heading', { level: 1, name: `${DEFAULT_PERSON_NAMES.son}さんの記録` }),
    ).toBeInTheDocument()
    const db = await getDB()
    expect(await db.getAll('personRecords')).toEqual([])
  }, 30000)

  it('【TEST F】開き直しても、4 項目はそのまま残る', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    await recordForSecondPerson(user, DEFAULT_PERSON_NAMES.son, TODAY, {
      pushUps: '30',
      sitUps: '20',
      gripReps: '50',
      hours: 7,
      minutes: 30,
    })

    first.unmount()
    await closeDB()

    window.history.pushState({}, '', '/calendar')
    render(<App />)
    await screen.findByRole('heading', { level: 1, name: 'カレンダー' }, { timeout: 10000 })

    await waitFor(() =>
      expect(dayCell(DEFAULT_PERSON_NAMES.son, TODAY).getAttribute('aria-label')).toContain(
        '腕立て伏せ30回、腹筋20回、握力トレーニング50回、作業時間 7時間30分',
      ),
    )
  }, 40000)
})

describe('【P0】2 人の記録は混ざらない', () => {
  it('同じ日に別々の記録を持てる。相手のカレンダーには出ない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await recordWalking(user)
    await recordForSecondPerson(user, DEFAULT_PERSON_NAMES.son, TODAY, {
      pushUps: '30',
      hours: 7,
      minutes: 0,
    })

    const motherToday = dayCell(DEFAULT_PERSON_NAMES.mother, TODAY)
    const sonToday = dayCell(DEFAULT_PERSON_NAMES.son, TODAY)

    expect(motherToday.getAttribute('aria-label')).toContain('ウォーキング達成')
    expect(motherToday.getAttribute('aria-label')).not.toContain('腕立て伏せ')
    // 2 人目の作業時間は、1 人目のマスには出ない
    expect(motherToday.getAttribute('aria-label')).not.toContain('作業時間')

    expect(sonToday.getAttribute('aria-label')).toContain('腕立て伏せ30回')
    expect(sonToday.getAttribute('aria-label')).toContain('作業時間 7時間')
    expect(sonToday.getAttribute('aria-label')).not.toContain('ウォーキング')
  }, 40000)

  it('名前が同じでも混ざらない（名前を鍵にしていない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordWalking(user)
    await recordForSecondPerson(user, DEFAULT_PERSON_NAMES.son, TODAY, { pushUps: '30' })

    // 2 人とも「ゆうた」にする
    for (const current of [DEFAULT_PERSON_NAMES.mother, DEFAULT_PERSON_NAMES.son]) {
      const calendar = calendarOf(current)
      await user.click(within(calendar).getByRole('button', { name: '名前を変更' }))
      const input = within(calendar).getByLabelText('名前')
      await user.clear(input)
      await user.type(input, 'ゆうた')
      await user.click(within(calendar).getByRole('button', { name: '保存' }))
      await waitFor(() =>
        expect(screen.queryByRole('heading', { level: 2, name: current })).toBeNull(),
      )
    }

    const calendars = screen.getAllByRole('region', { name: 'ゆうた' })
    expect(calendars).toHaveLength(2)

    const labels = calendars.map(
      (calendar) =>
        within(calendar)
          .getAllByRole('button')
          .find((button) =>
            (button.getAttribute('aria-label') ?? '').startsWith(`ゆうた ${TODAY}`),
          )
          ?.getAttribute('aria-label') ?? '',
    )

    // 片方はウォーキング（1 人目）、もう片方は腕立て伏せ（2 人目）のまま
    expect(labels.filter((label) => label.includes('ウォーキング達成'))).toHaveLength(1)
    expect(labels.filter((label) => label.includes('腕立て伏せ30回'))).toHaveLength(1)
  }, 40000)

  it('【TEST C / D】2 人目を直しても・消しても、1 人目の記録・作業時間・ポイント・バッジ・ごほうび・登山は変わらない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordWalking(user)

    // 1 人目の作業時間も入れておく（2 人目の作業時間と混ざらないことを見るため）
    go('/record/2026-08-19')
    await screen.findByRole('heading', { level: 1, name: '今日の記録' })
    await user.selectOptions(screen.getByLabelText('作業時間（時間）'), '8')
    await user.click(screen.getByRole('button', { name: '作業時間を保存する' }))
    await waitFor(async () => {
      const db = await getDB()
      expect(await db.getAll('workLogs')).toHaveLength(1)
    })

    // 登山も始めておく（2 人目の操作で動かないことを見るため）
    go('/climb')
    await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' })
    await user.click(screen.getByRole('button', { name: /登山を始める/ }))
    await screen.findByRole('link', { name: 'アバターを変える' })

    await recordForSecondPerson(user, DEFAULT_PERSON_NAMES.son, TODAY, {
      pushUps: '30',
      sitUps: '20',
      gripReps: '50',
      hours: 7,
      minutes: 0,
    })

    const before = await snapshotExcept(['personRecords', 'personNames'])
    expect(before.dayRecords!.length, '前提: 1 人目の記録がある').toBe(1)
    expect(before.pointTransactions!.length, '前提: ポイントがある').toBeGreaterThan(0)
    expect(before.userBadges!.length, '前提: バッジがある').toBeGreaterThan(0)
    expect(before.climbChallenges!.length, '前提: 登山を始めている').toBe(1)
    expect(before.workLogs!.length, '前提: 1 人目の作業時間がある').toBe(1)
    expect((before.workLogs as { minutes: number }[])[0]?.minutes).toBe(480)

    // 直す（腕立て 30 → 45、作業時間 7時間 → 7時間30分）
    await openSecondPersonDay(user, DEFAULT_PERSON_NAMES.son, TODAY)
    await fillItems(user, { pushUps: '45', minutes: 30 })
    await user.click(screen.getByRole('button', { name: '保存する' }))
    await screen.findByRole('heading', { level: 1, name: 'カレンダー' })

    expect(dayCell(DEFAULT_PERSON_NAMES.son, TODAY).getAttribute('aria-label')).toContain(
      '腕立て伏せ45回',
    )
    expect(
      await snapshotExcept(['personRecords', 'personNames']),
      '2 人目を直したら、1 人目のデータが変わった',
    ).toEqual(before)

    // 1 人目のマスは、1 人目の作業時間（8時間）のまま
    expect(dayCell(DEFAULT_PERSON_NAMES.mother, TODAY).getAttribute('aria-label')).toContain(
      '作業時間 8時間',
    )

    // 消す
    await user.click(dayCell(DEFAULT_PERSON_NAMES.son, TODAY))
    await screen.findByRole('heading', {
      level: 1,
      name: `${DEFAULT_PERSON_NAMES.son}さんの記録`,
    })
    await user.click(screen.getByRole('button', { name: 'この日の記録を消す' }))
    await screen.findByRole('heading', { level: 1, name: 'カレンダー' })

    expect(dayCell(DEFAULT_PERSON_NAMES.son, TODAY).getAttribute('aria-label')).toContain(
      '記録なし',
    )
    // 1 人目の記録は、そのまま
    expect(dayCell(DEFAULT_PERSON_NAMES.mother, TODAY).getAttribute('aria-label')).toContain(
      'ウォーキング達成',
    )
    expect(
      await snapshotExcept(['personRecords', 'personNames']),
      '2 人目を消したら、1 人目のデータが変わった',
    ).toEqual(before)
  }, 90000)

  it('【TEST E】2 人目をたくさん書いても、1 人目のホーム・レポートの数字は変わらない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordWalking(user)

    go('/')
    const pointsBefore = (await screen.findByText(/ためたポイント/)).textContent
    const before = await snapshotExcept(['personRecords', 'personNames'])

    for (const day of ['08月17日', '08月18日', TODAY]) {
      await recordForSecondPerson(user, DEFAULT_PERSON_NAMES.son, day, {
        pushUps: '100',
        sitUps: '100',
        gripReps: '100',
        hours: 8,
        minutes: 0,
      })
    }

    expect(
      await snapshotExcept(['personRecords', 'personNames']),
      '2 人目をたくさん書いたら、1 人目のデータが変わった',
    ).toEqual(before)

    go('/')
    await waitFor(() =>
      expect(screen.getByText(/ためたポイント/).textContent).toBe(pointsBefore),
    )

    // レポートにも 2 人目の項目は出ない
    go('/report')
    await screen.findByRole('heading', { level: 1, name: '今週のまとめ' })
    for (const word of ['腕立て伏せ', '腹筋', '握力トレーニング', DEFAULT_PERSON_NAMES.son]) {
      expect(screen.queryAllByText(new RegExp(word)), word).toEqual([])
    }
  }, 90000)

  it('1 人目を直しても、2 人目の記録は変わらない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordForSecondPerson(user, DEFAULT_PERSON_NAMES.son, TODAY, {
      pushUps: '30',
      hours: 7,
      minutes: 0,
    })

    const db = await getDB()
    const before = (await db.getAll('personRecords')).map((row) =>
      JSON.parse(JSON.stringify(row)),
    )
    expect(before).toHaveLength(1)

    // 1 人目の記録を足す
    await recordWalking(user)

    const after = (await (await getDB()).getAll('personRecords')).map((row) =>
      JSON.parse(JSON.stringify(row)),
    )
    expect(after, '1 人目を直したら、2 人目の記録が変わった').toEqual(before)
  }, 40000)

  it('名前を変えても、2 人の記録は 1 件も変わらない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordWalking(user)
    await recordForSecondPerson(user, DEFAULT_PERSON_NAMES.son, TODAY, { pushUps: '30' })

    const before = await snapshotExcept(['personNames'])

    await openCalendar()
    for (const [current, next] of [
      [DEFAULT_PERSON_NAMES.mother, 'サンプル花子'],
      [DEFAULT_PERSON_NAMES.son, '太郎'],
    ]) {
      const calendar = calendarOf(current!)
      await user.click(within(calendar).getByRole('button', { name: '名前を変更' }))
      const input = within(calendar).getByLabelText('名前')
      await user.clear(input)
      await user.type(input, next!)
      await user.click(within(calendar).getByRole('button', { name: '保存' }))
      await screen.findByRole('heading', { level: 2, name: next! })
    }

    expect(await snapshotExcept(['personNames']), '名前を変えたら記録が動いた').toEqual(before)
    // 記録は新しい名前のカレンダーに、同じ日のまま出る
    expect(dayCell('太郎', TODAY).getAttribute('aria-label')).toContain('腕立て伏せ30回')
    expect(dayCell('サンプル花子', TODAY).getAttribute('aria-label')).toContain('ウォーキング達成')
  }, 60000)
})

describe('【P0】持ち主が分からないときは保存しない', () => {
  it('知らない持ち主の URL では、書く画面を出さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    for (const path of [
      '/person/father/record/2026-08-19',
      '/person/mother/record/2026-08-19',
      '/person/son/record/2026-02-30',
    ]) {
      go(path)
      expect(
        await screen.findByRole('heading', { level: 1, name: '記録の持ち主が分かりませんでした' }),
        path,
      ).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: '保存する' }), path).toBeNull()
    }

    const db = await getDB()
    expect(await db.getAll('personRecords')).toEqual([])
  }, 30000)
})
