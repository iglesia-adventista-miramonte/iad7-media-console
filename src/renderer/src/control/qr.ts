/**
 * A small QR code generator, for the address of the remote control (SPEC 11).
 * It makes only one kind of code: version 3 (29 × 29 squares), error
 * correction M, bytes. That holds 42 characters: enough for the longest
 * address ("http://192.168.100.200:65535" has 28).
 */

const size = 29
/** Version 3-M: one block of 44 data bytes and 26 error correction bytes. */
const dataBytes = 44
const eccBytes = 26
export const maxQrLength = 42

/** Multiply in the field GF(256) that QR codes use. */
function multiply(a: number, b: number): number {
  let r = 0
  for (let i = 7; i >= 0; i--) {
    r = (r << 1) ^ ((r >> 7) * 0x11d)
    if ((b >> i) & 1) r ^= a
  }
  return r
}

/** The Reed-Solomon error correction bytes of the data. */
function errorCorrection(data: number[]): number[] {
  // The divisor: (x - 1)(x - 2)(x - 4)… without its first term, which is 1.
  const divisor: number[] = Array(eccBytes).fill(0)
  divisor[eccBytes - 1] = 1
  let root = 1
  for (let i = 0; i < eccBytes; i++) {
    for (let j = 0; j < eccBytes; j++) divisor[j] = multiply(divisor[j], root) ^ (divisor[j + 1] ?? 0)
    root = multiply(root, 2)
  }
  const rest: number[] = Array(eccBytes).fill(0)
  for (const byte of data) {
    const factor = byte ^ rest.shift()!
    rest.push(0)
    divisor.forEach((d, i) => (rest[i] ^= multiply(d, factor)))
  }
  return rest
}

/** The text as data bytes: the mode (bytes), the length, the text, and filling. */
function encode(text: string): number[] {
  const bytes = [...new TextEncoder().encode(text)]
  if (bytes.length > maxQrLength) throw new Error('Too long for this QR code')
  // 4 bits mode (0100) + 8 bits length, so every byte sits 4 bits later.
  const nibbles = [4, bytes.length >> 4, bytes.length & 15, ...bytes.flatMap((b) => [b >> 4, b & 15]), 0]
  const out: number[] = []
  for (let i = 0; i < nibbles.length; i += 2) out.push((nibbles[i] << 4) | nibbles[i + 1])
  for (let fill = 0xec; out.length < dataBytes; fill ^= 0xec ^ 0x11) out.push(fill)
  return out
}

const masks: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
]

/** The squares with one of the 8 masks: rows of true (dark) and false (light). */
export function qrMatrix(text: string, mask: number): boolean[][] {
  const data = encode(text)
  const all = [...data, ...errorCorrection(data)]
  const dark: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false))
  const fixed: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false))
  const set = (x: number, y: number, on: boolean): void => {
    if (x < 0 || y < 0 || x >= size || y >= size) return
    dark[y][x] = on
    fixed[y][x] = true
  }

  // The dotted lines between the corners.
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0)
    set(i, 6, i % 2 === 0)
  }
  // The three big corner squares, with their light border, and the small square.
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy))
        set(cx + dx, cy + dy, ring !== 2 && ring !== 4)
      }
    }
  }
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(22 + dx, 22 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)

  // The format: error correction M (00) and the mask, with their own check bits, two times.
  let check = mask
  for (let i = 0; i < 10; i++) check = (check << 1) ^ ((check >> 9) * 0x537)
  const format = ((mask << 10) | check) ^ 0x5412
  const bit = (i: number): boolean => ((format >> i) & 1) === 1
  for (let i = 0; i <= 5; i++) set(8, i, bit(i))
  set(8, 7, bit(6))
  set(8, 8, bit(7))
  set(7, 8, bit(8))
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i))
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i))
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i))
  set(8, size - 8, true)

  // The data: two columns at a time from the right, up and down, around the fixed squares.
  let i = 0
  let up = true
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5
    for (let n = 0; n < size; n++) {
      const y = up ? size - 1 - n : n
      for (const x of [right, right - 1]) {
        if (fixed[y][x]) continue
        // After the last byte, a few squares stay empty (they are masked too).
        const on = i < all.length * 8 && ((all[i >> 3] >> (7 - (i & 7))) & 1) === 1
        dark[y][x] = on !== masks[mask](x, y)
        i++
      }
    }
    up = !up
  }
  return dark
}

/** How hard the code is to read: long lines and blocks of one color, and too much dark or light. Lower is better. */
function penalty(m: boolean[][]): number {
  let score = 0
  const at = (a: number, b: number, turned: boolean): boolean => (turned ? m[b][a] : m[a][b])
  for (const turned of [false, true]) {
    for (let a = 0; a < size; a++) {
      let run = 0
      let line = ''
      for (let b = 0; b < size; b++) {
        run = b > 0 && at(a, b, turned) === at(a, b - 1, turned) ? run + 1 : 1
        if (run === 5) score += 3
        else if (run > 5) score++
        line += at(a, b, turned) ? '1' : '0'
      }
      // Looks like a corner square.
      score += 40 * [...line.matchAll(/(?=10111010000|00001011101)/g)].length
    }
  }
  let count = 0
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (m[y][x]) count++
      if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) score += 3
    }
  }
  return score + 10 * Math.floor(Math.abs((count * 20) / (size * size) - 10))
}

/** The QR code of a short text, with the mask that is easiest to read. */
export function qrCode(text: string): boolean[][] {
  return masks.map((_, i) => qrMatrix(text, i)).reduce((best, m) => (penalty(m) < penalty(best) ? m : best))
}
