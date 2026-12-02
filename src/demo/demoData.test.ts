/**
 * 審査用デモの架空データ（`demoData.ts`）の見張り。
 *
 * 守りたいこと:
 *   - 控えの読み込みと同じ検査（`validateBackup`）を通る形であること
 *   - 実在の人の記録に見えるもの（名前・メモ・体重・痛みの記入）を入れていないこと
 *   - いつ開いても「昨日・おとといと今日が空いている」こと（日付は開いた日から数える）
 *   - 開いた時点では「おかえりバッジ」が未獲得で、今日を記録すると初めて取れること（2026-12-01 の夜）
 *   - 1 人目と 2 人目の記録を混ぜないこと
 */

import { describe, expect, it } from 'vitest'
import { addDays, getDayOfWeek, startOfWeek } from '@/domain/date'
import { buildDefaultActivities } from '@/domain/activities'
import { MOUNTAINS, sumClimbedMeters } from '@/domain/climb'
import { validateBackup } from '@/data/repository'
import {
  buildDemoBackup,
  buildDemoSetup,
  chooseDemoClimbStart,
  DEMO_DAYS,
  DEMO_DISPLAY_NAME,
  DEMO_RECORD_COUNT,
  DEMO_STRETCH_ID,
} from './demoData'
import { detectComeback } from '@/domain/gamification'
import { countComebacks } from '@/domain/streak'
import { evaluateBadges } from '@/domain/badges'
import { buildExpectedTransactions } from '@/domain/points'
import type { DayRecord } from '@/domain/types'

const USER_ID = 'demo-user'
const TIMESTAMP = '2026-11-27T03:00:00.000Z'
const PROFILE = {
  id: USER_ID,
  displayName: DEMO_DISPLAY_NAME,
  createdAt: TIMESTAMP,
  updatedAt: TIMESTAMP,
}

function build(today: string) {
  return buildDemoBackup({
    profile: PROFILE,
    activities: buildDefaultActivities(USER_ID, TIMESTAMP),
    today,
    timestamp: TIMESTAMP,
  })
}

describe('審査用デモの架空データ', () => {
  const today = '2026-11-27'
  const backup = build(today)

  it('控えの読み込みと同じ検査を通る', () => {
    expect(validateBackup(backup).ok).toBe(true)
  })

  it('記録は 9 週間前から 3 日前まで。今日の記録は入れない', () => {
    const dates = backup.dayRecords.map((record) => record.date)
    expect(dates).not.toContain(today)
    expect(dates.every((date) => date < today && date >= addDays(today, -DEMO_DAYS))).toBe(true)
    // 63 日のうち、記録しなかったのは昨日とおとといの 2 日だけ（2026-12-01 の夜から）
    expect(DEMO_RECORD_COUNT).toBe(61)
    expect(backup.dayRecords).toHaveLength(DEMO_RECORD_COUNT)
    expect(new Set(dates).size).toBe(dates.length)
  })

  it('過去の休み明けは 0 回。開いた時点では、おかえりバッジはまだ取れていない', () => {
    // 過去に休んだ日は「おやすみ（🌿）を選んで記録した日」にしてあるので、続けている日に数える
    expect(countComebacks(backup.dayRecords, backup.activitySettings)).toBe(0)
    const earned = evaluateBadges({
      records: backup.dayRecords,
      today,
      goals: [],
      activities: backup.activitySettings,
    })
    expect(earned).not.toContain('welcomeBack')
    expect(earned).not.toContain('comebackThree')
  })

  it('どの曜日に開いても、今日ウォーキング 30分を記録すると、新しく取れるのはおかえりバッジ 1 つだけ。おかえりボーナス +5pt も付く', () => {
    for (let shift = 0; shift < 7; shift += 1) {
      const opened = addDays(today, shift)
      const seeded = build(opened)
      const activities = seeded.activitySettings
      const latest = seeded.dayRecords.at(-1)
      if (!latest) throw new Error('no records')
      // 審査の方がホームで「ウォーキング 30分」を押した状態
      const todayRecord: DayRecord = {
        ...latest,
        id: 'demo-day-today',
        date: opened,
        activityMinutes: Object.fromEntries(
          Object.keys(latest.activityMinutes ?? {}).map((id) => [id, id === 'walking' ? 30 : 0]),
        ),
        walkingMinutes: 30,
        trampolineMinutes: 0,
        dumbbellMinutes: 0,
        ateSweets: false,
        isLightMode: false,
      }
      const before = new Set(
        evaluateBadges({ records: seeded.dayRecords, today: opened, goals: [], activities }),
      )
      const after = evaluateBadges({
        records: [...seeded.dayRecords, todayRecord],
        today: opened,
        goals: [],
        activities,
      })
      expect(after.filter((badge) => !before.has(badge)), opened).toEqual(['welcomeBack'])

      const transactions = buildExpectedTransactions(
        [...seeded.dayRecords, todayRecord],
        opened,
        activities,
      )
      const todayRows = transactions.filter((row) => row.targetDate === opened)
      expect(
        todayRows.filter((row) => row.reason === 'returnBonus').map((row) => row.points),
        opened,
      ).toEqual([5])
      expect(
        todayRows.filter((row) => row.reason !== 'returnBonus').reduce((sum, row) => sum + row.points, 0),
        opened,
      ).toBe(10)
    }
  })

  it('昨日とおとといは休み。開いた最初の画面で「おかえり」が出る', () => {
    const dates = backup.dayRecords.map((record) => record.date)
    expect(dates).not.toContain(addDays(today, -1))
    expect(dates).not.toContain(addDays(today, -2))
    const comeback = detectComeback(backup.dayRecords, today, backup.activitySettings)
    expect(comeback).toEqual({ isComeback: true, daysAway: 3 })
  })

  it('実在の人の記録に見えるもの（メモ・体重・痛みの記入）を入れていない', () => {
    for (const record of backup.dayRecords) {
      expect(record.memo).toBe('')
      expect(record.painNote).toBe('')
      expect(record.hasPain).toBe(false)
      expect(record.weight).toBeNull()
      expect(record.id.startsWith('demo-')).toBe(true)
      expect(record.userId).toBe(USER_ID)
    }
    expect(buildDemoSetup(today).displayName).toBe(DEMO_DISPLAY_NAME)
    expect(DEMO_DISPLAY_NAME).toBe('サンプル')
  })

  it('プロフィールは初回設定のものをそのまま入れる。ポイント・バッジは入れない（アプリの計算に任せる）', () => {
    // プロフィールが無いと、読み込みは持ち主が分からず運動の設定を読み飛ばす
    expect(backup.profile).toEqual(PROFILE)
    expect(backup.pointTransactions).toEqual([])
    expect(backup.userBadges).toEqual([])
    expect(backup.climbChallenge).toBeNull()
  })

  it('本人が足した運動の例が 1 つあり、最初の 3 種目は残っている', () => {
    const ids = (backup.activitySettings ?? []).map((activity) => activity.id)
    expect(ids).toEqual(['walking', 'trampoline', 'dumbbell', DEMO_STRETCH_ID])
  })

  it('甘いものは、1 週だけ 3 回。ほかの週は 2 回まで', () => {
    const byWeek = new Map<string, number>()
    for (const record of backup.dayRecords) {
      const monday = startOfWeek(record.date)
      byWeek.set(monday, (byWeek.get(monday) ?? 0) + (record.ateSweets ? 1 : 0))
    }
    const counts = [...byWeek.values()]
    expect(counts.filter((count) => count === 3)).toHaveLength(1)
    expect(counts.every((count) => count <= 3)).toBe(true)
  })

  it('1 人目（母）の作業時間は、どの曜日に開いても 0 件（母はこの機能を使っていない）', () => {
    for (let shift = 0; shift < 7; shift += 1) {
      expect(build(addDays(today, shift)).workLogs ?? []).toEqual([])
    }
  })

  it('2 人目（開発者本人）の 4 項目は、2 人目の入れ物にだけ入る（作業時間もここ）', () => {
    const person = backup.personRecords ?? []
    expect(person).toHaveLength(14)
    for (const record of person) {
      expect(record.personId).toBe('son')
      expect(getDayOfWeek(record.date)).not.toBe(0)
      expect(record.date < today).toBe(true)
      expect(record.pushUps).toBeGreaterThan(0)
      expect(record.sitUps).toBeGreaterThan(0)
      expect(record.gripReps).toBeGreaterThan(0)
      // 平日は作業時間 8 時間、土曜は 0
      expect(record.workMinutes).toBe(getDayOfWeek(record.date) === 6 ? 0 : 480)
    }
    expect(person.some((record) => record.workMinutes > 0)).toBe(true)
  })

  it('いつ開いても同じ形になる（日付だけが開いた日に合わせてずれる）', () => {
    const later = build('2027-03-01')
    expect(later.dayRecords).toHaveLength(backup.dayRecords.length)
    expect(later.dayRecords.map((record) => record.date)).not.toContain('2027-03-01')
    // 最後の記録は 3 日前（2 月はうるう年でない 28 日まで）
    expect(later.dayRecords.at(-1)?.date).toBe('2027-02-26')
  })

  it('どの曜日に開いても、甘いもの 3 回の週がちょうど 1 つある', () => {
    for (let shift = 0; shift < 7; shift += 1) {
      const opened = addDays(today, shift)
      const byWeek = new Map<string, number>()
      for (const record of build(opened).dayRecords) {
        const monday = startOfWeek(record.date)
        byWeek.set(monday, (byWeek.get(monday) ?? 0) + (record.ateSweets ? 1 : 0))
      }
      const counts = [...byWeek.values()]
      expect(counts.filter((count) => count === 3), opened).toHaveLength(1)
      expect(Math.max(...counts), opened).toBe(3)
    }
  })
})

describe('登山を始めた日の決め方', () => {
  const today = '2026-11-27'
  const rokko = MOUNTAINS[0].elevation

  it('六甲山の山頂の少し手前になる、いちばん早い日を選ぶ', () => {
    // 毎日 25pt ずつの架空の履歴
    const transactions = Array.from({ length: 60 }, (_, index) => ({
      points: 25,
      targetDate: addDays(today, -(index + 1)),
    }))
    const start = chooseDemoClimbStart(transactions, today, rokko)
    const climbed = sumClimbedMeters(transactions, start)
    expect(rokko - climbed).toBeGreaterThanOrEqual(11)
    // 1 日早く始めていたら、あと 11m を切ってしまう
    expect(rokko - sumClimbedMeters(transactions, addDays(start, -1))).toBeLessThan(11)
  })

  it('ポイントが少なければ、いちばん古い日から始めたことにする（山頂は越えない）', () => {
    const transactions = [{ points: 10, targetDate: addDays(today, -3) }]
    const start = chooseDemoClimbStart(transactions, today, rokko)
    expect(sumClimbedMeters(transactions, start)).toBe(10)
  })
})
