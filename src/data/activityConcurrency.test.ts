/**
 * 2 つのタブから、運動の設定をほぼ同時に変えたとき。
 *
 * 「読む → 書く」のあいだに別のタブの保存が入ると、あとから書いたほうが
 * **読んだときの古い内容ごと** 上書きして、先の変更が消える。
 * 読むのと書くのを 1 つのまとまりで行えば、あいだに入られない。
 *
 * ここでは別々の接続（＝別のタブのデータ層）を 2 つ使い、待たずに続けて呼ぶ。
 * 本物の 2 つのタブでの確認は、これとは別にブラウザで行う。使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteDB, openDB } from 'idb'
import { closeDB, DB_NAME, type HealthDB, type HealthDBSchema } from './db'
import { LocalHealthRepository, localRepository as tabA } from './localRepository'
import { todayJst } from '@/domain/date'
import { createEmptyDayRecordInput, MAX_ACTIVE_ACTIVITIES } from '@/domain/types'

const PAST = '2026-08-10'
let userId = ''
let connection: HealthDB | null = null
let tabB: LocalHealthRepository

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  userId = (
    await tabA.setupNewUser({
      displayName: 'テスト花子',
      periodTrackingEnabled: false,
      createDefaultRewards: false,
      goal: null,
    })
  ).id
  connection = await openDB<HealthDBSchema>(DB_NAME)
  tabB = new LocalHealthRepository(async () => connection as HealthDB)
})

afterEach(async () => {
  vi.restoreAllMocks()
  connection?.close()
  connection = null
  await closeDB()
})

async function walking() {
  const found = (await tabA.listActivities(userId)).find((row) => row.id === 'walking')!
  return { name: found.name, target: found.targetMinutes, archived: found.archived }
}

const walked = (date: string, minutes: number) => ({
  ...createEmptyDayRecordInput(date),
  activityMinutes: { walking: minutes },
})

describe('ほぼ同時の変更は、どちらも残る', () => {
  it.each([
    ['名前が先', true],
    ['目標時間が先', false],
  ])('名前と目標時間（%s）', async (_name, nameFirst) => {
    const changeName = () => tabA.updateActivity('walking', { name: '朝の散歩' }, userId)
    const changeTarget = () => tabB.updateActivity('walking', { targetMinutes: 20 }, userId)
    await Promise.all(
      nameFirst ? [changeName(), changeTarget()] : [changeTarget(), changeName()],
    )
    expect(await walking()).toEqual({ name: '朝の散歩', target: 20, archived: false })
  })

  it.each([
    ['消すのが先', true],
    ['名前が先', false],
  ])('「消す」と名前（%s）: 消した運動は戻らない', async (_name, archiveFirst) => {
    const archive = () => tabA.archiveActivity('walking', userId)
    const changeName = () => tabB.updateActivity('walking', { name: '朝の散歩' }, userId)
    await Promise.all(
      archiveFirst ? [archive(), changeName()] : [changeName(), archive()],
    )
    expect(await walking()).toEqual({ name: '朝の散歩', target: 30, archived: true })
  })

  it('目標時間の変更と、今日の記録: 分数も新しい目標も残り、過去の日の目標とポイントは動かない', async () => {
    await tabA.saveDayRecord(userId, walked(PAST, 30))
    const pastPoints = async () =>
      (await tabA.listPointTransactions(userId, { from: PAST, to: PAST })).map((row) => [
        row.reason,
        row.points,
      ])
    const before = await pastPoints()
    expect(before).toContainEqual(['walking', 10])

    const today = todayJst()
    await Promise.all([
      tabA.updateActivity('walking', { targetMinutes: 20 }, userId),
      tabB.saveDayRecord(userId, walked(today, 20), { removeIfEmpty: true }),
    ])

    const [past, now] = await tabA.listDayRecords(userId)
    expect([past.date, past.activityMinutes?.walking, past.activityTargets?.walking]).toEqual([
      PAST,
      30,
      30,
    ])
    expect([now.date, now.activityMinutes?.walking, now.activityTargets?.walking]).toEqual([
      today,
      20,
      20,
    ])
    expect(await pastPoints()).toEqual(before)
    // 今日は新しい目標（20分）に届いているので、付け直さなくてもポイントが合っている
    const total = await tabA.getTotalPoints(userId)
    expect((await tabB.refreshPoints(userId)).totalPoints).toBe(total)
    const todayPoints = await tabA.listPointTransactions(userId, { from: today, to: today })
    expect(todayPoints.some((row) => row.reason === 'walking')).toBe(true)
  })

  it('あと 1 つで上限のときに、両方のタブで足しても上限を超えない', async () => {
    for (let count = 3; count < MAX_ACTIVE_ACTIVITIES - 1; count += 1) {
      await tabA.addActivity(userId, { name: `架空の運動${count}`, targetMinutes: 10 })
    }
    const results = await Promise.allSettled([
      tabA.addActivity(userId, { name: 'タブAの運動', targetMinutes: 10 }),
      tabB.addActivity(userId, { name: 'タブBの運動', targetMinutes: 10 }),
    ])
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    const active = (await tabA.listActivities(userId)).filter((row) => !row.archived)
    expect(active).toHaveLength(MAX_ACTIVE_ACTIVITIES)
  })
})

describe('途中で失敗したら、運動の設定も変わらない', () => {
  it('今日の記録の目標をそろえ直すところで失敗すると、目標時間の変更ごと取り消す', async () => {
    const today = todayJst()
    await tabA.saveDayRecord(userId, walked(today, 20))

    const { put } = IDBObjectStore.prototype
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...args
    ) {
      if (this.name === 'dayRecords') throw new DOMException('架空の失敗', 'DataError')
      return put.apply(this, args)
    })
    await expect(
      tabA.updateActivity('walking', { targetMinutes: 20 }, userId),
    ).rejects.toThrow()
    vi.restoreAllMocks()

    expect(await walking()).toEqual({ name: 'ウォーキング', target: 30, archived: false })
    expect((await tabA.getDayRecord(userId, today))?.activityTargets?.walking).toBe(30)
  })
})
