/**
 * プライバシー / セキュリティ検査のルール本体。
 *
 * 外部サービスへコードやデータを送らない。全てローカルのファイル走査で完結する。
 * `scripts/security-check.mjs`（CLI）と Vitest の回帰テストの両方から使う。
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

/* ==========================================================================
   走査対象
   ========================================================================== */

const SOURCE_DIRS = ['src']
const SOURCE_FILES = ['index.html', 'vite.config.ts', 'vitest.config.ts']
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.html', '.css']

/** 検査から除くもの（検査ルール自身が禁止語を含むため） */
const EXCLUDED_PATH_FRAGMENTS = [
  `${sep}node_modules${sep}`,
  `scripts${sep}privacy-rules.mjs`,
  `src${sep}security${sep}`,
]

function isExcluded(path) {
  return EXCLUDED_PATH_FRAGMENTS.some((fragment) => path.includes(fragment))
}

function walk(dir, files = []) {
  if (!existsSync(dir)) return files
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (isExcluded(full)) continue
    const stats = statSync(full)
    if (stats.isDirectory()) {
      walk(full, files)
    } else if (SOURCE_EXTENSIONS.some((ext) => entry.endsWith(ext))) {
      files.push(full)
    }
  }
  return files
}

export function collectSourceFiles(root) {
  const files = []
  for (const dir of SOURCE_DIRS) walk(join(root, dir), files)
  for (const file of SOURCE_FILES) {
    const full = join(root, file)
    if (existsSync(full) && !isExcluded(full)) files.push(full)
  }
  return files
}

/* ==========================================================================
   禁止パターン
   ========================================================================== */

/** 外部へデータを送りうる API */
const NETWORK_PATTERNS = [
  { id: 'fetch', pattern: /\bfetch\s*\(/, label: 'fetch()' },
  { id: 'xhr', pattern: /\bXMLHttpRequest\b/, label: 'XMLHttpRequest' },
  { id: 'websocket', pattern: /\bnew\s+WebSocket\b/, label: 'WebSocket' },
  { id: 'eventsource', pattern: /\bnew\s+EventSource\b/, label: 'EventSource' },
  { id: 'beacon', pattern: /\bsendBeacon\s*\(/, label: 'navigator.sendBeacon()' },
  { id: 'axios', pattern: /\bfrom\s+['"]axios['"]/, label: 'axios' },
  { id: 'importScripts', pattern: /\bimportScripts\s*\(/, label: 'importScripts()' },
]

/** スクリプト実行 / XSS につながる API */
const XSS_PATTERNS = [
  { id: 'dangerouslySetInnerHTML', pattern: /dangerouslySetInnerHTML/, label: 'dangerouslySetInnerHTML' },
  { id: 'eval', pattern: /(^|[^.\w])eval\s*\(/, label: 'eval()' },
  { id: 'newFunction', pattern: /\bnew\s+Function\s*\(/, label: 'new Function()' },
  { id: 'innerHTML', pattern: /\.innerHTML\s*=/, label: '.innerHTML 代入' },
  { id: 'outerHTML', pattern: /\.outerHTML\s*=/, label: '.outerHTML 代入' },
  { id: 'documentWrite', pattern: /document\s*\.\s*write\s*\(/, label: 'document.write()' },
]

/**
 * 解析 / 追跡 SDK。
 *
 * 単語だけを見ると誤検知する。例えば `amplitude` は SVG フィルターの属性名でもあり、
 * React の DOM 属性一覧に含まれるため Recharts のバンドルに現れる。
 * そこで「パッケージ名」または「実際の呼び出し形」に絞って検出する。
 */
const TRACKING_PATTERNS = [
  {
    id: 'ga',
    pattern: /google-analytics\.com|googletagmanager\.com|\bgtag\s*\(/,
    label: 'Google Analytics',
  },
  { id: 'sentry', pattern: /@sentry\/|Sentry\s*\.\s*init\s*\(/, label: 'Sentry' },
  {
    id: 'mixpanel',
    pattern: /\bmixpanel-browser\b|mixpanel\s*\.\s*(init|track)\s*\(/i,
    label: 'Mixpanel',
  },
  {
    id: 'amplitude',
    pattern: /@amplitude\/|amplitude\s*\.\s*(init|getInstance|track)\s*\(/i,
    label: 'Amplitude',
  },
  {
    id: 'posthog',
    pattern: /\bposthog-js\b|posthog\s*\.\s*(init|capture)\s*\(/i,
    label: 'PostHog',
  },
  { id: 'hotjar', pattern: /hotjar\.com|\bwindow\s*\.\s*hj\b/i, label: 'Hotjar' },
  {
    id: 'datadog',
    pattern: /@datadog\/|\bdatadogRum\b|\bdd-trace\b/i,
    label: 'Datadog',
  },
  { id: 'bugsnag', pattern: /@bugsnag\/|Bugsnag\s*\.\s*start\s*\(/i, label: 'Bugsnag' },
  { id: 'segment', pattern: /analytics\s*\.\s*track\s*\(/, label: 'Segment' },
  { id: 'facebookPixel', pattern: /connect\.facebook\.net|\bfbq\s*\(/, label: 'Meta Pixel' },
]

/** 健康データを置いてはいけない保存先 */
const STORAGE_PATTERNS = [
  { id: 'localStorage', pattern: /\blocalStorage\b/, label: 'localStorage' },
  { id: 'sessionStorage', pattern: /\bsessionStorage\b/, label: 'sessionStorage' },
  { id: 'cookie', pattern: /document\s*\.\s*cookie/, label: 'document.cookie' },
]

/** 秘密情報らしき文字列 */
const SECRET_PATTERNS = [
  { id: 'serviceRole', pattern: /service_role/i, label: 'service_role キー' },
  { id: 'privateKey', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, label: '秘密鍵' },
  { id: 'stripe', pattern: /\bsk_(live|test)_[A-Za-z0-9]{10,}/, label: 'Stripe secret key' },
  { id: 'jwt', pattern: /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/, label: 'JWT らしき文字列' },
  { id: 'awsKey', pattern: /\bAKIA[0-9A-Z]{16}\b/, label: 'AWS アクセスキー' },
  { id: 'githubToken', pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}/, label: 'GitHub トークン' },
]

/** 実在しうる個人情報（架空データ以外を混入させない） */
const PII_PATTERNS = [
  { id: 'email', pattern: /[A-Za-z0-9._%+-]+@(?!example\.(com|org|net)\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, label: 'メールアドレス' },
  { id: 'jpPhone', pattern: /\b0\d{1,4}-\d{1,4}-\d{4}\b/, label: '電話番号' },
]

/**
 * 通信してよいファイル（2026-10-19・メールリマインド）。
 *
 * アプリの中で通信するのは **このファイル 1 つだけ**。
 * ほかのファイルに fetch などが現れたら、これまでどおり問題として報告する。
 * このファイルにも、健康の記録の型・保存を import させない（下の検査）。
 * 理由は docs/DECISIONS.md（2026-10-19）。
 */
export const NETWORK_ALLOWED_FILES = ['src/data/reminderApi.ts']

/** 通信してよいファイルが、健康の記録に触れる import を持っていないこと */
const HEALTH_IMPORT_PATTERN =
  /from\s+['"]@\/(data\/(localRepository|repository|db)|domain\/(types|person|workTime|climb|achievement|activities|points|badges|gamification|report|streak))['"]/

/**
 * HTTP(S) の外部 URL。ドキュメント用に許可するホストのみ除外。
 *
 * 2026-10-19: テストで使う **例示専用のドメイン**（example.com / .net / .org。
 * RFC 2606 で実在のサービスに使われないと決まっているもの）と、
 * この PC の中（localhost / 127.0.0.1）を足した。
 * 以前は `url.includes(host)` で比べていたため、
 * 「www.w3.org.悪いサイト」のような URL も素通りしていた。ホスト名で比べ直した。
 */
const ALLOWED_URL_HOSTS = ['www.w3.org']
const ALLOWED_URL_DOMAINS = ['example.com', 'example.net', 'example.org']
const LOCAL_HOSTS = ['localhost', '127.0.0.1']

function isAllowedSourceUrl(url) {
  let host
  try {
    host = new URL(url).hostname
  } catch {
    return false
  }
  if (ALLOWED_URL_HOSTS.includes(host) || LOCAL_HOSTS.includes(host)) return true
  return ALLOWED_URL_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`))
}

function findExternalUrls(text) {
  const matches = text.match(/https?:\/\/[^\s'"`)<>]+/g) ?? []
  return matches.filter((url) => !isAllowedSourceUrl(url))
}

const ALL_PATTERN_GROUPS = [
  { group: 'ネットワーク送信', patterns: NETWORK_PATTERNS },
  { group: 'XSS / スクリプト実行', patterns: XSS_PATTERNS },
  { group: '解析・追跡SDK', patterns: TRACKING_PATTERNS },
  { group: '安全でない保存先', patterns: STORAGE_PATTERNS },
  { group: '秘密情報', patterns: SECRET_PATTERNS },
  { group: '個人情報', patterns: PII_PATTERNS },
]

/* ==========================================================================
   ソース走査
   ========================================================================== */

/**
 * `src/` などのソースを走査し、見つかった問題を返す。
 * 戻り値が空配列なら合格。
 */
export function scanSource(root) {
  const findings = []
  const files = collectSourceFiles(root)

  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    const lines = text.split(/\r?\n/)
    const shortPath = relative(root, file).replace(/\\/g, '/')

    const networkAllowed = NETWORK_ALLOWED_FILES.includes(shortPath)

    if (networkAllowed && HEALTH_IMPORT_PATTERN.test(text)) {
      findings.push({
        group: 'ネットワーク送信',
        rule: 'healthImportInNetworkFile',
        label: '通信するファイルが、健康の記録の型・保存を import している',
        file: shortPath,
        line: 0,
        excerpt: '',
      })
    }

    lines.forEach((line, index) => {
      for (const { group, patterns } of ALL_PATTERN_GROUPS) {
        for (const rule of patterns) {
          // 通信してよいファイルの fetch だけは許す（ほかの通信手段は許さない）
          if (networkAllowed && rule.id === 'fetch') continue
          if (rule.pattern.test(line)) {
            findings.push({
              group,
              rule: rule.id,
              label: rule.label,
              file: shortPath,
              line: index + 1,
              excerpt: line.trim().slice(0, 120),
            })
          }
        }
      }

      for (const url of findExternalUrls(line)) {
        findings.push({
          group: '外部URL',
          rule: 'externalUrl',
          label: url,
          file: shortPath,
          line: index + 1,
          excerpt: line.trim().slice(0, 120),
        })
      }
    })
  }

  return findings
}

/* ==========================================================================
   ビルド成果物の走査
   ========================================================================== */

function collectBundleFiles(distDir) {
  const files = []
  const walkDist = (dir) => {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) walkDist(full)
      else files.push(full)
    }
  }
  walkDist(distDir)
  return files
}

/** CSP に必ず含まれていなければならない指示 */
export const REQUIRED_CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self'",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
]

/**
 * connect-src の検査（2026-10-19 に「'none' だけ」から変更）。
 *
 * 許すのは次のどちらかだけ:
 *   - 'none'（既定。どこにも通信しない）
 *   - メールリマインドのサーバーの **オリジン 1 つ**
 *     （https。開発用にこの PC の中の http だけ例外）
 * ワイルドカード・'self'・複数の行き先・パス付きは許さない。
 * 戻り値は問題の説明（問題が無ければ null）。
 */
export function checkConnectSrc(html) {
  const match = html.match(/connect-src\s+([^;"]+)/)
  if (!match) return 'CSP に connect-src が無い'
  const sources = match[1].trim().split(/\s+/)
  if (sources.length === 1 && sources[0] === "'none'") return null
  if (sources.length !== 1) return 'connect-src に行き先が 2 つ以上ある'
  const source = sources[0]
  if (/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(source)) return null
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(source)) return null
  return `connect-src が許されない形: ${source}`
}

/**
 * production build（dist/）を走査する。
 * dist が無い場合は `{ skipped: true }` を返す。
 *
 * `distName` は審査用デモ（`dist-demo/`・2026-11-27）を調べるときだけ変える。
 * 調べる中身・厳しさは同じ。
 */
export function scanBundle(root, distName = 'dist') {
  const distDir = join(root, distName)
  if (!existsSync(distDir)) {
    return { skipped: true, findings: [] }
  }

  const findings = []
  const files = collectBundleFiles(distDir)

  for (const file of files) {
    const shortPath = relative(root, file).replace(/\\/g, '/')

    if (file.endsWith('.map')) {
      findings.push({
        group: 'ビルド成果物',
        rule: 'sourcemap',
        label: 'ソースマップが出力されている',
        file: shortPath,
        line: 0,
        excerpt: '',
      })
      continue
    }

    if (!/\.(js|css|html|json|webmanifest)$/.test(file)) continue
    const text = readFileSync(file, 'utf8')

    for (const rule of SECRET_PATTERNS) {
      if (rule.pattern.test(text)) {
        findings.push({
          group: '秘密情報',
          rule: rule.id,
          label: rule.label,
          file: shortPath,
          line: 0,
          excerpt: '',
        })
      }
    }

    for (const rule of TRACKING_PATTERNS) {
      if (rule.pattern.test(text)) {
        findings.push({
          group: '解析・追跡SDK',
          rule: rule.id,
          label: rule.label,
          file: shortPath,
          line: 0,
          excerpt: '',
        })
      }
    }

    // Supabase のクライアントがバンドルへ混入していないこと（第1回試用版は LOCAL-ONLY）
    if (/@supabase|supabase\.co/.test(text)) {
      findings.push({
        group: 'LOCAL-ONLY 違反',
        rule: 'supabaseInBundle',
        label: 'Supabase クライアントがバンドルに含まれている',
        file: shortPath,
        line: 0,
        excerpt: '',
      })
    }
  }

  // CSP の確認
  const indexHtml = join(distDir, 'index.html')
  if (!existsSync(indexHtml)) {
    findings.push({
      group: 'CSP',
      rule: 'missingIndexHtml',
      label: 'dist/index.html が見つからない',
      file: 'dist/index.html',
      line: 0,
      excerpt: '',
    })
  } else {
    // HTML の属性値では ' が &#39; へエスケープされるため、比較前に戻す
    const html = readFileSync(indexHtml, 'utf8')
      .replace(/&#0?39;/g, "'")
      .replace(/&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&')

    if (!/http-equiv=["']Content-Security-Policy["']/i.test(html)) {
      findings.push({
        group: 'CSP',
        rule: 'missingCsp',
        label: 'Content-Security-Policy が設定されていない',
        file: 'dist/index.html',
        line: 0,
        excerpt: '',
      })
    } else {
      for (const directive of REQUIRED_CSP_DIRECTIVES) {
        if (!html.includes(directive)) {
          findings.push({
            group: 'CSP',
            rule: 'weakCsp',
            label: `CSP に「${directive}」が無い`,
            file: 'dist/index.html',
            line: 0,
            excerpt: '',
          })
        }
      }
      const connectProblem = checkConnectSrc(html)
      if (connectProblem) {
        findings.push({
          group: 'CSP',
          rule: 'weakConnectSrc',
          label: connectProblem,
          file: 'dist/index.html',
          line: 0,
          excerpt: '',
        })
      }
      if (/unsafe-eval/.test(html)) {
        findings.push({
          group: 'CSP',
          rule: 'unsafeEval',
          label: "CSP に 'unsafe-eval' が含まれている",
          file: 'dist/index.html',
          line: 0,
          excerpt: '',
        })
      }
    }
  }

  return { skipped: false, findings }
}

/* ==========================================================================
   秘密ファイルの管理状態
   ========================================================================== */

const SECRET_FILES = ['.env', '.env.local', '.env.production', '.env.production.local']

/** .gitignore で秘密ファイルが除外されているか */
export function scanSecretFileHandling(root) {
  const findings = []
  const gitignorePath = join(root, '.gitignore')

  if (!existsSync(gitignorePath)) {
    findings.push({
      group: '秘密ファイル',
      rule: 'noGitignore',
      label: '.gitignore が無い',
      file: '.gitignore',
      line: 0,
      excerpt: '',
    })
    return findings
  }

  const gitignore = readFileSync(gitignorePath, 'utf8')
  for (const name of ['.env', '.env.local']) {
    if (!gitignore.includes(name)) {
      findings.push({
        group: '秘密ファイル',
        rule: 'notIgnored',
        label: `${name} が .gitignore に無い`,
        file: '.gitignore',
        line: 0,
        excerpt: '',
      })
    }
  }

  // .env.example は見本なので、値が書き込まれていないことを確認する
  const examplePath = join(root, '.env.example')
  if (existsSync(examplePath)) {
    const example = readFileSync(examplePath, 'utf8')
    for (const line of example.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+)$/)
      if (match && match[2].trim().length > 0) {
        findings.push({
          group: '秘密ファイル',
          rule: 'exampleHasValue',
          label: `.env.example の ${match[1]} に値が入っている`,
          file: '.env.example',
          line: 0,
          excerpt: '',
        })
      }
    }
  }

  // 秘密ファイル自体が存在する場合の注意（存在自体は問題ではない）
  const present = SECRET_FILES.filter((name) => existsSync(join(root, name)))
  return findings.concat(
    present.length > 0 && !gitignore.includes('.env.local')
      ? [
          {
            group: '秘密ファイル',
            rule: 'untrackedRisk',
            label: `${present.join(', ')} が存在するが .gitignore が不十分`,
            file: '.gitignore',
            line: 0,
            excerpt: '',
          },
        ]
      : [],
  )
}

/* ==========================================================================
   メールリマインドのサーバー（reminder-worker/）の走査（2026-10-19）

   サーバーはメールを送るために外へ通信してよい（アプリとは別物）。
   そのかわり、秘密の値・実在しうるメールアドレス・HTML への危ない書き込み・
   追跡 SDK・許していない外部の行き先が入っていないことを確かめる。
   ========================================================================== */

/** サーバーのコードに書いてよい外部の行き先（テスト用の example.com を含む） */
const WORKER_ALLOWED_URL_HOSTS = ['api.resend.com', 'example.com', 'example.net', 'example.org']

function isWorkerAllowedUrl(url) {
  try {
    const host = new URL(url).hostname
    return WORKER_ALLOWED_URL_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))
  } catch {
    return false
  }
}

export function scanWorker(root) {
  const findings = []
  const dir = join(root, 'reminder-worker')
  if (!existsSync(dir)) return findings
  const files = walk(dir)
  const groups = [
    { group: 'XSS / スクリプト実行', patterns: XSS_PATTERNS },
    { group: '解析・追跡SDK', patterns: TRACKING_PATTERNS },
    { group: '秘密情報', patterns: SECRET_PATTERNS },
    { group: '個人情報', patterns: PII_PATTERNS },
  ]
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    const shortPath = relative(root, file).replace(/\\/g, '/')
    text.split(/\r?\n/).forEach((line, index) => {
      for (const { group, patterns } of groups) {
        for (const rule of patterns) {
          if (rule.pattern.test(line)) {
            findings.push({
              group,
              rule: rule.id,
              label: rule.label,
              file: shortPath,
              line: index + 1,
              excerpt: line.trim().slice(0, 120),
            })
          }
        }
      }
      for (const url of line.match(/https?:\/\/[^\s'"`)<>]+/g) ?? []) {
        if (isWorkerAllowedUrl(url)) continue
        // テンプレートで組み立てる URL（${...}）は、値が設定から来るので対象外
        if (url.includes('${')) continue
        findings.push({
          group: '外部URL',
          rule: 'workerExternalUrl',
          label: url,
          file: shortPath,
          line: index + 1,
          excerpt: line.trim().slice(0, 120),
        })
      }
    })
  }
  return findings
}

/** すべての検査をまとめて実行する */
export function runAllChecks(root, { distName = 'dist' } = {}) {
  const source = [...scanSource(root), ...scanWorker(root)]
  const bundle = scanBundle(root, distName)
  const secrets = scanSecretFileHandling(root)
  return {
    source,
    bundle: bundle.findings,
    bundleSkipped: bundle.skipped,
    secrets,
    total: source.length + bundle.findings.length + secrets.length,
  }
}
