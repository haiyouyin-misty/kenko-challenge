/**
 * データベースの更新が、ほかのタブに妨げられたときの案内のテスト。
 *
 * ── なぜここを見るか（2026-09-09 実機で確認）──────
 * 作業時間を足すのに、データベースの版を 3 → 4 へ上げた。
 *
 * 版を上げた直後は、**古い版を開いたままのタブ**があると、
 * 新しいタブの `openDB` が返ってこない（`blocked`）。
 * ブラウザで実際に試したところ、待たされたまま進まなかった。
 *
 * 何もしないと「よみこんでいます…」のまま止まって見える。
 * 母から見れば、ただアプリが開かない。原因も直し方も分からない。
 *
 * ここでは、妨げられていることが分かったときに
 *   - 何をすればよいか（ほかのタブを閉じる）が出る
 *   - 記録が消えていないと伝わる
 *   - ふだんの読み込みでは出ない
 * ことを確かめる。
 * ──────────────────────────────────────────────
 *
 * 使うデータはすべて架空。実在の人物の記録は一切使わない。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { deleteDB } from 'idb'
import {
  closeDB,
  DB_NAME,
  DB_VERSION,
  isUpgradeBlocked,
  onUpgradeBlockedChange,
} from '@/data/db'

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
})

afterEach(async () => {
  await closeDB()
})

describe('妨げられている状態の受け渡し', () => {
  it('はじめは妨げられていない', () => {
    expect(isUpgradeBlocked()).toBe(false)
  })

  it('変化を受け取れる（購読をやめられる）', () => {
    const seen: boolean[] = []
    const stop = onUpgradeBlockedChange((value) => seen.push(value))
    stop()
    // 購読をやめたあとは呼ばれない
    expect(seen).toEqual([])
  })
})

describe('読み込み画面', () => {
  it('ふだんは「ほかのタブ」の案内を出さない', async () => {
    const { App } = await import('./App')
    render(<App />)

    // 読み込み中の文言は出るが、案内は出ない
    expect(screen.queryByText(/ほかのタブ/)).not.toBeInTheDocument()
  })

  it('読み込みが終われば、案内は出ないまま', async () => {
    const { App } = await import('./App')
    render(<App />)

    await screen.findByText('健康チャレンジ')
    expect(screen.queryByText(/ほかのタブ/)).not.toBeInTheDocument()
  })
})

/* ==========================================================================
   実際に妨げられた状態を作って確かめる
   ========================================================================== */

describe('ほかのタブに妨げられているとき', () => {
  /**
   * 古い版を開いたままの接続を作る。
   * これがあると、より新しい版を開こうとしたときに `blocked` が起きる。
   *
   * ⚠️ 版は **1 つ前**（`DB_VERSION - 1`）にする。
   * うんと古い版（v1 など）を空のまま作ると、そこから順に走る移行が
   * 「あるはずの store が無い」で落ちる。
   * それは母の端末では起こらない形（v1 には store がある）なので、
   * 試したいことと関係ないところで失敗するだけになる。
   * ここで再現したいのは **1 つ前の版のタブが開いたまま**の状況。
   */
  async function holdOldConnection(version: number): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, version)
      request.onupgradeneeded = () => {
        // 中身は問わない。接続を掴んでいることが大事。
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }

  it('別の接続があると、更新が妨げられる（前提の確認）', async () => {
    const held = await holdOldConnection(DB_VERSION - 1)

    let blocked = false
    /* ⚠️ ここで開いた接続も必ず閉じる。
       閉じ忘れると、次のテストの `deleteDB` がこの接続に妨げられて
       **前準備のまま 30 秒待たされる**。
       症状は「あとのテストが軒並み時間切れ」になり、原因から遠く見える。
       実際にそれで丸ごと落ちた。

       妨げられている間は `request.result` を触れない（例外になる）ので、
       **開けたときに自分で閉じる**ようにしておく。 */
    const opened = new Promise<void>((resolve) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.onblocked = () => {
        blocked = true
      }
      request.onsuccess = () => {
        request.result.close()
        resolve()
      }
      request.onerror = () => resolve()
    })

    await waitFor(() => expect(blocked).toBe(true), { timeout: 3000 })

    // 妨げていた接続を外すと、待っていた接続が開いて、自分で閉じる
    held.close()
    await opened
  })

  it('妨げられたことを、アプリが気づく', async () => {
    // まず「気づけているか」だけを確かめる。
    // ここが通らなければ、画面に出ないのは当たり前なので切り分けになる。
    const { App } = await import('./App')
    const held = await holdOldConnection(DB_VERSION - 1)

    render(<App />)

    await waitFor(() => expect(isUpgradeBlocked()).toBe(true), { timeout: 8000 })

    held.close()
  })

  it('妨げられたら、閉じるものと押すところが出る', async () => {
    const { App } = await import('./App')

    // 先に「古い版を開いたままのタブ」を作る
    const held = await holdOldConnection(DB_VERSION - 1)

    render(<App />)

    // 案内が出る（読み込みは終わらない）。
    // 失敗したときに何が出ているか分かるよう、画面全体の文字で確かめる。
    await waitFor(
      () => expect(document.body.textContent ?? '').toContain('ほかのタブ'),
      { timeout: 8000 },
    )

    held.close()
  })

  it('妨げられても「記録が消えた」と思わせない', async () => {
    const { App } = await import('./App')
    const held = await holdOldConnection(DB_VERSION - 1)

    render(<App />)
    await waitFor(
      () => expect(document.body.textContent ?? '').toContain('ほかのタブ'),
      { timeout: 8000 },
    )

    expect(screen.getByText(/これまでの記録は消えていません/)).toBeInTheDocument()

    held.close()
  })

  it('技術的な言葉を出さない', async () => {
    const { App } = await import('./App')
    const held = await holdOldConnection(DB_VERSION - 1)

    render(<App />)
    await waitFor(
      () => expect(document.body.textContent ?? '').toContain('ほかのタブ'),
      { timeout: 8000 },
    )

    const body = document.body.textContent ?? ''
    for (const word of [
      'blocked',
      'IndexedDB',
      'upgrade',
      'version',
      'Error',
      'undefined',
    ]) {
      expect(body, `「${word}」が画面に出ている`).not.toContain(word)
    }

    held.close()
  })

  it('やり直すためのボタンがある', async () => {
    const { App } = await import('./App')
    const held = await holdOldConnection(DB_VERSION - 1)

    render(<App />)
    await waitFor(
      () => expect(document.body.textContent ?? '').toContain('ほかのタブ'),
      { timeout: 8000 },
    )

    const button = screen.getByRole('button', { name: '閉じたら、ここを押す' })
    expect(button).toBeInTheDocument()
    // 押しやすい大きさであること
    expect(button.className).toContain('min-h-14')

    held.close()
  })
})
