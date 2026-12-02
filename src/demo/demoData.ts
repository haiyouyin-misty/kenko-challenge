/**
 * 審査用デモの架空データ（2026-11-27）。
 *
 * ⚠️ 本番用のビルドには入らない。
 *    このファイルを読むのは審査用デモの入口（`src/demo/main.demo.tsx`）だけで、
 *    本番の入口（`src/main.tsx`）からはどこからもつながっていない
 *    （`src/demo/demoIsolation.test.ts` で見張っている）。
 *
 * ⚠️ **すべて架空。** 実在の人の記録・名前・体重・体調・メモは 1 つも使わない。
 *    呼び名は「サンプル」、体重は入れない、メモは空のまま。
 *
 * ⚠️ **1 人目（母）には作業時間を入れない**（2026-11-27 訂正）。
 *    母はこのアプリで作業時間を記録していない（ご本人の説明）。
 *    作業時間は、2 人目のカレンダー（開発者本人が自分で使う）の 4 項目の 1 つとしてだけ入れる。
 *    アプリの作業時間の機能そのものは変えていない（デモの架空データを直しただけ）。
 *
 * 日付は **開いた日（今日・JST）から数える**。
 * いつ開いても「直近 9 週間に記録が並び、昨日・おとといと今日が空いている」状態になるので、
 * 審査の方はすぐに「今日の記録」を試せる。
 *
 * ここは純粋な関数だけ（保存はしない）。保存は `seedDemo.ts` が行う。
 */

import { addDays, getDayOfWeek, startOfWeek, type BusinessDate } from '@/domain/date'
import type {
  ActivitySetting,
  ConditionLevel,
  DayRecord,
  PointTransaction,
  UserProfile,
} from '@/domain/types'
import { SECOND_PERSON_ID, type PersonDayRecord } from '@/domain/person'
import type { AvatarId } from '@/domain/avatar'
import { sumClimbedMeters } from '@/domain/climb'
import { CURRENT_BACKUP_VERSION, type BackupData, type InitialSetup } from '@/data/repository'

/** デモの呼び名（架空） */
export const DEMO_DISPLAY_NAME = 'サンプル'

/** いっしょに登るアバター */
export const DEMO_AVATAR_ID: AvatarId = 'female-natural'

/** 何日前までさかのぼって記録を作るか（約 9 週間） */
export const DEMO_DAYS = 63

/** 本人が足した運動の例（最初から入っている 3 種目とは別に 1 つ） */
export const DEMO_STRETCH_ID = 'demo-stretch'

/**
 * 記録しなかった日（何日前か）。**昨日とおととい（1・2）だけ**。
 *
 * デモを開いた最初の画面で「おかえりなさい」が出て、今日を記録すると
 * 休み明けのボーナスが付く。このアプリのいちばんの工夫
 * （休んでも責めず、戻ってきたことを喜ぶ）が、最初の画面で伝わるようにするため。
 *
 * ── 2026-12-01 の夜に変えた（ご本人の指示）──────────────────
 * 以前は、5・12〜14・20・27・33〜34・40・47〜48・54・61 も記録しなかった日にしていた。
 * すると、その前後で何度も「休み明け」があったことになり、
 * **開いた時点で「おかえりバッジ」がもう取れていた**。
 * 審査の方が今日を記録しても、いちばん伝えたいお祝いが出なかった。
 *
 * いまは、過去に休んだ日を「おやすみ（🌿）を選んで記録した日」や、運動した日にしてある。
 * おやすみの日は続けている日に数えるので、**過去の休み明けは 0 回**。
 * 審査の方が今日を記録したときが初めての休み明けになり、おかえりバッジのお祝いが出る
 * （`demoData.test.ts` で、どの曜日に開いても、新しく取れるのがおかえりバッジ 1 つだけであることを見る）。
 * ──────────────────────────────────────────────
 */
const REST_DAYS = new Set([1, 2])

/** 記録がある日の数（63 日のうち、記録しなかった昨日とおとといを除いたもの） */
export const DEMO_RECORD_COUNT = DEMO_DAYS - REST_DAYS.size
/**
 * 本人が運動をせずに「おやすみ」にした日（カレンダーの 🌿）。
 * 2026-12-01 に 🌿 の意味を「おやすみの日」に変えたので、運動は 0 分にした
 * （以前は「軽めの日」として 10 分歩いていた）。
 * 休むと決めて記録した日も、続けている日に数えることが、カレンダーで見えるようにする。
 * 2026-12-01 の夜に、以前は記録しなかった日のうち 12・33・47・61 もここへ移した（上の説明）。
 */
const OYASUMI_DAYS = new Set([8, 12, 22, 33, 36, 47, 50, 61])
/** 目標までは届かなかったが、少し積み重ねた日 */
const PARTIAL_DAYS = new Set([3, 17, 29, 44, 57])

/** 初回設定（オンボーディング）で選ぶのと同じ内容 */
export function buildDemoSetup(today: BusinessDate): InitialSetup {
  return {
    displayName: DEMO_DISPLAY_NAME,
    goal: { title: '健康診断', date: addDays(today, 55), type: 'healthCheckup' },
    periodTrackingEnabled: false,
    createDefaultRewards: true,
  }
}

interface DemoBackupInput {
  /**
   * 初回設定で作られたプロフィール。**そのまま** 控えに入れる。
   * 控えの読み込み（`importAll`）は、プロフィールが無いと持ち主が分からず、
   * 運動の設定を読み飛ばすため（実ブラウザで「ストレッチ」が入らないことで気づいた）。
   */
  profile: UserProfile
  /** 初回設定で作られた運動（ウォーキング / トランポリン / ダンベルトレーニング） */
  activities: readonly ActivitySetting[]
  today: BusinessDate
  /** 作成日時として入れる値 */
  timestamp: string
}

function requireActivity(activities: readonly ActivitySetting[], id: string): ActivitySetting {
  const found = activities.find((activity) => activity.id === id)
  if (!found) throw new Error(`demo: activity not found (${id})`)
  return found
}

/**
 * 初回設定のあとに取り込む、架空の記録一式（控えと同じ形）。
 * ごほうび・目標の日は初回設定で作るので、ここには入れない。
 * ポイントとバッジも入れない（取り込んだあと、アプリが記録から計算し直す）。
 */
export function buildDemoBackup({ profile, activities, today, timestamp }: DemoBackupInput): BackupData {
  const userId = profile.id
  const walking = requireActivity(activities, 'walking')
  const trampoline = requireActivity(activities, 'trampoline')
  const dumbbell = requireActivity(activities, 'dumbbell')
  const stretch: ActivitySetting = {
    id: DEMO_STRETCH_ID,
    userId,
    name: 'ストレッチ',
    emoji: '🧘',
    targetMinutes: 10,
    order: Math.max(...activities.map((activity) => activity.order)) + 1,
    archived: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
  const allActivities = [...activities, stretch]
  const targets = Object.fromEntries(
    allActivities.map((activity) => [activity.id, activity.targetMinutes]),
  )

  const records: DayRecord[] = []
  for (let offset = DEMO_DAYS; offset >= 1; offset -= 1) {
    if (REST_DAYS.has(offset)) continue
    const date = addDays(today, -offset)
    const minutes: Record<string, number> = {
      [walking.id]: 0,
      [trampoline.id]: 0,
      [dumbbell.id]: 0,
      [stretch.id]: 0,
    }
    let isLightMode = false
    let condition: ConditionLevel = 'good'

    if (OYASUMI_DAYS.has(offset)) {
      // おやすみ（保存の形は isLightMode）。運動は 0 分のまま
      isLightMode = true
      condition = 'tired'
    } else if (PARTIAL_DAYS.has(offset)) {
      minutes[walking.id] = 15
      condition = 'normal'
    } else {
      switch (getDayOfWeek(date)) {
        case 1: // 月
          minutes[walking.id] = 30
          break
        case 2: // 火
          minutes[walking.id] = 30
          minutes[trampoline.id] = 30
          condition = 'great'
          break
        case 3: // 水
          minutes[walking.id] = 30
          minutes[dumbbell.id] = 30
          break
        case 4: // 木
          minutes[walking.id] = 30
          minutes[trampoline.id] = 30
          minutes[stretch.id] = 10
          break
        case 5: // 金（ウォーキングは目標の手前まで。ストレッチはできた）
          minutes[walking.id] = 20
          minutes[stretch.id] = 10
          condition = 'normal'
          break
        case 6: // 土
          minutes[walking.id] = 30
          minutes[trampoline.id] = 30
          minutes[dumbbell.id] = 30
          condition = 'great'
          break
        default: // 日
          minutes[trampoline.id] = 30
          minutes[stretch.id] = 10
          break
      }
    }

    records.push({
      id: `demo-day-${date}`,
      userId,
      date,
      activityMinutes: minutes,
      activityTargets: { ...targets },
      walkingMinutes: minutes[walking.id],
      trampolineMinutes: minutes[trampoline.id],
      dumbbellMinutes: minutes[dumbbell.id],
      ateSweets: false,
      condition,
      hasPain: false,
      painNote: '',
      memo: '',
      weight: null,
      isLightMode,
      createdAt: timestamp,
      updatedAt: timestamp,
    })
  }

  /* 甘いもの: 週に 2 回まで。3 週前の 1 週だけ 3 回（その週は週のボーナスが付かない）。
     「3 回食べた週」があっても、責める言い方はどこにも出ない。
     3 週前は必ず丸 1 週ぶんあり、休みが続いても記録は 4 日以上あるので、3 回は必ず入る。 */
  const weeks = new Map<BusinessDate, DayRecord[]>()
  for (const record of records) {
    const monday = startOfWeek(record.date)
    weeks.set(monday, [...(weeks.get(monday) ?? []), record])
  }
  const weekKeys = [...weeks.keys()].sort()
  weekKeys.forEach((monday, index) => {
    const days = weeks.get(monday) ?? []
    const picks = index === weekKeys.length - 3 ? [0, 1, 2] : [1, 4]
    for (const pick of picks) {
      const day = days[pick]
      if (day) day.ateSweets = true
    }
  })

  /* 2 人目（開発者本人）の 4 項目: 直近 20 日のうち 14 日（日曜は休み）。
     腕立て伏せ・腹筋・握力トレーニングの回数と、作業時間（平日 8 時間）。
     母のポイント・バッジ・ごほうび・登山には関わらない（別の入れ物）。 */
  const personRecords: PersonDayRecord[] = []
  for (let offset = 1; offset <= 20 && personRecords.length < 14; offset += 1) {
    const date = addDays(today, -offset)
    const dayOfWeek = getDayOfWeek(date)
    if (dayOfWeek === 0) continue
    personRecords.push({
      id: `demo-person-${date}`,
      personId: SECOND_PERSON_ID,
      date,
      pushUps: 20 + (offset % 3) * 10,
      sitUps: 20 + (offset % 2) * 10,
      gripReps: offset % 2 === 0 ? 100 : 50,
      workMinutes: dayOfWeek >= 1 && dayOfWeek <= 5 ? 480 : 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    })
  }

  return {
    version: CURRENT_BACKUP_VERSION,
    exportedAt: timestamp,
    profile,
    dayRecords: records,
    pointTransactions: [],
    periodRecords: [],
    goalEvents: [],
    rewards: [],
    userBadges: [],
    notificationSettings: null,
    appSettings: null,
    activitySettings: allActivities,
    // 1 人目（母）の作業時間は入れない（上の説明）
    workLogs: [],
    climbChallenge: null,
    climbAvatar: null,
    personNames: [],
    personRecords,
  }
}

/**
 * 登山を「いつ始めたことにするか」を決める。
 *
 * 1 つめの山（六甲山）の **山頂の少し手前**（あと `minRemaining` m 以上）になる、
 * いちばん早い日を選ぶ。審査の方が今日の記録を 2 つほど入れると、山頂に届くことがある。
 *
 * 登った高さは保存しない（アプリと同じく、ポイントから毎回計算する）。
 * ここで決めるのは「始めた日」だけ。
 */
export function chooseDemoClimbStart(
  transactions: readonly Pick<PointTransaction, 'points' | 'targetDate'>[],
  today: BusinessDate,
  firstElevation: number,
  minRemaining = 11,
): BusinessDate {
  let start = today
  for (let offset = 1; offset <= DEMO_DAYS + 7; offset += 1) {
    const candidate = addDays(today, -offset)
    if (firstElevation - sumClimbedMeters(transactions, candidate) < minRemaining) break
    start = candidate
  }
  return start
}
