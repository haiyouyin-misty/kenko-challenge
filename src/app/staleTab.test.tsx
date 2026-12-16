/**
 * 2 つのタブで開いていても、片方で保存した内容が、もう片方の保存で消えない。
 *
 * この画面は開いたまま、**別の接続**（＝別のタブのデータ層）で先に保存し、
 * そのあと **古い表示のまま** のこの画面で操作する。
 *
 * ── 同じ欄を両方のタブで変えたとき ──────────────────
 * 残るのは「保存庫で **最後に処理された** ほう」。
 * ふつうは後から押したほうと同じだが、ほぼ同時のときや、
 * 片方のタブに順番待ちの保存がたまっているときは、そうとは限らない。
 * ──────────────────────────────────────────────
 *
 * 本物の 2 つのタブでの確認は、これとは別にブラウザで行う。使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB, openDB } from 'idb'
import { App } from './App'
import {
  closeDB,
  DB_NAME,
  getDB,
  type HealthDB,
  type HealthDBSchema,
} from '@/data/db'
import { LocalHealthRepository, localRepository } from '@/data/localRepository'
import { todayJst } from '@/domain/date'
import {
  createEmptyDayRecordInput,
  type DayRecordInput,
  type Reward,
} from '@/domain/types'

type User = ReturnType<typeof userEvent.setup>

let TODAY = ''
let userId = ''
let connection: HealthDB | null = null
/** 別のタブ */
let otherTab: LocalHealthRepository

beforeEach(async () => {
  TODAY = todayJst()
  await closeDB()
  await deleteDB(DB_NAME)
  userId = (
    await localRepository.setupNewUser({
      displayName: 'テスト花子',
      periodTrackingEnabled: false,
      createDefaultRewards: true,
      goal: { title: '架空の検診', date: '2026-10-01', type: 'healthCheckup' },
    })
  ).id
  connection = await openDB<HealthDBSchema>(DB_NAME)
  otherTab = new LocalHealthRepository(async () => connection as HealthDB)
})

afterEach(async () => {
  connection?.close()
  connection = null
  await closeDB()
})

/** この画面を開く。`ready` が出たら、読み込みが終わっている */
async function open(path: string, ready: string | RegExp): Promise<User> {
  window.history.pushState({}, '', path)
  render(<App />)
  await screen.findAllByText(ready)
  return userEvent.setup()
}

/** 保存庫にある今日の記録 */
async function savedToday() {
  const all = await (await getDB()).getAll('dayRecords')
  return all.find((record) => record.date === TODAY)
}

async function savedMinutes() {
  const record = await savedToday()
  return {
    walking: record?.activityMinutes?.walking ?? 0,
    trampoline: record?.activityMinutes?.trampoline ?? 0,
  }
}

const inOtherTab = (values: Partial<DayRecordInput>, options = {}) =>
  otherTab.saveDayRecord(
    userId,
    { ...createEmptyDayRecordInput(TODAY), ...values },
    options,
  )

const press = (user: User, name: string | RegExp) =>
  user.click(screen.getByRole('button', { name }))

async function replaceText(user: User, label: string, text: string) {
  const input = screen.getByLabelText(label)
  await user.clear(input)
  await user.type(input, text)
}

/* ==========================================================================
   日々の記録
   ========================================================================== */

describe('日々の記録', () => {
  it('別の運動なら、両方残る', async () => {
    const user = await open('/', /テスト花子さん/)
    await inOtherTab({ activityMinutes: { walking: 30 } })
    await press(user, 'トランポリン 30分')
    await waitFor(async () =>
      expect(await savedMinutes()).toEqual({ walking: 30, trampoline: 30 }),
    )
  })

  it('同じ運動なら、あとから保存したほうになる', async () => {
    const user = await open('/', /テスト花子さん/)
    await inOtherTab({ activityMinutes: { walking: 30 } })
    await press(user, 'ウォーキング 10分')
    await waitFor(async () =>
      expect(await savedMinutes()).toEqual({ walking: 10, trampoline: 0 }),
    )
  })

  it('別のタブで取り消した運動は、別の運動を押しても戻らない', async () => {
    await inOtherTab({ activityMinutes: { walking: 30 } })
    const user = await open('/', /ウォーキング達成/)
    await inOtherTab({ activityMinutes: { walking: 0 } })
    await press(user, 'トランポリン 30分')
    await waitFor(async () =>
      expect(await savedMinutes()).toEqual({ walking: 0, trampoline: 30 }),
    )
  })

  it('別のタブで書いたメモ・体重・体調・甘いものは、ホームで運動を押しても残る', async () => {
    const written = {
      memo: '架空のメモ',
      weight: 55.5,
      condition: 'tired',
      ateSweets: true,
    } as const
    const user = await open('/', /テスト花子さん/)
    await inOtherTab(written)
    await press(user, 'ウォーキング 30分')
    await waitFor(async () => expect((await savedMinutes()).walking).toBe(30))
    expect(await savedToday()).toMatchObject(written)
  })

  it('くわしい記録で体重だけ書いて保存しても、別のタブのメモと体調は残る', async () => {
    const user = await open('/record', '今日の記録')
    await inOtherTab({ memo: '架空のメモ', condition: 'tired' })
    await replaceText(user, 'はかった日だけで大丈夫です', '55.5')
    await press(user, '今日を記録する')
    await waitFor(async () => expect((await savedToday())?.weight).toBe(55.5))
    expect(await savedToday()).toMatchObject({ memo: '架空のメモ', condition: 'tired' })
  })

  it('くわしい記録で何も変えずに保存しても、別のタブの内容は残り、本人が記録した日になる', async () => {
    const user = await open('/record', '今日の記録')
    await inOtherTab({ activityMinutes: { walking: 30 } }, { removeIfEmpty: true })
    expect((await savedToday())?.createdByActivityButton).toBe(true)
    await press(user, '今日を記録する')
    await waitFor(async () =>
      expect((await savedToday())?.createdByActivityButton).toBeUndefined(),
    )
    expect((await savedMinutes()).walking).toBe(30)
  })

  it('書いた欄を空に戻すなど、本人が変えた欄はこれまでどおり保存される', async () => {
    await inOtherTab({ memo: '架空のメモ', weight: 55.5 })
    const user = await open('/record', '今日の記録')
    await user.clear(await screen.findByDisplayValue('架空のメモ'))
    await user.clear(screen.getByDisplayValue('55.5'))
    await press(user, '今日を記録する')
    await waitFor(async () =>
      expect(await savedToday()).toMatchObject({ memo: '', weight: null }),
    )
  })

  it('2 人目: 別のタブで入れた腕立て伏せは、この画面で腹筋を保存しても残る', async () => {
    const user = await open(`/person/son/record/${TODAY}`, /さんの記録/)
    await otherTab.savePersonRecord('son', TODAY, { pushUps: 30 })
    await press(user, '腹筋 20回')
    await press(user, '保存する')
    await waitFor(async () =>
      expect(await localRepository.getPersonRecord('son', TODAY)).toMatchObject({
        pushUps: 30,
        sitUps: 20,
      }),
    )
  })
})

/* ==========================================================================
   運動の設定・ごほうび

   「変える」を開いたあとに、この画面の一覧だけが新しくなることがある
   （開いたまま、ほかの運動・ほかのごほうびを消したときなど）。
   入力欄には開いたときの古い値が残っているので、
   **いまの一覧と比べて「変えた」と決めると、触っていない欄まで古い値に戻してしまう**。
   ========================================================================== */

const LIST_STATES: [string, boolean][] = [
  ['一覧が古いまま', false],
  ['一覧が読み直されたあと', true],
]

describe('運動の設定', () => {
  it.each([
    ['目標時間', '一覧が古いまま', false],
    ['目標時間', '一覧が読み直されたあと', true],
    ['名前', '一覧が古いまま', false],
    ['名前', '一覧が読み直されたあと', true],
  ])(
    'この画面で%sだけ変えても、別のタブで変えたもう片方は残る（%s）',
    async (changed, _name, reloadList) => {
      const user = await open('/activities', /トランポリン/)
      // 「変える」は、ウォーキング・トランポリン・ダンベルトレーニングの順に並んでいる
      await user.click(screen.getAllByRole('button', { name: '変える' })[1])
      await otherTab.updateActivity(
        'trampoline',
        changed === '名前' ? { targetMinutes: 20 } : { name: '架空のジャンプ' },
        userId,
      )
      if (reloadList) {
        await press(user, 'ダンベルトレーニングを消す')
        await press(user, '消す')
        await screen.findByText(/「ダンベルトレーニング」を消しました/)
      }

      const input = screen.getByDisplayValue(changed === '名前' ? 'トランポリン' : '30')
      await user.clear(input)
      await user.type(input, changed === '名前' ? '架空のジャンプ' : '20')
      await press(user, '保存する')

      await waitFor(async () => {
        const all = await localRepository.listActivities(userId)
        expect(all.find((activity) => activity.id === 'trampoline')).toMatchObject({
          name: '架空のジャンプ',
          targetMinutes: 20,
        })
      })
    },
  )

  it('別のタブで消した運動は、この画面で名前を変えても戻らない', async () => {
    const user = await open('/activities', /トランポリン/)
    await user.click(screen.getAllByRole('button', { name: '変える' })[1])
    await otherTab.archiveActivity('trampoline', userId)
    const input = screen.getByDisplayValue('トランポリン')
    await user.clear(input)
    await user.type(input, '架空のジャンプ')
    await press(user, '保存する')
    await screen.findByText('「架空のジャンプ」を保存しました')
    const all = await localRepository.listActivities(userId)
    expect(all.find((activity) => activity.id === 'trampoline')).toMatchObject({
      name: '架空のジャンプ',
      archived: true,
    })
  })
})

describe('ごほうび', () => {
  let target: Reward
  let another: Reward

  beforeEach(async () => {
    ;[target, another] = await localRepository.listRewards(userId)
  })

  const savedTarget = async () =>
    (await localRepository.listRewards(userId)).find((reward) => reward.id === target.id)

  /** この画面で「変える」を開く。`reloadList` なら、そのあと一覧だけを新しくする */
  async function openEditForm(user: User, change: () => Promise<unknown>, reloadList: boolean) {
    await press(user, `${target.title}を変える`)
    await change()
    if (!reloadList) return
    await press(user, `${another.title}を消す`)
    await press(user, '消す')
    await waitFor(() => expect(screen.queryByText(another.title)).not.toBeInTheDocument())
  }

  async function submit(user: User) {
    await press(user, 'この内容にする')
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'この内容にする' })).not.toBeInTheDocument(),
    )
  }

  it.each(LIST_STATES)(
    'この画面で名前だけ変えても、別のタブで変えた必要ポイント・ひとこと・受け取りの印は残る（%s）',
    async (_name, reloadList) => {
      const user = await open('/rewards', target.title)
      const elsewhere = {
        requiredPoints: 700,
        description: '別のタブのひとこと',
        redeemed: true,
        redeemedAt: '2026-08-19T03:00:00.000Z',
      }
      await openEditForm(user, () => otherTab.saveReward({ ...target, ...elsewhere }), reloadList)
      await replaceText(user, 'なにをごほうびにしますか？', '架空の旅行')
      await submit(user)
      expect(await savedTarget()).toMatchObject({ title: '架空の旅行', ...elsewhere })
    },
  )

  it.each(LIST_STATES)(
    'この画面でひとことだけ変えても、別のタブで変えた名前は残る（%s）',
    async (_name, reloadList) => {
      const user = await open('/rewards', target.title)
      const elsewhere = { ...target, title: '別のタブの名前' }
      await openEditForm(user, () => otherTab.saveReward(elsewhere), reloadList)
      await replaceText(user, 'ひとこと（任意）', 'この画面のひとこと')
      await submit(user)
      expect(await savedTarget()).toMatchObject({
        title: '別のタブの名前',
        requiredPoints: target.requiredPoints,
        description: 'この画面のひとこと',
      })
    },
  )

  it.each(LIST_STATES)(
    '別のタブで消したごほうびは、この画面で変えても戻らない（%s）',
    async (_name, reloadList) => {
      const user = await open('/rewards', target.title)
      await openEditForm(user, () => otherTab.deleteReward(target.id), reloadList)
      await replaceText(user, 'なにをごほうびにしますか？', '消したはずのごほうび')
      const before = (await localRepository.listRewards(userId)).map((reward) => reward.id)
      await submit(user)
      expect((await localRepository.listRewards(userId)).map((reward) => reward.id)).toEqual(
        before,
      )
      expect(before).not.toContain(target.id)
    },
  )
})

describe('目標', () => {
  it('別のタブで消した目標は「ホームに表示」を押しても戻らず、いまの目標が残る', async () => {
    const trip = {
      id: 'g2',
      userId,
      title: '架空の旅行',
      date: '2026-12-01',
      type: 'trip' as const,
      memo: '',
      isPrimary: false,
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
    }
    await localRepository.saveGoalEvent(trip)
    const user = await open('/goals', /架空の旅行/)
    await otherTab.deleteGoalEvent(trip.id)
    await press(user, 'ホームに表示')
    await waitFor(() => expect(screen.queryByText(/架空の旅行/)).not.toBeInTheDocument())
    const goals = await localRepository.listGoalEvents(userId)
    expect(goals.map((goal) => [goal.title, goal.isPrimary])).toEqual([['架空の検診', true]])
  })
})
