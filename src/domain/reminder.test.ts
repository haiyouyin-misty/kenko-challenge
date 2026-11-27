/**
 * メールリマインドの決めごと（純粋関数）のテスト。
 * アプリとサーバーの両方が同じ関数を使うので、ここで決めたことが両方に効く。
 */

import { describe, expect, it } from 'vitest'
import {
  buildReminderMail,
  checkReminderEmail,
  checkReminderSchedule,
  decideReminder,
  describeReminderSlots,
  findDueSlot,
  isLocalDate,
  isStaleMarkerDate,
  listReminderSlots,
  nextRetryDelayMs,
  outboxKey,
  planMarkerUpserts,
  REMINDER_DEFAULT_SCHEDULE,
  reminderSendKey,
  reminderTimeOptions,
  sanitizeReminderName,
  shiftLocalDate,
  toZonedNow,
  type ReminderOutboxRow,
  type ReminderSchedule,
} from './reminder'
import { parseReminderApiOrigin } from '@/config/reminderOrigin'

const schedule = (overrides: Partial<ReminderSchedule> = {}): ReminderSchedule => ({
  ...REMINDER_DEFAULT_SCHEDULE,
  ...overrides,
})

describe('メールアドレスの形', () => {
  it('前後の空白を取り、ふつうの形なら通す', () => {
    expect(checkReminderEmail('  name@example.com ')).toEqual({ ok: true, value: 'name@example.com' })
    expect(checkReminderEmail('a.b+c@example.com').ok).toBe(true)
  })

  it('空・形がおかしい・区切り記号や改行が入ったものは断る', () => {
    for (const bad of [
      '',
      '   ',
      'name',
      'name@',
      '@example.com',
      'name@example',
      'a b@example.com',
      'a@example.com, b@example.com',
      'a@example.com\r\nBcc: b@example.com',
      '<a@example.com>',
      'a..b@example.com',
      `${'a'.repeat(250)}@example.com`,
      42,
      null,
    ]) {
      expect(checkReminderEmail(bad).ok, JSON.stringify(bad)).toBe(false)
    }
  })
})

describe('時間帯と間かく', () => {
  it('選べる時刻は 06:00〜23:30 の 30 分きざみ（深夜・早朝は選べない）', () => {
    const options = reminderTimeOptions()
    expect(options[0]).toBe(6 * 60)
    expect(options.at(-1)).toBe(23 * 60 + 30)
    expect(options.every((minutes) => minutes % 30 === 0)).toBe(true)
  })

  it('18:00〜22:00・2 時間ごと → 18:00・20:00・22:00', () => {
    expect(listReminderSlots(schedule())).toEqual([1080, 1200, 1320])
    expect(describeReminderSlots(schedule())).toBe('18:00・20:00・22:00')
  })

  it('最初と終わりが同じなら 1 回だけ', () => {
    expect(listReminderSlots(schedule({ startMinutes: 1200, endMinutes: 1200 }))).toEqual([1200])
  })

  it('おかしな値は断る（5 分ごと・深夜・終わりが先・6 回を超える・ほかのタイムゾーン）', () => {
    for (const bad of [
      { ...schedule(), intervalMinutes: 5 },
      { ...schedule(), startMinutes: 3 * 60 },
      { ...schedule(), startMinutes: 18 * 60 + 15 },
      { ...schedule(), startMinutes: 22 * 60, endMinutes: 18 * 60 },
      { ...schedule(), startMinutes: 6 * 60, endMinutes: 23 * 60, intervalMinutes: 60 },
      { ...schedule(), timeZone: 'UTC' },
      { ...schedule(), startMinutes: '18:00' },
      null,
    ]) {
      expect(checkReminderSchedule(bad).ok, JSON.stringify(bad)).toBe(false)
    }
    expect(checkReminderSchedule(schedule()).ok).toBe(true)
  })
})

describe('日本時間の「今日」と「いま何時か」', () => {
  it('UTC 14:59 は JST 同じ日の 23:59、UTC 15:00 は JST 次の日の 0:00', () => {
    expect(toZonedNow(new Date('2026-10-19T14:59:00Z'), 'Asia/Tokyo')).toEqual({
      localDate: '2026-10-19',
      minutes: 23 * 60 + 59,
    })
    expect(toZonedNow(new Date('2026-10-19T15:00:00Z'), 'Asia/Tokyo')).toEqual({
      localDate: '2026-10-20',
      minutes: 0,
    })
  })

  it('年末とうるう年', () => {
    expect(toZonedNow(new Date('2026-12-31T15:00:00Z'), 'Asia/Tokyo').localDate).toBe('2027-01-01')
    expect(toZonedNow(new Date('2028-02-28T15:30:00Z'), 'Asia/Tokyo').localDate).toBe('2028-02-29')
    expect(shiftLocalDate('2028-03-01', -1)).toBe('2028-02-29')
    expect(shiftLocalDate('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('日付の形を確かめる（2 月 30 日などは断る）', () => {
    expect(isLocalDate('2026-10-19')).toBe(true)
    expect(isLocalDate('2026-02-30')).toBe(false)
    expect(isLocalDate('2026-10-19T00:00')).toBe(false)
  })
})

describe('送るかどうか', () => {
  const now = (minutes: number) => ({ localDate: '2026-10-19', minutes })

  it('予定の時刻を過ぎて 45 分までなら、その時刻のぶん', () => {
    expect(findDueSlot(schedule(), 17 * 60 + 59)).toBeNull()
    expect(findDueSlot(schedule(), 18 * 60)).toBe(1080)
    expect(findDueSlot(schedule(), 18 * 60 + 45)).toBe(1080)
    expect(findDueSlot(schedule(), 18 * 60 + 46)).toBeNull()
    expect(findDueSlot(schedule(), 20 * 60 + 15)).toBe(1200)
    expect(findDueSlot(schedule(), 23 * 60 + 30)).toBeNull()
  })

  it('記録していれば送らない', () => {
    expect(
      decideReminder({ schedule: schedule(), now: now(1080), recorded: true, handledSlots: [], lastSentMinutes: null }),
    ).toEqual({ send: false, reason: 'recorded' })
  })

  it('記録していなければ送る。同じ時刻のぶんは 2 回送らない', () => {
    expect(
      decideReminder({ schedule: schedule(), now: now(1080), recorded: false, handledSlots: [], lastSentMinutes: null }),
    ).toEqual({ send: true, slot: 1080 })
    expect(
      decideReminder({ schedule: schedule(), now: now(1095), recorded: false, handledSlots: [1080], lastSentMinutes: 1080 }),
    ).toEqual({ send: false, reason: 'already-sent' })
  })

  it('前のリマインドから 50 分たっていなければ送らない', () => {
    expect(
      decideReminder({
        schedule: schedule({ startMinutes: 1110 }),
        now: now(1110),
        recorded: false,
        handledSlots: [],
        lastSentMinutes: 1080,
      }),
    ).toEqual({ send: false, reason: 'too-soon' })
  })

  it('同じメールを見分ける鍵は、端末・人・日付・時刻で決まる', () => {
    expect(reminderSendKey('abc', 'mother', '2026-10-19', 1080)).toBe('abc:mother:2026-10-19:1080')
    expect(reminderSendKey('abc', 'son', '2026-10-19', 1080)).not.toBe(
      reminderSendKey('abc', 'mother', '2026-10-19', 1080),
    )
  })
})

describe('「記録した」の目印（アプリが送るもの）', () => {
  const row = (overrides: Partial<ReminderOutboxRow>): ReminderOutboxRow => ({
    key: outboxKey('mother', '2026-10-19'),
    personId: 'mother',
    localDate: '2026-10-19',
    recorded: true,
    synced: true,
    attempts: 0,
    nextAttemptAt: 0,
    ...overrides,
  })

  it('リマインドが OFF の人のぶんは、記録していても何も作らない', () => {
    expect(
      planMarkerUpserts({
        today: '2026-10-19',
        persons: [{ personId: 'mother', enabled: false, recordedToday: true }],
        outbox: [],
      }),
    ).toEqual([])
  })

  it('記録していない日は、何も送らない（「まだです」をわざわざ知らせない）', () => {
    expect(
      planMarkerUpserts({
        today: '2026-10-19',
        persons: [{ personId: 'mother', enabled: true, recordedToday: false }],
        outbox: [],
      }),
    ).toEqual([])
  })

  it('記録したら、その人のぶんだけ「記録した」を作る（もう 1 人には作らない）', () => {
    const upserts = planMarkerUpserts({
      today: '2026-10-19',
      persons: [
        { personId: 'mother', enabled: true, recordedToday: true },
        { personId: 'son', enabled: true, recordedToday: false },
      ],
      outbox: [],
    })
    expect(upserts).toEqual([row({ synced: false })])
    // 送るのは「だれ・何日・記録したか」だけ（控えの管理用の欄を除けば）
    const { key: _key, synced: _synced, attempts: _a, nextAttemptAt: _n, ...marker } = upserts[0]!
    expect(Object.keys(marker).sort()).toEqual(['localDate', 'personId', 'recorded'])
  })

  it('すでに送った状態と同じなら、作り直さない', () => {
    expect(
      planMarkerUpserts({
        today: '2026-10-19',
        persons: [{ personId: 'mother', enabled: true, recordedToday: true }],
        outbox: [row({})],
      }),
    ).toEqual([])
  })

  it('送ったあとに記録が消えたら「記録なし」に直す', () => {
    expect(
      planMarkerUpserts({
        today: '2026-10-19',
        persons: [{ personId: 'mother', enabled: true, recordedToday: false }],
        outbox: [row({})],
      }),
    ).toEqual([row({ recorded: false, synced: false })])
  })

  it('前の日の目印を、次の日へ持ち越さない', () => {
    expect(
      planMarkerUpserts({
        today: '2026-10-20',
        persons: [{ personId: 'mother', enabled: true, recordedToday: false }],
        outbox: [row({})],
      }),
    ).toEqual([])
    expect(isStaleMarkerDate('2026-10-18', '2026-10-20')).toBe(true)
    expect(isStaleMarkerDate('2026-10-19', '2026-10-20')).toBe(false)
  })

  it('送り直しの待ち時間は 1 分・2 分・4 分…で、30 分を超えない', () => {
    expect([0, 1, 2, 3, 10].map(nextRetryDelayMs)).toEqual([60_000, 120_000, 240_000, 480_000, 1_800_000])
  })
})

describe('メールの文面', () => {
  const FORBIDDEN = ['サボ', 'してください！', '途切れ', '達成できません', '失敗', '未達成', '忘れ']

  it('宛名・止め方が入り、責める言い方は入らない', () => {
    for (const kind of ['reminder', 'test', 'confirm'] as const) {
      for (const personId of ['mother', 'son'] as const) {
        const mail = buildReminderMail({
          kind,
          personId,
          displayName: 'テスト花子',
          stopUrl: 'STOP-LINK',
          confirmUrl: 'CONFIRM-LINK',
        })
        expect(mail.text.startsWith('テスト花子さん')).toBe(true)
        for (const word of FORBIDDEN) expect(mail.subject + mail.text).not.toContain(word)
        if (kind === 'confirm') expect(mail.text).toContain('CONFIRM-LINK')
        else expect(mail.text).toContain('STOP-LINK')
      }
    }
  })

  it('息子さんあては 4 項目に触れ、母さんあては体調を気づかう', () => {
    const son = buildReminderMail({ kind: 'reminder', personId: 'son', displayName: 'テスト太郎' })
    const mother = buildReminderMail({ kind: 'reminder', personId: 'mother', displayName: 'テスト花子' })
    expect(son.text).toContain('腕立て伏せ・腹筋・握力トレーニング・作業時間')
    expect(mother.text).toContain('無理せずお休みしても大丈夫です')
  })

  it('宛名から改行や山かっこを取り除く（メールのヘッダーや HTML に混ざらない）', () => {
    expect(sanitizeReminderName('花子\r\nBcc: x', '母')).toBe('花子Bcc: x')
    expect(sanitizeReminderName('<b>花子</b>', '母')).toBe('b花子/b')
    expect(sanitizeReminderName('   ', '母')).toBe('母')
    expect(sanitizeReminderName('あ'.repeat(40), '母')).toBe('あ'.repeat(20))
  })
})

describe('サーバーの場所（ビルドの設定）', () => {
  it('https のオリジンだけを受け付ける（開発用にこの PC の中の http は可）', () => {
    expect(parseReminderApiOrigin('https://reminder.example.com')).toBe('https://reminder.example.com')
    expect(parseReminderApiOrigin('https://reminder.example.com/')).toBe('https://reminder.example.com')
    expect(parseReminderApiOrigin('http://localhost:8787')).toBe('http://localhost:8787')
    for (const bad of [
      '',
      undefined,
      'http://reminder.example.com',
      'https://reminder.example.com/v1',
      'https://user:pass@example.com',
      'https://reminder.example.com?x=1',
      'javascript:alert(1)',
      '*',
    ]) {
      expect(parseReminderApiOrigin(bad), String(bad)).toBeNull()
    }
  })
})
