/**
 * チェックポイントとアバター定義の見張り（2026-09-14）。
 *
 * ── ここで守りたいこと ──────────────────────────
 * P0 実在の地点名（○合目など）を **ゲームの数字に当てはめない**
 * P1 次のチェックポイントまでの残りが、境目で 1m もずれない
 * P1 「今日着いた」は今日の登りで越えたときだけ（前の日のぶんを数え直さない）
 * P1 アバターは 3〜5 人。知らない値は既定のアバターとして読む
 *
 * 使うデータはすべて架空。
 */

import { describe, expect, it } from 'vitest'
import {
  buildClimbProgress,
  findCheckpointNoticesToday,
  findCheckpointsReachedToday,
  formatCheckpointName,
  formatNextCheckpointMessage,
  getNextCheckpoint,
  listCheckpoints,
  MOUNTAINS,
} from './climb'
import {
  AVATARS,
  avatarStyleOf,
  DEFAULT_AVATAR_ID,
  findAvatar,
  formatAvatarLabel,
  isAvatarId,
  listAvatarsByGender,
  normalizeAvatarId,
} from './avatar'

const START = '2026-09-01'
const TODAY = '2026-09-10'
const YESTERDAY = '2026-09-09'

const tx = (targetDate: string, points: number) => ({ targetDate, points })
const [ROKKO, KUMOTORI, FUJI] = MOUNTAINS as [
  (typeof MOUNTAINS)[number],
  (typeof MOUNTAINS)[number],
  (typeof MOUNTAINS)[number],
]

describe('チェックポイントの並び', () => {
  it('どの山も 4〜8 か所で、登る順に並び、山頂より手前にある', () => {
    for (const mountain of MOUNTAINS) {
      const points = mountain.checkpoints
      expect(points.length, mountain.name).toBeGreaterThanOrEqual(4)
      expect(points.length, mountain.name).toBeLessThanOrEqual(8)
      for (let i = 0; i < points.length; i += 1) {
        expect(points[i]!, `${mountain.name} の ${i + 1} 番目`).toBeGreaterThan(0)
        expect(points[i]!, `${mountain.name} の ${i + 1} 番目`).toBeLessThan(mountain.elevation)
        if (i > 0) expect(points[i]!).toBeGreaterThan(points[i - 1]!)
      }
    }
  })

  it('後の山ほど、チェックポイントが多い（道が長い）', () => {
    expect(ROKKO.checkpoints.length).toBeLessThan(KUMOTORI.checkpoints.length)
    expect(KUMOTORI.checkpoints.length).toBeLessThan(FUJI.checkpoints.length)
  })

  it('【事実】実在の地点名（合目・山小屋など）を使っていない', () => {
    // このアプリは標高 0m から数えるので、実在の地点の高さと対応しない
    for (const index of [1, 2, 3, 7]) {
      const name = formatCheckpointName(index)
      expect(name).toBe(`チェックポイント${index}`)
      for (const word of ['合目', '小屋', '峠', '登山口', '五合']) {
        expect(name).not.toContain(word)
      }
    }
    for (const mountain of MOUNTAINS) {
      const text = JSON.stringify(mountain)
      expect(text, mountain.name).not.toContain('合目')
    }
  })
})

describe('つぎのチェックポイント', () => {
  it('境目で 1m もずれない（着いた瞬間に次へ移る）', () => {
    expect(getNextCheckpoint(ROKKO, 0)).toEqual({ index: 1, at: 150, remaining: 150 })
    expect(getNextCheckpoint(ROKKO, 149)).toEqual({ index: 1, at: 150, remaining: 1 })
    expect(getNextCheckpoint(ROKKO, 150)).toEqual({ index: 2, at: 300, remaining: 150 })
    expect(getNextCheckpoint(ROKKO, 749)).toEqual({ index: 5, at: 750, remaining: 1 })
  })

  it('すべて通り過ぎたら null（あとは山頂を目指す）', () => {
    expect(getNextCheckpoint(ROKKO, 750)).toBeNull()
    expect(getNextCheckpoint(ROKKO, 930)).toBeNull()
    expect(formatNextCheckpointMessage(ROKKO, 800)).toBe('')
  })

  it('案内の文言', () => {
    expect(formatNextCheckpointMessage(KUMOTORI, 555)).toBe('チェックポイント2（600m）まで あと45m')
    expect(formatNextCheckpointMessage(FUJI, 0)).toBe('チェックポイント1（500m）まで あと500m')
  })

  it('おかしな数でも落ちない', () => {
    expect(getNextCheckpoint(ROKKO, Number.NaN)?.index).toBe(1)
    expect(getNextCheckpoint(ROKKO, -20)?.remaining).toBe(150)
    expect(listCheckpoints(ROKKO, Number.NaN).every((c) => !c.reached)).toBe(true)
  })

  it('着いたかどうかは、ちょうどの高さで「着いた」になる', () => {
    const list = listCheckpoints(ROKKO, 300)
    expect(list.map((c) => c.reached)).toEqual([true, true, false, false, false])
  })
})

describe('今日着いたチェックポイント', () => {
  it('今日の登りで越えたときだけ返す', () => {
    const progress = buildClimbProgress([tx(YESTERDAY, 140), tx(TODAY, 20)], START, TODAY)
    expect(findCheckpointsReachedToday(progress).map((c) => [c.mountain.id, c.index])).toEqual([
      ['rokko', 1],
    ])
  })

  it('前の日に着いていたものは、今日また数えない', () => {
    const progress = buildClimbProgress([tx(YESTERDAY, 160), tx(TODAY, 20)], START, TODAY)
    expect(findCheckpointsReachedToday(progress)).toEqual([])
  })

  it('今日まだ登っていなければ、何も返さない', () => {
    const progress = buildClimbProgress([tx(YESTERDAY, 160)], START, TODAY)
    expect(findCheckpointsReachedToday(progress)).toEqual([])
  })

  it('山を越えた先の山のチェックポイントも、正しい山として返す', () => {
    // 六甲山 931m を越えて、雲取山の 300m 地点まで今日届いた
    const progress = buildClimbProgress([tx(YESTERDAY, 900), tx(TODAY, 340)], START, TODAY)
    const found = findCheckpointsReachedToday(progress).map((c) => [c.mountain.id, c.index])
    expect(found).toEqual([['kumotori', 1]])
  })

  it('ちょうど着いた日も「着いた」', () => {
    const progress = buildClimbProgress([tx(YESTERDAY, 290), tx(TODAY, 10)], START, TODAY)
    expect(findCheckpointsReachedToday(progress).map((c) => c.index)).toEqual([2])
  })
})

describe('ホームで知らせるチェックポイント', () => {
  it('ふつうの日は、今日着いたものをそのまま知らせる', () => {
    const progress = buildClimbProgress([tx(YESTERDAY, 140), tx(TODAY, 20)], START, TODAY)
    expect(findCheckpointNoticesToday(progress).map((c) => c.index)).toEqual([1])
  })

  it('山頂に着いた日は、山頂だけを知らせる（同じカードに 2 つ並べない）', () => {
    // 六甲山 931m を越えて、雲取山のチェックポイント1（300m）にも今日届いた
    const progress = buildClimbProgress([tx(YESTERDAY, 900), tx(TODAY, 340)], START, TODAY)
    expect(findCheckpointsReachedToday(progress)).toHaveLength(1)
    expect(findCheckpointNoticesToday(progress)).toEqual([])
  })

  it('今日登っていなければ、何も知らせない', () => {
    const progress = buildClimbProgress([tx(YESTERDAY, 160)], START, TODAY)
    expect(findCheckpointNoticesToday(progress)).toEqual([])
  })
})

describe('アバターの定義', () => {
  /* 2026-09-14 に女性版 4 人を足して 8 人になった（以前は「3〜5 人・名前が重ならない」）。
     名前（服装の型）は男性版と女性版で同じなので、重ならないのは「呼び方」で見る。 */
  it('男性 4 人と女性 4 人の、合わせて 8 人。id が重ならない', () => {
    expect(AVATARS).toHaveLength(8)
    expect(new Set(AVATARS.map((a) => a.id)).size).toBe(8)
    expect(listAvatarsByGender('male').map((a) => a.id)).toEqual([
      'natural',
      'active',
      'casual',
      'outdoor',
    ])
    expect(listAvatarsByGender('female').map((a) => a.id)).toEqual([
      'female-natural',
      'female-active',
      'female-casual',
      'female-outdoor',
    ])
  })

  it('【P0】これまでの 4 人（男性）の id・名前・説明は変わっていない', () => {
    // すでに選んで保存している人・控えの中の値が、同じアバターとして読めること
    expect(
      listAvatarsByGender('male').map(({ id, name, description }) => ({ id, name, description })),
    ).toEqual([
      { id: 'natural', name: 'ナチュラル', description: '日よけの帽子で、景色を楽しみながら' },
      { id: 'active', name: 'アクティブ', description: 'キャップとスポーツウェアで、軽やかに' },
      { id: 'casual', name: 'カジュアル', description: 'いつもの服で、気軽に一歩ずつ' },
      { id: 'outdoor', name: 'アウトドア', description: '大きなリュックとストックで、本格的に' },
    ])
    for (const id of ['natural', 'active', 'casual', 'outdoor']) {
      expect(isAvatarId(id), id).toBe(true)
      expect(normalizeAvatarId(id), id).toBe(id)
    }
  })

  it('女性版は、男性版の型と 1 対 1 で対応する（同じ型・同じ名前）', () => {
    for (const male of listAvatarsByGender('male')) {
      const female = listAvatarsByGender('female').filter((a) => a.style === male.style)
      expect(female, `${male.name} の女性版が 1 人ではない`).toHaveLength(1)
      expect(female[0]!.name).toBe(male.name)
      expect(female[0]!.id).toBe(`female-${male.style}`)
      expect(avatarStyleOf(female[0]!.id)).toBe(avatarStyleOf(male.id))
      // 説明も色違いの言い換えではなく、服装の違いを書いている
      expect(female[0]!.description).not.toBe(male.description)
    }
  })

  it('8 人とも、呼び方（名前と男性・女性）が重ならない', () => {
    const labels = AVATARS.map(formatAvatarLabel)
    expect(new Set(labels).size).toBe(8)
    expect(formatAvatarLabel(findAvatar('natural'))).toBe('ナチュラル（男性）')
    expect(formatAvatarLabel(findAvatar('female-natural'))).toBe('ナチュラル（女性）')
  })

  it('名前と説明がある（絵だけに頼らない）', () => {
    for (const avatar of AVATARS) {
      expect(avatar.name.length, avatar.id).toBeGreaterThan(0)
      expect(avatar.description.length, avatar.id).toBeGreaterThan(0)
    }
  })

  it('年齢・体型・容姿を連想させる言葉を使わない', () => {
    const text = JSON.stringify(AVATARS)
    for (const word of ['若', '年配', 'シニア', 'おばあ', 'おじい', '太', '痩', 'やせ', '美', 'かわいい', 'きれい']) {
      expect(text, word).not.toContain(word)
    }
  })

  it('既定のアバターは、選べるアバターのひとり（これまでと同じナチュラル・男性）', () => {
    expect(isAvatarId(DEFAULT_AVATAR_ID)).toBe(true)
    expect(findAvatar(DEFAULT_AVATAR_ID).id).toBe(DEFAULT_AVATAR_ID)
    expect(DEFAULT_AVATAR_ID).toBe('natural')
  })

  it('知らない値は、既定のアバターとして読む', () => {
    for (const bad of [
      undefined,
      null,
      '',
      'dragon',
      3,
      {},
      'NATURAL',
      'female-dragon',
      'female_natural',
      'FEMALE-natural',
      'male-natural',
    ]) {
      expect(normalizeAvatarId(bad), String(bad)).toBe(DEFAULT_AVATAR_ID)
    }
    for (const avatar of AVATARS) {
      expect(normalizeAvatarId(avatar.id)).toBe(avatar.id)
    }
  })
})
