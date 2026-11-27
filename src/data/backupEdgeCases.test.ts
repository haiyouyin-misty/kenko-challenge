/**
 * 控え（バックアップ）の取り込み — きわどい中身の調査。
 *
 * ── なぜここを見るか ────────────────────────────
 * 控えの取り込みは **記録を移す唯一の道**（Android → Windows の引っ越し）。
 * ここで失敗すると、母は記録を移せない。
 *
 * `validateBackup` は形（配列か・日付か・持ち主がいるか）は見ているが、
 * **中身の重なり** は見ていない。
 * バッジには `(userId, badgeId)` の一意制約があるので、
 * 同じバッジが 2 つ入った控えを取り込むと何が起きるかを確かめる。
 *
 * 控えは人が触れるファイルなので、
 * 編集・結合・古い版からの持ち越しで重なりが生まれうる。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { deleteDB } from 'idb'
import { closeDB, DB_NAME } from './db'
import { localRepository } from './localRepository'
import { CURRENT_BACKUP_VERSION, validateBackup } from './repository'
import type { BackupData } from './repository'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
})

afterEach(async () => {
  await closeDB()
})

const USER = 'test-user-1'

function makeBackup(overrides: Record<string, unknown> = {}): BackupData {
  return {
    version: CURRENT_BACKUP_VERSION,
    exportedAt: '2026-08-06T00:00:00.000Z',
    profile: {
      id: USER,
      displayName: 'テストさん',
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
    },
    dayRecords: [
      {
        id: 'record-1',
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
        weight: null,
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
    ...overrides,
  } as BackupData
}

/** この端末で 1 日ぶん記録する（引っ越し前に触ってしまった状態を作る） */
async function recordHere(date: string, walkingMinutes: number) {
  await localRepository.saveProfile({
    id: USER,
    displayName: 'テストさん',
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
  })
  await localRepository.saveDayRecord(USER, {
    date,
    activityMinutes: { walking: walkingMinutes },
    walkingMinutes,
    trampolineMinutes: 0,
    dumbbellMinutes: 0,
    ateSweets: false,
    condition: null,
    hasPain: false,
    painNote: '',
    memo: '',
    weight: null,
    isLightMode: false,
  })
}

function badge(id: string, badgeId: string, earnedDate = '2026-08-03') {
  return {
    id,
    userId: USER,
    badgeId,
    earnedAt: `${earnedDate}T09:00:00.000Z`,
    earnedDate,
  }
}

describe('同じバッジが 2 つ入った控え', () => {
  it('取り込みで例外にならない', async () => {
    // id は違うが、持ち主とバッジの組み合わせが同じ
    const data = makeBackup({
      userBadges: [badge('badge-a', 'firstStep'), badge('badge-b', 'firstStep')],
    })

    // まず形の検査は通ってしまう（重なりは見ていない）
    expect(validateBackup(data).ok).toBe(true)

    await expect(localRepository.importAll(data)).resolves.not.toThrow()
  })

  it('記録も道連れにならない（全部が巻き戻らない）', async () => {
    const data = makeBackup({
      userBadges: [badge('badge-a', 'firstStep'), badge('badge-b', 'firstStep')],
    })

    await localRepository.importAll(data).catch(() => undefined)

    // バッジで失敗しても、運動の記録は取り込まれていること
    const records = await localRepository.listDayRecords(USER)
    expect(records, '記録が取り込まれていない').toHaveLength(1)
    expect(records[0]?.walkingMinutes).toBe(30)
  })

  it('バッジは 1 つに落ち着く（二重に持たない）', async () => {
    const data = makeBackup({
      userBadges: [badge('badge-a', 'firstStep'), badge('badge-b', 'firstStep')],
    })

    await localRepository.importAll(data).catch(() => undefined)

    const badges = await localRepository.listUserBadges(USER)
    const firstSteps = badges.filter((row) => row.badgeId === 'firstStep')
    expect(firstSteps, '同じバッジを 2 つ持っている').toHaveLength(1)
  })
})

describe('すでにバッジを持っている端末へ控えを読み込む', () => {
  /* いちばん起こりそうな失敗のしかた。
     手順書は「記録を入力する前に控えを読み込む」と書いてあるが、
     先に少し触って記録してしまうことは十分ありうる。
     そのとき同じバッジを別の id で持っている状態になる。 */

  it('先に記録してからでも、控えを読み込める', async () => {
    // 1) この端末で先に記録してしまう（バッジが付く）
    await recordHere('2026-08-19', 30)

    const earnedHere = await localRepository.listUserBadges(USER)
    expect(earnedHere.length, '前提: この端末でバッジが付いていること').toBeGreaterThan(0)

    // 2) 引っ越し元の控えにも同じバッジが入っている（id は当然ちがう）
    const data = makeBackup({
      userBadges: earnedHere.map((row, index) =>
        badge(`from-old-device-${index}`, row.badgeId, '2026-08-03'),
      ),
    })

    await expect(localRepository.importAll(data)).resolves.not.toThrow()
  })

  it('読み込みのあとも、同じバッジを 2 つ持たない', async () => {
    await recordHere('2026-08-19', 30)
    const earnedHere = await localRepository.listUserBadges(USER)

    const data = makeBackup({
      userBadges: earnedHere.map((row, index) =>
        badge(`from-old-device-${index}`, row.badgeId, '2026-08-03'),
      ),
    })
    await localRepository.importAll(data).catch(() => undefined)

    const after = await localRepository.listUserBadges(USER)
    const ids = after.map((row) => row.badgeId)
    expect(new Set(ids).size, '同じバッジを二重に持っている').toBe(ids.length)
  })
})

describe('同じ日の記録が重なる控え', () => {
  /* `dayRecords` にも `(userId, date)` の一意制約がある。
     バッジと同じ形の失敗が、こちらでも起こりうる。
     記録は中核のデータなので、こちらのほうが痛い。 */

  it('控えの中で同じ日が 2 回出てきても読み込める', async () => {
    const data = makeBackup({
      dayRecords: [
        {
          id: 'record-a',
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
          weight: null,
          isLightMode: false,
          createdAt: '2026-08-03T00:00:00.000Z',
          updatedAt: '2026-08-03T00:00:00.000Z',
        },
        {
          id: 'record-b',
          userId: USER,
          date: '2026-08-03',
          walkingMinutes: 0,
          trampolineMinutes: 30,
          dumbbellMinutes: 0,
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
    })

    await expect(localRepository.importAll(data)).resolves.not.toThrow()

    const records = await localRepository.listDayRecords(USER)
    const dates = records.map((r) => r.date)
    expect(new Set(dates).size, '同じ日の記録が 2 つある').toBe(dates.length)
  })

  it('先に今日を記録してからでも、同じ日を含む控えを読み込める', async () => {
    await recordHere('2026-08-03', 10)

    // 引っ越し元の控えにも 8/03 が入っている（id は当然ちがう）
    await expect(localRepository.importAll(makeBackup())).resolves.not.toThrow()

    const records = await localRepository.listDayRecords(USER)
    const dates = records.map((r) => r.date)
    expect(new Set(dates).size, '同じ日の記録が 2 つある').toBe(dates.length)
    // 控えの中身が反映されている
    expect(records.find((r) => r.date === '2026-08-03')?.walkingMinutes).toBe(30)
  })
})

describe('id が欠けている控え', () => {
  /* 検証は日付と持ち主は見ているが、**id は見ていない**。
     IndexedDB は id を鍵にしているので、無いと書き込みで失敗する。
     控えは人が触れるファイルなので、編集で欠けることはありうる。
     ここで止まると引っ越しごと止まる。 */

  it('記録の id が欠けた控えは、読み込む前に断る', async () => {
    const data = makeBackup({
      dayRecords: [
        {
          // id が無い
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
          weight: null,
          isLightMode: false,
          createdAt: '2026-08-03T00:00:00.000Z',
          updatedAt: '2026-08-03T00:00:00.000Z',
        },
      ],
    })

    const result = validateBackup(data)
    expect(result.ok, 'id の欠けた記録を受け入れてしまう').toBe(false)
    // 技術的な言葉を出さない
    if (!result.ok) {
      expect(result.message).toBe('この控えは一部がこわれているようです')
    }
  })

  it('ごほうびの id が欠けた控えも、読み込む前に断る', async () => {
    const data = makeBackup({
      rewards: [
        {
          // id が無い
          userId: USER,
          title: 'テストのごほうび',
          requiredPoints: 100,
          description: '',
          redeemed: false,
          redeemedAt: null,
          createdAt: '2026-08-01T00:00:00.000Z',
          updatedAt: '2026-08-01T00:00:00.000Z',
        },
      ],
    })

    const result = validateBackup(data)
    expect(result.ok, 'id の欠けたご褒美を受け入れてしまう').toBe(false)
    if (!result.ok) {
      expect(result.message).toBe('この控えは一部がこわれているようです')
    }
  })

  it('バッジの id が欠けた控えも、読み込む前に断る', async () => {
    const data = makeBackup({
      userBadges: [
        {
          // id が無い
          userId: USER,
          badgeId: 'firstStep',
          earnedAt: '2026-08-03T09:00:00.000Z',
          earnedDate: '2026-08-03',
        },
      ],
    })

    expect(validateBackup(data).ok, 'id の欠けたバッジを受け入れてしまう').toBe(false)
  })

  it('断ったときは、何も書き込まれていない（半端な状態にしない）', async () => {
    const data = makeBackup({
      rewards: [
        {
          userId: USER,
          title: 'こわれたごほうび',
          requiredPoints: 100,
          description: '',
          redeemed: false,
          redeemedAt: null,
          createdAt: '2026-08-01T00:00:00.000Z',
          updatedAt: '2026-08-01T00:00:00.000Z',
        },
      ],
    })

    // 画面はこの検査を通してから取り込む
    const result = validateBackup(data)
    expect(result.ok).toBe(false)

    // 断られたので、取り込みは走らない＝何も書き込まれていない
    const records = await localRepository.listDayRecords(USER)
    expect(records, '断ったのに書き込まれている').toHaveLength(0)
  })
})

describe('持ち主の書かれていない控え', () => {
  it('取り込みで例外にならない', async () => {
    const data = makeBackup({ profile: null })
    await expect(localRepository.importAll(data)).resolves.not.toThrow()
  })
})

describe('ふつうの控え（比較用）', () => {
  it('記録・バッジ・運動の設定がそろって戻る', async () => {
    const data = makeBackup({
      userBadges: [badge('badge-a', 'firstStep'), badge('badge-b', 'threeDays')],
    })

    await localRepository.importAll(data)

    const records = await localRepository.listDayRecords(USER)
    const badges = await localRepository.listUserBadges(USER)
    expect(records).toHaveLength(1)

    // 控えに入っていたバッジは必ず戻る
    const ids = badges.map((b) => b.badgeId)
    expect(ids).toContain('firstStep')
    expect(ids).toContain('threeDays')

    // 取り込んだ記録から導かれるバッジが増えるのは正しい挙動。
    // ただし **同じバッジを二重に持つことは無い**。
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('同じ控えを 2 回続けて読み込んでも壊れない', async () => {
    const data = makeBackup({
      userBadges: [badge('badge-a', 'firstStep'), badge('badge-b', 'threeDays')],
    })

    await localRepository.importAll(data)
    const first = await localRepository.listUserBadges(USER)

    await expect(localRepository.importAll(data)).resolves.not.toThrow()
    const second = await localRepository.listUserBadges(USER)

    expect(second.map((b) => b.badgeId).sort()).toEqual(
      first.map((b) => b.badgeId).sort(),
    )
    const ids = second.map((b) => b.badgeId)
    expect(new Set(ids).size, '二重に増えている').toBe(ids.length)
  })

  it('獲得日は早いほう（引っ越し元）が残る', async () => {
    await recordHere('2026-08-19', 30)
    const here = await localRepository.listUserBadges(USER)
    const target = here[0]!

    // 引っ越し元では、もっと前に取っていた
    await localRepository.importAll(
      makeBackup({ userBadges: [badge('old-device', target.badgeId, '2026-07-01')] }),
    )

    const after = await localRepository.listUserBadges(USER)
    const updated = after.find((b) => b.badgeId === target.badgeId)!
    expect(updated.earnedDate, '新しい端末で付いた日に上書きされている').toBe('2026-07-01')
  })
})

/* ==========================================================================
   登山チャレンジがこわれた控え

   DB の中に壊れた登山データがある場合は `corruptedData.test.tsx` で見ている。
   ここで見るのは **控えファイル経由** で入ってくる場合。
   取り込みは「始めた日が日付として正しいときだけ」入れる作りになっている。
   その番人が本当に効いているかを確かめる。
   ========================================================================== */

describe('登山チャレンジがこわれた控え', () => {
  const broken: [string, unknown][] = [
    ['始めた日の形がおかしい', { userId: USER, startedDate: '2026/08/10' }],
    ['始めた日が空', { userId: USER, startedDate: '' }],
    ['始めた日が null', { userId: USER, startedDate: null }],
    ['始めた日が数値', { userId: USER, startedDate: 20260810 }],
    ['あり得ない日（2月30日）', { userId: USER, startedDate: '2026-02-30' }],
    ['13 月', { userId: USER, startedDate: '2026-13-01' }],
    ['始めた日が無い', { userId: USER }],
    ['登山の項目が文字列', 'こわれています'],
    ['登山の項目が数値', 12345],
    ['登山の項目が配列', [{ startedDate: '2026-08-10' }]],
    ['登山の項目が空の入れ物', {}],
  ]

  for (const [label, climbChallenge] of broken) {
    it(`${label} — 取り込みで止まらない`, async () => {
      const data = makeBackup({ climbChallenge })
      await expect(localRepository.importAll(data)).resolves.not.toThrow()
    })

    it(`${label} — でたらめな日から登らせない（未開始のまま）`, async () => {
      const data = makeBackup({ climbChallenge })
      await localRepository.importAll(data)
      expect(
        await localRepository.getClimbChallenge(USER),
        'こわれた始めた日を取り込んでしまった',
      ).toBeNull()
    })

    it(`${label} — 記録は道連れにならない`, async () => {
      const data = makeBackup({ climbChallenge })
      await localRepository.importAll(data)
      expect(
        await localRepository.listDayRecords(USER),
        '登山が原因で記録まで入らなくなった',
      ).toHaveLength(1)
    })
  }

  it('登山がこわれていても、控え全体を断らない（記録まで失わせない）', () => {
    /* 実際の画面では、取り込みの前に `validateBackup` が通る。
       ここで断ってしまうと、**登山の 1 行のせいで記録が全部戻せなくなる**。
       登山は「入れられれば入れる」扱いにしてある。 */
    for (const [label, climbChallenge] of broken) {
      const result = validateBackup(makeBackup({ climbChallenge }))
      expect(result.ok, `${label} で控え全体が断られた`).toBe(true)
    }
  })

  it('正しい始めた日は、ちゃんと入る（検査が空振りしていない）', async () => {
    const data = makeBackup({
      climbChallenge: {
        userId: USER,
        startedDate: '2026-08-10',
        startedAt: '2026-08-10T00:00:00.000Z',
        updatedAt: '2026-08-10T00:00:00.000Z',
      },
    })
    await localRepository.importAll(data)
    const climb = await localRepository.getClimbChallenge(USER)
    expect(climb?.startedDate, '正しい控えまで弾いている').toBe('2026-08-10')
  })

  it('すでに始めている端末へ、こわれた控えを読み込んでも消さない', async () => {
    /* 壊れた値で上書きするより、いま入っているものを残すほうが安全。 */
    await localRepository.importAll(
      makeBackup({
        climbChallenge: {
          userId: USER,
          startedDate: '2026-08-10',
          startedAt: '2026-08-10T00:00:00.000Z',
          updatedAt: '2026-08-10T00:00:00.000Z',
        },
      }),
    )

    await localRepository.importAll(makeBackup({ climbChallenge: { userId: USER, startedDate: 'こわれ' } }))

    expect(
      (await localRepository.getClimbChallenge(USER))?.startedDate,
      'こわれた控えで、始めた日が消えた',
    ).toBe('2026-08-10')
  })

  it('登山の項目が無い古い控えは「未開始」として読める', async () => {
    const data = makeBackup()
    delete data.climbChallenge
    await expect(localRepository.importAll(data)).resolves.not.toThrow()
    expect(await localRepository.getClimbChallenge(USER)).toBeNull()
  })
})
