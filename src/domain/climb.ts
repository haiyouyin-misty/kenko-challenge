/**
 * 登山チャレンジ。
 *
 * ── これは何か ──────────────────────────────────
 * ためたポイントを「実在する山を登った高さ」に置き換えて見せる。
 *
 *   1ポイント = 1メートル
 *
 * ウォーキング 30分 で 10pt なら、10m 登ったことになる。
 *
 * ── なぜ作るか ──────────────────────────────────
 * ポイントの数字だけでは「あと何をすればよいか」が見えにくい。
 * 山なら **ゴールが最初から見えている**。
 * 山頂までの残りが分かり、今日進んだぶんも目に見える。
 *
 * ── 大事にしていること ──────────────────────────
 * **休んだ日に山を下らない。** 山はそこで待っている。
 * 減点も、赤い警告も、連続記録の強調もしない。
 * 次に体を動かした日に、その地点から続きを登る。
 * ──────────────────────────────────────────────
 *
 * ── 既存のデータには一切触れない ──────────────────
 * 進み具合は **既存のポイント履歴を読んで計算するだけ**。
 * ポイントを書き換えない・作らない・消さない。
 * 保存するのは「いつ始めたか」だけ（`climbChallenges`）。
 *
 * ごほうびと交換してもポイント履歴は減らないので、
 * 山を下ることも構造的に起こらない。
 */

import type { BusinessDate } from './date'
import type { PointTransaction } from './types'

/* ==========================================================================
   山
   ========================================================================== */

/**
 * 登山チャレンジの保存内容。
 *
 * **持つのは「いつ始めたか」だけ。**
 * 登った高さは既存のポイント履歴から毎回計算する。
 * 高さをここに保存すると、ポイントと二重に持つことになり、
 * どちらかがずれたときに直しようがなくなる。
 */
export interface ClimbChallenge {
  /** 1 ユーザー 1 件。`userId` をそのまま鍵にする。 */
  userId: string
  /** 始めた日（JST）。この日以降のポイントだけが山を登る。 */
  startedDate: BusinessDate
  startedAt: string
  updatedAt: string
}

export type MountainId = 'rokko' | 'kumotori' | 'fuji'

export interface Mountain {
  id: MountainId
  /** 表示名 */
  name: string
  /** 読み（読み上げと、ふりがなが要るときのため） */
  reading: string
  /** 実際の標高（m）。架空の数字は使わない。 */
  elevation: number
  /** どこの山か */
  area: string
  /** 一言紹介。登る前の楽しみになる書き方にする。 */
  description: string
  /** 登ったあとに出す一言 */
  summitNote: string
  /** 山の雰囲気（色の組み立てに使う） */
  theme: 'forest' | 'alpine' | 'fuji'
  /**
   * 途中のチェックポイント（その山の中で何 m 登ったところか）。
   *
   * ⚠️ **ゲームの中の区切りであって、実在の地点ではない。**
   * 実際の登山道には「○合目」「山小屋」などの地点があるが、
   * このアプリは標高 0m から数えて 1pt = 1m 登る。
   * 実際の登山口は途中の高さから始まり、しかも登山道ごとに違う
   * （富士山は登山道が 4 本あり、五合目の標高もそれぞれ違う）。
   * 実在の地名をこの数字に当てはめると、場所を偽ることになる。
   *
   * だから名前は「チェックポイント1」、高さはゲームの中の m で呼ぶ。
   * 間隔は「数日〜数週間で届く」ことを目安に、切りのよい数にした。
   */
  checkpoints: readonly number[]
}

/**
 * 登る順番。低い山から順に、実在の標高で並べる。
 *
 * ── 選んだ理由 ──────────────────────────────────
 * 六甲山   931m … 街のすぐ近くにある山。最初の一歩にちょうどよい高さ
 * 雲取山  2017m … 東京都でいちばん高い山。**山頂から富士山が見える**
 * 富士山  3776m … 日本一。最後の目標
 *
 * 雲取山を 2 つめにしたのは、山頂から富士山が見えるため。
 * 「次はあの山だ」と、物語がつながる。
 */
export const MOUNTAINS: readonly Mountain[] = [
  {
    id: 'rokko',
    name: '六甲山',
    reading: 'ろっこうさん',
    elevation: 931,
    area: '兵庫県',
    description: '街のすぐそばにある山です。まずはここから。',
    summitNote: '海と街を見下ろす山頂に着きました。',
    theme: 'forest',
    checkpoints: [150, 300, 450, 600, 750],
  },
  {
    id: 'kumotori',
    name: '雲取山',
    reading: 'くもとりやま',
    elevation: 2017,
    area: '東京都・埼玉県・山梨県',
    description: '東京でいちばん高い山。山頂からは富士山が見えます。',
    summitNote: '山頂から、次に登る富士山が見えています。',
    theme: 'alpine',
    checkpoints: [300, 600, 900, 1200, 1500, 1800],
  },
  {
    id: 'fuji',
    name: '富士山',
    reading: 'ふじさん',
    elevation: 3776,
    area: '静岡県・山梨県',
    description: '日本でいちばん高い山。最後の目標です。',
    summitNote: '日本でいちばん高いところに立ちました。',
    theme: 'fuji',
    checkpoints: [500, 1000, 1500, 2000, 2500, 3000, 3500],
  },
] as const

/** 全部を登りきったときの合計（931 + 2017 + 3776） */
export const TOTAL_ELEVATION = MOUNTAINS.reduce(
  (sum, mountain) => sum + mountain.elevation,
  0,
)

/* ==========================================================================
   進み具合
   ========================================================================== */

export interface ClimbProgress {
  /** 始めてから登った合計（m）。1ポイント = 1m。 */
  totalClimbed: number
  /** いま登っている山。すべて登りきっていれば null。 */
  current: Mountain | null
  /** いまの山を何m登ったか */
  climbedOnCurrent: number
  /** いまの山の山頂まであと何m */
  remainingOnCurrent: number
  /** いまの山の進み具合（0〜1） */
  currentRate: number
  /** 登りきった山 */
  completed: Mountain[]
  /** 次に登る山。いまが最後なら null。 */
  next: Mountain | null
  /** すべて登りきったか */
  allDone: boolean
  /** 今日ぶんで進んだ高さ（m） */
  todayGain: number
  /** 全体の進み具合（0〜1）。補助表示用。 */
  overallRate: number
}

type ClimbTransaction = Pick<PointTransaction, 'points' | 'targetDate'>

/**
 * チャレンジを始めてから積み上げた高さ。
 *
 * ── なぜ `targetDate` で数えるか ──────────────────
 * ポイントには「いつのぶんか（`targetDate`）」と
 * 「いつ記録されたか（`createdAt`）」がある。
 *
 * `createdAt` で数えると、**始めたあとに昔の日を書き足す**だけで
 * 山を登れてしまう。それでは「これから毎日動く」動機にならない。
 *
 * また、ポイントは記録を保存するたびに作り直される（reconcile）ので、
 * `createdAt` は変わりうる。`targetDate` は変わらない。
 *
 * どちらの理由でも `targetDate` を使う。
 */
export function sumClimbedMeters(
  transactions: readonly ClimbTransaction[],
  startedDate: BusinessDate,
): number {
  return transactions
    .filter((row) => row.targetDate >= startedDate)
    .reduce((sum, row) => sum + (Number.isFinite(row.points) ? row.points : 0), 0)
}

/**
 * 合計の高さから、いまどの山のどこにいるかを求める。
 *
 * **ポイントの余りは捨てない。** 山頂に届いて余った分は、
 * そのまま次の山の登りはじめになる（合計から引き算するだけなので自然にそうなる）。
 */
export function buildClimbProgress(
  transactions: readonly ClimbTransaction[],
  startedDate: BusinessDate,
  today: BusinessDate,
): ClimbProgress {
  const totalClimbed = Math.max(0, sumClimbedMeters(transactions, startedDate))

  const completed: Mountain[] = []
  let rest = totalClimbed
  let current: Mountain | null = null

  for (const mountain of MOUNTAINS) {
    if (rest >= mountain.elevation) {
      completed.push(mountain)
      rest -= mountain.elevation
      continue
    }
    current = mountain
    break
  }

  const onGoing = current
  const allDone = onGoing === null
  const climbedOnCurrent = onGoing ? rest : 0
  const remainingOnCurrent = onGoing ? Math.max(0, onGoing.elevation - rest) : 0
  const currentRate = onGoing
    ? Math.min(1, onGoing.elevation <= 0 ? 1 : rest / onGoing.elevation)
    : 1

  const currentIndex = onGoing
    ? MOUNTAINS.findIndex((mountain) => mountain.id === onGoing.id)
    : MOUNTAINS.length
  const next = currentIndex >= 0 ? (MOUNTAINS[currentIndex + 1] ?? null) : null

  // 今日ぶん。始める前の日は数えない。
  const todayGain =
    today >= startedDate
      ? transactions
          .filter((row) => row.targetDate === today)
          .reduce((sum, row) => sum + (Number.isFinite(row.points) ? row.points : 0), 0)
      : 0

  return {
    totalClimbed,
    current,
    climbedOnCurrent,
    remainingOnCurrent,
    currentRate,
    completed,
    next,
    allDone,
    todayGain,
    overallRate: Math.min(1, totalClimbed / TOTAL_ELEVATION),
  }
}

/* ==========================================================================
   3 つの山を「段階」として見る（2026-09-10 追加）

   ⚠️ **新しい保存は 1 つも増やさない。**
   段階の状態も、解放したかどうかも、すべて
   既存のポイント履歴から計算した `ClimbProgress` から導く。

   「解放フラグ」を保存すると、登った高さと二重に持つことになり、
   ずれたときに直せなくなる（高さを保存しない方針と同じ理由）。
   ========================================================================== */

/** 段階の状態 */
export type ClimbLevelState =
  /** まだ前の山を登りきっていない */
  | 'locked'
  /** いま登っている */
  | 'current'
  /** 登りきった */
  | 'completed'

export interface ClimbLevel {
  /** 1 から始まる段階の番号 */
  level: number
  mountain: Mountain
  state: ClimbLevelState
  /** その山で登った高さ（m） */
  climbed: number
  /** その山の山頂まで、あと何 m */
  remaining: number
  /** その山の中での進み具合（0〜1） */
  rate: number
  /** 画面に出す割合（両端を丸めない） */
  percent: number
  /** ロックされているとき、どの山を登れば解放されるか */
  unlockedBy: Mountain | null
}

/**
 * 3 つの山それぞれの状態を返す。
 *
 * 前の山を登りきるまで、次の山は `locked`。
 * 飛び級はできない（合計から順に引いていくので、構造として決まる）。
 */
export function buildClimbLevels(progress: ClimbProgress): ClimbLevel[] {
  const levels: ClimbLevel[] = []
  let rest = progress.totalClimbed
  let previousDone = true

  MOUNTAINS.forEach((mountain, index) => {
    let state: ClimbLevelState
    let climbed: number

    if (previousDone && rest >= mountain.elevation) {
      state = 'completed'
      climbed = mountain.elevation
      rest -= mountain.elevation
    } else if (previousDone) {
      state = 'current'
      climbed = Math.max(0, rest)
      rest = 0
    } else {
      state = 'locked'
      climbed = 0
    }

    const rate = mountain.elevation <= 0 ? 1 : Math.min(1, climbed / mountain.elevation)

    levels.push({
      level: index + 1,
      mountain,
      state,
      climbed,
      remaining: Math.max(0, mountain.elevation - climbed),
      rate,
      percent: climbPercent(rate),
      unlockedBy: state === 'locked' ? (MOUNTAINS[index - 1] ?? null) : null,
    })

    previousDone = state === 'completed'
  })

  return levels
}

/** その段階を開いてよいか（ロックされていなければ開いてよい） */
export function canOpenLevel(levels: ClimbLevel[], level: number): boolean {
  const found = levels.find((entry) => entry.level === level)
  return found !== undefined && found.state !== 'locked'
}

/** URL などで渡ってきた値を、段階の番号として読む（読めなければ null） */
export function parseLevelNumber(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null
  const parsed = Number(value)
  if (parsed < 1 || parsed > MOUNTAINS.length) return null
  return parsed
}

/* ==========================================================================
   文言
   ========================================================================== */

/**
 * 進み具合を **パーセント**にする。
 *
 * ── 端を丸めない ────────────────────────────────
 * ふつうに四捨五入すると、両端で嘘になる。
 *
 *   931m の山を 930m 登った時点 → 99.89% → **100%**
 *     「あと1m」と出ているのに「100% まで登りました」になる
 *
 *   931m の山を 3m 登った時点 → 0.32% → **0%**
 *     歩いたのに「0%」。§1 の「小さな積み重ねをゼロ扱いしない」に反する
 *
 * そこで両端だけ特別扱いする。
 *   - 山頂に届いていなければ、**99% より上にしない**
 *   - 少しでも登っていれば、**1% より下にしない**
 * ──────────────────────────────────────────────
 */
export function climbPercent(rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) return 0
  if (rate >= 1) return 100
  return Math.min(99, Math.max(1, Math.round(rate * 100)))
}

/** 「1,240m」のように、けた区切りで読みやすくする */
export function formatMeters(meters: number): string {
  const safe = Number.isFinite(meters) ? Math.max(0, Math.round(meters)) : 0
  return `${safe.toLocaleString('ja-JP')}m`
}

/**
 * 山頂までの案内。
 * 近づいてきたら、その気持ちを後押しする言い方にする。
 * 届かなかったことを責める言い方はしない。
 */
export function formatRemainingMessage(progress: ClimbProgress): string {
  if (progress.allDone) return 'すべての山を登りきりました'
  const remaining = progress.remainingOnCurrent
  if (remaining <= 0) return 'まもなく山頂です'
  if (remaining <= 50) return `山頂まで あと${formatMeters(remaining)}。もう少しです`
  return `山頂まで あと${formatMeters(remaining)}`
}

/** 今日の成果。0 のときは責めずに、山が待っていることを伝える。 */
export function formatTodayMessage(progress: ClimbProgress): string {
  if (progress.todayGain > 0) return `今日 +${formatMeters(progress.todayGain)} 登りました`
  return '山はここで待っています。いつでも続きから'
}

/** 次の山への期待。最後の山なら、そのことを伝える。 */
export function formatNextMessage(progress: ClimbProgress): string {
  if (progress.allDone) return ''
  if (!progress.next) return 'いま登っているのが、最後の山です'
  return `次は ${progress.next.name}（${formatMeters(progress.next.elevation)}）`
}

/** ホームに出す 1 行 */
export function formatHomeSummary(progress: ClimbProgress): string {
  if (progress.allDone) return 'すべての山を登りきりました'
  if (!progress.current) return ''
  return `${progress.current.name} を ${formatMeters(progress.climbedOnCurrent)} 登りました`
}

/* ==========================================================================
   登頂したかどうか
   ========================================================================== */

/**
 * 前回見たときと比べて、新しく登りきった山。
 *
 * ⚠️ **いまはどこからも呼んでいない。**（2026-09-09 に確認）
 *
 * これは最初に考えた方式で、バッジの演出と同じく
 * 「前の状態」と「いまの状態」を比べるものだった。
 * その場合、比べるための前の状態を **どこかに持つ**必要がある。
 *
 * 実際に採用したのは、下の `findSummitedToday`。
 * 今日ぶんを引いた高さと比べるだけで済み、
 * **保存するものが増えない**（日が変われば自然に消える）。
 *
 * 消していないのは、比べ方そのものは正しく、
 * 将来「前回見たとき」を持つ作りに変えるなら再び要るため。
 * 消してよいかは `IMPORTANT_APPROVALS.md` に載せてある。
 */
export function findNewlySummited(
  before: ClimbProgress,
  after: ClimbProgress,
): Mountain[] {
  const known = new Set(before.completed.map((mountain) => mountain.id))
  return after.completed.filter((mountain) => !known.has(mountain.id))
}

/**
 * **今日の登りで山頂に届いた山**を返す。
 *
 * ── なぜこの求め方か ────────────────────────────
 * 「登った」ことは保存していない（ポイントから毎回計算している）ので、
 * 「いつ登頂したか」を持っていない。
 *
 * そこで、今日ぶんを引いた高さと比べる。
 *
 *   今日を引く前 … まだ届いていない
 *   いま        … 届いている
 *
 * なら、その山頂は **今日の登りで越えた**ことになる。
 * 新しい保存領域を作らずに「今日の出来事」が分かる。
 *
 * 日が変われば自然に出なくなる。「見た」印も要らない。
 */
export function findSummitedToday(progress: ClimbProgress): Mountain[] {
  if (progress.todayGain <= 0) return []

  const before = progress.totalClimbed - progress.todayGain
  const summited: Mountain[] = []
  let threshold = 0

  for (const mountain of MOUNTAINS) {
    threshold += mountain.elevation
    if (before < threshold && progress.totalClimbed >= threshold) {
      summited.push(mountain)
    }
  }
  return summited
}

/** 登頂したときの見出し。富士山だけは特別な言い方にする。 */
export function formatSummitTitle(mountain: Mountain): string {
  return mountain.id === 'fuji'
    ? `${mountain.name}の山頂に立ちました`
    : `${mountain.name} 登頂！`
}

/* ==========================================================================
   つぎの目印
   ========================================================================== */

/** 目印を置く間隔（m）。100m ごとなら、数日で届く距離になる。 */
export const MARKER_STEP = 100

export interface NextMarker {
  /** つぎの目印の高さ（その山の中での m） */
  at: number
  /** そこまであと何m */
  remaining: number
}

/**
 * **つぎの目印**（100m ごと）。
 *
 * ── なぜ要るか ──────────────────────────────────
 * 山頂だけを見せると、富士山では目標が遠すぎる。
 * 3,776m は 1 日 35pt なら 100 日以上かかる。
 * 遠い目標だけでは「今日やる理由」にならない。
 *
 * そこで **数日で届く目印** を常に 1 つ見せる。
 * 100m なら 3 日ほど。今日の 35m がすぐ効いている実感になる。
 *
 * 山頂のほうが近いときは、目印を出さない（山頂を目指すほうが自然）。
 * 地名は作らない。**実在しない場所を、あるかのように見せない。**
 */
export function getNextMarker(progress: ClimbProgress): NextMarker | null {
  if (progress.allDone || !progress.current) return null

  const next = (Math.floor(progress.climbedOnCurrent / MARKER_STEP) + 1) * MARKER_STEP
  // 山頂のほうが近い（または同じ）なら、山頂を目指す
  if (next >= progress.current.elevation) return null

  return { at: next, remaining: next - progress.climbedOnCurrent }
}

/** つぎの目印の案内。近い目標をひとつだけ示す。 */
export function formatNextMarkerMessage(progress: ClimbProgress): string {
  const marker = getNextMarker(progress)
  if (!marker) return ''
  return `つぎの ${formatMeters(marker.at)} 地点まで あと${formatMeters(marker.remaining)}`
}

/* ==========================================================================
   チェックポイント（2026-09-14 追加）

   山頂は遠い。富士山は 1 日 35m でも 100 日以上かかる。
   「まず次の区切りまで」と思える目標を、道の上に並べる。

   ⚠️ **ここでも保存は増やさない。**
   着いたかどうかは「その山で何 m 登ったか」と比べるだけ。
   今日着いたかどうかも、登山と同じく「今日ぶんを引いた高さ」と比べる。
   ========================================================================== */

export interface CheckpointStatus {
  /** 1 から始まる番号 */
  index: number
  /** その山の中で何 m のところか */
  at: number
  reached: boolean
}

/** その山のチェックポイントと、着いたかどうか */
export function listCheckpoints(mountain: Mountain, climbed: number): CheckpointStatus[] {
  const safe = Number.isFinite(climbed) ? climbed : 0
  return mountain.checkpoints.map((at, i) => ({ index: i + 1, at, reached: safe >= at }))
}

export interface NextCheckpoint {
  index: number
  at: number
  remaining: number
}

/**
 * つぎのチェックポイント。
 * すべて通り過ぎていれば null（あとは山頂を目指す）。
 */
export function getNextCheckpoint(mountain: Mountain, climbed: number): NextCheckpoint | null {
  const safe = Number.isFinite(climbed) ? Math.max(0, climbed) : 0
  const index = mountain.checkpoints.findIndex((at) => at > safe)
  if (index < 0) return null
  const at = mountain.checkpoints[index]!
  return { index: index + 1, at, remaining: at - safe }
}

/** 「チェックポイント2」 */
export function formatCheckpointName(index: number): string {
  return `チェックポイント${index}`
}

/** 「チェックポイント2（300m）まで あと45m」。すべて通り過ぎていれば空文字 */
export function formatNextCheckpointMessage(mountain: Mountain, climbed: number): string {
  const next = getNextCheckpoint(mountain, climbed)
  if (!next) return ''
  return `${formatCheckpointName(next.index)}（${formatMeters(next.at)}）まで あと${formatMeters(next.remaining)}`
}

export interface CheckpointReached {
  mountain: Mountain
  index: number
  at: number
}

/**
 * **今日の登りで着いたチェックポイント**。
 *
 * 山頂の判定（`findSummitedToday`）と同じ考え方で、
 * 今日ぶんを引いた高さでは届いておらず、いまは届いているものを返す。
 * 保存は要らない。日が変われば自然に出なくなる。
 */
export function findCheckpointsReachedToday(progress: ClimbProgress): CheckpointReached[] {
  if (progress.todayGain <= 0) return []

  const before = progress.totalClimbed - progress.todayGain
  const reached: CheckpointReached[] = []
  let base = 0

  for (const mountain of MOUNTAINS) {
    mountain.checkpoints.forEach((at, i) => {
      const global = base + at
      if (before < global && progress.totalClimbed >= global) {
        reached.push({ mountain, index: i + 1, at })
      }
    })
    base += mountain.elevation
  }
  return reached
}

/**
 * **ホームのカードで知らせる**、今日着いたチェックポイント。
 *
 * ホームの登山カードは 1 枚だけなので、今日山頂に着いた日は山頂のほうだけを伝える
 * （「六甲山 登頂！」と「チェックポイント1 に着きました」を同じカードに並べない）。
 *
 * 山の詳細の画面は山ごとに分かれているので、こちらではなく
 * `findCheckpointsReachedToday` をその山で絞って使う。
 */
export function findCheckpointNoticesToday(progress: ClimbProgress): CheckpointReached[] {
  if (findSummitedToday(progress).length > 0) return []
  return findCheckpointsReachedToday(progress)
}
