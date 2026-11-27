/**
 * 返事の作り方と、受け取った中身の確かめ方。
 */

/** どの返事にも付ける守り */
const BASE_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
}

/** 確認・停止のページ用（スクリプトは一切動かさない） */
const PAGE_HEADERS: Record<string, string> = {
  ...BASE_HEADERS,
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Frame-Options': 'DENY',
}

export function corsHeaders(request: Request, appOrigin: string | undefined): Record<string, string> {
  const origin = request.headers.get('Origin')
  if (!origin || !appOrigin || origin !== appOrigin) return {}
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  }
}

/**
 * ブラウザからの呼び出しなら、アプリの配信元からだけ受け付ける。
 * （Origin が無い呼び出しは、合言葉で守られている）
 */
export function isAllowedOrigin(request: Request, appOrigin: string | undefined): boolean {
  const origin = request.headers.get('Origin')
  if (origin === null) return true
  return Boolean(appOrigin) && origin === appOrigin
}

export function json(status: number, body: unknown, cors: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...BASE_HEADERS, ...cors, 'Content-Type': 'application/json; charset=utf-8' },
  })
}

export function empty(status: number, cors: Record<string, string> = {}): Response {
  return new Response(null, { status, headers: { ...BASE_HEADERS, ...cors } })
}

export function page(status: number, html: string): Response {
  return new Response(html, { status, headers: PAGE_HEADERS })
}

export class BadRequest extends Error {
  constructor() {
    super('bad request')
    this.name = 'BadRequest'
  }
}

/** 受け取れる中身の大きさの上限（健康データのような大きなものは、そもそも入らない） */
export const MAX_BODY_BYTES = 2048

/**
 * JSON を読む。決めた欄 **以外が 1 つでもあれば断る**。
 * うっかり健康の記録を載せて送ってきても、サーバーは受け取らない。
 */
export async function readJsonObject(
  request: Request,
  allowedKeys: readonly string[],
): Promise<Record<string, unknown>> {
  const type = request.headers.get('Content-Type') ?? ''
  if (!type.toLowerCase().startsWith('application/json')) throw new BadRequest()
  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) throw new BadRequest()
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new BadRequest()
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new BadRequest()
  for (const key of Object.keys(parsed)) {
    if (!allowedKeys.includes(key)) throw new BadRequest()
  }
  return parsed as Record<string, unknown>
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
