/**
 * メールリマインドのサーバーの場所（オリジン）を確かめる。
 *
 * ビルドの設定（vite.config.ts の CSP）と、アプリ本体の両方が使う。
 * そのため、このファイルは何も import しない。
 *
 * 受け付けるのは次の形だけ。それ以外は null（＝メールリマインドを使わない）。
 *   - https のオリジン（パス・クエリ・ユーザー名などが付いていないもの）
 *   - 開発用に、この PC の中（localhost / 127.0.0.1）の http
 *
 * null のときは、アプリは今までどおり **どこにも通信しない**
 * （CSP も connect-src 'none' のまま）。
 */
export function parseReminderApiOrigin(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (url.username || url.password || url.search || url.hash) return null
  if (url.pathname !== '/' && url.pathname !== '') return null
  const isThisComputer = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol === 'https:') return url.origin
  if (url.protocol === 'http:' && isThisComputer) return url.origin
  return null
}
