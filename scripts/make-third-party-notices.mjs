/**
 * 第三者ライブラリの通知ファイル（third-party-notices.txt）を作る。手で 1 回だけ実行する道具。
 * （ビルドには組み込んでいない。自動で作る仕組みは応募後。docs/legal/README.txt を参照）
 *
 * 使い方（公開用フォルダの直下で）:
 *   1. ソースマップ付きでビルドする。出力先は必ず「プロジェクトの外」にする
 *      （中に置くと、Tailwind CSS が読み込んでデモの CSS・JS が変わる）
 *        npx vite build --mode demo --sourcemap --outDir <プロジェクトの外のフォルダ> --emptyOutDir
 *   2. 通知ファイルを作る
 *        node scripts/make-third-party-notices.mjs <手順 1 の出力先> third-party-notices.txt
 *   3. できたファイルを、配るフォルダ（dist-demo/）の直下へ置く
 *
 * 何をしているか:
 *   - ソースマップの sources から、配信物に入っている node_modules のパッケージを数える
 *   - 各パッケージの LICENSE の原文を、そのまま並べる
 *   - ソースマップに現れない 2 つ（Tailwind CSS の CSS、Vite の読み込み補助）を足す
 *   - 原文が見つからないパッケージがあれば、書き出さずに止まる（抜けを黙って通さない）
 *   - victory-vendor は npm の配布物に LICENSE が無いため、上流の同じ版の原文
 *     （docs/legal/victory-vendor-v37.3.6-LICENSE.txt）を使う
 */
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

const [, , distArg, outArg, nmArg] = process.argv
if (!distArg || !outArg) {
  console.error('使い方: node scripts/make-third-party-notices.mjs <ソースマップ付きのビルド結果> <出力ファイル> [node_modules]')
  process.exit(2)
}
const distDir = resolve(distArg)
const nodeModules = resolve(nmArg ?? 'node_modules')

/** npm の配布物に LICENSE が無いものの、上流の同じ版の原文（docs/legal に置いたもの） */
const LICENSE_OVERRIDES = {
  'victory-vendor': {
    file: resolve('docs/legal/victory-vendor-v37.3.6-LICENSE.txt'),
    version: '37.3.6',
    note:
      'In this build only victory-vendor/es/d3-scale.js is included. It only re-exports the separate d3-scale package listed in this file. ' +
      'The copies of d3 libraries inside victory-vendor (lib-vendor/) are not included.',
  },
}

/** ソースマップに現れないが、配信物に入っているもの */
const EXTRA_PACKAGES = [
  { name: 'tailwindcss', where: 'CSS (assets/index-*.css)' },
  { name: 'vite', where: 'JS module preload helper (assets/index-*.js)', trimAt: /\n# Licenses of bundled dependencies/ },
]

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (p.endsWith('.map')) out.push(p)
  }
  return out
}

function packageOf(source) {
  const i = source.lastIndexOf('node_modules/')
  if (i < 0) return null
  const rest = source.slice(i + 'node_modules/'.length).split('/')
  return rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0]
}

function readPackage(name) {
  const pj = join(nodeModules, name, 'package.json')
  if (!existsSync(pj)) return null
  return JSON.parse(readFileSync(pj, 'utf8'))
}

function findLicenseText(name, trimAt) {
  const dir = join(nodeModules, name)
  const file = readdirSync(dir).find((f) => /^(license|licence)(\.(md|txt))?$/i.test(f))
  if (!file) return null
  let text = readFileSync(join(dir, file), 'utf8')
  if (trimAt) text = text.split(trimAt)[0]
  return text
}

/* ---- 1. ソースマップから、入っているパッケージを集める ---- */
const used = new Map() // name -> Set(どのファイルのソースマップに出たか)
for (const map of walk(distDir)) {
  const sm = JSON.parse(readFileSync(map, 'utf8'))
  for (const src of sm.sources) {
    const name = packageOf(src)
    if (!name) continue
    if (!used.has(name)) used.set(name, new Set())
    used.get(name).add(map.slice(distDir.length + 1).replace(/\\/g, '/').replace(/\.map$/, ''))
  }
}
if (used.size === 0) {
  console.error('ソースマップに node_modules のパッケージが見つかりません。--sourcemap を付けてビルドしましたか？')
  process.exit(1)
}

/* ---- 2. 項目を作る ---- */
const entries = []
for (const [name, files] of used) {
  const override = LICENSE_OVERRIDES[name]
  const pkg = readPackage(name)
  entries.push({
    names: [name],
    version: override?.version ?? pkg?.version,
    license: pkg?.license ?? 'unknown',
    where: [...files].sort().join(', '),
    note: override?.note,
    text: override ? readFileSync(override.file, 'utf8') : findLicenseText(name),
  })
}
for (const extra of EXTRA_PACKAGES) {
  const pkg = readPackage(extra.name)
  entries.push({
    names: [extra.name],
    version: pkg?.version,
    license: pkg?.license ?? 'unknown',
    where: extra.where,
    text: findLicenseText(extra.name, extra.trimAt),
  })
}

/* ---- 3. 原文が同じものは 1 つにまとめる（Workbox の 4 モジュールなど）---- */
const merged = []
for (const e of entries.sort((a, b) => a.names[0].localeCompare(b.names[0]))) {
  const same = e.names[0].startsWith('workbox-')
    ? merged.find((m) => m.names[0].startsWith('workbox-') && m.text === e.text && m.license === e.license)
    : undefined
  if (same) {
    same.names.push(e.names[0])
    same.versions.push(e.version)
  } else {
    merged.push({ ...e, versions: [e.version] })
  }
}

/* ---- 4. 抜けがあれば止まる ---- */
const missing = merged.filter((m) => !m.text || !m.text.trim()).map((m) => m.names.join(', '))
if (missing.length > 0) {
  console.error(`原文が見つからないため、書き出しを中止しました: ${missing.join(' / ')}`)
  process.exit(1)
}

/* ---- 5. 書き出す ---- */
const line = '='.repeat(72)
let out =
  'Third-party software notices\n\n' +
  'This web application includes the third-party software listed below.\n' +
  'The license text of each package is reproduced as distributed by its authors.\n' +
  'Each package is licensed under its own terms (MIT, ISC); this file is not a license for the application itself.\n'
for (const m of merged) {
  const title = m.names.map((n, i) => `${n}@${m.versions[i]}`).join(', ')
  out += `\n${line}\n${title} (${m.license})\n`
  out += `Included in: ${m.where}\n`
  if (m.note) out += `Note: ${m.note}\n`
  out += `${line}\n\n${m.text.replace(/\r\n/g, '\n').trim()}\n`
}
writeFileSync(resolve(outArg), out)

const nonAscii = [...out].filter((ch) => ch.charCodeAt(0) > 127).length
console.log(`書き出しました: ${outArg}`)
console.log(`  項目 ${merged.length}（パッケージ ${merged.reduce((n, m) => n + m.names.length, 0)}）・${Buffer.byteLength(out)} バイト・ASCII 以外の文字 ${nonAscii}`)
for (const m of merged) console.log(`  - ${m.names.map((n, i) => `${n}@${m.versions[i]}`).join(', ')} [${m.license}]`)
