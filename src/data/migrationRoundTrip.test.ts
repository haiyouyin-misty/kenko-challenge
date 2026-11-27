/**
 * 引っ越し（書き出し → 読み込み）で、何ひとつ失われないことの見張り。
 *
 * ── なぜ必要か ──────────────────────────────────
 * 母は Android から Windows パソコンへ引っ越す。
 * その道は「書き出す → 別の端末で読み込む」の 1 本だけで、
 * **やり直しは効くが、気づかず欠けていたら分からない**。
 *
 * 既存の往復テストは記録 1 件とメモとポイントだけを見ていた。
 * 保存する場所（store）は 10 個ある。
 * どれか 1 つを `exportAll` が書き忘れても、
 * 「だいたい戻った」ように見えてしまう。
 *
 * ここでは **全 store をまるごと比べる**。
 * 引っ越しのあとで 1 バイトでも変わっていたら落ちる。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { deleteDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDB, DB_NAME, getDB } from './db'
import { LocalHealthRepository } from './localRepository'

/** 引っ越しで運ぶべき store。1 つでも増えたらここに足す。 */
/**
 * 引っ越しで守る store。
 *
 * ⚠️ **store を増やしたら、ここにも足すこと。**
 * 2026-09-10 まで `workLogs`（v4）と `climbChallenges`（v5）が抜けており、
 * この 2 つは **書き出しを止めても、この検査が通ってしまう**状態だった。
 * 母から見れば「引っ越したら作業時間と登山が消えていた」になる。
 * （実装は両方とも正しく運んでいた。抜けていたのは見張りのほう）
 */
const ALL_STORES = [
  'profiles',
  'dayRecords',
  'pointTransactions',
  'periodRecords',
  'goalEvents',
  'rewards',
  'userBadges',
  'notificationSettings',
  'appSettings',
  'activitySettings',
  'workLogs',
  'climbChallenges',
  // v6（2026-09-14）。いっしょに登るアバター
  'climbAvatars',
] as const

let repo: LocalHealthRepository

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  repo = new LocalHealthRepository()
})

afterEach(async () => {
  await closeDB()
})

/**
 * ポイントの履歴だけは、比べ方を変える。
 *
 * ── なぜか ──────────────────────────────────────
 * ポイントは控えから戻すのではなく、**記録から作り直している**
 * （CLAUDE.md §4「ポイントは常に記録状態から導出する」）。
 * そのため引っ越しのあとは
 *   - `id` … 新しく振り直される
 *   - `createdAt` … 読み込んだ時刻になる
 * が変わる。**中身（何の点が何点、どの日ぶんか）は変わらない。**
 *
 * ここを丸ごと比べると、正しい実装なのに落ちてしまう。
 * だから「意味のある中身」だけを比べる。
 * ──────────────────────────────────────────────
 */
function meaningfulTransaction(row: Record<string, unknown>): Record<string, unknown> {
  const { id: _id, createdAt: _createdAt, ...rest } = row
  return rest
}

/** 全 store の中身を、比べられる形で取り出す */
async function snapshotAll(): Promise<Record<string, unknown[]>> {
  const db = await getDB()
  const snapshot: Record<string, unknown[]> = {}
  for (const store of ALL_STORES) {
    const rows = (await db.getAll(store)) as unknown[]
    snapshot[store] = rows
      .map((row) => {
        const copy = JSON.parse(JSON.stringify(row)) as Record<string, unknown>
        return store === 'pointTransactions' ? meaningfulTransaction(copy) : copy
      })
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  }
  return snapshot
}

/** Android でしばらく使ったあとの状態を作る（できるだけ盛りだくさんに） */
async function seedRichData(): Promise<string> {
  const profile = await repo.setupNewUser({
    displayName: 'テストさん',
    goal: { title: '健康診断', date: '2026-12-01', type: 'healthCheckup' },
    periodTrackingEnabled: true,
    createDefaultRewards: true,
  })

  // 自分で運動を足して、1 つは消してある
  const yoga = await repo.addActivity(profile.id, { name: 'ヨガ', targetMinutes: 15 })
  const swim = await repo.addActivity(profile.id, { name: '水泳', targetMinutes: 45 })
  await repo.archiveActivity(swim.id)

  // 目標時間を途中で変える（過去の控えが残る形を作る）
  await repo.updateActivity(yoga.id, { targetMinutes: 25 })

  // 記録をいろいろな形で入れる
  const days: [string, Record<string, unknown>][] = [
    ['2026-08-01', { walkingMinutes: 30, trampolineMinutes: 30 }],
    ['2026-08-02', { walkingMinutes: 20, memo: '少しだけ歩いた' }],
    ['2026-08-03', { dumbbellMinutes: 30, weight: 61.2 }],
    ['2026-08-04', { isLightMode: true, condition: 'unwell', hasPain: true, painNote: 'ひざ' }],
    ['2026-08-05', { walkingMinutes: 30, ateSweets: true }],
    ['2026-08-06', { activityMinutes: { [yoga.id]: 25 } }],
  ]
  for (const [date, extra] of days) {
    await repo.saveDayRecord(profile.id, {
      date,
      walkingMinutes: 0,
      trampolineMinutes: 0,
      dumbbellMinutes: 0,
      ateSweets: false,
      condition: null,
      hasPain: false,
      painNote: '',
      memo: '',
      weight: null,
      isLightMode: false,
      ...extra,
    } as never)
  }

  // ごほうびを 1 つ受け取り済みにする
  const rewards = await repo.listRewards(profile.id)
  if (rewards[0]) {
    await repo.saveReward({ ...rewards[0], redeemed: true, redeemedAt: '2026-08-05T00:00:00.000Z' })
  }

  // 作業時間（v4）。ポイントにはつながらない別の入れ物
  await repo.saveWorkMinutes(profile.id, '2026-08-03', 450)
  await repo.saveWorkMinutes(profile.id, '2026-08-04', 480)

  // 登山チャレンジ（v5）。保存しているのは「いつ始めたか」だけ
  await repo.startClimbChallenge(profile.id, '2026-08-01')

  // アバター（v6）。既定ではないものを選んでおく（戻らなければ分かるように）
  await repo.saveClimbAvatar(profile.id, 'outdoor')

  // からだの記録
  await repo.savePeriodRecord({
    id: 'period-1',
    userId: profile.id,
    startDate: '2026-08-02',
    endDate: '2026-08-06',
    cycleLengthDays: null,
    symptoms: ['cramps'],
    memo: '',
    createdAt: '2026-08-02T00:00:00.000Z',
    updatedAt: '2026-08-02T00:00:00.000Z',
  } as never)

  return profile.id
}

describe('引っ越しで何も失われない', () => {
  it('下ごしらえで、全 store に中身が入っている（検査が空振りしない）', async () => {
    await seedRichData()
    const snapshot = await snapshotAll()

    for (const store of ALL_STORES) {
      expect(snapshot[store]!.length, `${store} が空。検査の意味が無い`).toBeGreaterThan(0)
    }
  })

  it('書き出して、まっさらにして、読み込むと、すべて元どおり', async () => {
    const userId = await seedRichData()
    const before = await snapshotAll()

    const backup = await repo.exportAll(userId)
    await repo.clearAll()

    // いったん本当に空になっていること
    const emptied = await snapshotAll()
    for (const store of ALL_STORES) {
      expect(emptied[store], `${store} が消えていない`).toEqual([])
    }

    await repo.importAll(backup)
    const after = await snapshotAll()

    for (const store of ALL_STORES) {
      expect(after[store], `${store} が引っ越しで変わった`).toEqual(before[store])
    }
  })

  it('ポイントは 1 円も増えも減りもしない', async () => {
    const userId = await seedRichData()
    const totalBefore = await repo.getTotalPoints(userId)
    const keysBefore = (await repo.listPointTransactions(userId))
      .map((row) => row.transactionKey)
      .sort()

    const backup = await repo.exportAll(userId)
    await repo.clearAll()
    await repo.importAll(backup)

    expect(await repo.getTotalPoints(userId)).toBe(totalBefore)
    expect(
      (await repo.listPointTransactions(userId)).map((row) => row.transactionKey).sort(),
    ).toEqual(keysBefore)
  })

  it('消した運動も、消したまま戻る', async () => {
    const userId = await seedRichData()
    const archivedBefore = (await repo.listActivities(userId))
      .filter((activity) => activity.archived)
      .map((activity) => activity.name)
    expect(archivedBefore).toContain('水泳')

    const backup = await repo.exportAll(userId)
    await repo.clearAll()
    await repo.importAll(backup)

    const archivedAfter = (await repo.listActivities(userId))
      .filter((activity) => activity.archived)
      .map((activity) => activity.name)
    expect(archivedAfter).toEqual(archivedBefore)
  })

  it('目標時間を変えたあとでも、過去の判定は動かない', async () => {
    const userId = await seedRichData()
    const before = await repo.listDayRecords(userId)
    const targetsBefore = before.map((record) => record.activityTargets)

    const backup = await repo.exportAll(userId)
    await repo.clearAll()
    await repo.importAll(backup)

    const after = await repo.listDayRecords(userId)
    expect(after.map((record) => record.activityTargets)).toEqual(targetsBefore)
  })

  it('二度読み込んでも、増えない', async () => {
    // 同じ控えを 2 回選んでしまうことは、実際にありうる
    const userId = await seedRichData()
    const before = await snapshotAll()

    const backup = await repo.exportAll(userId)
    await repo.importAll(backup)
    await repo.importAll(backup)

    const after = await snapshotAll()
    for (const store of ALL_STORES) {
      expect(after[store], `${store} が二重になった`).toEqual(before[store])
    }
  })
})

describe('ポイントは控えから戻さず、記録から作り直す', () => {
  /* CLAUDE.md §4 の考え方が、引っ越しでも守られていることの確認。
     控えの中のポイントをそのまま信じると、
     こわれた控えや手で書き換えた控えで点が水増しできてしまう。 */

  it('控えのポイントを書き換えても、記録どおりの点になる', async () => {
    const userId = await seedRichData()
    const correctTotal = await repo.getTotalPoints(userId)

    const backup = await repo.exportAll(userId)
    // 控えの中で点を 10 倍に書き換える（手で編集した控えを想定）
    const tampered = {
      ...backup,
      pointTransactions: backup.pointTransactions.map((row) => ({
        ...row,
        points: row.points * 10,
      })),
    }

    await repo.clearAll()
    await repo.importAll(tampered)

    expect(
      await repo.getTotalPoints(userId),
      '控えの点をそのまま信じてしまっている',
    ).toBe(correctTotal)
  })

  it('控えからポイントを丸ごと消しても、記録から復活する', async () => {
    const userId = await seedRichData()
    const correctTotal = await repo.getTotalPoints(userId)

    const backup = await repo.exportAll(userId)
    const withoutPoints = { ...backup, pointTransactions: [] }

    await repo.clearAll()
    await repo.importAll(withoutPoints)

    expect(await repo.getTotalPoints(userId)).toBe(correctTotal)
  })
})

describe('控えの中身', () => {
  it('運ぶべき store が、控えにすべて入っている', async () => {
    const userId = await seedRichData()
    const backup = await repo.exportAll(userId)

    // BackupData の形と、store の対応を突き合わせる
    expect(backup.profile).not.toBeNull()
    expect(backup.dayRecords.length).toBeGreaterThan(0)
    expect(backup.pointTransactions.length).toBeGreaterThan(0)
    expect(backup.periodRecords.length).toBeGreaterThan(0)
    expect(backup.goalEvents.length).toBeGreaterThan(0)
    expect(backup.rewards.length).toBeGreaterThan(0)
    expect(backup.userBadges.length).toBeGreaterThan(0)
    expect(backup.notificationSettings).not.toBeNull()
    expect(backup.appSettings).not.toBeNull()
    expect(backup.activitySettings?.length ?? 0).toBeGreaterThan(0)
  })
})
