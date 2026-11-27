import { deleteDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDB, DB_NAME, getDB } from './db'
import { LocalHealthRepository } from './localRepository'
import { CURRENT_BACKUP_VERSION } from './repository'
import { createId } from './ids'
import { createEmptyDayRecordInput } from '@/domain/types'
import type { DayRecordInput } from '@/domain/types'
import type { BusinessDate } from '@/domain/date'

/** 2026-08-03(月) 12:00 JST に固定して、実行日に依存しないようにする */
const FIXED_NOW = new Date('2026-08-03T03:00:00.000Z')

let repo: LocalHealthRepository

function input(date: BusinessDate, overrides: Partial<DayRecordInput> = {}): DayRecordInput {
  return { ...createEmptyDayRecordInput(date), ...overrides }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(FIXED_NOW)
  // 開いたままの接続があると deleteDB がブロックされるので必ず閉じてから消す
  await closeDB()
  await deleteDB(DB_NAME)
  repo = new LocalHealthRepository()
})

afterEach(async () => {
  await closeDB()
  vi.useRealTimers()
})

async function setupUser() {
  return repo.setupNewUser({
    displayName: 'テストさん',
    goal: { title: '健康診断', date: '2026-10-15', type: 'healthCheckup' },
    periodTrackingEnabled: false,
    createDefaultRewards: true,
  })
}

describe('setupNewUser', () => {
  it('本人のプロフィールだけを作る（家族グループは作らない）', async () => {
    const profile = await setupUser()

    expect(profile.displayName).toBe('テストさん')
    expect(profile).not.toHaveProperty('role')
    expect(profile).not.toHaveProperty('familyGroupId')
  })

  it('メイン目標日を登録する', async () => {
    const profile = await setupUser()
    const goals = await repo.listGoalEvents(profile.id)

    expect(goals).toHaveLength(1)
    expect(goals[0]).toMatchObject({ title: '健康診断', date: '2026-10-15', isPrimary: true })
  })

  it('初期のご褒美を本人のものとして作る', async () => {
    const profile = await setupUser()
    const rewards = await repo.listRewards(profile.id)

    expect(rewards.map((reward) => reward.requiredPoints)).toEqual([100, 300, 500, 1000])
    expect(rewards.every((reward) => reward.userId === profile.id)).toBe(true)
    expect(rewards.every((reward) => !reward.redeemed)).toBe(true)
  })

  it('生理記録は既定で OFF のまま始まる', async () => {
    const profile = await setupUser()
    const settings = await repo.getAppSettings(profile.id)
    expect(settings?.periodTrackingEnabled).toBe(false)
  })

  it('通知は既定で OFF のまま始まる', async () => {
    const profile = await setupUser()
    const notifications = await repo.getNotificationSettings(profile.id)
    expect(notifications?.enabled).toBe(false)
  })
})

describe('saveDayRecord とポイント', () => {
  it('ウォーキング30分で 10pt', async () => {
    const profile = await setupUser()
    const result = await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', { walkingMinutes: 30 }),
    )

    expect(result.todayPoints).toBe(10)
    expect(result.totalPoints).toBe(10)
    expect(result.earnedTransactions).toHaveLength(1)
    expect(result.earnedTransactions[0].transactionKey).toBe('2026-08-03:walking30')
  })

  it('29分では達成にならない', async () => {
    const profile = await setupUser()
    const result = await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', { walkingMinutes: 29 }),
    )
    expect(result.totalPoints).toBe(0)
  })

  it('両方達成で 25pt', async () => {
    const profile = await setupUser()
    const result = await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', { walkingMinutes: 30, trampolineMinutes: 30 }),
    )
    expect(result.todayPoints).toBe(25)
  })

  it('記録を読み書きできる', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', { walkingMinutes: 30, memo: 'よく歩けた' }),
    )

    const record = await repo.getDayRecord(profile.id, '2026-08-03')
    expect(record?.walkingMinutes).toBe(30)
    expect(record?.memo).toBe('よく歩けた')
  })

  it('同じ日を保存し直しても記録は1件のまま', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, input('2026-08-03', { walkingMinutes: 30 }))
    await repo.saveDayRecord(profile.id, input('2026-08-03', { walkingMinutes: 45 }))

    const records = await repo.listDayRecords(profile.id)
    expect(records).toHaveLength(1)
    expect(records[0].walkingMinutes).toBe(45)
  })

  it('期間を絞って取得できる', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, input('2026-08-01', { walkingMinutes: 30 }))
    await repo.saveDayRecord(profile.id, input('2026-08-02', { walkingMinutes: 30 }))
    await repo.saveDayRecord(profile.id, input('2026-08-03', { walkingMinutes: 30 }))

    const range = await repo.listDayRecords(profile.id, { from: '2026-08-02' })
    expect(range.map((r) => r.date)).toEqual(['2026-08-02', '2026-08-03'])
  })
})

describe('ポイントの二重取得防止（保存層）', () => {
  it('同じ内容を何度保存しても増えない', async () => {
    const profile = await setupUser()

    for (let i = 0; i < 5; i += 1) {
      await repo.saveDayRecord(profile.id, input('2026-08-03', { walkingMinutes: 30 }))
    }

    expect(await repo.getTotalPoints(profile.id)).toBe(10)
    expect(await repo.listPointTransactions(profile.id)).toHaveLength(1)
  })

  it('30分 → 0分 → 30分 と編集しても増えない', async () => {
    const profile = await setupUser()

    await repo.saveDayRecord(profile.id, input('2026-08-03', { walkingMinutes: 30 }))
    expect(await repo.getTotalPoints(profile.id)).toBe(10)

    await repo.saveDayRecord(profile.id, input('2026-08-03', { walkingMinutes: 0 }))
    expect(await repo.getTotalPoints(profile.id)).toBe(0)

    await repo.saveDayRecord(profile.id, input('2026-08-03', { walkingMinutes: 30 }))
    expect(await repo.getTotalPoints(profile.id)).toBe(10)

    for (let i = 0; i < 3; i += 1) {
      await repo.saveDayRecord(profile.id, input('2026-08-03', { walkingMinutes: 0 }))
      await repo.saveDayRecord(profile.id, input('2026-08-03', { walkingMinutes: 30 }))
    }
    expect(await repo.getTotalPoints(profile.id)).toBe(10)
    expect(await repo.listPointTransactions(profile.id)).toHaveLength(1)
  })

  it('両方達成を取り消すとボーナスも消える', async () => {
    const profile = await setupUser()

    await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', { walkingMinutes: 30, trampolineMinutes: 30 }),
    )
    expect(await repo.getTotalPoints(profile.id)).toBe(25)

    await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', { walkingMinutes: 30, trampolineMinutes: 0 }),
    )
    expect(await repo.getTotalPoints(profile.id)).toBe(10)
  })

  it('記録を削除するとポイントも消える', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, input('2026-08-03', { walkingMinutes: 30 }))

    await repo.deleteDayRecord(profile.id, '2026-08-03')

    expect(await repo.getDayRecord(profile.id, '2026-08-03')).toBeNull()
    expect(await repo.getTotalPoints(profile.id)).toBe(0)
  })

  it('データベースの一意制約が同じ transactionKey を拒否する', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, input('2026-08-03', { walkingMinutes: 30 }))

    const db = await getDB()
    await expect(
      db.add('pointTransactions', {
        id: createId(),
        userId: profile.id,
        targetDate: '2026-08-03',
        transactionKey: '2026-08-03:walking30',
        reason: 'walking',
        points: 10,
        createdAt: new Date().toISOString(),
      }),
    ).rejects.toThrow()

    expect(await repo.getTotalPoints(profile.id)).toBe(10)
  })

  it('refreshPoints を繰り返してもポイントは変わらない', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, input('2026-08-03', { walkingMinutes: 30 }))

    await repo.refreshPoints(profile.id)
    await repo.refreshPoints(profile.id)

    expect(await repo.getTotalPoints(profile.id)).toBe(10)
  })
})

describe('バッジ', () => {
  it('はじめての記録で「はじめの一歩」が付く', async () => {
    const profile = await setupUser()
    const result = await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', { walkingMinutes: 10 }),
    )

    expect(result.newBadges).toContain('firstStep')

    const badges = await repo.listUserBadges(profile.id)
    expect(badges.map((b) => b.badgeId)).toContain('firstStep')
  })

  it('同じバッジが二重に付かない', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, input('2026-08-03', { walkingMinutes: 30 }))
    const second = await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', { walkingMinutes: 45 }),
    )

    expect(second.newBadges).not.toContain('firstStep')
    const badges = await repo.listUserBadges(profile.id)
    expect(badges.filter((b) => b.badgeId === 'firstStep')).toHaveLength(1)
  })
})

describe('目標日', () => {
  it('メイン目標は 1 件だけになる', async () => {
    const profile = await setupUser()

    await repo.saveGoalEvent({
      id: createId(),
      userId: profile.id,
      title: '旅行',
      date: '2026-12-01',
      type: 'trip',
      memo: '',
      isPrimary: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })

    const goals = await repo.listGoalEvents(profile.id)
    expect(goals.filter((g) => g.isPrimary)).toHaveLength(1)
    expect(goals.find((g) => g.isPrimary)?.title).toBe('旅行')
  })
})

describe('バックアップ', () => {
  it('書き出して読み込むと元に戻る', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', { walkingMinutes: 30, trampolineMinutes: 30, memo: 'メモ' }),
    )

    const backup = await repo.exportAll(profile.id)
    expect(backup.dayRecords).toHaveLength(1)
    expect(backup.profile?.id).toBe(profile.id)

    await repo.clearAll()
    expect(await repo.getAnyProfile()).toBeNull()

    await repo.importAll(backup)

    const restored = await repo.getDayRecord(profile.id, '2026-08-03')
    expect(restored?.memo).toBe('メモ')
    expect(await repo.getTotalPoints(profile.id)).toBe(25)
  })

  it('読み込みでポイントが二重にならない', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, input('2026-08-03', { walkingMinutes: 30 }))

    const backup = await repo.exportAll(profile.id)
    await repo.importAll(backup)
    await repo.importAll(backup)

    expect(await repo.getTotalPoints(profile.id)).toBe(10)
    expect(await repo.listPointTransactions(profile.id)).toHaveLength(1)
  })

  it('全削除ができる', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, input('2026-08-03', { walkingMinutes: 30 }))

    await repo.clearAll()

    expect(await repo.getAnyProfile()).toBeNull()
    expect(await repo.listDayRecords(profile.id)).toEqual([])
    expect(await repo.getTotalPoints(profile.id)).toBe(0)
  })
})

describe('ダンベルトレーニング', () => {
  it('30分で 10pt が付く', async () => {
    const profile = await setupUser()
    const result = await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', { dumbbellMinutes: 30 }),
    )

    expect(result.todayPoints).toBe(10)
    expect(result.earnedTransactions[0].transactionKey).toBe('2026-08-03:dumbbell30')
  })

  it('29分では達成にならない', async () => {
    const profile = await setupUser()
    const result = await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', { dumbbellMinutes: 29 }),
    )
    expect(result.totalPoints).toBe(0)
  })

  it('3種類すべて達成すると 35pt（両方達成ボーナスは従来どおり2種類が条件）', async () => {
    const profile = await setupUser()
    const result = await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', {
        walkingMinutes: 30,
        trampolineMinutes: 30,
        dumbbellMinutes: 30,
      }),
    )
    // 10 + 10 + 10 + 両方達成ボーナス 5 = 35
    expect(result.todayPoints).toBe(35)
  })

  it('ダンベルだけの日に「両方達成」ボーナスは付かない', async () => {
    const profile = await setupUser()
    const result = await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', { dumbbellMinutes: 30 }),
    )
    expect(result.totalPoints).toBe(10)
    const rows = await repo.listPointTransactions(profile.id)
    expect(rows.map((row) => row.reason)).not.toContain('bothBonus')
  })

  it('30分 → 0分 → 30分 と編集してもポイントが増えない', async () => {
    const profile = await setupUser()

    await repo.saveDayRecord(profile.id, input('2026-08-03', { dumbbellMinutes: 30 }))
    expect(await repo.getTotalPoints(profile.id)).toBe(10)

    await repo.saveDayRecord(profile.id, input('2026-08-03', { dumbbellMinutes: 0 }))
    expect(await repo.getTotalPoints(profile.id)).toBe(0)

    for (let i = 0; i < 4; i += 1) {
      await repo.saveDayRecord(profile.id, input('2026-08-03', { dumbbellMinutes: 30 }))
      await repo.saveDayRecord(profile.id, input('2026-08-03', { dumbbellMinutes: 0 }))
    }
    await repo.saveDayRecord(profile.id, input('2026-08-03', { dumbbellMinutes: 30 }))

    expect(await repo.getTotalPoints(profile.id)).toBe(10)
    expect(await repo.listPointTransactions(profile.id)).toHaveLength(1)
  })

  it('データベースの一意制約がダンベルの二重付与を拒否する', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(profile.id, input('2026-08-03', { dumbbellMinutes: 30 }))

    const db = await getDB()
    await expect(
      db.add('pointTransactions', {
        id: createId(),
        userId: profile.id,
        targetDate: '2026-08-03',
        transactionKey: '2026-08-03:dumbbell30',
        reason: 'dumbbell',
        points: 10,
        createdAt: new Date().toISOString(),
      }),
    ).rejects.toThrow()

    expect(await repo.getTotalPoints(profile.id)).toBe(10)
  })
})

describe('別のアドレスへ移すときの復元（正式版への移行）', () => {
  /**
   * 正式な HTTPS のアドレスへ移る場面を再現する。
   *
   * 新しいアドレスでは記録がゼロなので、設定画面へ辿り着くために
   * まず「はじめる」を済ませる必要がある。
   * そのあと控えを読み込むと、利用者が 2 件になる。
   */
  it('はじめてから控えを読み込んでも、記録のある方が選ばれる', async () => {
    // ── 旧アドレスでの記録を作り、控えを書き出す ──
    const oldProfile = await setupUser()
    await repo.saveDayRecord(
      oldProfile.id,
      input('2026-08-03', { walkingMinutes: 30, dumbbellMinutes: 30, memo: '控えの記録' }),
    )
    const backup = await repo.exportAll(oldProfile.id)

    // ── 新しいアドレス（空の状態）を再現する ──
    await repo.clearAll()
    const freshProfile = await repo.setupNewUser({
      displayName: 'あたらしい端末',
      periodTrackingEnabled: false,
      createDefaultRewards: false,
    })
    expect(freshProfile.id).not.toBe(oldProfile.id)

    // ── 控えを読み込む ──
    await repo.importAll(backup)

    // 利用者は 2 件あるが、記録を持っている方が選ばれること
    const active = await repo.getAnyProfile()
    expect(active?.id).toBe(oldProfile.id)
    expect(active?.displayName).toBe('テストさん')

    // 記録・ポイントがそのまま戻っていること
    const restored = await repo.getDayRecord(oldProfile.id, '2026-08-03')
    expect(restored?.memo).toBe('控えの記録')
    expect(restored?.dumbbellMinutes).toBe(30)
    expect(await repo.getTotalPoints(oldProfile.id)).toBe(20)
  })

  it('新しく作った利用者のデータも消さない', async () => {
    const oldProfile = await setupUser()
    await repo.saveDayRecord(oldProfile.id, input('2026-08-03', { walkingMinutes: 30 }))
    const backup = await repo.exportAll(oldProfile.id)

    await repo.clearAll()
    const freshProfile = await repo.setupNewUser({
      displayName: 'あたらしい端末',
      periodTrackingEnabled: false,
      createDefaultRewards: false,
    })
    await repo.importAll(backup)

    // 取り違えても戻せるよう、新しい方のプロフィールも残っている
    expect(await repo.getProfile(freshProfile.id)).not.toBeNull()
  })

  it('控えにすべての記録が含まれている', async () => {
    const profile = await setupUser()
    await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', {
        walkingMinutes: 30,
        trampolineMinutes: 30,
        dumbbellMinutes: 30,
        ateSweets: true,
        condition: 'good',
        hasPain: true,
        painNote: 'ひざ',
        memo: 'メモ',
        weight: 65.5,
        isLightMode: true,
      }),
    )
    await repo.savePeriodRecord({
      id: createId(),
      userId: profile.id,
      startDate: '2026-08-01',
      endDate: null,
      cycleLengthDays: null,
      symptoms: ['headache'],
      memo: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })

    const backup = await repo.exportAll(profile.id)

    // 仕様で挙げられている項目がすべて控えに入っていること
    // v4 = 作業時間（workLogs）まで含む版
    expect(backup.version).toBe(CURRENT_BACKUP_VERSION)
    expect(backup.profile?.id).toBe(profile.id)
    expect(backup.dayRecords).toHaveLength(1)
    expect(backup.dayRecords[0].dumbbellMinutes).toBe(30)
    expect(backup.dayRecords[0].weight).toBe(65.5)
    expect(backup.dayRecords[0].condition).toBe('good')
    expect(backup.dayRecords[0].painNote).toBe('ひざ')
    expect(backup.pointTransactions.length).toBeGreaterThan(0)
    expect(backup.rewards.length).toBeGreaterThan(0)
    expect(backup.goalEvents).toHaveLength(1)
    expect(backup.periodRecords).toHaveLength(1)
    expect(backup.userBadges.length).toBeGreaterThan(0)
    expect(backup.appSettings).not.toBeNull()
    expect(backup.notificationSettings).not.toBeNull()
    // 運動の設定も控えに入る（無いと、戻したとき目標時間が失われる）
    expect(backup.activitySettings).toBeDefined()
    expect(backup.activitySettings?.length).toBeGreaterThan(0)
  })

  it('書き出して読み込むと、ご褒美と目標日も戻る', async () => {
    const profile = await setupUser()
    await repo.saveReward({
      id: 'reward-restore',
      userId: profile.id,
      title: '好きなケーキ',
      requiredPoints: 150,
      description: 'ごほうび',
      redeemed: false,
      redeemedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })

    const backup = await repo.exportAll(profile.id)
    await repo.clearAll()
    await repo.importAll(backup)

    const rewards = await repo.listRewards(profile.id)
    expect(rewards.find((reward) => reward.id === 'reward-restore')?.title).toBe(
      '好きなケーキ',
    )
    const goals = await repo.listGoalEvents(profile.id)
    expect(goals[0]?.title).toBe('健康診断')
  })
})

describe('古いデータとの互換性', () => {
  /** v1 時代の記録（dumbbellMinutes を持たない）を直接書き込む */
  async function putLegacyRecord(userId: string, date: BusinessDate) {
    const db = await getDB()
    const legacy = {
      id: `legacy-${date}`,
      userId,
      date,
      walkingMinutes: 30,
      trampolineMinutes: 0,
      ateSweets: false,
      condition: null,
      hasPain: false,
      painNote: '',
      memo: '古い記録',
      weight: null,
      isLightMode: false,
      createdAt: `${date}T00:00:00.000Z`,
      updatedAt: `${date}T00:00:00.000Z`,
      // v1 の名残。読み込みで落ちないことを確かめる。
      familyGroupId: 'old-family-1',
    }
    await db.put('dayRecords', legacy as unknown as Parameters<typeof db.put>[1] as never)
  }

  it('dumbbellMinutes の無い記録を 0分として読み込める', async () => {
    const profile = await setupUser()
    await putLegacyRecord(profile.id, '2026-08-03')

    const record = await repo.getDayRecord(profile.id, '2026-08-03')
    expect(record?.dumbbellMinutes).toBe(0)
    expect(record?.memo).toBe('古い記録')
  })

  it('古い記録が混ざっていてもポイント計算が壊れない', async () => {
    const profile = await setupUser()
    await putLegacyRecord(profile.id, '2026-08-03')

    const { totalPoints } = await repo.refreshPoints(profile.id)
    // ウォーキング30分ぶんのみ（週はまだ終わっていないので週間ボーナスは付かない）
    expect(totalPoints).toBe(10)
  })

  it('古い記録の日にダンベルを足すとポイントが増える', async () => {
    const profile = await setupUser()
    await putLegacyRecord(profile.id, '2026-08-03')

    const existing = await repo.getDayRecord(profile.id, '2026-08-03')
    await repo.saveDayRecord(
      profile.id,
      input('2026-08-03', {
        walkingMinutes: existing?.walkingMinutes ?? 0,
        dumbbellMinutes: 30,
        memo: existing?.memo ?? '',
      }),
    )

    expect(await repo.getTotalPoints(profile.id)).toBe(20)
    // 記録は増えず、同じ日の 1 件が更新される
    expect(await repo.listDayRecords(profile.id)).toHaveLength(1)
  })

  it('家族共有を含む古いバックアップを取り込める', async () => {
    const profile = await setupUser()

    const legacyBackup = {
      version: 1,
      exportedAt: '2026-08-04T00:00:00.000Z',
      profile: {
        id: profile.id,
        displayName: 'テストさん',
        // v1 の名残
        role: 'mother',
        familyGroupId: 'old-family-1',
        createdAt: '2026-08-01T00:00:00.000Z',
        updatedAt: '2026-08-01T00:00:00.000Z',
      },
      dayRecords: [
        {
          id: 'legacy-record-1',
          userId: profile.id,
          date: '2026-08-03',
          walkingMinutes: 30,
          trampolineMinutes: 30,
          ateSweets: false,
          condition: null,
          hasPain: false,
          painNote: '',
          memo: '',
          weight: null,
          isLightMode: false,
          createdAt: '2026-08-03T00:00:00.000Z',
          updatedAt: '2026-08-03T00:00:00.000Z',
        },
      ],
      pointTransactions: [],
      periodRecords: [],
      goalEvents: [],
      rewards: [
        {
          id: 'legacy-reward-1',
          familyGroupId: 'old-family-1',
          title: '一緒にランチ',
          requiredPoints: 300,
          description: '',
          createdBy: profile.id,
          createdByRole: 'supporter',
          acceptedByMother: true,
          redeemed: false,
          redeemedAt: null,
          createdAt: '2026-08-01T00:00:00.000Z',
          updatedAt: '2026-08-01T00:00:00.000Z',
        },
      ],
      // v1 にしか存在しない項目。無視されること。
      supportMessages: [{ id: 'msg-1', message: '応援しています' }],
      sharingSettings: { id: 's-1', userId: profile.id, shareWeight: true },
      familyGroup: { id: 'old-family-1', inviteCode: 'ABCDEFGH' },
      userBadges: [
        {
          id: 'legacy-badge-1',
          userId: profile.id,
          badgeId: 'familyChallenge',
          earnedAt: '2026-08-01T00:00:00.000Z',
          earnedDate: '2026-08-01',
        },
      ],
      notificationSettings: null,
      appSettings: null,
    }

    await repo.importAll(legacyBackup as unknown as Awaited<ReturnType<typeof repo.exportAll>>)

    // 記録は残り、ダンベルは 0 分として読める
    const restored = await repo.getDayRecord(profile.id, '2026-08-03')
    expect(restored?.dumbbellMinutes).toBe(0)
    expect(await repo.getTotalPoints(profile.id)).toBe(25)

    // ご褒美は本人のものとして取り込まれる
    const rewards = await repo.listRewards(profile.id)
    const imported = rewards.find((reward) => reward.id === 'legacy-reward-1')
    expect(imported?.userId).toBe(profile.id)
    expect(imported).not.toHaveProperty('acceptedByMother')

    // 廃止したバッジは取り込まない
    const badges = await repo.listUserBadges(profile.id)
    expect(badges.map((badge) => badge.badgeId)).not.toContain('familyChallenge')

    // プロフィールに家族共有の名残が残らない
    const reloaded = await repo.getProfile(profile.id)
    expect(reloaded).not.toHaveProperty('familyGroupId')
    expect(reloaded).not.toHaveProperty('role')
  })
})
