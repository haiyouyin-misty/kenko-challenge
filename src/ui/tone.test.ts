/**
 * 文言のトーンの見張り（プロジェクト全体）。
 *
 * ── なぜ必要か ──────────────────────────────────
 * `src/domain/messages.test.ts` は **messages.ts の関数** を検査している。
 * けれど画面に直接書いた文字列（`.tsx` の中の日本語）は誰も見ていなかった。
 *
 * このアプリの一番大事な決めごとは
 * 「できたことを褒める。できなかったことを責めない」（CLAUDE.md §1）。
 * 責める言葉は、あとから画面に足された 1 行から入り込む。
 * だから **ソース全体を走査**して、禁止表現が文字列に入らないようにする。
 *
 * コメントは対象から外す。
 * 「『失敗』とは書かないこと」という注意書き自体は正しい文章なので、
 * それを禁止語として拾ってしまうと検査が成り立たない。
 * ──────────────────────────────────────────────
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

/** vitest はプロジェクトの根っこで動くので、そこからたどる */
const SRC = join(process.cwd(), 'src') + sep

/** 責める言い方。CLAUDE.md §1 の禁止表現。 */
const FORBIDDEN_WORDS = [
  '失敗',
  '未達成',
  '太りました',
  '太った',
  '食べすぎ',
  '食べ過ぎ',
  'サボりました',
  'サボり',
  'ダメ',
  '怠',
  '守れませんでした',
] as const

/**
 * 医学的な断定。CLAUDE.md §9。
 *
 * ⚠️ 「診断」という語そのものを禁止してはいけない。
 * このアプリには **健康診断**（目標日の種類）があり、
 * 生理の画面には「このアプリは体調を **診断しません**」という
 * 打ち消しの明示がある。どちらも正しい文章。
 * 禁止したいのは **アプリが診断してみせる言い方** のほう。
 */
const MEDICAL_CLAIMS = [
  '診断します',
  '診断できます',
  'と診断',
  '治ります',
  '治します',
  '効果があります',
  '痩せます',
  '太ります',
  '病気です',
] as const

function collectSourceFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      collectSourceFiles(full, found)
      continue
    }
    if (!/\.tsx?$/.test(entry)) continue
    if (/\.test\.tsx?$/.test(entry)) continue
    found.push(full)
  }
  return found
}

/**
 * コメントを取り除く。
 * 注意書きの中の「失敗」を拾わないため。
 * 文字列の中の `//` を消してしまわないよう、行コメントは
 * 引用符が閉じている行だけを対象にする。
 */
function stripComments(source: string): string {
  const withoutBlock = source.replace(/\/\*[\s\S]*?\*\//g, '')
  return withoutBlock
    .split('\n')
    .map((line) => {
      const index = line.indexOf('//')
      if (index === -1) return line
      const before = line.slice(0, index)
      const quotes = (before.match(/['"`]/g) ?? []).length
      // 引用符が偶数個なら `//` は文字列の外＝コメント
      return quotes % 2 === 0 ? before : line
    })
    .join('\n')
}

const files = collectSourceFiles(SRC)
const sources = files.map((path) => ({
  path: path.slice(SRC.length).replace(/\\/g, '/'),
  code: stripComments(readFileSync(path, 'utf8')),
}))

describe('走査の前提', () => {
  it('検査対象のファイルが集まっている（空振りしていない）', () => {
    // 対象が 0 件だと、何が壊れていても緑になってしまう
    expect(files.length).toBeGreaterThan(30)
  })

  it('テストファイルは対象に入れていない', () => {
    expect(sources.every((s) => !s.path.includes('.test.'))).toBe(true)
  })

  it('コメントを外せている', () => {
    const stripped = stripComments(`
      // 「失敗」とは書かない
      /* 「サボり」も使わない */
      const message = 'おかえりなさい'
    `)
    expect(stripped).not.toContain('失敗')
    expect(stripped).not.toContain('サボり')
    expect(stripped).toContain('おかえりなさい')
  })

  it('文字列の中の // は消さない', () => {
    // URL の形は書かない。プライバシー検査が外部参照として拾ってしまうため
    // （検査を緩めるのではなく、こちらが書き方を変える）。
    const stripped = stripComments(`const separator = 'a//b'`)
    expect(stripped).toContain('a//b')
  })

  it('禁止語がコードに入っていれば実際に見つけられる', () => {
    // この検査自体が空振りしていないことの確認。
    // コメントではなく **文字列** に入れた場合は必ず捕まること。
    const bad = stripComments(`const message = '今日は失敗しました'`)
    const hits = FORBIDDEN_WORDS.filter((word) => bad.includes(word))
    expect(hits).toContain('失敗')
  })

  it('「健康診断」は医学的な断定として扱わない', () => {
    // 目標日の種類として正しく使われている語。誤検知しないこと。
    const fine = stripComments(`const title = '健康診断'`)
    const hits = MEDICAL_CLAIMS.filter((word) => fine.includes(word))
    expect(hits).toEqual([])
  })

  it('「診断しません」という打ち消しも断定として扱わない', () => {
    const fine = stripComments(`const note = 'このアプリは体調を診断しません'`)
    const hits = MEDICAL_CLAIMS.filter((word) => fine.includes(word))
    expect(hits).toEqual([])
  })
})

describe('責める言葉を画面に出さない', () => {
  for (const word of FORBIDDEN_WORDS) {
    it(`「${word}」を含まない`, () => {
      const offenders = sources
        .filter((s) => s.code.includes(word))
        .map((s) => s.path)

      expect(
        offenders,
        `「${word}」が見つかりました。CLAUDE.md §1 の禁止表現です。\n` +
          `できたことを数える言い方に直してください。\n` +
          `該当: ${offenders.join(', ')}`,
      ).toEqual([])
    })
  }
})

describe('医学的な断定をしない', () => {
  for (const word of MEDICAL_CLAIMS) {
    it(`「${word}」を含まない`, () => {
      const offenders = sources
        .filter((s) => s.code.includes(word))
        .map((s) => s.path)

      expect(
        offenders,
        `「${word}」が見つかりました。CLAUDE.md §9 により医学的な断定はしません。\n` +
          `該当: ${offenders.join(', ')}`,
      ).toEqual([])
    })
  }
})

describe('運動の名前を略さない（CLAUDE.md §8）', () => {
  // 「ダンベル」だけだと、何をするのか分からない人がいる。
  // 道具そのものを指すとき（「軽いダンベルで大丈夫です」）は略ではないので、
  // ここでは **運動の名前として使う場所** だけを見る。
  const types = readFileSync(join(SRC, 'domain', 'types.ts'), 'utf8')

  it('バッジと運動の定義に「ダンベル◯◯」という略が無い', () => {
    // 「ダンベルトレーニング」以外の形で「ダンベル」が名前に現れないこと
    const names = [...types.matchAll(/name:\s*'([^']*ダンベル[^']*)'/g)].map((m) => m[1])
    expect(names.length, '「ダンベル」を含む名前が 1 つも無い（検査が空振り）').toBeGreaterThan(0)

    for (const name of names) {
      expect(name, `「${name}」が「ダンベル」を略している`).toContain('ダンベルトレーニング')
    }
  })

  it('マスターバッジの名前は、運動の名前そのままで始まる', () => {
    const labels = [...types.matchAll(/name:\s*'([^']*マスター)'/g)].map((m) => m[1])
    expect(labels.length).toBeGreaterThanOrEqual(3)
    expect(labels).toContain('ウォーキングマスター')
    expect(labels).toContain('トランポリンマスター')
    expect(labels).toContain('ダンベルトレーニングマスター')
  })
})

describe('医療上の但し書きが実際に置かれている', () => {
  // 「禁止語が無い」だけでは足りない。**言うべきことを言っている**かも見る。
  const all = sources.map((s) => s.code).join('\n')

  it('診断しないことを明示している', () => {
    expect(all).toContain('診断しません')
  })

  it('痛みが続くときは医療機関へ相談するよう案内している', () => {
    expect(all).toMatch(/医療機関/)
  })

  it('体調が悪い日は休むよう伝えている', () => {
    expect(all).toMatch(/体調を優先|無理せず/)
  })
})

describe('今回足したバッジの演出も、やさしい言い方である', () => {
  const badgeFiles = sources.filter((s) => /badge|Badge/i.test(s.path))

  it('バッジ関連のファイルが集まっている', () => {
    expect(badgeFiles.length).toBeGreaterThan(0)
  })

  it('祝いの言葉が入っている', () => {
    const all = badgeFiles.map((s) => s.code).join('\n')
    expect(all).toContain('バッジ獲得')
    expect(all).toContain('あつめたバッジ')
  })

  it('未獲得のバッジを責める言い方をしていない', () => {
    const all = badgeFiles.map((s) => s.code).join('\n')
    // 「まだ取れていない」ではなく「もらえます」と書く
    for (const word of ['取れていません', 'まだです', '足りません']) {
      expect(all).not.toContain(word)
    }
  })
})

/* ==========================================================================
   ソースの健全性
   ========================================================================== */

/**
 * ソースに制御文字が紛れ込んでいないこと。
 *
 * 2026-08-23、編集の過程で `localRepository.ts` の
 * テンプレート文字列の区切りが **NUL バイト** になっていた。
 *
 *   `${row.userId}<NUL>${row.badgeId}`
 *
 * 区切りとしては動いてしまうためテストは緑のまま通り、
 * `grep` がファイルを「バイナリ」と判定して初めて気づいた。
 * こうなると検索も差分も効かなくなる。混入したら早く気づけるようにする。
 */
describe('ソースに制御文字が紛れていない', () => {
  const allFiles = collectSourceFiles(SRC)

  it('調べる対象がある（空振りしていない）', () => {
    expect(allFiles.length).toBeGreaterThan(20)
  })

  it('NUL バイトが無い', () => {
    const dirty = allFiles.filter((file) => readFileSync(file).includes(0))
    expect(dirty, `NUL を含むファイル: ${dirty.join(', ')}`).toEqual([])
  })

  it('文字化けの跡（置換文字）が無い', () => {
    // U+FFFD。ここで直接書くと、このファイル自身が引っかかるので組み立てる。
    const replacementChar = String.fromCharCode(0xfffd)
    const dirty = allFiles.filter((file) =>
      readFileSync(file, 'utf8').includes(replacementChar),
    )
    expect(dirty, `文字化けを含むファイル: ${dirty.join(', ')}`).toEqual([])
  })
})
