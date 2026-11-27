// @vitest-environment node
/**
 * 定期実行（Cron）のテスト。依頼の §37〜§43 にあたる。
 *
 * サーバーの本物のコードと本物の SQL（Node の SQLite）で確かめる。
 * 時刻はすべて JST で書き、UTC に直して渡す（Cron は UTC で動くため）。
 */

import { describe, expect, it } from 'vitest'
import { createTestServer, jst } from './helpers.ts'

const MOTHER_MAIL = 'mother-test@example.com'
const SON_MAIL = 'son-test@example.com'

/** from〜to（JST）を 15 分ごとに定期実行し、そのたびに送ったメールの時刻を集める */
async function runDay(
  server: ReturnType<typeof createTestServer>,
  date: string,
  from = '17:00',
  to = '23:59',
): Promise<void> {
  const [fromH, fromM] = from.split(':').map(Number) as [number, number]
  const [toH, toM] = to.split(':').map(Number) as [number, number]
  for (let minutes = fromH * 60 + fromM; minutes <= toH * 60 + toM; minutes += 15) {
    const clock = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
    await server.cron(jst(`${date} ${clock}`))
  }
}

describe('【§37】1 人目（母）', () => {
  it('今日まだ記録していなくて、時刻になったら送る', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')

    await server.cron(jst('2026-10-19 17:45'))
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(0)

    await server.cron(jst('2026-10-19 18:00'))
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(1)
    expect(server.sentTo(MOTHER_MAIL)[0]!.subject).toBe('健康チャレンジ：今日の記録のお知らせ')
  })

  it('記録していれば送らない（17:50 に記録 → 18:00 は送らない）', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')

    server.setNow(jst('2026-10-19 17:50'))
    expect((await server.marker(device, 'mother', '2026-10-19', true)).status).toBe(204)

    await runDay(server, '2026-10-19')
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(0)
  })

  it('【§13】リマインドのあとに記録したら、次からは送らない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')

    await server.cron(jst('2026-10-19 18:00'))
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(1)

    server.setNow(jst('2026-10-19 18:30'))
    await server.marker(device, 'mother', '2026-10-19', true)

    await runDay(server, '2026-10-19', '18:15', '23:59')
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(1)
  })

  it('【§14】記録しないままなら、18:00・20:00・22:00 の 3 回で終わる', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')

    const times: string[] = []
    for (let minutes = 17 * 60; minutes <= 23 * 60 + 45; minutes += 15) {
      const clock = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
      const before = server.outbox.length
      await server.cron(jst(`2026-10-19 ${clock}`))
      if (server.outbox.length > before) times.push(clock)
    }
    expect(times).toEqual(['18:00', '20:00', '22:00'])
  })
})

describe('【§38】2 人目（息子）', () => {
  it('今日まだ記録していなければ送る。記録したら送らない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'son', { startMinutes: 20 * 60, endMinutes: 23 * 60, intervalMinutes: 180 })

    await server.cron(jst('2026-10-19 20:00'))
    expect(server.sentTo(SON_MAIL)).toHaveLength(1)
    expect(server.sentTo(SON_MAIL)[0]!.text).toContain('腕立て伏せ・腹筋・握力トレーニング・作業時間')

    // 腕立てなどを保存した → 目印
    server.setNow(jst('2026-10-19 21:00'))
    await server.marker(device, 'son', '2026-10-19', true)
    await server.cron(jst('2026-10-19 23:00'))
    expect(server.sentTo(SON_MAIL)).toHaveLength(1)
  })
})

describe('【§39 / §28】1 人目と 2 人目は混ざらない', () => {
  it('母が記録・息子が未記録 → 母には送らず、息子にだけ送る', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother', { startMinutes: 19 * 60, endMinutes: 19 * 60 })
    await server.activate(device, 'son', { startMinutes: 19 * 60, endMinutes: 19 * 60 })

    server.setNow(jst('2026-10-19 18:00'))
    await server.marker(device, 'mother', '2026-10-19', true)
    await server.cron(jst('2026-10-19 19:00'))

    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(0)
    expect(server.sentTo(SON_MAIL)).toHaveLength(1)
  })

  it('息子が記録・母が未記録 → 逆になる', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother', { startMinutes: 19 * 60, endMinutes: 19 * 60 })
    await server.activate(device, 'son', { startMinutes: 19 * 60, endMinutes: 19 * 60 })

    server.setNow(jst('2026-10-19 18:00'))
    await server.marker(device, 'son', '2026-10-19', true)
    await server.cron(jst('2026-10-19 19:00'))

    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(1)
    expect(server.sentTo(SON_MAIL)).toHaveLength(0)
  })

  it('ほかの端末の目印も使わない', async () => {
    const server = createTestServer()
    const mine = await server.newDevice()
    const other = await server.newDevice()
    await server.activate(mine, 'mother', { startMinutes: 19 * 60, endMinutes: 19 * 60 })

    server.setNow(jst('2026-10-19 18:00'))
    await server.marker(other, 'mother', '2026-10-19', true)
    await server.cron(jst('2026-10-19 19:00'))
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(1)
  })
})

describe('【§40】人ごとに別の時間帯と間かく', () => {
  it('母 18:00〜22:00・2 時間ごと / 息子 19:00〜23:00・3 時間ごと', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')
    await server.activate(device, 'son', {
      startMinutes: 19 * 60,
      endMinutes: 23 * 60,
      intervalMinutes: 180,
    })

    const motherTimes: string[] = []
    const sonTimes: string[] = []
    for (let minutes = 17 * 60; minutes <= 23 * 60 + 45; minutes += 15) {
      const clock = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
      const mother = server.sentTo(MOTHER_MAIL).length
      const son = server.sentTo(SON_MAIL).length
      await server.cron(jst(`2026-10-19 ${clock}`))
      if (server.sentTo(MOTHER_MAIL).length > mother) motherTimes.push(clock)
      if (server.sentTo(SON_MAIL).length > son) sonTimes.push(clock)
    }
    expect(motherTimes).toEqual(['18:00', '20:00', '22:00'])
    expect(sonTimes).toEqual(['19:00', '22:00'])
  })
})

describe('【§41 / §27】同じメールを 2 通送らない', () => {
  it('同じ時刻に定期実行が 2 回走っても 1 通', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')

    await server.cron(jst('2026-10-19 18:00'))
    await server.cron(jst('2026-10-19 18:00'))
    await server.cron(jst('2026-10-19 18:15'))
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(1)
  })

  it('同時に走っても 1 通', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')
    server.setNow(jst('2026-10-19 18:00'))

    await Promise.all([server.cron(), server.cron(), server.cron()])
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(1)
  })

  it('途中で時間帯を変えても、前のリマインドから 50 分は空ける', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')
    await server.cron(jst('2026-10-19 18:00'))

    // 18:10 に「18:30 から」へ変えた（同じアドレスなので確認し直しは無い）
    server.setNow(jst('2026-10-19 18:10'))
    await server.call('PUT', '/v1/people/mother', {
      device,
      body: {
        displayName: 'テスト花子',
        email: MOTHER_MAIL,
        startMinutes: 18 * 60 + 30,
        endMinutes: 22 * 60,
        intervalMinutes: 120,
        timeZone: 'Asia/Tokyo',
      },
    })
    await server.cron(jst('2026-10-19 18:30'))
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(1)
  })
})

describe('【§15】日付の切り替わり（JST）', () => {
  it('前の日の「記録した」を、次の日へ持ち越さない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')

    server.setNow(jst('2026-10-19 17:00'))
    await server.marker(device, 'mother', '2026-10-19', true)
    await runDay(server, '2026-10-19')
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(0)

    await server.cron(jst('2026-10-20 18:00'))
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(1)
  })

  it('UTC では前の日でも、JST で次の日なら次の日として数える（10/19 の記録を 10/20 扱いにしない）', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    // 早朝ではなく、日付の境目そのものを見る: 23:30 だけ送る設定
    await server.activate(device, 'mother', { startMinutes: 23 * 60 + 30, endMinutes: 23 * 60 + 30 })

    // JST 10/19 23:00（UTC 10/19 14:00）に 10/19 の記録
    server.setNow('2026-10-19T14:00:00.000Z')
    await server.marker(device, 'mother', '2026-10-19', true)

    // JST 10/19 23:30（UTC 10/19 14:30）→ 記録済みなので送らない
    await server.cron('2026-10-19T14:30:00.000Z')
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(0)

    // JST 10/20 23:30（UTC 10/20 14:30）→ 10/20 は未記録なので送る
    await server.cron('2026-10-20T14:30:00.000Z')
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(1)
  })

  it('年末・うるう年の境目でも日付がずれない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother', { startMinutes: 18 * 60, endMinutes: 18 * 60 })

    for (const date of ['2026-12-31', '2027-01-01', '2028-02-28', '2028-02-29', '2028-03-01']) {
      server.setNow(jst(`${date} 12:00`))
      await server.marker(device, 'mother', date, true)
      await server.cron(jst(`${date} 18:00`))
    }
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(0)
  })
})

describe('送らないとき', () => {
  it('確認メールのボタンを押していない送り先には送らない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.call('PUT', '/v1/people/mother', {
      device,
      body: {
        displayName: 'テスト花子',
        email: MOTHER_MAIL,
        startMinutes: 18 * 60,
        endMinutes: 22 * 60,
        intervalMinutes: 120,
        timeZone: 'Asia/Tokyo',
      },
    })
    server.outbox.length = 0
    await runDay(server, '2026-10-19')
    expect(server.outbox).toHaveLength(0)
  })

  it('予定から大きく遅れたら送らない（深夜にまとめて届かない）', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother', { startMinutes: 22 * 60, endMinutes: 22 * 60 })
    // 22:00〜22:45 の定期実行が止まっていて、23:00 に初めて動いた
    await server.cron(jst('2026-10-19 23:00'))
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(0)
  })

  it('30 日以上連絡の無い端末には送らない（なくした端末など）', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')

    await server.cron(jst('2026-11-25 18:00'))
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(0)
  })

  it('サービス全体の 1 日の上限を超えたら送らない', async () => {
    const server = createTestServer({ MAX_EMAILS_PER_DAY: '3' })
    const device = await server.newDevice()
    // 確認メールで 2 通使う
    await server.activate(device, 'mother', { startMinutes: 18 * 60, endMinutes: 21 * 60, intervalMinutes: 60 })
    await server.activate(device, 'son', { startMinutes: 18 * 60, endMinutes: 21 * 60, intervalMinutes: 60 })
    await runDay(server, '2026-10-19')
    expect(server.outbox.length).toBe(1)
  })
})

describe('【§43】メールが送れないとき', () => {
  it('一時的に送れなければ、時間内にやり直す（最大 3 回）。落ちない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother', { startMinutes: 18 * 60, endMinutes: 18 * 60 })

    server.setMailMode('temporary-failure')
    const first = await server.cron(jst('2026-10-19 18:00'))
    expect(first).toEqual({ sent: 0, failed: 1 })

    server.setMailMode('ok')
    await server.cron(jst('2026-10-19 18:15'))
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(1)

    // 送れたあとは、もう送らない
    await server.cron(jst('2026-10-19 18:30'))
    expect(server.sentTo(MOTHER_MAIL)).toHaveLength(1)
  })

  it('ずっと送れなくても、やり直しは 3 回まで', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother', { startMinutes: 18 * 60, endMinutes: 18 * 60 })
    server.setMailMode('temporary-failure')

    let failures = 0
    for (const clock of ['18:00', '18:15', '18:30', '18:45']) {
      failures += (await server.cron(jst(`2026-10-19 ${clock}`))).failed
    }
    expect(failures).toBe(3)
  })

  it('やり直しても届かない失敗は、やり直さない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother', { startMinutes: 18 * 60, endMinutes: 18 * 60 })
    server.setMailMode('permanent-failure')

    let failures = 0
    for (const clock of ['18:00', '18:15', '18:30']) {
      failures += (await server.cron(jst(`2026-10-19 ${clock}`))).failed
    }
    expect(failures).toBe(1)
  })

  it('送り方が未設定なら、何も送らない（例外で止まらない）', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother', { startMinutes: 18 * 60, endMinutes: 18 * 60 })

    const { runScheduled } = await import('../src/cron.ts')
    const { createMailProvider } = await import('../src/email.ts')
    const unconfigured = createMailProvider({ DB: server.db })
    const result = await runScheduled(server.env, new Date(jst('2026-10-19 18:00')), unconfigured)
    expect(result).toEqual({ sent: 0, failed: 1 })
  })
})

describe('片付け（データを持ちすぎない）', () => {
  it('古い目印と送った控えは消える', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')

    server.setNow(jst('2026-10-19 12:00'))
    await server.marker(device, 'mother', '2026-10-19', true)
    await server.cron(jst('2026-10-19 18:00'))

    await server.cron(jst('2026-10-24 12:00'))
    const markers = server.db.raw.prepare('SELECT * FROM recorded_markers').all()
    const sends = server.db.raw.prepare('SELECT * FROM reminder_sends').all()
    expect(markers).toEqual([])
    expect(sends).toEqual([])
  })
})
