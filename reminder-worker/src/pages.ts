/**
 * メールのリンクから開く小さなページ（確認・停止）。
 *
 * ⚠️ 開いただけでは何も変えない。ボタン（POST）を押したときだけ変える。
 * メールの安全確認のために、リンクを自動で開くメールサービスがあるため
 * （開いただけで始まったり止まったりすると、本人の意思と関係なく動いてしまう）。
 *
 * スクリプトは使わない。文字はすべて HTML として安全な形にしてから入れる。
 */

import { escapeHtml } from './http.ts'

function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: system-ui, sans-serif; background: #fdfbf7; color: #1f2a24; margin: 0; padding: 24px 16px; }
  main { max-width: 520px; margin: 0 auto; background: #fff; border-radius: 16px; padding: 24px; box-shadow: 0 1px 4px rgba(0,0,0,.08); }
  h1 { font-size: 1.4rem; margin: 0 0 12px; }
  p { font-size: 1.05rem; line-height: 1.7; margin: 0 0 12px; }
  button { font-size: 1.1rem; min-height: 48px; padding: 0 24px; border-radius: 12px; border: 0; background: #2f6f55; color: #fff; cursor: pointer; }
  button:focus-visible { outline: 3px solid #1f2a24; outline-offset: 2px; }
</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
${body}
</main>
</body>
</html>`
}

function paragraph(text: string): string {
  return `<p>${escapeHtml(text)}</p>`
}

function form(action: string, token: string, label: string): string {
  return `<form method="post" action="${escapeHtml(action)}">
<input type="hidden" name="t" value="${escapeHtml(token)}">
<button type="submit">${escapeHtml(label)}</button>
</form>`
}

export function confirmPage(token: string, displayName: string): string {
  return layout(
    'メールリマインドの確認',
    [
      paragraph(`${displayName}さんのメールリマインドを、このメールアドレスで受け取りますか？`),
      paragraph('記録がまだの日だけ、設定した時刻にお知らせが届きます。'),
      form('/confirm', token, 'リマインドを受け取る'),
    ].join('\n'),
  )
}

export function confirmedPage(): string {
  return layout(
    'リマインドを受け取る設定ができました',
    [
      paragraph('記録がまだの日だけ、設定した時刻にお知らせします。'),
      paragraph('このページは閉じて大丈夫です。'),
    ].join('\n'),
  )
}

export function stopPage(token: string): string {
  return layout(
    'メールリマインドを止める',
    [
      paragraph('このメールアドレスへのリマインドを止めますか？'),
      paragraph('止めたあとも、アプリの記録はそのまま残ります。'),
      form('/stop', token, 'リマインドを止める'),
    ].join('\n'),
  )
}

export function stoppedPage(): string {
  return layout(
    'リマインドを止めました',
    [
      paragraph('このメールアドレスには、もうリマインドを送りません。'),
      paragraph('また使いたくなったら、アプリの「設定」から始められます。'),
    ].join('\n'),
  )
}

export function invalidLinkPage(): string {
  return layout(
    'このリンクは使えません',
    [
      paragraph('期限が切れたか、すでに使われたリンクのようです。'),
      paragraph('必要なときは、アプリの「設定」からもう一度お試しください。'),
    ].join('\n'),
  )
}
