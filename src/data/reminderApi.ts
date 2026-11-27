/**
 * メールリマインドのサーバーとの通信（2026-10-19 追加）。
 *
 * ⚠️ **アプリの中で通信するのは、このファイルだけ。**
 * `npm run security-check` が、ほかのファイルでの通信を禁じている。
 *
 * ── 送るもの（これ以外は送らない）──────────────────
 *   端末の登録 … 端末の id と合言葉（ランダムな値。個人を表さない）
 *   設定       … 宛名・送り先のメールアドレス・時間帯・間かく・タイムゾーン
 *   目印       … だれ（固定の id）・何日・記録したか（はい / いいえ）
 *
 * 送る中身は、下の関数の中で **欄を 1 つずつ書き出して** 作る。
 * 受け取ったものをそのまま送る書き方はしない（余計な欄が混ざらないように）。
 * このファイルは健康の記録の型を import しない（混ざる経路をそもそも作らない）。
 *
 * ── 失敗したとき ──────────────────────────────────
 * 例外の中身は画面に出さず、種類（`kind`）だけを返す。
 * 健康の記録の保存は、ここの成功・失敗に一切左右されない。
 */

import type { RecordedMarker, ReminderPersonId } from '@/domain/reminder'
import type { ReminderRemoteStatus } from './reminderDb'

export type ReminderApiErrorKind =
  | 'offline'
  | 'unauthorized'
  | 'too_many'
  | 'mail_unavailable'
  | 'not_active'
  | 'invalid'
  | 'capacity'
  | 'conflict'
  | 'server'

export class ReminderApiError extends Error {
  readonly kind: ReminderApiErrorKind

  constructor(kind: ReminderApiErrorKind) {
    super(kind)
    this.name = 'ReminderApiError'
    this.kind = kind
  }
}

export interface ReminderCredentials {
  installationId: string
  secret: string
}

export interface ReminderConfigBody {
  displayName: string
  email: string
  startMinutes: number
  endMinutes: number
  intervalMinutes: number
  timeZone: string
}

export interface ReminderApi {
  register(credentials: ReminderCredentials): Promise<void>
  getStatus(credentials: ReminderCredentials, personId: ReminderPersonId): Promise<ReminderRemoteStatus>
  saveConfig(
    credentials: ReminderCredentials,
    personId: ReminderPersonId,
    config: ReminderConfigBody,
  ): Promise<ReminderRemoteStatus>
  deleteConfig(credentials: ReminderCredentials, personId: ReminderPersonId): Promise<void>
  sendTest(credentials: ReminderCredentials, personId: ReminderPersonId): Promise<void>
  putMarker(credentials: ReminderCredentials, marker: RecordedMarker): Promise<void>
  deleteInstallation(credentials: ReminderCredentials): Promise<void>
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>

const TIMEOUT_MS = 10_000

function isRemoteStatus(value: unknown): value is ReminderRemoteStatus {
  return value === 'none' || value === 'pending' || value === 'active' || value === 'stopped'
}

async function readErrorCode(response: Response): Promise<unknown> {
  try {
    return ((await response.json()) as { error?: unknown } | null)?.error
  } catch {
    // 中身が JSON でなければ、状態の番号だけで判断する
    return null
  }
}

async function errorKindOf(response: Response): Promise<ReminderApiErrorKind> {
  const code = await readErrorCode(response)
  if (response.status === 401) return 'unauthorized'
  if (response.status === 429) return 'too_many'
  if (response.status === 400 || response.status === 404) return 'invalid'
  if (code === 'mail_unavailable') return 'mail_unavailable'
  if (code === 'capacity') return 'capacity'
  if (code === 'not_active') return 'not_active'
  if (code === 'conflict') return 'conflict'
  return 'server'
}

export function createReminderApi(origin: string, fetchImpl?: FetchLike): ReminderApi {
  const send: FetchLike = fetchImpl ?? ((input, init) => fetch(input, init))

  async function request(
    method: string,
    path: string,
    options: { credentials?: ReminderCredentials; body?: Record<string, unknown> } = {},
  ): Promise<Response> {
    const headers: Record<string, string> = {}
    if (options.body) headers['Content-Type'] = 'application/json'
    if (options.credentials) {
      headers.Authorization = `Bearer ${options.credentials.installationId}.${options.credentials.secret}`
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    let response: Response
    try {
      response = await send(`${origin}${path}`, {
        method,
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        // クッキーや来訪元は送らない。キャッシュもしない
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        mode: 'cors',
        signal: controller.signal,
      })
    } catch {
      throw new ReminderApiError('offline')
    } finally {
      clearTimeout(timer)
    }
    if (!response.ok) throw new ReminderApiError(await errorKindOf(response))
    return response
  }

  async function readStatus(response: Response): Promise<ReminderRemoteStatus> {
    try {
      const status = ((await response.json()) as { status?: unknown } | null)?.status
      return isRemoteStatus(status) ? status : 'none'
    } catch {
      return 'none'
    }
  }

  return {
    async register(credentials) {
      await request('POST', '/v1/installations', {
        body: { installationId: credentials.installationId, secret: credentials.secret },
      })
    },

    async getStatus(credentials, personId) {
      return readStatus(await request('GET', `/v1/people/${personId}`, { credentials }))
    },

    async saveConfig(credentials, personId, config) {
      const response = await request('PUT', `/v1/people/${personId}`, {
        credentials,
        // 欄を 1 つずつ書き出す（ほかの欄が混ざらない）
        body: {
          displayName: config.displayName,
          email: config.email,
          startMinutes: config.startMinutes,
          endMinutes: config.endMinutes,
          intervalMinutes: config.intervalMinutes,
          timeZone: config.timeZone,
        },
      })
      return readStatus(response)
    },

    async deleteConfig(credentials, personId) {
      await request('DELETE', `/v1/people/${personId}`, { credentials })
    },

    async sendTest(credentials, personId) {
      await request('POST', `/v1/people/${personId}/test`, { credentials })
    },

    async putMarker(credentials, marker) {
      await request('PUT', '/v1/markers', {
        credentials,
        // ⚠️ 送るのはこの 3 つだけ。記録の中身（回数・時間など）は型にも無い
        body: {
          personId: marker.personId,
          localDate: marker.localDate,
          recorded: marker.recorded,
        },
      })
    },

    async deleteInstallation(credentials) {
      await request('DELETE', '/v1/installations/self', { credentials })
    },
  }
}
