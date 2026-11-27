/**
 * メールリマインドのサーバー（Cloudflare Worker）。
 *
 * ── 役目 ──────────────────────────────────────────
 * 「今日まだ記録していなければ、決めた時刻にメールで知らせる」ことだけ。
 * 健康の記録そのものは **受け取らない・持たない**。
 * アプリから届くのは「だれが・何日に・記録したか（はい / いいえ）」と、
 * 送り先・宛名・時間帯だけ。それ以外の欄が付いた呼び出しは断る。
 *
 * ── 入口 ──────────────────────────────────────────
 *   POST   /v1/installations                 端末を登録する（合言葉のハッシュを預かる）
 *   DELETE /v1/installations/self            端末に関わるものを全部消す
 *   GET    /v1/people/:personId              状態（none / pending / active / stopped）
 *   PUT    /v1/people/:personId              送り先と時間帯を決める（新しいアドレスは確認メール）
 *   DELETE /v1/people/:personId              その人の設定を消す（OFF）
 *   POST   /v1/people/:personId/test         テストメール（確認済みの送り先にだけ）
 *   PUT    /v1/markers                       その日に記録したか（はい / いいえ）
 *   GET/POST /confirm                        確認メールのリンク
 *   GET/POST /stop                           「止める」リンク（ワンクリック停止にも対応）
 *
 * ── 守り ──────────────────────────────────────────
 * - /v1/ はすべて端末の合言葉（256 ビット）で守る（/v1/installations の登録だけ例外）
 * - ブラウザからはアプリの配信元からだけ（CORS）。クッキーは使わない
 * - 送れるのは **確認メールのボタンを押した送り先にだけ**
 * - 回数の上限: 確認メール・テストメール・設定の変更・目印・サービス全体のメール数
 */

import {
  buildReminderMail,
  checkReminderEmail,
  checkReminderSchedule,
  isLocalDate,
  isReminderPersonId,
  REMINDER_TIME_ZONE,
  sanitizeReminderName,
  shiftLocalDate,
  toZonedNow,
  type ReminderPersonId,
} from '../../src/domain/reminder.ts'
import { DEFAULT_MAX_EMAILS_PER_DAY, runScheduled, stopUrlFor } from './cron.ts'
import { isHex, randomHex, sha256Hex, timingSafeEqual } from './crypto.ts'
import { createMailProvider, isMailConfigured, type MailProvider } from './email.ts'
import {
  numberSetting,
  type Env,
  type ExecutionContextLike,
  type ScheduledControllerLike,
} from './env.ts'
import {
  BadRequest,
  corsHeaders,
  empty,
  isAllowedOrigin,
  json,
  page,
  readJsonObject,
} from './http.ts'
import {
  confirmedPage,
  confirmPage,
  invalidLinkPage,
  stoppedPage,
  stopPage,
} from './pages.ts'
import { ReminderStore, type ConfigRow, type InstallationRow } from './store.ts'

const DEFAULT_MAX_INSTALLATIONS = 5
const CONFIRM_TTL_MS = 48 * 60 * 60 * 1000

/** 1 日あたりの回数の上限 */
const LIMITS = {
  installationsPerDay: 10,
  configChangesPerDay: 30,
  confirmPerPersonPerDay: 3,
  confirmPerRecipientPerDay: 3,
  testPerPersonPerDay: 3,
  markersPerDay: 200,
} as const

const DEFAULT_NAMES: Record<ReminderPersonId, string> = { mother: '母', son: '息子' }

export interface HandlerDeps {
  /** メールの送り方を差し替える（テスト・開発用） */
  mail?: (env: Env) => MailProvider
  /** いまの時刻を差し替える（テスト用） */
  now?: () => Date
}

function serviceDay(now: Date): string {
  return toZonedNow(now, REMINDER_TIME_ZONE).localDate
}

async function authenticate(
  request: Request,
  store: ReminderStore,
): Promise<InstallationRow | null> {
  const header = request.headers.get('Authorization') ?? ''
  const match = /^Bearer ([0-9a-f]{32})\.([0-9a-f]{64})$/.exec(header)
  if (!match) return null
  const row = await store.getInstallation(match[1]!)
  if (!row) return null
  const hash = await sha256Hex(match[2]!)
  return timingSafeEqual(hash, row.secret_hash) ? row : null
}

function canSendMail(env: Env): boolean {
  return isMailConfigured(env) && Boolean(env.PUBLIC_ORIGIN)
}

export function createHandler(deps: HandlerDeps = {}) {
  const clock = deps.now ?? (() => new Date())
  const mailFor = deps.mail ?? ((env: Env) => createMailProvider(env))

  /* ---- /v1/ ---- */

  async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
    const cors = corsHeaders(request, env.APP_ORIGIN)
    if (!isAllowedOrigin(request, env.APP_ORIGIN)) return json(403, { error: 'origin' })
    if (request.method === 'OPTIONS') return empty(204, cors)

    const store = new ReminderStore(env.DB)
    const now = clock()
    const day = serviceDay(now)
    const path = url.pathname
    const method = request.method

    /* 端末の登録だけは合言葉なしで受け付ける（ここで合言葉を預かるため） */
    if (path === '/v1/installations' && method === 'POST') {
      const body = await readJsonObject(request, ['installationId', 'secret'])
      if (!isHex(body.installationId, 32) || !isHex(body.secret, 64)) throw new BadRequest()
      const secretHash = await sha256Hex(body.secret)
      const existing = await store.getInstallation(body.installationId)
      if (existing) {
        return timingSafeEqual(secretHash, existing.secret_hash)
          ? json(200, { ok: true }, cors)
          : json(409, { error: 'conflict' }, cors)
      }
      if (!(await store.consume('installations', day, LIMITS.installationsPerDay))) {
        return json(429, { error: 'too_many' }, cors)
      }
      const max = numberSetting(env.MAX_INSTALLATIONS, DEFAULT_MAX_INSTALLATIONS)
      if ((await store.countInstallations()) >= max) {
        return json(503, { error: 'capacity' }, cors)
      }
      await store.createInstallation(body.installationId, secretHash, now)
      return json(201, { ok: true }, cors)
    }

    const installation = await authenticate(request, store)
    if (!installation) return json(401, { error: 'unauthorized' }, cors)

    if (path === '/v1/installations/self' && method === 'DELETE') {
      await store.deleteInstallation(installation.id)
      return empty(204, cors)
    }

    if (path === '/v1/markers' && method === 'PUT') {
      const body = await readJsonObject(request, ['personId', 'localDate', 'recorded'])
      if (
        !isReminderPersonId(body.personId) ||
        !isLocalDate(body.localDate) ||
        typeof body.recorded !== 'boolean'
      ) {
        throw new BadRequest()
      }
      if (!(await store.consume(`marker:${installation.id}`, day, LIMITS.markersPerDay))) {
        return json(429, { error: 'too_many' }, cors)
      }
      await store.touchInstallation(installation.id, now)
      const config = await store.getConfig(installation.id, body.personId)
      // リマインドを使っていない人の目印は、持たない
      if (!config || config.status === 'stopped') return empty(204, cors)
      // 昨日〜明日の目印だけを受け取る（古い目印は意味が無いので持たない）
      const today = toZonedNow(now, config.time_zone).localDate
      if (body.localDate < shiftLocalDate(today, -1) || body.localDate > shiftLocalDate(today, 1)) {
        return empty(204, cors)
      }
      await store.putMarker(installation.id, body.personId, body.localDate, body.recorded, now)
      return empty(204, cors)
    }

    const personMatch = /^\/v1\/people\/([a-z]+)(\/test)?$/.exec(path)
    if (!personMatch) return json(404, { error: 'not_found' }, cors)
    const personId = personMatch[1]
    if (!isReminderPersonId(personId)) return json(404, { error: 'not_found' }, cors)
    const isTest = personMatch[2] === '/test'

    if (isTest && method === 'POST') {
      const config = await store.getConfig(installation.id, personId)
      if (!config || config.status !== 'active') return json(409, { error: 'not_active' }, cors)
      if (!canSendMail(env)) return json(503, { error: 'mail_unavailable' }, cors)
      if (
        !(await store.consume(`test:${installation.id}:${personId}`, day, LIMITS.testPerPersonPerDay)) ||
        !(await store.consume(
          'emails',
          day,
          numberSetting(env.MAX_EMAILS_PER_DAY, DEFAULT_MAX_EMAILS_PER_DAY),
        ))
      ) {
        return json(429, { error: 'too_many' }, cors)
      }
      await store.touchInstallation(installation.id, now)
      const stopUrl = stopUrlFor(env, config)
      const content = buildReminderMail({
        kind: 'test',
        personId,
        displayName: config.display_name,
        stopUrl,
      })
      try {
        await mailFor(env).send({
          to: config.email,
          subject: content.subject,
          text: content.text,
          stopUrl,
          idempotencyKey: `test:${installation.id}:${personId}:${now.getTime()}`,
        })
      } catch {
        return json(502, { error: 'send_failed' }, cors)
      }
      return json(202, { ok: true }, cors)
    }
    if (isTest) return json(405, { error: 'method' }, cors)

    if (method === 'GET') {
      await store.touchInstallation(installation.id, now)
      const config = await store.getConfig(installation.id, personId)
      return json(200, { status: config?.status ?? 'none' }, cors)
    }

    if (method === 'DELETE') {
      await store.deleteConfig(installation.id, personId)
      return empty(204, cors)
    }

    if (method === 'PUT') {
      const body = await readJsonObject(request, [
        'displayName',
        'email',
        'startMinutes',
        'endMinutes',
        'intervalMinutes',
        'timeZone',
      ])
      if (
        !(await store.consume(`config:${installation.id}`, day, LIMITS.configChangesPerDay))
      ) {
        return json(429, { error: 'too_many' }, cors)
      }
      const email = checkReminderEmail(body.email)
      if (!email.ok) return json(400, { error: 'invalid_email' }, cors)
      const schedule = checkReminderSchedule(body)
      if (!schedule.ok) return json(400, { error: 'invalid_schedule' }, cors)
      const displayName = sanitizeReminderName(body.displayName, DEFAULT_NAMES[personId])

      await store.touchInstallation(installation.id, now)
      const existing = await store.getConfig(installation.id, personId)
      const base = {
        installation_id: installation.id,
        person_id: personId,
        display_name: displayName,
        email: email.value,
        start_minutes: schedule.value.startMinutes,
        end_minutes: schedule.value.endMinutes,
        interval_minutes: schedule.value.intervalMinutes,
        time_zone: schedule.value.timeZone,
        updated_at: now.toISOString(),
      }

      /* 確認済みの同じアドレスなら、時間帯と宛名だけ変える（確認し直さない） */
      if (
        existing?.status === 'active' &&
        existing.email.toLowerCase() === email.value.toLowerCase()
      ) {
        await store.saveConfig({
          ...base,
          status: 'active',
          confirm_token_hash: null,
          confirm_expires_at: null,
          stop_token: existing.stop_token,
        })
        return json(200, { status: 'active' }, cors)
      }

      /* 新しいアドレス（または止めたあと）は、確認メールのボタンを押すまで送らない */
      if (!canSendMail(env)) return json(503, { error: 'mail_unavailable' }, cors)
      const token = randomHex(32)
      const config: ConfigRow = {
        ...base,
        status: 'pending',
        confirm_token_hash: await sha256Hex(token),
        confirm_expires_at: new Date(now.getTime() + CONFIRM_TTL_MS).toISOString(),
        stop_token: null,
      }
      await store.saveConfig(config)

      /* 回数の上限を超えたときは、黙って送らない（返事は同じにする。
         ほかの人がそのアドレスを使っているかどうかを、返事から推測させない） */
      const recipientKey = await sha256Hex(email.value.toLowerCase())
      const allowed =
        (await store.consume(
          `confirm:${installation.id}:${personId}`,
          day,
          LIMITS.confirmPerPersonPerDay,
        )) &&
        (await store.consume(`confirm-to:${recipientKey}`, day, LIMITS.confirmPerRecipientPerDay)) &&
        (await store.consume(
          'emails',
          day,
          numberSetting(env.MAX_EMAILS_PER_DAY, DEFAULT_MAX_EMAILS_PER_DAY),
        ))
      if (allowed) {
        const content = buildReminderMail({
          kind: 'confirm',
          personId,
          displayName,
          confirmUrl: `${env.PUBLIC_ORIGIN}/confirm?t=${token}`,
        })
        try {
          await mailFor(env).send({
            to: email.value,
            subject: content.subject,
            text: content.text,
            idempotencyKey: `confirm:${installation.id}:${personId}:${token.slice(0, 16)}`,
          })
        } catch {
          console.error('reminder: confirmation email could not be sent')
        }
      }
      return json(200, { status: 'pending' }, cors)
    }

    return json(405, { error: 'method' }, cors)
  }

  /* ---- /confirm と /stop ---- */

  async function tokenFrom(request: Request, url: URL): Promise<string | null> {
    const fromQuery = url.searchParams.get('t')
    if (fromQuery) return fromQuery
    if (request.method !== 'POST') return null
    const type = request.headers.get('Content-Type') ?? ''
    if (!type.startsWith('application/x-www-form-urlencoded')) return null
    const text = await request.text()
    if (text.length > 512) return null
    return new URLSearchParams(text).get('t')
  }

  async function handleConfirm(request: Request, env: Env, url: URL): Promise<Response> {
    const store = new ReminderStore(env.DB)
    const now = clock()
    const token = await tokenFrom(request, url)
    if (!isHex(token, 64)) return page(400, invalidLinkPage())
    const config = await store.findConfigByConfirmHash(await sha256Hex(token))
    if (
      !config ||
      config.status !== 'pending' ||
      !config.confirm_expires_at ||
      config.confirm_expires_at < now.toISOString()
    ) {
      return page(400, invalidLinkPage())
    }
    if (request.method === 'GET') return page(200, confirmPage(token, config.display_name))
    if (request.method !== 'POST') return page(405, invalidLinkPage())

    await store.saveConfig({
      ...config,
      status: 'active',
      confirm_token_hash: null,
      confirm_expires_at: null,
      stop_token: randomHex(32),
      updated_at: now.toISOString(),
    })
    return page(200, confirmedPage())
  }

  async function handleStop(request: Request, env: Env, url: URL): Promise<Response> {
    const store = new ReminderStore(env.DB)
    const now = clock()
    const token = await tokenFrom(request, url)
    if (!isHex(token, 64)) return page(400, invalidLinkPage())
    const config = await store.findConfigByStopToken(token)
    if (!config) return page(400, invalidLinkPage())
    if (request.method === 'GET') return page(200, stopPage(token))
    if (request.method !== 'POST') return page(405, invalidLinkPage())
    await store.stopConfig(config.installation_id, config.person_id, now)
    return page(200, stoppedPage())
  }

  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const url = new URL(request.url)
      try {
        if (url.pathname.startsWith('/v1/')) return await handleApi(request, env, url)
        if (url.pathname === '/confirm') return await handleConfirm(request, env, url)
        if (url.pathname === '/stop') return await handleStop(request, env, url)
        return json(404, { error: 'not_found' })
      } catch (error) {
        const cors = corsHeaders(request, env.APP_ORIGIN)
        if (error instanceof BadRequest) return json(400, { error: 'bad_request' }, cors)
        // 中身（メールアドレスなど）はログに出さない
        console.error('reminder: request failed')
        return json(500, { error: 'server' }, cors)
      }
    },

    async scheduled(
      controller: ScheduledControllerLike,
      env: Env,
      ctx: ExecutionContextLike,
    ): Promise<void> {
      ctx.waitUntil(runScheduled(env, new Date(controller.scheduledTime), mailFor(env)))
    },
  }
}

export default createHandler()
