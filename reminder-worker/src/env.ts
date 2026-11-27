/**
 * サーバー（Cloudflare Worker）が受け取る設定と、使う部品の形。
 *
 * Cloudflare の型パッケージは入れていない（依存を増やさないため）。
 * 使う分だけを、ここで最小限に書く。
 */

/** D1（SQLite）のうち、このサーバーが使う分だけ */
export interface D1StatementLike {
  bind(...values: unknown[]): D1StatementLike
  first<T = Record<string, unknown>>(): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>
  run(): Promise<{ meta: { changes: number } }>
}

export interface D1Like {
  prepare(query: string): D1StatementLike
}

/** Cloudflare Email Service の送信用バインディング（使う分だけ） */
export interface SendEmailBindingLike {
  send(message: {
    to: string
    from: { email: string; name?: string }
    subject: string
    text: string
    headers?: Record<string, string>
  }): Promise<unknown>
}

export interface Env {
  DB: D1Like
  /** アプリの配信元のオリジン（公開している workers.dev のアドレス）。ここからのブラウザ通信だけ受け付ける */
  APP_ORIGIN?: string
  /** このサーバー自身の URL（メールに書く「止める」「始める」リンク用） */
  PUBLIC_ORIGIN?: string
  /** 送信元のアドレス（独自ドメインのもの） */
  MAIL_FROM?: string
  /** 'cloudflare' | 'resend'。未設定なら **何も送らない** */
  EMAIL_PROVIDER?: string
  /** Cloudflare Email Service（EMAIL_PROVIDER=cloudflare のとき） */
  EMAIL?: SendEmailBindingLike
  /** Resend の API キー（EMAIL_PROVIDER=resend のとき。**Worker の secret にだけ置く**） */
  RESEND_API_KEY?: string
  /** サービス全体で 1 日に送るメールの上限（既定 40） */
  MAX_EMAILS_PER_DAY?: string
  /** 登録できる端末の数の上限（既定 5） */
  MAX_INSTALLATIONS?: string
}

/** Cron の呼び出しで受け取るもの（使う分だけ） */
export interface ScheduledControllerLike {
  scheduledTime: number
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void
}

export function numberSetting(value: string | undefined, fallback: number): number {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}
