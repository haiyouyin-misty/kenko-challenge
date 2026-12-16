/**
 * くわしい記録の「書きかけ」と、保存の結果の伝え方（2026-12-16）。
 *
 * 1. 書きかけは、その日を開いているあいだだけ。
 *    別の日へ移ったら捨てる（忘れたころに元の日に戻ってこない）
 * 2. **保存できなかった** ときは、画面を移らず、書いた内容を残す
 * 3. **保存はできて、画面の読み直しだけができなかった** ときは、
 *    「保存できませんでした」と言わない（入れ直してしまうため）
 *
 * 使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME } from '@/data/db'
import { localRepository } from '@/data/localRepository'
import { addDays, todayJst } from '@/domain/date'
import { createEmptyDayRecordInput } from '@/domain/types'

const SAVE_FAILED = '保存できませんでした。もう一度お試しください。'
const LOAD_FAILED = 'データを読み込めませんでした'

let TODAY = ''
let userId = ''

beforeEach(async () => {
  TODAY = todayJst()
  await closeDB()
  await deleteDB(DB_NAME)
  window.history.pushState({}, '', '/')
  userId = (
    await localRepository.setupNewUser({
      displayName: 'テスト花子',
      periodTrackingEnabled: false,
      createDefaultRewards: false,
      goal: null,
    })
  ).id
})

afterEach(async () => {
  vi.restoreAllMocks()
  await closeDB()
})

/** ブラウザの「戻る」「進む」で、別の日の画面へ直接移る */
function jumpTo(path: string) {
  act(() => {
    window.history.pushState({}, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
}

const memo = () => screen.getByLabelText('ひとことメモ')

async function openRecord(path: string) {
  window.history.pushState({}, '', path)
  render(<App />)
  await screen.findByText(/さんの記録/)
  return userEvent.setup()
}

describe('書きかけは、その日を開いているあいだだけ', () => {
  it('別の日へ移ると引き継がず、元の日に戻っても戻ってこない', async () => {
    const dayA = addDays(TODAY, -3)
    const dayB = addDays(TODAY, -2)
    await localRepository.saveDayRecord(userId, {
      ...createEmptyDayRecordInput(dayB),
      memo: 'この日に書いたメモ',
    })

    const user = await openRecord(`/record/${dayA}`)
    await user.type(memo(), '書きかけ')
    expect(memo()).toHaveValue('書きかけ')

    jumpTo(`/record/${dayB}`)
    expect(memo()).toHaveValue('この日に書いたメモ')
    jumpTo(`/record/${dayA}`)
    expect(memo()).toHaveValue('')

    // 戻ってから保存しても、書きかけは保存されない
    await user.click(screen.getByRole('button', { name: 'この日を記録する' }))
    await waitFor(async () =>
      expect(await localRepository.getDayRecord(userId, dayA)).toMatchObject({ memo: '' }),
    )
  })

  it('保存できた欄は書きかけではなくなる。同じ画面でもう一度保存しても、別のタブで直した内容を戻さない', async () => {
    // アドレスを直接開いたときなど、戻る先が無いと、保存しても同じ画面に残る
    vi.spyOn(window.history, 'go').mockImplementation(() => undefined)
    const save = vi.spyOn(localRepository, 'saveDayRecord')
    const user = await openRecord('/record')
    const submit = async () => {
      const done = save.mock.calls.length
      await user.click(screen.getByRole('button', { name: '今日を記録する' }))
      await waitFor(() => expect(save.mock.calls.length).toBe(done + 1))
      await act(async () => {
        await save.mock.results[done]!.value
      })
      // 読み直しまで終わると、ボタンがもう一度押せるようになる
      await waitFor(() =>
        expect(screen.getByRole('button', { name: '今日を記録する' })).toBeEnabled(),
      )
    }

    await user.type(memo(), '先に書いたメモ')
    await submit()
    expect(memo()).toHaveValue('先に書いたメモ')

    await localRepository.saveDayRecord(userId, { date: TODAY, memo: '別のタブで直したメモ' })
    await submit()
    expect((await localRepository.getDayRecord(userId, TODAY))?.memo).toBe(
      '別のタブで直したメモ',
    )
    expect(memo()).toHaveValue('別のタブで直したメモ')
  })
})

describe('保存できなかったとき', () => {
  it('くわしい記録の画面を移らず、書いた内容を残す。もう一度押せば保存できる', async () => {
    const user = await openRecord('/record')
    await user.type(memo(), '架空のメモ')
    const spy = vi
      .spyOn(localRepository, 'saveDayRecord')
      .mockRejectedValue(new Error('QuotaExceededError'))
    await user.click(screen.getByRole('button', { name: '今日を記録する' }))

    expect(await screen.findByText(SAVE_FAILED)).toBeInTheDocument()
    expect(window.location.pathname).toBe('/record')
    expect(memo()).toHaveValue('架空のメモ')

    spy.mockRestore()
    await user.click(screen.getByRole('button', { name: '今日を記録する' }))
    await waitFor(async () =>
      expect(await localRepository.getDayRecord(userId, TODAY)).toMatchObject({
        memo: '架空のメモ',
      }),
    )
  })
})

describe('保存はできて、画面の読み直しだけができなかったとき', () => {
  /** 保存したあとの読み直しだけを失敗させる */
  function makeReloadFail(method: 'listDayRecords' | 'listPersonRecords') {
    vi.spyOn(localRepository, method).mockRejectedValue(new Error('UnknownError'))
  }

  it('運動の時間ボタン', async () => {
    const user = await openRecord('/record')
    makeReloadFail('listDayRecords')
    await user.click(screen.getByRole('button', { name: 'ウォーキング 30分' }))

    expect(await screen.findByText(LOAD_FAILED)).toBeInTheDocument()
    expect(screen.queryByText(SAVE_FAILED)).not.toBeInTheDocument()
    expect((await localRepository.getDayRecord(userId, TODAY))?.walkingMinutes).toBe(30)
  })

  it('2 人目の記録', async () => {
    const user = await openRecord(`/person/son/record/${TODAY}`)
    makeReloadFail('listPersonRecords')
    await user.click(screen.getByRole('button', { name: '腹筋 20回' }))
    await user.click(screen.getByRole('button', { name: '保存する' }))

    expect(await screen.findByText(LOAD_FAILED)).toBeInTheDocument()
    expect(screen.queryByText(SAVE_FAILED)).not.toBeInTheDocument()
    expect((await localRepository.getPersonRecord('son', TODAY))?.sitUps).toBe(20)
  })
})
