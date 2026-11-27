/**
 * ホーム画面用アイコン（PNG）を作る。
 *
 * ── なぜ自前で書くのか ──────────────────────────
 * PNG を作るライブラリを入れれば簡単だが、このプロジェクトは
 * 「不要な依存を増やさない」「新しい依存は勝手に足さない」方針。
 * PNG は zlib 圧縮＋CRC32 という単純な構造なので、
 * Node.js に最初から入っている `node:zlib` だけで書ける。
 * ────────────────────────────────────────────────
 *
 * 使い方:
 *   node scripts/generate-icons.mjs
 *
 * 出力:
 *   public/icon-192.png       ホーム画面用
 *   public/icon-512.png       ホーム画面用（大）
 *   public/icon-maskable.png  Android の丸型・角丸に切り抜かれる枠用
 *   public/apple-touch-icon.png  iPhone のホーム画面用
 *
 * デザイン:
 *   ブランド色（セージグリーン）の背景に、白いチェックマーク。
 *   「今日もできた」を表す、いちばん素直な記号にする。
 */

import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PUBLIC_DIR = join(HERE, '..', 'public')

/* ==========================================================================
   色（src/index.css のトークンと揃える）
   ========================================================================== */

const BRAND_500 = [0x4a, 0x9d, 0x7a] // --color-brand-500
const BRAND_600 = [0x36, 0x7f, 0x61] // --color-brand-600
const WHITE = [0xff, 0xff, 0xff]

/* ==========================================================================
   PNG の組み立て
   ========================================================================== */

/** PNG のチャンク: [長さ][種類][データ][CRC32] */
function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)

  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data])

  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(typeAndData), 0)

  return Buffer.concat([length, typeAndData, crc])
}

/** CRC32（PNG 仕様の多項式 0xEDB88320） */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buffer) {
  let c = 0xffffffff
  for (const byte of buffer) {
    c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

/**
 * RGBA のピクセル配列を PNG バイト列にする。
 * `pixels` は 1 ピクセル 4 バイト（R,G,B,A）で size*size 個。
 */
function encodePng(size, pixels) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

  // IHDR: 幅 / 高さ / ビット深度8 / カラータイプ6(RGBA) / 圧縮0 / フィルタ0 / インタレース0
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  // 各行の先頭にフィルタ種別バイト（0 = フィルタなし）を足す
  const stride = size * 4
  const raw = Buffer.alloc((stride + 1) * size)
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }

  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/* ==========================================================================
   絵を描く
   ========================================================================== */

/** 点と線分の距離。チェックマークの太さを出すために使う。 */
function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared === 0) return Math.hypot(px - ax, py - ay)

  let t = ((px - ax) * dx + (py - ay) * dy) / lengthSquared
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/**
 * アイコンを 1 枚描く。
 *
 * @param size      1辺のピクセル数
 * @param padding   0〜1。図形をどれだけ内側に寄せるか。
 *                  maskable 用は切り抜かれても欠けないよう大きめにする。
 * @param rounded   角丸にするか（maskable は全面塗りにする）
 */
function drawIcon(size, { padding = 0.18, rounded = true } = {}) {
  const pixels = Buffer.alloc(size * size * 4)

  const radius = size * 0.22 // 角丸の半径
  const center = size / 2

  // チェックマークの 3 点（短い線 → 長い線）
  const inset = size * padding
  const span = size - inset * 2
  const ax = inset + span * 0.16
  const ay = inset + span * 0.54
  const bx = inset + span * 0.40
  const by = inset + span * 0.78
  const cx = inset + span * 0.86
  const cy = inset + span * 0.24
  const strokeWidth = span * 0.115

  const setPixel = (x, y, [r, g, b], alpha) => {
    const index = (y * size + x) * 4
    // 背景の上に重ねる（アルファ合成）
    const previousAlpha = pixels[index + 3] / 255
    const outAlpha = alpha + previousAlpha * (1 - alpha)
    if (outAlpha === 0) return

    for (let channel = 0; channel < 3; channel += 1) {
      const previous = pixels[index + channel]
      const source = [r, g, b][channel]
      pixels[index + channel] = Math.round(
        (source * alpha + previous * previousAlpha * (1 - alpha)) / outAlpha,
      )
    }
    pixels[index + 3] = Math.round(outAlpha * 255)
  }

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5
      const py = y + 0.5

      /* --- 背景（角丸の四角） --- */
      let backgroundAlpha = 1
      if (rounded) {
        // 角の内側かどうかを、四隅の円との距離で判定してなめらかにする
        const dx = Math.abs(px - center) - (size / 2 - radius)
        const dy = Math.abs(py - center) - (size / 2 - radius)
        if (dx > 0 && dy > 0) {
          const distance = Math.hypot(dx, dy)
          backgroundAlpha = Math.max(0, Math.min(1, radius - distance + 0.5))
        }
      }

      if (backgroundAlpha > 0) {
        // 上から下へ、ほんの少しだけ濃くする（のっぺりさせない）
        const t = y / size
        const shade = [
          Math.round(BRAND_500[0] + (BRAND_600[0] - BRAND_500[0]) * t),
          Math.round(BRAND_500[1] + (BRAND_600[1] - BRAND_500[1]) * t),
          Math.round(BRAND_500[2] + (BRAND_600[2] - BRAND_500[2]) * t),
        ]
        setPixel(x, y, shade, backgroundAlpha)
      }

      /* --- 白いチェックマーク --- */
      const distance = Math.min(
        distanceToSegment(px, py, ax, ay, bx, by),
        distanceToSegment(px, py, bx, by, cx, cy),
      )
      // 境界を 1px ぶんぼかして、ギザギザを目立たせない
      const markAlpha = Math.max(0, Math.min(1, strokeWidth / 2 - distance + 0.5))
      if (markAlpha > 0) setPixel(x, y, WHITE, markAlpha)
    }
  }

  return encodePng(size, pixels)
}

/* ==========================================================================
   書き出し
   ========================================================================== */

const TARGETS = [
  { file: 'icon-192.png', size: 192, options: {} },
  { file: 'icon-512.png', size: 512, options: {} },
  // maskable は端末側で丸や角丸に切り抜かれる。
  // 切り抜かれても図形が欠けないよう、全面を塗って余白を大きくとる。
  { file: 'icon-maskable.png', size: 512, options: { padding: 0.3, rounded: false } },
  // iOS は透過部分を黒く塗るため、角丸を作らず全面を塗る
  { file: 'apple-touch-icon.png', size: 180, options: { rounded: false } },
]

mkdirSync(PUBLIC_DIR, { recursive: true })

for (const target of TARGETS) {
  const png = drawIcon(target.size, target.options)
  writeFileSync(join(PUBLIC_DIR, target.file), png)
  console.log(`  作成: public/${target.file}  (${target.size}x${target.size}, ${png.length} バイト)`)
}

console.log('\nアイコンを作成しました。')
