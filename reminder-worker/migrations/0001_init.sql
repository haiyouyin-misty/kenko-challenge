-- メールリマインドのサーバー側の入れ物（Cloudflare D1 / SQLite）。
--
-- ⚠️ ここに健康データは 1 つも入らない。
--   入るのは「端末の目印」「送り先と時間帯」「その日に記録したか（はい/いいえ）」
--   「同じメールを 2 通送らないための控え」「送りすぎを止める回数」だけ。
--   運動の内容・回数・時間・体重・体調・ポイント・バッジ・ごほうび・登山は、
--   列としても存在しない。

-- リマインドを ON にした端末。秘密の値そのものは持たず、ハッシュだけ持つ。
CREATE TABLE IF NOT EXISTS installations (
  id TEXT PRIMARY KEY,
  secret_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

-- だれに・いつ送るか（1 端末 × 1 人で 1 行）。
-- 送り先・宛名・時間帯は、記録の目印（recorded_markers）とは別の表に置く。
CREATE TABLE IF NOT EXISTS reminder_configs (
  installation_id TEXT NOT NULL,
  person_id TEXT NOT NULL CHECK (person_id IN ('mother', 'son')),
  display_name TEXT NOT NULL,
  email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'active', 'stopped')),
  start_minutes INTEGER NOT NULL,
  end_minutes INTEGER NOT NULL,
  interval_minutes INTEGER NOT NULL,
  time_zone TEXT NOT NULL,
  -- 確認メールのリンク（ハッシュだけ。期限つき）
  confirm_token_hash TEXT,
  confirm_expires_at TEXT,
  -- 「止める」リンク（メールに毎回書くので値を持つ。漏れても、できるのは止めることだけ）
  stop_token TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (installation_id, person_id)
);
CREATE INDEX IF NOT EXISTS idx_reminder_configs_status ON reminder_configs (status);
CREATE INDEX IF NOT EXISTS idx_reminder_configs_confirm ON reminder_configs (confirm_token_hash);
CREATE INDEX IF NOT EXISTS idx_reminder_configs_stop ON reminder_configs (stop_token);

-- その日に記録したか（はい / いいえ）だけ。数日で消す。
CREATE TABLE IF NOT EXISTS recorded_markers (
  installation_id TEXT NOT NULL,
  person_id TEXT NOT NULL CHECK (person_id IN ('mother', 'son')),
  local_date TEXT NOT NULL,
  recorded INTEGER NOT NULL CHECK (recorded IN (0, 1)),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (installation_id, person_id, local_date)
);

-- 同じ人・同じ日・同じ予定の時刻には 1 通だけ（定期実行が何回走っても）。
CREATE TABLE IF NOT EXISTS reminder_sends (
  installation_id TEXT NOT NULL,
  person_id TEXT NOT NULL CHECK (person_id IN ('mother', 'son')),
  local_date TEXT NOT NULL,
  slot_minutes INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'failed')),
  attempts INTEGER NOT NULL,
  sent_minutes INTEGER,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (installation_id, person_id, local_date, slot_minutes)
);

-- 送りすぎ・使われすぎを止めるための回数（日ごと。数日で消す）。
CREATE TABLE IF NOT EXISTS rate_counters (
  bucket TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (bucket, day)
);
