/**
 * バックアップ（記録の控え）の検証テスト。
 *
 * 正式なアドレスへ記録を移すとき、利用者はファイルを取り違えることがある。
 * こわれた控えを取り込んでしまうと記録が失われかねないため、
 * **取り込む前に断れること** をここで担保する。
 *
 * ここで使うデータはすべて架空のもの。実在の記録は一切使わない。
 */

import { describe, expect, it } from 'vitest'
import {
  CURRENT_BACKUP_VERSION,
  SUPPORTED_BACKUP_VERSIONS,
  validateBackup,
} from './repository'

/** 最小限の正しい控え */
function makeBackup(overrides: Record<string, unknown> = {}) {
  return {
    version: CURRENT_BACKUP_VERSION,
    exportedAt: '2026-08-06T00:00:00.000Z',
    profile: {
      id: 'user-1',
      displayName: 'テストさん',
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
    },
    dayRecords: [
      {
        id: 'record-1',
        userId: 'user-1',
        date: '2026-08-03',
        walkingMinutes: 30,
        trampolineMinutes: 0,
        dumbbellMinutes: 30,
        ateSweets: false,
        condition: null,
        hasPain: false,
        painNote: '',
        memo: '',
        weight: null,
        isLightMode: false,
        createdAt: '2026-08-03T00:00:00.000Z',
        updatedAt: '2026-08-03T00:00:00.000Z',
      },
    ],
    pointTransactions: [],
    periodRecords: [],
    goalEvents: [],
    rewards: [],
    userBadges: [],
    notificationSettings: null,
    appSettings: null,
    ...overrides,
  }
}

describe('validateBackup — 受け入れる場合', () => {
  it('いまの版の控えを受け入れる', () => {
    const result = validateBackup(makeBackup())
    expect(result.ok).toBe(true)
  })

  it('ひとつ前の版（家族共有あり・ダンベルなし）も受け入れる', () => {
    const legacy = makeBackup({
      version: 1,
      dayRecords: [
        {
          id: 'record-1',
          userId: 'user-1',
          date: '2026-08-03',
          walkingMinutes: 30,
          trampolineMinutes: 0,
          // dumbbellMinutes は無い
          ateSweets: false,
          condition: null,
          hasPain: false,
          painNote: '',
          memo: '',
          weight: null,
          isLightMode: false,
          createdAt: '2026-08-03T00:00:00.000Z',
          updatedAt: '2026-08-03T00:00:00.000Z',
        },
      ],
      // v1 にしかない項目が混ざっていても弾かない
      supportMessages: [],
      sharingSettings: null,
      familyGroup: null,
    })
    expect(validateBackup(legacy).ok).toBe(true)
  })

  it('記録が 1 件も無い控えも受け入れる', () => {
    expect(validateBackup(makeBackup({ dayRecords: [] })).ok).toBe(true)
  })

  it('一覧の項目が省略されていても受け入れる', () => {
    const partial = makeBackup()
    delete (partial as Record<string, unknown>).rewards
    delete (partial as Record<string, unknown>).userBadges
    expect(validateBackup(partial).ok).toBe(true)
  })

  it('利用者が入っていなくても受け入れる', () => {
    // 記録があるのに持ち主のいない「いまの版」だけは、2026-12-17 から断る（`profileGone.test.ts`）
    expect(validateBackup(makeBackup({ profile: null, dayRecords: [] })).ok).toBe(true)
    expect(validateBackup(makeBackup({ profile: null, version: 6 })).ok).toBe(true)
  })

  it('サポートする版が仕様どおり', () => {
    /* v1 = 家族共有あり / v2 = ダンベル追加 / v3 = 本人が決める運動
       v4 = 作業時間 / v5 = 登山チャレンジ */
    for (const version of [1, 2, 3, 4, 5]) {
      expect(SUPPORTED_BACKUP_VERSIONS, `v${version}`).toContain(version)
    }
    // いま書き出す版は、支えている版のいちばん新しいもの
    expect(CURRENT_BACKUP_VERSION).toBe(Math.max(...SUPPORTED_BACKUP_VERSIONS))
  })

  it('**古い版を切り捨てていない**（引っ越しの控えが読めなくなる）', () => {
    // 新しい版を足すたびに、ここで古い版が消えていないか確かめる
    for (const version of [1, 2, 3, 4]) {
      expect(SUPPORTED_BACKUP_VERSIONS, `v${version} が読めなくなっている`).toContain(
        version,
      )
    }
  })

  it('運動の設定が入っていない古い控えも受け入れる', () => {
    const old = makeBackup({ version: 2 })
    delete (old as Record<string, unknown>).activitySettings
    expect(validateBackup(old).ok).toBe(true)
  })

  it('運動の設定が入った控えを受け入れる', () => {
    const withActivities = makeBackup({
      activitySettings: [
        {
          id: 'walking',
          userId: 'user-1',
          name: 'ウォーキング',
          emoji: '🚶',
          targetMinutes: 20,
          order: 0,
          archived: false,
          createdAt: '2026-08-01T00:00:00.000Z',
          updatedAt: '2026-08-01T00:00:00.000Z',
        },
      ],
    })
    expect(validateBackup(withActivities).ok).toBe(true)
  })
})

describe('validateBackup — 運動の設定がこわれている場合', () => {
  it('運動の一覧が配列でない控えを断る', () => {
    const result = validateBackup(makeBackup({ activitySettings: 'こわれています' }))
    expect(result.ok).toBe(false)
  })

  it('名前の無い運動が混ざった控えを断る', () => {
    const result = validateBackup(
      makeBackup({ activitySettings: [{ id: 'walking', userId: 'user-1' }] }),
    )
    expect(result.ok).toBe(false)
  })

  it('id の無い運動が混ざった控えを断る', () => {
    const result = validateBackup(
      makeBackup({ activitySettings: [{ name: 'ヨガ', userId: 'user-1' }] }),
    )
    expect(result.ok).toBe(false)
  })
})

describe('validateBackup — 断る場合', () => {
  /** 断ったときのメッセージを取り出す */
  function messageOf(input: unknown): string {
    const result = validateBackup(input)
    expect(result.ok).toBe(false)
    return result.ok ? '' : result.message
  }

  it('まったく別の JSON を断る', () => {
    expect(messageOf({ hello: 'world' })).toBe(
      'このファイルは、記録の控えではないようです',
    )
  })

  it('文字列や配列を断る', () => {
    expect(validateBackup('{}').ok).toBe(false)
    expect(validateBackup([]).ok).toBe(false)
    expect(validateBackup(null).ok).toBe(false)
    expect(validateBackup(undefined).ok).toBe(false)
  })

  it('版が書かれていない控えを断る', () => {
    const noVersion = makeBackup()
    delete (noVersion as Record<string, unknown>).version
    expect(messageOf(noVersion)).toBe('このファイルは、記録の控えではないようです')
  })

  it('新しすぎる版は、アプリの更新をうながす', () => {
    const message = messageOf(makeBackup({ version: CURRENT_BACKUP_VERSION + 1 }))
    expect(message).toContain('新しいバージョン')
    expect(message).toContain('アプリを新しく')
  })

  it('知らない版を断る', () => {
    expect(messageOf(makeBackup({ version: 0 }))).toBe(
      'この控えは、いまのアプリでは読み込めません',
    )
  })

  it('記録が配列でない控えを断る', () => {
    expect(messageOf(makeBackup({ dayRecords: 'こわれています' }))).toBe(
      'このファイルは、記録の控えではないようです',
    )
  })

  it('日付がこわれている記録を断る', () => {
    const broken = makeBackup()
    broken.dayRecords[0].date = '2026-13-99'
    expect(messageOf(broken)).toBe('この控えは一部がこわれているようです')
  })

  it('日付が日付でない記録を断る', () => {
    const broken = makeBackup()
    ;(broken.dayRecords[0] as Record<string, unknown>).date = 12345
    expect(messageOf(broken)).toBe('この控えは一部がこわれているようです')
  })

  it('持ち主の分からない記録を断る', () => {
    const broken = makeBackup()
    delete (broken.dayRecords[0] as Record<string, unknown>).userId
    expect(messageOf(broken)).toBe('この控えは一部がこわれているようです')
  })

  it('利用者の形がこわれている控えを断る', () => {
    expect(messageOf(makeBackup({ profile: { id: 'user-1' } }))).toBe(
      'この控えは一部がこわれているようです',
    )
  })

  it('ご褒美の一覧が配列でない控えを断る', () => {
    expect(messageOf(makeBackup({ rewards: 'こわれています' }))).toBe(
      'この控えは一部がこわれているようです',
    )
  })
})

describe('断るときの文言', () => {
  it('技術的な言葉を利用者に見せない', () => {
    const inputs: unknown[] = [
      { hello: 'world' },
      makeBackup({ version: 99 }),
      makeBackup({ dayRecords: 'x' }),
      makeBackup({ profile: { id: 'a' } }),
    ]

    for (const input of inputs) {
      const result = validateBackup(input)
      expect(result.ok).toBe(false)
      if (result.ok) continue

      for (const word of [
        'JSON',
        'undefined',
        'null',
        'Error',
        'parse',
        'version',
        'Array',
      ]) {
        expect(result.message).not.toContain(word)
      }
      // 責める言い方をしない
      for (const word of ['失敗', '不正', 'エラー']) {
        expect(result.message).not.toContain(word)
      }
    }
  })
})
