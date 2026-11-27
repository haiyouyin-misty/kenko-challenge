#!/usr/bin/env node
/**
 * メールリマインドのサーバーを、この PC の中だけで動かす（開発・動作確認用）。
 *
 * - 本物のサーバーのコード（reminder-worker/src）をそのまま動かす
 * - 保存は Node の SQLite（メモリの中。止めれば消える）
 * - メールは **送らない**。送るはずだった中身を手元に溜めるだけ
 * - 127.0.0.1 だけで待ち受ける（ほかの端末からはつながらない）
 *
 * 確かめるための入口（このスクリプトにだけある。本番のサーバーには無い）:
 *   GET  /__dev/outbox          送るはずだったメール
 *   GET  /__dev/tables          サーバーに残っている行（中身の確認）
 *   POST /__dev/cron?at=ISO     その時刻に定期実行したことにする
 *   POST /__dev/press?path=/confirm&t=...   メールのボタンを押したことにする
 *
 * 使い方: .claude/launch.json の「reminder-dev」から起動する
 */

import { createServer } from 'node:http'
import { createHandler } from '../reminder-worker/src/index.ts'
import { runScheduled } from '../reminder-worker/src/cron.ts'
import { createSqliteD1 } from '../reminder-worker/test/sqliteD1.ts'

const PORT = Number(process.env.REMINDER_DEV_PORT ?? 8787)
const APP_ORIGIN = process.env.REMINDER_DEV_APP_ORIGIN ?? 'http://localhost:5174'
const PUBLIC_ORIGIN = `http://127.0.0.1:${PORT}`

const outbox = []
const provider = {
  async send(mail) {
    outbox.push({ ...mail, at: new Date().toISOString() })
  },
}

const db = createSqliteD1()
const env = {
  DB: db,
  APP_ORIGIN,
  PUBLIC_ORIGIN,
  MAIL_FROM: 'reminder@example.com',
  EMAIL_PROVIDER: 'resend',
  RESEND_API_KEY: 'dev-only-not-a-key',
  MAX_EMAILS_PER_DAY: '40',
  MAX_INSTALLATIONS: '5',
}
const handler = createHandler({ mail: () => provider })

function json(res, status, body, extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders })
  res.end(JSON.stringify(body, null, 2))
}

const devCors = { 'Access-Control-Allow-Origin': '*' }

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', PUBLIC_ORIGIN)
  try {
    if (url.pathname === '/__dev/outbox') return json(res, 200, outbox, devCors)
    if (url.pathname === '/__dev/tables') {
      const tables = {}
      for (const name of ['installations', 'reminder_configs', 'recorded_markers', 'reminder_sends']) {
        tables[name] = db.raw.prepare(`SELECT * FROM ${name}`).all()
      }
      return json(res, 200, tables, devCors)
    }
    if (url.pathname === '/__dev/cron' && req.method === 'POST') {
      const at = new Date(url.searchParams.get('at') ?? Date.now())
      return json(res, 200, await runScheduled(env, at, provider), devCors)
    }
    if (url.pathname === '/__dev/press' && req.method === 'POST') {
      const path = url.searchParams.get('path') === '/stop' ? '/stop' : '/confirm'
      const response = await handler.fetch(
        new Request(`${PUBLIC_ORIGIN}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `t=${url.searchParams.get('t') ?? ''}`,
        }),
        env,
      )
      return json(res, 200, { status: response.status }, devCors)
    }

    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined
    const headers = new Headers()
    for (const [key, value] of Object.entries(req.headers)) {
      if (typeof value === 'string') headers.set(key, value)
    }
    const response = await handler.fetch(
      new Request(url, {
        method: req.method,
        headers,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
      }),
      env,
    )
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch {
    json(res, 500, { error: 'dev-server' })
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`reminder dev server: ${PUBLIC_ORIGIN} (app origin: ${APP_ORIGIN})`)
})
