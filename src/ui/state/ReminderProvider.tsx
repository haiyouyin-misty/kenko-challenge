/**
 * メールリマインド（2026-10-19 追加）。
 *
 * ── 健康の記録の保存とは、つながっていない ────────────────
 * 記録の保存（`AppDataProvider`）は **このファイルを呼ばない**。
 * ここは、保存が終わって画面の状態が変わったのを **あとから見て**、
 * 「今日は記録した」という目印だけをサーバーへ送る。
 *
 *   1. 記録を端末（IndexedDB）に保存する      … これまでどおり。ここは関わらない
 *   2. 画面の状態が「今日の記録あり」に変わる
 *   3. ここが目印を控え（outbox）に入れ、送ってみる … 送れなくても 1. は成功のまま
 *
 * サーバーが止まっていても・電波が無くても、記録はいつもどおりできる。
 * 送れなかった目印は控えに残り、つながったとき（online / 画面に戻ったとき /
 * 1 分ごと）に送り直す。
 *
 * ── 送るもの ────────────────────────────────────────
 * だれ（固定の id）・何日・記録したか（はい / いいえ）だけ。
 * リマインドを OFF にしている人のぶんは、何も送らない。
 * ──────────────────────────────────────────────────
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  checkReminderEmail,
  checkReminderSchedule,
  isStaleMarkerDate,
  nextRetryDelayMs,
  planMarkerUpserts,
  REMINDER_PERSON_IDS,
  REMINDER_TIME_ZONE,
  type ReminderPersonId,
} from '@/domain/reminder'
import { nowIso } from '@/data/ids'
import {
  deleteOutboxRows,
  deleteReminderDatabase,
  getDevice,
  listOutbox,
  listReminderSettings,
  putOutboxRows,
  saveDevice,
  saveReminderSetting,
  type LocalReminderSetting,
  type ReminderDevice,
} from '@/data/reminderDb'
import {
  ReminderApiError,
  type ReminderApi,
  type ReminderApiErrorKind,
  type ReminderCredentials,
} from '@/data/reminderApi'
import { useAppData } from './appData'
import {
  isReminderOn,
  ReminderContext,
  type ReminderActionResult,
  type ReminderContextValue,
  type ReminderForm,
} from './reminder'

const MESSAGES = {
  offline: 'インターネットにつながっていないようです。つながっているときに、もう一度お試しください。',
  server: 'いまはリマインドの設定を変えられませんでした。しばらくしてから、もう一度お試しください。',
  mailUnavailable: 'メールを送る準備が、まだできていないようです。設定をした方に確かめてください。',
  tooMany: '今日はこれ以上できません。また明日お試しください。',
  capacity: 'リマインドを使える端末の数がいっぱいです。設定をした方に確かめてください。',
  confirmSent:
    '確認メールを送りました。メールの中の「リマインドを受け取る」を押すと始まります。届かないときは、迷惑メールのフォルダも見てください。',
  saved: 'リマインドの設定を保存しました',
  disabled: 'リマインドを止めました。送り先のメールアドレスは、サーバーから消しました。',
  testSent: 'テストメールを送りました。届くまで数分かかることがあります。',
  testNotReady: 'メールの確認が済むと、テストメールを送れます。',
  forgetFailed:
    'メールのリマインドを止める連絡ができませんでした（インターネットにつながっていないようです）。つながっているときに、もう一度押してください。',
  loadError: 'リマインドの設定を読み込めませんでした。アプリを開き直してみてください。',
} as const

function messageFor(error: unknown): string {
  const kind: ReminderApiErrorKind = error instanceof ReminderApiError ? error.kind : 'server'
  switch (kind) {
    case 'offline':
      return MESSAGES.offline
    case 'too_many':
      return MESSAGES.tooMany
    case 'mail_unavailable':
      return MESSAGES.mailUnavailable
    case 'capacity':
      return MESSAGES.capacity
    case 'not_active':
      return MESSAGES.testNotReady
    default:
      return MESSAGES.server
  }
}

function randomHex(bytes: number): string {
  const buffer = new Uint8Array(bytes)
  crypto.getRandomValues(buffer)
  return Array.from(buffer, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * 「消して」と頼んだときに、サーバーがこの端末を知らなかった（401）。
 * サーバーには消すものが残っていないので、消せたのと同じに扱う。
 * （ここを失敗扱いにすると、サーバーの側で先に消えていたとき「すべて消す」が押せなくなる）
 */
function isAlreadyGone(error: unknown): boolean {
  return error instanceof ReminderApiError && error.kind === 'unauthorized'
}

function credentialsOf(device: ReminderDevice): ReminderCredentials {
  return { installationId: device.installationId, secret: device.secret }
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

const EMPTY_SETTINGS: Record<ReminderPersonId, LocalReminderSetting | null> = {
  mother: null,
  son: null,
}

interface Props {
  /** null ならメールリマインドを使わない（何も通信しない・端末の保存も開かない） */
  api: ReminderApi | null
  children: ReactNode
}

export function ReminderProvider({ api, children }: Props) {
  if (!api) return <>{children}</>
  return <ActiveReminderProvider api={api}>{children}</ActiveReminderProvider>
}

function ActiveReminderProvider({ api, children }: { api: ReminderApi; children: ReactNode }) {
  const { status, today, todayRecord, personRecordsByDate, personNames } = useAppData()

  const [settings, setSettings] = useState(EMPTY_SETTINGS)
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [pendingMarkers, setPendingMarkers] = useState(0)
  const [busy, setBusy] = useState<ReminderPersonId | null>(null)

  /* 今日の記録があるか。記録の中身は見ない（あるか・ないかだけ） */
  const motherRecorded = todayRecord !== null
  const sonRecorded = personRecordsByDate.has(today)

  // 送り直しのたびに最新の値を読むための控え（描画には使わない）
  const latest = useRef({ settings, today, motherRecorded, sonRecorded, personNames })
  latest.current = { settings, today, motherRecorded, sonRecorded, personNames }

  const flushing = useRef(false)
  const flushAgain = useRef(false)
  const pendingRef = useRef(0)

  const updateSetting = useCallback(async (setting: LocalReminderSetting) => {
    await saveReminderSetting(setting)
    setSettings((previous) => ({ ...previous, [setting.personId]: setting }))
  }, [])

  const refreshPendingCount = useCallback(async () => {
    try {
      const count = (await listOutbox()).filter((row) => !row.synced).length
      pendingRef.current = count
      setPendingMarkers(count)
    } catch {
      // 数を出せないだけで、送り直しの仕組みには影響しない
      pendingRef.current = 0
    }
  }, [])

  /* ---- 端末の中の設定を読む ---- */
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const rows = await listReminderSettings()
        if (cancelled) return
        const next = { ...EMPTY_SETTINGS }
        for (const row of rows) {
          if (REMINDER_PERSON_IDS.includes(row.personId)) next[row.personId] = row
        }
        setSettings(next)
        await refreshPendingCount()
      } catch {
        if (!cancelled) setLoadError(MESSAGES.loadError)
      } finally {
        if (!cancelled) setLoaded(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [refreshPendingCount])

  /** だれかのリマインドが ON か（OFF のあいだは、端末の保存にも触れない） */
  const anyReminderOn = useCallback(
    () => REMINDER_PERSON_IDS.some((personId) => isReminderOn(latest.current.settings[personId])),
    [],
  )

  /* ---- 目印を送る（送れなければ控えに残して、あとで送り直す） ---- */
  const flush = useCallback(async () => {
    // だれも使っておらず、送り残しも無いなら何もしない（「すべて消す」のあとに保存を作り直さない）
    if (!anyReminderOn() && pendingRef.current === 0) return
    if (flushing.current) {
      flushAgain.current = true
      return
    }
    flushing.current = true
    try {
      do {
        flushAgain.current = false
        const device = await getDevice()
        const rows = await listOutbox()
        const now = Date.now()
        const { today: currentToday, settings: currentSettings } = latest.current
        const remove: string[] = []

        for (const row of rows) {
          const stale = isStaleMarkerDate(row.localDate, currentToday)
          if (stale || (!row.synced && !isReminderOn(currentSettings[row.personId]))) {
            remove.push(row.key)
            continue
          }
          if (row.synced || row.nextAttemptAt > now || !device?.registered) continue
          if (isOffline()) break

          try {
            await api.putMarker(credentialsOf(device), row)
            await putOutboxRows([{ ...row, synced: true, attempts: 0, nextAttemptAt: 0 }])
          } catch (error) {
            const kind = error instanceof ReminderApiError ? error.kind : 'server'
            if (kind === 'invalid' || kind === 'unauthorized') {
              // 送り直しても受け取られないもの。控えから下ろす
              await putOutboxRows([{ ...row, synced: true }])
              continue
            }
            await putOutboxRows([
              {
                ...row,
                attempts: row.attempts + 1,
                nextAttemptAt: now + nextRetryDelayMs(row.attempts),
              },
            ])
            if (kind === 'offline') break
          }
        }
        await deleteOutboxRows(remove)
      } while (flushAgain.current)
    } catch {
      // 端末の保存が一時的に読めないときは、次のきっかけで送り直す
    } finally {
      flushing.current = false
      await refreshPendingCount()
    }
  }, [anyReminderOn, api, refreshPendingCount])

  /* ---- 今日の記録の有無が変わったら、目印を控えに入れて送る ---- */
  const syncMarkers = useCallback(async () => {
    // リマインドを使っている人がいなければ、何も作らない・送らない
    if (!anyReminderOn()) return
    try {
      const { today: currentToday, settings: currentSettings } = latest.current
      const upserts = planMarkerUpserts({
        today: currentToday,
        persons: REMINDER_PERSON_IDS.map((personId) => ({
          personId,
          enabled: isReminderOn(currentSettings[personId]),
          recordedToday:
            personId === 'mother' ? latest.current.motherRecorded : latest.current.sonRecorded,
        })),
        outbox: await listOutbox(),
      })
      await putOutboxRows(upserts)
    } catch {
      // 控えに入れられなかったときは、次に状態が変わったときにもう一度考える
    }
    await flush()
  }, [anyReminderOn, flush])

  useEffect(() => {
    if (!loaded || status !== 'ready') return
    void syncMarkers()
  }, [loaded, status, today, motherRecorded, sonRecorded, settings, syncMarkers])

  /* ---- つながったら・画面に戻ったら・1 分ごとに、送り直す ---- */
  useEffect(() => {
    const onOnline = () => void flush()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void flush()
    }
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    const timer = window.setInterval(() => {
      if (pendingRef.current > 0) void flush()
    }, 60_000)
    return () => {
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
      window.clearInterval(timer)
    }
  }, [flush])

  /* ---- この端末をサーバーに登録する（初めて ON にするとき） ---- */
  const ensureDevice = useCallback(async (): Promise<ReminderDevice> => {
    let device = await getDevice()
    if (!device) {
      device = {
        id: 'this-device',
        installationId: randomHex(16),
        secret: randomHex(32),
        registered: false,
        createdAt: nowIso(),
      }
      await saveDevice(device)
    }
    if (!device.registered) {
      try {
        await api.register(credentialsOf(device))
      } catch (error) {
        if (!(error instanceof ReminderApiError) || error.kind !== 'conflict') throw error
        // ごくまれに id が重なったときは、作り直してもう一度だけ
        device = { ...device, installationId: randomHex(16), secret: randomHex(32) }
        await saveDevice(device)
        await api.register(credentialsOf(device))
      }
      device = { ...device, registered: true }
      await saveDevice(device)
    }
    return device
  }, [api])

  const enable = useCallback(
    async (personId: ReminderPersonId, form: ReminderForm): Promise<ReminderActionResult> => {
      const email = checkReminderEmail(form.email)
      if (!email.ok) return email
      const schedule = checkReminderSchedule({ ...form, timeZone: REMINDER_TIME_ZONE })
      if (!schedule.ok) return schedule
      if (isOffline()) return { ok: false, message: MESSAGES.offline }

      setBusy(personId)
      try {
        const device = await ensureDevice()
        const displayName = latest.current.personNames[personId]
        const remoteStatus = await api.saveConfig(credentialsOf(device), personId, {
          displayName,
          email: email.value,
          ...schedule.value,
        })
        const previous = latest.current.settings[personId]
        await updateSetting({
          personId,
          enabled: remoteStatus === 'pending' || remoteStatus === 'active',
          email: email.value,
          displayName,
          ...schedule.value,
          remoteStatus,
          consentedAt: previous?.consentedAt ?? nowIso(),
          updatedAt: nowIso(),
        })
        return {
          ok: true,
          message: remoteStatus === 'active' ? MESSAGES.saved : MESSAGES.confirmSent,
        }
      } catch (error) {
        return { ok: false, message: messageFor(error) }
      } finally {
        setBusy(null)
      }
    },
    [api, ensureDevice, updateSetting],
  )

  const disable = useCallback(
    async (personId: ReminderPersonId): Promise<ReminderActionResult> => {
      const current = latest.current.settings[personId]
      if (!current) return { ok: true, message: MESSAGES.disabled }
      if (isOffline()) return { ok: false, message: MESSAGES.offline }

      setBusy(personId)
      try {
        const device = await getDevice()
        if (device?.registered) {
          try {
            await api.deleteConfig(credentialsOf(device), personId)
          } catch (error) {
            if (!isAlreadyGone(error)) throw error
          }
        }
        await updateSetting({
          ...current,
          enabled: false,
          remoteStatus: 'none',
          updatedAt: nowIso(),
        })
        const outbox = await listOutbox()
        await deleteOutboxRows(outbox.filter((row) => row.personId === personId).map((row) => row.key))
        await refreshPendingCount()
        return { ok: true, message: MESSAGES.disabled }
      } catch (error) {
        return { ok: false, message: messageFor(error) }
      } finally {
        setBusy(null)
      }
    },
    [api, refreshPendingCount, updateSetting],
  )

  const sendTest = useCallback(
    async (personId: ReminderPersonId): Promise<ReminderActionResult> => {
      if (isOffline()) return { ok: false, message: MESSAGES.offline }
      setBusy(personId)
      try {
        const device = await getDevice()
        if (!device?.registered) return { ok: false, message: MESSAGES.testNotReady }
        await api.sendTest(credentialsOf(device), personId)
        return { ok: true, message: MESSAGES.testSent }
      } catch (error) {
        return { ok: false, message: messageFor(error) }
      } finally {
        setBusy(null)
      }
    },
    [api],
  )

  /**
   * サーバーの状態を確かめ直す（設定の画面を開いたとき）。
   * 確認メールのボタンが押された・メールから止められた・期限が切れた、を画面に反映する。
   * 名前を変えていたら、メールの宛名も新しい名前にする（同じアドレスなので確認し直しは無い）。
   */
  const refreshStatuses = useCallback(async () => {
    if (isOffline()) return
    const device = await getDevice().catch(() => null)
    if (!device?.registered) return
    for (const personId of REMINDER_PERSON_IDS) {
      const current = latest.current.settings[personId]
      if (!current || (!current.enabled && current.remoteStatus === 'none')) continue
      try {
        const remoteStatus = await api.getStatus(credentialsOf(device), personId)
        const enabled = remoteStatus === 'pending' || remoteStatus === 'active'
        const displayName = latest.current.personNames[personId]
        if (remoteStatus === 'active' && current.displayName !== displayName) {
          await api.saveConfig(credentialsOf(device), personId, {
            displayName,
            email: current.email,
            startMinutes: current.startMinutes,
            endMinutes: current.endMinutes,
            intervalMinutes: current.intervalMinutes,
            timeZone: current.timeZone,
          })
        }
        if (
          remoteStatus !== current.remoteStatus ||
          enabled !== current.enabled ||
          displayName !== current.displayName
        ) {
          await updateSetting({ ...current, remoteStatus, enabled, displayName, updatedAt: nowIso() })
        }
      } catch {
        // 確かめられなかったときは、前に分かっていた状態のまま出す（次に開いたときにまた確かめる）
      }
    }
  }, [api, updateSetting])

  const forgetEverything = useCallback(
    async (force = false): Promise<ReminderActionResult> => {
      const current = latest.current.settings
      const hasRemote = REMINDER_PERSON_IDS.some((personId) => {
        const setting = current[personId]
        return Boolean(setting && (setting.enabled || setting.remoteStatus === 'stopped'))
      })
      const device = await getDevice().catch(() => null)
      if (device?.registered) {
        try {
          await api.deleteInstallation(credentialsOf(device))
        } catch (error) {
          if (hasRemote && !force && !isAlreadyGone(error)) {
            return { ok: false, message: MESSAGES.forgetFailed }
          }
        }
      }
      await deleteReminderDatabase()
      setSettings(EMPTY_SETTINGS)
      pendingRef.current = 0
      setPendingMarkers(0)
      return { ok: true, message: '' }
    },
    [api],
  )

  const hasRemoteData = REMINDER_PERSON_IDS.some((personId) => {
    const setting = settings[personId]
    return Boolean(setting && (setting.enabled || setting.remoteStatus === 'stopped'))
  })

  const value = useMemo<ReminderContextValue>(
    () => ({
      available: true,
      loaded,
      loadError,
      settings,
      pendingMarkers,
      busy,
      hasRemoteData,
      refreshStatuses,
      enable,
      disable,
      sendTest,
      forgetEverything,
    }),
    [
      busy,
      disable,
      enable,
      forgetEverything,
      hasRemoteData,
      loadError,
      loaded,
      pendingMarkers,
      refreshStatuses,
      sendTest,
      settings,
    ],
  )

  return <ReminderContext.Provider value={value}>{children}</ReminderContext.Provider>
}
