import { describe, expect, it } from 'vitest'
import {
  buildMissions,
  ERROR_MESSAGES,
  getCareAdvice,
  getComebackMessage,
  getGreeting,
  getRestDayMessage,
  getSaveConfirmation,
  getTrampolineMessage,
  getWalkingMessage,
  isMissionComplete,
  SUCCESS_MESSAGES,
} from './messages'
import { getSweetsMessage } from './sweets'
import { makeDayRecord } from '@/test/factories'

/** 仕様で禁止されている表現 */
const FORBIDDEN_WORDS = [
  '失敗',
  '未達成',
  '太りました',
  '食べすぎ',
  'サボりました',
  'サボり',
  'ダメ',
] as const

describe('運動の進捗メッセージ', () => {
  it('30分以上で達成表示', () => {
    expect(getWalkingMessage(30)).toBe('✓ ウォーキング達成！')
    expect(getWalkingMessage(60)).toBe('✓ ウォーキング達成！')
    expect(getTrampolineMessage(30)).toBe('✓ トランポリン達成！')
  })

  it('30分未満をゼロ扱いせず、積み重ねた分を認める', () => {
    expect(getWalkingMessage(20)).toBe('20分 積み重ねました。あと10分です！')
    expect(getTrampolineMessage(15)).toBe('15分 積み重ねました。あと15分です！')
    expect(getWalkingMessage(29)).toBe('29分 積み重ねました。あと1分です！')
  })

  it('0分でも責めず、小さく始められる提案にする', () => {
    expect(getWalkingMessage(0)).toBe('10分だけでも ウォーキングしてみませんか？')
    expect(getTrampolineMessage(0)).toContain('10分だけでも')
  })

  it('禁止表現を含まない', () => {
    for (const minutes of [0, 1, 15, 29, 30, 60]) {
      for (const word of FORBIDDEN_WORDS) {
        expect(getWalkingMessage(minutes)).not.toContain(word)
        expect(getTrampolineMessage(minutes)).not.toContain(word)
      }
    }
  })
})

describe('おやすみの日の一言（2026-12-01。以前のコンディション調整日）', () => {
  it('休むと決めたことを、そのまま認める', () => {
    expect(getRestDayMessage()).toBe('今日はおやすみの日です。ゆっくり休みましょう')
  })

  it('運動をすすめる言葉を入れない', () => {
    for (const word of ['動', '分', '運動しましょう']) {
      expect(getRestDayMessage()).not.toContain(word)
    }
  })

  it('絵文字は文に入れない（表示する側が 🌿 を付けるので、2 つ並ばないように）', () => {
    expect(getRestDayMessage()).not.toContain('🌿')
  })
})

describe('getCareAdvice（安全配慮）', () => {
  it('体調が良ければ案内を出さない', () => {
    const advice = getCareAdvice({ condition: 'good', hasPain: false })
    expect(advice.shouldRest).toBe(false)
    expect(advice.message).toBe('')
  })

  it('体調が悪い日は休むことを勧める', () => {
    const advice = getCareAdvice({ condition: 'unwell', hasPain: false })
    expect(advice.shouldRest).toBe(true)
    expect(advice.message).toBe('今日は体調を優先しましょう')
  })

  it('少し疲れた日も配慮する', () => {
    expect(getCareAdvice({ condition: 'tired', hasPain: false }).shouldRest).toBe(true)
  })

  it('痛みがある日は医療機関の相談を添える', () => {
    const advice = getCareAdvice({ condition: 'good', hasPain: true })
    expect(advice.shouldRest).toBe(true)
    expect(advice.message).toBe('今日は無理せず休みましょう')
    expect(advice.medicalNote).toBe('痛みが続く場合は医療機関へ相談してください')
  })

  it('診断めいた断定をしない', () => {
    const advice = getCareAdvice({ condition: 'unwell', hasPain: true })
    const text = `${advice.message}${advice.medicalNote ?? ''}`
    for (const word of ['診断', '病気', '症状です', '治療']) {
      expect(text).not.toContain(word)
    }
  })
})

describe('今日のミッション', () => {
  it('通常日は運動3つ＋記録の4つ', () => {
    const missions = buildMissions(
      makeDayRecord('2026-08-03', { walkingMinutes: 30 }),
      false,
    )
    expect(missions).toHaveLength(4)
    expect(missions[0]).toMatchObject({ id: 'walking', done: true })
    expect(missions[1]).toMatchObject({ id: 'trampoline', done: false })
    expect(missions[2]).toMatchObject({ id: 'dumbbell', done: false })
    expect(missions[3]).toMatchObject({ id: 'record', done: false })
  })

  it('ダンベルトレーニングは略さず表示する', () => {
    const missions = buildMissions(makeDayRecord('2026-08-03'), false)
    const dumbbell = missions.find((mission) => mission.id === 'dumbbell')
    expect(dumbbell?.label).toBe('ダンベルトレーニング 30分')
  })

  /* ---- 本人が決めた運動（2026-08-18 追加） ---- */

  it('本人が決めた運動と目標時間で並ぶ', () => {
    const missions = buildMissions(
      makeDayRecord('2026-08-03', { activityMinutes: { yoga: 20 } }),
      false,
      [
        { id: 'yoga', name: 'ヨガ', targetMinutes: 20 },
        { id: 'stretch', name: 'ストレッチ', targetMinutes: 10 },
      ],
    )

    expect(missions).toHaveLength(3)
    expect(missions[0]).toMatchObject({ id: 'yoga', label: 'ヨガ 20分', done: true })
    expect(missions[1]).toMatchObject({
      id: 'stretch',
      label: 'ストレッチ 10分',
      done: false,
    })
    expect(missions[2]).toMatchObject({ id: 'record' })
  })

  it('運動をすべて消したら、消した運動はミッションに出ない', () => {
    // 空配列は「1 つも無い」という意味。既定の 3 種目に戻してはいけない。
    const missions = buildMissions(makeDayRecord('2026-08-03'), false, [])

    expect(missions).toHaveLength(1)
    expect(missions[0]).toMatchObject({ id: 'record' })
    for (const mission of missions) {
      expect(mission.label).not.toContain('ウォーキング')
      expect(mission.label).not.toContain('トランポリン')
      expect(mission.label).not.toContain('ダンベル')
    }
  })

  it('過去の記録では、その日の目標が使われる', () => {
    // 当時の目標は 30分。いまの設定が 20分 でも、表示は当時のまま。
    const missions = buildMissions(
      makeDayRecord('2026-08-01', {
        activityMinutes: { walking: 25 },
        activityTargets: { walking: 30 },
      }),
      true,
      [{ id: 'walking', name: 'ウォーキング', targetMinutes: 20 }],
    )

    expect(missions[0].label).toBe('ウォーキング 30分')
    expect(missions[0].done).toBe(false)
  })

  it('全部できたら COMPLETE', () => {
    const missions = buildMissions(
      makeDayRecord('2026-08-03', {
        walkingMinutes: 30,
        trampolineMinutes: 30,
        dumbbellMinutes: 30,
      }),
      true,
    )
    expect(isMissionComplete(missions)).toBe(true)
  })

  it('ダンベルだけ残っていても責める文言にはしない', () => {
    const missions = buildMissions(
      makeDayRecord('2026-08-03', { walkingMinutes: 30, trampolineMinutes: 30 }),
      true,
    )
    expect(isMissionComplete(missions)).toBe(false)
    for (const mission of missions) {
      for (const word of ['失敗', '未達成', 'サボ', 'できていません']) {
        expect(mission.label).not.toContain(word)
      }
    }
  })

  it('おやすみの日（運動の記録なし）は、運動のミッションを出さず「ゆっくり休む」にする', () => {
    const missions = buildMissions(makeDayRecord('2026-08-03', { isLightMode: true }), true)
    expect(missions).toHaveLength(2)
    expect(missions[0]).toEqual({ id: 'rest', label: 'ゆっくり休む', done: true })
    expect(missions[1].label).toBe('今日を記録する')
    // 休むと決めた日に「動く」「〇分」を並べない
    expect(missions.some((mission) => /動く|分/.test(mission.label))).toBe(false)
    expect(isMissionComplete(missions)).toBe(true)
  })

  it('おやすみを選んだあとに少し動いた日は、これまでどおり軽い内容にする', () => {
    const missions = buildMissions(
      makeDayRecord('2026-08-03', { isLightMode: true, walkingMinutes: 10 }),
      false,
    )
    expect(missions).toHaveLength(2)
    expect(missions[0].label).toBe('できる範囲で少し動く')
    expect(missions[0].done).toBe(true)
  })

  it('体調が悪い日も無理をさせない内容にする', () => {
    const missions = buildMissions(
      makeDayRecord('2026-08-03', { condition: 'unwell' }),
      false,
    )
    expect(missions.some((mission) => mission.label.includes('30分'))).toBe(false)
  })

  it('記録がまだ無い日でも表示できる', () => {
    const missions = buildMissions(null, false)
    expect(missions).toHaveLength(4)
    expect(missions.every((mission) => !mission.done)).toBe(true)
  })
})

describe('ランダム表示は seed で決まる（テスト可能）', () => {
  it('同じ seed なら同じ文言', () => {
    expect(getGreeting(3)).toBe(getGreeting(3))
    expect(getSaveConfirmation(7)).toBe(getSaveConfirmation(7))
  })

  it('seed が負でも壊れない', () => {
    expect(typeof getGreeting(-5)).toBe('string')
    expect(getGreeting(-5).length).toBeGreaterThan(0)
  })

  it('大きな seed でも壊れない', () => {
    expect(typeof getSaveConfirmation(Date.parse('2026-08-03'))).toBe('string')
  })
})

describe('文言全体に禁止表現が無いこと', () => {
  const allMessages = [
    ...Array.from({ length: 10 }, (_, i) => getGreeting(i)),
    ...Array.from({ length: 10 }, (_, i) => getSaveConfirmation(i)),
    ...Array.from({ length: 10 }, (_, i) => getComebackMessage(i)),
    ...[0, 1, 2, 3].map(getSweetsMessage),
    ...Object.values(ERROR_MESSAGES),
    ...Object.values(SUCCESS_MESSAGES),
    getRestDayMessage(),
  ]

  it('禁止された表現を含まない', () => {
    for (const message of allMessages) {
      for (const word of FORBIDDEN_WORDS) {
        expect(message).not.toContain(word)
      }
    }
  })

  it('エラー文言に技術的な単語を出さない', () => {
    for (const message of Object.values(ERROR_MESSAGES)) {
      for (const word of ['Error', 'error', 'null', 'undefined', 'HTTP', 'API']) {
        expect(message).not.toContain(word)
      }
    }
  })
})

describe('甘いものの文言', () => {
  it('仕様どおりの案内を返す', () => {
    expect(getSweetsMessage(0)).toBe('🍰 今週はあと2回楽しめます')
    expect(getSweetsMessage(1)).toBe('🍰 あと1回楽しめます')
    expect(getSweetsMessage(2)).toBe('🍰 今週分を上手に楽しめました')
  })

  it('目安を超えても責めず、次の週につなげる', () => {
    expect(getSweetsMessage(3)).toBe('今週は少し多めでした。来週また整えていきましょう')
    expect(getSweetsMessage(5)).toBe('今週は少し多めでした。来週また整えていきましょう')
  })
})
