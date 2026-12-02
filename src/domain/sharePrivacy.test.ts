/**
 * 共有テキストに、出してはいけないものが混ざらないための見張り。
 *
 * ── なぜ必要か ──────────────────────────────────
 * このアプリで健康の記録が端末の外へ出る道は **ここだけ**。
 * 「コピー」か「共有」を本人が押したときの、あの文章だけ。
 *
 * いまの文章は、達成した日数・甘いものの回数・ポイントしか含まない。
 * **体重・生理・体調・痛みのメモ・自由メモ・ニックネームは入っていない。**
 * これは意識してそうしてある。
 *
 * けれど、あとから「体重の変化も入れよう」と 1 行足すのは簡単で、
 * そのとき **誰も止められない**。共有した先は取り消せない。
 * だからここで固定する。
 *
 * ── 設計として大事なこと ────────────────────────
 * 共有する文章は、送る前に必ず画面に出して本人に見せている
 * （`ReportScreen`）。何が出ていくか分からないまま送らせない。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { describe, expect, it } from 'vitest'
import { buildShareText, buildWeeklyReport } from './report'
import { makeDayRecord } from '@/test/factories'
import type { DayRecord } from './types'

/** 体重・生理・体調・メモを **わざと全部入れた** 記録を作る */
function recordsWithSensitiveData(): DayRecord[] {
  return [
    makeDayRecord('2026-08-17', {
      walkingMinutes: 30,
      trampolineMinutes: 30,
      weight: 61.4,
      condition: 'unwell',
      hasPain: true,
      painNote: 'ひざが痛い',
      memo: '通院の予定あり',
    }),
    makeDayRecord('2026-08-18', {
      walkingMinutes: 30,
      dumbbellMinutes: 30,
      weight: 61.1,
      ateSweets: true,
      memo: '甘いものを少し',
    }),
    makeDayRecord('2026-08-19', {
      trampolineMinutes: 30,
      weight: 60.9,
      isLightMode: true,
      memo: '今日は軽めに',
    }),
  ]
}

const TRANSACTIONS = [
  { points: 10, targetDate: '2026-08-17' },
  { points: 10, targetDate: '2026-08-18' },
  { points: 10, targetDate: '2026-08-19' },
]

function buildText(options?: Parameters<typeof buildShareText>[1]): string {
  const records = recordsWithSensitiveData()
  const report = buildWeeklyReport(records, TRANSACTIONS, '2026-08-19', '2026-08-19')
  return buildShareText(report, options)
}

describe('共有テキストに個人的なものを入れない', () => {
  it('体重の数字が入らない', () => {
    const text = buildText()
    // 「61」「60」のような裸の整数までは見ない。
    // ポイント数がたまたまその値になったときに誤って落ちるため。
    for (const value of ['61.4', '61.1', '60.9']) {
      expect(text, `体重「${value}」が共有文に入っている`).not.toContain(value)
    }
    expect(text).not.toContain('kg')
    expect(text).not.toContain('体重')
    // 小数点つきの数字は、この文章にはひとつも出てこないはず
    expect(text, '小数が出ている（体重が混ざった可能性）').not.toMatch(/\d+\.\d/)
  })

  it('体調・痛みのメモが入らない', () => {
    const text = buildText()
    expect(text).not.toContain('ひざが痛い')
    expect(text).not.toContain('痛')
    expect(text).not.toContain('体調')
  })

  it('自由メモが入らない', () => {
    const text = buildText()
    expect(text).not.toContain('通院')
    expect(text).not.toContain('甘いものを少し')
    expect(text).not.toContain('今日は軽めに')
  })

  it('生理に関する言葉が入らない', () => {
    const text = buildText()
    for (const word of ['生理', '周期', 'period']) {
      expect(text, `「${word}」が共有文に入っている`).not.toContain(word)
    }
  })

  it('名前やニックネームが入らない', () => {
    const text = buildText()
    expect(text).not.toContain('さん')

    // 共有文を作る関数は、そもそも **名前を受け取らない** 作りにしてある。
    // 引数が増えていたら、何を渡すつもりなのかを疑うこと。
    expect(
      buildShareText.length,
      'buildShareText の引数が増えている。名前や体重を渡していないか確認すること',
    ).toBeLessThanOrEqual(2)
  })

  it('おやすみの日（以前のコンディション調整日）だったことも書かない', () => {
    // 「おやすみにした日」「軽めにした日」が分かると、体調を推測されてしまう
    const text = buildText()
    expect(text).not.toContain('軽め')
    expect(text).not.toContain('お休み')
    expect(text).not.toContain('休んだ')
    expect(text).not.toContain('おやすみ')
  })

  it('運動をせずにおやすみにした日があっても、そのことを書かない', () => {
    // 2026-12-01 から 🌿 は「おやすみの日」。運動 0 分のおやすみの日を入れて確かめる
    const records = [
      ...recordsWithSensitiveData(),
      makeDayRecord('2026-08-20', { isLightMode: true, condition: 'unwell' }),
    ]
    const report = buildWeeklyReport(records, TRANSACTIONS, '2026-08-17', '2026-08-20')
    expect(report.restDays).toBe(1)
    const text = buildShareText(report)
    for (const word of ['おやすみ', '休', '軽め', '体調', '🌿']) {
      expect(text, `「${word}」が共有文に入っている`).not.toContain(word)
    }
  })
})

describe('共有テキストに入れてよいもの', () => {
  it('達成した日数・甘いものの回数・ポイントは入る', () => {
    const text = buildText()
    expect(text).toContain('今週の健康チャレンジ')
    expect(text).toMatch(/ウォーキング：\d+\/7日/)
    expect(text).toMatch(/甘いもの：\d+\/\d+回/)
    expect(text).toMatch(/今週：\d+pt/)
  })

  it('目標の日は、本人が渡したときだけ入る', () => {
    // 既定では入らない
    expect(buildText()).not.toContain('健康診断')

    // 渡せば入る（画面で本人が見てから送る）
    const withGoal = buildText({ goalLine: '健康診断まであと42日！' })
    expect(withGoal).toContain('健康診断まであと42日！')
  })

  it('責める言い方をしない', () => {
    const text = buildText()
    for (const word of ['失敗', '未達成', 'サボ', 'ダメ', '足りません']) {
      expect(text, `「${word}」が共有文に入っている`).not.toContain(word)
    }
  })
})

describe('検査そのものが空振りしていないこと', () => {
  it('わざと入れた個人情報が、元の記録にはちゃんと入っている', () => {
    // ここが空だと、上の「入っていない」検査は何も証明しない
    const records = recordsWithSensitiveData()
    expect(records.some((r) => r.weight !== null)).toBe(true)
    expect(records.some((r) => r.memo.length > 0)).toBe(true)
    expect(records.some((r) => r.painNote.length > 0)).toBe(true)
    expect(records.some((r) => r.isLightMode)).toBe(true)
  })

  it('共有文そのものは空ではない', () => {
    expect(buildText().length).toBeGreaterThan(50)
  })
})
