/** `scripts/privacy-rules.mjs` の型宣言（テストから利用するため） */

export interface PrivacyFinding {
  group: string
  rule: string
  label: string
  file: string
  line: number
  excerpt: string
}

export interface PrivacyCheckResult {
  source: PrivacyFinding[]
  bundle: PrivacyFinding[]
  bundleSkipped: boolean
  secrets: PrivacyFinding[]
  total: number
}

export declare const REQUIRED_CSP_DIRECTIVES: string[]
/** アプリの中で通信してよいファイル（メールリマインド） */
export declare const NETWORK_ALLOWED_FILES: string[]

/** connect-src を確かめる。問題が無ければ null、あれば説明 */
export declare function checkConnectSrc(html: string): string | null

export declare function collectSourceFiles(root: string): string[]
export declare function scanSource(root: string): PrivacyFinding[]
/** メールリマインドのサーバー（reminder-worker/）の走査 */
export declare function scanWorker(root: string): PrivacyFinding[]
/** `distName` は審査用デモ（`dist-demo`）を調べるときだけ変える */
export declare function scanBundle(
  root: string,
  distName?: string,
): {
  skipped: boolean
  findings: PrivacyFinding[]
}
export declare function scanSecretFileHandling(root: string): PrivacyFinding[]
export declare function runAllChecks(
  root: string,
  options?: { distName?: string },
): PrivacyCheckResult
