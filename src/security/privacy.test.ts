/**
 * プライバシー / セキュリティの回帰テスト。
 *
 * 今後の開発で、うっかり外部送信・追跡SDK・秘密情報・個人情報が
 * 混入することを防ぐための自動検査。`npm test` に含まれる。
 *
 * 同じ検査は `npm run security-check` でも実行できる
 * （そちらは production build の中身も見る）。
 */

import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { readFileSync } from 'node:fs'
import {
  checkConnectSrc,
  collectSourceFiles,
  NETWORK_ALLOWED_FILES,
  scanSecretFileHandling,
  scanSource,
  scanWorker,
} from '../../scripts/privacy-rules.mjs'

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

function format(findings: { group: string; label: string; file: string; line: number }[]) {
  return findings
    .map((f) => `[${f.group}] ${f.label} — ${f.file}:${f.line}`)
    .join('\n')
}

describe('ソースコードのプライバシー検査', () => {
  const findings = scanSource(projectRoot)

  it('検査対象のファイルが実際に存在する（検査が空振りしていない）', () => {
    expect(collectSourceFiles(projectRoot).length).toBeGreaterThan(10)
  })

  it('外部送信・XSS・追跡SDK・秘密情報・個人情報が含まれない', () => {
    expect(format(findings)).toBe('')
  })

  it('ネットワーク送信の経路が無い', () => {
    const network = findings.filter((f) => f.group === 'ネットワーク送信')
    expect(format(network)).toBe('')
  })

  it('外部URLを参照していない', () => {
    const urls = findings.filter((f) => f.group === '外部URL')
    expect(format(urls)).toBe('')
  })

  it('健康データを localStorage / Cookie に置いていない', () => {
    const storage = findings.filter((f) => f.group === '安全でない保存先')
    expect(format(storage)).toBe('')
  })

  it('秘密情報らしき文字列が無い', () => {
    const secrets = findings.filter((f) => f.group === '秘密情報')
    expect(format(secrets)).toBe('')
  })

  it('実在しうる個人情報が含まれない（テストデータは架空のもののみ）', () => {
    const pii = findings.filter((f) => f.group === '個人情報')
    expect(format(pii)).toBe('')
  })
})

describe('秘密ファイルの管理', () => {
  it('.env / .env.local が Git 管理から除外されている', () => {
    expect(format(scanSecretFileHandling(projectRoot))).toBe('')
  })

  it('.env.example には値が書かれていない', () => {
    const example = readFileSync(join(projectRoot, '.env.example'), 'utf8')
    const filled = example
      .split(/\r?\n/)
      .filter((line) => /^\s*[A-Z0-9_]+\s*=\s*\S/.test(line))
    expect(filled).toEqual([])
  })
})

describe('メールリマインドの通信（2026-10-19）', () => {
  it('アプリの中で通信してよいのは reminderApi.ts の 1 つだけ', () => {
    expect(NETWORK_ALLOWED_FILES).toEqual(['src/data/reminderApi.ts'])
  })

  it('通信するファイルは、健康の記録の型・保存を import していない', () => {
    const text = readFileSync(join(projectRoot, 'src/data/reminderApi.ts'), 'utf8')
    const imports = [...text.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((match) => match[1])
    expect(imports.sort()).toEqual(['./reminderDb', '@/domain/reminder'])
  })

  it('サーバーのコードにも、秘密の値・実在しうるアドレス・許していない行き先が無い', () => {
    expect(format(scanWorker(projectRoot))).toBe('')
  })

  it("connect-src は 'none' か、リマインドのサーバー 1 つだけを許す", () => {
    expect(checkConnectSrc("default-src 'self'; connect-src 'none'; object-src 'none'")).toBeNull()
    expect(checkConnectSrc('connect-src https://reminder.example.com; x')).toBeNull()
    expect(checkConnectSrc('connect-src http://localhost:8787')).toBeNull()
    for (const bad of [
      'connect-src *',
      "connect-src 'self'",
      'connect-src https:',
      'connect-src https://a.example.com https://b.example.com',
      'connect-src http://reminder.example.com',
      'connect-src https://reminder.example.com/v1',
      'default-src',
    ]) {
      expect(checkConnectSrc(bad), bad).not.toBeNull()
    }
  })
})

describe('production の Content Security Policy', () => {
  const viteConfig = readFileSync(join(projectRoot, 'vite.config.ts'), 'utf8')

  it('外部への通信を禁止している（リマインドのサーバーが決まっていない既定のとき）', () => {
    expect(viteConfig).toContain("connect-src 'none'")
    // 決まっているときも、そのオリジン 1 つだけ（確かめた値しか入らない）
    expect(viteConfig).toContain('parseReminderApiOrigin(env.VITE_REMINDER_API_ORIGIN)')
  })

  it('第三者スクリプトを禁止している', () => {
    expect(viteConfig).toContain("default-src 'self'")
    expect(viteConfig).toContain("script-src 'self'")
  })

  it("unsafe-eval を許可していない", () => {
    expect(viteConfig).not.toContain('unsafe-eval')
  })

  it('object / frame / base-uri / form-action を塞いでいる', () => {
    expect(viteConfig).toContain("object-src 'none'")
    expect(viteConfig).toContain("frame-src 'none'")
    expect(viteConfig).toContain("base-uri 'none'")
    expect(viteConfig).toContain("form-action 'none'")
  })

  it('production ではソースマップを出力しない', () => {
    expect(viteConfig).toContain('sourcemap: false')
  })
})

describe('PWA（ホーム画面追加・オフライン起動）の設定', () => {
  const viteConfig = readFileSync(join(projectRoot, 'vite.config.ts'), 'utf8')

  it('開発サーバーでは service worker を動かさない', () => {
    // 開発中の動作を変えないための約束。ここが true になったら要注意。
    expect(viteConfig).toContain('devOptions: { enabled: false }')
  })

  it('古い版が残り続けないよう自動更新にしている', () => {
    expect(viteConfig).toContain("registerType: 'autoUpdate'")
  })

  it('外部からのキャッシュ取得を登録していない', () => {
    // runtimeCaching が空＝外部オリジンを取りに行く設定が無い
    expect(viteConfig).toContain('runtimeCaching: []')
  })

  it('manifest のアイコンがすべて自分のオリジンを指している', () => {
    const iconSources = [...viteConfig.matchAll(/src:\s*'([^']+)'/g)].map(
      (match) => match[1],
    )
    expect(iconSources.length).toBeGreaterThan(0)
    for (const source of iconSources) {
      expect(source.startsWith('/')).toBe(true)
      expect(source).not.toMatch(/^https?:/)
    }
  })

  it('manifest に外部ドメインが書かれていない', () => {
    // start_url / scope / icons いずれも自分のオリジン内であること
    const manifestBlock = viteConfig.slice(
      viteConfig.indexOf('manifest: {'),
      viteConfig.indexOf('workbox: {'),
    )
    expect(manifestBlock.length).toBeGreaterThan(0)
    expect(manifestBlock).not.toMatch(/https?:\/\//)
  })
})
