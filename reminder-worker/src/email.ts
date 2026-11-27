/**
 * メールを送る部品。送り方（Cloudflare / Resend）を差し替えられるようにしてある。
 *
 * ── 秘密の値 ──────────────────────────────────────
 * Resend の API キーは **Worker の secret（env.RESEND_API_KEY）にだけ**置く。
 * アプリ（ブラウザ）のコード・ビルド結果・端末の保存庫には一切入らない。
 * Cloudflare Email Service はバインディング経由なので、キーそのものが要らない。
 *
 * ── 未設定のとき ──────────────────────────────────
 * EMAIL_PROVIDER が無い・知らない値のときは **何も送らない**（送れないことを返す）。
 * 設定を間違えて、思わぬところへ送ることがないようにする。
 */

import type { Env } from './env.ts'

export interface OutgoingMail {
  to: string
  subject: string
  text: string
  /** 同じメールを 2 通送らないための鍵（送り先サービスが対応していれば渡す） */
  idempotencyKey: string
  /** 「止める」ページ（https のときだけヘッダーにも入れる） */
  stopUrl?: string
}

export interface MailProvider {
  /** 送れたら終わる。送れなければ例外を投げる */
  send(mail: OutgoingMail): Promise<void>
}

export class MailNotConfiguredError extends Error {
  constructor() {
    super('mail provider is not configured')
    this.name = 'MailNotConfiguredError'
  }
}

export class MailSendError extends Error {
  readonly permanent: boolean

  constructor(message: string, permanent: boolean) {
    super(message)
    this.name = 'MailSendError'
    this.permanent = permanent
  }
}

const FROM_NAME = '健康チャレンジ'

/** 「止める」リンクのヘッダー（RFC 8058 のワンクリック）。https のときだけ */
function unsubscribeHeaders(stopUrl: string | undefined): Record<string, string> {
  if (!stopUrl || !stopUrl.startsWith('https://')) return {}
  return {
    'List-Unsubscribe': `<${stopUrl}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  }
}

export function createMailProvider(
  env: Env,
  fetchImpl: typeof fetch = fetch,
): MailProvider {
  const from = env.MAIL_FROM

  if (env.EMAIL_PROVIDER === 'cloudflare' && env.EMAIL && from) {
    const binding = env.EMAIL
    return {
      async send(mail) {
        try {
          await binding.send({
            to: mail.to,
            from: { email: from, name: FROM_NAME },
            subject: mail.subject,
            text: mail.text,
            headers: unsubscribeHeaders(mail.stopUrl),
          })
        } catch (error) {
          const code = (error as { code?: unknown } | null)?.code
          // 送り先が許可されていない・止められている等は、やり直しても届かない
          const permanent =
            code === 'E_RECIPIENT_NOT_ALLOWED' ||
            code === 'E_RECIPIENT_SUPPRESSED' ||
            code === 'E_SENDER_NOT_VERIFIED' ||
            code === 'E_VALIDATION_ERROR'
          throw new MailSendError(typeof code === 'string' ? code : 'send failed', permanent)
        }
      },
    }
  }

  if (env.EMAIL_PROVIDER === 'resend' && env.RESEND_API_KEY && from) {
    const apiKey = env.RESEND_API_KEY
    return {
      async send(mail) {
        let response: Response
        try {
          response = await fetchImpl('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
              'Idempotency-Key': mail.idempotencyKey.slice(0, 256),
            },
            body: JSON.stringify({
              from: `${FROM_NAME} <${from}>`,
              to: [mail.to],
              subject: mail.subject,
              text: mail.text,
              headers: unsubscribeHeaders(mail.stopUrl),
            }),
          })
        } catch {
          throw new MailSendError('network', false)
        }
        if (!response.ok) {
          // 4xx（429 以外）はやり直しても同じ。5xx と 429 はやり直す
          const permanent = response.status >= 400 && response.status < 500 && response.status !== 429
          throw new MailSendError(`http ${response.status}`, permanent)
        }
      },
    }
  }

  return {
    async send() {
      throw new MailNotConfiguredError()
    },
  }
}

/** 送り方が設定されているか（テストメールの断り方に使う） */
export function isMailConfigured(env: Env): boolean {
  if (!env.MAIL_FROM) return false
  if (env.EMAIL_PROVIDER === 'cloudflare') return Boolean(env.EMAIL)
  if (env.EMAIL_PROVIDER === 'resend') return Boolean(env.RESEND_API_KEY)
  return false
}
