/**
 * 登山チャレンジを、画面から使ったときのテスト。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P0 登山を始めても・進んでも、既存のデータが 1 つも変わらない
 * P0 ごほうびと交換しても山を下らない
 * P0 始める前のポイントで、いきなり山頂へ行かない
 * P1 体を動かすと山が進む（1pt = 1m）
 * P1 山頂まであとどれくらいかが分かる
 * P1 休んでも責めない
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME } from '@/data/db'
import { localRepository } from '@/data/localRepository'
import { MOUNTAINS } from '@/domain/climb'
import type { DayRecordInput } from '@/domain/types'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
})

afterEach(async () => {
  await closeDB()
})

async function completeOnboarding(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText('健康チャレンジ')
  await user.type(screen.getByLabelText('なんとお呼びしますか？'), 'テスト太郎')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('はじめは、この4つから')
  await user.click(screen.getByRole('button', { name: 'つぎへ' }))
  await screen.findByText('目標にする日はありますか？')
  await user.click(screen.getByRole('button', { name: '今日から始める' }))
  await screen.findByText(/テスト太郎さん/)
}

/** 登山チャレンジの画面を開く */
/**
 * 挑戦する山をえらぶ画面（`/climb`）を開く。
 *
 * ⚠️ 2026-09-10 に登山は 2 階層になった。
 * こまかい数字（現在地・残り・今日ぶん）は
 * **山の詳細**（`/climb/:level`）に移っている。
 * 数字を確かめるテストは `openMountain()` を使うこと。
 */
async function openClimb() {
  window.history.pushState({}, '', '/climb')
  window.dispatchEvent(new PopStateEvent('popstate'))
  await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' })
}

/** 山の詳細（`/climb/:level`）を開く。既定はいま登っている 1 つめ。 */
async function openMountain(level = 1) {
  window.history.pushState({}, '', `/climb/${level}`)
  window.dispatchEvent(new PopStateEvent('popstate'))
  await screen.findByRole('heading', { level: 1, name: new RegExp(`LEVEL ${level}`) })
}

/** 始める */
async function startChallenge(user: ReturnType<typeof userEvent.setup>) {
  await openClimb()
  await user.click(screen.getByRole('button', { name: /登山を始める/ }))
  await screen.findByText(/山頂まで あと/)
}

/** ウォーキング30分を記録する（10pt = 10m） */
async function recordWalking(user: ReturnType<typeof userEvent.setup>) {
  window.history.pushState({}, '', '/')
  window.dispatchEvent(new PopStateEvent('popstate'))
  const button = await screen.findByRole('button', { name: 'ウォーキング 30分' })
  await user.click(button)
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })
  // お祝いが出ていれば閉じる
  for (let i = 0; i < 8; i += 1) {
    const close = screen.queryByRole('button', { name: 'やった！' })
    if (!close) break
    await user.click(close)
  }
}

async function snapshot(userId: string) {
  return {
    records: await localRepository.listDayRecords(userId),
    points: await localRepository.listPointTransactions(userId),
    badges: await localRepository.listUserBadges(userId),
    rewards: await localRepository.listRewards(userId),
    activities: await localRepository.listActivities(userId),
    goals: await localRepository.listGoalEvents(userId),
    workLogs: await localRepository.listWorkLogs(userId),
  }
}

/* ==========================================================================
   始める
   ========================================================================== */

describe('登山チャレンジを始める', () => {
  it('3 つの山が、実在の標高で並んでいる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openClimb()

    /* 始める前の画面では、標高と場所を 1 行にまとめて出している
       （「931m・兵庫県」）。文字が完全に一致するとは限らないので、
       **その山の実在の標高が画面に出ていること** を確かめる。 */
    const text = document.querySelector('main')?.textContent ?? ''
    for (const [name, elevation] of [
      ['六甲山', '931m'],
      ['雲取山', '2,017m'],
      ['富士山', '3,776m'],
    ]) {
      expect(text, `${name} が出ていない`).toContain(name)
      expect(text, `${name} の標高（${elevation}）が出ていない`).toContain(elevation)
    }
  })

  it('始めると、いちばん低い山のふもとから始まる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)

    expect(screen.getByText('山頂まで あと931m')).toBeInTheDocument()
    expect(screen.getByText(/の 0% まで登りました/)).toBeInTheDocument()
  })

  it('【最重要】始めても、既存のデータが 1 つも変わらない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordWalking(user)

    const profile = await localRepository.getAnyProfile()
    const before = await snapshot(profile!.id)

    await startChallenge(user)

    expect(await snapshot(profile!.id), '既存のデータが変わった').toEqual(before)
  })

  it('始めてもポイントが 1 も増えない・減らない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordWalking(user)

    const profile = await localRepository.getAnyProfile()
    const before = await localRepository.listPointTransactions(profile!.id)
    const beforeTotal = before.reduce((sum, row) => sum + row.points, 0)

    await startChallenge(user)

    const after = await localRepository.listPointTransactions(profile!.id)
    expect(after.reduce((sum, row) => sum + row.points, 0)).toBe(beforeTotal)
    expect(after.map((r) => r.transactionKey).sort()).toEqual(
      before.map((r) => r.transactionKey).sort(),
    )
  })
})

/* ==========================================================================
   【最重要】始める前のポイントで登らせない
   ========================================================================== */

describe('始める前のポイントでは登らない', () => {
  it('先にためたポイントがあっても、0m から始まる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const profile = await localRepository.getAnyProfile()
    // 始める前に、たくさん記録しておく（＝ポイントがたまっている）
    for (const date of ['2026-08-01', '2026-08-02', '2026-08-03']) {
      await localRepository.saveDayRecord(profile!.id, {
        date,
        activityMinutes: { walking: 30, trampoline: 30, dumbbell: 30 },
        walkingMinutes: 30,
        trampolineMinutes: 30,
        dumbbellMinutes: 30,
        ateSweets: false,
        condition: null,
        hasPain: false,
        painNote: '',
        memo: '',
        weight: null,
        isLightMode: false,
      } as DayRecordInput)
    }
    const points = await localRepository.listPointTransactions(profile!.id)
    expect(points.reduce((s, r) => s + r.points, 0), '前提: ポイントがたまっている').toBeGreaterThan(
      100,
    )

    await startChallenge(user)

    // それでもふもとから
    expect(screen.getByText('山頂まで あと931m')).toBeInTheDocument()
  })
})

/* ==========================================================================
   登る
   ========================================================================== */

describe('体を動かすと山を登る', () => {
  it('ウォーキング30分（10pt）で 10m 登る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await recordWalking(user)
    await openClimb()

    expect(screen.getByText('山頂まで あと921m')).toBeInTheDocument()
    // 「今日 +10m」は登山画面とホームのカードの両方に出るので、あることだけ確かめる
    expect(screen.getAllByText(/\+10m/).length).toBeGreaterThan(0)
  })

  it('今日の成果が「+○m」で分かる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await recordWalking(user)
    await openMountain()

    // 詳細では「今日」の大きな数字と、下の一覧の両方に出る
    expect(screen.getAllByText('+10m').length).toBeGreaterThan(0)
  })

  it('ホームにも登山のカードが出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await recordWalking(user)

    window.history.pushState({}, '', '/')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await screen.findByText(/テスト太郎さん/)

    expect(screen.getByText(/六甲山/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '登山を見る' })).toBeInTheDocument()
  })

  /**
   * ⚠️ ここは **仕様を直した**（2026-09-09）。
   *
   * 以前は「始めていなければホームに何も出さない」だった。
   * ところが `/climb` へのリンクは **そのカードの中にしか無く**、
   * メニューにも登山は無い。
   * つまり **始めないと入れない画面でしか始められない** 状態で、
   * 母は登山チャレンジを一生見つけられなかった。
   *
   * いまは「入口だけは出す。数字は出さない」に変えてある。
   */
  it('始めていなくても、メニューから登山へ行ける（行き止まりにしない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    /* ⚠️ 2026-09-10 に入口はメニューへ移した。
       それまではホームのカードの中だけにあり、そのカードは
       始めたあとにしか出なかった（＝始める手段が無かった）。
       いまはどの画面からでもメニューで入れる。 */
    const menu = document.querySelector('nav[aria-label="メインメニュー"]')
    const link = [...(menu?.querySelectorAll('a') ?? [])].find(
      (a) => a.getAttribute('href') === '/climb',
    )
    expect(link, 'メニューから登山へ行けない').toBeTruthy()
    expect(link?.textContent, 'アイコンだけで文字が無い').toContain('登山')
  })

  it('始めていないとき、ホームに 2 つ目の入口を作らない', async () => {
    /* 主な入口はメニュー。ホームにも入口を置くと導線が二重になる。
       進み具合のカードは、始めてから出す。 */
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const main = document.querySelector('main')
    const homeLinks = [...(main?.querySelectorAll('a[href="/climb"]') ?? [])]
    expect(homeLinks, 'ホームに登山への入口が残っている').toHaveLength(0)
  })

  it('始める前は、進み具合の数字を出さない（画面を重くしない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 山の名前・残り・進み具合バーは、始めてから出す
    expect(screen.queryByText(/六甲山/), '始める前に山の名前が出ている').toBeNull()
    expect(screen.queryByText(/山頂まで あと/), '始める前に残りが出ている').toBeNull()
    // ホームには運動のバーもあるので、山のバーだけに絞って見る
    const bars = screen
      .queryAllByRole('progressbar')
      .map((b) => b.getAttribute('aria-label') ?? '')
    expect(
      bars.filter((label) => MOUNTAINS.some((m) => label.startsWith(m.name))),
      '始める前に山の進み具合バーが出ている',
    ).toEqual([])
  })

  it('メニューの「登山」から、実際に始められる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // メニューの「登山」を押す（母が実際にたどる道）
    await user.click(screen.getByRole('link', { name: /登山/ }))
    await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' })
    await user.click(screen.getByRole('button', { name: /登山を始める/ }))

    expect(await screen.findByText(/山頂まで あと931m/)).toBeInTheDocument()
  })
})

/* ==========================================================================
   【最重要】既存のデータが動かない
   ========================================================================== */

describe('登っても、ほかは何も変わらない', () => {
  it('ごほうびと交換しても、山を下らない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await recordWalking(user)
    await openClimb()

    const before = screen.getByText(/山頂まで あと/).textContent

    // ごほうびを受け取る（＝交換）
    const profile = await localRepository.getAnyProfile()
    const rewards = await localRepository.listRewards(profile!.id)
    await localRepository.saveReward({
      ...rewards[0]!,
      redeemed: true,
      redeemedAt: '2026-09-09T10:00:00.000Z',
    })

    await openClimb()
    // 読み直しても同じ場所にいる
    await waitFor(() => {
      expect(screen.getByText(/山頂まで あと/).textContent, '山を下ってしまった').toBe(
        before,
      )
    })
  })

  it('登山の画面を何度開いても、既存のデータが変わらない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await recordWalking(user)

    const profile = await localRepository.getAnyProfile()
    const before = await snapshot(profile!.id)

    for (let i = 0; i < 5; i += 1) {
      await openClimb()
      window.history.pushState({}, '', '/')
      window.dispatchEvent(new PopStateEvent('popstate'))
      await screen.findByText(/テスト太郎さん/)
    }

    expect(await snapshot(profile!.id), '見ただけでデータが変わった').toEqual(before)
  })

  it('バッジの獲得日が変わらない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await recordWalking(user)

    const profile = await localRepository.getAnyProfile()
    const before = await localRepository.listUserBadges(profile!.id)
    expect(before.length, '前提: バッジが付いている').toBeGreaterThan(0)

    await startChallenge(user)
    await openClimb()

    const after = await localRepository.listUserBadges(profile!.id)
    expect(after.map((b) => `${b.badgeId}:${b.earnedDate}`).sort()).toEqual(
      before.map((b) => `${b.badgeId}:${b.earnedDate}`).sort(),
    )
  })
})

/* ==========================================================================
   段階（Level）— 開く順番と、閉じている段階の守り

   ⚠️ ここは **母のデータを守る話でもある**。
   閉じている段階の URL を直接開かれても、
   追い返すだけで **保存には一切さわらない**。
   ========================================================================== */

describe('段階の開き方', () => {
  /**
   * 記録を作って、実際にポイント経由で山を登った状態にする。
   *
   * ⚠️ **月曜はじまり・日曜おわりの 13 週ちょうど**にする。
   * 半端な週を作ると、その週の甘いものが「週2回以内」に当てはまり、
   * 意図しない +20 が乗る（`docs/VERIFICATION_TRAPS.md` 罠 10-E）。
   *
   * 2026-05-18（月）〜 2026-08-16（日）。テストの「今日」は 08-19。
   *
   *   ふつう          … 毎日ウォーキングだけ = 10pt/日 → 910m
   *   `boost` 日だけ  … 3 種目 = 35pt/日（+25 × boost）
   *   `all`           … 全日 3 種目 → 3,185m
   */
  async function seedClimb(
    userId: string,
    options: { all?: boolean; boost?: number } = {},
  ) {
    const start = new Date('2026-05-18T00:00:00.000Z')
    for (let i = 0; i < 91; i += 1) {
      const date = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10)
      const three = options.all === true || i < (options.boost ?? 0)
      await localRepository.saveDayRecord(userId, {
        date,
        activityMinutes: {
          walking: 30,
          trampoline: three ? 30 : 0,
          dumbbell: three ? 30 : 0,
        },
        walkingMinutes: 30,
        trampolineMinutes: three ? 30 : 0,
        dumbbellMinutes: three ? 30 : 0,
        // 毎日食べたことにして、週のボーナスが乗らないようにする
        ateSweets: true,
        condition: null,
        hasPain: false,
        painNote: '',
        memo: '',
        weight: null,
        isLightMode: false,
      } as DayRecordInput)
    }
    await localRepository.startClimbChallenge(userId, '2026-05-18')

    // 前提そのものを確かめる（ここがずれると、以降の判定に意味が無くなる）
    const points = await localRepository.listPointTransactions(userId)
    return points.reduce((sum, row) => sum + row.points, 0)
  }

  /**
   * その番号の詳細を開こうとして、いま何が出ているかを返す。
   *
   * ⚠️ 見出し（h1）を待つのでは足りない。
   * えらぶ画面にも詳細にも h1 があるため、**切り替わる前の画面**を
   * そのまま読んでしまう（実際にこれで誤った結果が出た）。
   * 詳細側にしかない「挑戦する山をえらぶ」が出るまで待つ。
   */
  async function tryOpen(level: number) {
    window.history.pushState({}, '', `/climb/${level}`)
    window.dispatchEvent(new PopStateEvent('popstate'))
    await screen.findAllByText('挑戦する山をえらぶ')
    return document.querySelector('main')?.textContent ?? ''
  }

  it('始めた直後は、1 だけ開いていて 2 と 3 は閉じている', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await openClimb()

    const main = document.querySelector('main')?.textContent ?? ''
    expect(main, '六甲山が出ていない').toContain('六甲山')
    expect(main, '雲取山が出ていない').toContain('雲取山')
    expect(main, '富士山が出ていない').toContain('富士山')
    // 閉じている 2 つには、開く条件が書いてある
    expect(main).toContain('六甲山を登りきると開きます')
    expect(main).toContain('雲取山を登りきると開きます')
  })

  it('開いている段階だけが、押せるリンクになっている', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await openClimb()

    const hrefs = [...document.querySelectorAll('a[href]')].map((a) =>
      a.getAttribute('href'),
    )
    expect(hrefs, '1 が開けない').toContain('/climb/1')
    expect(hrefs, '閉じている 2 が押せてしまう').not.toContain('/climb/2')
    expect(hrefs, '閉じている 3 が押せてしまう').not.toContain('/climb/3')
  })

  it('閉じている段階の URL を直接開いても、詳細を出さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)

    for (const level of [2, 3]) {
      const text = await tryOpen(level)
      expect(text, `LEVEL ${level} の詳細が出てしまった`).toContain('まだ開いていません')
      expect(text, `LEVEL ${level} の詳細が出てしまった`).toContain('挑戦する山をえらぶ')
      // 詳細でしか出ない要素（山の絵の道）が出ていないこと
      expect(
        document.querySelectorAll('path.climb-route').length,
        `LEVEL ${level} の山の絵が描かれてしまった`,
      ).toBe(0)
    }
  })

  it('閉じている段階を開こうとしても、記録は 1 件も変わらない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await recordWalking(user)

    const profile = await localRepository.getAnyProfile()
    const before = await snapshot(profile!.id)

    await tryOpen(2)
    await tryOpen(3)
    await tryOpen(99)

    expect(await snapshot(profile!.id), '閉じた段階を開こうとして記録が変わった').toEqual(
      before,
    )
  })

  it('無い段階の URL は、安全に案内へ戻す', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)

    for (const bad of [0, 4, 99]) {
      const text = await tryOpen(bad)
      expect(text, `${bad} で詳細が出てしまった`).toContain('挑戦する山をえらぶ')
    }
  })

  it('六甲山を登りきると、雲取山が開いて押せるようになる', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    const total = await seedClimb(profile!.id, { boost: 7 })
    // 六甲山（931m）は越え、雲取山との合計（2,948m）には届かない位置
    expect(total, '前提の高さがずれている').toBeGreaterThanOrEqual(931)
    expect(total, '前提の高さがずれている').toBeLessThan(931 + 2017)
    first.unmount()

    window.history.pushState({}, '', '/climb')
    render(<App />)
    await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' })

    const hrefs = [...document.querySelectorAll('a[href]')].map((a) =>
      a.getAttribute('href'),
    )
    expect(hrefs, '登りきったのに 2 が開かない').toContain('/climb/2')
    expect(hrefs, '2 を登りきっていないのに 3 が開いた').not.toContain('/climb/3')
  }, 30000)

  it('雲取山も登りきると、富士山が開く', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    const total = await seedClimb(profile!.id, { all: true })
    expect(total, '前提の高さがずれている').toBeGreaterThanOrEqual(931 + 2017)
    first.unmount()

    window.history.pushState({}, '', '/climb')
    render(<App />)
    await screen.findByRole('heading', { level: 1, name: '登山チャレンジ' })

    const hrefs = [...document.querySelectorAll('a[href]')].map((a) =>
      a.getAttribute('href'),
    )
    expect(hrefs, '登りきったのに 3 が開かない').toContain('/climb/3')
  }, 30000)

  it('登りきった山は、あとから何度でも見返せる', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    const total = await seedClimb(profile!.id, { boost: 7 })
    expect(total, '前提の高さがずれている').toBeGreaterThanOrEqual(931)
    first.unmount()

    window.history.pushState({}, '', '/climb/1')
    render(<App />)
    await screen.findByRole('heading', { level: 1, name: /LEVEL 1/ })

    const text = document.querySelector('main')?.textContent ?? ''
    expect(text, '登った山を見返せない').toContain('六甲山')
    expect(text, '登頂ずみだと分からない').toContain('登りきりました')
    // 登りきった山では、今日ぶんを出さない（まだ進んでいるように見えるため）
    expect(text, '登りきった山で今日ぶんが出ている').not.toContain('山はここで待っています')
  }, 30000)
})

/* ==========================================================================
   休んでも責めない
   ========================================================================== */

describe('休んでも責めない', () => {
  it('今日まだ動いていなくても、責める言葉を出さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await openMountain()

    expect(screen.getByText(/山はここで待っています/)).toBeInTheDocument()

    const body = document.body.textContent ?? ''
    for (const word of ['失敗', '未達成', 'サボ', '下がりました', 'ペナルティ']) {
      expect(body, `「${word}」が出ている`).not.toContain(word)
    }
  })

  it('山をえらぶ画面にも、責める言葉を出さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await openClimb()

    const body = document.body.textContent ?? ''
    for (const word of ['失敗', '未達成', 'サボ', '下がりました', 'ペナルティ']) {
      expect(body, `「${word}」が出ている`).not.toContain(word)
    }
  })
})

/* ==========================================================================
   絵だけに頼らない
   ========================================================================== */

describe('数字でも分かる', () => {
  it('現在地・山頂・残り・割合が、すべて数字で出ている', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await recordWalking(user)
    await openMountain()

    // 「現在」は大きな数字と下の一覧の両方に出るので、あることだけ確かめる
    expect(screen.getAllByText('10m').length, '現在地').toBeGreaterThan(0)
    expect(screen.getAllByText(/931m/).length, '山頂').toBeGreaterThan(0)
    expect(screen.getByText('山頂まで あと921m'), '残り').toBeInTheDocument()
    expect(screen.getByText(/の 1% まで登りました/), '割合').toBeInTheDocument()
  })

  it('山の絵にも、読み上げ用の説明が付いている', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await openMountain()

    const svg = document.querySelector('svg[role="img"]')
    expect(svg, '山の絵が無い').not.toBeNull()
    expect(svg?.getAttribute('aria-label')).toContain('六甲山')
    expect(svg?.getAttribute('aria-label')).toContain('パーセント')
  })

  it('次の山が見えていて、楽しみにできる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await openMountain()

    expect(screen.getByText(/次は 雲取山（2,017m）/)).toBeInTheDocument()
  })

  /**
   * 読み上げで見出しだけをたどる人がいる。
   * そのとき「いまどの山にいるか」が分からないと、画面の意味が変わる。
   *
   * ⚠️ ここに気づいたのは、ブラウザで読み上げ順を実際に並べたとき。
   * 山の名前だけが見出しの外にいて、見出しをたどると
   * 「登山チャレンジ → いまの場所 → 569m …」としか読めなかった。
   */
  it('見出しをたどるだけで、いまどの山かが分かる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await openMountain()

    const main = document.querySelector('main')
    const headings = [...main!.querySelectorAll('h1, h2, h3, h4, h5, h6')]
    const texts = headings.map((h) => h.textContent?.trim() ?? '')

    /* 2026-09-10 に登山は 2 階層になった。
       山の名前は **画面の題（h1）そのもの** に入っているので、
       見出しをたどると最初に「LEVEL 1 六甲山」と読める。 */
    expect(texts[0], '画面の題に山の名前が無い').toMatch(/LEVEL 1.*六甲山/)
    // 山の名前は、細かい数字より先に読まれること
    expect(
      texts.findIndex((t) => t.includes('六甲山')),
      '山の名前が数字より後に読まれる',
    ).toBeLessThan(texts.indexOf('いまの場所'))
  })

  it('見出しの段が飛んでいない（h1 のつぎに h3 などが来ない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await openMountain()

    const main = document.querySelector('main')
    const levels = [...main!.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) =>
      Number(h.tagName[1]),
    )
    expect(levels.length, '見出しが無い').toBeGreaterThan(1)
    expect(levels[0], 'h1 から始まっていない').toBe(1)
    for (let i = 1; i < levels.length; i += 1) {
      expect(levels[i] - levels[i - 1], `${levels[i - 1]} のつぎに ${levels[i]} が来ている`)
        .toBeLessThanOrEqual(1)
    }
  })
})

/* ==========================================================================
   山の絵と数字が食い違わない

   ⚠️ ここは **静かに壊れる** ところ。
   絵が実際より進んで見えても、テストも画面の文字も何も言わない。

   実際にそうなっていた: 進み具合 28.2% のときに、
   道が **41.6% まで塗られていた**（ブラウザで当たり判定を取って確認）。
   道の高さは 44〜172 なのに、0〜190 の横帯で切り抜いていたのが原因。
   ========================================================================== */

describe('山の絵と数字が合っている', () => {
  /** 六甲山 931m を、ウォーキング 30分（10pt = 10m）だけ登った状態 */
  const RATE = 10 / 931

  it('塗られた道の長さが、進み具合とぴったり合う', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await recordWalking(user)
    await openMountain()

    const routes = [...document.querySelectorAll('path.climb-route')]
    expect(routes.length, '登った道が描かれていない').toBeGreaterThan(0)

    for (const path of routes) {
      // 道の長さを 100 として数え直しているか
      expect(path.getAttribute('pathLength'), '長さを数え直していない').toBe('100')
      /* 引かれている長さ＝進み具合。
         ⚠️ 属性ではなく **style** を見る。
         属性で渡すと `transition` が効いているときに描画が更新されない
         （実ブラウザで確認した）。 */
      const offset = Number.parseFloat((path as SVGElement).style.strokeDashoffset)
      expect(100 - offset, '塗った長さが進み具合と違う').toBeCloseTo(RATE * 100, 4)
    }
  })

  it('登った道は、白でふちどってある（岩の色に負けないように）', async () => {
    /* 橙の線と山の岩の差は、実測で最小 1.70 しかない（図形は 3:1 必要）。
       白は岩に対して 3.63〜7.92 あるので、下に敷いて線を浮かせる。 */
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await openMountain()

    const routes = [...document.querySelectorAll('path.climb-route')]
    expect(routes.length, 'ふちどりと本体で 2 本必要').toBe(2)

    const [casing, core] = routes
    expect(casing.getAttribute('stroke'), 'ふちどりが白でない').toBe('#ffffff')
    expect(core.getAttribute('stroke'), '本体の色が違う').toBe('#f0a04b')
    expect(
      Number(casing.getAttribute('stroke-width')),
      'ふちどりが本体より細い',
    ).toBeGreaterThan(Number(core.getAttribute('stroke-width')))
  })

  /**
   * 進み具合バーは「塗った幅」と「読み上げる値」の 2 つを持つ。
   * 別々に計算すると、道の線と同じ食い違いが起きうる。
   *
   * ⚠️ ブラウザで 4 つの表し方を突き合わせて確認した（進み具合 28% のとき）:
   *   バーの値 28 ／ 文言 28% ／ 絵の説明 28 ／ 印 28.2102%
   */
  it('進み具合バーは、塗った幅と読み上げる値が同じ数から決まる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await recordWalking(user)
    await openMountain()

    const bars = [...document.querySelectorAll('[role="progressbar"]')]
    expect(bars.length, '進み具合バーが無い').toBeGreaterThan(0)

    for (const bar of bars) {
      const announced = Number(bar.getAttribute('aria-valuenow'))
      const fill = bar.firstElementChild as HTMLElement | null
      expect(fill, '塗る部分が無い').not.toBeNull()

      const painted = Number.parseFloat(fill!.style.width)
      expect(painted, `${bar.getAttribute('aria-label')} の塗りと値が違う`).toBe(announced)
      expect(bar.getAttribute('aria-valuemin')).toBe('0')
      expect(bar.getAttribute('aria-valuemax')).toBe('100')
      expect(bar.getAttribute('aria-label'), 'バーに名前が無い').toBeTruthy()
    }
  })

  it('まだ登っていないときは、道が 1 も塗られない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await openMountain()

    for (const path of document.querySelectorAll('path.climb-route')) {
      expect(
        Number.parseFloat((path as SVGElement).style.strokeDashoffset),
        '塗られてしまっている',
      ).toBe(100)
    }
  })
})

/* ==========================================================================
   控え
   ========================================================================== */

describe('控え（バックアップ）', () => {
  it('始めた日が控えに入り、戻せる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)

    const profile = await localRepository.getAnyProfile()
    const backup = await localRepository.exportAll(profile!.id)
    expect(backup.climbChallenge?.startedDate).toBeTruthy()

    await closeDB()
    await deleteDB(DB_NAME)
    await localRepository.importAll(backup)

    const restored = await localRepository.getClimbChallenge(profile!.id)
    expect(restored?.startedDate).toBe(backup.climbChallenge?.startedDate)
  })

  it('古い控え（登山なし）は「未開始」として読める', async () => {
    const oldBackup = {
      version: 3,
      exportedAt: '2026-08-01T00:00:00.000Z',
      profile: {
        id: 'old-user',
        displayName: 'テストさん',
        createdAt: '2026-06-01T00:00:00.000Z',
        updatedAt: '2026-08-01T00:00:00.000Z',
      },
      dayRecords: [],
      pointTransactions: [],
      periodRecords: [],
      goalEvents: [],
      rewards: [],
      userBadges: [],
      notificationSettings: null,
      appSettings: null,
    }

    await expect(localRepository.importAll(oldBackup as never)).resolves.not.toThrow()
    expect(await localRepository.getClimbChallenge('old-user')).toBeNull()
  })
})

/* ==========================================================================
   同じ日に何度も動いたとき
   ========================================================================== */

describe('同じ日に何度も動いたとき', () => {
  it('今日の成果が積み上がる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)

    // ウォーキング（10pt）
    await recordWalking(user)
    // トランポリン（10pt）＋ 両方達成ボーナス（5pt）
    const trampoline = await screen.findByRole('button', { name: 'トランポリン 30分' })
    await user.click(trampoline)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'トランポリン 30分' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
    })
    for (let i = 0; i < 8; i += 1) {
      const close = screen.queryByRole('button', { name: 'やった！' })
      if (!close) break
      await user.click(close)
    }

    await openMountain()

    // 10 + 10 + 5（両方達成ボーナス）= 25m
    expect(screen.getAllByText('+25m').length).toBeGreaterThan(0)
    expect(screen.getByText('山頂まで あと906m')).toBeInTheDocument()
  })

  it('同じ運動を取り消すと、その分だけ戻る（二重には数えない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await recordWalking(user)

    // もう一度押して取り消す
    const button = await screen.findByRole('button', { name: 'ウォーキング 30分' })
    await user.click(button)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
        'aria-pressed',
        'false',
      )
    })

    await openClimb()

    // ふもとに戻る（ポイントが取り消されたため）。二重に数えていない。
    expect(screen.getByText('山頂まで あと931m')).toBeInTheDocument()
  })

  it('押し直しても、山が二重に進まない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)

    // 記録 → 取り消し → 記録
    await recordWalking(user)
    const button = await screen.findByRole('button', { name: 'ウォーキング 30分' })
    await user.click(button)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'ウォーキング 30分' })).toHaveAttribute(
        'aria-pressed',
        'false',
      )
    })
    await recordWalking(user)

    await openClimb()
    // 10m のまま。20m になっていない。
    expect(screen.getByText('山頂まで あと921m'), '山が二重に進んだ').toBeInTheDocument()
  })
})

/* ==========================================================================
   登頂のお祝い

   「見た」印を保存していないので、同じ日なら何度でも出る。
   日が変われば、今日の登りが山頂を越えなくなるので自然に消える。

   ⚠️ 実ブラウザでも確かめた（2026-09-09）:
   お祝いが出た状態で 3 回開き直しても、
   12 の保存庫すべての中身が 1 バイトも変わらなかった。
   ========================================================================== */

describe('登頂のお祝い', () => {
  /**
   * きのうまでで、六甲山（931m）の **すぐ手前** にする。
   *
   * ⚠️ 半端な週を作らないこと。
   * 最初はここで 2 日だけの週を作ってしまい、その週の甘いものが
   * 「週2回以内」に当てはまって **+20 が乗り、950m になった**。
   * 月曜はじまり・日曜おわりの週をちょうど 13 週ぶん置く。
   *
   * 2026-05-18（月）〜 2026-08-16（日）= 91 日 = 13 週。
   * 毎日ウォーキング 30分（10pt）で 910m。
   * うち 1 日だけトランポリンも足して（両方ボーナス +5）+15 の 925m。
   */
  async function climbToJustBelowSummit(userId: string) {
    const start = new Date('2026-05-18T00:00:00.000Z')
    for (let i = 0; i < 91; i += 1) {
      const date = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10)
      const alsoTrampoline = i === 45
      await localRepository.saveDayRecord(userId, {
        date,
        activityMinutes: {
          walking: 30,
          trampoline: alsoTrampoline ? 30 : 0,
          dumbbell: 0,
        },
        walkingMinutes: 30,
        trampolineMinutes: alsoTrampoline ? 30 : 0,
        dumbbellMinutes: 0,
        // 毎日食べたことにして、週のボーナス（週2回以内）が乗らないようにする
        ateSweets: true,
        condition: null,
        hasPain: false,
        painNote: '',
        memo: '',
        weight: null,
        isLightMode: false,
      } as DayRecordInput)
    }
    await localRepository.startClimbChallenge(userId, '2026-05-18')
  }

  /** きのうまでに積み上がった高さ（今日ぶんを除く） */
  async function metersBeforeToday(userId: string) {
    const points = await localRepository.listPointTransactions(userId)
    return points
      .filter((p) => p.targetDate < '2026-08-19')
      .reduce((sum, p) => sum + p.points, 0)
  }

  it('今日の登りで山頂に着いた日に、お祝いが出る', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbToJustBelowSummit(profile!.id)

    /* 前提そのものを確かめる。ここがずれると、以降の判定に意味が無くなる。
       今日の登り（10m）で 931m を越えられる位置にいること。 */
    const before = await metersBeforeToday(profile!.id)
    expect(before, 'きのうまでに山頂を越えてしまっている').toBeLessThan(931)
    expect(before, '今日の 10m では山頂に届かない位置にいる').toBeGreaterThanOrEqual(921)

    first.unmount()

    window.history.pushState({}, '', '/climb')
    render(<App />)

    // きのうまでは、まだ山頂に届いていない
    await screen.findByText(/山頂まで あと\d+m/, {}, { timeout: 15000 })
    expect(
      screen.queryByRole('heading', { name: /六甲山 登頂/ }),
      '着く前から祝っている',
    ).toBeNull()

    // 今日ぶんを記録して、山頂を越える
    await recordWalking(user)
    await openMountain()

    expect(
      screen.getByRole('heading', { name: /六甲山 登頂/ }),
      'お祝いが出ていない',
    ).toBeInTheDocument()
  }, 30000)

  it('お祝いに出す「次の山」は、その山の次である', async () => {
    /* ⚠️ 実ブラウザで見つけた誤り（2026-09-10）。
       六甲山を登りきった直後、いま登っているのは **雲取山**。
       そのため `progress.next`（＝いま登っている山の次）は **富士山** になり、
       六甲山のお祝いに「次の山が開きました — 富士山」と出ていた。
       ここで要るのは「六甲山の次」＝雲取山。 */
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbToJustBelowSummit(profile!.id)
    first.unmount()

    window.history.pushState({}, '', '/climb')
    render(<App />)
    await screen.findByText(/山頂まで あと\d+m/, {}, { timeout: 15000 })
    await recordWalking(user)

    window.history.pushState({}, '', '/climb/1')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await screen.findByRole('heading', { name: /六甲山 登頂/ })

    const text = document.querySelector('main')?.textContent ?? ''
    expect(text, '次の山の案内が出ていない').toContain('次の山が開きました')
    expect(text, '六甲山の次が雲取山になっていない').toContain('次の山が開きました — 雲取山')
    expect(text, '2 つ先の山を出してしまっている').not.toContain(
      '次の山が開きました — 富士山',
    )
  }, 30000)

  it('今日登りきった山では、今日ぶんを 0 と言わない', async () => {
    /* 「登頂！」と出ているすぐ下に「今日 0m」と出ると、
       登ったのか登っていないのか分からなくなる。 */
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbToJustBelowSummit(profile!.id)
    first.unmount()

    window.history.pushState({}, '', '/climb')
    render(<App />)
    await screen.findByText(/山頂まで あと\d+m/, {}, { timeout: 15000 })
    await recordWalking(user)

    window.history.pushState({}, '', '/climb/1')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await screen.findByRole('heading', { name: /六甲山 登頂/ })

    // 「今日」の欄に 0m が出ていないこと
    const rows = [...document.querySelectorAll('dt')]
    const todayRow = rows.find((dt) => dt.textContent?.trim() === '今日')
    expect(todayRow, '今日の欄が無い').toBeTruthy()
    expect(
      todayRow?.nextElementSibling?.textContent,
      '今日登りきったのに 0m と出ている',
    ).not.toBe('0m')
  }, 30000)

  it('ホームでも、今日登りきったことが分かる', async () => {
    /* ── 実測した不具合（2026-09-10・4174）──────────
       お祝いは登山の画面にしか出ず、しかも「その日だけ」（保存しない）。
       つまり **その日に登山の画面を開かなければ、一生気づけない**。

       母がふだん開くのはホーム。その日のホームはこうなっていた:

         きのう … 六甲山 910m ／ 山頂まで あと21m
         きょう … 雲取山  14m ／ 山頂まで あと2,003m

       登りきったことに触れないどころか、**数字が後退して見える**。
       §1「小さな積み重ねをゼロ扱いしない」に真正面から反する。 */
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbToJustBelowSummit(profile!.id)
    first.unmount()

    window.history.pushState({}, '', '/climb')
    render(<App />)
    await screen.findByText(/山頂まで あと\d+m/, {}, { timeout: 15000 })

    // ホームへ移って、今日ぶんを記録する（山頂を越える）
    await recordWalking(user)

    const text = document.querySelector('main')?.textContent ?? ''
    expect(text, 'ホームに登りきったことが出ていない').toContain('六甲山 登頂！')
    expect(text, 'つぎの山の案内が無い（数字が減ったように見える）').toContain(
      'つぎは 雲取山',
    )
  }, 30000)

  it('登りきっていない日は、ホームでお祝いしない', async () => {
    // 毎日出ると意味が薄れる。今日またいだ日にだけ出す。
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbToJustBelowSummit(profile!.id)
    first.unmount()

    window.history.pushState({}, '', '/')
    render(<App />)
    await screen.findByText(/テスト太郎さん/, {}, { timeout: 15000 })

    const text = document.querySelector('main')?.textContent ?? ''
    expect(text, '着く前から祝っている').not.toContain('登頂！')
    expect(text, '着く前から次の山を案内している').not.toContain('つぎは')
  }, 30000)

  it('取り消すと、開いていた段階がまた閉じる（データは書き換えない）', async () => {
    /* 登頂 → その日の記録を取り消す、という道。
       高さを保存していないので、開いた段階も自然に閉じるはず。
       ただし **一度開いた URL をそのまま開き直す** 動きになるので、
       閉じ直したときに詳細を出さないこと・
       追い返すときにデータを書かないことを確かめる。

       実ブラウザ（使い捨ての 4174）でも確認済み:
         930m →（記録）→ 940m・六甲山 登頂！ →（取り消し）→ 930m
         `/climb/2` は「まだ開いていません」に戻り、12 store すべて不変 */
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbToJustBelowSummit(profile!.id)
    first.unmount()

    window.history.pushState({}, '', '/climb')
    render(<App />)
    await screen.findByText(/山頂まで あと\d+m/, {}, { timeout: 15000 })
    await recordWalking(user)

    // いちど開くことを確かめる（ここが開かないと、この検査に意味が無い）
    await openMountain(2)

    // ホームへ戻って取り消す
    window.history.pushState({}, '', '/')
    window.dispatchEvent(new PopStateEvent('popstate'))
    const button = await screen.findByRole('button', { name: 'ウォーキング 30分' })
    await user.click(button)
    await waitFor(() => {
      expect(button).toHaveAttribute('aria-pressed', 'false')
    })

    const before = await snapshot(profile!.id)

    window.history.pushState({}, '', '/climb/2')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await screen.findByText(/まだ開いていません/)

    expect(
      screen.queryByText(/いまの場所/),
      '閉じているのに詳細を出している',
    ).toBeNull()
    expect(
      await snapshot(profile!.id),
      '閉じた段階を開こうとして、データが書き換わった',
    ).toEqual(before)
  }, 30000)

  it('何度開いてもお祝いは出続け、記録は 1 件も変わらない', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbToJustBelowSummit(profile!.id)
    first.unmount()

    window.history.pushState({}, '', '/climb')
    render(<App />)
    await screen.findByText(/山頂まで あと\d+m/, {}, { timeout: 15000 })
    await recordWalking(user)
    await openMountain()

    const before = await snapshot(profile!.id)

    // 見るだけ。2 回開き直す
    await openMountain()
    await openMountain()

    expect(
      screen.getByRole('heading', { name: /六甲山 登頂/ }),
      '2 度目からお祝いが消えている（「見た」印を保存している）',
    ).toBeInTheDocument()

    const after = await snapshot(profile!.id)
    expect(after, '画面を見ただけで記録が変わった').toEqual(before)
  }, 30000)
})

/* ==========================================================================
   運動を全部消したとき
   ========================================================================== */

describe('運動を全部消しても、山は残る', () => {
  it('登山の画面が開けて、これまでの高さが残る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)
    await recordWalking(user)

    // 3 種目すべてを消す
    const profile = await localRepository.getAnyProfile()
    for (const activity of await localRepository.listActivities(profile!.id)) {
      await localRepository.archiveActivity(activity.id)
    }

    await openClimb()

    // 登った分はそのまま残っている（消しても下らない）
    expect(screen.getByText('山頂まで あと921m'), '運動を消したら山が下がった').toBeInTheDocument()

    const body = document.body.textContent ?? ''
    expect(body).not.toContain('NaN')
    expect(body).not.toContain('undefined')
  })
})

/* ==========================================================================
   すべて登りきったとき（この画面は、ふだん出ないので特に確かめる）
   ========================================================================== */

/* ==========================================================================
   始めた日：なぜ 0m なのかを伝える

   ⚠️ 実測した不具合（2026-09-10・使い捨ての 4174）。

   始める前の画面には
   「始めた日から、あたらしくためたポイントで登ります」と書いてある。
   ところが **始めたとたん、この説明がどの画面からも消えていた**。

   始めた初日のホームはこうなる:

     🏔 六甲山  0m  山頂まで あと931m
     🏆 今日のポイント 0pt   ためたポイント 6,775pt

   6,775pt あるのに 0m。理由はどこにも書かれていない。
   ふつうは「これまでのポイントが数えられていない」と読む。
   しかもこれは **始めた全員が、いちばん最初に見る画面**。
   ========================================================================== */

describe('始めた日は、なぜ 0m なのかを伝える', () => {
  const 説明 = '始めた日から、あたらしくためたポイントで登ります'

  it('始めた直後は、えらぶ画面とホームの両方に理由が出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)

    expect(
      document.querySelector('main')?.textContent,
      'えらぶ画面に理由が出ていない',
    ).toContain(説明)

    window.history.pushState({}, '', '/')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await screen.findByText(/テスト太郎さん/)

    expect(document.querySelector('main')?.textContent, 'ホームに理由が出ていない').toContain(
      説明,
    )
  }, 30000)

  it('1m でも登ったら消える（じゃまにならない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await startChallenge(user)

    // ウォーキング 30分 = 10pt = 10m
    await recordWalking(user)

    expect(
      document.querySelector('main')?.textContent,
      '登り始めてもホームに理由が残っている',
    ).not.toContain(説明)

    await openClimb()
    expect(
      document.querySelector('main')?.textContent,
      '登り始めてもえらぶ画面に理由が残っている',
    ).not.toContain(説明)
  }, 30000)
})

describe('すべての山を登りきったとき', () => {
  /** 3 つの山ぶん（6,724m）を登った状態を作る */
  async function climbEverything(userId: string) {
    // 1 日 35pt。6,724m には 200 日ほどかかるので、記録を作って積み上げる
    const start = new Date('2026-01-01T00:00:00.000Z')
    for (let i = 0; i < 200; i += 1) {
      const date = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10)
      await localRepository.saveDayRecord(userId, {
        date,
        activityMinutes: { walking: 30, trampoline: 30, dumbbell: 30 },
        walkingMinutes: 30,
        trampolineMinutes: 30,
        dumbbellMinutes: 30,
        ateSweets: false,
        condition: null,
        hasPain: false,
        painNote: '',
        memo: '',
        weight: null,
        isLightMode: false,
      } as DayRecordInput)
    }
    await localRepository.startClimbChallenge(userId, '2026-01-01')
  }

  it('登りきった画面が開ける', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbEverything(profile!.id)
    first.unmount()

    window.history.pushState({}, '', '/climb')
    render(<App />)

    expect(
      await screen.findByText('すべての山を登りきりました', {}, { timeout: 10000 }),
    ).toBeInTheDocument()
  })

  it('登りきったお知らせが、見出しになっている', async () => {
    // いちばん伝えたいことなので、読み上げで見出しをたどる人にも届かせる
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbEverything(profile!.id)
    first.unmount()

    window.history.pushState({}, '', '/climb')
    render(<App />)
    await screen.findByText('すべての山を登りきりました', {}, { timeout: 10000 })

    expect(
      screen.getByRole('heading', { name: /すべての山を登りきりました/ }),
    ).toBeInTheDocument()
  })

  it('3 つの山が、登った証として並ぶ', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbEverything(profile!.id)
    first.unmount()

    window.history.pushState({}, '', '/climb')
    render(<App />)
    await screen.findByText('すべての山を登りきりました', {}, { timeout: 10000 })

    for (const mountain of MOUNTAINS) {
      expect(screen.getByText(mountain.name), mountain.name).toBeInTheDocument()
    }
  })

  it('「もう運動する意味がない」と思わせない', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbEverything(profile!.id)
    first.unmount()

    window.history.pushState({}, '', '/climb')
    render(<App />)
    await screen.findByText('すべての山を登りきりました', {}, { timeout: 10000 })

    // これからも積み重なることを伝える
    expect(screen.getByText(/これからためるポイントも/)).toBeInTheDocument()

    const body = document.body.textContent ?? ''
    for (const word of ['終わりです', 'おしまい', 'これ以上']) {
      expect(body, `「${word}」が出ている`).not.toContain(word)
    }
  })

  it('おかしな数字を出さない', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbEverything(profile!.id)
    first.unmount()

    window.history.pushState({}, '', '/climb')
    render(<App />)
    await screen.findByText('すべての山を登りきりました', {}, { timeout: 10000 })

    const body = document.body.textContent ?? ''
    for (const word of ['NaN', 'undefined', 'Infinity', '-']) {
      if (word === '-') continue
      expect(body, `「${word}」が出ている`).not.toContain(word)
    }
  })

  it('分母より大きい数を「/」で並べない', async () => {
    /* 登りきったあともポイントは増えるので、そのまま割り算の形で出すと
       **分子のほうが大きくなる**。実測で「6,765m / 6,724m」と出ていた。
       「○ / ○」は「上限のうち、いまここ」と読む形なので、
       分子が大きいと壊れて見える。しかもここは何か月も続けた先の最後の画面。

       上の「おかしな数字を出さない」は NaN などしか見ないので、これは通ってしまう。 */
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbEverything(profile!.id)
    first.unmount()

    window.history.pushState({}, '', '/climb')
    render(<App />)
    await screen.findByText('すべての山を登りきりました', {}, { timeout: 10000 })

    const body = document.body.textContent ?? ''
    const 割り算 = [...body.matchAll(/([\d,]+)m\s*\/\s*([\d,]+)m/g)].map((m) => ({
      文字: m[0],
      左: Number(m[1].replace(/,/g, '')),
      右: Number(m[2].replace(/,/g, '')),
    }))

    // 山ごとのカードに「931m / 931m」などが出るので、0 件なら検査が空振りしている
    expect(割り算.length, 'この検査が空振りしている').toBeGreaterThan(0)

    for (const r of 割り算) {
      expect(r.左, `${r.文字} — 分母より分子が大きい`).toBeLessThanOrEqual(r.右)
    }
  })

  it('登りきったあとも、積み重なった高さを隠さない', async () => {
    /* 割り算をやめるときに、余りぶんまで消してしまうと
       §1「小さな積み重ねをゼロ扱いしない」に反する。
       合計を登りきったことと、いま何m かの両方を出す。 */
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)
    const profile = await localRepository.getAnyProfile()
    await climbEverything(profile!.id)
    first.unmount()

    window.history.pushState({}, '', '/climb')
    render(<App />)
    await screen.findByText('すべての山を登りきりました', {}, { timeout: 10000 })

    const total = MOUNTAINS.reduce((sum, m) => sum + m.elevation, 0)
    const points = await localRepository.listPointTransactions(profile!.id)
    const climbed = points
      .filter((p) => p.targetDate >= '2026-01-01')
      .reduce((sum, p) => sum + p.points, 0)

    // 前提そのものを確かめる（余りが無いと、この検査に意味が無い）
    expect(climbed, '合計ぴったりで、余りが出ていない').toBeGreaterThan(total)

    const body = document.body.textContent ?? ''
    expect(body, '登りきったことが書かれていない').toMatch(/3つの山の合計 .+ を登りきりました/)
    expect(body, 'いま何m 登ったかが消えている').toContain(climbed.toLocaleString('en-US'))
  })
})

/* ==========================================================================
   山の並び
   ========================================================================== */

describe('山の設計', () => {
  it('3 段階で、だんだん高くなる', () => {
    expect(MOUNTAINS.map((m) => m.elevation)).toEqual([931, 2017, 3776])
  })

  it('最後は富士山 3776m', () => {
    const last = MOUNTAINS[MOUNTAINS.length - 1]
    expect(last?.name).toBe('富士山')
    expect(last?.elevation).toBe(3776)
  })
})
