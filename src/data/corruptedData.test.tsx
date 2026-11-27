/**
 * こわれた記録が入っていても、アプリが壊れないことの見張り。
 *
 * ── なぜ必要か ──────────────────────────────────
 * CLAUDE.md §7 は「IndexedDB の値も信用しない前提で扱う」と決めている。
 * 純粋関数（`sanitizeMinutes` など）はその通りに書けているが、
 * **こわれた値を実際に入れて画面まで通した検査が無かった。**
 *
 * こわれ方は実際に起こりうる:
 *   - 控えの取り込みが途中で止まった（IMPORTANT_APPROVALS.md 参照）
 *   - 古い版で書いた記録に、いまは無い形のものが混ざっている
 *   - ブラウザの保存領域が壊れた
 *
 * ここで守りたいのは 1 つだけ。
 * **こわれた 1 日のせいで、他の日の記録まで見られなくならないこと。**
 * 母にとっては「アプリが開かない＝全部消えた」に見えてしまう。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { deleteDB } from 'idb'
import { App } from '@/app/App'
import { closeDB, DB_NAME, getDB } from './db'
import { LocalHealthRepository } from './localRepository'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
})

afterEach(async () => {
  await closeDB()
})

/** ふつうに使った状態を作る */
async function seedNormalUse(): Promise<string> {
  const repo = new LocalHealthRepository()
  const profile = await repo.setupNewUser({
    displayName: 'テストさん',
    goal: null,
    periodTrackingEnabled: false,
    createDefaultRewards: true,
  })

  for (const date of ['2026-08-10', '2026-08-11', '2026-08-12']) {
    await repo.saveDayRecord(profile.id, {
      date,
      activityMinutes: { walking: 30, trampoline: 30, dumbbell: 0 },
      walkingMinutes: 30,
      trampolineMinutes: 30,
      dumbbellMinutes: 0,
      ateSweets: false,
      condition: null,
      hasPain: false,
      painNote: '',
      memo: '',
      weight: null,
      isLightMode: false,
    })
  }
  return profile.id
}

/** こわれた記録を直に押し込む（正規の入口を通さない） */
async function injectBrokenRecord(userId: string, overrides: Record<string, unknown>) {
  const db = await getDB()
  await db.put('dayRecords', {
    id: `broken-${Math.random().toString(36).slice(2)}`,
    userId,
    date: '2026-08-13',
    walkingMinutes: 0,
    trampolineMinutes: 0,
    dumbbellMinutes: 0,
    ateSweets: false,
    condition: null,
    hasPain: false,
    painNote: '',
    memo: '',
    weight: null,
    isLightMode: false,
    createdAt: '2026-08-13T00:00:00.000Z',
    updatedAt: '2026-08-13T00:00:00.000Z',
    ...overrides,
  } as never)
}

/** こわれ方の見本。実際に起こりうる形だけを並べる。 */
const BROKEN_SHAPES: [string, Record<string, unknown>][] = [
  ['分数が NaN', { walkingMinutes: Number.NaN }],
  ['分数が Infinity', { trampolineMinutes: Number.POSITIVE_INFINITY }],
  ['分数が文字列', { dumbbellMinutes: '30' }],
  ['分数が負の数', { walkingMinutes: -120 }],
  ['分数が巨大な数', { walkingMinutes: 999999999 }],
  ['分数マップが null', { activityMinutes: null }],
  ['分数マップが配列', { activityMinutes: [1, 2, 3] }],
  ['分数マップの中身が文字列', { activityMinutes: { walking: 'たくさん' } }],
  ['目標の控えが壊れている', { activityTargets: { walking: 0, trampoline: -5 } }],
  ['目標の控えが null', { activityTargets: null }],
  ['体重が NaN', { weight: Number.NaN }],
  ['体重が文字列', { weight: '60kg' }],
  ['甘いものが文字列', { ateSweets: 'yes' }],
  ['体調が知らない値', { condition: 'とてもよい' }],
  ['メモが null', { memo: null }],
  ['日付の形がおかしい', { date: '2026/08/13' }],
]

describe('こわれた記録があってもアプリが開く', () => {
  for (const [label, shape] of BROKEN_SHAPES) {
    it(`${label} でも、他の記録が見られる`, async () => {
      const userId = await seedNormalUse()
      await injectBrokenRecord(userId, shape)
      await closeDB()

      render(<App />)

      // 起動して、ホームが出ること（＝全部消えたように見えない）
      expect(await screen.findByText(/テストさん/, {}, { timeout: 5000 })).toBeInTheDocument()
      expect(screen.getByText('今日のミッション')).toBeInTheDocument()
    })
  }
})

describe('こわれた値が画面に出ない', () => {
  it('NaN や undefined がそのまま表示されない', async () => {
    const userId = await seedNormalUse()
    await injectBrokenRecord(userId, {
      walkingMinutes: Number.NaN,
      weight: Number.NaN,
      activityMinutes: { walking: Number.NaN, trampoline: '30' },
    })
    await closeDB()

    render(<App />)
    await screen.findByText(/テストさん/, {}, { timeout: 5000 })

    const body = document.body.textContent ?? ''
    for (const word of ['NaN', 'undefined', 'null', 'Infinity', '[object']) {
      expect(body, `「${word}」が画面に出ている`).not.toContain(word)
    }
  })

  it('カレンダーもレポートも開ける', async () => {
    const userId = await seedNormalUse()
    await injectBrokenRecord(userId, { activityMinutes: null, weight: '60kg' })
    await closeDB()

    window.history.pushState({}, '', '/calendar')
    render(<App />)
    expect(await screen.findByText('印の見かた', {}, { timeout: 5000 })).toBeInTheDocument()

    const body = document.body.textContent ?? ''
    expect(body).not.toContain('NaN')
    expect(body).not.toContain('undefined')
  })
})

describe('こわれた記録がポイントを狂わせない', () => {
  it('ポイントが NaN にならない', async () => {
    const userId = await seedNormalUse()
    await injectBrokenRecord(userId, {
      walkingMinutes: Number.POSITIVE_INFINITY,
      activityMinutes: { walking: Number.NaN, trampoline: 999999999 },
    })
    await closeDB()

    render(<App />)
    await screen.findByText(/テストさん/, {}, { timeout: 5000 })

    const db = await getDB()
    const transactions = await db.getAll('pointTransactions')
    for (const row of transactions) {
      expect(Number.isFinite(row.points), `points が数でない: ${row.transactionKey}`).toBe(
        true,
      )
      expect(row.points).toBeGreaterThanOrEqual(0)
    }
  })

  it('同じ transactionKey が重複しない', async () => {
    const userId = await seedNormalUse()
    await injectBrokenRecord(userId, { activityMinutes: { walking: 30 } })
    await closeDB()

    render(<App />)
    await screen.findByText(/テストさん/, {}, { timeout: 5000 })

    const db = await getDB()
    const keys = (await db.getAll('pointTransactions')).map((row) => row.transactionKey)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('日付が壊れた記録の扱い', () => {
  it('読み出しから外れるだけで、DB からは消えない', async () => {
    // 消してしまうと、原因が分かっても直せなくなる。
    // 外すだけにして、DB には残しておく。
    const userId = await seedNormalUse()
    await injectBrokenRecord(userId, { date: '2026/08/13' })
    await closeDB()

    const repo = new LocalHealthRepository()
    const listed = await repo.listDayRecords(userId)
    expect(listed.some((record) => record.date === '2026/08/13')).toBe(false)

    // 一覧には出ないが、DB には残っている
    const db = await getDB()
    const raw = await db.getAll('dayRecords')
    expect(raw.some((row) => row.date === '2026/08/13'), 'DB から消えている').toBe(true)
  })

  it('壊れていない日は、そのまま全部読める', async () => {
    const userId = await seedNormalUse()
    await injectBrokenRecord(userId, { date: 'こわれた' })
    await closeDB()

    const repo = new LocalHealthRepository()
    const listed = await repo.listDayRecords(userId)
    expect(listed.map((record) => record.date)).toEqual([
      '2026-08-10',
      '2026-08-11',
      '2026-08-12',
    ])
  })

  it('2026-02-30 のような、あり得ない日付も外す', async () => {
    const userId = await seedNormalUse()
    await injectBrokenRecord(userId, { date: '2026-02-30' })
    await closeDB()

    const repo = new LocalHealthRepository()
    const listed = await repo.listDayRecords(userId)
    expect(listed.some((record) => record.date === '2026-02-30')).toBe(false)
  })
})

/* ==========================================================================
   記録以外の store
   ========================================================================== */

/** 目標の日を直に押し込む */
async function injectBrokenGoal(userId: string, overrides: Record<string, unknown>) {
  const db = await getDB()
  await db.put('goalEvents', {
    id: `broken-goal-${Math.random().toString(36).slice(2)}`,
    userId,
    title: '健康診断',
    date: '2026-12-01',
    type: 'healthCheckup',
    memo: '',
    isPrimary: true,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
    ...overrides,
  } as never)
}

describe('目標の日が壊れていてもアプリが開く', () => {
  const shapes: [string, Record<string, unknown>][] = [
    ['日付の形がおかしい', { date: '2026/12/01' }],
    ['あり得ない日付', { date: '2026-02-30' }],
    ['日付が空', { date: '' }],
    ['日付が数値', { date: 20261201 }],
    ['題名が null', { title: null }],
    ['種類が知らない値', { type: 'なにか' }],
  ]

  for (const [label, shape] of shapes) {
    it(`${label} でも起動できる`, async () => {
      const userId = await seedNormalUse()
      await injectBrokenGoal(userId, shape)
      await closeDB()

      render(<App />)
      expect(
        await screen.findByText(/テストさん/, {}, { timeout: 5000 }),
      ).toBeInTheDocument()

      const body = document.body.textContent ?? ''
      expect(body).not.toContain('NaN')
      expect(body).not.toContain('undefined')
    })
  }
})

/** ごほうびを直に押し込む */
async function injectBrokenReward(userId: string, overrides: Record<string, unknown>) {
  const db = await getDB()
  await db.put('rewards', {
    id: `broken-reward-${Math.random().toString(36).slice(2)}`,
    userId,
    title: 'おいしいお茶',
    requiredPoints: 100,
    description: '',
    redeemed: false,
    redeemedAt: null,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
    ...overrides,
  } as never)
}

describe('ごほうびが壊れていてもアプリが開く', () => {
  const shapes: [string, Record<string, unknown>][] = [
    ['必要ポイントが NaN', { requiredPoints: Number.NaN }],
    ['必要ポイントが文字列', { requiredPoints: '100' }],
    ['必要ポイントが 0', { requiredPoints: 0 }],
    ['必要ポイントが負の数', { requiredPoints: -50 }],
    ['題名が null', { title: null }],
    ['受け取り日が壊れている', { redeemed: true, redeemedAt: 'きのう' }],
  ]

  for (const [label, shape] of shapes) {
    it(`${label} でも、ごほうび画面が開ける`, async () => {
      const userId = await seedNormalUse()
      await injectBrokenReward(userId, shape)
      await closeDB()

      window.history.pushState({}, '', '/rewards')
      render(<App />)
      expect(
        await screen.findByText('目標にしているごほうび', {}, { timeout: 5000 }),
      ).toBeInTheDocument()

      const body = document.body.textContent ?? ''
      expect(body).not.toContain('NaN')
      expect(body).not.toContain('undefined')
    })
  }
})

/** 運動の設定を直に押し込む */
async function injectBrokenActivity(userId: string, overrides: Record<string, unknown>) {
  const db = await getDB()
  await db.put('activitySettings', {
    id: `broken-activity-${Math.random().toString(36).slice(2)}`,
    userId,
    name: 'ヨガ',
    emoji: '🧘',
    targetMinutes: 20,
    order: 10,
    archived: false,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
    ...overrides,
  } as never)
}

describe('運動の設定が壊れていてもアプリが開く', () => {
  const shapes: [string, Record<string, unknown>][] = [
    ['目標時間が NaN', { targetMinutes: Number.NaN }],
    ['目標時間が 0', { targetMinutes: 0 }],
    ['目標時間が文字列', { targetMinutes: '20' }],
    ['名前が null', { name: null }],
    ['名前が空', { name: '' }],
    ['並び順が NaN', { order: Number.NaN }],
  ]

  for (const [label, shape] of shapes) {
    it(`${label} でも起動できる`, async () => {
      const userId = await seedNormalUse()
      await injectBrokenActivity(userId, shape)
      await closeDB()

      render(<App />)
      expect(
        await screen.findByText(/テストさん/, {}, { timeout: 5000 }),
      ).toBeInTheDocument()

      const body = document.body.textContent ?? ''
      expect(body).not.toContain('NaN')
      expect(body).not.toContain('undefined')
    })
  }
})

/**
 * バッジの獲得記録を直に押し込む。
 *
 * ⚠️ `(userId, badgeId)` には一意制約がある。
 * `seedNormalUse` で自然に獲得するバッジ（firstStep など）を使うと
 * ConstraintError になり、**アプリの不具合と見分けがつかなくなる**。
 * 3 日ぶんの記録では絶対に取れない `thirtyDays` を使う。
 */
async function injectBrokenBadge(userId: string, overrides: Record<string, unknown>) {
  const db = await getDB()
  await db.put('userBadges', {
    id: `broken-badge-${Math.random().toString(36).slice(2)}`,
    userId,
    badgeId: 'thirtyDays',
    earnedAt: '2026-08-10T00:00:00.000Z',
    earnedDate: '2026-08-10',
    ...overrides,
  } as never)
}

describe('バッジの記録が壊れていてもアプリが開く', () => {
  const shapes: [string, Record<string, unknown>][] = [
    ['獲得日の形がおかしい', { earnedDate: '2026/08/10' }],
    ['獲得日が空', { earnedDate: '' }],
    ['獲得日が null', { earnedDate: null }],
    ['あり得ない獲得日', { earnedDate: '2026-02-30' }],
    ['知らないバッジ id', { badgeId: 'familyChallenge' }],
  ]

  it('前提: 押し込むバッジは、この記録では自然に獲得しない', async () => {
    // ここが崩れると ConstraintError になり、
    // アプリの不具合と見分けがつかなくなる
    await seedNormalUse()
    const db = await getDB()
    const earned = (await db.getAll('userBadges')).map((row) => row.badgeId)
    expect(earned.length, 'バッジが 1 つも取れていない').toBeGreaterThan(0)
    expect(earned).not.toContain('thirtyDays')
  })

  for (const [label, shape] of shapes) {
    it(`${label} でも、ごほうび画面が開ける`, async () => {
      const userId = await seedNormalUse()
      await injectBrokenBadge(userId, shape)
      await closeDB()

      window.history.pushState({}, '', '/rewards')
      render(<App />)
      expect(
        await screen.findByText('あつめたバッジ', {}, { timeout: 5000 }),
      ).toBeInTheDocument()

      const body = document.body.textContent ?? ''
      expect(body).not.toContain('NaN')
      expect(body).not.toContain('undefined')
      expect(body).not.toContain('Invalid')
    })

    it(`${label} でも、レポート画面が開ける`, async () => {
      // 「今月集めたバッジ」の数え上げは、獲得した日から月を取り出す。
      // 日付を空にして逃がすと、こんどはそこで例外になりうる。
      const userId = await seedNormalUse()
      await injectBrokenBadge(userId, shape)
      await closeDB()

      window.history.pushState({}, '', '/report')
      render(<App />)
      expect(
        await screen.findByText('今月できたこと', {}, { timeout: 5000 }),
      ).toBeInTheDocument()

      const body = document.body.textContent ?? ''
      expect(body).not.toContain('NaN')
      expect(body).not.toContain('undefined')
    })
  }
})

/** 生理の記録を直に押し込む */
async function injectBrokenPeriod(userId: string, overrides: Record<string, unknown>) {
  const db = await getDB()
  await db.put('periodRecords', {
    id: `broken-period-${Math.random().toString(36).slice(2)}`,
    userId,
    startDate: '2026-08-05',
    endDate: '2026-08-10',
    cycleLengthDays: null,
    symptoms: [],
    memo: '',
    createdAt: '2026-08-05T00:00:00.000Z',
    updatedAt: '2026-08-05T00:00:00.000Z',
    ...overrides,
  } as never)
}

describe('からだの記録が壊れていてもアプリが開く', () => {
  const shapes: [string, Record<string, unknown>][] = [
    ['はじまった日の形がおかしい', { startDate: '2026/08/05' }],
    ['はじまった日が空', { startDate: '' }],
    ['終わった日が壊れている', { endDate: 'きのう' }],
    ['あり得ない日付', { startDate: '2026-02-30' }],
    ['症状が null', { symptoms: null }],
    ['症状が文字列', { symptoms: 'つらい' }],
  ]

  for (const [label, shape] of shapes) {
    it(`${label} でも起動できる`, async () => {
      const userId = await seedNormalUse()
      await injectBrokenPeriod(userId, shape)
      await closeDB()

      render(<App />)
      expect(
        await screen.findByText(/テストさん/, {}, { timeout: 5000 }),
      ).toBeInTheDocument()

      const body = document.body.textContent ?? ''
      expect(body).not.toContain('NaN')
      expect(body).not.toContain('undefined')
    })
  }
})

/** ポイントの記録を直に押し込む */
async function injectBrokenTransaction(userId: string, overrides: Record<string, unknown>) {
  const db = await getDB()
  await db.put('pointTransactions', {
    id: `broken-tx-${Math.random().toString(36).slice(2)}`,
    userId,
    transactionKey: '2026-08-13:manual',
    points: 10,
    reason: 'テスト',
    targetDate: '2026-08-13',
    createdAt: '2026-08-13T00:00:00.000Z',
    ...overrides,
  } as never)
}

describe('ポイントの記録が壊れていてもアプリが開く', () => {
  const shapes: [string, Record<string, unknown>][] = [
    ['ポイントが NaN', { points: Number.NaN }],
    ['ポイントが文字列', { points: '10' }],
    ['ポイントが Infinity', { points: Number.POSITIVE_INFINITY }],
    ['対象日が壊れている', { targetDate: '2026/08/13' }],
    ['理由が null', { reason: null }],
  ]

  for (const [label, shape] of shapes) {
    it(`${label} でも、ためたポイントが数として出る`, async () => {
      const userId = await seedNormalUse()
      await injectBrokenTransaction(userId, shape)
      await closeDB()

      window.history.pushState({}, '', '/rewards')
      render(<App />)
      await screen.findByText('ためたポイント', {}, { timeout: 5000 })

      const body = document.body.textContent ?? ''
      expect(body).not.toContain('NaN')
      expect(body).not.toContain('undefined')
      expect(body).not.toContain('Infinity')
    })
  }
})

/** プロフィールを壊す（上書き） */
async function breakProfile(userId: string, overrides: Record<string, unknown>) {
  const db = await getDB()
  const current = await db.get('profiles', userId)
  await db.put('profiles', { ...current, ...overrides } as never)
}

describe('プロフィールが壊れていてもアプリが開く', () => {
  const shapes: [string, Record<string, unknown>][] = [
    ['名前が null', { displayName: null }],
    ['名前が空', { displayName: '' }],
    ['名前が数値', { displayName: 12345 }],
    ['作成日が壊れている', { createdAt: 'むかし' }],
  ]

  for (const [label, shape] of shapes) {
    it(`${label} でも起動できる`, async () => {
      const userId = await seedNormalUse()
      await breakProfile(userId, shape)
      await closeDB()

      render(<App />)
      // 名前が読めなくても、ホームまでは進めること
      expect(
        await screen.findByText('今日のミッション', {}, { timeout: 5000 }),
      ).toBeInTheDocument()

      const body = document.body.textContent ?? ''
      expect(body).not.toContain('NaN')
      expect(body).not.toContain('undefined')
      expect(body).not.toContain('null')
    })
  }
})

/** 設定を壊す（上書き） */
async function breakSettings(
  store: 'appSettings' | 'notificationSettings',
  userId: string,
  overrides: Record<string, unknown>,
) {
  const db = await getDB()
  const current = await db.get(store, userId)
  await db.put(store, { ...current, ...overrides } as never)
}

describe('設定が壊れていてもアプリが開く', () => {
  const appShapes: [string, Record<string, unknown>][] = [
    ['からだの記録の設定が文字列', { periodTrackingEnabled: 'yes' }],
    ['はじめての設定の完了印が壊れている', { onboardingCompleted: 'done' }],
  ]

  for (const [label, shape] of appShapes) {
    it(`${label} でも起動できる`, async () => {
      const userId = await seedNormalUse()
      await breakSettings('appSettings', userId, shape)
      await closeDB()

      render(<App />)
      expect(
        await screen.findByText(/テストさん|なんとお呼びしますか/, {}, { timeout: 5000 }),
      ).toBeInTheDocument()
    })
  }

  it('通知の設定が壊れていても、せってい画面が開ける', async () => {
    const userId = await seedNormalUse()
    await breakSettings('notificationSettings', userId, {
      enabled: 'yes',
      hour: Number.NaN,
      minute: '30',
    })
    await closeDB()

    window.history.pushState({}, '', '/settings')
    render(<App />)
    expect(
      await screen.findByRole('heading', { name: '設定' }, { timeout: 5000 }),
    ).toBeInTheDocument()

    const body = document.body.textContent ?? ''
    expect(body).not.toContain('NaN')
    expect(body).not.toContain('undefined')
  })
})

describe('検査そのものが空振りしていないこと', () => {
  it('こわれた記録が本当に DB に入っている', async () => {
    const userId = await seedNormalUse()
    await injectBrokenRecord(userId, { walkingMinutes: Number.NaN })

    const db = await getDB()
    const rows = await db.getAll('dayRecords')
    const broken = rows.find((row) => row.date === '2026-08-13')
    expect(broken, 'こわれた記録が入っていない（検査の意味が無い）').toBeTruthy()
  })

  it('こわれ方の見本が十分な数ある', () => {
    expect(BROKEN_SHAPES.length).toBeGreaterThanOrEqual(10)
  })
})

/* ==========================================================================
   作業時間（v4 で足した store）
   ========================================================================== */

/** 壊れた作業時間を押し込む */
async function injectBrokenWorkLog(
  userId: string,
  overrides: Record<string, unknown>,
): Promise<void> {
  const db = await getDB()
  await db.put('workLogs', {
    id: 'broken-work',
    userId,
    date: '2026-08-11',
    minutes: 420,
    createdAt: '2026-08-11T00:00:00.000Z',
    updatedAt: '2026-08-11T00:00:00.000Z',
    ...overrides,
  } as never)
}

describe('作業時間が壊れていてもアプリが開く', () => {
  const shapes: [string, Record<string, unknown>][] = [
    ['分が文字列', { minutes: '420' }],
    ['分が null', { minutes: null }],
    ['分が NaN', { minutes: Number.NaN }],
    ['分が Infinity', { minutes: Number.POSITIVE_INFINITY }],
    ['分が負の数', { minutes: -300 }],
    ['分が大きすぎる', { minutes: 999999 }],
    ['分が小数', { minutes: 90.7 }],
    ['分が無い', { minutes: undefined }],
    ['日付の形がおかしい', { date: '2026/08/11' }],
    ['日付が空', { date: '' }],
    ['あり得ない日付', { date: '2026-02-30' }],
  ]

  for (const [label, shape] of shapes) {
    it(`${label} でも、カレンダーが開ける`, async () => {
      const userId = await seedNormalUse()
      await injectBrokenWorkLog(userId, shape)
      await closeDB()

      window.history.pushState({}, '', '/calendar')
      render(<App />)
      expect(
        await screen.findByText('印の見かた', {}, { timeout: 5000 }),
      ).toBeInTheDocument()

      const body = document.body.textContent ?? ''
      expect(body).not.toContain('NaN')
      expect(body).not.toContain('undefined')
      expect(body).not.toContain('Infinity')
      expect(body).not.toContain('Invalid')
    })

    it(`${label} でも、記録画面が開ける`, async () => {
      const userId = await seedNormalUse()
      await injectBrokenWorkLog(userId, shape)
      await closeDB()

      window.history.pushState({}, '', '/record')
      render(<App />)
      expect(
        await screen.findByText('作業時間（任意）', {}, { timeout: 5000 }),
      ).toBeInTheDocument()

      const body = document.body.textContent ?? ''
      expect(body).not.toContain('NaN')
      expect(body).not.toContain('undefined')
    })
  }

  it('壊れた作業時間があっても、ポイントは変わらない', async () => {
    const userId = await seedNormalUse()
    const repo = new LocalHealthRepository()
    const before = await repo.listPointTransactions(userId)

    await injectBrokenWorkLog(userId, { minutes: Number.NaN })
    await repo.refreshPoints(userId)

    const after = await repo.listPointTransactions(userId)
    expect(after.map((r) => r.transactionKey).sort()).toEqual(
      before.map((r) => r.transactionKey).sort(),
    )
  })

  it('検査が空振りしていない（壊れた作業時間が本当に入っている）', async () => {
    const userId = await seedNormalUse()
    await injectBrokenWorkLog(userId, { minutes: Number.NaN })

    const db = await getDB()
    const rows = await db.getAll('workLogs')
    expect(rows, 'こわれた作業時間が入っていない（検査の意味が無い）').toHaveLength(1)
  })
})

/* ==========================================================================
   登山チャレンジ（v5 で足した store）
   ========================================================================== */

/** 壊れた登山チャレンジを押し込む */
async function injectBrokenClimb(
  userId: string,
  overrides: Record<string, unknown>,
): Promise<void> {
  const db = await getDB()
  await db.put('climbChallenges', {
    userId,
    startedDate: '2026-08-10',
    startedAt: '2026-08-10T00:00:00.000Z',
    updatedAt: '2026-08-10T00:00:00.000Z',
    ...overrides,
  } as never)
}

describe('登山チャレンジが壊れていてもアプリが開く', () => {
  const shapes: [string, Record<string, unknown>][] = [
    ['始めた日の形がおかしい', { startedDate: '2026/08/10' }],
    ['始めた日が空', { startedDate: '' }],
    ['始めた日が null', { startedDate: null }],
    ['始めた日が数値', { startedDate: 20260810 }],
    ['あり得ない始めた日', { startedDate: '2026-02-30' }],
    ['始めた日が無い', { startedDate: undefined }],
  ]

  for (const [label, shape] of shapes) {
    it(`${label} でも、登山の画面が開ける`, async () => {
      const userId = await seedNormalUse()
      await injectBrokenClimb(userId, shape)
      await closeDB()

      window.history.pushState({}, '', '/climb')
      render(<App />)
      expect(
        await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' }, { timeout: 5000 }),
      ).toBeInTheDocument()

      const body = document.body.textContent ?? ''
      expect(body).not.toContain('NaN')
      expect(body).not.toContain('undefined')
      expect(body).not.toContain('Invalid')
    })

    it(`${label} でも、ホームが開ける`, async () => {
      const userId = await seedNormalUse()
      await injectBrokenClimb(userId, shape)
      await closeDB()

      window.history.pushState({}, '', '/')
      render(<App />)
      expect(await screen.findByText(/テストさん/, {}, { timeout: 5000 })).toBeInTheDocument()

      const body = document.body.textContent ?? ''
      expect(body).not.toContain('NaN')
      expect(body).not.toContain('undefined')
    })
  }

  it('壊れた始めた日は「未開始」として扱う（でたらめな日から登らせない）', async () => {
    const userId = await seedNormalUse()
    await injectBrokenClimb(userId, { startedDate: '2026/08/10' })
    await closeDB()

    const repo = new LocalHealthRepository()
    expect(await repo.getClimbChallenge(userId)).toBeNull()
  })

  it('壊れた登山チャレンジがあっても、ポイントは変わらない', async () => {
    const userId = await seedNormalUse()
    const repo = new LocalHealthRepository()
    const before = await repo.listPointTransactions(userId)

    await injectBrokenClimb(userId, { startedDate: null })
    await repo.refreshPoints(userId)

    const after = await repo.listPointTransactions(userId)
    expect(after.map((r) => r.transactionKey).sort()).toEqual(
      before.map((r) => r.transactionKey).sort(),
    )
  })

  it('検査が空振りしていない（壊れたチャレンジが本当に入っている）', async () => {
    const userId = await seedNormalUse()
    await injectBrokenClimb(userId, { startedDate: null })

    const db = await getDB()
    const rows = await db.getAll('climbChallenges')
    expect(rows, 'こわれたチャレンジが入っていない（検査の意味が無い）').toHaveLength(1)
  })
})
