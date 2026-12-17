/**
 * 別の人の控えと、日々の記録の id が重なっているとき（2026-12-17）。
 *
 * ── 起こりうる場面 ──────────────────────────────
 * 審査用デモの記録の id は `demo-day-日付` で、日付だけで決まる。
 * 「架空のデータに戻す」を押して始め直した人と、その前に書き出した控えの人は、
 * 持ち主が別なのに、記録の id が全部重なる。
 * そのまま読み込むと、端末にいる人の記録が持ち主ごと置き換わって消えていた。
 *
 * ── 守ること ──────────────────────────────────
 * 1. 端末にいる人の行は、1 行も変わらない（id・日時も比べる）
 * 2. 控えの人の記録は、控えのとおりに入る
 * 3. 表示する人は、**減っていない日数** で決める。出せないなら 15 の保存庫を何も変えない
 * 4. 同じ人・同じ日の上書きと、何度読み込んでも増えないことは、これまでどおり
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { deleteDB } from 'idb'
import { closeDB, DB_NAME, getDB } from './db'
import { localRepository } from './localRepository'
import type { BackupData } from './repository'
import { createEmptyDayRecordInput, type DayRecord } from '@/domain/types'

const OLDER = '2026-08-01T00:00:00.000Z'
const NEWER = '2026-08-25T00:00:00.000Z'
const A = 'person-a'
const B = 'person-b'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
})

afterEach(async () => {
  await closeDB()
})

/** 2026-07 の、1 日目から数えた日付 */
const july = (day: number) => `2026-07-${String(day).padStart(2, '0')}`

/** デモと同じく、id が日付だけで決まる記録 */
function dayRecord(userId: string, day: number, memo: string): DayRecord {
  return {
    ...createEmptyDayRecordInput(july(day)),
    id: `demo-day-${july(day)}`,
    userId,
    activityMinutes: { walking: 30, trampoline: day % 2 === 0 ? 30 : 0, dumbbell: 0 },
    memo,
    createdAt: `${july(day)}T09:00:00.000Z`,
    updatedAt: `${july(day)}T09:30:00.000Z`,
  }
}

/** `days` 日ぶんの記録と、ごほうび・目標・設定などを持つ人の控え */
async function backupOf(
  userId: string,
  days: number,
  { updatedAt = OLDER, memo = `${userId} のメモ` } = {},
): Promise<BackupData> {
  const base: BackupData = {
    version: 7,
    exportedAt: NEWER,
    profile: { id: userId, displayName: userId, createdAt: OLDER, updatedAt },
    dayRecords: Array.from({ length: days }, (_, i) => dayRecord(userId, i + 1, memo)),
    pointTransactions: [],
    periodRecords: [],
    goalEvents: [],
    rewards: [
      {
        id: `reward-${userId}`,
        userId,
        title: `${userId} のごほうび`,
        requiredPoints: 100,
        description: '',
        redeemed: false,
        redeemedAt: null,
        createdAt: OLDER,
        updatedAt: OLDER,
      },
    ],
    userBadges: [],
    notificationSettings: null,
    appSettings: {
      id: `settings-${userId}`,
      userId,
      periodTrackingEnabled: userId === A,
      onboardingCompleted: true,
      updatedAt: OLDER,
    },
    climbChallenge: { userId, startedDate: july(2), startedAt: OLDER, updatedAt: OLDER },
  }
  return base
}

/** その控えだけが入った端末にする（ポイントとバッジは、アプリが記録から計算する） */
async function deviceWith(backup: BackupData): Promise<void> {
  await localRepository.clearAll()
  expect(await localRepository.importAll(backup)).toEqual({ applied: true })
  // 読み込みは「いま」を更新日時にすることがある。比べたい時刻に合わせておく
  await (await getDB()).put('profiles', backup.profile!)
}

type Rows = Record<string, string[]>

/** 15 の保存庫の中身を、id も日時も含めてそのまま控える。`userId` を渡すとその人の行だけ */
async function snapshot(userId?: string): Promise<Rows> {
  const db = await getDB()
  const out: Rows = {}
  for (const store of Array.from(db.objectStoreNames)) {
    const rows = (await db.getAll(store)) as { id?: string; userId?: string }[]
    out[store] = rows
      .filter((row) => !userId || (store === 'profiles' ? row.id : row.userId) === userId)
      .map((row) => JSON.stringify(row))
      .sort()
  }
  return out
}

/**
 * 運動の設定は、2 人が同じ id を使うと「人の id:運動の id」の鍵で取り分ける（2026-12-16）。
 * その鍵だけを元に戻して、ほかは何も省かずに比べる。
 */
function withoutKeptKeys(rows: Rows, userId: string): Rows {
  return {
    ...rows,
    activitySettings: rows.activitySettings
      .map((row) => row.replace(`"id":"${userId}:`, '"id":"'))
      .sort(),
  }
}

const rowsOf = async (userId: string) => withoutKeptKeys(await snapshot(userId), userId)
const shownId = async () => (await localRepository.getAnyProfile())?.id
const recordsOf = (userId: string) => localRepository.listDayRecords(userId)
const withoutId = (record: DayRecord) => ({ ...record, id: undefined })

describe('控えの人のほうが記録が多い（読み込んで、表示が切り替わる）', () => {
  it('端末にいる人の行は 1 行も変わらず、控えの人の記録は控えのとおりに入る', async () => {
    const backup = await backupOf(A, 6)
    await deviceWith(await backupOf(B, 5))
    const before = await rowsOf(B)
    expect(before.dayRecords).toHaveLength(5)
    expect(before.pointTransactions.length).toBeGreaterThan(0)

    expect(await localRepository.importAll(backup)).toEqual({ applied: true })

    expect(await rowsOf(B)).toEqual(before)
    expect(await shownId()).toBe(A)
    const mine = await recordsOf(A)
    expect(mine.map((r) => [r.date, r.memo, r.activityMinutes, r.createdAt, r.updatedAt])).toEqual(
      backup.dayRecords.map((r) => [r.date, r.memo, r.activityMinutes, r.createdAt, r.updatedAt]),
    )
  })

  it('新しい id になるのは、ほかの人が使っていた id の行だけ。全部の id が 1 つずつ', async () => {
    const backup = await backupOf(A, 6)
    await deviceWith(await backupOf(B, 5))
    await localRepository.importAll(backup)

    const mine = await recordsOf(A)
    const keptOriginal = mine.filter((r) => r.id === `demo-day-${r.date}`)
    expect(keptOriginal.map((r) => r.date)).toEqual([july(6)])
    const all = await (await getDB()).getAllKeys('dayRecords')
    expect(all).toHaveLength(11)
    expect(new Set(all).size).toBe(11)
  })

  it('2 人のポイントと登山の高さのもとは、それぞれ自分の記録だけから決まる', async () => {
    const onlyA = await backupOf(A, 6)
    await deviceWith(onlyA)
    const aloneA = await localRepository.getTotalPoints(A)
    const badgesA = (await localRepository.listUserBadges(A)).map((b) => b.badgeId).sort()
    await deviceWith(await backupOf(B, 5))
    const aloneB = await localRepository.getTotalPoints(B)

    await localRepository.importAll(onlyA)
    expect(await localRepository.getTotalPoints(A)).toBe(aloneA)
    expect((await localRepository.listUserBadges(A)).map((b) => b.badgeId).sort()).toEqual(badgesA)
    expect(await localRepository.getClimbChallenge(A)).toEqual(onlyA.climbChallenge)
    // 計算し直しても変わらない（読み込む前の点が残っているだけ、ではない）
    expect((await localRepository.refreshPoints(B)).totalPoints).toBe(aloneB)
    expect(await localRepository.getTotalPoints(B)).toBe(aloneB)
  })

  it('同じ控えを 3 回読み込んでも、記録もポイントも増えない', async () => {
    const backup = await backupOf(A, 6)
    await deviceWith(await backupOf(B, 5))
    await localRepository.importAll(backup)
    const first = await snapshot()

    for (let time = 2; time <= 3; time += 1) {
      expect(await localRepository.importAll(backup)).toEqual({ applied: true })
      const now = await snapshot()
      // ポイントは毎回記録から作り直すので、id と作った時刻だけ変わる。件数と中身は同じ
      const points = (rows: Rows) =>
        rows.pointTransactions
          .map((row) => ({ ...JSON.parse(row), id: '', createdAt: '' }))
          .map((row) => JSON.stringify(row))
          .sort()
      expect(points(now)).toEqual(points(first))
      expect({ ...now, pointTransactions: [] }).toEqual({ ...first, pointTransactions: [] })
    }
  })

  it('読み込んだあとに書き出した控えは、まっさらな端末にも、もう一人のいる端末にも戻せる', async () => {
    const b = await backupOf(B, 5)
    await deviceWith(b)
    await localRepository.importAll(await backupOf(A, 6))
    const again = await localRepository.exportAll(A)
    const expected = await recordsOf(A)

    await localRepository.clearAll()
    await localRepository.importAll(again)
    expect(await recordsOf(A)).toEqual(expected)

    await deviceWith(b)
    const before = await rowsOf(B)
    await localRepository.importAll(again)
    expect((await recordsOf(A)).map(withoutId)).toEqual(expected.map(withoutId))
    expect(await rowsOf(B)).toEqual(before)
  })
})

describe('控えの人のほうが記録が少ない（読み込んでも画面に出ない）', () => {
  it.each([1, 4, 5])(
    '端末に 6 日・控えに %i 日: 断って、15 の保存庫が 1 行も変わらない',
    async (days) => {
      const backup = await backupOf(A, days, { updatedAt: NEWER })
      await deviceWith(await backupOf(B, 6, { memo: 'B だけの架空メモ' }))
      const before = await snapshot()

      expect(await localRepository.importAll(backup)).toEqual({
        applied: false,
        reason: 'otherProfile',
      })
      expect(await snapshot()).toEqual(before)
      expect(await shownId()).toBe(B)
      expect((await recordsOf(B)).every((r) => r.memo === 'B だけの架空メモ')).toBe(true)
    },
  )
})

describe('記録の日数が同じ', () => {
  it.each([
    ['控えの人のほうが古い', A, B, OLDER, NEWER, false],
    ['控えの人のほうが新しい', A, B, NEWER, OLDER, true],
    // 時刻まで同じなら、id の大きい方を出す。どちらが控えでも同じ人になる
    ['更新の時刻も同じ（控えの id が小さい）', A, B, OLDER, OLDER, false],
    ['更新の時刻も同じ（控えの id が大きい）', B, A, OLDER, OLDER, true],
  ])('%s', async (_name, imported, current, importedAt, currentAt, applied) => {
    const backup = await backupOf(imported, 5, { updatedAt: importedAt })
    await deviceWith(await backupOf(current, 5, { updatedAt: currentAt }))
    const before = await snapshot()
    const mine = await rowsOf(current)

    expect((await localRepository.importAll(backup)).applied).toBe(applied)
    expect(await shownId()).toBe(applied ? imported : current)
    // 断ったら全部そのまま。入れたときも、端末にいた人の行はそのまま
    if (applied) expect(await rowsOf(current)).toEqual(mine)
    else expect(await snapshot()).toEqual(before)
  })

  it('3 人が完全に並んでも、入った順番に関係なく、いつも同じ人を出す', async () => {
    const people = ['p1', 'p2', 'p3']
    const orders = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ]
    for (const order of orders) {
      const db = await getDB()
      await localRepository.clearAll()
      for (const index of order) {
        const id = people[index]
        await db.put('profiles', { id, displayName: id, createdAt: OLDER, updatedAt: OLDER })
      }
      expect(await shownId()).toBe('p3')
    }
  })
})

describe('これまでどおりのこと', () => {
  it('同じ人・同じ日は、いまの行の id のまま控えの内容になる。ほかの人の同じ日には触れない', async () => {
    const backup = await backupOf(A, 6)
    await deviceWith(await backupOf(B, 5))
    await localRepository.importAll(backup)
    const ids = (await recordsOf(A)).map((r) => [r.date, r.id])
    const other = await rowsOf(B)

    await localRepository.saveDayRecord(A, { date: july(3), memo: '控えのあとに書いたメモ' })
    await localRepository.importAll(backup)

    const mine = await recordsOf(A)
    expect(mine.find((r) => r.date === july(3))?.memo).toBe(`${A} のメモ`)
    expect(mine.map((r) => [r.date, r.id])).toEqual(ids)
    expect(await rowsOf(B)).toEqual(other)
  })

  it('控えに無い日の記録は残る', async () => {
    await deviceWith(await backupOf(A, 5))
    await localRepository.saveDayRecord(A, { date: july(20), memo: 'あとから書いた日' })
    await localRepository.importAll(await backupOf(A, 5))
    expect((await recordsOf(A)).map((r) => r.date)).toContain(july(20))
  })
})

describe('1 つの控えの中や、同じ人の中で id が重なっているとき', () => {
  it('控えの 2 日が同じ id でも、2 日とも入る。もう一度読み込んでも増えない', async () => {
    const backup = await backupOf(A, 4)
    backup.dayRecords[2] = { ...backup.dayRecords[2], id: backup.dayRecords[1].id }
    await deviceWith(backup)
    const first = await recordsOf(A)
    expect(first.map((r) => r.date)).toEqual([july(1), july(2), july(3), july(4)])
    expect(new Set(first.map((r) => r.id)).size).toBe(4)

    await localRepository.importAll(backup)
    expect(await recordsOf(A)).toEqual(first)
  })

  it('同じ人の別の日がその id を使っていても、どちらの日も残る', async () => {
    await deviceWith(await backupOf(A, 2))
    const backup = await backupOf(A, 1)
    backup.dayRecords = [{ ...dayRecord(A, 9, '9 日のメモ'), id: `demo-day-${july(2)}` }]
    await localRepository.importAll(backup)
    expect((await recordsOf(A)).map((r) => [r.date, r.memo])).toEqual([
      [july(1), `${A} のメモ`],
      [july(2), `${A} のメモ`],
      [july(9), '9 日のメモ'],
    ])
  })
})
