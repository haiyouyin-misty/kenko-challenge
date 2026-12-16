/**
 * 休むことを優先する日は、どの画面にも運動へ誘う言葉を並べない（2026-12-16）。
 *
 * ── 何が食い違っていたか ────────────────────────
 * 体調が悪い日に「今日は体調を優先しましょう」と伝えながら、
 * 同じ画面のミッションに「できる範囲で少し動く」、
 * 目標のカードに「今日から少しずつ始めましょう」が並んでいた。
 *
 * ── いまの形 ────────────────────────────────────
 * 「少し疲れた」「体調が悪い」「痛みがある」「今日はおやすみ」の日は、
 * まだ運動の記録が無いあいだ、ミッションを「ゆっくり休む」にして、誘う言葉を出さない。
 * 入力は止めない。動いた日は、動いたことを認める。ふだんの日の言葉は変えない。
 *
 * ポイント・バッジ・おかえりボーナスの計算は変えていない。使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME } from '@/data/db'
import { localRepository } from '@/data/localRepository'
import { todayJst } from '@/domain/date'
import { createEmptyDayRecordInput, type DayRecordInput } from '@/domain/types'

/** 運動へ誘う言葉 */
const INVITING = ['してみませんか', '少しずつ始めましょう', '少し動く']

let userId = ''

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  userId = (
    await localRepository.setupNewUser({
      displayName: 'テスト花子',
      periodTrackingEnabled: false,
      createDefaultRewards: false,
      goal: { title: '架空の検診', date: '2026-10-01', type: 'healthCheckup' },
    })
  ).id
})

afterEach(async () => {
  await closeDB()
})

const saveToday = (values: Partial<DayRecordInput>) =>
  localRepository.saveDayRecord(userId, {
    ...createEmptyDayRecordInput(todayJst()),
    ...values,
  })

/** 画面を開いて、出ている文字をすべて返す */
async function textOf(path: string, ready: RegExp): Promise<string> {
  window.history.pushState({}, '', path)
  const view = render(<App />)
  await screen.findAllByText(ready)
  const text = document.body.textContent ?? ''
  view.unmount()
  return text
}

const home = () => textOf('/', /テスト花子さん/)
const goals = () => textOf('/goals', /架空の検診まで/)
const record = () => textOf('/record', /今日の記録/)

describe('休むことを優先する日で、まだ運動の記録が無いとき', () => {
  it.each<[string, Partial<DayRecordInput>]>([
    ['少し疲れた', { condition: 'tired' }],
    ['体調が悪い', { condition: 'unwell' }],
    ['痛みがある', { hasPain: true }],
    ['体調は良いが、痛みがある', { condition: 'good', hasPain: true }],
    ['今日はおやすみ', { isLightMode: true }],
  ])('%s: どの画面でも誘わず、休んでよいと伝える', async (_name, values) => {
    await saveToday(values)
    const texts = { ホーム: await home(), 目標: await goals(), くわしい記録: await record() }
    for (const [screenName, text] of Object.entries(texts)) {
      for (const phrase of INVITING) {
        expect(text, `${screenName}に「${phrase}」が出ている`).not.toContain(phrase)
      }
    }
    const rest = '架空の検診まで あと43日。今日は休んで大丈夫です'
    expect(texts.ホーム).toContain('ゆっくり休む')
    expect(texts.ホーム).toContain(rest)
    expect(texts.目標).toContain(rest)
  })
})

it('体調が悪くても動いた日は、動いたことを認める', async () => {
  await saveToday({ condition: 'unwell', activityMinutes: { walking: 10 } })
  const text = await home()
  expect(text).toContain('10分 動けました。今日は無理をしないでください')
  expect(text).toContain('できる範囲で少し動く')
  expect(text).not.toContain('してみませんか')
})

describe('ふだんの体調の日は、これまでどおり', () => {
  it.each<[string, Partial<DayRecordInput> | null]>([
    ['まだ記録していない', null],
    ['普通', { condition: 'normal' }],
    ['良い', { condition: 'good' }],
  ])('%s', async (_name, values) => {
    if (values) await saveToday(values)
    const text = await home()
    expect(text).toContain('10分だけでも ウォーキングしてみませんか？')
    expect(text).toContain('架空の検診まで あと43日。今日から少しずつ始めましょう')
    expect(text).not.toContain('ゆっくり休む')
  })
})

describe('目標の画面の「積み重ねた日」は、ホームと同じ数え方', () => {
  it('あとから足した運動だけをした日も入る', async () => {
    const added = await localRepository.addActivity(userId, {
      name: '架空のヨガ',
      targetMinutes: 10,
    })
    await saveToday({ activityMinutes: { [added.id]: 10 } })
    const line = '架空の検診まで あと43日。ここまで1日 積み重ねています'
    expect(await home()).toContain(line)
    expect(await goals()).toContain(line)
  })
})
