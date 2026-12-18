/**
 * Minimal PNG decoder for 8-bit non-interlaced screenshots (RGBA/RGB/gray/
 * palette). Avoids a native image dependency for the visual diff scorer.
 */
import { inflateSync } from 'node:zlib'

export interface RgbaImage {
  width: number
  height: number
  data: Uint8Array
}

interface PngHeader {
  width: number
  height: number
  bitDepth: number
  colorType: number
  interlace: number
}

function readUInt32(buffer: Buffer, offset: number): number {
  return buffer.readUInt32BE(offset)
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

function unfilterRow(
  filter: number,
  raw: Buffer,
  previous: Buffer,
  bpp: number,
  out: Buffer,
): void {
  for (let i = 0; i < raw.length; i++) {
    const x = raw[i]!
    const a = i >= bpp ? out[i - bpp]! : 0
    const b = previous[i] ?? 0
    const c = i >= bpp ? (previous[i - bpp] ?? 0) : 0
    let value: number
    switch (filter) {
      case 0:
        value = x
        break
      case 1:
        value = x + a
        break
      case 2:
        value = x + b
        break
      case 3:
        value = x + Math.floor((a + b) / 2)
        break
      case 4:
        value = x + paethPredictor(a, b, c)
        break
      default:
        throw new Error(`Unsupported PNG filter ${filter}`)
    }
    out[i] = value & 0xff
  }
}

function channelsFor(colorType: number): number {
  switch (colorType) {
    case 0:
      return 1
    case 2:
      return 3
    case 3:
      return 1
    case 4:
      return 2
    case 6:
      return 4
    default:
      throw new Error(`Unsupported PNG color type ${colorType}`)
  }
}

export function decodePng(buffer: Buffer): RgbaImage {
  const signature = buffer.subarray(0, 8).toString('hex')
  if (signature !== '89504e470d0a1a0a') throw new Error('Not a PNG file')

  let offset = 8
  let header: PngHeader | undefined
  let palette: Buffer | undefined
  let transparency: Buffer | undefined
  const idat: Buffer[] = []

  while (offset + 8 <= buffer.length) {
    const length = readUInt32(buffer, offset)
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii')
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd + 4 > buffer.length) throw new Error('Truncated PNG chunk')
    const data = buffer.subarray(dataStart, dataEnd)
    if (type === 'IHDR') {
      header = {
        width: readUInt32(data, 0),
        height: readUInt32(data, 4),
        bitDepth: data[8]!,
        colorType: data[9]!,
        interlace: data[12]!,
      }
    } else if (type === 'PLTE') {
      palette = Buffer.from(data)
    } else if (type === 'tRNS') {
      transparency = Buffer.from(data)
    } else if (type === 'IDAT') {
      idat.push(data)
    } else if (type === 'IEND') {
      break
    }
    offset = dataEnd + 4
  }

  if (!header) throw new Error('PNG missing IHDR')
  if (header.bitDepth !== 8) throw new Error(`Unsupported PNG bit depth ${header.bitDepth}`)
  if (header.interlace !== 0) throw new Error('Interlaced PNGs are not supported')
  if (header.colorType === 3 && !palette) throw new Error('Palette PNG missing PLTE')

  const channels = channelsFor(header.colorType)
  const bpp = channels
  const rowLength = header.width * channels
  const inflated = inflateSync(Buffer.concat(idat))
  if (inflated.length < header.height * (rowLength + 1)) {
    throw new Error('PNG image data is shorter than expected')
  }

  const previous = Buffer.alloc(rowLength)
  const current = Buffer.alloc(rowLength)
  const rgba = new Uint8Array(header.width * header.height * 4)
  let outIndex = 0

  for (let y = 0; y < header.height; y++) {
    const rowStart = y * (rowLength + 1)
    const filter = inflated[rowStart]!
    const raw = inflated.subarray(rowStart + 1, rowStart + 1 + rowLength)
    unfilterRow(filter, raw, previous, bpp, current)
    previous.set(current)

    for (let x = 0; x < header.width; x++) {
      const src = x * channels
      let r: number
      let g: number
      let b: number
      let a = 255
      if (header.colorType === 6) {
        r = current[src]!
        g = current[src + 1]!
        b = current[src + 2]!
        a = current[src + 3]!
      } else if (header.colorType === 2) {
        r = current[src]!
        g = current[src + 1]!
        b = current[src + 2]!
      } else if (header.colorType === 0) {
        r = g = b = current[src]!
      } else if (header.colorType === 4) {
        r = g = b = current[src]!
        a = current[src + 1]!
      } else {
        const index = current[src]!
        r = palette![index * 3] ?? 0
        g = palette![index * 3 + 1] ?? 0
        b = palette![index * 3 + 2] ?? 0
        if (transparency && index < transparency.length) a = transparency[index]!
      }
      rgba[outIndex++] = r
      rgba[outIndex++] = g
      rgba[outIndex++] = b
      rgba[outIndex++] = a
    }
  }

  return { width: header.width, height: header.height, data: rgba }
}
