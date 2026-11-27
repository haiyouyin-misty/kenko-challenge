/**
 * 作業時間が「正しい日」に入ることのテスト。
 *
 * ── なぜここを見るか ────────────────────────────
 * 9月9日の夜 23時に入れた作業時間が 9月8日に付いたら、
 * カレンダーの見え方がまるごと 1 日ずれる。
 * 母には理由が分からず、直しようもない。
 *
 * 日本時間の 23:00 は UTC ではまだ **同じ日の 14:00**、
 * 日本時間の 00:30 は UTC では **前日の 15:30**。
 * ここを取り違えると、ちょうど 1 日ずれる。
 *
 * 月末・月初・2月・うるう年・31日・年またぎも同じ理由で確かめる。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteDB } from 'idb'
import { closeDB, DB_NAME } from './db'
import { localRepository } from './localRepository'
import { todayJst } from '@/domain/date'

const USER = 'date-user'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  await localRepository.saveProfile({
    id: USER,
    displayName: 'テストさん',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  })
})

afterEach(async () => {
  await closeDB()
})

describe('夜おそくでも日付がずれない', () => {
  /* UTC と日本時間で「日」が違う時刻を並べる。
     JST = UTC + 9 時間。 */
  const CASES: [string, string, string][] = [
    ['朝 9時（JST）', '2026-09-09T00:00:00.000Z', '2026-09-09'],
    ['昼 12時（JST）', '2026-09-09T03:00:00.000Z', '2026-09-09'],
    ['夜 23時（JST）', '2026-09-09T14:00:00.000Z', '2026-09-09'],
    ['夜 23時59分（JST）', '2026-09-09T14:59:59.000Z', '2026-09-09'],
    ['0時ちょうど（JST）', '2026-09-09T15:00:00.000Z', '2026-09-10'],
    ['0時30分（JST）', '2026-09-09T15:30:00.000Z', '2026-09-10'],
    ['朝 8時59分（JST）', '2026-09-10T00:00:00.000Z', '2026-09-10'],
  ]

  for (const [label, iso, expected] of CASES) {
    it(`${label} の「今日」は ${expected}`, () => {
      vi.setSystemTime(new Date(iso))
      expect(todayJst(), `${label} で日付がずれている`).toBe(expected)
    })
  }

  it('夜 23時に入れた作業時間は、その日に付く', async () => {
    vi.setSystemTime(new Date('2026-09-09T14:00:00.000Z')) // JST 23:00
    const today = todayJst()
    await localRepository.saveWorkMinutes(USER, today, 420)

    const logs = await localRepository.listWorkLogs(USER)
    expect(logs.map((l) => l.date)).toEqual(['2026-09-09'])
  })

  it('0時をまわると、次の日に付く', async () => {
    vi.setSystemTime(new Date('2026-09-09T15:30:00.000Z')) // JST 翌日 00:30
    const today = todayJst()
    await localRepository.saveWorkMinutes(USER, today, 420)

    const logs = await localRepository.listWorkLogs(USER)
    expect(logs.map((l) => l.date)).toEqual(['2026-09-10'])
  })

  it('日をまたいでも、前の日の分が動かない', async () => {
    vi.setSystemTime(new Date('2026-09-09T14:00:00.000Z')) // 9/09 23:00
    await localRepository.saveWorkMinutes(USER, todayJst(), 420)

    vi.setSystemTime(new Date('2026-09-09T15:30:00.000Z')) // 9/10 00:30
    await localRepository.saveWorkMinutes(USER, todayJst(), 60)

    const logs = await localRepository.listWorkLogs(USER)
    expect(logs.map((l) => `${l.date}=${l.minutes}`)).toEqual([
      '2026-09-09=420',
      '2026-09-10=60',
    ])
  })
})

describe('月のさかい目', () => {
  const DATES = [
    ['月初', '2026-09-01'],
    ['月末（30日の月）', '2026-09-30'],
    ['月末（31日の月）', '2026-10-31'],
    ['2月の月末（平年）', '2026-02-28'],
    ['うるう年の2月29日', '2028-02-29'],
    ['うるう年の3月1日', '2028-03-01'],
    ['年末', '2026-12-31'],
    ['年始', '2027-01-01'],
  ] as const

  for (const [label, date] of DATES) {
    it(`${label}（${date}）に入れて、同じ日から読める`, async () => {
      await localRepository.saveWorkMinutes(USER, date, 420)
      const log = await localRepository.getWorkLog(USER, date)
      expect(log?.date, `${label} でずれている`).toBe(date)
      expect(log?.minutes).toBe(420)
    })
  }

  it('月末と翌月初は、別の日として残る', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-09-30', 420)
    await localRepository.saveWorkMinutes(USER, '2026-10-01', 60)

    const logs = await localRepository.listWorkLogs(USER)
    expect(logs.map((l) => `${l.date}=${l.minutes}`)).toEqual([
      '2026-09-30=420',
      '2026-10-01=60',
    ])
  })

  it('年末と年始も、別の日として残る', async () => {
    await localRepository.saveWorkMinutes(USER, '2026-12-31', 420)
    await localRepository.saveWorkMinutes(USER, '2027-01-01', 60)

    const logs = await localRepository.listWorkLogs(USER)
    expect(logs.map((l) => l.date)).toEqual(['2026-12-31', '2027-01-01'])
  })

  it('うるう年の 2月29日 と 3月1日 が混ざらない', async () => {
    await localRepository.saveWorkMinutes(USER, '2028-02-29', 420)
    await localRepository.saveWorkMinutes(USER, '2028-03-01', 60)

    expect((await localRepository.getWorkLog(USER, '2028-02-29'))?.minutes).toBe(420)
    expect((await localRepository.getWorkLog(USER, '2028-03-01'))?.minutes).toBe(60)
  })
})

describe('期間で絞る', () => {
  beforeEach(async () => {
    for (const [date, minutes] of [
      ['2026-08-31', 60],
      ['2026-09-01', 120],
      ['2026-09-15', 180],
      ['2026-09-30', 240],
      ['2026-10-01', 300],
    ] as const) {
      await localRepository.saveWorkMinutes(USER, date, minutes)
    }
  })

  it('9月だけを取り出せる', async () => {
    const logs = await localRepository.listWorkLogs(USER, {
      from: '2026-09-01',
      to: '2026-09-30',
    })
    expect(logs.map((l) => l.date)).toEqual([
      '2026-09-01',
      '2026-09-15',
      '2026-09-30',
    ])
  })

  it('さかい目の日そのものも含まれる', async () => {
    const logs = await localRepository.listWorkLogs(USER, {
      from: '2026-09-01',
      to: '2026-09-01',
    })
    expect(logs.map((l) => l.date)).toEqual(['2026-09-01'])
  })
})
