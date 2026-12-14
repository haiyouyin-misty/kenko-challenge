/**
 * メールリマインドを、アプリの画面から通しで確かめる（2026-10-19）。
 *
 *   本物のアプリ → 本物の通信部品（reminderApi）→ 本物のサーバー（createHandler）→ 本物の SQL
 *
 * をつないで動かす（サーバーの保存は Node の SQLite、メールは溜めるだけ）。
 * 通信はすべて記録し、**何を送ったか**を中身まで確かめる（依頼の §45 Network 監査）。
 *
 * テストの「今日」は 2026-08-19（水）12:00 JST に固定してある（src/test/setup.ts）。
 * メールアドレスはすべて example.com（実在しない）。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME, getDB } from '@/data/db'
import { closeReminderDB, REMINDER_DB_NAME } from '@/data/reminderDb'
import { createReminderApi } from '@/data/reminderApi'
import { localRepository } from '@/data/localRepository'
import { FIXED_NOW } from '@/test/setup'
import {
  createTestServer,
  jst,
  linkFrom,
  PUBLIC_ORIGIN,
  type TestServer,
} from '../../reminder-worker/test/helpers.ts'

const MOTHER_MAIL = 'mother-test@example.com'
const SON_MAIL = 'son-test@example.com'
const TODAY = '2026-08-19'

interface Logged {
  method: string
  path: string
  body: Record<string, unknown> | null
}

interface Network {
  offline: boolean
  failing: boolean
}

/** アプリとサーバーをつなぎ、通信をすべて記録する */
function connect(server: TestServer) {
  const log: Logged[] = []
  const network: Network = { offline: false, failing: false }
  const api = createReminderApi(PUBLIC_ORIGIN, async (url, init) => {
    log.push({
      method: init.method ?? 'GET',
      path: new URL(url).pathname,
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null,
    })
    if (network.offline) throw new TypeError('network unavailable')
    if (network.failing) {
      return new Response(JSON.stringify({ error: 'server' }), { status: 500 })
    }
    return server.fetchLike(url, init)
  })
  return { api, log, network }
}

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  await closeReminderDB()
  await deleteDB(REMINDER_DB_NAME)
  window.history.pushState({}, '', '/')
})

afterEach(async () => {
  await closeDB()
  await closeReminderDB()
})

async function completeOnboarding(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText('健康チャレンジ')
  await user.type(screen.getByLabelText('なんとお呼びしますか？'), 'テスト花子')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('はじめは、この4つから')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('目標にする日はありますか？')
  await user.click(screen.getByRole('button', { name: '今日から始める' }))
  await screen.findByText(/テスト花子さん/)
}

function go(path: string) {
  window.history.pushState({}, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

async function openSettings() {
  /* いったん別の画面へ移り、**設定の画面が消えたのを待ってから**開き直す
     （続けて切り替えると React がまとめてしまい、開き直したことにならない） */
  go('/')
  await waitFor(() =>
    expect(screen.queryByRole('heading', { level: 1, name: '設定' })).toBeNull(),
  )
  go('/settings')
  await screen.findByRole('heading', { level: 1, name: '設定' })
}

/** 1 人目（母）の今日の記録をホームから入れる */
async function recordWalking(user: ReturnType<typeof userEvent.setup>) {
  go('/')
  const walking = await screen.findByRole('button', { name: 'ウォーキング 30分' })
  await user.click(walking)
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
      'aria-pressed',
      'true',
    ),
  )
  for (let i = 0; i < 8; i += 1) {
    const close = screen.queryByRole('button', { name: 'やった！' })
    if (!close) break
    await user.click(close)
  }
}

/** 2 人目（息子）の今日の記録を入れる */
async function recordSon(user: ReturnType<typeof userEvent.setup>) {
  go(`/person/son/record/${TODAY}`)
  await screen.findByRole('heading', { level: 1, name: '息子さんの記録' })
  await user.type(screen.getByLabelText('腕立て伏せ（回）'), '30')
  await user.click(screen.getByRole('button', { name: '保存する' }))
  await screen.findByRole('heading', { level: 1, name: 'カレンダー' })
}

/** 設定の画面で、その人のリマインドを始める（確認メールのボタンを押すところまで） */
async function enableReminder(
  user: ReturnType<typeof userEvent.setup>,
  server: TestServer,
  personId: 'mother' | 'son',
  email: string,
) {
  await openSettings()
  const card = await screen.findByTestId(`reminder-${personId}`)
  await user.click(within(card).getByRole('button', { name: 'メールで知らせてもらう' }))
  await user.type(within(card).getByLabelText('送り先のメールアドレス'), email)
  await user.click(
    within(card).getByRole('button', { name: 'この内容で始める（確認メールを送る）' }),
  )
  await within(card).findByText(/確認メールを送りました/)

  const confirmMail = [...server.outbox].reverse().find((mail) => mail.to === email)!
  const pressed = await server.pressLink('/confirm', linkFrom(confirmMail, '/confirm'))
  expect(pressed.status).toBe(200)

  // 開き直すと「リマインド中」になる（サーバーへ確かめ直す）
  await openSettings()
  await within(await screen.findByTestId(`reminder-${personId}`)).findByText(/リマインド中/)
}

/** 健康の記録（mother-health-app）の全 store。store 名は書き並べない */
async function snapshotHealth(): Promise<Record<string, unknown[]>> {
  const db = await getDB()
  const out: Record<string, unknown[]> = {}
  for (const name of Array.from(db.objectStoreNames)) {
    const rows = (await db.getAll(name as never)) as unknown[]
    out[name] = rows
      .map((row) => JSON.parse(JSON.stringify(row)) as unknown)
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
  }
  return out
}

function reminders(server: TestServer, email: string) {
  return server.sentTo(email).filter((mail) => mail.subject.includes('お知らせ'))
}

describe('【§32 / §33】最初は OFF。自分で始めるまで何も送らない', () => {
  it('アップデートしただけでは、通信もメールも 0', async () => {
    const server = createTestServer()
    server.setNow(FIXED_NOW.toISOString())
    const { api, log } = connect(server)
    const user = userEvent.setup()
    render(<App reminderApi={api} />)
    await completeOnboarding(user)
    await recordWalking(user)
    await recordSon(user)

    await openSettings()
    for (const personId of ['mother', 'son']) {
      expect(within(screen.getByTestId(`reminder-${personId}`)).getByText(/使っていません/)).toBeInTheDocument()
    }
    // 名前はカレンダーと同じ（中の id は固定）
    expect(screen.getByRole('heading', { level: 3, name: '母さん' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: '息子さん' })).toBeInTheDocument()

    await server.cron(jst(`${TODAY} 18:00`))
    expect(log).toEqual([])
    expect(server.outbox).toEqual([])
  }, 60000)

  it('サーバーの場所が決まっていないビルドでは、リマインドの欄を出さず、一切通信しない', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordWalking(user)
    await openSettings()
    expect(screen.queryByRole('heading', { name: 'メールリマインド' })).toBeNull()
    expect(screen.getByText('記録はこのブラウザ内に保存され、アプリから外部へ自動送信されません。')).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  }, 40000)
})

describe('【§37〜§39 / §45】始める → 記録 → 目印だけ送る → 送るかどうか', () => {
  it('母・息子を別々に始め、記録した人には送らず、まだの人にだけ送る', async () => {
    const server = createTestServer()
    server.setNow(FIXED_NOW.toISOString())
    const { api, log } = connect(server)
    const user = userEvent.setup()
    render(<App reminderApi={api} />)
    await completeOnboarding(user)

    const healthBefore = await snapshotHealth()

    await enableReminder(user, server, 'mother', MOTHER_MAIL)
    await enableReminder(user, server, 'son', SON_MAIL)

    // 確認メールの宛名は、カレンダーの名前
    const confirm = server.sentTo(MOTHER_MAIL).find((mail) => mail.subject.includes('確認'))!
    expect(confirm.text.startsWith('母さん')).toBe(true)

    // 【§44】リマインドを始めても、健康の記録は 1 バイトも変わらない
    expect(await snapshotHealth()).toEqual(healthBefore)

    // 母が記録する → 母の目印だけが送られる
    await recordWalking(user)
    await waitFor(() =>
      expect(log.filter((entry) => entry.path === '/v1/markers').map((entry) => entry.body)).toEqual([
        { personId: 'mother', localDate: TODAY, recorded: true },
      ]),
    )

    // 18:00: 母は記録済み → 送らない / 息子は未記録 → 送る
    await server.cron(jst(`${TODAY} 18:00`))
    expect(reminders(server, MOTHER_MAIL)).toHaveLength(0)
    expect(reminders(server, SON_MAIL)).toHaveLength(1)

    // 息子が記録する → 息子の目印 → 20:00 は息子にも送らない
    server.setNow(jst(`${TODAY} 18:30`))
    await recordSon(user)
    await waitFor(() =>
      expect(
        log.filter((entry) => entry.path === '/v1/markers').map((entry) => entry.body),
      ).toContainEqual({ personId: 'son', localDate: TODAY, recorded: true }),
    )
    await server.cron(jst(`${TODAY} 20:00`))
    await server.cron(jst(`${TODAY} 22:00`))
    expect(reminders(server, MOTHER_MAIL)).toHaveLength(0)
    expect(reminders(server, SON_MAIL)).toHaveLength(1)

    /* ---- 【§45】通信の中身の監査 ---- */
    const allowedKeys: Record<string, string[]> = {
      '/v1/installations': ['installationId', 'secret'],
      '/v1/markers': ['localDate', 'personId', 'recorded'],
      '/v1/people/mother': [
        'displayName',
        'email',
        'endMinutes',
        'intervalMinutes',
        'startMinutes',
        'timeZone',
      ],
      '/v1/people/son': [
        'displayName',
        'email',
        'endMinutes',
        'intervalMinutes',
        'startMinutes',
        'timeZone',
      ],
    }
    expect(log.length).toBeGreaterThan(0)
    for (const entry of log) {
      if (!entry.body) continue
      expect(Object.keys(entry.body).sort(), `${entry.method} ${entry.path}`).toEqual(
        allowedKeys[entry.path],
      )
    }
    const healthWords = [
      'walking',
      'trampoline',
      'dumbbell',
      'activityMinutes',
      'pushUps',
      'sitUps',
      'gripReps',
      'workMinutes',
      'weight',
      'condition',
      'memo',
      'points',
      'badge',
      'reward',
      'climb',
      'ウォーキング',
      'テスト花子',
    ]
    const sent = JSON.stringify(log.map((entry) => entry.body))
    for (const word of healthWords) {
      expect(sent, `送った中身に「${word}」`).not.toContain(word)
    }
    // 目印は「はい」だけ。記録していない日・人の「いいえ」は送らない
    expect(
      log.filter((entry) => entry.path === '/v1/markers' && entry.body?.recorded === false),
    ).toEqual([])
  }, 120000)

  it('テストメールは確認済みの人にだけ。中身に健康の記録は無い', async () => {
    const server = createTestServer()
    server.setNow(FIXED_NOW.toISOString())
    const { api } = connect(server)
    const user = userEvent.setup()
    render(<App reminderApi={api} />)
    await completeOnboarding(user)
    await enableReminder(user, server, 'mother', MOTHER_MAIL)

    const card = screen.getByTestId('reminder-mother')
    await user.click(within(card).getByRole('button', { name: 'テストメールを送る' }))
    await within(card).findByText(/テストメールを送りました/)
    const test = server.sentTo(MOTHER_MAIL).find((mail) => mail.subject.includes('テスト'))!
    expect(test.text).toContain('これはテストメールです')
    // 息子さんはまだ始めていないので、ボタン自体が無い
    expect(
      within(screen.getByTestId('reminder-son')).queryByRole('button', { name: 'テストメールを送る' }),
    ).toBeNull()
  }, 60000)

  it('メールアドレスの形がおかしければ、送らずにその場で伝える', async () => {
    const server = createTestServer()
    server.setNow(FIXED_NOW.toISOString())
    const { api, log } = connect(server)
    const user = userEvent.setup()
    render(<App reminderApi={api} />)
    await completeOnboarding(user)
    await openSettings()
    const card = screen.getByTestId('reminder-mother')
    await user.click(within(card).getByRole('button', { name: 'メールで知らせてもらう' }))
    // 初めて始めるときは、サーバーで使う情報を先に見せる
    expect(within(card).getByText(/運動の内容・回数・時間・体重・体調などの記録は送りません/)).toBeInTheDocument()
    await user.type(within(card).getByLabelText('送り先のメールアドレス'), 'not-an-email')
    await user.click(
      within(card).getByRole('button', { name: 'この内容で始める（確認メールを送る）' }),
    )
    expect(await within(card).findByText(/メールアドレスの形を確かめてください/)).toBeInTheDocument()
    expect(log).toEqual([])
  }, 40000)
})

describe('【§42 / §7】電波が無いとき', () => {
  it('記録は保存でき、目印は控えに残り、つながったら送り直す', async () => {
    const server = createTestServer()
    server.setNow(FIXED_NOW.toISOString())
    const { api, log, network } = connect(server)
    const user = userEvent.setup()
    render(<App reminderApi={api} />)
    await completeOnboarding(user)
    await enableReminder(user, server, 'mother', MOTHER_MAIL)

    network.offline = true
    await recordWalking(user)
    // 記録そのものは端末に保存されている
    const db = await getDB()
    expect((await db.getAll('dayRecords')).map((row) => row.date)).toEqual([TODAY])
    await waitFor(() =>
      expect(log.filter((entry) => entry.path === '/v1/markers').length).toBeGreaterThan(0),
    )

    await openSettings()
    expect(await screen.findByTestId('reminder-pending')).toBeInTheDocument()

    // 【§7 の制約】サーバーは記録を知らないので、この間はメールが届いてしまう
    await server.cron(jst(`${TODAY} 18:00`))
    expect(reminders(server, MOTHER_MAIL)).toHaveLength(1)

    // つながった → 送り直す（待ち時間を過ぎてから）
    network.offline = false
    vi.setSystemTime(new Date(FIXED_NOW.getTime() + 5 * 60_000))
    window.dispatchEvent(new Event('online'))
    await waitFor(() => expect(screen.queryByTestId('reminder-pending')).toBeNull())

    // 以後は送らない
    await server.cron(jst(`${TODAY} 20:00`))
    await server.cron(jst(`${TODAY} 22:00`))
    expect(reminders(server, MOTHER_MAIL)).toHaveLength(1)
  }, 90000)
})

describe('【§43】サーバーが壊れていても、アプリは使える', () => {
  it('通信が失敗しても、記録の保存とポイントはいつもどおり', async () => {
    const server = createTestServer()
    server.setNow(FIXED_NOW.toISOString())
    const { api, network } = connect(server)
    const user = userEvent.setup()
    render(<App reminderApi={api} />)
    await completeOnboarding(user)
    await enableReminder(user, server, 'mother', MOTHER_MAIL)

    network.failing = true
    await recordWalking(user)
    const db = await getDB()
    expect(await db.getAll('dayRecords')).toHaveLength(1)
    expect((await db.getAll('pointTransactions')).length).toBeGreaterThan(0)

    // 画面は壊れない（設定も開ける）
    await openSettings()
    expect(screen.getByRole('heading', { name: 'メールリマインド' })).toBeInTheDocument()
  }, 60000)

  it('始めるときにサーバーが壊れていたら、やさしい言葉で伝える（技術的な文字列は出さない）', async () => {
    const server = createTestServer()
    const { api, network } = connect(server)
    network.failing = true
    const user = userEvent.setup()
    render(<App reminderApi={api} />)
    await completeOnboarding(user)
    await openSettings()
    const card = screen.getByTestId('reminder-mother')
    await user.click(within(card).getByRole('button', { name: 'メールで知らせてもらう' }))
    await user.type(within(card).getByLabelText('送り先のメールアドレス'), MOTHER_MAIL)
    await user.click(
      within(card).getByRole('button', { name: 'この内容で始める（確認メールを送る）' }),
    )
    expect(
      await within(card).findByText('いまはリマインドの設定を変えられませんでした。しばらくしてから、もう一度お試しください。'),
    ).toBeInTheDocument()
    expect(within(card).queryByText(/500|error|server/i)).toBeNull()
  }, 40000)
})

describe('【§35 / §36】控え・止める・すべて消す', () => {
  it('健康の控え（バックアップ）に、メールアドレスや端末の合言葉は入らない', async () => {
    const server = createTestServer()
    server.setNow(FIXED_NOW.toISOString())
    const { api } = connect(server)
    const user = userEvent.setup()
    render(<App reminderApi={api} />)
    await completeOnboarding(user)
    await enableReminder(user, server, 'mother', MOTHER_MAIL)

    const profile = await localRepository.getAnyProfile()
    const backup = JSON.stringify(await localRepository.exportAll(profile!.id))
    expect(backup).not.toContain(MOTHER_MAIL)
    expect(backup).not.toContain('example.com')
    // 端末の合言葉・リマインドの保存（別のデータベース）の欄が無い
    // （既存の notificationSettings にある「reminderTime」等は、以前からある使っていない欄）
    expect(backup).not.toMatch(/installationId|"secret"|remoteStatus|consentedAt|outbox/)
    expect(Object.keys(JSON.parse(backup))).not.toContain('reminderSettings')
  }, 60000)

  it('OFF にすると、その人の設定がサーバーから消える（もう 1 人はそのまま）', async () => {
    const server = createTestServer()
    server.setNow(FIXED_NOW.toISOString())
    const { api } = connect(server)
    const user = userEvent.setup()
    render(<App reminderApi={api} />)
    await completeOnboarding(user)
    await enableReminder(user, server, 'mother', MOTHER_MAIL)
    await enableReminder(user, server, 'son', SON_MAIL)

    const card = screen.getByTestId('reminder-mother')
    await user.click(within(card).getByRole('button', { name: 'リマインドを止める' }))
    await within(card).findByText(/リマインドを止めました/)
    const configs = server.db.raw.prepare('SELECT person_id, email FROM reminder_configs').all()
    expect(configs).toEqual([{ person_id: 'son', email: SON_MAIL }])
    expect(within(card).getByText(/使っていません/)).toBeInTheDocument()
    expect(within(screen.getByTestId('reminder-son')).getByText(/リマインド中/)).toBeInTheDocument()
  }, 90000)

  it('すべて消すと、サーバーの設定・端末のリマインドの保存・健康の記録が全部消える', async () => {
    const server = createTestServer()
    server.setNow(FIXED_NOW.toISOString())
    const { api } = connect(server)
    const user = userEvent.setup()
    render(<App reminderApi={api} />)
    await completeOnboarding(user)
    await enableReminder(user, server, 'mother', MOTHER_MAIL)
    await recordWalking(user)

    await openSettings()
    await user.click(screen.getByRole('button', { name: 'すべての記録を消す' }))
    expect(screen.getByText(/メールリマインドも止めて/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'すべて消す' }))
    await screen.findByLabelText('なんとお呼びしますか？')

    for (const table of ['installations', 'reminder_configs', 'recorded_markers']) {
      expect(server.db.raw.prepare(`SELECT * FROM ${table}`).all(), table).toEqual([])
    }
    const names = (await indexedDB.databases()).map((db) => db.name)
    expect(names).not.toContain(REMINDER_DB_NAME)
    expect((await (await getDB()).getAll('dayRecords')).length).toBe(0)
  }, 90000)

  it('サーバーの側で先に消えていた（この端末を知らない）ときも、そのまま消せる', async () => {
    const server = createTestServer()
    server.setNow(FIXED_NOW.toISOString())
    const { api } = connect(server)
    const user = userEvent.setup()
    render(<App reminderApi={api} />)
    await completeOnboarding(user)
    await enableReminder(user, server, 'mother', MOTHER_MAIL)
    await recordWalking(user)

    // サーバーのデータが（片付けなどで）先に無くなった
    server.db.raw.exec('DELETE FROM reminder_configs; DELETE FROM installations;')

    await openSettings()
    await user.click(screen.getByRole('button', { name: 'すべての記録を消す' }))
    await user.click(screen.getByRole('button', { name: 'すべて消す' }))
    await screen.findByLabelText('なんとお呼びしますか？')
    expect((await (await getDB()).getAll('dayRecords')).length).toBe(0)
  }, 90000)

  it('電波が無くてサーバーへ伝えられないときは、消さずに知らせ、それでも消すかを選べる', async () => {
    const server = createTestServer()
    server.setNow(FIXED_NOW.toISOString())
    const { api, network } = connect(server)
    const user = userEvent.setup()
    render(<App reminderApi={api} />)
    await completeOnboarding(user)
    await enableReminder(user, server, 'mother', MOTHER_MAIL)
    await recordWalking(user)

    network.offline = true
    await openSettings()
    await user.click(screen.getByRole('button', { name: 'すべての記録を消す' }))
    await user.click(screen.getByRole('button', { name: 'すべて消す' }))
    expect(await screen.findByText(/止める連絡ができませんでした/)).toBeInTheDocument()
    // まだ消していない
    expect((await (await getDB()).getAll('dayRecords')).length).toBe(1)

    await user.click(screen.getByRole('button', { name: /記録は今すぐ消す/ }))
    await screen.findByLabelText('なんとお呼びしますか？')
    expect((await (await getDB()).getAll('dayRecords')).length).toBe(0)
  }, 90000)
})
