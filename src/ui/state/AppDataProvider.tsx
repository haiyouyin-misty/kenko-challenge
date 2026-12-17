import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { differenceInDays, startOfWeek, todayJst } from '@/domain/date'
import type { BusinessDate } from '@/domain/date'
import type {
  ActivitySetting,
  AppSettings,
  DayRecord,
  DayRecordInput,
  GoalEvent,
  PointTransaction,
  Reward,
  UserBadge,
  UserProfile,
} from '@/domain/types'
import {
  listVisibleActivities,
  sanitizeMinutes,
  validateActivityName,
  validateTargetMinutes,
} from '@/domain/activities'
import { getSaveConfirmation } from '@/domain/messages'
import { splitEarnedPoints } from '@/domain/points'
import {
  buildWorkMinutesByDate,
  validateWorkMinutes,
  type WorkLog,
} from '@/domain/workTime'
import type { ClimbChallenge } from '@/domain/climb'
import { normalizeAvatarId, type AvatarId, type ClimbAvatarSetting } from '@/domain/avatar'
import {
  checkPersonName,
  normalizePersonName,
  PERSON_IDS,
  SECOND_PERSON_ID,
  type PersonDayRecord,
  type PersonDayValues,
  type PersonId,
  type PersonName,
} from '@/domain/person'
import { getTotalActiveMinutes } from '@/domain/achievement'
import { buildLifetimeTotals, buildSaveHighlight } from '@/domain/gamification'
import type { PointReason } from '@/domain/types'
import { localRepository } from '@/data/localRepository'
import {
  ProfileGoneError,
  type HealthRepository,
  type InitialSetup,
  type SaveDayRecordOptions,
} from '@/data/repository'
import { AppDataContext, type AppData, type AppStatus, type SaveFeedback } from './appData'
import { failureMessage } from './failureMessage'

/** 「運動の目標に届いた」ことを表すポイント理由 */
const ACHIEVEMENT_REASONS = new Set<PointReason>([
  'walking',
  'trampoline',
  'dumbbell',
  'activity',
])

interface Props {
  children: ReactNode
  /** テストから差し替えられるようにしておく */
  repository?: HealthRepository
}

interface LoadedState {
  profile: UserProfile | null
  settings: AppSettings | null
  records: DayRecord[]
  transactions: PointTransaction[]
  rewards: Reward[]
  goals: GoalEvent[]
  badges: UserBadge[]
  activities: ActivitySetting[]
  /** その日の作業時間（健康の記録とは別に持つ） */
  workLogs: WorkLog[]
  /** 登山チャレンジ（いつ始めたか。未開始なら null） */
  climbChallenge: ClimbChallenge | null
  /** いっしょに登るアバター（選んでいなければ null） */
  climbAvatar: ClimbAvatarSetting | null
  /** カレンダーに出す 2 人の名前（保存していない人は既定の名前） */
  personNames: PersonName[]
  /** 2 人目の日々の記録（1 人目は上の `records`） */
  personRecords: PersonDayRecord[]
}

const EMPTY_STATE: LoadedState = {
  profile: null,
  settings: null,
  records: [],
  transactions: [],
  rewards: [],
  goals: [],
  badges: [],
  activities: [],
  workLogs: [],
  climbChallenge: null,
  climbAvatar: null,
  personNames: [],
  personRecords: [],
}

export function AppDataProvider({ children, repository = localRepository }: Props) {
  const [status, setStatus] = useState<AppStatus>('loading')
  const [state, setState] = useState<LoadedState>(EMPTY_STATE)
  const [feedback, setFeedback] = useState<SaveFeedback | null>(null)
  const [saving, setSaving] = useState(false)
  const [today, setToday] = useState<BusinessDate>(() => todayJst())

  const feedbackCounter = useRef(0)

  const loadFor = useCallback(
    async (profile: UserProfile): Promise<LoadedState> => {
      const [
        records,
        transactions,
        goals,
        badges,
        settings,
        rewards,
        activities,
        workLogs,
        climbChallenge,
        climbAvatar,
        personNames,
        personRecords,
      ] = await Promise.all([
        repository.listDayRecords(profile.id),
        repository.listPointTransactions(profile.id),
        repository.listGoalEvents(profile.id),
        repository.listUserBadges(profile.id),
        repository.getAppSettings(profile.id),
        repository.listRewards(profile.id),
        repository.listActivities(profile.id),
        repository.listWorkLogs(profile.id),
        repository.getClimbChallenge(profile.id),
        repository.getClimbAvatar(profile.id),
        /* 2 人分のカレンダー（2026-09-20 追加）。
           名前は 2 人ぶん、記録は **2 人目のぶんだけ**
           （1 人目の記録は上の `listDayRecords`。二重に持たない）。 */
        repository.listPersonNames(),
        repository.listPersonRecords(SECOND_PERSON_ID),
      ])

      return {
        profile,
        settings,
        records,
        transactions,
        rewards,
        goals,
        badges,
        activities,
        workLogs,
        climbChallenge,
        climbAvatar,
        personNames,
        personRecords,
      }
    },
    [repository],
  )

  const reload = useCallback(async () => {
    try {
      const profile = await repository.getAnyProfile()
      if (!profile) {
        setState(EMPTY_STATE)
        setStatus('onboarding')
        return
      }
      // 週明けなど、日付が変わったことで確定するポイントを反映する
      await repository.refreshPoints(profile.id)
      setState(await loadFor(profile))
      setStatus('ready')
    } catch {
      // 技術的なエラー文字列は画面に出さない
      setStatus('error')
    }
  }, [loadFor, repository])

  useEffect(() => {
    void reload()
  }, [reload])

  // アプリを開いたまま日付が変わっても「今日」がずれないようにする
  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = todayJst()
      setToday((previous) => (previous === current ? previous : current))
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const todayRecord = useMemo(
    () => state.records.find((record) => record.date === today) ?? null,
    [state.records, today],
  )

  const totalPoints = useMemo(
    () => state.transactions.reduce((sum, row) => sum + row.points, 0),
    [state.transactions],
  )

  /* 保存関数が毎回作り直されないようにするための控え。
     ── なぜ必要か ────────────────────────────────
     `state.records` を直接見ると、記録を保存するたびに保存関数の中身が変わる。
     すると運動カードに渡す関数も変わり、`memo` が効かなくなって、
     1 つ押すたびに **全部の運動カードが描き直される**。
     Android のような描画が苦しい端末では、これが体感の遅さになる。
     値の読み取りだけに使い、描画には使わない。
     ────────────────────────────────────────────── */
  const latest = useRef(state)
  latest.current = state

  /* 保存は **順番待ちにする**（同時に走らせない・捨てない）。
     ── なぜこの形か ──────────────────────────────
     以前は保存中の操作を `if (savingRef.current) return` で弾いていた。
     同じボタンの二重押しは防げるが、**違うボタンを続けて押したときも
     捨てて**いた。母がウォーキングを押してすぐトランポリンを押すと、
     2 つ目が黙って消える。エラーも出ないぶん、たちが悪い。

     いまは前の保存が終わってから次を走らせる。捨てない。
     同時に走らないので、再計算（reconcile）が競合することもない。

     ⚠️ ポイントが二重に入らないのは、この順番待ちのおかげ **ではない**。
     ポイントは常に記録の状態から作り直す（reconcile）ので、
     同じ操作が 2 回流れても結果は同じになる（CLAUDE.md §4）。
     ここを変えるときも、二重取得の防止は reconcile 側で担保すること。
     ────────────────────────────────────────────── */
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())

  const runSave = useCallback(
    async (
      date: BusinessDate,
      patch: Partial<DayRecordInput>,
      options: SaveDayRecordOptions = {},
    ): Promise<boolean> => {
      const profile = latest.current.profile
      if (!profile) return false

      setSaving(true)
      let saved = false
      try {
        /* **変えた欄だけ** を渡す（2026-12-16）。この画面が覚えている 1 日ぶんを土台にしない。
           別のタブで保存されたあとには古くなっていて、そのまま書くと、
           別のタブで入れた運動やメモが消えるため。
           土台には、保存のときにデータ層が読む最新の記録が使われる。 */
        const result = await repository.saveDayRecord(
          profile.id,
          { ...patch, date },
          options,
        )
        saved = true

        const loaded = await loadFor(profile)
        setState(loaded)

        feedbackCounter.current += 1
        /* おかえりボーナスは、運動のポイントと合わせずに別に知らせる（2026-12-01）。
           合わせると「+15pt」になり、戻ってきたことに点が付いたと伝わりにくいため。 */
        const { regular: earnedPoints, returnBonus: returnBonusPoints } = splitEarnedPoints(
          result.earnedTransactions,
        )

        /* 今日できたことの手ごたえを 1 つだけ添える。
           すべて保存後の記録から計算するだけで、保存はしない。 */
        const weekStart = startOfWeek(date)
        const weekRecords = loaded.records.filter(
          (record) => record.date >= weekStart && record.date <= date,
        )
        const highlight = buildSaveHighlight({
          // 今回の保存であらたに付いた「運動の達成」の数
          newlyAchieved: result.earnedTransactions.filter((row) =>
            ACHIEVEMENT_REASONS.has(row.reason),
          ).length,
          achievedThisWeek: buildLifetimeTotals(weekRecords, loaded.activities)
            .achievedDays,
          elapsedThisWeek: differenceInDays(weekStart, date) + 1,
          todayMinutes: getTotalActiveMinutes(result.record, loaded.activities),
          // 過去の日を書き直したときに「今日」と言わないようにする
          isToday: date === todayJst(),
        })

        setFeedback({
          id: feedbackCounter.current,
          message: getSaveConfirmation(feedbackCounter.current),
          earnedPoints,
          returnBonusPoints,
          newBadges: result.newBadges,
          highlight,
        })
      } catch (error) {
        if (saved) {
          /* 保存はできていて、画面の読み直しだけが失敗した。
             「保存できませんでした」と言うと、入れ直してしまうため、
             ほかの保存のあと（`reload`）と同じ「読み込めませんでした」の画面で伝える。 */
          setStatus('error')
        } else {
          feedbackCounter.current += 1
          setFeedback({
            id: feedbackCounter.current,
            message: failureMessage(error),
            earnedPoints: 0,
            newBadges: [],
            needsReopen: error instanceof ProfileGoneError,
          })
        }
      } finally {
        setSaving(false)
      }
      return saved
    },
    [loadFor, repository],
  )

  /**
   * 記録を保存する。前の保存が終わってから走る（順番待ち）。
   *
   * 途中で 1 つ失敗しても、後ろに並んでいる保存は止めない。
   * 失敗した分は `feedback` で本人に伝わる。
   * 戻り値は、保存できたかどうか（失敗したときに、書いた内容を画面に残すために使う）。
   */
  const saveRecord = useCallback(
    (date: BusinessDate, patch: Partial<DayRecordInput>, options?: SaveDayRecordOptions) => {
      const next = saveQueue.current.then(() => runSave(date, patch, options))
      saveQueue.current = next.catch(() => undefined)
      return next
    },
    [runSave],
  )

  const saveToday = useCallback(
    (patch: Partial<DayRecordInput>) => saveRecord(today, patch),
    [saveRecord, today],
  )

  /**
   * ある運動の分数を保存する。
   *
   * 分数マップだけを更新し、旧フィールドはデータ層で書き写される。
   * 画面側が「どのフィールド名か」を知らなくて済むようにするための入口。
   *
   * 運動ボタンが作っただけの日を取り消して中身が空に戻ったときは、
   * 空の記録を残さずに消す（`removeIfEmpty`・2026-12-14）。
   * ほかの運動・甘いもの・体調・メモ・体重・おやすみが 1 つでも残っている日、
   * 本人が保存した日、作られた経緯が分からない日は、これまでどおり残す。
   */
  const saveActivityMinutes = useCallback(
    async (date: BusinessDate, activityId: string, minutes: number) => {
      // ほかの運動の分数は渡さない（渡さなければ、保存庫にある最新の分数が残る）
      await saveRecord(
        date,
        { activityMinutes: { [activityId]: sanitizeMinutes(minutes) } },
        { removeIfEmpty: true },
      )
    },
    [saveRecord],
  )

  /* ---- 運動の設定 ----
     戻り値は「画面にそのまま出せる断り文」。問題なければ null。 */

  const addActivity = useCallback(
    async (name: string, targetMinutes: number): Promise<string | null> => {
      const profile = latest.current.profile
      if (!profile) return '設定を変えられませんでした。もう一度お試しください。'

      const nameError = validateActivityName(name, latest.current.activities)
      if (nameError) return nameError
      const targetError = validateTargetMinutes(targetMinutes)
      if (targetError) return targetError

      try {
        await repository.addActivity(profile.id, { name: name.trim(), targetMinutes })
        await reload()
        return null
      } catch (error) {
        if (error instanceof Error && error.message === 'ACTIVITY_LIMIT') {
          return '運動はこれ以上ふやせません。使っていないものを消してからお試しください。'
        }
        if (error instanceof ProfileGoneError) return failureMessage(error)
        return '保存できませんでした。もう一度お試しください。'
      }
    },
    [reload, repository],
  )

  const updateActivity = useCallback(
    async (
      activityId: string,
      patch: { name?: string; targetMinutes?: number },
    ): Promise<string | null> => {
      const profile = latest.current.profile
      if (!profile) return '設定を変えられませんでした。もう一度お試しください。'

      if (patch.name !== undefined) {
        const nameError = validateActivityName(
          patch.name,
          latest.current.activities,
          activityId,
        )
        if (nameError) return nameError
      }
      if (patch.targetMinutes !== undefined) {
        const targetError = validateTargetMinutes(patch.targetMinutes)
        if (targetError) return targetError
      }

      try {
        await repository.updateActivity(activityId, patch, profile.id)
        await reload()
        return null
      } catch (error) {
        if (error instanceof ProfileGoneError) return failureMessage(error)
        return '保存できませんでした。もう一度お試しください。'
      }
    },
    [reload, repository],
  )

  /**
   * その日の作業時間を保存する。
   *
   * ⚠️ **健康の記録には触れない。**
   * `saveRecord` を通さず、作業時間だけの保存を呼ぶ。
   * そのため、ここを使ってもポイント・バッジ・ごほうびは動かない。
   *
   * 0 分を渡すと「記録なし」として消える。
   * 読み直しは作業時間の一覧だけにして、
   * 記録やポイントの状態を作り直さないようにしてある。
   */
  const saveWorkMinutes = useCallback(
    async (date: BusinessDate, minutes: number): Promise<string | null> => {
      const profile = latest.current.profile
      if (!profile) return null

      const error = validateWorkMinutes(minutes)
      if (error) return error

      try {
        await repository.saveWorkMinutes(profile.id, date, minutes)
        const workLogs = await repository.listWorkLogs(profile.id)
        setState((previous) => ({ ...previous, workLogs }))
        return null
      } catch (error) {
        // 技術的なエラー文字列は画面に出さない
        if (error instanceof ProfileGoneError) return failureMessage(error)
        return '保存できませんでした。もう一度お試しください。'
      }
    },
    [repository],
  )

  /**
   * 登山チャレンジを始める。
   *
   * ⚠️ **既存のポイントには触れない。**
   * 保存するのは「いつ始めたか」だけ。
   * 登った高さは、そのつどポイント履歴から計算する。
   *
   * すでに始めていれば、そのまま返る（始めた日を書き換えない）。
   */
  const startClimbChallenge = useCallback(async () => {
    const profile = latest.current.profile
    if (!profile) return

    setSaving(true)
    try {
      const challenge = await repository.startClimbChallenge(profile.id, todayJst())
      setState((previous) => ({ ...previous, climbChallenge: challenge }))
    } catch (error) {
      /* ⚠️ ここは以前、黙って握りつぶしていた。
         そうすると **押しても何も起きない画面** になる。
         始められなかったのか、押せていないのかが分からない。

         技術的なエラー文字列は出さず、
         やり直せることだけ伝える（§10）。 */
      feedbackCounter.current += 1
      setFeedback({
        id: feedbackCounter.current,
        message: failureMessage(error),
        earnedPoints: 0,
        newBadges: [],
        needsReopen: error instanceof ProfileGoneError,
      })
    } finally {
      setSaving(false)
    }
  }, [repository])

  /**
   * いっしょに登るアバターを選ぶ。
   *
   * ⚠️ **アバターの入れ物しか書かない。**
   * 登山の開始日・ポイント・記録・バッジ・ごほうびには触れない。
   * 失敗したら、技術的な文字列は出さずに、やり直せることだけ伝える（§10）。
   */
  const saveClimbAvatar = useCallback(
    async (avatarId: AvatarId): Promise<string | null> => {
      const profile = latest.current.profile
      if (!profile) return '保存できませんでした。もう一度お試しください。'
      try {
        const saved = await repository.saveClimbAvatar(profile.id, avatarId)
        setState((previous) => ({ ...previous, climbAvatar: saved }))
        return null
      } catch (error) {
        if (error instanceof ProfileGoneError) return failureMessage(error)
        return '保存できませんでした。もう一度お試しください。'
      }
    },
    [repository],
  )

  /* ==========================================================================
     2 人分のカレンダー（2026-09-20 追加）

     ⚠️ ここは **名前と 2 人目の記録しか書かない**。
     1 人目の記録・ポイント・バッジ・ごほうび・登山は読みもしない。
     ========================================================================== */

  /**
   * カレンダーに出す名前を変える。
   * **記録の持ち主（`personId`）は変わらない。** 記録は 1 件も動かない。
   */
  const savePersonName = useCallback(
    async (personId: PersonId, displayName: string) => {
      const checked = checkPersonName(displayName)
      // 入れ忘れ・長すぎは、そのまま伝える（責める言い方はしない）
      if (!checked.ok) return checked.message
      try {
        await repository.savePersonName(personId, checked.value)
        const personNames = await repository.listPersonNames()
        setState((previous) => ({ ...previous, personNames }))
        return null
      } catch {
        // 技術的なエラー文字列は画面に出さない
        return '保存できませんでした。もう一度お試しください。'
      }
    },
    [repository],
  )

  /**
   * 保存したあとに、2 人目の記録を読み直す。
   * 保存はもうできているので、失敗しても「保存できませんでした」とは言わず、
   * 読み込みの失敗として伝える（`runSave` と同じ）。
   */
  const refreshPersonRecords = useCallback(async () => {
    try {
      const personRecords = await repository.listPersonRecords(SECOND_PERSON_ID)
      setState((previous) => ({ ...previous, personRecords }))
    } catch {
      setStatus('error')
    }
  }, [repository])

  /**
   * 2 人目の、その日の記録を書き換える（渡した欄だけが変わる）。
   *
   * ⚠️ 知らない持ち主のときは repository が断る。
   * ここで 1 人目へ倒して保存すると、記録が混ざる事故になる。
   */
  const savePersonRecord = useCallback(
    async (
      personId: PersonId,
      date: BusinessDate,
      patch: Partial<PersonDayValues>,
    ) => {
      try {
        await repository.savePersonRecord(personId, date, patch)
      } catch {
        return '保存できませんでした。もう一度お試しください。'
      }
      await refreshPersonRecords()
      return null
    },
    [refreshPersonRecords, repository],
  )

  const deletePersonRecord = useCallback(
    async (personId: PersonId, date: BusinessDate) => {
      try {
        await repository.deletePersonRecord(personId, date)
      } catch {
        return '保存できませんでした。もう一度お試しください。'
      }
      await refreshPersonRecords()
      return null
    },
    [refreshPersonRecords, repository],
  )

  const archiveActivity = useCallback(
    async (activityId: string) => {
      const profile = latest.current.profile
      if (!profile) return
      await repository.archiveActivity(activityId, profile.id)
      await reload()
    },
    [reload, repository],
  )

  const restoreActivity = useCallback(
    async (activityId: string) => {
      const profile = latest.current.profile
      if (!profile) return
      await repository.restoreActivity(activityId, profile.id)
      await reload()
    },
    [reload, repository],
  )

  const completeOnboarding = useCallback(
    async (setup: InitialSetup) => {
      const profile = await repository.setupNewUser(setup)
      setState(await loadFor(profile))
      setStatus('ready')
    },
    [loadFor, repository],
  )

  const dismissFeedback = useCallback(() => setFeedback(null), [])

  const visibleActivities = useMemo(
    () => listVisibleActivities(state.activities),
    [state.activities],
  )

  /* カレンダーは 35〜42 マスを描くたびに作業時間を引く。
     毎回 find で探すと マス数 × 件数 になるので、日付から引ける形を 1 度だけ作る。 */
  const workMinutesByDate = useMemo(
    () => buildWorkMinutesByDate(state.workLogs),
    [state.workLogs],
  )

  /* 2 人の名前を `personId` から引ける形にする。
     保存していない人は既定の名前（母 / 息子）。**行は作らない。** */
  const personNamesById = useMemo(() => {
    const saved = new Map(state.personNames.map((row) => [row.personId, row.displayName]))
    return PERSON_IDS.reduce<Record<PersonId, string>>(
      (names, personId) => {
        names[personId] = normalizePersonName(saved.get(personId), personId)
        return names
      },
      { mother: '', son: '' },
    )
  }, [state.personNames])

  /* カレンダーは 35〜42 マスを描くたびに 2 人目の記録を引く。
     毎回 find で探すと マス数 × 件数 になるので、日付から引ける形を 1 度だけ作る。 */
  const personRecordsByDate = useMemo(() => {
    const map = new Map<BusinessDate, PersonDayRecord>()
    for (const record of state.personRecords) map.set(record.date, record)
    return map
  }, [state.personRecords])

  const value = useMemo<AppData>(
    () => ({
      status,
      profile: state.profile,
      settings: state.settings,
      today,
      todayRecord,
      records: state.records,
      transactions: state.transactions,
      totalPoints,
      rewards: state.rewards,
      goals: state.goals,
      badges: state.badges,
      activities: state.activities,
      visibleActivities,
      workLogs: state.workLogs,
      workMinutesByDate,
      climbChallenge: state.climbChallenge,
      climbAvatarId: normalizeAvatarId(state.climbAvatar?.avatarId),
      personNames: personNamesById,
      personRecords: state.personRecords,
      personRecordsByDate,
      savePersonName,
      savePersonRecord,
      deletePersonRecord,
      feedback,
      dismissFeedback,
      saving,
      saveToday,
      saveRecord,
      saveActivityMinutes,
      addActivity,
      updateActivity,
      archiveActivity,
      restoreActivity,
      saveWorkMinutes,
      startClimbChallenge,
      saveClimbAvatar,
      completeOnboarding,
      reload,
    }),
    [
      addActivity,
      archiveActivity,
      completeOnboarding,
      dismissFeedback,
      feedback,
      reload,
      restoreActivity,
      saveActivityMinutes,
      saveRecord,
      saveToday,
      saveClimbAvatar,
      saveWorkMinutes,
      saving,
      startClimbChallenge,
      state,
      status,
      today,
      todayRecord,
      totalPoints,
      updateActivity,
      visibleActivities,
      workMinutesByDate,
      personNamesById,
      personRecordsByDate,
      savePersonName,
      savePersonRecord,
      deletePersonRecord,
    ],
  )

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>
}
