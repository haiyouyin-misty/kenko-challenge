/**
 * いっしょに登るアバターを選ぶ画面（`/climb/avatar`）。
 *
 * ── この画面で大事にしていること ────────────────
 * - 選ぶのは見た目だけ。**登った高さ・ポイントは変わらない**ことを先に伝える
 * - いつでも変えられる。「一度選んだら戻せない」と思わせない
 * - 絵だけに頼らない。型の名前と説明を文字でも出す
 * - マウスでも、キーボード（Tab で移動、Enter / Space で選ぶ）でも選べる。
 *   選んでいるものは、読み上げでは `aria-pressed`、画面では「えらんでいます」の文字で伝える
 *
 * ── 男性・女性で分ける（2026-09-14）──────────────
 * 8 人を 1 つの並びにすると、同じ名前（「ナチュラル」など）が 2 つずつ出て迷う。
 * 「男性」「女性」の見出しで 4 人ずつに分け、同じ型は同じ列に並べる
 * （男性のナチュラルの真下に女性のナチュラル）。
 *
 * ── 読み上げの名前 ──────────────────────────────
 * ボタンの中の文字を全部つなげると
 * 「ナチュラル えらんでいます 日よけの帽子で…」が **名前** になり、
 * 選んでいることを `aria-pressed` と二重に読む。
 * 名前は「ナチュラル（女性）」（`aria-labelledby`）、説明は説明として（`aria-describedby`）読ませ、
 * 「えらんでいます」は読み上げから外す。
 * 見出しを読まずにボタンへ飛んでも、男性・女性のどちらか分かるようにしてある。
 *
 * 押した瞬間に保存する（「決定」ボタンを別に置かない）。
 * 選び直しが気軽にできるほうが、分身として気に入るものに出会いやすい。
 */

import { useId, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronLeft } from 'lucide-react'
import {
  AVATAR_GENDER_LABELS,
  findAvatar,
  formatAvatarLabel,
  listAvatarsByGender,
  type AvatarGender,
  type AvatarId,
} from '@/domain/avatar'
import { buildClimbLevels, buildClimbProgress } from '@/domain/climb'
import { Card, Screen, SectionTitle } from '../components/primitives'
import { AvatarPortrait } from '../components/ClimberAvatar'
import { MountainView } from '../components/MountainView'
import { useAppData } from '../state/appData'

const GENDER_ORDER: readonly AvatarGender[] = ['male', 'female']

export function AvatarSelectScreen() {
  const { today, transactions, climbChallenge, climbAvatarId, saveClimbAvatar } = useAppData()
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const idBase = useId()

  /* いま登っている山（登りきっていれば最後の山）。見本の絵に使う。
     ⚠️ ここでも計算するだけで、何も保存しない。 */
  const current = useMemo(() => {
    if (!climbChallenge) return null
    const progress = buildClimbProgress(transactions, climbChallenge.startedDate, today)
    const levels = buildClimbLevels(progress)
    return levels.find((level) => level.state === 'current') ?? levels[levels.length - 1] ?? null
  }, [climbChallenge, today, transactions])

  const choose = async (avatarId: AvatarId) => {
    if (busy) return
    const label = formatAvatarLabel(findAvatar(avatarId))
    if (avatarId === climbAvatarId) {
      setNotice(`「${label}」をえらんでいます`)
      return
    }
    setBusy(true)
    const error = await saveClimbAvatar(avatarId)
    setBusy(false)
    setNotice(error ?? `「${label}」にしました`)
  }

  return (
    <Screen wide>
      <Link
        to="/climb"
        className="mb-3 inline-flex min-h-11 items-center gap-1 text-base font-bold text-brand-700"
      >
        <ChevronLeft size={20} aria-hidden="true" />
        登山にもどる
      </Link>

      <h1 className="mb-1 text-2xl font-bold text-ink-900 md:text-3xl">いっしょに登るアバター</h1>
      <p className="mb-2 text-base text-ink-700">
        山道を登る、あなたの分身です。いつでも変えられます。
        <br />
        変えても、登った高さやポイントは変わりません。
      </p>

      {/* 選んだ結果を、読み上げソフトにも伝える。
          8 人並ぶと下のほうを押したときに見えなくなるので、見出しのすぐ下に置く */}
      <p role="status" aria-live="polite" className="mb-2 min-h-7 text-base font-bold text-brand-700">
        {notice}
      </p>

      {GENDER_ORDER.map((gender) => {
        const headingId = `${idBase}-${gender}`
        return (
          <section key={gender} aria-labelledby={headingId} className="mb-5">
            <h2 id={headingId} className="mb-2 text-xl font-bold text-ink-900">
              {AVATAR_GENDER_LABELS[gender]}
            </h2>
            {/* スマートフォンでも 2 列にする（1 列だと 8 人で画面がとても長くなる） */}
            <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
              {listAvatarsByGender(gender).map((avatar) => {
                const selected = avatar.id === climbAvatarId
                const nameId = `${idBase}-${avatar.id}-name`
                const descriptionId = `${idBase}-${avatar.id}-description`
                return (
                  <button
                    key={avatar.id}
                    type="button"
                    aria-pressed={selected}
                    aria-labelledby={nameId}
                    aria-describedby={descriptionId}
                    onClick={() => void choose(avatar.id)}
                    className={[
                      'flex h-full min-w-0 flex-col rounded-3xl border-2 bg-white p-2 text-left sm:p-3',
                      selected
                        ? 'border-brand-600 bg-brand-50'
                        : 'border-ink-200 hover:border-brand-300',
                    ].join(' ')}
                  >
                    <AvatarPortrait avatarId={avatar.id} className="rounded-2xl" />
                    <span id={nameId} className="mt-2 text-lg font-bold text-ink-900 sm:text-xl">
                      {avatar.name}
                      <span className="sr-only">（{AVATAR_GENDER_LABELS[avatar.gender]}）</span>
                    </span>
                    {selected && (
                      <span
                        aria-hidden="true"
                        className="mt-1 flex items-center gap-1 text-base font-bold text-brand-700"
                      >
                        <Check size={18} aria-hidden="true" />
                        えらんでいます
                      </span>
                    )}
                    <span id={descriptionId} className="mt-1 text-base text-ink-700">
                      {avatar.description}
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}

      {current && (
        <Card className="mt-2">
          <SectionTitle>山に置くと、こう見えます</SectionTitle>
          <p className="mb-3 text-base text-ink-700">
            いまの {current.mountain.name} の場所に立っています。
          </p>
          <MountainView
            key={`${current.mountain.id}-${climbAvatarId}`}
            mountain={current.mountain}
            rate={current.rate}
            summited={current.state === 'completed'}
            avatarId={climbAvatarId}
            className="max-h-[45vh]"
          />
        </Card>
      )}

      <Link to="/climb" className="btn btn-primary mt-4 w-full text-base">
        このアバターで登る
      </Link>
    </Screen>
  )
}
