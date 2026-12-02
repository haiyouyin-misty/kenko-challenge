import { describe, expect, it } from 'vitest'
import {
  POINT_VALUES,
  buildDailyTransactionKey,
  buildDailyTransactions,
  buildExpectedTransactions,
  buildWeeklyTransactionKey,
  calculateDailyPoints,
  calculateWeeklySweetBonus,
  detectReturnBonus,
  getPointsForDate,
  getPointsInRange,
  getReturnBonusPointsForDate,
  reconcileTransactions,
  splitEarnedPoints,
  sumPoints,
} from './points'
import type { BusinessDate } from './date'
import { ACTIVITY_DEFINITIONS } from './types'
import type { DayRecord, PointTransaction, PointTransactionDraft } from './types'

/* --------------------------------------------------------------------------
   テスト用ヘルパー
   -------------------------------------------------------------------------- */

const USER_ID = 'mother-1'

function rec(date: BusinessDate, overrides: Partial<DayRecord> = {}): DayRecord {
  return {
    id: `record-${date}`,
    userId: USER_ID,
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
    createdAt: `${date}T00:00:00.000Z`,
    updatedAt: `${date}T00:00:00.000Z`,
    ...overrides,
  }
}

/**
 * 保存層の挙動を模した簡易ストア。
 * reconcile の結果を実際に適用し、繰り返し保存しても
 * ポイントが増えないことを検証するために使う。
 */
class FakePointStore {
  private rows: PointTransaction[] = []
  private sequence = 0

  save(records: DayRecord[], today: BusinessDate): void {
    const expected = buildExpectedTransactions(records, today)
    const { toInsert, toDelete } = reconcileTransactions(this.rows, expected)
    const deletedIds = new Set(toDelete.map((row) => row.id))
    this.rows = this.rows.filter((row) => !deletedIds.has(row.id))
    for (const item of toInsert) {
      this.sequence += 1
      this.rows.push({
        id: `tx-${this.sequence}`,
        userId: USER_ID,
        createdAt: `${today}T12:00:00.000Z`,
        ...item,
      })
    }
  }

  get total(): number {
    return sumPoints(this.rows)
  }

  get all(): readonly PointTransaction[] {
    return this.rows
  }

  keys(): string[] {
    return this.rows.map((row) => row.transactionKey).sort()
  }
}

function toStored(draft: PointTransactionDraft, id: string): PointTransaction {
  return { id, userId: USER_ID, createdAt: '2026-08-03T00:00:00.000Z', ...draft }
}

/* --------------------------------------------------------------------------
   1 日分の配点
   -------------------------------------------------------------------------- */

describe('calculateDailyPoints', () => {
  it('ウォーキング30分で 10pt', () => {
    expect(calculateDailyPoints({ walkingMinutes: 30, trampolineMinutes: 0 })).toBe(10)
  })

  it('ウォーキング29分では達成にならない（0pt）', () => {
    expect(calculateDailyPoints({ walkingMinutes: 29, trampolineMinutes: 0 })).toBe(0)
  })

  it('30分を超えても配点は 10pt のまま', () => {
    expect(calculateDailyPoints({ walkingMinutes: 60, trampolineMinutes: 0 })).toBe(10)
  })

  it('トランポリン30分で 10pt', () => {
    expect(calculateDailyPoints({ walkingMinutes: 0, trampolineMinutes: 30 })).toBe(10)
  })

  it('トランポリン29分では達成にならない（0pt）', () => {
    expect(calculateDailyPoints({ walkingMinutes: 0, trampolineMinutes: 29 })).toBe(0)
  })

  it('同日に両方達成すると 10 + 10 + ボーナス5 = 25pt', () => {
    expect(calculateDailyPoints({ walkingMinutes: 30, trampolineMinutes: 30 })).toBe(25)
  })

  it('片方だけ 30 分なら両方達成ボーナスは付かない', () => {
    expect(calculateDailyPoints({ walkingMinutes: 30, trampolineMinutes: 29 })).toBe(10)
  })

  it('何もしていない日は 0pt', () => {
    expect(calculateDailyPoints({ walkingMinutes: 0, trampolineMinutes: 0 })).toBe(0)
  })

  /* ---- ダンベルトレーニング（2026-08-05 追加） ---- */

  it('ダンベルトレーニング30分で 10pt', () => {
    expect(
      calculateDailyPoints({
        walkingMinutes: 0,
        trampolineMinutes: 0,
        dumbbellMinutes: 30,
      }),
    ).toBe(10)
  })

  it('ダンベルトレーニング29分では達成にならない（0pt）', () => {
    expect(
      calculateDailyPoints({
        walkingMinutes: 0,
        trampolineMinutes: 0,
        dumbbellMinutes: 29,
      }),
    ).toBe(0)
  })

  it('ダンベルだけでは「両方達成ボーナス」は付かない', () => {
    expect(
      calculateDailyPoints({
        walkingMinutes: 30,
        trampolineMinutes: 0,
        dumbbellMinutes: 30,
      }),
    ).toBe(20)
  })

  it('3種類すべて達成で 10+10+10+ボーナス5 = 35pt', () => {
    expect(
      calculateDailyPoints({
        walkingMinutes: 30,
        trampolineMinutes: 30,
        dumbbellMinutes: 30,
      }),
    ).toBe(35)
  })

  it('dumbbellMinutes を持たない古い記録は 0分として扱う', () => {
    expect(calculateDailyPoints({ walkingMinutes: 30, trampolineMinutes: 30 })).toBe(25)
  })
})

describe('buildDailyTransactions', () => {
  it('達成した項目ぶんだけ transaction を作る', () => {
    const drafts = buildDailyTransactions(rec('2026-08-03', { walkingMinutes: 30 }))
    expect(drafts).toHaveLength(1)
    expect(drafts[0]).toMatchObject({
      targetDate: '2026-08-03',
      transactionKey: '2026-08-03:walking30',
      reason: 'walking',
      points: 10,
    })
  })

  it('両方達成なら 3 件（ウォーキング・トランポリン・ボーナス）', () => {
    const drafts = buildDailyTransactions(
      rec('2026-08-03', { walkingMinutes: 30, trampolineMinutes: 45 }),
    )
    expect(drafts.map((d) => d.reason).sort()).toEqual([
      'bothBonus',
      'trampoline',
      'walking',
    ])
    expect(sumPoints(drafts)).toBe(25)
  })

  it('未達成なら空', () => {
    expect(buildDailyTransactions(rec('2026-08-03', { walkingMinutes: 29 }))).toEqual([])
  })

  it('transactionKey は日付ごとに一意', () => {
    expect(buildDailyTransactionKey('2026-08-03', 'walking')).toBe('2026-08-03:walking30')
    expect(buildDailyTransactionKey('2026-08-04', 'walking')).toBe('2026-08-04:walking30')
    expect(buildDailyTransactionKey('2026-08-03', 'trampoline')).toBe(
      '2026-08-03:trampoline30',
    )
    expect(buildDailyTransactionKey('2026-08-03', 'dumbbell')).toBe(
      '2026-08-03:dumbbell30',
    )
  })

  it('ダンベルは 1 日 1 件しか作られない', () => {
    const drafts = buildDailyTransactions(rec('2026-08-03', { dumbbellMinutes: 60 }))
    expect(drafts).toHaveLength(1)
    expect(drafts[0]).toMatchObject({
      transactionKey: '2026-08-03:dumbbell30',
      reason: 'dumbbell',
      points: 10,
    })
  })

  it('3種類達成なら 4 件（各運動＋ウォーキング＋トランポリンのボーナス）', () => {
    const drafts = buildDailyTransactions(
      rec('2026-08-03', {
        walkingMinutes: 30,
        trampolineMinutes: 30,
        dumbbellMinutes: 30,
      }),
    )
    expect(drafts.map((draft) => draft.reason).sort()).toEqual([
      'bothBonus',
      'dumbbell',
      'trampoline',
      'walking',
    ])
    expect(sumPoints(drafts)).toBe(35)

    // キーが重複していない＝同じ出来事が二重に数えられていない
    const keys = drafts.map((draft) => draft.transactionKey)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

/* --------------------------------------------------------------------------
   二重取得の防止（最重要）
   -------------------------------------------------------------------------- */

describe('ポイントの二重取得防止', () => {
  const today: BusinessDate = '2026-08-03'

  it('同じ記録を何度保存してもポイントは増えない', () => {
    const store = new FakePointStore()
    const records = [rec('2026-08-03', { walkingMinutes: 30 })]

    store.save(records, today)
    expect(store.total).toBe(10)

    store.save(records, today)
    store.save(records, today)
    store.save(records, today)
    expect(store.total).toBe(10)
    expect(store.all).toHaveLength(1)
  })

  it('30分 → 0分 → 30分 と編集してもポイントは増えない', () => {
    const store = new FakePointStore()

    store.save([rec('2026-08-03', { walkingMinutes: 30 })], today)
    expect(store.total).toBe(10)

    // 取り消し
    store.save([rec('2026-08-03', { walkingMinutes: 0 })], today)
    expect(store.total).toBe(0)

    // もう一度達成
    store.save([rec('2026-08-03', { walkingMinutes: 30 })], today)
    expect(store.total).toBe(10)

    // 何度往復しても同じ
    for (let i = 0; i < 5; i += 1) {
      store.save([rec('2026-08-03', { walkingMinutes: 0 })], today)
      store.save([rec('2026-08-03', { walkingMinutes: 30 })], today)
    }
    expect(store.total).toBe(10)
    expect(store.all).toHaveLength(1)
  })

  it('両方達成 → 片方だけに戻すとボーナスも取り消される', () => {
    const store = new FakePointStore()

    store.save([rec('2026-08-03', { walkingMinutes: 30, trampolineMinutes: 30 })], today)
    expect(store.total).toBe(25)

    store.save([rec('2026-08-03', { walkingMinutes: 30, trampolineMinutes: 0 })], today)
    expect(store.total).toBe(10)
    expect(store.keys()).toEqual(['2026-08-03:walking30'])
  })

  it('ダンベル 30分 → 0分 → 30分 と編集してもポイントは増えない', () => {
    const store = new FakePointStore()

    store.save([rec('2026-08-03', { dumbbellMinutes: 30 })], today)
    expect(store.total).toBe(10)

    store.save([rec('2026-08-03', { dumbbellMinutes: 0 })], today)
    expect(store.total).toBe(0)

    for (let i = 0; i < 5; i += 1) {
      store.save([rec('2026-08-03', { dumbbellMinutes: 30 })], today)
      store.save([rec('2026-08-03', { dumbbellMinutes: 0 })], today)
    }
    store.save([rec('2026-08-03', { dumbbellMinutes: 30 })], today)

    expect(store.total).toBe(10)
    expect(store.all).toHaveLength(1)
    expect(store.keys()).toEqual(['2026-08-03:dumbbell30'])
  })

  /* CLAUDE.md §4 は「30分 → 0分 → 30分 と編集してもポイントが増えないことを、
     **3 種目それぞれについて** 担保する」と決めている。
     以前はウォーキングとダンベルトレーニングだけで、
     トランポリンが抜けていた。運動を増やしたときに書き忘れないよう、
     ここは 1 つずつ書かずに、定義から回す形にしておく。 */
  const REEDIT_CASES = [
    { field: 'walkingMinutes', key: '2026-08-03:walking30', label: 'ウォーキング' },
    { field: 'trampolineMinutes', key: '2026-08-03:trampoline30', label: 'トランポリン' },
    {
      field: 'dumbbellMinutes',
      key: '2026-08-03:dumbbell30',
      label: 'ダンベルトレーニング',
    },
  ] as const

  it('検査の対象が 3 種目そろっている', () => {
    // ここが減ると、下の検査が静かに手薄になる
    expect(REEDIT_CASES).toHaveLength(ACTIVITY_DEFINITIONS.length)
  })

  for (const { field, key, label } of REEDIT_CASES) {
    it(`${label} 30分 → 0分 → 30分 を繰り返してもポイントは増えない`, () => {
      const store = new FakePointStore()

      store.save([rec('2026-08-03', { [field]: 30 })], today)
      expect(store.total).toBe(10)

      store.save([rec('2026-08-03', { [field]: 0 })], today)
      expect(store.total).toBe(0)

      for (let i = 0; i < 5; i += 1) {
        store.save([rec('2026-08-03', { [field]: 30 })], today)
        store.save([rec('2026-08-03', { [field]: 0 })], today)
      }
      store.save([rec('2026-08-03', { [field]: 30 })], today)

      expect(store.total).toBe(10)
      expect(store.all).toHaveLength(1)
      expect(store.keys()).toEqual([key])
    })
  }

  it('3種類を順に足しても、それぞれ 1 回ずつしか付かない', () => {
    const store = new FakePointStore()

    store.save([rec('2026-08-03', { walkingMinutes: 30 })], today)
    store.save([rec('2026-08-03', { walkingMinutes: 30, trampolineMinutes: 30 })], today)
    store.save(
      [
        rec('2026-08-03', {
          walkingMinutes: 30,
          trampolineMinutes: 30,
          dumbbellMinutes: 30,
        }),
      ],
      today,
    )

    expect(store.total).toBe(35)
    expect(store.all).toHaveLength(4)
    expect(new Set(store.keys()).size).toBe(4)
  })

  it('ダンベルだけ取り消しても、他の種目のポイントは残る', () => {
    const store = new FakePointStore()
    const full = {
      walkingMinutes: 30,
      trampolineMinutes: 30,
      dumbbellMinutes: 30,
    }

    store.save([rec('2026-08-03', full)], today)
    expect(store.total).toBe(35)

    store.save([rec('2026-08-03', { ...full, dumbbellMinutes: 0 })], today)
    expect(store.total).toBe(25)
    expect(store.keys()).not.toContain('2026-08-03:dumbbell30')
  })

  it('保存済みに同じキーが重複していたら片方を削除する', () => {
    const drafts = buildDailyTransactions(rec('2026-08-03', { walkingMinutes: 30 }))
    const duplicated = [toStored(drafts[0], 'a'), toStored(drafts[0], 'b')]

    const result = reconcileTransactions(duplicated, drafts)
    expect(result.unchanged).toHaveLength(1)
    expect(result.toDelete).toHaveLength(1)
    expect(result.toInsert).toHaveLength(0)
  })

  it('配点が変わった場合は作り直す', () => {
    const drafts = buildDailyTransactions(rec('2026-08-03', { walkingMinutes: 30 }))
    const stale = [toStored({ ...drafts[0], points: 999 }, 'old')]

    const result = reconcileTransactions(stale, drafts)
    expect(result.toDelete).toHaveLength(1)
    expect(result.toInsert).toHaveLength(1)
    expect(result.toInsert[0].points).toBe(POINT_VALUES.walking)
  })
})

/* --------------------------------------------------------------------------
   おかえりボーナス
   -------------------------------------------------------------------------- */

describe('detectReturnBonus', () => {
  it('はじめての記録は復帰扱いにしない', () => {
    const records = [rec('2026-08-03', { walkingMinutes: 30 })]
    expect(detectReturnBonus(records, '2026-08-03')).toBe(false)
  })

  it('連続している日は復帰扱いにしない', () => {
    const records = [
      rec('2026-08-03', { walkingMinutes: 30 }),
      rec('2026-08-04', { walkingMinutes: 30 }),
    ]
    expect(detectReturnBonus(records, '2026-08-04')).toBe(false)
  })

  it('1日休んで戻ってきたら復帰', () => {
    const records = [
      rec('2026-08-03', { walkingMinutes: 30 }),
      rec('2026-08-05', { walkingMinutes: 10 }),
    ]
    expect(detectReturnBonus(records, '2026-08-05')).toBe(true)
  })

  it('長く休んで戻ってきても復帰', () => {
    const records = [
      rec('2026-08-03', { walkingMinutes: 30 }),
      rec('2026-08-20', { walkingMinutes: 5 }),
    ]
    expect(detectReturnBonus(records, '2026-08-20')).toBe(true)
  })

  it('活動していない日（0分）は復帰の対象にならない', () => {
    const records = [
      rec('2026-08-03', { walkingMinutes: 30 }),
      rec('2026-08-05', { walkingMinutes: 0 }),
    ]
    expect(detectReturnBonus(records, '2026-08-05')).toBe(false)
  })

  it('おやすみの日（以前のコンディション調整日）も継続としてカウントされる', () => {
    const records = [
      rec('2026-08-03', { walkingMinutes: 30 }),
      rec('2026-08-05', { walkingMinutes: 0, isLightMode: true }),
    ]
    expect(detectReturnBonus(records, '2026-08-05')).toBe(true)
  })

  it('休んだ日をあとから埋めると、復帰ボーナスは取り消される', () => {
    const store = new FakePointStore()
    const today: BusinessDate = '2026-08-05'

    store.save(
      [
        rec('2026-08-03', { walkingMinutes: 30 }),
        rec('2026-08-05', { walkingMinutes: 30 }),
      ],
      today,
    )
    // 10 + 10 + 復帰5
    expect(store.total).toBe(25)
    expect(store.keys()).toContain('2026-08-05:returnBonus')

    // 間の 8/4 を後から記録 → 連続になるので復帰ではなくなる
    store.save(
      [
        rec('2026-08-03', { walkingMinutes: 30 }),
        rec('2026-08-04', { walkingMinutes: 30 }),
        rec('2026-08-05', { walkingMinutes: 30 }),
      ],
      today,
    )
    expect(store.keys()).not.toContain('2026-08-05:returnBonus')
    expect(store.total).toBe(30)
  })

  it('復帰ボーナスは同じ日に一度しか付かない', () => {
    const store = new FakePointStore()
    const records = [
      rec('2026-08-03', { walkingMinutes: 30 }),
      rec('2026-08-06', { walkingMinutes: 30 }),
    ]
    for (let i = 0; i < 5; i += 1) store.save(records, '2026-08-06')

    const returnKeys = store
      .all.filter((row) => row.reason === 'returnBonus')
      .map((row) => row.transactionKey)
    expect(returnKeys).toEqual(['2026-08-06:returnBonus'])
  })
})

/* --------------------------------------------------------------------------
   甘いもの週間ボーナス
   -------------------------------------------------------------------------- */

describe('calculateWeeklySweetBonus', () => {
  // 2026-08-03(月) 〜 2026-08-09(日)
  const weekEnd: BusinessDate = '2026-08-09'

  it('週0回なら週末に +20pt', () => {
    const records = [rec('2026-08-03', { walkingMinutes: 30 })]
    const bonus = calculateWeeklySweetBonus(records, '2026-08-03', weekEnd)
    expect(bonus).toMatchObject({
      points: 20,
      reason: 'weeklySweets',
      targetDate: '2026-08-03',
      transactionKey: '2026-W32:weeklySweets',
    })
  })

  it('週1回でも +20pt', () => {
    const records = [rec('2026-08-03', { ateSweets: true })]
    expect(calculateWeeklySweetBonus(records, '2026-08-03', weekEnd)?.points).toBe(20)
  })

  it('週2回までは条件内で +20pt', () => {
    const records = [
      rec('2026-08-03', { ateSweets: true }),
      rec('2026-08-06', { ateSweets: true }),
    ]
    expect(calculateWeeklySweetBonus(records, '2026-08-03', weekEnd)?.points).toBe(20)
  })

  it('週3回は週間ボーナスの対象外', () => {
    const records = [
      rec('2026-08-03', { ateSweets: true }),
      rec('2026-08-06', { ateSweets: true }),
      rec('2026-08-08', { ateSweets: true }),
    ]
    expect(calculateWeeklySweetBonus(records, '2026-08-03', weekEnd)).toBeNull()
  })

  it('週の途中ではまだ確定しない', () => {
    const records = [rec('2026-08-03', { walkingMinutes: 30 })]
    expect(calculateWeeklySweetBonus(records, '2026-08-03', '2026-08-08')).toBeNull()
    expect(calculateWeeklySweetBonus(records, '2026-08-03', '2026-08-09')).not.toBeNull()
  })

  it('記録が1日も無い週には付与しない', () => {
    expect(calculateWeeklySweetBonus([], '2026-08-03', weekEnd)).toBeNull()
  })

  it('週の境界（月〜日）を正しく扱う', () => {
    // 8/9(日) と 8/10(月) は別の週
    const records = [
      rec('2026-08-09', { ateSweets: true }),
      rec('2026-08-10', { ateSweets: true }),
      rec('2026-08-11', { ateSweets: true }),
      rec('2026-08-12', { ateSweets: true }),
    ]
    // 8/3 週は 8/9 の 1 回だけ → 条件内
    expect(calculateWeeklySweetBonus(records, '2026-08-03', '2026-08-16')?.points).toBe(20)
    // 8/10 週は 3 回 → 対象外
    expect(calculateWeeklySweetBonus(records, '2026-08-10', '2026-08-16')).toBeNull()
  })

  it('週キーは週内のどの日を渡しても同じ', () => {
    expect(buildWeeklyTransactionKey('2026-08-03')).toBe('2026-W32:weeklySweets')
    expect(buildWeeklyTransactionKey('2026-08-09')).toBe('2026-W32:weeklySweets')
    expect(buildWeeklyTransactionKey('2026-08-10')).not.toBe('2026-W32:weeklySweets')
  })

  it('週間ボーナスも二重取得されない', () => {
    const store = new FakePointStore()
    const records = [rec('2026-08-03', { ateSweets: true })]
    for (let i = 0; i < 4; i += 1) store.save(records, weekEnd)

    const weekly = store.all.filter((row) => row.reason === 'weeklySweets')
    expect(weekly).toHaveLength(1)
  })

  it('あとから3回目を記録すると週間ボーナスが取り消される', () => {
    const store = new FakePointStore()
    store.save(
      [
        rec('2026-08-03', { ateSweets: true }),
        rec('2026-08-05', { ateSweets: true }),
      ],
      weekEnd,
    )
    expect(store.keys()).toContain('2026-W32:weeklySweets')

    store.save(
      [
        rec('2026-08-03', { ateSweets: true }),
        rec('2026-08-05', { ateSweets: true }),
        rec('2026-08-07', { ateSweets: true }),
      ],
      weekEnd,
    )
    expect(store.keys()).not.toContain('2026-W32:weeklySweets')
  })
})

/* --------------------------------------------------------------------------
   全体の導出と集計
   -------------------------------------------------------------------------- */

describe('buildExpectedTransactions', () => {
  it('未来日の記録は集計しない', () => {
    const drafts = buildExpectedTransactions(
      [
        rec('2026-08-03', { walkingMinutes: 30 }),
        rec('2026-08-10', { walkingMinutes: 30 }),
      ],
      '2026-08-03',
    )
    expect(drafts.map((d) => d.targetDate)).toEqual(['2026-08-03'])
  })

  it('transactionKey が重複しない', () => {
    const drafts = buildExpectedTransactions(
      [
        rec('2026-08-03', { walkingMinutes: 30, trampolineMinutes: 30 }),
        rec('2026-08-04', { walkingMinutes: 30 }),
        rec('2026-08-07', { walkingMinutes: 30 }),
      ],
      '2026-08-09',
    )
    const keys = drafts.map((d) => d.transactionKey)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('1週間ぶんの合計を正しく導出する', () => {
    const records = [
      rec('2026-08-03', { walkingMinutes: 30, trampolineMinutes: 30 }), // 25
      rec('2026-08-04', { walkingMinutes: 30 }), // 10
      rec('2026-08-05', { trampolineMinutes: 30 }), // 10
      rec('2026-08-06', { walkingMinutes: 20 }), // 0（積み重ねだが未達成）
      rec('2026-08-09', { walkingMinutes: 30, ateSweets: true }), // 10 + 復帰5
    ]
    // 甘いもの週1回 → 週間ボーナス 20
    const drafts = buildExpectedTransactions(records, '2026-08-09')
    expect(sumPoints(drafts)).toBe(25 + 10 + 10 + 0 + 10 + 5 + 20)
  })
})

describe('集計ヘルパー', () => {
  const drafts = buildExpectedTransactions(
    [
      rec('2026-08-03', { walkingMinutes: 30, trampolineMinutes: 30 }),
      rec('2026-08-04', { walkingMinutes: 30 }),
    ],
    '2026-08-04',
  )

  it('日別の合計', () => {
    expect(getPointsForDate(drafts, '2026-08-03')).toBe(25)
    expect(getPointsForDate(drafts, '2026-08-04')).toBe(10)
    expect(getPointsForDate(drafts, '2026-08-05')).toBe(0)
  })

  it('期間の合計（両端を含む）', () => {
    expect(getPointsInRange(drafts, '2026-08-03', '2026-08-04')).toBe(35)
    expect(getPointsInRange(drafts, '2026-08-04', '2026-08-04')).toBe(10)
  })

  it('空配列は 0', () => {
    expect(sumPoints([])).toBe(0)
  })
})

/* --------------------------------------------------------------------------
   おかえりボーナスを、運動のポイントと分けて伝える（2026-12-01）
   -------------------------------------------------------------------------- */

describe('おかえりボーナスを分けて伝える', () => {
  // 8/3 に記録し、2 日あけて 8/6 に戻ってきた
  const drafts = buildExpectedTransactions(
    [rec('2026-08-03', { walkingMinutes: 30 }), rec('2026-08-06', { walkingMinutes: 30 })],
    '2026-08-06',
  )
  const returnDay = drafts.filter((row) => row.targetDate === '2026-08-06')

  it('戻ってきた日は、運動の +10pt とおかえりボーナスの +5pt に分ける（合わせて 15pt と出さない）', () => {
    expect(splitEarnedPoints(returnDay)).toEqual({ regular: 10, returnBonus: 5 })
  })

  it('おかえりボーナスが無いときは 0', () => {
    const firstDay = drafts.filter((row) => row.targetDate === '2026-08-03')
    expect(splitEarnedPoints(firstDay)).toEqual({ regular: 10, returnBonus: 0 })
    expect(splitEarnedPoints([])).toEqual({ regular: 0, returnBonus: 0 })
  })

  it('分けても合計は同じ（今日のポイントは 15pt のまま。見せ方を分けるだけ）', () => {
    const { regular, returnBonus } = splitEarnedPoints(returnDay)
    expect(regular + returnBonus).toBe(getPointsForDate(drafts, '2026-08-06'))
    expect(getPointsForDate(drafts, '2026-08-06')).toBe(15)
  })

  it('その日のおかえりボーナスだけを読む（ほかの日・ほかの理由は数えない）', () => {
    expect(getReturnBonusPointsForDate(drafts, '2026-08-06')).toBe(POINT_VALUES.returnBonus)
    expect(getReturnBonusPointsForDate(drafts, '2026-08-03')).toBe(0)
    expect(getReturnBonusPointsForDate(drafts, '2026-08-07')).toBe(0)
  })

  it('空いた日をあとから埋めると、ボーナスが消え、知らせも出なくなる（記録から導出するため）', () => {
    const filled = buildExpectedTransactions(
      [
        rec('2026-08-03', { walkingMinutes: 30 }),
        rec('2026-08-04', { walkingMinutes: 30 }),
        rec('2026-08-05', { walkingMinutes: 30 }),
        rec('2026-08-06', { walkingMinutes: 30 }),
      ],
      '2026-08-06',
    )
    expect(getReturnBonusPointsForDate(filled, '2026-08-06')).toBe(0)
  })
})
