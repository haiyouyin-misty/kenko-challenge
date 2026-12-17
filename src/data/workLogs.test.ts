/**
 * 作業時間の保存・書き換え・削除のテスト。
 *
 * ── ここで守りたいこと ──────────────────────────
 * - 同じ日に何度保存しても **1 件のまま**
 * - 0 分は「記録なし」＝行を残さない
 * - 作業時間を触っても **ポイント・バッジ・ごほうびが動かない**
 * - 控えに入り、控えから戻る
 * - 古い控え（作業時間なし）でも壊れない
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { deleteDB } from 'idb'
import { closeDB, DB_NAME } from './db'
import { localRepository } from './localRepository'
import { CURRENT_BACKUP_VERSION } from './repository'
import { MAX_WORK_MINUTES } from '@/domain/workTime'
import type { DayRecordInput } from '@/domain/types'

const USER = 'work-user'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  await localRepository.saveProfile({
    id: USER,
    displayName: 'テストさん',
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
  })
})

afterEach(async () => {
  await closeDB()
})

function input(date: string, minutes: Record<string, number>): DayRecordInput {
  return {
    date,
    activityMinutes: minutes,
    walkingMinutes: minutes.walking ?? 0,
    trampolineMinutes: minutes.trampoline ?? 0,
    dumbbellMinutes: minutes.dumbbell ?? 0,
    ateSweets: false,
    condition: null,
    hasPain: false,
    painNote: '',
    memo: '',
    weight: null,
    isLightMode: false,
  } as DayRecordInput
}

describe('作業時間を残す', () => {
  it('保存して読み出せる', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)
    const log = await localRepository.getWorkLog(USER, '2026-09-09')
    expect(log?.minutes).toBe(420)
    expect(log?.date).toBe('2026-09-09')
  })

  it('入れていない日は null', async () => {
    expect(await localRepository.getWorkLog(USER, '2026-09-09')).toBeNull()
  })

  it('一覧は日付順に並ぶ', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-10', 60)
    await localRepository.saveWorkMinutes(USER, '2026-09-08', 120)
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 90)

    const logs = await localRepository.listWorkLogs(USER)
    expect(logs.map((l) => l.date)).toEqual(['2026-09-08', '2026-09-09', '2026-09-10'])
  })

  it('別の利用者のものは混ざらない', async () => {
    // 持ち主のいない記録は保存できない（2026-12-17）ので、もう一人も用意する
    await localRepository.saveProfile({
      id: 'other-user',
      displayName: 'もう一人',
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: '2026-09-01T00:00:00.000Z',
    })
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)
    await localRepository.saveWorkMinutes('other-user', '2026-09-09', 60)

    const mine = await localRepository.listWorkLogs(USER)
    expect(mine).toHaveLength(1)
    expect(mine[0]?.minutes).toBe(420)
  })
})

describe('同じ日に何度保存しても 1 件', () => {
  it('3 回保存しても 1 件のまま', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 450)
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 390)

    const logs = await localRepository.listWorkLogs(USER)
    expect(logs, '同じ日の記録が増えている').toHaveLength(1)
    expect(logs[0]?.minutes, '最後に入れた値が残っていない').toBe(390)
  })

  it('作った日（createdAt）は書き換えのたびに変わらない', async () => {
    const first = await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)
    const second = await localRepository.saveWorkMinutes(USER, '2026-09-09', 450)
    expect(second?.createdAt).toBe(first?.createdAt)
    expect(second?.id, 'id が作り直されている').toBe(first?.id)
  })

  it('10 回連続で書き換えても 1 件', async () => {
    for (let i = 1; i <= 10; i += 1) {
      await localRepository.saveWorkMinutes(USER, '2026-09-09', i * 30)
    }
    const logs = await localRepository.listWorkLogs(USER)
    expect(logs).toHaveLength(1)
    expect(logs[0]?.minutes).toBe(300)
  })
})

describe('0 分は記録なしと同じ', () => {
  it('0 分で保存すると行を作らない', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 0)
    expect(await localRepository.listWorkLogs(USER)).toEqual([])
  })

  it('入れたあと 0 分にすると消える', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 0)

    expect(await localRepository.getWorkLog(USER, '2026-09-09')).toBeNull()
    expect(await localRepository.listWorkLogs(USER)).toEqual([])
  })

  it('消したあと、もう一度入れられる', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 0)
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 60)

    expect((await localRepository.getWorkLog(USER, '2026-09-09'))?.minutes).toBe(60)
    expect(await localRepository.listWorkLogs(USER)).toHaveLength(1)
  })
})

describe('消す', () => {
  it('その日だけ消える', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)
    await localRepository.saveWorkMinutes(USER, '2026-09-10', 450)

    await localRepository.deleteWorkLog(USER, '2026-09-09')

    const logs = await localRepository.listWorkLogs(USER)
    expect(logs.map((l) => l.date)).toEqual(['2026-09-10'])
  })

  it('入っていない日を消しても落ちない', async () => {
    await expect(
      localRepository.deleteWorkLog(USER, '2026-09-09'),
    ).resolves.not.toThrow()
  })
})

describe('きわどい分数', () => {
  const CASES = [0, 1, 30, 59, 60, 90, 420, 450, 1439, 1440]
  for (const minutes of CASES) {
    it(`${minutes}分 を入れて、同じ値が返る`, async () => {
      await localRepository.saveWorkMinutes(USER, '2026-09-09', minutes)
      const log = await localRepository.getWorkLog(USER, '2026-09-09')
      if (minutes === 0) {
        expect(log, '0分 で行ができている').toBeNull()
      } else {
        expect(log?.minutes, `${minutes}分 が変わってしまった`).toBe(minutes)
      }
    })
  }

  it('24時間を超える値は 24時間で止める', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 99999)
    expect((await localRepository.getWorkLog(USER, '2026-09-09'))?.minutes).toBe(
      MAX_WORK_MINUTES,
    )
  })

  it('負の数は記録なしとして扱う', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-09', -60)
    expect(await localRepository.getWorkLog(USER, '2026-09-09')).toBeNull()
  })

  it('小数は分の整数に落とす', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 90.7)
    expect((await localRepository.getWorkLog(USER, '2026-09-09'))?.minutes).toBe(90)
  })
})

/* ==========================================================================
   【最重要】作業時間は健康の記録に触れない
   ========================================================================== */

describe('作業時間を入れても、既存のデータが動かない', () => {
  async function snapshot() {
    return {
      records: await localRepository.listDayRecords(USER),
      points: await localRepository.listPointTransactions(USER),
      badges: await localRepository.listUserBadges(USER),
      rewards: await localRepository.listRewards(USER),
      activities: await localRepository.listActivities(USER),
    }
  }

  it('ポイントが 1 も増えない', async () => {
    await localRepository.saveDayRecord(USER, input('2026-09-09', { walking: 30 }))
    const before = await localRepository.listPointTransactions(USER)
    const beforeTotal = before.reduce((s, r) => s + r.points, 0)

    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)

    const after = await localRepository.listPointTransactions(USER)
    expect(after.reduce((s, r) => s + r.points, 0), 'ポイントが動いた').toBe(beforeTotal)
    expect(after.map((r) => r.transactionKey).sort()).toEqual(
      before.map((r) => r.transactionKey).sort(),
    )
  })

  it('バッジが増えない・獲得日も変わらない', async () => {
    await localRepository.saveDayRecord(USER, input('2026-09-09', { walking: 30 }))
    const before = await localRepository.listUserBadges(USER)

    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)

    const after = await localRepository.listUserBadges(USER)
    expect(after.map((b) => `${b.badgeId}:${b.earnedDate}`).sort()).toEqual(
      before.map((b) => `${b.badgeId}:${b.earnedDate}`).sort(),
    )
  })

  it('運動の記録が書き換わらない（updatedAt も含めて）', async () => {
    await localRepository.saveDayRecord(USER, input('2026-09-09', { walking: 30 }))
    const before = await localRepository.listDayRecords(USER)

    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)

    const after = await localRepository.listDayRecords(USER)
    expect(after, '運動の記録が書き換わった').toEqual(before)
  })

  it('記録が無い日に作業時間を入れても、記録が作られない', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)
    expect(
      await localRepository.listDayRecords(USER),
      '作業時間だけで運動の記録ができてしまった',
    ).toEqual([])
  })

  it('保存・書き換え・削除のどれでも、守るべきデータが完全に一致する', async () => {
    await localRepository.saveDayRecord(USER, input('2026-09-09', { walking: 30 }))
    await localRepository.saveDayRecord(USER, input('2026-09-10', { trampoline: 30 }))
    const before = await snapshot()

    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 450)
    await localRepository.saveWorkMinutes(USER, '2026-09-10', 60)
    await localRepository.deleteWorkLog(USER, '2026-09-10')

    expect(await snapshot()).toEqual(before)
  })
})

/* ==========================================================================
   控え（バックアップ）
   ========================================================================== */

describe('控えに入る・控えから戻る', () => {
  it('書き出した控えに作業時間が入っている', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)
    await localRepository.saveWorkMinutes(USER, '2026-09-10', 450)

    const backup = await localRepository.exportAll(USER)
    expect(backup.version).toBe(CURRENT_BACKUP_VERSION)
    expect(backup.workLogs?.map((l) => `${l.date}=${l.minutes}`)).toEqual([
      '2026-09-09=420',
      '2026-09-10=450',
    ])
  })

  it('控えから戻すと作業時間も戻る', async () => {
    await localRepository.saveDayRecord(USER, input('2026-09-09', { walking: 30 }))
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)

    const backup = await localRepository.exportAll(USER)
    await closeDB()
    await deleteDB(DB_NAME)
    await localRepository.importAll(backup)

    expect((await localRepository.getWorkLog(USER, '2026-09-09'))?.minutes).toBe(420)
  })

  it('控えを 2 回読み込んでも作業時間が二重にならない', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 420)
    const backup = await localRepository.exportAll(USER)

    await localRepository.importAll(backup)
    await localRepository.importAll(backup)

    const logs = await localRepository.listWorkLogs(USER)
    expect(logs, '同じ日の作業時間が増えている').toHaveLength(1)
    expect(logs[0]?.minutes).toBe(420)
  })

  it('すでに作業時間がある端末へ読み込んでも止まらない', async () => {
    // 引っ越し先で先に入れてしまった状態
    await localRepository.saveWorkMinutes(USER, '2026-09-09', 60)

    const backup = {
      version: CURRENT_BACKUP_VERSION,
      exportedAt: '2026-09-08T00:00:00.000Z',
      profile: {
        id: USER,
        displayName: 'テストさん',
        createdAt: '2026-09-01T00:00:00.000Z',
        updatedAt: '2026-09-01T00:00:00.000Z',
      },
      dayRecords: [],
      pointTransactions: [],
      periodRecords: [],
      goalEvents: [],
      rewards: [],
      userBadges: [],
      notificationSettings: null,
      appSettings: null,
      // 同じ日・違う id
      workLogs: [
        {
          id: 'from-old-device',
          userId: USER,
          date: '2026-09-09',
          minutes: 420,
          createdAt: '2026-09-09T00:00:00.000Z',
          updatedAt: '2026-09-09T00:00:00.000Z',
        },
      ],
    }

    await expect(localRepository.importAll(backup as never)).resolves.not.toThrow()

    const logs = await localRepository.listWorkLogs(USER)
    expect(logs, '同じ日が 2 件になっている').toHaveLength(1)
    expect(logs[0]?.minutes, '控えの値で上書きされていない').toBe(420)
  })
})

describe('古い控え（作業時間が無い）', () => {
  const OLD_BACKUP = {
    version: 3,
    exportedAt: '2026-08-01T00:00:00.000Z',
    profile: {
      id: USER,
      displayName: 'テストさん',
      createdAt: '2026-06-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
    },
    dayRecords: [
      {
        id: 'old-1',
        userId: USER,
        date: '2026-08-03',
        walkingMinutes: 30,
        trampolineMinutes: 0,
        dumbbellMinutes: 0,
        ateSweets: false,
        condition: null,
        hasPain: false,
        painNote: '',
        memo: '',
        weight: 55.5,
        isLightMode: false,
        createdAt: '2026-08-03T00:00:00.000Z',
        updatedAt: '2026-08-03T00:00:00.000Z',
      },
    ],
    pointTransactions: [],
    periodRecords: [],
    goalEvents: [],
    rewards: [],
    userBadges: [],
    notificationSettings: null,
    appSettings: null,
  }

  it('そのまま読み込める', async () => {
    await expect(localRepository.importAll(OLD_BACKUP as never)).resolves.not.toThrow()
  })

  it('作業時間は空になる（勝手に作らない）', async () => {
    await localRepository.importAll(OLD_BACKUP as never)
    expect(await localRepository.listWorkLogs(USER)).toEqual([])
  })

  it('古い控えの記録は、これまでどおり戻る', async () => {
    await localRepository.importAll(OLD_BACKUP as never)
    const records = await localRepository.listDayRecords(USER)
    expect(records).toHaveLength(1)
    expect(records[0]?.walkingMinutes).toBe(30)
    expect(records[0]?.weight).toBe(55.5)
  })

  it('作業時間の欄を足すために記録を作り変えていない', async () => {
    await localRepository.importAll(OLD_BACKUP as never)
    const records = await localRepository.listDayRecords(USER)
    // 作業時間は記録の中に入れない設計。混ざっていないことを確かめる。
    expect(records[0]).not.toHaveProperty('workMinutes')
    expect(records[0]).not.toHaveProperty('minutes')
  })
})
