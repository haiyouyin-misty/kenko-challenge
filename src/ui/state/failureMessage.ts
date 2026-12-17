import { ProfileGoneError } from '@/data/repository'
import { ERROR_MESSAGES } from '@/domain/messages'

/**
 * 保存・書き出しができなかったときに、本人へ出す文（2026-12-17）。
 *
 * ふだんは「もう一度お試しください」。
 * 別のタブで記録を消したあとの画面では、何度押しても保存できないので、
 * 代わりに **この画面を開き直す** ことを伝える。
 *
 * `what` は「保存できませんでした。」のような、できなかったことの一文。
 */
export function failureMessage(error: unknown, what = '保存できませんでした。'): string {
  return `${what}${
    error instanceof ProfileGoneError
      ? ERROR_MESSAGES.reopenNeeded
      : 'もう一度お試しください。'
  }`
}
