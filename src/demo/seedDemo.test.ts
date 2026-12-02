/**
 * 審査用デモの「架空のデータを入れる・戻す」（`seedDemo.ts`）の見張り。
 *
 * ── いちばん大事なこと ──────────────────────────
 * **すでに記録がある保存庫には、何も書かない。**
 * デモの仕組みは本番用のビルドには入らないが、万一のときでも
 * 記録が 1 件でもあれば手を出さないことを、ここで確かめる。
 *
 * そのほかに守りたいこと:
 *   - 初めて開いたときは、架空のデータが入っている（審査の方がすぐ試せる）
 *   - 開き直しても入れ直さない（審査の方が入れた記録・消した状態を守る）
 *   - 「架空のデータに戻す」は、いまの記録を消して最初の状態に戻す
 *   - うまく入らなかったときは、途中まで入ったものを残さない
 *
 * 使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { closeDB, DB_NAME, getDB } from '@/data/db'
import { localRepository } from '@/data/localRepository'
import { buildClimbProgress, MOUNTAINS } from '@/domain/climb'
import { todayJst } from '@/domain/date'
import { createEmptyDayRecordInput } from '@/domain/types'
import { DEMO_DISPLAY_NAME, DEMO_RECORD_COUNT, DEMO_STRETCH_ID } from './demoData'
import {
  demoDatabaseExists,
  prepareDemoOnFirstVisit,
  resetDemoData,
  seedDemoData,
} from './seedDemo'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** 保存庫の中身を、store ごとにまるごと写し取る（並び順をそろえて比べる） */
async function snapshot(): Promise<Record<string, unknown[]>> {
  const db = await getDB()
  const result: Record<string, unknown[]> = {}
  for (const store of Array.from(db.objectStoreNames).sort()) {
    result[store] = await db.getAll(store)
  }
  return result
}

async function countAll(): Promise<number> {
  const all = await snapshot()
  return Object.values(all).reduce((sum, rows) => sum + rows.length, 0)
}

describe('初めて開いたとき', () => {
  it('保存庫がまだ無ければ、架空のデータを入れる', async () => {
    expect(await demoDatabaseExists()).toBe(false)

    expect(await prepareDemoOnFirstVisit()).toBe('seeded')

    const profile = await localRepository.getAnyProfile()
    expect(profile?.displayName).toBe(DEMO_DISPLAY_NAME)
    if (!profile) return

    const records = await localRepository.listDayRecords(profile.id)
    expect(records).toHaveLength(DEMO_RECORD_COUNT)
    expect(records.some((record) => record.date === todayJst())).toBe(false)

    // 本人が足した運動の例（ストレッチ）も入っている。
    // （最初の版では控えにプロフィールを入れておらず、ここが黙って抜けていた）
    const activityIds = (await localRepository.listActivities(profile.id)).map((a) => a.id)
    expect(activityIds).toEqual(['walking', 'trampoline', 'dumbbell', DEMO_STRETCH_ID])

    // ポイントとバッジは、アプリ自身が記録から計算したもの。ストレッチのぶんも入る
    const transactions = await localRepository.listPointTransactions(profile.id)
    expect(transactions.length).toBeGreaterThan(0)
    expect(transactions.some((row) => row.activityId === DEMO_STRETCH_ID)).toBe(true)
    expect((await localRepository.listUserBadges(profile.id)).length).toBeGreaterThan(0)

    // 登山は六甲山の山頂の少し手前から
    const climb = await localRepository.getClimbChallenge(profile.id)
    expect(climb).not.toBeNull()
    if (!climb) return
    const progress = buildClimbProgress(transactions, climb.startedDate, todayJst())
    expect(progress.current?.id).toBe(MOUNTAINS[0].id)
    expect(progress.remainingOnCurrent).toBeGreaterThanOrEqual(11)

    // 初回設定と同じものがそろっている（ごほうび・目標の日・2 人目の記録）
    expect((await localRepository.listRewards(profile.id)).length).toBeGreaterThan(0)
    expect((await localRepository.listGoalEvents(profile.id)).length).toBe(1)

    // 2 人目（開発者本人）の 4 項目は入っている。作業時間はここにだけある
    const person = await localRepository.listPersonRecords('son')
    expect(person).toHaveLength(14)
    expect(person.reduce((sum, record) => sum + record.workMinutes, 0)).toBeGreaterThan(0)
    expect(person.every((record) => record.pushUps > 0 && record.sitUps > 0 && record.gripReps > 0)).toBe(true)

    // 1 人目（母）の作業時間は 0 件（保存庫まるごとで数える。期間を区切らない）
    expect(await (await getDB()).count('workLogs')).toBe(0)
  })

  it('2 人目の記録を足しても消しても、母のポイント・バッジ・ごほうび・登山は 1 つも変わらない', async () => {
    await prepareDemoOnFirstVisit()
    const profile = await localRepository.getAnyProfile()
    if (!profile) throw new Error('no profile')

    const motherState = async () => {
      const db = await getDB()
      const strip = <T,>(rows: T[], keys: (keyof T)[]) =>
        rows.map((row) => JSON.stringify(keys.map((key) => row[key]))).sort()
      return {
        points: strip(await db.getAll('pointTransactions'), ['transactionKey', 'points', 'targetDate']),
        badges: strip(await db.getAll('userBadges'), ['badgeId', 'earnedDate']),
        rewards: strip(await db.getAll('rewards'), ['title', 'requiredPoints', 'redeemed']),
        climb: strip(await db.getAll('climbChallenges'), ['startedDate']),
        records: strip(await db.getAll('dayRecords'), ['date', 'walkingMinutes', 'trampolineMinutes']),
      }
    }
    const before = await motherState()

    // 今日の 2 人目の記録（作業時間を含む 4 項目）を足して、計算し直す
    await localRepository.savePersonRecord('son', todayJst(), {
      pushUps: 50,
      sitUps: 50,
      gripReps: 100,
      workMinutes: 600,
    })
    await localRepository.refreshPoints(profile.id)
    expect(await motherState()).toEqual(before)

    // 2 人目の記録をすべて消しても同じ
    for (const record of await localRepository.listPersonRecords('son')) {
      await localRepository.savePersonRecord('son', record.date, {
        pushUps: 0,
        sitUps: 0,
        gripReps: 0,
        workMinutes: 0,
      })
    }
    expect(await localRepository.listPersonRecords('son')).toHaveLength(0)
    await localRepository.refreshPoints(profile.id)
    expect(await motherState()).toEqual(before)
  })

  it('開いた時点では「おかえりバッジ」は未獲得。今日ウォーキング 30分を記録すると、それだけが新しく取れ、おかえりボーナス +5pt が付く', async () => {
    // 2026-12-01 の夜（ご本人の指示）: 審査の方が自分で記録して、おかえりバッジのお祝いを見られるようにした
    await prepareDemoOnFirstVisit()
    const profile = await localRepository.getAnyProfile()
    if (!profile) throw new Error('no profile')

    const before = (await localRepository.listUserBadges(profile.id)).map((badge) => badge.badgeId)
    expect(before).not.toContain('welcomeBack')
    expect(before.length).toBeGreaterThan(0)

    const result = await localRepository.saveDayRecord(profile.id, {
      ...createEmptyDayRecordInput(todayJst()),
      walkingMinutes: 30,
      activityMinutes: { walking: 30 },
    })
    expect(result.newBadges).toEqual(['welcomeBack'])
    const bonus = result.earnedTransactions.filter((row) => row.reason === 'returnBonus')
    expect(bonus.map((row) => row.points)).toEqual([5])
    expect(
      result.earnedTransactions
        .filter((row) => row.reason !== 'returnBonus')
        .reduce((sum, row) => sum + row.points, 0),
    ).toBe(10)
  })

  it('開き直しても入れ直さない（保存庫の中身は 1 つも変わらない）', async () => {
    await prepareDemoOnFirstVisit()
    const before = await snapshot()

    await closeDB()
    expect(await demoDatabaseExists()).toBe(true)
    expect(await prepareDemoOnFirstVisit()).toBe('kept')

    expect(await snapshot()).toEqual(before)
  })
})

describe('すでに記録がある保存庫には、何も書かない', () => {
  it('記録が 1 件でもあれば、何も足さない・消さない・書き換えない', async () => {
    const profile = await localRepository.setupNewUser({
      displayName: 'テスト',
      goal: null,
      periodTrackingEnabled: false,
      createDefaultRewards: false,
    })
    await localRepository.saveDayRecord(profile.id, {
      ...createEmptyDayRecordInput(todayJst()),
      walkingMinutes: 30,
      activityMinutes: { walking: 30 },
    })
    const before = await snapshot()

    expect(await prepareDemoOnFirstVisit()).toBe('kept')

    expect(await snapshot()).toEqual(before)
    expect((await localRepository.getAnyProfile())?.displayName).toBe('テスト')
  })

  it('保存庫があるか分からないブラウザでも、持ち主がいれば何もしない', async () => {
    await localRepository.setupNewUser({
      displayName: 'テスト',
      goal: null,
      periodTrackingEnabled: false,
      createDefaultRewards: false,
    })
    const before = await snapshot()
    vi.spyOn(indexedDB, 'databases').mockRejectedValue(new Error('not supported'))

    expect(await prepareDemoOnFirstVisit()).toBe('kept')
    expect(await snapshot()).toEqual(before)
  })
})

describe('審査の方が「すべての記録を消す」を押したあと', () => {
  it('開き直しても、架空のデータは勝手に戻らない（空のまま）', async () => {
    await prepareDemoOnFirstVisit()
    expect(await countAll()).toBeGreaterThan(0)

    // 設定の「すべての記録を消す」と同じ処理
    await localRepository.clearAll()
    await closeDB()

    expect(await prepareDemoOnFirstVisit()).toBe('kept')
    expect(await countAll()).toBe(0)
  })
})

describe('「架空のデータに戻す」', () => {
  it('いまの記録を消して、最初の架空のデータに戻す', async () => {
    await prepareDemoOnFirstVisit()
    const profile = await localRepository.getAnyProfile()
    if (!profile) throw new Error('no profile')
    // 審査の方が今日を記録した
    await localRepository.saveDayRecord(profile.id, {
      ...createEmptyDayRecordInput(todayJst()),
      walkingMinutes: 30,
      activityMinutes: { walking: 30 },
    })

    await resetDemoData()

    const profiles = await (await getDB()).getAll('profiles')
    expect(profiles).toHaveLength(1)
    expect(profiles[0].displayName).toBe(DEMO_DISPLAY_NAME)
    const records = await localRepository.listDayRecords(profiles[0].id)
    expect(records).toHaveLength(DEMO_RECORD_COUNT)
    expect(records.some((record) => record.date === todayJst())).toBe(false)
  })

  it('空にしたあとでも戻せる', async () => {
    await prepareDemoOnFirstVisit()
    await localRepository.clearAll()

    await resetDemoData()

    expect((await localRepository.getAnyProfile())?.displayName).toBe(DEMO_DISPLAY_NAME)
  })
})

describe('うまく入らなかったとき', () => {
  it('途中まで入ったものを残さず、「用意できなかった」と返す（例外は外へ出さない）', async () => {
    vi.spyOn(localRepository, 'importAll').mockRejectedValue(new Error('quota'))

    expect(await prepareDemoOnFirstVisit()).toBe('failed')
    expect(await countAll()).toBe(0)
  })

  it('入れる関数そのものは、失敗を呼び出し側へ伝える（戻すボタンが知らせるため）', async () => {
    vi.spyOn(localRepository, 'importAll').mockRejectedValue(new Error('quota'))
    await expect(seedDemoData(localRepository, todayJst())).rejects.toThrow()
  })
})
