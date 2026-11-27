/**
 * ID と現在時刻の生成。
 *
 * ドメイン層を純粋に保つため、こうした「外の世界」に依存する処理は
 * データ層に置く。テストで差し替えられるよう関数で公開する。
 */

/** 衝突しない ID を作る */
export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  // 古い環境向けの控え。実運用では上の分岐が使われる。
  const random = Math.random().toString(36).slice(2)
  return `${Date.now().toString(36)}-${random}`
}

/** ISO 8601 形式の現在時刻 */
export function nowIso(): string {
  return new Date().toISOString()
}

// 家族グループの招待コード生成は、家族共有機能の廃止（2026-08-05）にともない削除した。
