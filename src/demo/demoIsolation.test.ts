/**
 * 審査用デモの仕組みが、本番用のアプリへ混ざらないことの見張り（2026-11-27）。
 *
 * ── なぜ要るか ──────────────────────────────────
 * デモには「初めて開いたときに架空のデータを入れる」「架空のデータに戻す」がある。
 * これが本番の入口からつながってしまうと、母の画面に出てしまう。
 * 本番用のビルドに入らないのは **入口が別だから** なので、その形を固定する。
 *
 * 実際のビルドでも確かめた（2026-11-27）:
 *   本番用 `npm run build` の 14 ファイルは、デモの仕組みを足す前とハッシュが完全に一致。
 *   デモ用 `npm run build:demo` の保存庫の名前は `kenko-challenge-demo` だけ。
 * ──────────────────────────────────────────────
 */

import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DB_NAME, DEMO_DB_NAME } from '@/data/db'
import {
  APP_ENTRY,
  DEMO_BUILD_MARKER,
  DEMO_ENTRY,
  transformDemoIndexHtml,
} from './indexHtml'

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const srcRoot = join(projectRoot, 'src')

function listSourceFiles(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) listSourceFiles(full, files)
    else if (/\.(ts|tsx)$/.test(entry)) files.push(full)
  }
  return files
}

describe('デモの仕組みは、本番の入口からつながっていない', () => {
  it('src/demo の外のファイルは、src/demo を読み込まない', () => {
    const offenders = listSourceFiles(srcRoot)
      .map((file) => relative(srcRoot, file).replace(/\\/g, '/'))
      .filter((file) => !file.startsWith('demo/'))
      .filter((file) => {
        const text = readFileSync(join(srcRoot, file), 'utf8')
        return /from\s+['"](@\/demo|(\.\.?\/)+demo)\//.test(text) || /import\(\s*['"][^'"]*\/demo\//.test(text)
      })
    expect(offenders).toEqual([])
  })

  it('index.html の入口は本番の main.tsx（デモの入口ではない）', () => {
    const html = readFileSync(join(projectRoot, 'index.html'), 'utf8')
    expect(html).toContain(`src="${APP_ENTRY}"`)
    expect(html).not.toContain(DEMO_ENTRY)
    expect(html).not.toContain('kenko-build')
  })

  it('本番の main.tsx はデモに触れない', () => {
    const main = readFileSync(join(srcRoot, 'main.tsx'), 'utf8')
    expect(main).not.toMatch(/demo/i)
  })

  it('デモ用の差し替えは、入口・題名・目印の 3 つだけ', () => {
    const html = readFileSync(join(projectRoot, 'index.html'), 'utf8')
    const demo = transformDemoIndexHtml(html)
    expect(demo).toContain(`src="${DEMO_ENTRY}"`)
    expect(demo).not.toContain(`src="${APP_ENTRY}"`)
    expect(demo).toContain('<title>健康チャレンジ（審査用デモ）</title>')
    expect(demo).toContain(DEMO_BUILD_MARKER)
    // 検索避け・来訪元を伝えない指定は、そのまま残る
    expect(demo).toContain('noindex')
    expect(demo).toContain('name="referrer" content="no-referrer"')
  })

  it('入口が見つからないときは、黙って本番の入口のままビルドしない', () => {
    expect(() => transformDemoIndexHtml('<html><head></head><body></body></html>')).toThrow()
  })

  it('テストと本番の保存庫の名前は、これまでどおり。デモだけ別の名前', () => {
    expect(DB_NAME).toBe('mother-health-app')
    expect(DEMO_DB_NAME).not.toBe(DB_NAME)
    expect(DEMO_DB_NAME).not.toContain('mother')
  })

  it('本番用の監査は、デモの目印がある配布物を通さない（監査の側にも同じ目印がある）', () => {
    const audit = readFileSync(join(projectRoot, 'scripts', 'release-audit.mjs'), 'utf8')
    expect(audit).toContain('name="kenko-build"\\s+content="demo"')
    expect(DEMO_BUILD_MARKER).toMatch(/<meta\s+name="kenko-build"\s+content="demo"/)
  })
})
