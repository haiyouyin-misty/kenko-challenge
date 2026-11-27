/**
 * 審査用デモの架空データを入れる・戻す（2026-11-27）。
 *
 * ⚠️ 本番用のビルドには入らない（入口が別。`src/demo/main.demo.tsx`）。
 *
 * ── 決めごと ────────────────────────────────────
 * 1. **初めて開いたときだけ** 架空のデータを入れる。
 *    「初めて」は、このブラウザにデモの保存庫がまだ無いこと（`indexedDB.databases()`）。
 *    開き直しても入れ直さないので、審査の方が入れた記録・直した記録・
 *    「すべての記録を消す」で空にした状態は、そのまま残る。
 * 2. 保存庫があるか分からない古いブラウザでは、**記録の持ち主が 1 人もいないとき** だけ入れる。
 * 3. 架空のデータへ戻すのは、画面の上の「架空のデータに戻す」を押して確かめたときだけ。
 * 4. 入れる道は、アプリの初回設定・控えの読み込みと **同じ関数**（`setupNewUser` / `importAll`）。
 *    ポイントとバッジは入れず、アプリ自身が記録から計算する（ふだんと同じ）。
 * 5. デモの保存庫は名前が違う（`src/data/db.ts`）。万一このビルドを本番の場所に置いても、
 *    母の保存庫は開かない。
 * ──────────────────────────────────────────────
 */

import { localRepository } from '@/data/localRepository'
import { DB_NAME } from '@/data/db'
import { nowIso } from '@/data/ids'
import { validateBackup, type HealthRepository } from '@/data/repository'
import { MOUNTAINS } from '@/domain/climb'
import { todayJst, type BusinessDate } from '@/domain/date'
import {
  buildDemoBackup,
  buildDemoSetup,
  chooseDemoClimbStart,
  DEMO_AVATAR_ID,
} from './demoData'

/** 開いたときに何をしたか（画面の帯で使う） */
export type DemoPreparation = 'seeded' | 'kept' | 'failed'

type DemoRepository = Pick<
  HealthRepository,
  | 'getAnyProfile'
  | 'setupNewUser'
  | 'listActivities'
  | 'importAll'
  | 'refreshPoints'
  | 'listPointTransactions'
  | 'startClimbChallenge'
  | 'saveClimbAvatar'
  | 'clearAll'
>

/**
 * このブラウザに、デモの保存庫がもうあるか。
 * 分からないとき（`databases()` を持たない古いブラウザなど）は null。
 */
export async function demoDatabaseExists(
  factory: IDBFactory | undefined = globalThis.indexedDB,
  name: string = DB_NAME,
): Promise<boolean | null> {
  if (!factory || typeof factory.databases !== 'function') return null
  try {
    const list = await factory.databases()
    return list.some((info) => info.name === name)
  } catch {
    return null
  }
}

/** 架空のデータを 1 そろい入れる（空の保存庫に対して使う） */
export async function seedDemoData(
  repository: DemoRepository,
  today: BusinessDate,
): Promise<void> {
  const profile = await repository.setupNewUser(buildDemoSetup(today))
  const activities = await repository.listActivities(profile.id)

  // 控えの読み込みと同じ検査を通してから入れる
  const checked = validateBackup(
    buildDemoBackup({ profile, activities, today, timestamp: nowIso() }),
  )
  if (!checked.ok) throw new Error('demo: invalid data')
  await repository.importAll(checked.data)

  // ポイントとバッジは、アプリ自身が記録から計算する
  await repository.refreshPoints(profile.id)

  const transactions = await repository.listPointTransactions(profile.id)
  await repository.startClimbChallenge(
    profile.id,
    chooseDemoClimbStart(transactions, today, MOUNTAINS[0].elevation),
  )
  await repository.saveClimbAvatar(profile.id, DEMO_AVATAR_ID)
}

async function prepare(repository: DemoRepository, today: BusinessDate): Promise<DemoPreparation> {
  const exists = await demoDatabaseExists()
  if (exists === true) return 'kept'
  if (exists === null && (await repository.getAnyProfile())) return 'kept'

  try {
    await seedDemoData(repository, today)
    return 'seeded'
  } catch {
    // 途中まで入ったものは片づけて、空の状態から始められるようにする（結果は帯で伝える）
    await repository.clearAll().catch(() => undefined)
    return 'failed'
  }
}

/**
 * 初めて開いたときだけ、架空のデータを入れる。
 * 例外は外へ出さない（デモの準備ができなくても、アプリの画面は開く）。
 */
export async function prepareDemoOnFirstVisit(
  repository: DemoRepository = localRepository,
  today: BusinessDate = todayJst(),
): Promise<DemoPreparation> {
  try {
    // 同じブラウザで 2 つのタブを同時に開いても、二重に入れない
    if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks) {
      return await navigator.locks.request('kenko-demo-seed', () => prepare(repository, today))
    }
    return await prepare(repository, today)
  } catch {
    return 'failed'
  }
}

/** 「架空のデータに戻す」: いまの記録をすべて消して、最初の架空のデータを入れ直す */
export async function resetDemoData(
  repository: DemoRepository = localRepository,
  today: BusinessDate = todayJst(),
): Promise<void> {
  await repository.clearAll()
  await seedDemoData(repository, today)
}
