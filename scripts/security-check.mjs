#!/usr/bin/env node
/**
 * プライバシー / セキュリティ検査コマンド。
 *
 *   npm run security-check
 *
 * ローカルのファイルを読むだけで、外部へは一切送信しない。
 * 問題が 1 件でも見つかれば終了コード 1 を返す。
 */

import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { runAllChecks } from './privacy-rules.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/* 審査用デモ（2026-11-27）の配布物を調べるときだけ `--dist dist-demo` を付ける。
   調べる中身・厳しさは本番用と同じ。行き先は手元のフォルダ名だけを受け付ける。 */
const distFlag = process.argv.indexOf('--dist')
const distName = distFlag >= 0 ? process.argv[distFlag + 1] : 'dist'
if (!distName || !/^[A-Za-z0-9_-]+$/.test(distName)) {
  console.log('  --dist には、手元のフォルダ名（例: dist-demo）を指定してください')
  process.exit(1)
}

function printFindings(title, findings) {
  if (findings.length === 0) {
    console.log(`  OK  ${title}`)
    return
  }
  console.log(`  NG  ${title}（${findings.length}件）`)
  for (const finding of findings) {
    const where = finding.line > 0 ? `${finding.file}:${finding.line}` : finding.file
    console.log(`      - [${finding.group}] ${finding.label}`)
    console.log(`        ${where}`)
    if (finding.excerpt) console.log(`        ${finding.excerpt}`)
  }
}

console.log('')
console.log('=== プライバシー / セキュリティ検査 ===')
console.log('')

const result = runAllChecks(root, { distName })

printFindings('ソースコード（外部送信・XSS・追跡・秘密情報・個人情報）', result.source)

if (result.bundleSkipped) {
  console.log(`  --  ビルド成果物: ${distName}/ が無いため未検査（ビルドしてから再実行してください）`)
} else {
  printFindings(`ビルド成果物 ${distName}/（秘密情報・追跡・CSP・ソースマップ）`, result.bundle)
}

printFindings('秘密ファイルの管理（.gitignore / .env.example）', result.secrets)

console.log('')

if (result.total === 0) {
  const note = result.bundleSkipped ? '（ビルド成果物は未検査）' : ''
  console.log(`検査結果: PASS  問題は見つかりませんでした ${note}`)
  console.log('')
  process.exit(0)
}

console.log(`検査結果: FAIL  ${result.total} 件の問題が見つかりました`)
console.log('')
process.exit(1)
