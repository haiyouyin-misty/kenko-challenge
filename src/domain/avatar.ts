/**
 * 登山でいっしょに登るアバター（2026-09-14 追加）。
 *
 * ── なぜ作るか ──────────────────────────────────
 * 道の上に丸い印があるだけだと、「自分が登っている」感じにならない。
 * 道の上に **自分の分身** がいて、体を動かした分だけその分身が進むと、
 * 数字を読まなくても「今日はここまで来た」が分かる。
 *
 * ── 決めごと ────────────────────────────────────
 * - 名前は **服装の型** にする（「ナチュラル」など）。
 *   人の名前を付けると、年齢や性格を勝手に決めることになる
 * - 年齢・体型・容姿の良し悪しを連想させる言葉を使わない
 * - 見た目を選ぶだけ。**アバターに経験値・レベル・装備・通貨は作らない**
 *   （ゲームの仕組みを増やすと、続けること自体より操作が目的になる）
 *
 * ── 既存のデータには触れない ──────────────────────
 * 保存するのは「どのアバターを選んだか」だけで、
 * 専用の入れ物（`climbAvatars`）に置く。
 * 登った高さ・ポイント・バッジ・ごほうびは **読みもしない**。
 * アバターを何度変えても、山の進み具合は 1m も動かない。
 *
 * ── 女性のアバターを足した（2026-09-14）──────────
 * これまでの 4 人（男性）に対応する女性版を 4 人足し、8 人から選べるようにした。
 *
 * ⚠️ **これまでの 4 人の id（`natural` など）は変えない。**
 * すでに選んでいる人の保存内容・控えは、そのまま同じアバターとして読める。
 * 女性版は新しい id（`female-natural` など）を足しただけなので、
 * データの移行も書き換えも要らない。
 */

/** 服装の型。男性版と女性版で共通（テーマ・配色・アウトドア度をそろえる） */
export type AvatarStyle = 'natural' | 'active' | 'casual' | 'outdoor'

export type AvatarGender = 'male' | 'female'

/**
 * アバターの id。
 * 男性版はこれまでの id（型の名前そのまま）、女性版は `female-` を前に付ける。
 */
export type AvatarId = AvatarStyle | `female-${AvatarStyle}`

export interface AvatarDefinition {
  id: AvatarId
  /** 画面に出す名前（服装の型） */
  name: string
  /** ひとことの説明。選ぶときの手がかり */
  description: string
  gender: AvatarGender
  /** 対応する服装の型（男性版と女性版で同じ） */
  style: AvatarStyle
}

/**
 * 選べるアバター（男性 4 人 → 女性 4 人の順）。
 *
 * 服の色だけを変えた 4 人にしない。
 * 帽子・髪型・荷物・持ち物で **輪郭（シルエット）** が変わるようにしてある。
 *
 *   ナチュラル … つばの広い帽子・中くらいのリュック
 *   アクティブ … キャップ（女性はサンバイザー）・小さなリュック
 *   カジュアル … 帽子なし・肩掛けのかばん
 *   アウトドア … ニット帽・大きなリュックと寝袋・登山用のストック
 *
 * 女性版は、同じ型のテーマと配色を保ったまま、
 * 髪型・帽子の形・服の型（丈・すそ・スカート・パンツの幅）で違いを出す。
 * 体つきの違いは強調しない。
 */
export const AVATARS: readonly AvatarDefinition[] = [
  {
    id: 'natural',
    name: 'ナチュラル',
    description: '日よけの帽子で、景色を楽しみながら',
    gender: 'male',
    style: 'natural',
  },
  {
    id: 'active',
    name: 'アクティブ',
    description: 'キャップとスポーツウェアで、軽やかに',
    gender: 'male',
    style: 'active',
  },
  {
    id: 'casual',
    name: 'カジュアル',
    description: 'いつもの服で、気軽に一歩ずつ',
    gender: 'male',
    style: 'casual',
  },
  {
    id: 'outdoor',
    name: 'アウトドア',
    description: '大きなリュックとストックで、本格的に',
    gender: 'male',
    style: 'outdoor',
  },
  {
    id: 'female-natural',
    name: 'ナチュラル',
    description: 'つば広の帽子と首元のスカーフで、景色を楽しみながら',
    gender: 'female',
    style: 'natural',
  },
  {
    id: 'female-active',
    name: 'アクティブ',
    description: 'サンバイザーとスポーツウェアで、軽やかに',
    gender: 'female',
    style: 'active',
  },
  {
    id: 'female-casual',
    name: 'カジュアル',
    description: 'いつもの服とゆったりしたパンツで、気軽に一歩ずつ',
    gender: 'female',
    style: 'casual',
  },
  {
    id: 'female-outdoor',
    name: 'アウトドア',
    description: '山歩き用のスカートと大きなリュックで、本格的に',
    gender: 'female',
    style: 'outdoor',
  },
] as const

/** 選ぶ画面の分け方と、読み上げ・お知らせで使う言葉 */
export const AVATAR_GENDER_LABELS: Readonly<Record<AvatarGender, string>> = {
  male: '男性',
  female: '女性',
}

/** まだ選んでいないときのアバター（これまでと同じ） */
export const DEFAULT_AVATAR_ID: AvatarId = 'natural'

/** 選んだアバターの保存内容。1 ユーザー 1 件。 */
export interface ClimbAvatarSetting {
  /** `userId` をそのまま鍵にする */
  userId: string
  avatarId: AvatarId
  updatedAt: string
}

export function isAvatarId(value: unknown): value is AvatarId {
  return typeof value === 'string' && AVATARS.some((avatar) => avatar.id === value)
}

/**
 * 保存庫や控えから読んだ値を、使えるアバターにする。
 * 知らない値（こわれた値・未来の版で増えた値）は、既定のアバターにする。
 * **読み取りのたびに直して書き戻すことはしない。**
 */
export function normalizeAvatarId(value: unknown): AvatarId {
  return isAvatarId(value) ? value : DEFAULT_AVATAR_ID
}

export function findAvatar(id: AvatarId): AvatarDefinition {
  return AVATARS.find((avatar) => avatar.id === id) ?? AVATARS[0]!
}

/** その id の服装の型 */
export function avatarStyleOf(id: AvatarId): AvatarStyle {
  return findAvatar(id).style
}

/** 男性・女性ごとのアバター（並びは AVATARS のまま） */
export function listAvatarsByGender(gender: AvatarGender): AvatarDefinition[] {
  return AVATARS.filter((avatar) => avatar.gender === gender)
}

/**
 * 8 人のうち 1 人に決まる呼び方。「ナチュラル（女性）」。
 * 型の名前だけだと男性版と女性版が同じになるので、お知らせ・読み上げではこちらを使う。
 */
export function formatAvatarLabel(avatar: AvatarDefinition): string {
  return `${avatar.name}（${AVATAR_GENDER_LABELS[avatar.gender]}）`
}
