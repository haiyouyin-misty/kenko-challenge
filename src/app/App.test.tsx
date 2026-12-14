/**
 * MVP の完成条件を確認する統合テスト。
 *
 *   「今日の記録を入力し、閉じて開き直しても記録が残る」
 *
 * 実際の IndexedDB 実装（テストでは fake-indexeddb）を通して検証する。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME } from '@/data/db'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
})

afterEach(() => {
  // 個別のテストで差し替えたブラウザ API を必ず元へ戻す
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** 初回セットアップを終わらせてホームまで進む */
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

/** 出ているバッジのお祝いを、すべて閉じる */
async function closeCelebrations(user: ReturnType<typeof userEvent.setup>) {
  for (let count = 0; count < 20; count += 1) {
    const button = screen.queryByRole('button', { name: 'やった！' })
    if (!button) return
    await user.click(button)
  }
  throw new Error('お祝いが閉じきれませんでした')
}

describe('初回セットアップ', () => {
  it('名前を入れてホームまで進める', async () => {
    const user = userEvent.setup()
    render(<App />)

    await completeOnboarding(user)

    expect(screen.getByText('今日のミッション')).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'メインメニュー' })).toBeInTheDocument()
  })

  it('名前を入れなくても始められる', async () => {
    const user = userEvent.setup()
    render(<App />)

    await screen.findByText('健康チャレンジ')
    await user.click(screen.getByRole('button', { name: 'つぎへ' }))
    await screen.findByText('はじめは、この4つから')
    await user.click(screen.getByRole('button', { name: 'つぎへ' }))
    await screen.findByText('目標にする日はありますか？')
    await user.click(screen.getByRole('button', { name: '今日から始める' }))

    expect(await screen.findByText(/わたしさん/)).toBeInTheDocument()
  })
})

describe('ホームでの記録（30秒の導線）', () => {
  it('ワンタップでウォーキングを記録できる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))

    expect(await screen.findByText('✓ ウォーキング達成！')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getAllByText('10pt').length).toBeGreaterThan(0)
    })
  })

  it('30分未満でも積み重ねとして表示される', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 20分' }))

    expect(
      await screen.findByText('20分 積み重ねました。あと10分です！'),
    ).toBeInTheDocument()
  })

  it('ウォーキングとトランポリンの両方でボーナスが付く', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('✓ ウォーキング達成！')
    await user.click(screen.getByRole('button', { name: 'トランポリン 30分' }))
    await screen.findByText('✓ トランポリン達成！')

    await waitFor(() => {
      expect(screen.getAllByText('25pt').length).toBeGreaterThan(0)
    })
  })

  it('ワンタップでダンベルトレーニングを記録できる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(
      screen.getByRole('button', { name: 'ダンベルトレーニング 30分' }),
    )

    expect(
      await screen.findByText('✓ ダンベルトレーニング達成！'),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByText(/ためたポイント/)).toHaveTextContent('10pt')
    })
  })

  it('ダンベルトレーニングが30分未満でも積み重ねとして表示される', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(
      screen.getByRole('button', { name: 'ダンベルトレーニング 10分' }),
    )

    expect(
      await screen.findByText('10分 積み重ねました。あと20分です！'),
    ).toBeInTheDocument()
  })

  it('3種類すべて達成すると 35pt になる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('✓ ウォーキング達成！')
    await user.click(screen.getByRole('button', { name: 'トランポリン 30分' }))
    await screen.findByText('✓ トランポリン達成！')
    await user.click(
      screen.getByRole('button', { name: 'ダンベルトレーニング 30分' }),
    )
    await screen.findByText('✓ ダンベルトレーニング達成！')

    // 10 + 10 + 10 + ウォーキング＋トランポリンのボーナス 5
    await waitFor(() => {
      expect(screen.getByText(/ためたポイント/)).toHaveTextContent('35pt')
    })
  })

  it('甘いものを記録できる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: '食べた' }))

    expect(await screen.findByText('🍰 あと1回楽しめます')).toBeInTheDocument()
  })

  it('同じ時間をもう一度押すと取り消せる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('✓ ウォーキング達成！')

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    expect(
      await screen.findByText('10分だけでも ウォーキングしてみませんか？'),
    ).toBeInTheDocument()
  })
})

describe('ポイントの二重取得防止（画面から操作した場合）', () => {
  it('30分 → 取り消し → 30分 と押してもポイントが増えない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const tap = async () =>
      user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))

    await tap()
    await screen.findByText('✓ ウォーキング達成！')
    await tap()
    await screen.findByText('10分だけでも ウォーキングしてみませんか？')
    await tap()
    await screen.findByText('✓ ウォーキング達成！')

    // 今日ぶんも累計も 10pt のまま（押し直しても増えない）
    await waitFor(() => {
      expect(screen.getByText(/ためたポイント/)).toHaveTextContent('10pt')
    })
    expect(screen.getAllByText('10pt').length).toBeGreaterThan(0)
    expect(screen.queryByText('20pt')).not.toBeInTheDocument()
  })

  it('ダンベルトレーニングも 30分 → 取り消し → 30分 で増えない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const tap = async () =>
      user.click(screen.getByRole('button', { name: 'ダンベルトレーニング 30分' }))

    await tap()
    await screen.findByText('✓ ダンベルトレーニング達成！')
    await tap()
    await screen.findByText('10分だけでも ダンベルトレーニングしてみませんか？')
    await tap()
    await screen.findByText('✓ ダンベルトレーニング達成！')

    await waitFor(() => {
      expect(screen.getByText(/ためたポイント/)).toHaveTextContent('10pt')
    })
    expect(screen.queryByText('20pt')).not.toBeInTheDocument()
  })
})

/* ==========================================================================
   運動をじぶんで決める（2026-08-18 追加）
   ========================================================================== */

describe('運動をじぶんで決める', () => {
  /** ホームから「運動を追加・変更する」を開く */
  async function openActivities(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('link', { name: /運動を追加・変更する/ }))
    await screen.findByText('運動をきめる')
  }

  /** 追加フォームに名前と時間を入れて追加する */
  async function addActivity(
    user: ReturnType<typeof userEvent.setup>,
    name: string,
    minutes: string,
  ) {
    const form = screen.getByText('あたらしい運動').closest('section')
    if (!form) throw new Error('追加フォームが見つかりません')

    const nameInput = form.querySelector<HTMLInputElement>('input[type="text"]')
    const minutesInput = form.querySelector<HTMLInputElement>('input[type="number"]')
    if (!nameInput || !minutesInput) throw new Error('入力欄が見つかりません')

    await user.clear(nameInput)
    await user.type(nameInput, name)
    await user.clear(minutesInput)
    await user.type(minutesInput, minutes)
    await user.click(screen.getByRole('button', { name: '追加する' }))
  }

  it('好きな運動と目標の時間を足せる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openActivities(user)
    await addActivity(user, 'ヨガ', '20')

    expect(await screen.findByText(/「ヨガ」を追加しました/)).toBeInTheDocument()
  })

  it('足した運動がホームに出て、目標の時間で表示される', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openActivities(user)
    await addActivity(user, 'ヨガ', '20')
    await screen.findByText(/「ヨガ」を追加しました/)

    await user.click(screen.getByRole('button', { name: 'もどる' }))
    await screen.findByText('今日のミッション')

    // 「12 / 20分」の 20分 側が、本人の決めた目標になっている
    expect(await screen.findByText('ヨガ 20分')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'ヨガ 20分' })).toBeInTheDocument()
  })

  it('足した運動を記録するとポイントが付く', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openActivities(user)
    await addActivity(user, 'ヨガ', '20')
    await screen.findByText(/「ヨガ」を追加しました/)
    await user.click(screen.getByRole('button', { name: 'もどる' }))
    await screen.findByText('今日のミッション')

    await user.click(screen.getByRole('button', { name: 'ヨガ 20分' }))

    expect(await screen.findByText('✓ ヨガ達成！')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByText(/ためたポイント/)).toHaveTextContent('10pt')
    })
  })

  it('目標に届かなくても、積み重ねた分がそのまま出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openActivities(user)
    await addActivity(user, 'ストレッチ', '20')
    await screen.findByText(/「ストレッチ」を追加しました/)
    await user.click(screen.getByRole('button', { name: 'もどる' }))
    await screen.findByText('今日のミッション')

    // 目標 20分 に対して 15分 を選ぶ
    await user.click(screen.getByRole('button', { name: 'ストレッチ 15分' }))

    expect(
      await screen.findByText('15分 積み重ねました。あと5分です！'),
    ).toBeInTheDocument()
    // 0 扱いにされていないこと
    expect(screen.queryByText(/失敗|未達成/)).not.toBeInTheDocument()
  })

  it('足した運動を押し直してもポイントが増えない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openActivities(user)
    await addActivity(user, 'ヨガ', '20')
    await screen.findByText(/「ヨガ」を追加しました/)
    await user.click(screen.getByRole('button', { name: 'もどる' }))
    await screen.findByText('今日のミッション')

    const tap = async () => user.click(screen.getByRole('button', { name: 'ヨガ 20分' }))

    await tap()
    await screen.findByText('✓ ヨガ達成！')
    await tap()
    await screen.findByText('10分だけでも ヨガしてみませんか？')
    await tap()
    await screen.findByText('✓ ヨガ達成！')

    await waitFor(() => {
      expect(screen.getByText(/ためたポイント/)).toHaveTextContent('10pt')
    })
    expect(screen.queryByText('20pt')).not.toBeInTheDocument()
  })

  it('目標の時間をあとから変えられる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openActivities(user)

    // ウォーキングの「変える」を押す
    const walkingCard = screen.getByText(/ウォーキング/).closest('section')
    if (!walkingCard) throw new Error('ウォーキングのカードが見つかりません')
    const editButton = [...walkingCard.querySelectorAll('button')].find(
      (button) => button.textContent === '変える',
    )
    if (!editButton) throw new Error('「変える」が見つかりません')
    await user.click(editButton)

    const form = (await screen.findByText(/を変える/)).closest('section')
    if (!form) throw new Error('変更フォームが見つかりません')
    const minutesInput = form.querySelector<HTMLInputElement>('input[type="number"]')
    if (!minutesInput) throw new Error('時間の入力欄が見つかりません')

    await user.clear(minutesInput)
    await user.type(minutesInput, '20')
    await user.click(screen.getByRole('button', { name: '保存する' }))

    await screen.findByText(/を保存しました/)

    await user.click(screen.getByRole('button', { name: 'もどる' }))
    await screen.findByText('今日のミッション')

    expect(await screen.findByText('ウォーキング 20分')).toBeInTheDocument()
  })

  it('同じ名前は付けられないことを、やさしく伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openActivities(user)
    await addActivity(user, 'ウォーキング', '20')

    const notice = await screen.findByRole('alert')
    expect(notice).toHaveTextContent('同じ名前の運動がすでにあります')
    // 責める言い方をしない
    expect(notice.textContent).not.toMatch(/失敗|不正|エラー/)
  })

  it('名前を空のまま追加しようとすると案内が出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openActivities(user)
    await user.click(screen.getByRole('button', { name: '追加する' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '運動の名前を入れてください',
    )
  })

  it('消すときは確認をはさみ、記録は残ると伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openActivities(user)

    await user.click(screen.getByRole('button', { name: 'トランポリンを消す' }))

    expect(await screen.findByText(/これまでの記録とポイントは残ります/)).toBeInTheDocument()
  })

  it('消した運動はホームから消えるが、ポイントは減らない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 先にトランポリンで 10pt ためる
    await user.click(screen.getByRole('button', { name: 'トランポリン 30分' }))
    await screen.findByText('✓ トランポリン達成！')
    await waitFor(() => {
      expect(screen.getByText(/ためたポイント/)).toHaveTextContent('10pt')
    })

    await openActivities(user)
    await user.click(screen.getByRole('button', { name: 'トランポリンを消す' }))
    await user.click(screen.getByRole('button', { name: '消す' }))
    await screen.findByText(/これまでの記録とポイントは残っています/)

    await user.click(screen.getByRole('button', { name: 'もどる' }))
    await screen.findByText('今日のミッション')

    // ホームの入力欄からは消えている
    expect(screen.queryByRole('button', { name: 'トランポリン 30分' })).toBeNull()
    // ためたポイントは減っていない
    await waitFor(() => {
      expect(screen.getByText(/ためたポイント/)).toHaveTextContent('10pt')
    })
  })

  it('消した運動をもとに戻せる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await openActivities(user)
    await user.click(screen.getByRole('button', { name: 'トランポリンを消す' }))
    await user.click(screen.getByRole('button', { name: '消す' }))

    await screen.findByText('消した運動')
    await user.click(screen.getByRole('button', { name: 'もどす' }))

    expect(await screen.findByText(/をもどしました/)).toBeInTheDocument()
  })
})

/* ==========================================================================
   続けたくなる仕掛け（2026-08-18 追加）
   ========================================================================== */

describe('続けたくなる仕掛け', () => {
  it('ホームに いまのレベルが出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    expect(await screen.findByText(/Lv\./)).toBeInTheDocument()
    expect(screen.getByText(/次のレベルまで あと\d+pt/)).toBeInTheDocument()
  })

  it('記録するとレベルの進み具合が増える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    const before = screen.getByText(/次のレベルまで あと(\d+)pt/).textContent ?? ''
    const beforePoints = Number(before.match(/(\d+)pt/)?.[1] ?? '0')

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('✓ ウォーキング達成！')

    await waitFor(() => {
      const after = screen.getByText(/次のレベルまで あと(\d+)pt/).textContent ?? ''
      const afterPoints = Number(after.match(/(\d+)pt/)?.[1] ?? '0')
      expect(afterPoints).toBeLessThan(beforePoints)
    })
  })

  it('つぎの目標が 1 つだけ出る（いくつも並べて急かさない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('✓ ウォーキング達成！')

    const labels = await screen.findAllByText('つぎの目標')
    expect(labels).toHaveLength(1)
  })

  it('はじめて使う日は、すぐ手が届くバッジを つぎの目標にする', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 1日目はごほうび（100pt＝10日ほど先）ではなく、
    // 今日記録すれば届くバッジを出す
    expect(await screen.findByText(/「はじめの一歩」まで/)).toBeInTheDocument()
    expect(screen.queryByText(/ごほうびまで あと100pt/)).not.toBeInTheDocument()
  })

  it('バッジがカテゴリごとに並び、集めた数が分かる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('あつめたバッジ')

    for (const category of ['はじめて', 'つづける', 'つみかさね', 'とくべつ']) {
      expect(screen.getByText(category)).toBeInTheDocument()
    }
    // 「いくつ集めたか / 全部で何個か」が読み取れる
    expect(screen.getByText(/\/ \d+ 個/)).toBeInTheDocument()
  })

  it('未獲得のバッジは「あと何をすれば届くか」が分かる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('あつめたバッジ')

    expect(screen.getAllByText(/^あと\d+/).length).toBeGreaterThan(0)
  })

  it('獲得したバッジは「獲得ずみ」と文字でも示す（色だけに頼らない）', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('✓ ウォーキング達成！')

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('あつめたバッジ')

    expect(screen.getAllByText(/獲得ずみ/).length).toBeGreaterThan(0)
  })

  it('ごほうびは「いま何ptか」と「あと何ptか」の両方が出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('目標にしているごほうび')

    expect(screen.getAllByText(/いま \d+pt \/ \d+pt/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/あと \d+pt/).length).toBeGreaterThan(0)
  })

  it('記録があると、レポートに「今月できたこと」の中身が出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('✓ ウォーキング達成！')

    await user.click(screen.getByRole('link', { name: /レポート/ }))
    await screen.findByText('今月できたこと')

    for (const label of ['目標に届いた日', '記録した日', '積み重ねた時間', '集めたバッジ']) {
      expect(screen.getByText(label)).toBeInTheDocument()
    }
  })

  it('はじめて使う日は、0 を並べずに前向きに案内する', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /レポート/ }))
    await screen.findByText('今月できたこと')

    // 「できたこと」の見出しの下に 0日 を並べない
    expect(screen.getByText(/今月はここからです/)).toBeInTheDocument()
    expect(screen.queryByText('目標に届いた日')).not.toBeInTheDocument()
  })

  it('バッジが 1 つも無いときは、最初の 1 つが近いことを伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByText('あつめたバッジ')

    expect(
      screen.getByText(/今日の記録をつけると、さっそく最初のバッジがもらえます/),
    ).toBeInTheDocument()
  })

  it('お休みのあとに戻ってくると、迎える言葉が出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    /* 6日前に記録を作る（お休みを挟んだ状態にする）。
       ⚠️ toISOString() は UTC を返すため、日本時間の 0〜9 時に実行すると
          日付が 1 日ずれる。日本時間の日付として組み立てる。 */
    const past = new Date()
    past.setDate(past.getDate() - 6)
    const pastDate = [
      past.getFullYear(),
      String(past.getMonth() + 1).padStart(2, '0'),
      String(past.getDate()).padStart(2, '0'),
    ].join('-')

    window.history.pushState({}, '', `/record/${pastDate}`)
    window.dispatchEvent(new PopStateEvent('popstate'))
    await screen.findByText('この日の記録')

    /* 時間ボタンは押した瞬間に保存される（2026-12-03・ホームと同じ）。
       はじめての記録なのでお祝いが出る。閉じてから、下のボタンでホームへ戻る */
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByRole('dialog')
    await closeCelebrations(user)
    await user.click(screen.getByRole('button', { name: 'この日を記録する' }))

    // ホームへ戻ると迎えられる
    await screen.findByText('今日のミッション')
    expect(await screen.findByText(/6日ぶりです/)).toBeInTheDocument()

    // 途切れたことを責めない
    const text = document.body.textContent ?? ''
    for (const word of ['途切れ', 'リセット', '0日に戻り', '失敗']) {
      expect(text).not.toContain(word)
    }
  })

  it('毎日続けているときは「おかえり」を出さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('✓ ウォーキング達成！')

    expect(screen.queryByText(/日ぶりです/)).not.toBeInTheDocument()
  })

  it('保存したあと、今日できたことをひとこと伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))

    /* はじめての記録なので、バッジのお祝いが先に出る。
       ひとことは保存の知らせの中にあり、お祝いを閉じてから出る（2026-12-02） */
    await screen.findByRole('dialog')
    await closeCelebrations(user)

    expect(await screen.findByText(/今日の目標を達成しました/)).toBeInTheDocument()
  })

  it('目標に届かなくても、積み重ねた分を伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 10分' }))

    /* 10 分でも、はじめての記録なので「はじめの一歩」のお祝いが先に出る。
       ひとことは、お祝いを閉じてから出る（2026-12-02） */
    await screen.findByRole('dialog')
    await closeCelebrations(user)

    expect(await screen.findByText('今日は10分 積み重ねました')).toBeInTheDocument()
  })

  it('責める言葉をどの画面にも出さない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    // 目標に届かない記録をしたうえで各画面を見る
    await user.click(screen.getByRole('button', { name: 'ウォーキング 10分' }))
    await screen.findByText('10分 積み重ねました。あと20分です！')

    for (const link of [/レポート/, /ごほうび/, /カレンダー/]) {
      await user.click(screen.getByRole('link', { name: link }))
      await waitFor(() => {
        const text = document.body.textContent ?? ''
        for (const word of ['失敗', '未達成', 'サボ', '太りました', '食べすぎ']) {
          expect(text).not.toContain(word)
        }
      })
    }
  })
})

describe('MVP の完成条件：閉じて開き直しても記録が残る', () => {
  it('記録したあとアプリを開き直しても内容が保持される', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('✓ ウォーキング達成！')
    await user.click(
      screen.getByRole('button', { name: 'ダンベルトレーニング 30分' }),
    )
    await screen.findByText('✓ ダンベルトレーニング達成！')
    await user.click(screen.getByRole('button', { name: '食べた' }))
    await screen.findByText('🍰 あと1回楽しめます')

    // アプリを閉じる
    first.unmount()

    // 開き直す（セットアップ画面には戻らない）
    render(<App />)

    expect(await screen.findByText(/テスト太郎さん/)).toBeInTheDocument()
    expect(await screen.findByText('✓ ウォーキング達成！')).toBeInTheDocument()
    expect(screen.getByText('✓ ダンベルトレーニング達成！')).toBeInTheDocument()
    expect(screen.getByText('🍰 あと1回楽しめます')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByText(/ためたポイント/)).toHaveTextContent('20pt')
    })
  })
})

describe('くわしい記録画面', () => {
  it('体調・メモ・体重を保存できる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /今日の記録をくわしく書く/ }))
    await screen.findByRole('heading', { name: '今日の記録' })

    await user.click(screen.getByRole('button', { name: /とても良い/ }))
    await user.type(screen.getByLabelText('ひとことメモ'), 'よく眠れました')
    await user.type(screen.getByLabelText('はかった日だけで大丈夫です'), '65.5')

    await user.click(screen.getByRole('button', { name: '今日を記録する' }))

    // ホームへ戻る
    await screen.findByText('今日のミッション')

    // 記録画面を開き直すと、入力した内容が残っている
    await user.click(screen.getByRole('link', { name: /今日の記録をくわしく書く/ }))
    await screen.findByRole('heading', { name: '今日の記録' })
    expect(screen.getByLabelText('ひとことメモ')).toHaveValue('よく眠れました')
    expect(screen.getByLabelText('はかった日だけで大丈夫です')).toHaveValue(65.5)
  })

  it('体調が悪い日は無理をさせない案内が出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /今日の記録をくわしく書く/ }))
    await screen.findByRole('heading', { name: '今日の記録' })

    await user.click(screen.getByRole('button', { name: /体調が悪い/ }))

    expect(await screen.findByText('今日は体調を優先しましょう')).toBeInTheDocument()
  })

  it('痛みがある日は医療機関の案内を添える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /今日の記録をくわしく書く/ }))
    await screen.findByRole('heading', { name: '今日の記録' })

    await user.click(screen.getByRole('button', { name: 'ある' }))

    expect(await screen.findByText('今日は無理せず休みましょう')).toBeInTheDocument()
    expect(
      screen.getByText('痛みが続く場合は医療機関へ相談してください'),
    ).toBeInTheDocument()
  })
})

describe('カレンダー画面', () => {
  it('印の見かたが分かるようになっている', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /カレンダー/ }))
    await screen.findByRole('heading', { name: 'カレンダー' })

    // 色や絵文字だけに頼らず、意味を文字でも示す
    expect(screen.getByText('印の見かた')).toBeInTheDocument()
    expect(screen.getByText(/ウォーキングとトランポリンの両方/)).toBeInTheDocument()
    expect(screen.getByText(/ダンベルトレーニング30分/)).toBeInTheDocument()
    expect(screen.getByText(/おやすみの日（運動を休むと本人が決めた日）/)).toBeInTheDocument()
  })

  it('記録した日が読み上げ用のラベルにも反映される', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('✓ ウォーキング達成！')
    await user.click(
      screen.getByRole('button', { name: 'ダンベルトレーニング 30分' }),
    )
    await screen.findByText('✓ ダンベルトレーニング達成！')

    await user.click(screen.getByRole('link', { name: /カレンダー/ }))
    await screen.findByRole('heading', { name: 'カレンダー' })

    expect(
      screen.getByRole('button', { name: /ウォーキング達成、ダンベルトレーニング達成/ }),
    ).toBeInTheDocument()
  })

  it('日付をタップするとその日の記録を書ける', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /カレンダー/ }))
    await screen.findByRole('heading', { name: 'カレンダー' })

    // 月のどの日でも同じ導線になるので、最初の 1 つを押す
    const dayButtons = screen.getAllByRole('button', { name: /記録なし/ })
    await user.click(dayButtons[0])

    expect(
      await screen.findByRole('heading', { name: /この日の記録|今日の記録/ }),
    ).toBeInTheDocument()
  })
})

describe('レポート画面', () => {
  it('仕様どおりの集計が表示される', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('✓ ウォーキング達成！')

    await user.click(screen.getByRole('link', { name: /レポート/ }))
    await screen.findByRole('heading', { name: '今週のまとめ' })

    // 3種目それぞれが「達成日数」と「積み重ねた時間」の両方に出る
    expect(screen.getAllByText('ウォーキング').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('トランポリン').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('ダンベルトレーニング').length).toBeGreaterThanOrEqual(2)

    // 週次・月次の集計
    expect(screen.getByText('今週のポイント')).toBeInTheDocument()
    expect(screen.getByText('今月の達成日数')).toBeInTheDocument()
    expect(screen.getByText('今月のポイント')).toBeInTheDocument()

    // 継続指標
    expect(screen.getByText('今週の達成率')).toBeInTheDocument()
    expect(screen.getByText('いちばん長く')).toBeInTheDocument()
    expect(screen.getByText('これまで 達成した日')).toBeInTheDocument()
  })

  it('30分に届かなかった日の時間も「積み重ねた時間」に出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('button', { name: 'ウォーキング 20分' }))
    await screen.findByText('20分 積み重ねました。あと10分です！')

    await user.click(screen.getByRole('link', { name: /レポート/ }))
    await screen.findByRole('heading', { name: '今週のまとめ' })

    // 「今月できたこと」にも時間が出るため、今週のカードに絞って確かめる
    const weeklyHeading = screen.getByText('今週 積み重ねた時間')
    const weeklyCard = weeklyHeading.closest('section')
    expect(weeklyCard).not.toBeNull()

    // 達成日数は 0 日のままでも、20分は消えない
    expect(within(weeklyCard as HTMLElement).getByText('20分')).toBeInTheDocument()
  })

  it('記録が無い週でも責めずに前向きな文言を出す', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /レポート/ }))
    await screen.findByRole('heading', { name: '今週のまとめ' })

    const body = document.body.textContent ?? ''
    for (const word of ['失敗', '未達成', 'サボ', '悪化', '食べすぎ', '太りました']) {
      expect(body).not.toContain(word)
    }
  })

  it('共有用の文章を組み立てられる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /レポート/ }))
    await screen.findByRole('heading', { name: '今週のまとめ' })

    expect(screen.getByText('今週の報告')).toBeInTheDocument()
    expect(screen.getByText(/🏋️ ダンベルトレーニング：/)).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /文章をコピーする/ }),
    ).toBeInTheDocument()
  })
})

describe('ごほうびを自分で決める', () => {
  /** ごほうび画面まで進む */
  async function openRewards(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('link', { name: /ごほうび/ }))
    await screen.findByRole('heading', { name: 'ごほうび' })
  }

  it('自分でごほうびを追加できる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openRewards(user)

    await user.click(screen.getByRole('button', { name: /ごほうびを追加する/ }))
    await user.type(screen.getByLabelText('なにをごほうびにしますか？'), '好きなパン')
    await user.type(screen.getByLabelText('何ポイントで受け取りますか？'), '150')
    await user.click(screen.getByRole('button', { name: '追加する' }))

    expect(await screen.findByRole('heading', { name: '好きなパン' })).toBeInTheDocument()
    expect(screen.getByText('あと 150pt')).toBeInTheDocument()
  })

  it('例から選んで入力を省略できる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openRewards(user)

    await user.click(screen.getByRole('button', { name: /ごほうびを追加する/ }))
    await user.click(screen.getByRole('button', { name: '温泉に行く' }))

    expect(screen.getByLabelText('なにをごほうびにしますか？')).toHaveValue('温泉に行く')
    expect(screen.getByLabelText('何ポイントで受け取りますか？')).toHaveValue(500)
  })

  it('追加したごほうびを後から変えられる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openRewards(user)

    await user.click(screen.getByRole('button', { name: /ごほうびを追加する/ }))
    await user.type(screen.getByLabelText('なにをごほうびにしますか？'), '好きなパン')
    await user.type(screen.getByLabelText('何ポイントで受け取りますか？'), '150')
    await user.click(screen.getByRole('button', { name: '追加する' }))
    await screen.findByRole('heading', { name: '好きなパン' })

    await user.click(screen.getByRole('button', { name: '好きなパンを変える' }))
    const titleInput = screen.getByLabelText('なにをごほうびにしますか？')
    await user.clear(titleInput)
    await user.type(titleInput, '好きなケーキ')
    await user.click(screen.getByRole('button', { name: 'この内容にする' }))

    expect(await screen.findByRole('heading', { name: '好きなケーキ' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '好きなパン' })).not.toBeInTheDocument()
  })

  it('消すときは確認をはさみ、ポイントは減らないと伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openRewards(user)

    await user.click(screen.getByRole('button', { name: 'ちょっとしたご褒美を消す' }))

    expect(await screen.findByText(/ためたポイントは減りません/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '消す' }))
    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: 'ちょっとしたご褒美' }),
      ).not.toBeInTheDocument()
    })
  })

  it('入力が正しくないときは案内を出す', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openRewards(user)

    await user.click(screen.getByRole('button', { name: /ごほうびを追加する/ }))
    await user.click(screen.getByRole('button', { name: '追加する' }))

    expect(await screen.findByText('ご褒美の名前を入力してください')).toBeInTheDocument()
  })

  it('受け取ったごほうびは履歴に残り、もう一度目標にできる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)
    await openRewards(user)

    // すぐ達成できる 10pt のごほうびを作る
    await user.click(screen.getByRole('button', { name: /ごほうびを追加する/ }))
    await user.type(screen.getByLabelText('なにをごほうびにしますか？'), 'お茶')
    await user.type(screen.getByLabelText('何ポイントで受け取りますか？'), '10')
    await user.click(screen.getByRole('button', { name: '追加する' }))
    await screen.findByRole('heading', { name: /お茶/ })

    // ホームでウォーキングを記録して 10pt ためる
    await user.click(screen.getByRole('link', { name: /ホーム/ }))
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
    await screen.findByText('✓ ウォーキング達成！')

    await openRewards(user)
    await user.click(await screen.findByRole('button', { name: '受け取りました' }))

    // 「使ったもの」ではなく「続けて手に入れたもの」として見せる
    expect(
      await screen.findByText('これまでに手に入れたごほうび'),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'お茶をもう一度目標にする' }))
    await waitFor(() => {
      expect(screen.queryByText('受け取ったごほうび')).not.toBeInTheDocument()
    })
  })
})

describe('目標にする日の管理', () => {
  it('設定から開いて、目標の日を追加できる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /せってい/ }))
    await user.click(screen.getByRole('link', { name: /目標にする日を決める/ }))

    await screen.findByRole('heading', { name: '目標にする日' })
    expect(
      screen.getByText('まだ目標の日がありません。下のボタンから追加できます。'),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /目標の日を追加する/ }))

    await user.click(screen.getByRole('button', { name: /旅行/ }))
    await user.type(screen.getByLabelText('いつですか？'), '2026-12-01')
    await user.click(screen.getByRole('button', { name: '追加する' }))

    expect(await screen.findByRole('heading', { name: /旅行/ })).toBeInTheDocument()
    // 最初の 1 件は自動でホームに表示される
    expect(screen.getByText('ホームに表示中')).toBeInTheDocument()
  })

  it('日付を選ばずに追加しようとすると案内が出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /せってい/ }))
    await user.click(screen.getByRole('link', { name: /目標にする日を決める/ }))
    await screen.findByRole('heading', { name: '目標にする日' })

    await user.click(screen.getByRole('button', { name: /目標の日を追加する/ }))
    await user.click(screen.getByRole('button', { name: '追加する' }))

    expect(await screen.findByText('日付を選んでください')).toBeInTheDocument()
  })

  it('消す操作は確認をはさみ、記録は消えないと伝える', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /せってい/ }))
    await user.click(screen.getByRole('link', { name: /目標にする日を決める/ }))
    await screen.findByRole('heading', { name: '目標にする日' })

    await user.click(screen.getByRole('button', { name: /目標の日を追加する/ }))
    await user.type(screen.getByLabelText('いつですか？'), '2026-12-01')
    await user.click(screen.getByRole('button', { name: '追加する' }))
    await screen.findByRole('heading', { name: /健康診断/ })

    await user.click(screen.getByRole('button', { name: '健康診断を消す' }))

    expect(await screen.findByText(/毎日の記録は消えません/)).toBeInTheDocument()
  })
})

describe('からだの記録（任意機能）', () => {
  it('既定では OFF で、記録画面への入口も出ていない', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /せってい/ }))
    await screen.findByRole('heading', { name: '設定' })

    expect(screen.getByRole('button', { name: 'からだの記録を使わない' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(
      screen.queryByRole('link', { name: /からだの記録をひらく/ }),
    ).not.toBeInTheDocument()
  })

  it('「使う」を選ぶと記録できるようになる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /せってい/ }))
    await screen.findByRole('heading', { name: '設定' })

    await user.click(screen.getByRole('button', { name: 'からだの記録を使う' }))

    const openLink = await screen.findByRole('link', { name: /からだの記録をひらく/ })
    await user.click(openLink)

    await screen.findByRole('heading', { name: 'からだの記録' })
    expect(
      screen.getByText('この記録はブラウザ内に保存され、アプリから外部へ自動送信されません。'),
    ).toBeInTheDocument()
    // 医学的な断定をしないことを画面上でも担保する
    expect(screen.getByText(/このアプリは体調を診断しません/)).toBeInTheDocument()
  })

  it('記録を追加すると一覧に残る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /せってい/ }))
    await screen.findByRole('heading', { name: '設定' })
    await user.click(screen.getByRole('button', { name: 'からだの記録を使う' }))
    await user.click(await screen.findByRole('link', { name: /からだの記録をひらく/ }))
    await screen.findByRole('heading', { name: 'からだの記録' })

    await user.click(screen.getByRole('button', { name: /記録を追加する/ }))
    await user.type(screen.getByLabelText('はじまった日'), '2026-08-01')
    await user.click(screen.getByRole('button', { name: '頭痛' }))
    await user.click(screen.getByRole('button', { name: '記録する' }))

    expect(await screen.findByText(/2026年8月1日/)).toBeInTheDocument()
    expect(screen.getByText('頭痛')).toBeInTheDocument()
  })

  it('はじまった日を選ばずに記録しようとすると案内が出る', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /せってい/ }))
    await screen.findByRole('heading', { name: '設定' })
    await user.click(screen.getByRole('button', { name: 'からだの記録を使う' }))
    await user.click(await screen.findByRole('link', { name: /からだの記録をひらく/ }))
    await screen.findByRole('heading', { name: 'からだの記録' })

    await user.click(screen.getByRole('button', { name: /記録を追加する/ }))
    await user.click(screen.getByRole('button', { name: '記録する' }))

    expect(await screen.findByText('はじまった日を選んでください')).toBeInTheDocument()
  })
})

describe('設定画面', () => {
  it('記録の状況とプライバシーの説明が見られる', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /せってい/ }))
    await screen.findByRole('heading', { name: '設定' })

    expect(screen.getByText('テスト太郎')).toBeInTheDocument()
    expect(
      screen.getByText('記録はこのブラウザ内に保存され、アプリから外部へ自動送信されません。'),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        '家族などと記録を自動で共有する機能はありません。週の報告文は、ご自身の操作でコピー・共有できます。',
      ),
    ).toBeInTheDocument()
  })

  it('記録を書き出せる（バックアップ）', async () => {
    // jsdom には Blob URL の仕組みが無い。
    // URL クラスごと差し替えると react-router の `new URL()` が壊れるため、
    // 静的メソッドだけを一時的に置き換えて、最後に必ず戻す。
    const originals = {
      create: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
      revoke: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
    }
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:test')
    const revokeObjectURL = vi.fn((_url: string) => {})
    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjectURL,
      configurable: true,
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeObjectURL,
      configurable: true,
    })
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})

    try {
      const user = userEvent.setup()
      render(<App />)
      await completeOnboarding(user)

      await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))
      await screen.findByText('✓ ウォーキング達成！')

      await user.click(screen.getByRole('link', { name: /せってい/ }))
      await screen.findByRole('heading', { name: '設定' })
      await user.click(screen.getByRole('button', { name: '記録を書き出す' }))

      expect(
        await screen.findByText('バックアップを書き出しました'),
      ).toBeInTheDocument()
      expect(createObjectURL).toHaveBeenCalledTimes(1)
      expect(createObjectURL.mock.calls[0][0]).toBeInstanceOf(Blob)
      expect(click).toHaveBeenCalledTimes(1)
      // 書き出したあとに Blob URL を解放している（メモリを抱えたままにしない）
      expect(revokeObjectURL).toHaveBeenCalledTimes(1)
    } finally {
      if (originals.create) {
        Object.defineProperty(URL, 'createObjectURL', originals.create)
      } else {
        Reflect.deleteProperty(URL, 'createObjectURL')
      }
      if (originals.revoke) {
        Object.defineProperty(URL, 'revokeObjectURL', originals.revoke)
      } else {
        Reflect.deleteProperty(URL, 'revokeObjectURL')
      }
    }
  })

  it('すべて消す操作は確認をはさむ', async () => {
    const user = userEvent.setup()
    render(<App />)
    await completeOnboarding(user)

    await user.click(screen.getByRole('link', { name: /せってい/ }))
    await screen.findByRole('heading', { name: '設定' })

    await user.click(screen.getByRole('button', { name: 'すべての記録を消す' }))
    expect(
      await screen.findByText('すべての記録が消えます。元にはもどせません。よろしいですか？'),
    ).toBeInTheDocument()
  })
})
