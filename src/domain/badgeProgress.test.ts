/**
 * 増やしたバッジと、その進み具合のテスト。
 *
 * ── ここで守りたいこと ──────────────────────────
 * - すでに獲得したバッジは、条件が変わっても取り消されない
 * - 連続日数だけに頼らず、積み重ねでも手が届く
 * - 「あと何をすれば届くか」が分かる
 * - 責める言い方をしない
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { describe, expect, it } from 'vitest'
import {
  buildBadgeProgressList,
  evaluateBadges,
  getClosestBadge,
  resolveBadgeLabel,
} from './badges'
import { BADGE_DEFINITIONS, BADGE_IDS } from './types'
import type { BadgeId, DayRecord } from './types'
import { makeDayRecord } from '@/test/factories'
import { addDays } from './date'

const ACTIVITIES = [
  { id: 'walking', targetMinutes: 30 },
  { id: 'trampoline', targetMinutes: 30 },
]

const TODAY = '2026-08-20'

/** 指定した日数ぶん、連続で目標を達成した記録を作る */
function achievedRun(start: string, days: number): DayRecord[] {
  const records: DayRecord[] = []
  let date = start
  for (let i = 0; i < days; i += 1) {
    records.push(makeDayRecord(date, { activityMinutes: { walking: 30 } }))
    date = addDays(date, 1)
  }
  return records
}

function evaluate(records: DayRecord[], activities = ACTIVITIES): Set<BadgeId> {
  return new Set(evaluateBadges({ records, today: TODAY, goals: [], activities }))
}

/* ==========================================================================
   バッジ定義そのもの
   ========================================================================== */

describe('バッジの定義', () => {
  it('id に重複が無い', () => {
    expect(new Set(BADGE_IDS).size).toBe(BADGE_IDS.length)
  })

  it('すべての id に定義がある', () => {
    for (const id of BADGE_IDS) {
      const definition = BADGE_DEFINITIONS.find((badge) => badge.id === id)
      expect(definition, `${id} の定義がありません`).toBeDefined()
    }
    expect(BADGE_DEFINITIONS).toHaveLength(BADGE_IDS.length)
  })

  it('もとからあったバッジの id が消えていない', () => {
    // ⚠️ ここに並ぶ id を消すと、獲得済みバッジが失われる
    const original = [
      'firstStep',
      'threeDays',
      'sevenDays',
      'fourteenDays',
      'thirtyDays',
      'walkingMaster',
      'trampolineMaster',
      'dumbbellMaster',
      'sweetsControl',
      'welcomeBack',
      'towardGoal',
    ]
    for (const id of original) {
      expect(BADGE_IDS as readonly string[]).toContain(id)
    }
  })

  it('説明に責める言葉を使わない', () => {
    for (const badge of BADGE_DEFINITIONS) {
      for (const word of ['失敗', '未達成', 'サボ', 'ダメ', '怠']) {
        expect(badge.description, badge.id).not.toContain(word)
      }
    }
  })

  it('名前と説明が空でない', () => {
    for (const badge of BADGE_DEFINITIONS) {
      expect(badge.name.length).toBeGreaterThan(0)
      expect(badge.description.length).toBeGreaterThan(0)
      expect(badge.emoji.length).toBeGreaterThan(0)
    }
  })
})

/* ==========================================================================
   積み重ねで手が届くバッジ
   ========================================================================== */

describe('積み重ねのバッジ', () => {
  it('はじめて目標に届くと もらえる', () => {
    expect(evaluate(achievedRun('2026-08-01', 1)).has('firstAchievement')).toBe(true)
  })

  it('1日も届いていなければ もらえない', () => {
    const records = [makeDayRecord('2026-08-01', { activityMinutes: { walking: 10 } })]
    expect(evaluate(records).has('firstAchievement')).toBe(false)
  })

  it('連続していなくても、合計10日で もらえる', () => {
    // 1日おきに10日ぶん（連続は途切れている）
    const records: DayRecord[] = []
    let date = '2026-07-01'
    for (let i = 0; i < 10; i += 1) {
      records.push(makeDayRecord(date, { activityMinutes: { walking: 30 } }))
      date = addDays(date, 2)
    }
    const earned = evaluate(records)

    expect(earned.has('totalAchieved10')).toBe(true)
    // 連続は 1 日なので、連続バッジは付かない
    expect(earned.has('threeDays')).toBe(false)
  })

  it('合計時間のバッジが段階的に付く', () => {
    const make = (minutes: number) => [
      makeDayRecord('2026-08-01', { activityMinutes: { walking: minutes } }),
    ]
    expect(evaluate(make(299)).has('totalMinutes300')).toBe(false)
    expect(evaluate(make(300)).has('totalMinutes300')).toBe(true)
    expect(evaluate(make(600)).has('totalMinutes600')).toBe(true)
    expect(evaluate(make(600)).has('totalMinutes1500')).toBe(false)
  })

  it('同じ日に2種類そろうと バランスのバッジ', () => {
    const records = [
      makeDayRecord('2026-08-01', {
        activityMinutes: { walking: 30, trampoline: 30 },
      }),
    ]
    expect(evaluate(records).has('varietyDay')).toBe(true)
  })

  it('1種類だけでは バランスのバッジは付かない', () => {
    expect(evaluate(achievedRun('2026-08-01', 3)).has('varietyDay')).toBe(false)
  })

  it('自分で運動を足すと もらえる', () => {
    const records = achievedRun('2026-08-01', 1)
    const withCustom = [...ACTIVITIES, { id: 'yoga-1', targetMinutes: 20 }]
    expect(evaluate(records, withCustom).has('myActivity')).toBe(true)
    // 最初の3種目だけなら付かない
    expect(evaluate(records).has('myActivity')).toBe(false)
  })
})

/* ==========================================================================
   休んでも戻ってこられる設計
   ========================================================================== */

describe('カムバック', () => {
  /** お休みを挟んで戻ってきた記録を作る */
  function withBreaks(breakCount: number): DayRecord[] {
    const records: DayRecord[] = [
      makeDayRecord('2026-06-01', { activityMinutes: { walking: 30 } }),
    ]
    let date = '2026-06-01'
    for (let i = 0; i < breakCount; i += 1) {
      date = addDays(date, 5) // 数日休む
      records.push(makeDayRecord(date, { activityMinutes: { walking: 30 } }))
    }
    return records
  }

  it('1回戻ってくると おかえりバッジ', () => {
    expect(evaluate(withBreaks(1)).has('welcomeBack')).toBe(true)
  })

  it('3回戻ってくると「何度でも おかえり」', () => {
    expect(evaluate(withBreaks(2)).has('comebackThree')).toBe(false)
    expect(evaluate(withBreaks(3)).has('comebackThree')).toBe(true)
  })

  it('休みが多くても、これまでのバッジは残る', () => {
    // 連続7日 → 長く休む → 1日だけ再開
    const records = [...achievedRun('2026-06-01', 7)]
    records.push(makeDayRecord('2026-08-19', { activityMinutes: { walking: 30 } }))

    const earned = evaluate(records)
    expect(earned.has('sevenDays')).toBe(true)
    expect(earned.has('welcomeBack')).toBe(true)
  })
})

/* ==========================================================================
   進み具合の表示
   ========================================================================== */

describe('バッジの進み具合', () => {
  const context = { records: achievedRun('2026-08-01', 8), today: TODAY, goals: [], activities: ACTIVITIES }

  it('すべてのバッジについて進み具合が出る', () => {
    const progress = buildBadgeProgressList(context, new Set())
    expect(progress).toHaveLength(BADGE_IDS.length)
  })

  it('未獲得のバッジは「あと○」が出る', () => {
    const progress = buildBadgeProgressList(context, new Set())
    const tenDays = progress.find((item) => item.badgeId === 'totalAchieved10')

    expect(tenDays?.earned).toBe(false)
    expect(tenDays?.current).toBe(8)
    expect(tenDays?.target).toBe(10)
    expect(tenDays?.remainingLabel).toBe('あと2日')
  })

  it('獲得済みのバッジには「あと○」を出さない', () => {
    const progress = buildBadgeProgressList(context, new Set(['totalAchieved10']))
    const tenDays = progress.find((item) => item.badgeId === 'totalAchieved10')

    expect(tenDays?.earned).toBe(true)
    expect(tenDays?.remainingLabel).toBeNull()
  })

  it('獲得済みなら、条件を満たしていなくても獲得済みのまま', () => {
    // 記録がほとんど無くても、すでに持っているバッジは取り消さない
    const empty = { records: [], today: TODAY, goals: [], activities: ACTIVITIES }
    const progress = buildBadgeProgressList(empty, new Set(['thirtyDays']))
    const thirty = progress.find((item) => item.badgeId === 'thirtyDays')

    expect(thirty?.earned).toBe(true)
    expect(thirty?.remainingLabel).toBeNull()
  })

  it('進み具合が必要数を超えない（バーがはみ出さない）', () => {
    const many = { ...context, records: achievedRun('2026-01-01', 200) }
    for (const item of buildBadgeProgressList(many, new Set())) {
      expect(item.current).toBeLessThanOrEqual(item.target)
    }
  })

  it('次に近いバッジを 1 つだけ返す', () => {
    const closest = getClosestBadge(buildBadgeProgressList(context, new Set()))
    expect(closest).not.toBeNull()
    expect(closest?.earned).toBe(false)
    expect(closest?.remainingLabel).not.toBeNull()
  })

  it('すべて集め終わっていれば null', () => {
    const allEarned = new Set<string>(BADGE_IDS)
    expect(getClosestBadge(buildBadgeProgressList(context, allEarned))).toBeNull()
  })

  it('記録が無くても落ちない', () => {
    const empty = { records: [], today: TODAY, goals: [], activities: ACTIVITIES }
    expect(() => buildBadgeProgressList(empty, new Set())).not.toThrow()
  })
})

/* ==========================================================================
   運動の名前を変えたときのバッジ表示
   ========================================================================== */

describe('バッジの見出しが運動名に追従する', () => {
  const definition = (id: BadgeId) => {
    const found = BADGE_DEFINITIONS.find((badge) => badge.id === id)
    if (!found) throw new Error('定義がありません: ' + id)
    return found
  }

  it('名前を変えていなければ、もとの見出しのまま', () => {
    const label = resolveBadgeLabel(definition('walkingMaster'), [
      { id: 'walking', name: 'ウォーキング' },
    ])
    expect(label.name).toBe('ウォーキングマスター')
  })

  it('運動の名前を変えると、バッジの見出しも変わる', () => {
    // 「ウォーキング」を「散歩」に変えた場合
    const label = resolveBadgeLabel(definition('walkingMaster'), [
      { id: 'walking', name: '散歩' },
    ])
    expect(label.name).toBe('散歩マスター')
    expect(label.description).toContain('散歩の目標を')
    // 一覧に無い名前を指し続けない
    expect(label.name).not.toContain('ウォーキング')
    expect(label.description).not.toContain('ウォーキング')
  })

  it('トランポリン・ダンベルも同じように追従する', () => {
    expect(
      resolveBadgeLabel(definition('trampolineMaster'), [
        { id: 'trampoline', name: 'ジャンプ' },
      ]).name,
    ).toBe('ジャンプマスター')

    expect(
      resolveBadgeLabel(definition('dumbbellMaster'), [
        { id: 'dumbbell', name: '筋トレ' },
      ]).name,
    ).toBe('筋トレマスター')
  })

  it('マスター以外のバッジは書き換えない', () => {
    const label = resolveBadgeLabel(definition('firstStep'), [
      { id: 'walking', name: '散歩' },
    ])
    expect(label.name).toBe('はじめの一歩')
  })

  it('運動の設定が無くても落ちない', () => {
    expect(resolveBadgeLabel(definition('walkingMaster')).name).toBe(
      'ウォーキングマスター',
    )
    expect(resolveBadgeLabel(definition('walkingMaster'), []).name).toBe(
      'ウォーキングマスター',
    )
  })

  it('バッジの id は変えない（獲得済みが失われないため）', () => {
    // 表示だけを変える。id を変えると獲得済みバッジが消えてしまう。
    const before = definition('walkingMaster').id
    resolveBadgeLabel(definition('walkingMaster'), [{ id: 'walking', name: '散歩' }])
    expect(definition('walkingMaster').id).toBe(before)
  })
})
