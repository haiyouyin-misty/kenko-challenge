/**
 * 控えの読み込みの結果を、設定の画面で正しく伝える。
 *
 * - 失敗したのに「もどしました」と出さない
 * - 正しい控えなのに「控えではない」と出さない
 * - 読み込めたあとの読み直しだけの失敗を、「読み込めなかった」と言わない
 *
 * 使うデータはすべて架空。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { deleteDB } from 'idb'
import { App } from './App'
import { closeDB, DB_NAME } from '@/data/db'
import { localRepository } from '@/data/localRepository'
import { todayJst } from '@/domain/date'
import { createEmptyDayRecordInput } from '@/domain/types'
import type { BackupData } from '@/data/repository'

let userId = ''
let backup: BackupData

beforeEach(async () => {
  await closeDB()
  await deleteDB(DB_NAME)
  userId = (
    await localRepository.setupNewUser({
      displayName: 'テスト花子',
      periodTrackingEnabled: false,
      createDefaultRewards: false,
      goal: null,
    })
  ).id
  await localRepository.saveDayRecord(userId, {
    ...createEmptyDayRecordInput(todayJst()),
    activityMinutes: { walking: 30, trampoline: 0, dumbbell: 0 },
  })
  backup = await localRepository.exportAll(userId)
})

afterEach(async () => {
  vi.restoreAllMocks()
  await closeDB()
})

/** 設定の画面で、この中身のファイルを選ぶ */
async function choose(content: string) {
  window.history.pushState({}, '', '/settings')
  render(<App />)
  const input = await screen.findByLabelText('書き出した記録のファイルを選ぶ')
  const file = new File([content], 'backup.json', { type: 'application/json' })
  await userEvent.setup().upload(input, file)
}

async function load(content: string): Promise<string> {
  await choose(content)
  return (await screen.findByRole('status')).textContent ?? ''
}

/** いまとは別に始めた記録の控え（1 人目の記録は 0 日） */
function otherProfileBackup(): BackupData {
  const other = 'user-other'
  return {
    ...backup,
    profile: { ...backup.profile!, id: other, updatedAt: '2026-08-01T00:00:00.000Z' },
    activitySettings: backup.activitySettings?.map((row) => ({ ...row, userId: other })),
    dayRecords: [],
    pointTransactions: [],
    userBadges: [],
    appSettings: null,
    notificationSettings: null,
  }
}

describe('控えの読み込みの知らせ', () => {
  it('正しい控え', async () => {
    expect(await load(JSON.stringify(backup))).toBe('控えから記録をもどしました')
  })

  it('控えではないファイル', async () => {
    expect(await load('これは控えではありません')).toBe(
      'このファイルは、記録の控えではないようです',
    )
  })

  it('正しい控えだが、保存の途中で失敗した: 控えのせいにせず、いまの記録が無事なことを伝える', async () => {
    const { put } = IDBObjectStore.prototype
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...args
    ) {
      if (this.name === 'dayRecords') {
        throw new DOMException('架空の失敗', 'QuotaExceededError')
      }
      return put.apply(this, args)
    })

    expect(await load(JSON.stringify(backup))).toBe(
      '控えを読み込めませんでした。いまの記録はそのままです。もう一度お試しください。',
    )
    // 技術的な言葉を画面に出さない
    expect(document.body.textContent).not.toMatch(/Quota|DOMException|undefined/)
  })

  it('別に始めた記録の控えで、いまの記録のほうが多い: 「もどしました」と出さない', async () => {
    expect(await load(JSON.stringify(otherProfileBackup()))).toBe(
      'この控えは、いまの記録とは別に始めた記録のものです。いまの記録を守るため、読み込みませんでした。いまの記録はそのままです。',
    )
    expect(await localRepository.listActivities(userId)).toHaveLength(3)
  })

  it('読み込めたが、画面の読み直しだけ失敗した: 「いまの記録はそのままです」と言わない', async () => {
    const changed = structuredClone(backup)
    changed.dayRecords[0].memo = '控えのメモ'
    const original = localRepository.importAll.bind(localRepository)
    vi.spyOn(localRepository, 'importAll').mockImplementation(async (data) => {
      const result = await original(data)
      // 読み込みが終わったあとの読み直しだけを失敗させる
      vi.spyOn(localRepository, 'listDayRecords').mockRejectedValue(new Error('架空の失敗'))
      return result
    })

    await choose(JSON.stringify(changed))
    await screen.findByText(/データを読み込めませんでした/)
    expect(document.body.textContent).not.toContain('いまの記録はそのままです')

    vi.restoreAllMocks()
    expect((await localRepository.listDayRecords(userId))[0].memo).toBe('控えのメモ')
  })
})
