/**
 * 描画の途中で起きた失敗を受け止める箱。
 *
 * ── なぜ必要か（2026-08-23 に実機で確認）──────────
 * 体重のグラフは `lazy()` で **あとから** 読み込んでいる。
 * ファイル名にはビルドごとの符号が入る（`WeightChart-Sg4b5V0O.js` など）。
 *
 * 配信サーバーを止めた状態でレポート画面を開いたところ、
 *
 *   Failed to fetch dynamically imported module: .../WeightChart-Sg4b5V0O.js
 *
 * となり、**画面全体が真っ白**になった（`document.body` の中身が 0 文字）。
 * `Suspense` は「読み込み中」は出せるが、**失敗は受け止められない**。
 * 受け止める場所が無いと、React は木ごと投げ捨ててしまう。
 *
 * 現実に起こる筋書き:
 *   1. 母がアプリを開いたままにする
 *   2. その間に新しい版を公開する（古いファイルは消える）
 *   3. 母がレポート画面を開く
 *   4. もう無いファイルを要求して失敗する
 *
 * 母から見れば「アプリが壊れた」。原因も直し方も分からない。
 * 真っ白だけは避ける。
 * ──────────────────────────────────────────────
 *
 * ⚠️ 失敗の中身（例外の文言）は **画面に出さない**。
 * 技術的な文字列をそのまま見せない（CLAUDE.md §10）。
 * 入力値が含まれている場合もあるため、記録にも残さない。
 */

import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  /** 失敗したときに代わりに出すもの */
  fallback: ReactNode
}

interface State {
  failed: boolean
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    /* 意図的に何もしない。
       ここで `console.error` に出すと、健康データを含む値が
       開発者コンソールへ流れる可能性がある（CLAUDE.md §6）。
       外部への送信も行わない。 */
  }

  render(): ReactNode {
    if (this.state.failed) return this.props.fallback
    return this.props.children
  }
}
