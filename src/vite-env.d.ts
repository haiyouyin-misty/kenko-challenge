/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * メールリマインドのサーバーのオリジン（2026-10-19）。
   * 空なら、アプリはどこにも通信しない（src/config/reminder.ts）。
   * 使っていなかった Supabase の 2 つは 2026-11-26 に外した。
   */
  readonly VITE_REMINDER_API_ORIGIN?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
