import { createReadStream, createWriteStream } from 'node:fs'
import { open, rename, rm } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { createInflateRaw, inflateRawSync } from 'node:zlib'
import { mainStrings } from './strings'

/**
 * Read single files from a zip file (a .pptx is a zip of XML files) without
 * reading the whole file. Only "stored" and "deflate" entries are supported,
 * which is what Office uses.
 */

interface Entry {
  name: string
  method: number
  compressedSize: number
  localHeader: number
}

async function readAt(handle: Awaited<ReturnType<typeof open>>, position: number, length: number): Promise<Buffer> {
  const buf = Buffer.alloc(length)
  const { bytesRead } = await handle.read(buf, 0, length, position)
  return buf.subarray(0, bytesRead)
}

/** The entries of the zip file whose name matches `filter`. */
async function listEntries(handle: Awaited<ReturnType<typeof open>>, filter: (name: string) => boolean): Promise<Entry[]> {
  const { size } = await handle.stat()
  // The end record is in the last 64 KB + 22 bytes of the file.
  const tailLength = Math.min(size, 65_557)
  const tail = await readAt(handle, size - tailLength, tailLength)
  let eocd = -1
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error(mainStrings.notZip)
  const count = tail.readUInt16LE(eocd + 10)
  const dirSize = tail.readUInt32LE(eocd + 12)
  const dirOffset = tail.readUInt32LE(eocd + 16)

  const dir = await readAt(handle, dirOffset, dirSize)
  const entries: Entry[] = []
  let p = 0
  for (let i = 0; i < count && p + 46 <= dir.length; i++) {
    if (dir.readUInt32LE(p) !== 0x02014b50) break
    const method = dir.readUInt16LE(p + 10)
    const compressedSize = dir.readUInt32LE(p + 20)
    const nameLength = dir.readUInt16LE(p + 28)
    const extraLength = dir.readUInt16LE(p + 30)
    const commentLength = dir.readUInt16LE(p + 32)
    const localHeader = dir.readUInt32LE(p + 42)
    const name = dir.subarray(p + 46, p + 46 + nameLength).toString('utf8')
    if (filter(name)) entries.push({ name, method, compressedSize, localHeader })
    p += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

/** Where the data of an entry starts in the file. */
async function dataStart(handle: Awaited<ReturnType<typeof open>>, e: Entry): Promise<number> {
  const header = await readAt(handle, e.localHeader, 30)
  return e.localHeader + 30 + header.readUInt16LE(26) + header.readUInt16LE(28)
}

/** All entries whose name matches `filter`, as text, in name order. */
export async function readZipTexts(path: string, filter: (name: string) => boolean): Promise<Map<string, string>> {
  const handle = await open(path, 'r')
  try {
    const entries = await listEntries(handle, filter)
    const out = new Map<string, string>()
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
      const start = await dataStart(handle, e)
      const data = await readAt(handle, start, e.compressedSize)
      if (e.method === 0) out.set(e.name, data.toString('utf8'))
      else if (e.method === 8) out.set(e.name, inflateRawSync(data).toString('utf8'))
    }
    return out
  } finally {
    await handle.close()
  }
}

/**
 * Copy one entry of the zip file (for example a video in a .pptx) to the file
 * `dest`, without holding it all in memory. Writes to a temporary file first,
 * so a stopped copy never looks finished. Returns false if there is no such entry.
 */
export async function extractZipEntry(path: string, name: string, dest: string): Promise<boolean> {
  const handle = await open(path, 'r')
  let entry: Entry | undefined
  let start = 0
  try {
    entry = (await listEntries(handle, (n) => n === name))[0]
    if (!entry) return false
    // Sizes of 4 GB and more are kept in a zip64 record, which is not read here.
    if (entry.compressedSize === 0xffffffff) throw new Error(mainStrings.zipTooLarge)
    if (entry.method !== 0 && entry.method !== 8) throw new Error(mainStrings.notZip)
    start = await dataStart(handle, entry)
  } finally {
    await handle.close()
  }
  const tmp = `${dest}.part`
  try {
    if (entry.compressedSize === 0) {
      await rm(tmp, { force: true })
      await pipeline(async function* () {}, createWriteStream(tmp))
      await rename(tmp, dest)
      return true
    }
    const input = createReadStream(path, { start, end: start + entry.compressedSize - 1 })
    if (entry.method === 8) await pipeline(input, createInflateRaw(), createWriteStream(tmp))
    else await pipeline(input, createWriteStream(tmp))
    await rename(tmp, dest)
  } catch (err) {
    await rm(tmp, { force: true })
    throw err
  }
  return true
}
