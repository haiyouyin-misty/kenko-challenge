/**
 * これまでの 4 人のアバター（男性）の絵が **1 本の線も変わっていない** ことの見張り（2026-09-14）。
 *
 * ── なぜ要るか ──────────────────────────────────
 * 女性版の 4 人を足すとき、同じ部品（`ClimberFigure`）を使い回す。
 * 部品を触ると、すでに選ばれている 4 人の見た目・服装・配色が
 * **気づかないうちに変わる** おそれがある。
 * 目で見比べるのでは「変わっていない」と言い切れないので、
 * 描いた SVG の文字列そのものを指紋（SHA-256 の先頭 16 文字）にして固定する。
 *
 * ⚠️ この値は、女性版を足す **前** の絵から取った。
 * 男性 4 人の絵を意図して変えるときだけ書き換えること。
 *
 * 2026-12-01: ナチュラルとアクティブの髪を「帽子の下からのぞく短い髪」に変えた
 * （ご本人の判断。「男性のアクティブが女性に見える」ため）。この 2 人の値だけを、
 * 変えたあとの絵から取り直した。カジュアルとアウトドアの値は、足す前のまま。
 * ──────────────────────────────────────────────
 */

import { createHash } from 'node:crypto'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AvatarPortrait, ClimberFigure } from './ClimberAvatar'

const MALE_IDS = ['natural', 'active', 'casual', 'outdoor'] as const

function fingerprint(markup: string): string {
  return createHash('sha256').update(markup).digest('hex').slice(0, 16)
}

/** 女性版を足す前に取った指紋（ナチュラルとアクティブは 2026-12-01 に髪を変えたあとの値） */
const EXPECTED: Record<(typeof MALE_IDS)[number], { standing: string; walking: string; portrait: string }> = {
  natural: { standing: 'da0151277cf80c30', walking: 'f1e5d738583b8aa1', portrait: '9c43a4d68ef4ddf4' },
  active: { standing: '80acff54974d57d6', walking: '7918dd33171a19c3', portrait: 'd230c61a7f32eece' },
  casual: { standing: '87682cbc4bebde43', walking: 'd4a1f5d999cda264', portrait: 'd6ff7107665a1928' },
  outdoor: { standing: '1866f21507381250', walking: '7f82b751d01d890b', portrait: 'f01e302cbd22722c' },
}

describe('これまでの 4 人（男性）の絵は変わっていない', () => {
  it('立っている姿・歩いている姿・選ぶ画面の絵が、足す前と同じ', () => {
    const actual = Object.fromEntries(
      MALE_IDS.map((id) => [
        id,
        {
          standing: fingerprint(renderToStaticMarkup(createElement(ClimberFigure, { avatarId: id }))),
          walking: fingerprint(
            renderToStaticMarkup(createElement(ClimberFigure, { avatarId: id, walking: true })),
          ),
          portrait: fingerprint(renderToStaticMarkup(createElement(AvatarPortrait, { avatarId: id }))),
        },
      ]),
    )
    expect(actual).toEqual(EXPECTED)
  })
})
