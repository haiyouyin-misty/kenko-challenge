// @vitest-environment node
/**
 * サーバーの入口のテスト（守り・確認メール・停止・削除・健康データを受け取らないこと）。
 * 依頼の §19〜§25・§36・§46 にあたる。
 */

import { describe, expect, it } from 'vitest'
import { createHandler } from '../src/index.ts'
import { APP_ORIGIN, createTestServer, jst, linkFrom, PUBLIC_ORIGIN, scheduleBody } from './helpers.ts'

const MOTHER_MAIL = 'mother-test@example.com'

/** サーバーに残っている全部の行（中身の確認用） */
function dump(server: ReturnType<typeof createTestServer>) {
  const tables = ['installations', 'reminder_configs', 'recorded_markers', 'reminder_sends']
  return Object.fromEntries(
    tables.map((table) => [table, server.db.raw.prepare(`SELECT * FROM ${table}`).all()]),
  )
}

describe('【§2 / §30】サーバーは健康データを受け取らない・持たない', () => {
  it('表の列に、健康の記録にあたるものが 1 つも無い', () => {
    const server = createTestServer()
    const allowed = new Set([
      'id', 'secret_hash', 'created_at', 'last_seen_at',
      'installation_id', 'person_id', 'display_name', 'email', 'status',
      'start_minutes', 'end_minutes', 'interval_minutes', 'time_zone',
      'confirm_token_hash', 'confirm_expires_at', 'stop_token', 'updated_at',
      'local_date', 'recorded', 'slot_minutes', 'attempts', 'sent_minutes',
      'bucket', 'day', 'count',
    ])
    const tables = server.db.raw
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as { name: string }[]
    expect(tables.map((t) => t.name).sort()).toEqual([
      'installations',
      'rate_counters',
      'recorded_markers',
      'reminder_configs',
      'reminder_sends',
    ])
    for (const { name } of tables) {
      const columns = server.db.raw.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]
      for (const column of columns) {
        expect(allowed.has(column.name), `${name}.${column.name}`).toBe(true)
      }
    }
  })

  it('目印に決めた欄以外（腕立ての回数など）が付いていたら、まるごと断って何も残さない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'son')

    for (const extra of [
      { pushUps: 30 },
      { workMinutes: 420 },
      { weight: 60 },
      { memo: 'テスト' },
      { points: 10 },
    ]) {
      const response = await server.call('PUT', '/v1/markers', {
        device,
        body: { personId: 'son', localDate: '2026-10-19', recorded: true, ...extra },
      })
      expect(response.status, JSON.stringify(extra)).toBe(400)
    }
    expect(dump(server).recorded_markers).toEqual([])
  })

  it('設定にも、決めた欄以外は付けられない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    const response = await server.call('PUT', '/v1/people/mother', {
      device,
      body: { ...scheduleBody(), condition: 'bad' },
    })
    expect(response.status).toBe(400)
    expect(dump(server).reminder_configs).toEqual([])
  })

  it('大きすぎる中身は読まない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    const response = await server.call('PUT', '/v1/markers', {
      device,
      rawBody: JSON.stringify({ personId: 'son', localDate: '2026-10-19', recorded: true, x: 'あ'.repeat(3000) }),
    })
    expect(response.status).toBe(400)
  })

  it('目印として残るのは「だれが・何日に・記録したか」だけ', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')
    await server.marker(device, 'mother', '2026-10-19', true)
    const rows = dump(server).recorded_markers as Record<string, unknown>[]
    expect(rows).toHaveLength(1)
    expect(Object.keys(rows[0]!).sort()).toEqual([
      'installation_id',
      'local_date',
      'person_id',
      'recorded',
      'updated_at',
    ])
  })

  it('リマインドを使っていない人の目印は持たない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    expect((await server.marker(device, 'son', '2026-10-19', true)).status).toBe(204)
    expect(dump(server).recorded_markers).toEqual([])
  })

  it('昨日より前・明日より後の目印は持たない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')
    await server.marker(device, 'mother', '2026-10-10', true)
    await server.marker(device, 'mother', '2026-10-25', true)
    expect(dump(server).recorded_markers).toEqual([])
  })

  it('同じ目印を何度送っても 1 行（やり直しても安全）', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')
    for (let i = 0; i < 5; i += 1) await server.marker(device, 'mother', '2026-10-19', true)
    expect(dump(server).recorded_markers).toHaveLength(1)
  })
})

describe('【§24】合言葉と配信元', () => {
  it('合言葉が無い・違う呼び出しは断る', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    expect((await server.call('GET', '/v1/people/mother')).status).toBe(401)
    expect(
      (await server.call('GET', '/v1/people/mother', { device: { id: device.id, secret: 'f'.repeat(64) } }))
        .status,
    ).toBe(401)
    expect(
      (await server.call('GET', '/v1/people/mother', { device: { id: 'f'.repeat(32), secret: device.secret } }))
        .status,
    ).toBe(401)
  })

  it('ほかの端末の設定は見えない・変えられない', async () => {
    const server = createTestServer()
    const mine = await server.newDevice()
    const other = await server.newDevice()
    await server.activate(mine, 'mother')

    const seen = await server.call('GET', '/v1/people/mother', { device: other })
    expect(await seen.json()).toEqual({ status: 'none' })
    await server.call('DELETE', '/v1/people/mother', { device: other })
    const mineAfter = await server.call('GET', '/v1/people/mother', { device: mine })
    expect(await mineAfter.json()).toEqual({ status: 'active' })
  })

  it('同じ端末の id で、違う合言葉は登録し直せない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    const again = await server.call('POST', '/v1/installations', {
      body: { installationId: device.id, secret: 'e'.repeat(64) },
    })
    expect(again.status).toBe(409)
  })

  it('アプリ以外の配信元のブラウザからは断る（CORS も付けない）', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    const response = await server.call('GET', '/v1/people/mother', {
      device,
      origin: 'https://evil.example.net',
    })
    expect(response.status).toBe(403)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('アプリの配信元には CORS を返す（クッキーは使わない）', async () => {
    const server = createTestServer()
    const preflight = await server.call('OPTIONS', '/v1/markers')
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN)
    expect(preflight.headers.get('Access-Control-Allow-Credentials')).toBeNull()
  })

  it('知らない人 id は受け付けない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    expect((await server.call('GET', '/v1/people/father', { device })).status).toBe(404)
    expect(
      (
        await server.call('PUT', '/v1/markers', {
          device,
          body: { personId: 'father', localDate: '2026-10-19', recorded: true },
        })
      ).status,
    ).toBe(400)
  })

  it('登録できる端末の数には上限がある', async () => {
    const server = createTestServer({ MAX_INSTALLATIONS: '2' })
    await server.newDevice()
    await server.newDevice()
    const third = await server.call('POST', '/v1/installations', {
      body: { installationId: 'c'.repeat(32), secret: 'd'.repeat(64) },
    })
    expect(third.status).toBe(503)
  })

  it('返事に中身の詳しい理由（例外の文字列など）を出さない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    const response = await server.call('PUT', '/v1/markers', { device, rawBody: '{not json' })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'bad_request' })
  })
})

describe('【§20 / §25】確認メール（決めた送り先にだけ送る）', () => {
  it('設定すると確認メールが届き、ボタンを押すまでは「確認待ち」', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    const put = await server.call('PUT', '/v1/people/mother', { device, body: scheduleBody() })
    expect(await put.json()).toEqual({ status: 'pending' })
    expect(server.outbox).toHaveLength(1)
    expect(server.outbox[0]!.to).toBe(MOTHER_MAIL)
    expect(server.outbox[0]!.subject).toBe('健康チャレンジ：メールリマインドの確認')

    const status = await server.call('GET', '/v1/people/mother', { device })
    expect(await status.json()).toEqual({ status: 'pending' })
  })

  it('リンクを開いただけでは始まらない（ボタンを押したときだけ）', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.call('PUT', '/v1/people/mother', { device, body: scheduleBody() })
    const token = linkFrom(server.outbox[0]!, '/confirm')
    const handler = createHandler({ now: () => server.now() })

    const opened = await handler.fetch(new Request(`${PUBLIC_ORIGIN}/confirm?t=${token}`), server.env)
    expect(opened.status).toBe(200)
    const html = await opened.text()
    expect(html).toContain('リマインドを受け取る')
    expect(html).not.toContain('<script')
    expect(opened.headers.get('Content-Security-Policy')).toContain("default-src 'none'")
    expect(await (await server.call('GET', '/v1/people/mother', { device })).json()).toEqual({
      status: 'pending',
    })

    const pressed = await handler.fetch(
      new Request(`${PUBLIC_ORIGIN}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `t=${token}`,
      }),
      server.env,
    )
    expect(pressed.status).toBe(200)
    expect(await (await server.call('GET', '/v1/people/mother', { device })).json()).toEqual({
      status: 'active',
    })

    // 同じリンクは 2 回使えない
    const reused = await handler.fetch(new Request(`${PUBLIC_ORIGIN}/confirm?t=${token}`), server.env)
    expect(reused.status).toBe(400)
  })

  it('確認のリンクは 48 時間で使えなくなる', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.call('PUT', '/v1/people/mother', { device, body: scheduleBody() })
    const token = linkFrom(server.outbox[0]!, '/confirm')
    server.setNow(new Date(server.now().getTime() + 49 * 3600_000).toISOString())
    const handler = createHandler({ now: () => server.now() })
    const opened = await handler.fetch(new Request(`${PUBLIC_ORIGIN}/confirm?t=${token}`), server.env)
    expect(opened.status).toBe(400)
  })

  it('同じアドレスへの確認メールは 1 日 3 通まで（ほかの端末からでも）。返事は変わらない', async () => {
    const server = createTestServer()
    const devices = [await server.newDevice(), await server.newDevice(), await server.newDevice()]
    const responses: unknown[] = []
    for (const device of devices) {
      for (const personId of ['mother', 'son']) {
        const put = await server.call('PUT', `/v1/people/${personId}`, {
          device,
          body: scheduleBody({ email: 'someone@example.com' }),
        })
        responses.push(await put.json())
      }
    }
    expect(server.sentTo('someone@example.com')).toHaveLength(3)
    // 送ったときも送らなかったときも、同じ返事（推測させない）
    expect(new Set(responses.map((r) => JSON.stringify(r)))).toEqual(
      new Set([JSON.stringify({ status: 'pending' })]),
    )
  })

  it('確認済みの同じアドレスで時間帯だけ変えても、確認し直さない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')
    const put = await server.call('PUT', '/v1/people/mother', {
      device,
      body: scheduleBody({ startMinutes: 19 * 60 }),
    })
    expect(await put.json()).toEqual({ status: 'active' })
    expect(server.outbox).toHaveLength(0)
  })

  it('アドレスを変えたら、新しいアドレスで確認し直すまで送らない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')
    const put = await server.call('PUT', '/v1/people/mother', {
      device,
      body: scheduleBody({ email: 'mother-new@example.com' }),
    })
    expect(await put.json()).toEqual({ status: 'pending' })
    server.outbox.length = 0
    await server.cron(jst('2026-10-19 18:00'))
    expect(server.outbox).toHaveLength(0)
  })

  it('メールアドレスや時刻の形がおかしければ断る', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    for (const body of [
      scheduleBody({ email: 'not-an-email' }),
      scheduleBody({ email: 'a@example.com\r\nBcc: x@example.com' }),
      scheduleBody({ startMinutes: 3 * 60 }),
      scheduleBody({ intervalMinutes: 5 }),
      scheduleBody({ startMinutes: 22 * 60, endMinutes: 18 * 60 }),
      scheduleBody({ timeZone: 'America/New_York' }),
    ]) {
      const response = await server.call('PUT', '/v1/people/mother', { device, body })
      expect(response.status, JSON.stringify(body)).toBe(400)
    }
    expect(server.outbox).toHaveLength(0)
  })

  it('送り方が未設定なら、設定を受け付けずにそう伝える（黙って止まらない）', async () => {
    const server = createTestServer({ EMAIL_PROVIDER: undefined })
    const device = await server.newDevice()
    const response = await server.call('PUT', '/v1/people/mother', { device, body: scheduleBody() })
    expect(response.status).toBe(503)
  })
})

describe('【§19】テストメール', () => {
  it('確認済みの送り先にだけ送れる', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.call('PUT', '/v1/people/mother', { device, body: scheduleBody() })
    server.outbox.length = 0
    const before = await server.call('POST', '/v1/people/mother/test', { device })
    expect(before.status).toBe(409)
    expect(server.outbox).toHaveLength(0)
  })

  it('送れて、健康の中身は書かれていない。1 日 3 通まで', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')
    const statuses: number[] = []
    for (let i = 0; i < 4; i += 1) {
      statuses.push((await server.call('POST', '/v1/people/mother/test', { device })).status)
    }
    expect(statuses).toEqual([202, 202, 202, 429])
    expect(server.outbox).toHaveLength(3)
    expect(server.outbox[0]!.subject).toBe('健康チャレンジ：テストメール')
    expect(server.outbox[0]!.text).toContain('これはテストメールです')
  })
})

describe('【§18 / §36】止める・消す', () => {
  it('メールの「止める」を押すと止まり、送り先のアドレスはサーバーから消える', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')
    await server.cron(jst('2026-10-19 18:00'))
    const reminder = server.outbox[0]!
    const token = linkFrom(reminder, '/stop')
    expect(reminder.stopUrl).toBe(`${PUBLIC_ORIGIN}/stop?t=${token}`)

    const handler = createHandler({ now: () => server.now() })
    // 開いただけでは止まらない
    const opened = await handler.fetch(new Request(`${PUBLIC_ORIGIN}/stop?t=${token}`), server.env)
    expect(opened.status).toBe(200)
    expect(await (await server.call('GET', '/v1/people/mother', { device })).json()).toEqual({
      status: 'active',
    })

    // メールアプリのワンクリック停止（RFC 8058）
    const oneClick = await handler.fetch(
      new Request(`${PUBLIC_ORIGIN}/stop?t=${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'List-Unsubscribe=One-Click',
      }),
      server.env,
    )
    expect(oneClick.status).toBe(200)
    expect(await (await server.call('GET', '/v1/people/mother', { device })).json()).toEqual({
      status: 'stopped',
    })
    const configs = dump(server).reminder_configs as { email: string }[]
    expect(configs[0]!.email).toBe('')

    await server.cron(jst('2026-10-19 20:00'))
    expect(server.outbox).toHaveLength(1)
  })

  it('アプリで OFF にすると、その人の設定・目印がサーバーから消える（もう 1 人は残る）', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')
    await server.activate(device, 'son')
    await server.marker(device, 'mother', '2026-10-19', true)

    expect((await server.call('DELETE', '/v1/people/mother', { device })).status).toBe(204)
    const rows = dump(server)
    expect((rows.reminder_configs as { person_id: string }[]).map((r) => r.person_id)).toEqual(['son'])
    expect(rows.recorded_markers).toEqual([])
  })

  it('端末ごと消すと、何も残らない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.activate(device, 'mother')
    await server.activate(device, 'son')
    await server.marker(device, 'son', '2026-10-19', true)
    await server.cron(jst('2026-10-19 18:00'))

    expect((await server.call('DELETE', '/v1/installations/self', { device })).status).toBe(204)
    const rows = dump(server)
    for (const table of Object.keys(rows)) {
      expect(rows[table], table).toEqual([])
    }
  })
})

describe('【§16 / §17】メールの文面', () => {
  const FORBIDDEN = ['サボ', 'してください！', '途切れ', '達成できません', '失敗', '未達成', '忘れ']

  it('リマインド・テスト・確認のどれにも、責める言い方と健康の中身が入っていない', async () => {
    const server = createTestServer()
    const device = await server.newDevice()
    await server.call('PUT', '/v1/people/mother', { device, body: scheduleBody() })
    await server.call('PUT', '/v1/people/son', {
      device,
      body: scheduleBody({ email: 'son-test@example.com', displayName: 'テスト太郎' }),
    })
    const confirms = [...server.outbox]
    for (const mail of confirms) {
      const token = linkFrom(mail, '/confirm')
      await createHandler({ now: () => server.now() }).fetch(
        new Request(`${PUBLIC_ORIGIN}/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `t=${token}`,
        }),
        server.env,
      )
    }
    await server.call('POST', '/v1/people/mother/test', { device })
    await server.cron(jst('2026-10-19 18:00'))

    expect(server.outbox.length).toBeGreaterThanOrEqual(5)
    for (const mail of server.outbox) {
      for (const word of FORBIDDEN) {
        expect(mail.subject + mail.text, `${mail.subject} に「${word}」`).not.toContain(word)
      }
      // 健康の中身は書かない（数字＋単位の形が無い）
      expect(mail.text).not.toMatch(/\d+\s*(回|分|kg|pt|ポイント|メートル)/)
      expect(mail.text).not.toMatch(/体重|体調:|ポイント|バッジ|ごほうび|登山/)
    }
    const motherReminder = server.outbox.find(
      (mail) => mail.to === MOTHER_MAIL && mail.subject.includes('お知らせ'),
    )!
    expect(motherReminder.text.startsWith('テスト花子さん')).toBe(true)
    expect(motherReminder.text).toContain('アプリの「設定」からいつでも止められます')
  })
})
