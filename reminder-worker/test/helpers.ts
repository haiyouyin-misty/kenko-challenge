/**
 * サーバーのテスト用の道具。本番のコード（createHandler / runScheduled）を、
 * Node の SQLite と、送ったメールを溜めるだけの送り方で動かす。
 *
 * 使うアドレスはすべて example.com（実在しない）。
 */

import { createHandler } from '../src/index.ts'
import { runScheduled } from '../src/cron.ts'
import { MailSendError, type MailProvider, type OutgoingMail } from '../src/email.ts'
import type { Env } from '../src/env.ts'
import { randomHex } from '../src/crypto.ts'
import { createSqliteD1, type SqliteD1 } from './sqliteD1.ts'

export const APP_ORIGIN = 'https://app.example.com'
export const PUBLIC_ORIGIN = 'https://reminder.example.com'

export interface Device {
  id: string
  secret: string
}

export type MailMode = 'ok' | 'temporary-failure' | 'permanent-failure'

export interface TestServer {
  db: SqliteD1
  env: Env
  outbox: OutgoingMail[]
  setMailMode(mode: MailMode): void
  setNow(iso: string): void
  now(): Date
  call(
    method: string,
    path: string,
    options?: { body?: unknown; device?: Device; origin?: string | null; rawBody?: string },
  ): Promise<Response>
  newDevice(): Promise<Device>
  /** 設定して、確認メールのボタンまで押す */
  activate(device: Device, personId: 'mother' | 'son', schedule?: Partial<ScheduleBody>): Promise<void>
  marker(device: Device, personId: 'mother' | 'son', localDate: string, recorded: boolean): Promise<Response>
  cron(iso?: string): Promise<{ sent: number; failed: number }>
  /** 送ったメールのうち、その人あて（宛名で見分ける）の件数 */
  sentTo(email: string): OutgoingMail[]
  /**
   * アプリの通信（fetch と同じ形）を、このサーバーへそのまま流す。
   * アプリ側のテストで「本物のアプリ → 本物の通信部品 → 本物のサーバー」をつなぐため。
   */
  fetchLike(url: string, init: RequestInit): Promise<Response>
  /** メールのリンクのボタンを押したことにする（POST） */
  pressLink(path: '/confirm' | '/stop', token: string): Promise<Response>
}

export interface ScheduleBody {
  displayName: string
  email: string
  startMinutes: number
  endMinutes: number
  intervalMinutes: number
  timeZone: string
}

export function scheduleBody(overrides: Partial<ScheduleBody> = {}): ScheduleBody {
  return {
    displayName: 'テスト花子',
    email: 'mother-test@example.com',
    startMinutes: 18 * 60,
    endMinutes: 22 * 60,
    intervalMinutes: 120,
    timeZone: 'Asia/Tokyo',
    ...overrides,
  }
}

export function linkFrom(mail: OutgoingMail, path: '/confirm' | '/stop'): string {
  const match = new RegExp(`${PUBLIC_ORIGIN}${path}\\?t=([0-9a-f]{64})`).exec(mail.text)
  if (!match) throw new Error(`no ${path} link`)
  return match[1]!
}

export function createTestServer(envOverrides: Partial<Env> = {}): TestServer {
  const db = createSqliteD1()
  const outbox: OutgoingMail[] = []
  let mode: MailMode = 'ok'
  let current = new Date('2026-10-19T03:00:00.000Z') // JST 2026-10-19 12:00

  const provider: MailProvider = {
    async send(mail) {
      if (mode === 'temporary-failure') throw new MailSendError('temporary', false)
      if (mode === 'permanent-failure') throw new MailSendError('permanent', true)
      outbox.push(mail)
    },
  }

  const env: Env = {
    DB: db,
    APP_ORIGIN,
    PUBLIC_ORIGIN,
    MAIL_FROM: 'reminder@example.com',
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 'placeholder-for-tests',
    MAX_EMAILS_PER_DAY: '40',
    MAX_INSTALLATIONS: '5',
    ...envOverrides,
  }

  const handler = createHandler({ mail: () => provider, now: () => current })

  const server: TestServer = {
    db,
    env,
    outbox,
    setMailMode(next) {
      mode = next
    },
    setNow(iso) {
      current = new Date(iso)
    },
    now: () => current,
    async call(method, path, options = {}) {
      const headers: Record<string, string> = {}
      if (options.body !== undefined || options.rawBody !== undefined) {
        headers['Content-Type'] = 'application/json'
      }
      if (options.device) {
        headers.Authorization = `Bearer ${options.device.id}.${options.device.secret}`
      }
      const origin = options.origin === undefined ? APP_ORIGIN : options.origin
      if (origin !== null) headers.Origin = origin
      return handler.fetch(
        new Request(`${PUBLIC_ORIGIN}${path}`, {
          method,
          headers,
          body:
            options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
        }),
        env,
      )
    },
    async newDevice() {
      const device = { id: randomHex(16), secret: randomHex(32) }
      const response = await server.call('POST', '/v1/installations', {
        body: { installationId: device.id, secret: device.secret },
      })
      if (response.status !== 201) throw new Error(`register ${response.status}`)
      return device
    },
    async activate(device, personId, schedule = {}) {
      const body = scheduleBody({
        email: personId === 'mother' ? 'mother-test@example.com' : 'son-test@example.com',
        displayName: personId === 'mother' ? 'テスト花子' : 'テスト太郎',
        ...schedule,
      })
      const before = outbox.length
      const put = await server.call('PUT', `/v1/people/${personId}`, { device, body })
      if (put.status !== 200) throw new Error(`put ${put.status}`)
      const confirmMail = outbox.slice(before).find((mail) => mail.to === body.email)
      if (!confirmMail) throw new Error('no confirmation mail')
      const token = linkFrom(confirmMail, '/confirm')
      const confirmed = await handler.fetch(
        new Request(`${PUBLIC_ORIGIN}/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `t=${token}`,
        }),
        env,
      )
      if (confirmed.status !== 200) throw new Error(`confirm ${confirmed.status}`)
      // 確認メールは数えない（リマインドの件数だけを見たいので）
      outbox.length = before
    },
    marker(device, personId, localDate, recorded) {
      return server.call('PUT', '/v1/markers', {
        device,
        body: { personId, localDate, recorded },
      })
    },
    async cron(iso) {
      if (iso) current = new Date(iso)
      return runScheduled(env, current, provider)
    },
    sentTo(email) {
      return outbox.filter((mail) => mail.to === email)
    },
    fetchLike(url, init) {
      // テストの環境（jsdom）の AbortSignal は Node の Request に渡せないので外す
      const { signal: _signal, ...rest } = init
      void _signal
      return handler.fetch(new Request(url, rest), env)
    },
    pressLink(path, token) {
      return handler.fetch(
        new Request(`${PUBLIC_ORIGIN}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `t=${token}`,
        }),
        env,
      )
    },
  }
  return server
}

/** JST の「yyyy-MM-dd HH:mm」を、その瞬間の ISO（UTC）にする */
export function jst(dateTime: string): string {
  const [date, time] = dateTime.split(' ') as [string, string]
  return new Date(`${date}T${time}:00+09:00`).toISOString()
}
