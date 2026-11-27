/**
 * 配布物（dist/）の監査。
 *
 * 外部へ公開するのは dist/ の中身だけ。
 * 「公開してはいけないものが混ざっていないか」を、公開前に機械的に確かめる。
 *
 * 既存の `npm run security-check` とは目的が違う:
 *   security-check … ソースと成果物のプライバシー検査（常時）
 *   release-audit  … 公開直前に、配布物だけを対象にした最終確認
 *
 * このスクリプトは **ファイルを読むだけ**。外部へは何も送信しない。
 *
 * 使い方:
 *   npm run build
 *   npm run release-audit
 *
 * 審査用デモ（2026-11-27）:
 *   npm run build:demo
 *   npm run release-audit:demo   （= release-audit --demo。dist-demo/ を見る）
 *
 * ⚠️ 本番用の監査（--demo なし）は、審査用デモのビルドを **通さない**。
 *    デモのビルドには、初めて開いたときに架空のデータを入れる仕組みと、
 *    「架空のデータに戻す」ボタンが入っている。本番の場所に置いてはいけない。
 *    逆に --demo の監査は、デモの目印が無い配布物を通さない。
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { join, relative, dirname, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkConnectSrc } from './privacy-rules.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const EXPECT_DEMO = process.argv.includes('--demo')
const DIST_NAME = EXPECT_DEMO ? 'dist-demo' : 'dist'
const DIST = join(ROOT, DIST_NAME)

/** 審査用デモのビルドだけに入る目印（vite.config.ts の DEMO_BUILD_MARKER） */
const DEMO_MARKER = /<meta\s+name="kenko-build"\s+content="demo"/

/* ==========================================================================
   1. 混ざっていてはいけないファイル
   ========================================================================== */

const FORBIDDEN_PATHS = [
  { pattern: /(^|\/)\.env/i, label: '環境変数ファイル' },
  { pattern: /\.(pem|key|p12|pfx|crt)$/i, label: '秘密鍵・証明書' },
  { pattern: /(^|\/)\.git(\/|$)/i, label: 'Git の内部ファイル' },
  { pattern: /(^|\/)\.claude(\/|$)/i, label: 'Claude Code の設定' },
  { pattern: /(^|\/)node_modules(\/|$)/i, label: 'node_modules' },
  { pattern: /(^|\/)docs(\/|$)/i, label: '開発ドキュメント' },
  { pattern: /(^|\/)src(\/|$)/i, label: 'ソースコード' },
  { pattern: /(^|\/)scripts(\/|$)/i, label: '開発用スクリプト' },
  { pattern: /\.test\.|\.spec\./i, label: 'テストファイル' },
  { pattern: /\.map$/i, label: 'ソースマップ' },
  { pattern: /バックアップ|backup/i, label: 'バックアップ JSON' },
  { pattern: /\.(log|md)$/i, label: 'ログ・ドキュメント' },
  { pattern: /(^|\/)(README|CLAUDE|IMPORTANT_APPROVALS)/i, label: 'ドキュメント' },
  { pattern: /\.(png|jpg|jpeg)$/i, label: '画像', allow: /icon-|apple-touch-icon/ },
  { pattern: /screenshot/i, label: 'スクリーンショット' },
]

/* ==========================================================================
   2. 中身に含まれていてはいけないもの
   ========================================================================== */

/**
 * 外部サービス・追跡の検出。
 * 単語一致だと React などの内部文字列に誤反応するため、
 * パッケージ名・実際の呼び出し形・ドメイン名で照合する。
 */
const FORBIDDEN_CONTENT = [
  { id: 'supabase', pattern: /@supabase\/|supabase\.co/i, label: 'Supabase' },
  { id: 'sentry', pattern: /@sentry\/|sentry\.io|Sentry\s*\.\s*init\s*\(/i, label: 'Sentry' },
  { id: 'ga', pattern: /google-analytics\.com|googletagmanager\.com|gtag\s*\(/i, label: 'Google Analytics' },
  { id: 'gtm', pattern: /dataLayer\s*\.\s*push\s*\(/i, label: 'Google Tag Manager' },
  { id: 'fbPixel', pattern: /connect\.facebook\.net|\bfbq\s*\(/, label: 'Meta Pixel' },
  { id: 'amplitude', pattern: /@amplitude\/|amplitude\s*\.\s*(init|getInstance|track)\s*\(/i, label: 'Amplitude' },
  { id: 'mixpanel', pattern: /\bmixpanel-browser\b|mixpanel\s*\.\s*(init|track)\s*\(/i, label: 'Mixpanel' },
  { id: 'posthog', pattern: /\bposthog-js\b|posthog\s*\.\s*(init|capture)\s*\(/i, label: 'PostHog' },
  { id: 'hotjar', pattern: /hotjar\.com|\bwindow\s*\.\s*hj\b/i, label: 'Hotjar' },
  { id: 'datadog', pattern: /@datadog\/|\bdatadogRum\b/i, label: 'Datadog' },
  { id: 'beacon', pattern: /navigator\s*\.\s*sendBeacon\s*\(/i, label: 'sendBeacon による送信' },
  { id: 'websocket', pattern: /new\s+WebSocket\s*\(/i, label: 'WebSocket 接続' },
  { id: 'eventsource', pattern: /new\s+EventSource\s*\(/i, label: 'EventSource 接続' },
  { id: 'externalFont', pattern: /fonts\.googleapis\.com|fonts\.gstatic\.com|use\.typekit/i, label: '外部フォント' },
  { id: 'cdn', pattern: /cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com/i, label: '外部 CDN' },
]

/** 秘密情報らしき文字列 */
const SECRET_CONTENT = [
  { id: 'serviceRole', pattern: /service_role/i, label: 'service_role キー' },
  { id: 'privateKey', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, label: '秘密鍵' },
  { id: 'awsKey', pattern: /\bAKIA[0-9A-Z]{16}\b/, label: 'AWS アクセスキー' },
  { id: 'ghToken', pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}/, label: 'GitHub トークン' },
  { id: 'cfToken', pattern: /\bCLOUDFLARE_API_TOKEN\b/i, label: 'Cloudflare トークン' },
  { id: 'jwt', pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, label: 'JWT らしき文字列' },
]

/** 個人情報らしき文字列 */
const PII_CONTENT = [
  { id: 'email', pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, label: 'メールアドレス', allow: /@[\w.-]*(schema|example|w3\.org|json)/i },
  { id: 'phone', pattern: /\b0\d{1,4}-\d{1,4}-\d{3,4}\b/, label: '電話番号' },
]

/** 用途を推測させる語（URL や表示名に入れたくないもの） */
const REVEALING_WORDS = ['mother', 'weight', 'period', 'menstrua', 'diet', 'bodyweight']

/* ==========================================================================
   走査
   ========================================================================== */

function collect(dir, files = []) {
  if (!existsSync(dir)) return files
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) collect(full, files)
    else files.push(full)
  }
  return files
}

const TEXT_EXTENSIONS = new Set(['.js', '.css', '.html', '.json', '.webmanifest', '.txt', ''])

function auditFiles(files) {
  const findings = []

  for (const file of files) {
    const short = relative(DIST, file).replace(/\\/g, '/')

    /* ---- ファイル名の確認 ---- */
    for (const rule of FORBIDDEN_PATHS) {
      if (!rule.pattern.test(short)) continue
      if (rule.allow && rule.allow.test(short)) continue
      findings.push({ group: '混入ファイル', label: rule.label, file: short })
    }

    /* ---- 中身の確認 ---- */
    if (!TEXT_EXTENSIONS.has(extname(file))) continue
    const text = readFileSync(file, 'utf8')

    for (const rule of [...FORBIDDEN_CONTENT, ...SECRET_CONTENT]) {
      if (rule.pattern.test(text)) {
        findings.push({ group: '混入した内容', label: rule.label, file: short })
      }
    }

    for (const rule of PII_CONTENT) {
      const match = text.match(rule.pattern)
      if (!match) continue
      if (rule.allow && rule.allow.test(match[0])) continue
      findings.push({ group: '個人情報', label: rule.label, file: short })
    }
  }

  return findings
}

/* ==========================================================================
   必須ファイルと設定の確認
   ========================================================================== */

const REQUIRED_FILES = [
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'robots.txt',
  '_headers',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable.png',
  'apple-touch-icon.png',
]

const REQUIRED_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
]

function auditRequirements(files) {
  const findings = []
  const names = new Set(files.map((f) => relative(DIST, f).replace(/\\/g, '/')))

  for (const required of REQUIRED_FILES) {
    if (!names.has(required)) {
      findings.push({ group: '不足', label: `${required} が見つからない`, file: 'dist/' })
    }
  }

  const indexPath = join(DIST, 'index.html')
  if (existsSync(indexPath)) {
    // HTML は ' を &#39; に変換して出力するため、戻してから照合する
    const html = readFileSync(indexPath, 'utf8').replace(/&#39;/g, "'")

    for (const directive of REQUIRED_CSP) {
      if (!html.includes(directive)) {
        findings.push({ group: 'CSP', label: `${directive} が無い`, file: 'index.html' })
      }
    }
    /* connect-src は 'none'（既定）か、メールリマインドのサーバー 1 つだけ（2026-10-19）。
       配布物は公開するものなので、ここでは開発用の http も許さない。 */
    const connectProblem = checkConnectSrc(html)
    const connect = html.match(/connect-src\s+([^;"]+)/)?.[1]?.trim() ?? ''
    if (connectProblem) {
      findings.push({ group: 'CSP', label: connectProblem, file: 'index.html' })
    } else if (connect.startsWith('http:')) {
      findings.push({
        group: 'CSP',
        label: `connect-src が開発用の行き先のまま: ${connect}`,
        file: 'index.html',
      })
    }
    if (/unsafe-eval/.test(html)) {
      findings.push({ group: 'CSP', label: 'unsafe-eval が許可されている', file: 'index.html' })
    }
    if (!/noindex/.test(html)) {
      findings.push({ group: '検索避け', label: 'noindex の指定が無い', file: 'index.html' })
    }

    /* 本番用とデモ用を取り違えない（2026-11-27） */
    const isDemoBuild = DEMO_MARKER.test(html)
    if (!EXPECT_DEMO && isDemoBuild) {
      findings.push({
        group: '取り違え',
        label: '審査用デモのビルドです。本番には使えません（npm run build で作り直してください）',
        file: 'index.html',
      })
    }
    if (EXPECT_DEMO && !isDemoBuild) {
      findings.push({
        group: '取り違え',
        label: '審査用デモの目印がありません（npm run build:demo で作ってください）',
        file: 'index.html',
      })
    }
    // デモからはどこにも通信しない（メールリマインドの行き先も入れない）
    if (EXPECT_DEMO && connect !== "'none'") {
      findings.push({
        group: 'CSP',
        label: `審査用デモの connect-src は 'none' だけ: ${connect}`,
        file: 'index.html',
      })
    }
  }

  /* `_headers` は <meta> では効かない守りを入れている。
     ファイルが在るだけでは足りない。中身が空になっても気づけるよう、
     要になる指定を 1 つずつ確かめる。 */
  const headersPath = join(DIST, '_headers')
  if (existsSync(headersPath)) {
    const headers = readFileSync(headersPath, 'utf8')
    const required = [
      { pattern: /frame-ancestors\s+'none'/, label: '他サイトへの埋め込み禁止' },
      { pattern: /X-Frame-Options:\s*DENY/i, label: 'X-Frame-Options: DENY' },
      { pattern: /X-Content-Type-Options:\s*nosniff/i, label: '種類の推測を止める指定' },
      { pattern: /Referrer-Policy:\s*no-referrer/i, label: '来訪元を伝えない指定' },
      { pattern: /X-Robots-Tag:[^\n]*noindex/i, label: '検索避け（X-Robots-Tag）' },
      { pattern: /Permissions-Policy:[^\n]*geolocation=\(\)/i, label: '位置情報を切る指定' },
      { pattern: /Permissions-Policy:[^\n]*camera=\(\)/i, label: 'カメラを切る指定' },
      { pattern: /Permissions-Policy:[^\n]*microphone=\(\)/i, label: 'マイクを切る指定' },
    ]
    for (const rule of required) {
      if (!rule.pattern.test(headers)) {
        findings.push({ group: 'ヘッダー', label: `${rule.label} が無い`, file: '_headers' })
      }
    }
  }

  const robotsPath = join(DIST, 'robots.txt')
  if (existsSync(robotsPath) && !/Disallow:\s*\//.test(readFileSync(robotsPath, 'utf8'))) {
    findings.push({ group: '検索避け', label: 'robots.txt が全体を拒否していない', file: 'robots.txt' })
  }

  return findings
}

/* ==========================================================================
   オフラインで開けること

   設定（vite.config.ts）が正しくても、実際に配る sw.js に
   必要なものが入っていなければ、電波の無い場所でアプリは開かない。
   ここでは **配布物そのもの** を見る。
   ========================================================================== */

function auditOfflineReadiness() {
  const findings = []
  const swPath = join(DIST, 'sw.js')
  if (!existsSync(swPath)) return findings // 不足は auditRequirements が報告する

  const sw = readFileSync(swPath, 'utf8')

  // 画面を直接開いても index.html に戻すこと（SPA なので必須）
  if (!/createHandlerBoundToURL\(["']\/index\.html["']\)/.test(sw)) {
    findings.push({
      group: 'オフライン',
      label: '直接ひらいた URL を index.html に戻す設定が無い',
      file: 'sw.js',
    })
  }
  if (!/NavigationRoute/.test(sw)) {
    findings.push({ group: 'オフライン', label: '画面遷移の経路が登録されていない', file: 'sw.js' })
  }
  if (!/precacheAndRoute/.test(sw)) {
    findings.push({ group: 'オフライン', label: '事前保存の登録が無い', file: 'sw.js' })
  }

  /* 事前保存の一覧に、起動に要るものが入っていること。
     一覧は sw.js の中に URL の並びとして埋め込まれている。 */
  const precached = [...sw.matchAll(/["']([^"']*\.(?:html|css|js|png|webmanifest))["']/g)].map(
    (match) => match[1],
  )

  const needed = [
    { label: 'index.html', test: (u) => u.endsWith('index.html') },
    { label: 'CSS', test: (u) => u.endsWith('.css') },
    { label: 'JavaScript', test: (u) => /assets\/.*\.js$/.test(u) },
  ]
  for (const item of needed) {
    if (!precached.some(item.test)) {
      findings.push({
        group: 'オフライン',
        label: `${item.label} が事前保存の一覧に無い`,
        file: 'sw.js',
      })
    }
  }

  /* 外部への通信を足していないこと。
     オフライン用のキャッシュに外部オリジンが混ざると Local Only が崩れる。 */
  const external = sw.match(/https?:\/\/(?!localhost)[^"'\s)]+/g) ?? []
  for (const url of new Set(external)) {
    findings.push({ group: 'オフライン', label: `外部への参照がある: ${url}`, file: 'sw.js' })
  }

  return findings
}

/* ==========================================================================
   配布物の大きさ

   母の端末は速くない。起動のたびに読むファイルが太ると、
   そのぶん待たされる。**気づかないうちに膨らむ**のがいちばん怖いので、
   上限を決めておく。

   いまの実測（2026-08-19）:
     本体 JS  108.67 kB (gzip)
     CSS        6.57 kB (gzip)
     グラフ   101.13 kB (gzip) … レポートを開くまで読まない

   上限は実測の 1.5 倍ほどにしてある。
   ふつうの機能追加では落ちず、**倍に膨らんだときだけ**落ちる。
   ========================================================================== */

const SIZE_BUDGETS_GZIP_KB = {
  /** 起動時に必ず読むもの（本体 JS + CSS）の合計 */
  startup: 180,
  /** 1 ファイルあたりの上限 */
  singleFile: 170,
}

function auditBundleSize(files) {
  const findings = []
  const assets = files.filter((file) => /\.(js|css)$/.test(file))
  if (assets.length === 0) return findings

  let startupKb = 0
  for (const file of assets) {
    const name = relative(DIST, file).replace(/\\/g, '/')
    const gzipKb = gzipSync(readFileSync(file)).length / 1024

    if (gzipKb > SIZE_BUDGETS_GZIP_KB.singleFile) {
      findings.push({
        group: '大きさ',
        label: `${gzipKb.toFixed(1)}kB（上限 ${SIZE_BUDGETS_GZIP_KB.singleFile}kB）`,
        file: name,
      })
    }

    // レポートを開くまで読まないもの（グラフ）は起動時の合計に入れない
    if (!/WeightChart/.test(name)) startupKb += gzipKb
  }

  if (startupKb > SIZE_BUDGETS_GZIP_KB.startup) {
    findings.push({
      group: '大きさ',
      label: `起動時に読む合計が ${startupKb.toFixed(1)}kB（上限 ${SIZE_BUDGETS_GZIP_KB.startup}kB）`,
      file: 'dist/',
    })
  }

  return findings
}

/* ==========================================================================
   用途を推測させる語（警告のみ。失敗にはしない）
   ========================================================================== */

function auditRevealingWords(files) {
  const warnings = []
  const targets = ['index.html', 'manifest.webmanifest']

  for (const file of files) {
    const short = relative(DIST, file).replace(/\\/g, '/')
    if (!targets.includes(short)) continue

    const text = readFileSync(file, 'utf8').toLowerCase()
    for (const word of REVEALING_WORDS) {
      if (text.includes(word)) {
        warnings.push({ word, file: short })
      }
    }
  }
  return warnings
}

/* ==========================================================================
   実行
   ========================================================================== */

console.log(
  EXPECT_DEMO
    ? '\n=== 配布物（dist-demo/・審査用デモ）の監査 ===\n'
    : '\n=== 配布物（dist/）の監査 ===\n',
)

if (!existsSync(DIST)) {
  console.log(
    `  ${DIST_NAME}/ がありません。先に \`${EXPECT_DEMO ? 'npm run build:demo' : 'npm run build'}\` を実行してください。\n`,
  )
  process.exit(1)
}

const files = collect(DIST)
console.log(`  対象: ${files.length} ファイル\n`)

const findings = [
  ...auditFiles(files),
  ...auditRequirements(files),
  ...auditOfflineReadiness(),
  ...auditBundleSize(files),
]
const warnings = auditRevealingWords(files)

if (warnings.length > 0) {
  console.log('  ⚠ 用途を推測させる語が含まれています（確認してください）')
  for (const warning of warnings) {
    console.log(`     「${warning.word}」— ${warning.file}`)
  }
  console.log('')
}

if (findings.length === 0) {
  console.log('  OK  公開してはいけないものは見つかりませんでした')
  console.log('  OK  必要なファイルと CSP・検索避けの指定がそろっています')
  console.log('  OK  電波が無くても開ける設定（事前保存・戻り先・外部参照なし）')
  console.log('  OK  配布物の大きさが上限内')
  console.log(
    EXPECT_DEMO
      ? '  OK  審査用デモの目印あり・どこにも通信しない設定（connect-src \'none\'）\n'
      : '  OK  審査用デモのビルドではない（本番用）\n',
  )
  console.log('監査結果: PASS\n')
  console.log('  ※ この監査は「配布物の中身」だけを見ています。')
  console.log('     公開してよいかどうかは docs/RELEASE_PLAN.md を確認してください。\n')
  process.exit(0)
}

for (const finding of findings) {
  console.log(`  NG  [${finding.group}] ${finding.label} — ${finding.file}`)
}
console.log(`\n監査結果: 要確認（${findings.length} 件）\n`)
process.exit(1)
